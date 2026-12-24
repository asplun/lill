//! Built-in Douban & Bangumi sync, cover proxy, and hot reviews API for blackH theme.
//! Adapted from Blo `inc/media-sync.php` for lill-api (Rust / Axum).

use axum::body::Body;
use axum::extract::{Query, State};
use axum::http::{HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use lill_core::db::AppCtx;
use regex::Regex;
use rusqlite::OptionalExtension;
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

const DESKTOP_UA: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
const MOBILE_UA: &str = "Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1";

static MEDIA_CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(6))
        .timeout(Duration::from_secs(12))
        .user_agent(DESKTOP_UA)
        .build()
        .unwrap_or_else(|_| reqwest::Client::new())
});

struct CacheEntry {
    at: Instant,
    value: Value,
}

static LIST_CACHE: LazyLock<Mutex<HashMap<String, CacheEntry>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));
static REVIEW_CACHE: LazyLock<Mutex<HashMap<String, CacheEntry>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

struct CoverEntry {
    at: Instant,
    content_type: String,
    bytes: Vec<u8>,
}

static COVER_CACHE: LazyLock<Mutex<HashMap<String, CoverEntry>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

fn cache_get(store: &Mutex<HashMap<String, CacheEntry>>, key: &str, ttl_secs: u64) -> Option<Value> {
    let guard = store.lock().ok()?;
    let entry = guard.get(key)?;
    if entry.at.elapsed().as_secs() > ttl_secs {
        return None;
    }
    Some(entry.value.clone())
}

fn cache_put(store: &Mutex<HashMap<String, CacheEntry>>, key: &str, value: Value, max_items: usize) {
    if let Ok(mut guard) = store.lock() {
        if guard.len() >= max_items {
            guard.clear();
        }
        guard.insert(
            key.to_string(),
            CacheEntry {
                at: Instant::now(),
                value,
            },
        );
    }
}

fn active_theme_config(ctx: &AppCtx) -> Value {
    let conn = ctx.conn();
    let raw: Option<String> = conn
        .query_row(
            "SELECT config FROM themes WHERE active=1 LIMIT 1",
            [],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten();
    raw.and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_else(|| json!({}))
}

fn cfg_str(cfg: &Value, key: &str, default: &str) -> String {
    cfg.get(key)
        .and_then(|v| match v {
            Value::String(s) => Some(s.trim().to_string()),
            Value::Number(n) => Some(n.to_string()),
            Value::Bool(b) => Some(if *b { "1".into() } else { "0".into() }),
            _ => None,
        })
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| default.to_string())
}

fn json_resp(status: StatusCode, payload: Value, max_age: u64) -> Response {
    let mut res = (status, axum::Json(payload)).into_response();
    let cc = if max_age > 0 {
        format!("public, max-age={max_age}")
    } else {
        "no-store".to_string()
    };
    if let Ok(hv) = HeaderValue::from_str(&cc) {
        res.headers_mut().insert("cache-control", hv);
    }
    res
}

fn status_label(status: &str, item_type: &str) -> &'static str {
    let verb = match item_type {
        "book" => "读",
        "music" => "听",
        _ => "看",
    };
    match (status, verb) {
        ("doing", "读") => "在读",
        ("doing", "听") => "在听",
        ("doing", _) => "在看",
        ("mark", "读") => "想读",
        ("mark", "听") => "想听",
        ("mark", _) => "想看",
        (_, "读") => "读过",
        (_, "听") => "听过",
        _ => "看过",
    }
}

fn douban_type_label(t: &str) -> &'static str {
    match t {
        "book" => "读书",
        "music" => "音乐",
        _ => "电影",
    }
}

fn normalize_https(u: &str) -> String {
    let t = u.trim();
    if let Some(rest) = t.strip_prefix("http://") {
        format!("https://{rest}")
    } else if let Some(rest) = t.strip_prefix("//") {
        format!("https://{rest}")
    } else {
        t.to_string()
    }
}

fn allowed_cover_host(host: &str) -> bool {
    let h = host.to_ascii_lowercase();
    let suffixes = [
        "doubanio.com",
        "douban.com",
        "hdslb.com",
        "biliimg.com",
        "bgm.tv",
        "bangumi.tv",
    ];
    suffixes.iter().any(|s| h == *s || h.ends_with(&format!(".{s}")))
}

fn proxy_cover_url(raw: &str, ref_kind: &str) -> String {
    let mut u = normalize_https(raw);
    if u.is_empty() {
        return String::new();
    }
    if u.starts_with('/') || u.starts_with("data:") {
        return u;
    }
    if let Ok(parsed) = url::Url::parse(&u) {
        if let Some(host) = parsed.host_str()
            && allowed_cover_host(host)
        {
            // Bilibili hdslb raw PNG covers can exceed 1MB; request crisp 480x640 WebP (~35KB).
            if host.to_ascii_lowercase().ends_with("hdslb.com")
                && u.contains("/bfs/")
                && !u.contains('@')
                && !u.contains('?')
            {
                u.push_str("@480w_640h_1c.webp");
            }
            let qs: String = url::form_urlencoded::Serializer::new(String::new())
                .append_pair("url", &u)
                .append_pair("ref", ref_kind)
                .finish();
            return format!("/api/v1/media/cover?{qs}");
        }
    }
    u
}

fn is_safe_external_url(raw: &str) -> bool {
    let Ok(u) = url::Url::parse(raw.trim()) else {
        return false;
    };
    if !matches!(u.scheme(), "http" | "https") {
        return false;
    }
    let Some(host) = u.host_str() else {
        return false;
    };
    let h = host.to_ascii_lowercase();
    if h == "localhost"
        || h.ends_with(".local")
        || h == "127.0.0.1"
        || h == "::1"
        || h.starts_with("10.")
        || h.starts_with("192.168.")
        || h.starts_with("169.254.")
        || h.starts_with("172.16.")
        || h.starts_with("172.17.")
        || h.starts_with("172.18.")
        || h.starts_with("172.19.")
        || h.starts_with("172.2")
        || h.starts_with("172.30.")
        || h.starts_with("172.31.")
    {
        return false;
    }
    true
}

fn extract_year(s: &str) -> String {
    static RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\b(19\d{2}|20\d{2})\b").unwrap());
    RE.find(s).map(|m| m.as_str().to_string()).unwrap_or_default()
}

fn strip_html_tags(s: &str) -> String {
    static RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"<[^>]+>").unwrap());
    let cleaned = RE.replace_all(s, " ");
    cleaned
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&nbsp;", " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn format_likes(n: i64) -> String {
    if n <= 0 {
        String::new()
    } else if n >= 10000 {
        format!("{:.1}w", (n as f64) / 10000.0)
    } else if n >= 1000 {
        format!("{:.1}k", (n as f64) / 1000.0)
    } else {
        n.to_string()
    }
}

fn truncate_chars(s: &str, max_chars: usize) -> String {
    let chars: Vec<char> = s.chars().collect();
    if chars.len() <= max_chars {
        s.to_string()
    } else {
        let mut out: String = chars[..max_chars.saturating_sub(1)].iter().collect();
        out.push('…');
        out
    }
}

async fn http_get_json(url: &str, headers: &[(&str, &str)], ua: Option<&str>) -> Option<Value> {
    let mut req = MEDIA_CLIENT.get(url);
    if let Some(u) = ua {
        req = req.header("user-agent", u);
    }
    for (k, v) in headers {
        req = req.header(*k, *v);
    }
    let resp = req.send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let bytes = resp.bytes().await.ok()?;
    serde_json::from_slice(&bytes).ok()
}

async fn http_get_text(url: &str, headers: &[(&str, &str)], ua: Option<&str>) -> Option<String> {
    let mut req = MEDIA_CLIENT.get(url);
    if let Some(u) = ua {
        req = req.header("user-agent", u);
    }
    for (k, v) in headers {
        req = req.header(*k, *v);
    }
    let resp = req.send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    resp.text().await.ok()
}

// ─── Manual items parser (JSON array or pipe lines) ───
fn parse_manual_items(raw: &str, kind: &str) -> Vec<Value> {
    let text = raw.trim();
    if text.is_empty() {
        return Vec::new();
    }
    let mut out = Vec::new();
    if text.starts_with('[') {
        if let Ok(Value::Array(arr)) = serde_json::from_str::<Value>(text) {
            for (idx, row) in arr.into_iter().enumerate() {
                if let Some(item) = normalize_custom_row(&row, kind, idx, "手动收录") {
                    out.push(item);
                }
            }
            return out;
        }
    }
    for (idx, line) in text.lines().enumerate() {
        let l = line.trim();
        if l.is_empty() || l.starts_with('#') {
            continue;
        }
        let parts: Vec<&str> = l.split('|').map(|s| s.trim()).collect();
        let title = parts.first().copied().unwrap_or("");
        if title.is_empty() {
            continue;
        }
        let default_type = if kind == "bangumi" { "anime" } else { "movie" };
        let item_type = parts
            .get(1)
            .copied()
            .filter(|s| !s.is_empty())
            .unwrap_or(default_type);
        let status = parts
            .get(2)
            .copied()
            .filter(|s| matches!(*s, "done" | "doing" | "mark"))
            .unwrap_or(if kind == "bangumi" { "doing" } else { "done" });
        let score = parts.get(3).copied().unwrap_or("");
        let year = parts.get(4).copied().unwrap_or("");
        let cover = parts.get(5).copied().unwrap_or("");
        let comment = parts.get(6).copied().unwrap_or("");
        let url_val = parts.get(7).copied().unwrap_or("");
        let row = json!({
            "title": title,
            "type": item_type,
            "status": status,
            "score": score,
            "year": year,
            "cover": cover,
            "comment": comment,
            "url": url_val,
        });
        if let Some(item) = normalize_custom_row(&row, kind, idx, "手动收录") {
            out.push(item);
        }
    }
    out
}

fn normalize_custom_row(row: &Value, kind: &str, idx: usize, source: &str) -> Option<Value> {
    let title = row
        .get("title")
        .or_else(|| row.get("name_cn"))
        .or_else(|| row.get("name"))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .unwrap_or("");
    if title.is_empty() {
        return None;
    }
    let raw_type = row
        .get("type")
        .and_then(|v| v.as_str())
        .unwrap_or(if kind == "bangumi" { "anime" } else { "movie" })
        .trim()
        .to_ascii_lowercase();
    let (item_type, type_label) = if kind == "bangumi" {
        match raw_type.as_str() {
            "drama" | "tv" | "国创" | "追剧" => ("drama", "追剧"),
            _ => ("anime", "番剧"),
        }
    } else {
        match raw_type.as_str() {
            "book" | "读书" => ("book", "读书"),
            "music" | "音乐" => ("music", "音乐"),
            _ => ("movie", "电影"),
        }
    };
    let raw_st = row
        .get("status")
        .and_then(|v| v.as_str())
        .unwrap_or("done")
        .trim()
        .to_ascii_lowercase();
    let status = match raw_st.as_str() {
        "doing" | "在看" | "在读" | "在听" => "doing",
        "mark" | "wish" | "想看" | "想读" | "想听" => "mark",
        _ => "done",
    };
    let score_num: f64 = row
        .get("score")
        .or_else(|| row.get("rating"))
        .and_then(|v| match v {
            Value::Number(n) => n.as_f64(),
            Value::String(s) => s.trim().parse::<f64>().ok(),
            _ => None,
        })
        .unwrap_or(0.0);
    let score_str = if score_num > 0.0 {
        format!("{:.1}", score_num)
    } else {
        String::new()
    };
    let stars: i64 = if score_num > 0.0 {
        let s = if score_num > 5.0 {
            (score_num / 2.0).round() as i64
        } else {
            score_num.round() as i64
        };
        s.clamp(1, 5)
    } else {
        0
    };
    let raw_cover = row
        .get("cover")
        .or_else(|| row.get("image"))
        .or_else(|| row.get("poster"))
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let ref_kind = if kind == "bangumi" { "bilibili" } else { "douban" };
    let cover = proxy_cover_url(raw_cover, ref_kind);
    let year = row
        .get("year")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .unwrap_or("")
        .to_string();
    let date = row
        .get("date")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .unwrap_or(&year)
        .to_string();
    let comment = row
        .get("comment")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .unwrap_or("")
        .to_string();
    let summary = row
        .get("summary")
        .or_else(|| row.get("description"))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .unwrap_or("")
        .to_string();
    let subtitle = row
        .get("subtitle")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
        .unwrap_or_else(|| {
            if !year.is_empty() {
                format!("{year} · {type_label}")
            } else {
                type_label.to_string()
            }
        });
    let tags: Vec<String> = row
        .get("tags")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|t| t.as_str().map(|s| s.trim().to_string()))
                .filter(|s| !s.is_empty())
                .take(4)
                .collect()
        })
        .unwrap_or_default();
    let progress = row
        .get("progress")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .unwrap_or("")
        .to_string();
    let pct = row
        .get("progressPct")
        .and_then(|v| v.as_i64())
        .unwrap_or(match status {
            "done" => 100,
            "doing" => 55,
            _ => 0,
        })
        .clamp(0, 100);
    let url_val = row
        .get("url")
        .or_else(|| row.get("link"))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .unwrap_or("")
        .to_string();

    Some(json!({
        "id": format!("custom:{kind}:{idx}"),
        "title": title,
        "origTitle": row.get("origTitle").or_else(|| row.get("original_title")).and_then(|v| v.as_str()).unwrap_or("").trim(),
        "type": item_type,
        "typeLabel": type_label,
        "status": status,
        "statusLabel": status_label(status, if kind == "bangumi" { "movie" } else { item_type }),
        "cover": cover,
        "score": score_str,
        "stars": stars,
        "year": if year.is_empty() { extract_year(&date) } else { year },
        "subtitle": subtitle,
        "tags": tags,
        "comment": comment,
        "summary": if summary.is_empty() { comment.clone() } else { summary },
        "progress": progress,
        "progressPct": pct,
        "badge": row.get("badge").and_then(|v| v.as_str()).unwrap_or("").trim(),
        "date": date,
        "url": url_val,
        "source": source,
    }))
}

// ─── Douban Fetchers ───
async fn douban_fetch_rexxar(uid: &str, cookie: &str, types: &[&str]) -> Vec<Value> {
    let mut items = Vec::new();
    let mut seen = HashSet::new();
    let statuses = ["doing", "done", "mark"];
    for t in types {
        for st in statuses {
            let url = format!(
                "https://m.douban.com/rexxar/api/v2/user/{}/interests?type={}&status={}&count=24&start=0&for_mobile=1",
                urlencoding_seg(uid),
                t,
                st
            );
            let referer = format!("https://m.douban.com/people/{}/", urlencoding_seg(uid));
            let mut hdrs: Vec<(&str, &str)> = vec![
                ("accept", "application/json"),
                ("referer", &referer),
            ];
            if !cookie.is_empty() {
                hdrs.push(("cookie", cookie));
            }
            let Some(json) = http_get_json(&url, &hdrs, Some(MOBILE_UA)).await else {
                continue;
            };
            let Some(rows) = json.get("interests").and_then(|v| v.as_array()) else {
                continue;
            };
            for row in rows {
                let Some(sub) = row.get("subject") else {
                    continue;
                };
                let sid = sub
                    .get("id")
                    .and_then(|v| v.as_str().map(String::from).or_else(|| v.as_i64().map(|n| n.to_string())))
                    .unwrap_or_default();
                let title = sub.get("title").and_then(|v| v.as_str()).unwrap_or("").trim();
                if title.is_empty() {
                    continue;
                }
                let dedup = format!("{t}:{sid}:{title}");
                if !seen.insert(dedup) {
                    continue;
                }
                let raw_cover = sub
                    .pointer("/pic/large")
                    .or_else(|| sub.pointer("/pic/normal"))
                    .or_else(|| sub.pointer("/cover/url"))
                    .or_else(|| sub.get("cover_url"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let cover = proxy_cover_url(raw_cover, "douban");
                let my_stars = row
                    .pointer("/rating/value")
                    .and_then(|v| v.as_f64())
                    .map(|n| (n.round() as i64).clamp(1, 5))
                    .unwrap_or(0);
                let sub_score = sub
                    .pointer("/rating/value")
                    .and_then(|v| v.as_f64())
                    .unwrap_or(0.0);
                let score_str = if sub_score > 0.0 {
                    format!("{:.1}", sub_score)
                } else if my_stars > 0 {
                    format!("{:.1}", (my_stars * 2) as f64)
                } else {
                    String::new()
                };
                let stars = if my_stars > 0 {
                    my_stars
                } else if sub_score > 0.0 {
                    ((sub_score / 2.0).round() as i64).clamp(1, 5)
                } else {
                    0
                };
                let card_sub = sub
                    .get("card_subtitle")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim()
                    .to_string();
                let mut year = sub
                    .get("year")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim()
                    .to_string();
                if year.is_empty() {
                    year = extract_year(&card_sub);
                }
                let mut tags: Vec<String> = row
                    .get("tags")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|x| x.as_str().map(|s| s.trim().to_string()))
                            .filter(|s| !s.is_empty())
                            .take(4)
                            .collect()
                    })
                    .unwrap_or_default();
                if tags.is_empty() && !card_sub.is_empty() {
                    tags = card_sub
                        .split('/')
                        .map(str::trim)
                        .filter(|s| !s.is_empty() && s.chars().count() <= 14)
                        .take(4)
                        .map(String::from)
                        .collect();
                }
                let comment = row
                    .get("comment")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim()
                    .to_string();
                let intro = sub
                    .get("intro")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim()
                    .to_string();
                let create_time = row
                    .get("create_time")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim();
                let date = create_time.get(0..10).unwrap_or(create_time).to_string();
                let sub_url = sub
                    .get("url")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(String::from)
                    .unwrap_or_else(|| format!("https://{t}.douban.com/subject/{sid}/"));
                items.push(json!({
                    "id": format!("{t}:{sid}"),
                    "title": title,
                    "origTitle": sub.get("original_title").and_then(|v| v.as_str()).unwrap_or("").trim(),
                    "type": *t,
                    "typeLabel": douban_type_label(t),
                    "status": st,
                    "statusLabel": status_label(st, t),
                    "cover": cover,
                    "score": score_str,
                    "stars": stars,
                    "year": year,
                    "subtitle": card_sub,
                    "tags": tags,
                    "comment": comment,
                    "summary": if !intro.is_empty() { intro } else { card_sub.clone() },
                    "progress": "",
                    "progressPct": match st { "done" => 100, "doing" => 55, _ => 0 },
                    "badge": "",
                    "date": date,
                    "url": sub_url,
                    "source": "豆瓣同步",
                }));
            }
        }
    }
    items
}

async fn douban_fetch_rss(uid: &str) -> Vec<Value> {
    let url = format!("https://www.douban.com/feed/people/{}/interests", urlencoding_seg(uid));
    let Some(xml) = http_get_text(&url, &[("accept", "application/rss+xml, text/xml")], None).await else {
        return Vec::new();
    };
    static RE_ITEM: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?s)<item>(.*?)</item>").unwrap());
    static RE_TITLE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?s)<title>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?</title>").unwrap());
    static RE_LINK: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?s)<link>(.*?)</link>").unwrap());
    static RE_DESC: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?s)<description>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?</description>").unwrap());
    static RE_IMG: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"<img[^>]+src=["']([^"']+)["']"#).unwrap());
    static RE_STAR: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"推荐:\s*(力荐|推荐|还行|较差|很差)").unwrap());
    static RE_NOTE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?s)备注:\s*(.+?)(?:</p>|<br|$)").unwrap());
    static RE_PUB: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?s)<pubDate>(.*?)</pubDate>").unwrap());

    let mut items = Vec::new();
    for (idx, cap) in RE_ITEM.captures_iter(&xml).enumerate() {
        let block = &cap[1];
        let raw_title = RE_TITLE.captures(block).map(|c| strip_html_tags(&c[1])).unwrap_or_default();
        let link = RE_LINK.captures(block).map(|c| c[1].trim().to_string()).unwrap_or_default();
        let desc = RE_DESC.captures(block).map(|c| c[1].to_string()).unwrap_or_default();
        let pub_date = RE_PUB.captures(block).map(|c| c[1].trim().to_string()).unwrap_or_default();
        if raw_title.is_empty() {
            continue;
        }
        let item_type = if link.contains("book.douban.com") {
            "book"
        } else if link.contains("music.douban.com") {
            "music"
        } else {
            "movie"
        };
        let mut status = "done";
        let mut clean_title = raw_title.clone();
        for prefix in ["最近在看", "最近在读", "想看", "想读", "想听", "在看", "在读", "在听", "看过", "读过", "听过"] {
            if let Some(rest) = raw_title.strip_prefix(prefix) {
                clean_title = rest.trim().to_string();
                if prefix.contains('想') {
                    status = "mark";
                } else if prefix.contains('在') {
                    status = "doing";
                } else {
                    status = "done";
                }
                break;
            }
        }
        if clean_title.is_empty() {
            continue;
        }
        let raw_cover = RE_IMG
            .captures(&desc)
            .map(|c| {
                c[1].replace("/s_ratio_poster/", "/l_ratio_poster/")
                    .replace("/spst/", "/lpst/")
            })
            .unwrap_or_default();
        let cover = proxy_cover_url(&raw_cover, "douban");
        let stars: i64 = RE_STAR
            .captures(&desc)
            .map(|c| match &c[1] {
                "力荐" => 5,
                "推荐" => 4,
                "还行" => 3,
                "较差" => 2,
                "很差" => 1,
                _ => 0,
            })
            .unwrap_or(0);
        let score_str = if stars > 0 {
            format!("{:.1}", (stars * 2) as f64)
        } else {
            String::new()
        };
        let comment = RE_NOTE
            .captures(&desc)
            .map(|c| strip_html_tags(&c[1]))
            .unwrap_or_default();
        let year = extract_year(&pub_date);
        items.push(json!({
            "id": format!("rss:{idx}"),
            "title": clean_title,
            "origTitle": "",
            "type": item_type,
            "typeLabel": douban_type_label(item_type),
            "status": status,
            "statusLabel": status_label(status, item_type),
            "cover": cover,
            "score": score_str,
            "stars": stars,
            "year": year,
            "subtitle": format!("{} · 豆瓣动态", douban_type_label(item_type)),
            "tags": [],
            "comment": comment,
            "summary": if !comment.is_empty() { comment.clone() } else { format!("标记为「{}」的豆瓣记录。", status_label(status, item_type)) },
            "progress": "",
            "progressPct": match status { "done" => 100, "doing" => 55, _ => 0 },
            "badge": "",
            "date": year,
            "url": link,
            "source": "豆瓣 RSS",
        }));
    }
    items
}

async fn douban_fetch_demo(types: &[&str]) -> Vec<Value> {
    let all_cols = [
        ("movie_top250", "movie", "done", 12usize),
        ("movie_showing", "movie", "doing", 6usize),
        ("book_top250", "book", "done", 8usize),
        ("music_top250", "music", "done", 6usize),
    ];
    let mut items = Vec::new();
    let mut seen = HashSet::new();
    let hdrs = [("accept", "application/json"), ("referer", "https://m.douban.com/movie/")];
    for (col_id, item_type, base_st, count) in all_cols {
        if !types.contains(&item_type) {
            continue;
        }
        let url = format!(
            "https://m.douban.com/rexxar/api/v2/subject_collection/{col_id}/items?start=0&count={count}&for_mobile=1"
        );
        let Some(json) = http_get_json(&url, &hdrs, Some(MOBILE_UA)).await else {
            continue;
        };
        let Some(rows) = json.get("subject_collection_items").and_then(|v| v.as_array()) else {
            continue;
        };
        for (idx, row) in rows.iter().enumerate() {
            let title = row.get("title").and_then(|v| v.as_str()).unwrap_or("").trim();
            let sid = row
                .get("id")
                .and_then(|v| v.as_str().map(String::from).or_else(|| v.as_i64().map(|n| n.to_string())))
                .unwrap_or_else(|| idx.to_string());
            if title.is_empty() || !seen.insert(format!("{item_type}:{sid}")) {
                continue;
            }
            let raw_cover = row
                .pointer("/cover/url")
                .or_else(|| row.pointer("/pic/large"))
                .or_else(|| row.pointer("/pic/normal"))
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let cover = proxy_cover_url(raw_cover, "douban");
            let score = row.pointer("/rating/value").and_then(|v| v.as_f64()).unwrap_or(0.0);
            let subtitle = row
                .get("card_subtitle")
                .or_else(|| row.get("info"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let desc = row
                .get("description")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let mut year = row
                .get("year")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            if year.is_empty() {
                year = extract_year(&subtitle);
            }
            let tags: Vec<String> = subtitle
                .split('/')
                .map(str::trim)
                .filter(|s| !s.is_empty() && s.chars().count() <= 14)
                .take(4)
                .map(String::from)
                .collect();
            let st = if idx >= 9 && base_st == "done" { "mark" } else { base_st };
            let sub_url = row
                .get("url")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(String::from)
                .unwrap_or_else(|| format!("https://{item_type}.douban.com/subject/{sid}/"));
            items.push(json!({
                "id": format!("{item_type}:{sid}"),
                "title": title,
                "origTitle": "",
                "type": item_type,
                "typeLabel": douban_type_label(item_type),
                "status": st,
                "statusLabel": status_label(st, item_type),
                "cover": cover,
                "score": if score > 0.0 { format!("{:.1}", score) } else { String::new() },
                "stars": if score > 0.0 { ((score / 2.0).round() as i64).clamp(1, 5) } else { 0 },
                "year": year,
                "subtitle": subtitle,
                "tags": tags,
                "comment": desc,
                "summary": if !desc.is_empty() { desc.clone() } else { subtitle.clone() },
                "progress": "",
                "progressPct": match st { "done" => 100, "doing" => 60, _ => 0 },
                "badge": "",
                "date": year,
                "url": sub_url,
                "source": "豆瓣精选",
            }));
        }
    }
    items
}

// ─── Bangumi / Bilibili Fetchers ───
async fn bilibili_fetch_follow(uid: &str, sessdata: &str, type_opt: &str) -> Vec<Value> {
    let type_codes: Vec<u8> = match type_opt {
        "1" => vec![1],
        "2" => vec![2],
        _ => vec![1, 2],
    };
    let referer = format!("https://space.bilibili.com/{}/bangumi", urlencoding_seg(uid));
    let cookie_val = if sessdata.is_empty() {
        String::new()
    } else if sessdata.contains("SESSDATA=") {
        sessdata.to_string()
    } else {
        format!("SESSDATA={sessdata}")
    };
    let mut items = Vec::new();
    let mut seen = HashSet::new();
    static RE_EP: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"第\s*(\d+)").unwrap());

    for t_code in type_codes {
        for f_status in [2u8, 3u8, 1u8] {
            let url = format!(
                "https://api.bilibili.com/x/space/bangumi/follow/list?type={t_code}&follow_status={f_status}&pn=1&ps=24&vmid={}",
                urlencoding_seg(uid)
            );
            let mut hdrs: Vec<(&str, &str)> = vec![
                ("accept", "application/json"),
                ("referer", &referer),
            ];
            if !cookie_val.is_empty() {
                hdrs.push(("cookie", &cookie_val));
            }
            let Some(json) = http_get_json(&url, &hdrs, Some(DESKTOP_UA)).await else {
                continue;
            };
            if json.get("code").and_then(|v| v.as_i64()) != Some(0) {
                continue;
            }
            let Some(list) = json.pointer("/data/list").and_then(|v| v.as_array()) else {
                continue;
            };
            for row in list {
                let sid = row
                    .get("season_id")
                    .or_else(|| row.get("media_id"))
                    .and_then(|v| v.as_i64().map(|n| n.to_string()).or_else(|| v.as_str().map(String::from)))
                    .unwrap_or_default();
                let title = row.get("title").and_then(|v| v.as_str()).unwrap_or("").trim();
                if title.is_empty() {
                    continue;
                }
                let dedup = if !sid.is_empty() { sid.clone() } else { title.to_string() };
                if !seen.insert(dedup) {
                    continue;
                }
                let raw_cover = row.get("cover").and_then(|v| v.as_str()).unwrap_or("");
                let cover = proxy_cover_url(raw_cover, "bilibili");
                let fs_num = row.get("follow_status").and_then(|v| v.as_u64()).unwrap_or(f_status as u64);
                let st_key = match fs_num {
                    1 => "mark",
                    3 => "done",
                    _ => "doing",
                };
                let type_key = if t_code == 2 { "drama" } else { "anime" };
                let type_label = row
                    .get("season_type_name")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or(if t_code == 2 { "追剧" } else { "番剧" });
                let progress = row.get("progress").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
                let total_count = row.get("total_count").and_then(|v| v.as_i64()).unwrap_or(0);
                let index_show = row
                    .pointer("/new_ep/index_show")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim()
                    .to_string();
                let mut pct: i64 = match st_key {
                    "done" => 100,
                    "mark" => 0,
                    _ => 45,
                };
                if total_count > 0 {
                    if let Some(cap) = RE_EP.captures(&progress)
                        && let Ok(ep) = cap[1].parse::<i64>()
                    {
                        pct = ((ep * 100) / total_count).clamp(5, 100);
                    }
                }
                let areas: Vec<String> = row
                    .get("areas")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|a| a.get("name").and_then(|n| n.as_str()).map(|s| s.trim().to_string()))
                            .filter(|s| !s.is_empty())
                            .take(2)
                            .collect()
                    })
                    .unwrap_or_default();
                let styles: Vec<String> = row
                    .get("styles")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|s| s.as_str().map(|x| x.trim().to_string()))
                            .filter(|s| !s.is_empty())
                            .take(4)
                            .collect()
                    })
                    .unwrap_or_default();
                let score_val = row.pointer("/rating/score").and_then(|v| v.as_f64()).unwrap_or(0.0);
                let release = row
                    .pointer("/publish/release_date_show")
                    .or_else(|| row.pointer("/publish/pub_time"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let year = extract_year(release);
                let mut sub_parts = vec![type_label.to_string()];
                if !areas.is_empty() {
                    sub_parts.push(areas.join(" / "));
                }
                if !index_show.is_empty() {
                    sub_parts.push(index_show.clone());
                } else if total_count > 0 {
                    sub_parts.push(format!("全{total_count}话"));
                }
                let item_url = row
                    .get("url")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(String::from)
                    .unwrap_or_else(|| {
                        if !sid.is_empty() {
                            format!("https://www.bilibili.com/bangumi/play/ss{sid}")
                        } else {
                            String::new()
                        }
                    });
                items.push(json!({
                    "id": format!("bili:{sid}"),
                    "title": title,
                    "origTitle": row.get("subtitle").and_then(|v| v.as_str()).unwrap_or("").trim(),
                    "type": type_key,
                    "typeLabel": type_label,
                    "status": st_key,
                    "statusLabel": status_label(st_key, "movie"),
                    "cover": cover,
                    "score": if score_val > 0.0 { format!("{:.1}", score_val) } else { String::new() },
                    "stars": if score_val > 0.0 { ((score_val / 2.0).round() as i64).clamp(1, 5) } else { 0 },
                    "year": year,
                    "subtitle": sub_parts.join(" · "),
                    "tags": styles,
                    "comment": "",
                    "summary": row.get("evaluate").and_then(|v| v.as_str()).unwrap_or("").trim(),
                    "progress": if !progress.is_empty() { progress } else if !index_show.is_empty() { index_show } else { status_label(st_key, "movie").to_string() },
                    "progressPct": pct,
                    "badge": row.get("badge").and_then(|v| v.as_str()).unwrap_or("").trim(),
                    "date": year,
                    "url": item_url,
                    "source": "B站追番",
                }));
            }
        }
    }
    items
}

async fn bangumi_tv_fetch(username: &str) -> Vec<Value> {
    let url = format!(
        "https://api.bgm.tv/v0/users/{}/collections?subject_type=2&limit=48&offset=0",
        urlencoding_seg(username)
    );
    let Some(json) = http_get_json(&url, &[("accept", "application/json")], Some("blackH/2.0 (https://abohe.cn)")).await else {
        return Vec::new();
    };
    let Some(rows) = json.get("data").and_then(|v| v.as_array()) else {
        return Vec::new();
    };
    let mut items = Vec::new();
    for row in rows {
        let Some(sub) = row.get("subject") else {
            continue;
        };
        let sid = sub
            .get("id")
            .or_else(|| row.get("subject_id"))
            .and_then(|v| v.as_i64().map(|n| n.to_string()).or_else(|| v.as_str().map(String::from)))
            .unwrap_or_default();
        let name_cn = sub.get("name_cn").and_then(|v| v.as_str()).unwrap_or("").trim();
        let name_orig = sub.get("name").and_then(|v| v.as_str()).unwrap_or("").trim();
        let title = if !name_cn.is_empty() { name_cn } else { name_orig };
        if title.is_empty() {
            continue;
        }
        let raw_cover = sub
            .pointer("/images/large")
            .or_else(|| sub.pointer("/images/common"))
            .or_else(|| sub.pointer("/images/medium"))
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let cover = proxy_cover_url(raw_cover, "bgm");
        let st_key = match row.get("type").and_then(|v| v.as_i64()).unwrap_or(2) {
            1 | 5 => "mark",
            3 | 4 => "doing",
            _ => "done",
        };
        let ep_status = row.get("ep_status").and_then(|v| v.as_i64()).unwrap_or(0);
        let eps = sub.get("eps").and_then(|v| v.as_i64()).unwrap_or(0);
        let pct = if st_key == "done" {
            100
        } else if eps > 0 {
            ((ep_status * 100) / eps).clamp(0, 100)
        } else if st_key == "doing" {
            40
        } else {
            0
        };
        let progress = if eps > 0 {
            format!("看到第 {ep_status} / {eps} 话")
        } else if ep_status > 0 {
            format!("看到第 {ep_status} 话")
        } else {
            status_label(st_key, "movie").to_string()
        };
        let score_val = sub.get("score").and_then(|v| v.as_f64()).unwrap_or(0.0);
        let my_rate = row.get("rate").and_then(|v| v.as_i64()).unwrap_or(0);
        let date_raw = sub.get("date").and_then(|v| v.as_str()).unwrap_or("").trim();
        let year = extract_year(date_raw);
        let updated = row
            .get("updated_at")
            .and_then(|v| v.as_str())
            .unwrap_or(date_raw)
            .trim();
        let date = updated.get(0..10).unwrap_or(updated).to_string();
        let tags: Vec<String> = sub
            .get("tags")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|t| t.get("name").and_then(|n| n.as_str()).map(|s| s.trim().to_string()))
                    .filter(|s| !s.is_empty())
                    .take(4)
                    .collect()
            })
            .unwrap_or_default();
        let mut sub_parts = Vec::new();
        if !date_raw.is_empty() {
            sub_parts.push(date_raw.to_string());
        }
        if eps > 0 {
            sub_parts.push(format!("全{eps}话"));
        }
        items.push(json!({
            "id": format!("bgm:{sid}"),
            "title": title,
            "origTitle": if name_orig != title { name_orig } else { "" },
            "type": "anime",
            "typeLabel": "番剧",
            "status": st_key,
            "statusLabel": status_label(st_key, "movie"),
            "cover": cover,
            "score": if score_val > 0.0 { format!("{:.1}", score_val) } else if my_rate > 0 { format!("{:.1}", my_rate as f64) } else { String::new() },
            "stars": if my_rate > 0 { ((my_rate as f64 / 2.0).round() as i64).clamp(1, 5) } else if score_val > 0.0 { ((score_val / 2.0).round() as i64).clamp(1, 5) } else { 0 },
            "year": year,
            "subtitle": sub_parts.join(" · "),
            "tags": tags,
            "comment": row.get("comment").and_then(|v| v.as_str()).unwrap_or("").trim(),
            "summary": sub.get("short_summary").and_then(|v| v.as_str()).unwrap_or("").trim(),
            "progress": progress,
            "progressPct": pct,
            "badge": "",
            "date": date,
            "url": if !sid.is_empty() { format!("https://bgm.tv/subject/{sid}") } else { String::new() },
            "source": "Bangumi",
        }));
    }
    items
}

async fn bilibili_fetch_demo() -> Vec<Value> {
    let sources = [
        ("https://api.bilibili.com/pgc/web/rank/list?day=3&season_type=1", "anime", "番剧"),
        ("https://api.bilibili.com/pgc/web/rank/list?day=3&season_type=4", "drama", "国创"),
    ];
    let hdrs = [("accept", "application/json"), ("referer", "https://www.bilibili.com/")];
    let mut items = Vec::new();
    let mut seen = HashSet::new();
    let cur_year = chrono::Utc::now().format("%Y").to_string();

    for (url, item_type, type_label) in sources {
        let Some(json) = http_get_json(url, &hdrs, Some(DESKTOP_UA)).await else {
            continue;
        };
        let Some(list) = json.pointer("/result/list").and_then(|v| v.as_array()) else {
            continue;
        };
        for (idx, row) in list.iter().take(12).enumerate() {
            let sid = row
                .get("season_id")
                .and_then(|v| v.as_i64().map(|n| n.to_string()).or_else(|| v.as_str().map(String::from)))
                .unwrap_or_else(|| idx.to_string());
            let title = row.get("title").and_then(|v| v.as_str()).unwrap_or("").trim();
            if title.is_empty() || !seen.insert(sid.clone()) {
                continue;
            }
            let raw_cover = row.get("cover").and_then(|v| v.as_str()).unwrap_or("");
            let cover = proxy_cover_url(raw_cover, "bilibili");
            let index_show = row
                .pointer("/new_ep/index_show")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let rating_str = row.get("rating").and_then(|v| v.as_str()).unwrap_or("").trim();
            let score_val = rating_str.parse::<f64>().unwrap_or(0.0);
            let st = if idx < 5 { "doing" } else if idx < 9 { "done" } else { "mark" };
            let pct: i64 = match st {
                "done" => 100,
                "doing" => (42 + ((idx as i64 * 13) % 44)).clamp(15, 92),
                _ => 0,
            };
            let badge = row.get("badge").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            let mut tags = vec![type_label.to_string()];
            if !badge.is_empty() {
                tags.push(badge.clone());
            }
            let desc = row.get("desc").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            let item_url = row
                .get("url")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(String::from)
                .unwrap_or_else(|| format!("https://www.bilibili.com/bangumi/play/ss{sid}"));
            items.push(json!({
                "id": format!("rank:{sid}"),
                "title": title,
                "origTitle": "",
                "type": item_type,
                "typeLabel": type_label,
                "status": st,
                "statusLabel": status_label(st, "movie"),
                "cover": cover,
                "score": if score_val > 0.0 { format!("{:.1}", score_val) } else { String::new() },
                "stars": if score_val > 0.0 { ((score_val / 2.0).round() as i64).clamp(1, 5) } else { 4 },
                "year": cur_year,
                "subtitle": if !index_show.is_empty() { format!("{type_label} · {index_show}") } else { type_label.to_string() },
                "tags": tags,
                "comment": "",
                "summary": if !desc.is_empty() { desc } else { format!("{type_label}热门榜单作品 · {index_show}") },
                "progress": if !index_show.is_empty() { index_show } else { status_label(st, "movie").to_string() },
                "progressPct": pct,
                "badge": badge,
                "date": cur_year,
                "url": item_url,
                "source": "B站热门番剧",
            }));
        }
    }
    items
}

async fn fetch_custom_feed(feed_url: &str, kind: &str) -> Vec<Value> {
    if !is_safe_external_url(feed_url) {
        return Vec::new();
    }
    let Some(val) = http_get_json(feed_url, &[("accept", "application/json")], None).await else {
        return Vec::new();
    };
    let rows = if let Some(arr) = val.as_array() {
        arr.clone()
    } else if let Some(arr) = val.get("items").or_else(|| val.get("data")).and_then(|v| v.as_array()) {
        arr.clone()
    } else {
        Vec::new()
    };
    rows.iter()
        .enumerate()
        .filter_map(|(idx, r)| normalize_custom_row(r, kind, idx, "JSON Feed"))
        .collect()
}

fn fallback_demo_items(kind: &str) -> Vec<Value> {
    if kind == "bangumi" {
        vec![
            json!({"id":"demo:bgm1","title":"葬送的芙莉莲","origTitle":"葬送のフリーレン","type":"anime","typeLabel":"番剧","status":"done","statusLabel":"看过","cover":"/themes/blackh/assets/samples/lead-sea-steps.jpg","score":"9.8","stars":5,"year":"2023","subtitle":"番剧 · 日本 · 全28话","tags":["奇幻","治愈","公路"],"comment":"漫长生命里的温柔回望，配乐与留白都很克制。","summary":"勇者一行打倒魔王后，精灵魔法使芙莉莲踏上重新认识人类的旅程。","progress":"全28话","progressPct":100,"badge":"独家","date":"2024-03-22","url":"https://www.bilibili.com/","source":"示例番剧"}),
            json!({"id":"demo:bgm2","title":"孤独摇滚！","origTitle":"ぼっち・ざ・ろっく！","type":"anime","typeLabel":"番剧","status":"doing","statusLabel":"在看","cover":"/themes/blackh/assets/samples/art-night-city.jpg","score":"9.7","stars":5,"year":"2022","subtitle":"番剧 · 日本 · 全12话","tags":["音乐","日常","喜剧"],"comment":"社恐吉他手与下北泽 Livehouse 的热烈青春。","summary":"极度怕生的后藤一里加入结束乐队，在演出与排练中一点点长大。","progress":"看到第 8 / 12 话","progressPct":67,"badge":"高分","date":"2024-08-15","url":"https://www.bilibili.com/","source":"示例番剧"}),
            json!({"id":"demo:bgm3","title":"时光代理人","origTitle":"LINK CLICK","type":"drama","typeLabel":"国创","status":"mark","statusLabel":"想看","cover":"/themes/blackh/assets/samples/photo-2.jpg","score":"9.6","stars":5,"year":"2021","subtitle":"国创 · 中国大陆 · 全11话","tags":["悬疑","奇幻","国创"],"comment":"","summary":"照相馆里的两位搭档借照片进入过去，在微小缝隙里守住委托人的遗憾。","progress":"尚未开看","progressPct":0,"badge":"国创","date":"2024-11-01","url":"https://www.bilibili.com/","source":"示例番剧"}),
        ]
    } else {
        vec![
            json!({"id":"demo:db1","title":"海街日记","origTitle":"海街diary","type":"movie","typeLabel":"电影","status":"done","statusLabel":"看过","cover":"/themes/blackh/assets/samples/lead-sea-steps.jpg","score":"8.8","stars":5,"year":"2015","subtitle":"2015 / 日本 / 剧情 家庭 / 是枝裕和","tags":["日本","家庭","治愈"],"comment":"镰仓的梅子酒、老木屋与海岸电车，安静又绵长。","summary":"生活在镰仓的三姐妹在父亲葬礼上接回同父异母的妹妹，在四季流转中成为真正的家人。","progress":"","progressPct":100,"badge":"","date":"2024-09-12","url":"https://movie.douban.com/","source":"示例书影音"}),
            json!({"id":"demo:db2","title":"悉达多","origTitle":"Siddhartha","type":"book","typeLabel":"读书","status":"doing","statusLabel":"在读","cover":"/themes/blackh/assets/samples/art-warm-coffee.jpg","score":"9.3","stars":5,"year":"1922","subtitle":"赫尔曼·黑塞 / 德国 / 哲学 文学","tags":["文学","哲学","德国"],"comment":"河水同时在源头与入海口，每一次重读都有不同的平静。","summary":"婆罗门之子悉达多一生经历苦行、尘世与摆渡，最终在河水声中抵达圆满。","progress":"","progressPct":58,"badge":"","date":"2024-10-03","url":"https://book.douban.com/","source":"示例书影音"}),
            json!({"id":"demo:db3","title":"Fantaisie","origTitle":"Ryuichi Sakamoto","type":"music","typeLabel":"音乐","status":"done","statusLabel":"听过","cover":"/themes/blackh/assets/samples/photo-4.jpg","score":"9.4","stars":5,"year":"2017","subtitle":"坂本龙一 / 电子 氛围钢琴","tags":["钢琴","氛围","配乐"],"comment":"写字与雨天最常循环的一张唱片。","summary":"极简钢琴与自然采样交织而成的静谧声音空间。","progress":"","progressPct":100,"badge":"","date":"2024-11-10","url":"https://music.douban.com/","source":"示例书影音"}),
        ]
    }
}

fn urlencoding_seg(s: &str) -> String {
    url::form_urlencoded::byte_serialize(s.as_bytes()).collect()
}

// ─── Handler: GET /api/v1/media ───
pub async fn media_list_handler(
    State(ctx): State<AppCtx>,
    Query(params): Query<HashMap<String, String>>,
) -> Response {
    let kind = match params.get("kind").map(|s| s.trim().to_ascii_lowercase()).as_deref() {
        Some("bangumi") | Some("bilibili") => "bangumi",
        _ => "douban",
    };
    let force_refresh = matches!(
        params.get("refresh").map(String::as_str),
        Some("1") | Some("true")
    );
    let cfg = active_theme_config(&ctx);
    let show_demo = cfg_str(&cfg, "mediaShowDemo", "1") != "0";

    let cache_key = if kind == "douban" {
        format!(
            "douban|{}|{}|{}|{}|{}|{}",
            cfg_str(&cfg, "doubanUid", ""),
            cfg_str(&cfg, "doubanCookie", "").len(),
            cfg_str(&cfg, "doubanTypes", "all"),
            cfg_str(&cfg, "doubanFeedUrl", ""),
            cfg_str(&cfg, "doubanManualItems", "").len(),
            show_demo
        )
    } else {
        format!(
            "bangumi|{}|{}|{}|{}|{}|{}|{}|{}",
            cfg_str(&cfg, "bangumiSource", "auto"),
            cfg_str(&cfg, "bilibiliUid", ""),
            cfg_str(&cfg, "bilibiliSessdata", "").len(),
            cfg_str(&cfg, "bilibiliBangumiType", "both"),
            cfg_str(&cfg, "bangumiUsername", ""),
            cfg_str(&cfg, "bangumiFeedUrl", ""),
            cfg_str(&cfg, "bangumiManualItems", "").len(),
            show_demo
        )
    };

    if !force_refresh
        && let Some(hit) = cache_get(&LIST_CACHE, &cache_key, 1800)
    {
        return json_resp(StatusCode::OK, json!({"code": 0, "data": hit}), 120);
    }

    let mut items: Vec<Value> = Vec::new();
    let mut source_label = String::new();
    let mut is_demo = false;

    if kind == "douban" {
        let manual = parse_manual_items(&cfg_str(&cfg, "doubanManualItems", ""), "douban");
        let uid = cfg_str(&cfg, "doubanUid", "");
        let cookie = cfg_str(&cfg, "doubanCookie", "");
        let feed_url = cfg_str(&cfg, "doubanFeedUrl", "");
        let type_mode = cfg_str(&cfg, "doubanTypes", "all");
        let types: Vec<&str> = match type_mode.as_str() {
            "movie" => vec!["movie"],
            "book" => vec!["book"],
            "movie_book" => vec!["movie", "book"],
            _ => vec!["movie", "book", "music"],
        };

        let mut synced = Vec::new();
        if !uid.is_empty() && uid.len() <= 64 && uid.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.')) {
            synced = douban_fetch_rexxar(&uid, &cookie, &types).await;
            if !synced.is_empty() {
                source_label = format!("豆瓣用户 · {uid}");
            } else {
                synced = douban_fetch_rss(&uid).await;
                if !synced.is_empty() {
                    source_label = format!("豆瓣 RSS · {uid}");
                }
            }
        }
        if synced.is_empty() && !feed_url.is_empty() {
            synced = fetch_custom_feed(&feed_url, "douban").await;
            if !synced.is_empty() {
                source_label = "自定义 JSON Feed".into();
            }
        }
        items.extend(manual);
        items.extend(synced);
        if items.is_empty() && show_demo {
            let demo = douban_fetch_demo(&types).await;
            is_demo = true;
            if !demo.is_empty() {
                items = demo;
                source_label = "豆瓣高分精选".into();
            } else {
                items = fallback_demo_items("douban");
                source_label = "内置书影音精选".into();
            }
        } else if source_label.is_empty() && !items.is_empty() {
            source_label = "手动收录".into();
        }
    } else {
        let manual = parse_manual_items(&cfg_str(&cfg, "bangumiManualItems", ""), "bangumi");
        let pref = cfg_str(&cfg, "bangumiSource", "auto");
        let bili_uid = cfg_str(&cfg, "bilibiliUid", "");
        let bili_sess = cfg_str(&cfg, "bilibiliSessdata", "");
        let bili_type = cfg_str(&cfg, "bilibiliBangumiType", "both");
        let bgm_user = cfg_str(&cfg, "bangumiUsername", "");
        let feed_url = cfg_str(&cfg, "bangumiFeedUrl", "");

        let mut synced = Vec::new();
        let valid_bili = !bili_uid.is_empty() && bili_uid.len() <= 16 && bili_uid.chars().all(|c| c.is_ascii_digit());
        let valid_bgm = !bgm_user.is_empty() && bgm_user.len() <= 36 && bgm_user.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.'));

        if pref == "bangumi" {
            if valid_bgm {
                synced = bangumi_tv_fetch(&bgm_user).await;
                if !synced.is_empty() {
                    source_label = format!("Bangumi · {bgm_user}");
                }
            }
            if synced.is_empty() && valid_bili {
                synced = bilibili_fetch_follow(&bili_uid, &bili_sess, &bili_type).await;
                if !synced.is_empty() {
                    source_label = format!("B站追番 · UID {bili_uid}");
                }
            }
        } else {
            if valid_bili {
                synced = bilibili_fetch_follow(&bili_uid, &bili_sess, &bili_type).await;
                if !synced.is_empty() {
                    source_label = format!("B站追番 · UID {bili_uid}");
                }
            }
            if synced.is_empty() && valid_bgm {
                synced = bangumi_tv_fetch(&bgm_user).await;
                if !synced.is_empty() {
                    source_label = format!("Bangumi · {bgm_user}");
                }
            }
        }
        if synced.is_empty() && !feed_url.is_empty() {
            synced = fetch_custom_feed(&feed_url, "bangumi").await;
            if !synced.is_empty() {
                source_label = "自定义 JSON Feed".into();
            }
        }
        items.extend(manual);
        items.extend(synced);
        if items.is_empty() && show_demo {
            let demo = bilibili_fetch_demo().await;
            is_demo = true;
            if !demo.is_empty() {
                items = demo;
                source_label = "B站热门番剧".into();
            } else {
                items = fallback_demo_items("bangumi");
                source_label = "内置番剧精选".into();
            }
        } else if source_label.is_empty() && !items.is_empty() {
            source_label = "手动收录".into();
        }
    }

    let payload = json!({
        "kind": kind,
        "items": items,
        "sourceLabel": source_label,
        "isDemo": is_demo,
        "updatedAt": chrono::Utc::now().timestamp(),
    });
    if !items.is_empty() {
        cache_put(&LIST_CACHE, &cache_key, payload.clone(), 48);
    }
    json_resp(StatusCode::OK, json!({"code": 0, "data": payload}), 120)
}

// ─── Handler: GET /api/v1/media/cover ───
pub async fn media_cover_handler(Query(params): Query<HashMap<String, String>>) -> Response {
    let raw_url = params.get("url").map(|s| s.trim()).unwrap_or("");
    let ref_kind = params.get("ref").map(|s| s.trim()).unwrap_or("douban");
    let norm = normalize_https(raw_url);
    let Ok(parsed) = url::Url::parse(&norm) else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    if !matches!(parsed.scheme(), "http" | "https") {
        return StatusCode::BAD_REQUEST.into_response();
    }
    let Some(host) = parsed.host_str() else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    if !allowed_cover_host(host) {
        return StatusCode::FORBIDDEN.into_response();
    }

    if let Ok(guard) = COVER_CACHE.lock()
        && let Some(hit) = guard.get(&norm)
        && hit.at.elapsed().as_secs() < 86400 * 3
    {
        return Response::builder()
            .status(StatusCode::OK)
            .header("content-type", hit.content_type.as_str())
            .header("cache-control", "public, max-age=2592000, immutable")
            .body(Body::from(hit.bytes.clone()))
            .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
    }

    let referer = match ref_kind {
        "bilibili" => "https://www.bilibili.com/",
        "bgm" => "https://bgm.tv/",
        _ => "https://movie.douban.com/",
    };
    let resp = MEDIA_CLIENT
        .get(&norm)
        .header("referer", referer)
        .header("accept", "image/avif,image/webp,image/apng,image/*,*/*;q=0.8")
        .send()
        .await;
    let Ok(resp) = resp else {
        return StatusCode::BAD_GATEWAY.into_response();
    };
    if !resp.status().is_success() {
        return StatusCode::BAD_GATEWAY.into_response();
    }
    let ctype = resp
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("image/jpeg")
        .to_string();
    if !ctype.to_ascii_lowercase().starts_with("image/") {
        return StatusCode::BAD_GATEWAY.into_response();
    }
    let Ok(bytes) = resp.bytes().await else {
        return StatusCode::BAD_GATEWAY.into_response();
    };
    if bytes.is_empty() || bytes.len() > 5 * 1024 * 1024 {
        return StatusCode::BAD_GATEWAY.into_response();
    }
    let vec_bytes = bytes.to_vec();
    if let Ok(mut guard) = COVER_CACHE.lock() {
        if guard.len() > 360 {
            guard.clear();
        }
        guard.insert(
            norm,
            CoverEntry {
                at: Instant::now(),
                content_type: ctype.clone(),
                bytes: vec_bytes.clone(),
            },
        );
    }
    Response::builder()
        .status(StatusCode::OK)
        .header("content-type", ctype)
        .header("cache-control", "public, max-age=2592000, immutable")
        .body(Body::from(vec_bytes))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

// ─── Handler: GET /api/v1/media/reviews ───
pub async fn media_reviews_handler(Query(params): Query<HashMap<String, String>>) -> Response {
    let kind = match params.get("kind").map(|s| s.trim().to_ascii_lowercase()).as_deref() {
        Some("bangumi") | Some("bilibili") => "bangumi",
        _ => "douban",
    };
    let item_id = params.get("id").map(|s| s.trim()).unwrap_or("");
    let item_type = params.get("type").map(|s| s.trim()).unwrap_or("movie");
    let item_url = params.get("url").map(|s| s.trim()).unwrap_or("");

    let cache_key = format!("rev|{kind}|{item_id}|{item_type}|{item_url}");
    if let Some(hit) = cache_get(&REVIEW_CACHE, &cache_key, 86400) {
        return json_resp(StatusCode::OK, json!({"code": 0, "data": {"reviews": hit}}), 3600);
    }

    let mut reviews: Vec<Value> = Vec::new();
    static RE_DB_ID: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?:movie|book|music):(\d+)").unwrap());
    static RE_SUB_URL: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"/subject/(\d+)").unwrap());
    static RE_BILI_ID: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?:bili|rank):(\d+)").unwrap());
    static RE_SS_URL: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"/bangumi/play/ss(\d+)").unwrap());
    static RE_EMOJI: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\[[^\[\]]{1,12}\]").unwrap());

    if kind == "douban" {
        let sub_type = match item_type {
            "book" => "book",
            "music" => "music",
            _ => "movie",
        };
        let sid = RE_DB_ID
            .captures(item_id)
            .or_else(|| RE_SUB_URL.captures(item_url))
            .map(|c| c[1].to_string())
            .unwrap_or_default();
        if !sid.is_empty() {
            let api_url = format!(
                "https://m.douban.com/rexxar/api/v2/{sub_type}/{sid}/interests?count=8&order_by=hot&start=0&for_mobile=1"
            );
            let referer = format!("https://m.douban.com/{sub_type}/subject/{sid}/");
            if let Some(json) = http_get_json(
                &api_url,
                &[("accept", "application/json"), ("referer", &referer)],
                Some(MOBILE_UA),
            )
            .await
                && let Some(list) = json.get("interests").and_then(|v| v.as_array())
            {
                for row in list {
                    let raw = row.get("comment").and_then(|v| v.as_str()).unwrap_or("");
                    let txt: String = raw.split_whitespace().collect::<Vec<_>>().join(" ");
                    if txt.chars().count() < 6 {
                        continue;
                    }
                    let u_name = row.pointer("/user/name").and_then(|v| v.as_str()).unwrap_or("豆瓣友邻").trim();
                    let stars = row
                        .pointer("/rating/value")
                        .and_then(|v| v.as_f64())
                        .map(|n| (n.round() as i64).clamp(1, 5))
                        .unwrap_or(0);
                    let votes = row.get("vote_count").and_then(|v| v.as_i64()).unwrap_or(0);
                    let date = row
                        .get("create_time")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .get(0..10)
                        .unwrap_or("");
                    reviews.push(json!({
                        "user": u_name,
                        "stars": stars,
                        "likes": format_likes(votes),
                        "date": date,
                        "text": truncate_chars(&txt, 150),
                    }));
                    if reviews.len() >= 4 {
                        break;
                    }
                }
            }
        }
    } else {
        let season_id = RE_BILI_ID
            .captures(item_id)
            .or_else(|| RE_SS_URL.captures(item_url))
            .map(|c| c[1].to_string())
            .unwrap_or_default();
        if !season_id.is_empty() {
            let hdrs = [("accept", "application/json"), ("referer", "https://www.bilibili.com/")];
            let s_url = format!("https://api.bilibili.com/pgc/view/web/season?season_id={season_id}");
            let mut media_id = String::new();
            let mut first_aid = String::new();
            if let Some(s_json) = http_get_json(&s_url, &hdrs, Some(DESKTOP_UA)).await
                && let Some(res) = s_json.get("result")
            {
                media_id = res
                    .get("media_id")
                    .and_then(|v| v.as_i64().map(|n| n.to_string()).or_else(|| v.as_str().map(String::from)))
                    .unwrap_or_default();
                first_aid = res
                    .pointer("/episodes/0/aid")
                    .and_then(|v| v.as_i64().map(|n| n.to_string()).or_else(|| v.as_str().map(String::from)))
                    .unwrap_or_default();
            }
            let mut seen_texts = HashSet::new();
            if !first_aid.is_empty() {
                let rep_url = format!("https://api.bilibili.com/x/v2/reply?type=1&oid={first_aid}&sort=2&ps=6");
                if let Some(rep_json) = http_get_json(&rep_url, &hdrs, Some(DESKTOP_UA)).await
                    && let Some(replies) = rep_json.pointer("/data/replies").and_then(|v| v.as_array())
                {
                    for r in replies {
                        let raw = r.pointer("/content/message").and_then(|v| v.as_str()).unwrap_or("");
                        let cleaned = RE_EMOJI.replace_all(raw, "");
                        let txt: String = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
                        if txt.chars().count() < 10 || !seen_texts.insert(txt.clone()) {
                            continue;
                        }
                        let ctime = r.get("ctime").and_then(|v| v.as_i64()).unwrap_or(0);
                        let date = chrono::DateTime::from_timestamp(ctime, 0)
                            .map(|dt| dt.format("%Y-%m-%d").to_string())
                            .unwrap_or_default();
                        reviews.push(json!({
                            "user": r.pointer("/member/uname").and_then(|v| v.as_str()).unwrap_or("B站观众").trim(),
                            "stars": 5,
                            "likes": format_likes(r.get("like").and_then(|v| v.as_i64()).unwrap_or(0)),
                            "date": date,
                            "text": truncate_chars(&txt, 150),
                        }));
                        if reviews.len() >= 2 {
                            break;
                        }
                    }
                }
            }
            if !media_id.is_empty() && reviews.len() < 4 {
                let rev_url = format!("https://api.bilibili.com/pgc/review/short/list?media_id={media_id}&ps=10&sort=0");
                if let Some(rev_json) = http_get_json(&rev_url, &hdrs, Some(DESKTOP_UA)).await
                    && let Some(r_list) = rev_json.pointer("/data/list").and_then(|v| v.as_array())
                {
                    for r in r_list {
                        let raw = r.get("content").and_then(|v| v.as_str()).unwrap_or("");
                        let txt: String = raw.split_whitespace().collect::<Vec<_>>().join(" ");
                        if txt.chars().count() < 10 || !seen_texts.insert(txt.clone()) {
                            continue;
                        }
                        let score10 = r.get("score").and_then(|v| v.as_i64()).unwrap_or(10);
                        let ctime = r.get("ctime").and_then(|v| v.as_i64()).unwrap_or(0);
                        let date = chrono::DateTime::from_timestamp(ctime, 0)
                            .map(|dt| dt.format("%Y-%m-%d").to_string())
                            .unwrap_or_default();
                        reviews.push(json!({
                            "user": r.pointer("/author/uname").and_then(|v| v.as_str()).unwrap_or("B站追番党").trim(),
                            "stars": ((score10 as f64 / 2.0).round() as i64).clamp(1, 5),
                            "likes": format_likes(r.pointer("/stat/likes").and_then(|v| v.as_i64()).unwrap_or(0)),
                            "date": date,
                            "text": truncate_chars(&txt, 150),
                        }));
                        if reviews.len() >= 4 {
                            break;
                        }
                    }
                }
            }
        }
    }

    let val = Value::Array(reviews);
    cache_put(&REVIEW_CACHE, &cache_key, val.clone(), 500);
    json_resp(StatusCode::OK, json!({"code": 0, "data": {"reviews": val}}), 3600)
}
