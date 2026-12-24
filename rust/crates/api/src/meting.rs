//! Built-in Meting endpoint for the blackH theme.
//! Ported from blackH `meting.php`: NetEase / QQ Music direct APIs with
//! server-side cookie + bitrate support, plus upstream fallback for other platforms.
//! KuGou / KuWo direct adapters, NetEase EAPI search and Tencent search are ported
//! from ELDment/meting v1.6.3 (MIT; upstream metowolf/Meting).

use crate::helpers::header;
use aes::Aes128;
use aes::cipher::{BlockEncrypt, KeyInit, generic_array::GenericArray};
use axum::body::Body;
use axum::extract::{Query, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use base64::Engine as _;
use lill_core::db::AppCtx;
use md5::{Digest as Md5Digest, Md5};
use regex::Regex;
use rusqlite::OptionalExtension;
use serde_json::{Map, Value, json};
use sha2::Sha256;
use std::collections::HashMap;
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, Instant};

const UA: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
const DEFAULT_UPSTREAM: &str = "https://api.injahow.cn/meting/";
const SELF_ENDPOINT: &str = "/api/v1/meting";

static API_CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(20))
        .user_agent(UA)
        .build()
        .unwrap_or_else(|_| reqwest::Client::new())
});

static STREAM_CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .user_agent(UA)
        .build()
        .unwrap_or_else(|_| reqwest::Client::new())
});

static NO_REDIRECT_CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(20))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent(UA)
        .build()
        .unwrap_or_else(|_| reqwest::Client::new())
});

struct CacheEntry {
    at: Instant,
    value: String,
}

struct CacheState {
    entries: HashMap<String, CacheEntry>,
    kv: HashMap<String, String>,
}

static CACHE: LazyLock<Mutex<CacheState>> = LazyLock::new(|| {
    Mutex::new(CacheState {
        entries: HashMap::new(),
        kv: HashMap::new(),
    })
});

fn cache_get(key: &str, ttl: u64) -> Option<String> {
    let guard = CACHE.lock().ok()?;
    let entry = guard.entries.get(key)?;
    if entry.at.elapsed().as_secs() > ttl {
        return None;
    }
    Some(entry.value.clone())
}

fn cache_put(key: &str, value: &str) {
    if let Ok(mut guard) = CACHE.lock() {
        if guard.entries.len() > 2000 {
            guard.entries.clear();
        }
        guard.entries.insert(
            key.to_string(),
            CacheEntry {
                at: Instant::now(),
                value: value.to_string(),
            },
        );
    }
}

fn kv_get(key: &str) -> Option<String> {
    CACHE.lock().ok()?.kv.get(key).cloned()
}

fn kv_set(key: &str, value: &str) {
    if let Ok(mut guard) = CACHE.lock() {
        if guard.kv.len() > 4000 {
            guard.kv.clear();
        }
        guard.kv.insert(key.to_string(), value.to_string());
    }
}

fn vstr(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Number(n) => n.to_string(),
        Value::Bool(b) => b.to_string(),
        _ => String::new(),
    }
}

fn s_at(v: &Value, keys: &[&str]) -> String {
    keys.iter()
        .find_map(|k| v.get(*k))
        .map(vstr)
        .unwrap_or_default()
}

fn strip_https(u: &str) -> String {
    let t = u.trim();
    if let Some(rest) = t.strip_prefix("http:") {
        format!("https:{rest}")
    } else {
        t.to_string()
    }
}

fn html_unescape(s: &str) -> String {
    s.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&#039;", "'")
        .replace("&apos;", "'")
        .replace("&nbsp;", " ")
}

fn build_qs(pairs: &[(&str, String)]) -> String {
    let mut ser = url::form_urlencoded::Serializer::new(String::new());
    for (k, v) in pairs {
        ser.append_pair(k, v);
    }
    ser.finish()
}

fn endpoint(server: &str, ty: &str, id: &str, param: Option<&str>) -> String {
    let mut pairs = vec![
        ("server", server.to_string()),
        ("type", ty.to_string()),
        ("id", id.to_string()),
    ];
    if let Some(p) = param {
        pairs.push(("param", p.to_string()));
    }
    format!("{SELF_ENDPOINT}?{}", build_qs(&pairs))
}

fn valid_param(p: &str) -> bool {
    let Some((a, b)) = p.split_once('y') else {
        return false;
    };
    !a.is_empty()
        && !b.is_empty()
        && a.len() <= 4
        && b.len() <= 4
        && a.chars().all(|c| c.is_ascii_digit())
        && b.chars().all(|c| c.is_ascii_digit())
}

fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 128
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | ',' | '-'))
}

fn json_resp(v: Value, status: u16) -> Response {
    let mut resp = axum::Json(v).into_response();
    *resp.status_mut() = StatusCode::from_u16(status).unwrap_or(StatusCode::OK);
    let h = resp.headers_mut();
    h.insert("access-control-allow-origin", HeaderValue::from_static("*"));
    h.insert(
        "x-content-type-options",
        HeaderValue::from_static("nosniff"),
    );
    h.insert("cache-control", HeaderValue::from_static("no-store"));
    resp
}

fn text_resp(text: impl Into<String>, status: u16) -> Response {
    let mut resp = Response::new(Body::from(text.into()));
    *resp.status_mut() = StatusCode::from_u16(status).unwrap_or(StatusCode::OK);
    let h = resp.headers_mut();
    h.insert(
        "content-type",
        HeaderValue::from_static("text/plain; charset=utf-8"),
    );
    h.insert("access-control-allow-origin", HeaderValue::from_static("*"));
    h.insert(
        "x-content-type-options",
        HeaderValue::from_static("nosniff"),
    );
    h.insert("cache-control", HeaderValue::from_static("no-store"));
    resp
}

fn http_location(u: &str) -> bool {
    u.starts_with("https://") || u.starts_with("http://")
}

fn redirect_resp(location: &str) -> Response {
    if !http_location(location) {
        return json_resp(json!({"error": "invalid redirect"}), 502);
    }
    let mut resp = Response::new(Body::empty());
    *resp.status_mut() = StatusCode::FOUND;
    let h = resp.headers_mut();
    if let Ok(v) = HeaderValue::from_str(location) {
        h.insert("location", v);
    }
    h.insert("access-control-allow-origin", HeaderValue::from_static("*"));
    h.insert("cache-control", HeaderValue::from_static("no-store"));
    resp
}

fn header_vec(pairs: &[(&str, &str)]) -> Vec<(String, String)> {
    pairs
        .iter()
        .map(|(k, v)| ((*k).to_string(), (*v).to_string()))
        .collect()
}

async fn get_json(url: &str, headers: &[(String, String)]) -> Option<Value> {
    let mut req = API_CLIENT.get(url);
    for (k, v) in headers {
        req = req.header(k, v);
    }
    let resp = req.send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let bytes = resp.bytes().await.ok()?;
    serde_json::from_slice::<Value>(&bytes).ok()
}

fn md5_hex(data: &[u8]) -> String {
    let mut h = <Md5 as Md5Digest>::new();
    Md5Digest::update(&mut h, data);
    hex::encode(Md5Digest::finalize(h))
}

fn aes128_ecb_pkcs7(data: &[u8], key: &[u8; 16]) -> Vec<u8> {
    let cipher = Aes128::new(GenericArray::from_slice(key));
    let pad = 16 - (data.len() % 16);
    let mut buf = data.to_vec();
    buf.extend(std::iter::repeat_n(pad as u8, pad));
    let mut out = Vec::with_capacity(buf.len());
    for chunk in buf.chunks(16) {
        let mut block = *GenericArray::from_slice(chunk);
        cipher.encrypt_block(&mut block);
        out.extend_from_slice(block.as_slice());
    }
    out
}

async fn post_form_json(
    url: &str,
    headers: &[(String, String)],
    form: &[(&str, String)],
) -> Option<Value> {
    let mut req = API_CLIENT.post(url).form(form);
    for (k, v) in headers {
        req = req.header(k, v);
    }
    let resp = req.send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let bytes = resp.bytes().await.ok()?;
    serde_json::from_slice::<Value>(&bytes).ok()
}

async fn get_json_timeout(url: &str, headers: &[(String, String)], secs: u64) -> Option<Value> {
    let mut req = API_CLIENT.get(url).timeout(Duration::from_secs(secs));
    for (k, v) in headers {
        req = req.header(k, v);
    }
    let resp = req.send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let bytes = resp.bytes().await.ok()?;
    serde_json::from_slice::<Value>(&bytes).ok()
}

async fn get_text(url: &str, headers: &[(String, String)]) -> Option<String> {
    let mut req = API_CLIENT.get(url);
    for (k, v) in headers {
        req = req.header(k, v);
    }
    let resp = req.send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    resp.text().await.ok()
}

async fn post_json(url: &str, headers: &[(String, String)], body: &Value) -> Option<Value> {
    let mut req = API_CLIENT.post(url).json(body);
    for (k, v) in headers {
        req = req.header(k, v);
    }
    let resp = req.send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let bytes = resp.bytes().await.ok()?;
    serde_json::from_slice::<Value>(&bytes).ok()
}

async fn proxy_image(url: &str, referer: Option<&str>) -> Response {
    if !http_location(url) {
        return text_resp("", 404);
    }
    let mut req = STREAM_CLIENT.get(url);
    if let Some(r) = referer {
        req = req.header("referer", r);
    }
    if let Ok(resp) = req.send().await
        && resp.status().is_success()
    {
        let ctype = resp
            .headers()
            .get("content-type")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_string();
        let lower = ctype.to_lowercase();
        if [
            "image/jpeg",
            "image/png",
            "image/webp",
            "image/gif",
            "image/jpg",
        ]
        .iter()
        .any(|m| lower.starts_with(m))
            && let Ok(bytes) = resp.bytes().await
        {
            let mut out = Response::new(Body::from(bytes));
            let h = out.headers_mut();
            if let Ok(v) = HeaderValue::from_str(&ctype) {
                h.insert("content-type", v);
            }
            h.insert("access-control-allow-origin", HeaderValue::from_static("*"));
            h.insert(
                "cache-control",
                HeaderValue::from_static("public, max-age=604800"),
            );
            h.insert(
                "x-content-type-options",
                HeaderValue::from_static("nosniff"),
            );
            return out;
        }
    }
    redirect_resp(url)
}

async fn proxy_audio(url: &str, referer: Option<&str>, range: Option<&str>) -> Response {
    if !http_location(url) {
        return json_resp(json!({"error": "invalid audio URL"}), 502);
    }
    let mut req = STREAM_CLIENT.get(url);
    if let Some(r) = referer {
        req = req.header("referer", r);
    }
    if let Some(r) = range {
        if r.starts_with("bytes=") {
            req = req.header("range", r);
        }
    }
    let resp = match req.send().await {
        Ok(r) => r,
        Err(_) => return json_resp(json!({"error": "upstream audio stream failed"}), 502),
    };
    let status = resp.status();
    let headers = resp.headers().clone();
    let raw_ctype = headers
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("audio/mpeg")
        .to_string();
    let lower_ctype = raw_ctype.to_lowercase();
    if lower_ctype.contains("text/html") {
        return json_resp(json!({"error": "upstream audio unavailable"}), 502);
    }
    let ctype = if lower_ctype.starts_with("audio/")
        || lower_ctype.starts_with("video/")
        || lower_ctype.starts_with("application/octet-stream")
        || lower_ctype.contains("mpegurl")
    {
        raw_ctype
    } else {
        "audio/mpeg".to_string()
    };
    let mut out = Response::new(Body::from_stream(resp.bytes_stream()));
    *out.status_mut() = status;
    let h = out.headers_mut();
    h.insert("access-control-allow-origin", HeaderValue::from_static("*"));
    h.insert(
        "access-control-expose-headers",
        HeaderValue::from_static("Content-Length, Content-Range, Accept-Ranges, Content-Type"),
    );
    h.insert(
        "x-content-type-options",
        HeaderValue::from_static("nosniff"),
    );
    h.insert("cache-control", HeaderValue::from_static("no-store"));
    if let Ok(v) = HeaderValue::from_str(&ctype) {
        h.insert("content-type", v);
    }
    let accept = headers
        .get("accept-ranges")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("bytes");
    if let Ok(v) = HeaderValue::from_str(accept) {
        h.insert("accept-ranges", v);
    }
    for key in ["content-length", "content-range"] {
        if let Some(v) = headers.get(key).and_then(|v| v.to_str().ok())
            && let Ok(hv) = HeaderValue::from_str(v)
        {
            h.insert(key, hv);
        }
    }
    out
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
    raw.and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .unwrap_or_else(|| json!({}))
}

fn cfg_str(config: &Value, key: &str) -> String {
    config
        .get(key)
        .map(vstr)
        .unwrap_or_default()
        .trim()
        .to_string()
}

fn clean_cookie(raw: &str) -> String {
    raw.replace(['\r', '\n'], "; ").trim().to_string()
}

struct Opts<'a> {
    server: &'a str,
    t: &'a str,
    id: &'a str,
    param: &'a str,
    cookie: &'a str,
    bitrate: &'a str,
    upstream: &'a str,
    upstream_custom: bool,
    stream: bool,
    range: Option<&'a str>,
    signer_url: &'a str,
    cache_key: String,
}

pub async fn meting_handler(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Query(q): Query<HashMap<String, String>>,
) -> Response {
    let server = q.get("server").map(String::as_str).unwrap_or("netease");
    let ty = q.get("type").map(String::as_str).unwrap_or("playlist");
    let id = q.get("id").map(String::as_str).unwrap_or("");
    let param_raw = q.get("param").map(String::as_str).unwrap_or("");
    let param = if valid_param(param_raw) {
        param_raw
    } else {
        ""
    };

    let allowed_servers = ["netease", "tencent", "kugou", "kuwo", "migu", "qishui"];
    let allowed_types = [
        "playlist",
        "playlist-info",
        "url",
        "pic",
        "lrc",
        "song",
        "album",
        "search",
        "artist",
    ];
    let id_ok = if ty == "search" {
        !id.trim().is_empty() && id.chars().count() <= 200 && !id.chars().any(char::is_control)
    } else {
        valid_id(id)
    };
    if !allowed_servers.contains(&server) || !allowed_types.contains(&ty) || !id_ok {
        return json_resp(json!({"error": "invalid parameters"}), 400);
    }

    let config = active_theme_config(&ctx);
    let bitrate = match cfg_str(&config, "musicBitrate").to_lowercase().as_str() {
        "128" => "128",
        "flac" => "flac",
        _ => "320",
    };
    let cookie_key = match server {
        "tencent" => "musicCookieTencent",
        "netease" => "musicCookieNetease",
        "kugou" => "musicCookieKugou",
        "kuwo" => "musicCookieKuwo",
        "migu" => "musicCookieMigu",
        "qishui" => "musicCookieQishui",
        _ => "",
    };
    let cookie = clean_cookie(&cfg_str(&config, cookie_key));
    let upstream_raw = cfg_str(&config, "metingUpstreamUrl");
    let upstream_custom = upstream_raw.starts_with("https://");
    let upstream = if upstream_custom {
        format!("{}/", upstream_raw.trim_end_matches('/'))
    } else {
        DEFAULT_UPSTREAM.to_string()
    };
    let stream = q.get("stream").map(|v| v == "1").unwrap_or(false);
    let range = header(&headers, "range").map(|s| s.to_string());
    let signer_raw = cfg_str(&config, "qishuiSignerUrl");
    let signer_owned = if signer_raw.starts_with("https://") || signer_raw.starts_with("http://") {
        signer_raw
    } else {
        String::new()
    };

    let mut hasher = Sha256::new();
    hasher.update(cookie.as_bytes());
    hasher.update(b"|");
    hasher.update(bitrate.as_bytes());
    hasher.update(b"|");
    hasher.update(upstream.as_bytes());
    hasher.update(b"|");
    hasher.update(signer_owned.as_bytes());
    let auth_hash = hex::encode(&hasher.finalize()[..8]);
    let cache_key = format!("{server}|{ty}|{id}|{param}|{auth_hash}");

    let opts = Opts {
        server,
        t: ty,
        id,
        param,
        cookie: &cookie,
        bitrate,
        upstream: &upstream,
        upstream_custom,
        stream,
        range: range.as_deref(),
        signer_url: &signer_owned,
        cache_key,
    };

    match server {
        "netease" => handle_netease(&opts).await,
        "tencent" => handle_tencent(&opts).await,
        "kugou" => handle_kugou(&opts).await,
        "kuwo" => handle_kuwo(&opts).await,
        "qishui" => handle_qishui(&opts).await,
        _ => handle_upstream(&opts).await,
    }
}

/* ============================ NetEase ============================ */

fn ne_cookie(user_cookie: &str) -> String {
    if user_cookie.is_empty() {
        "appver=8.0.0; os=pc".into()
    } else if user_cookie.to_lowercase().contains("music_u=") {
        format!("{user_cookie}; appver=8.0.0; os=pc")
    } else {
        format!("MUSIC_U={user_cookie}; appver=8.0.0; os=pc")
    }
}

async fn netease_fetch(path: &str, query: &[(&str, String)], cookie: &str) -> Value {
    let qs = build_qs(query);
    let url = if qs.is_empty() {
        format!("https://music.163.com{path}")
    } else {
        format!("https://music.163.com{path}?{qs}")
    };
    let ck = ne_cookie(cookie);
    let headers = header_vec(&[
        ("Referer", "https://music.163.com/"),
        ("Cookie", ck.as_str()),
    ]);
    get_json(&url, &headers).await.unwrap_or(Value::Null)
}

fn ne_eapi_cookie(user_cookie: &str) -> String {
    let device = md5_hex(
        format!(
            "{}-{}",
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0),
            std::process::id()
        )
        .as_bytes(),
    )
    .to_uppercase();
    let request_id = format!(
        "{}_{:04}",
        chrono::Utc::now().timestamp_millis(),
        chrono::Utc::now().timestamp_subsec_nanos() % 10000
    );
    let base = format!(
        "osver=android; appver=8.7.01; os=android; deviceId={device}; channel=netease; requestId={request_id}; __remember_me=true"
    );
    if user_cookie.is_empty() {
        base
    } else if user_cookie.to_lowercase().contains("music_u=") {
        format!("{user_cookie}; {base}")
    } else {
        format!("MUSIC_U={user_cookie}; {base}")
    }
}

async fn netease_eapi(path: &str, body: &Value, cookie: &str) -> Value {
    let body_json = body.to_string();
    let digest = md5_hex(format!("nobody{path}use{body_json}md5forencrypt").as_bytes());
    let message = format!("{path}-36cd479b6b5-{body_json}-36cd479b6b5-{digest}");
    let encrypted = aes128_ecb_pkcs7(message.as_bytes(), b"e82ckenh8dichen8");
    let params = hex::encode(encrypted).to_uppercase();
    let url = format!(
        "https://music.163.com{}",
        path.replacen("/api/", "/eapi/", 1)
    );
    let ck = ne_eapi_cookie(cookie);
    let headers = vec![
        ("Referer".to_string(), "https://music.163.com/".to_string()),
        ("Cookie".to_string(), ck),
        (
            "User-Agent".to_string(),
            "Mozilla/5.0 (Linux; Android 11; M2007J3SC Build/RKQ1.200826.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/77.0.3865.120 MQQBrowser/6.2 TBS/045714 Mobile Safari/537.36 NeteaseMusic/8.7.01".to_string(),
        ),
        (
            "Content-Type".to_string(),
            "application/x-www-form-urlencoded".to_string(),
        ),
    ];
    post_form_json(&url, &headers, &[("params", params)])
        .await
        .unwrap_or(Value::Null)
}

fn ne_artists(t: &Value) -> String {
    let arr = t
        .get("ar")
        .and_then(|v| v.as_array())
        .or_else(|| t.get("artists").and_then(|v| v.as_array()));
    arr.map(|rows| {
        rows.iter()
            .map(|a| s_at(a, &["name"]))
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join("/")
    })
    .unwrap_or_default()
}

fn ne_pic_url_of(t: &Value) -> String {
    let pic = t
        .pointer("/al/picUrl")
        .or_else(|| t.pointer("/album/picUrl"))
        .map(vstr)
        .unwrap_or_default();
    strip_https(&pic)
}

fn ne_row(t: &Value) -> Option<Value> {
    let sid = s_at(t, &["id"]);
    if sid.is_empty() || !sid.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let name = s_at(t, &["name"]);
    if name.is_empty() {
        return None;
    }
    let pic = ne_pic_url_of(t);
    if !pic.is_empty() {
        kv_set(&format!("pic:{sid}"), &pic);
    }
    Some(json!({
        "name": name,
        "artist": ne_artists(t),
        "url": endpoint("netease", "url", &sid, None),
        "pic": endpoint("netease", "pic", &sid, Some("1024y1024")),
        "lrc": endpoint("netease", "lrc", &sid, None),
    }))
}

async fn netease_pic_url(song_id: &str, cookie: &str) -> String {
    let d = netease_fetch(
        "/api/v3/song/detail",
        &[(
            "c",
            json!([{ "id": song_id.parse::<i64>().unwrap_or(0) }]).to_string(),
        )],
        cookie,
    )
    .await;
    let mut url = d
        .pointer("/songs/0/al/picUrl")
        .map(vstr)
        .unwrap_or_default();
    if url.is_empty() {
        let d2 = netease_fetch(
            "/api/song/detail",
            &[("ids", format!("[{song_id}]"))],
            cookie,
        )
        .await;
        url = d2
            .pointer("/songs/0/album/picUrl")
            .map(vstr)
            .unwrap_or_default();
    }
    strip_https(&url)
}

async fn handle_netease(o: &Opts<'_>) -> Response {
    match o.t {
        "search" => {
            if let Some(cached) = cache_get(&o.cache_key, 3600)
                && let Ok(rows) = serde_json::from_str::<Value>(&cached)
                && rows.as_array().map(|a| !a.is_empty()).unwrap_or(false)
            {
                return json_resp(rows, 200);
            }
            let body = json!({
                "s": o.id,
                "type": 1,
                "limit": 30,
                "total": true,
                "offset": 0
            });
            let d = netease_eapi("/api/cloudsearch/pc", &body, o.cookie).await;
            let songs = d
                .pointer("/result/songs")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            if songs.is_empty() {
                return json_resp(json!({"error": "search unavailable"}), 502);
            }
            let out: Vec<Value> = songs.iter().filter_map(ne_row).collect();
            let val = Value::Array(out);
            cache_put(&o.cache_key, &val.to_string());
            json_resp(val, 200)
        }
        "playlist-info" => {
            if let Some(cached) = cache_get(&o.cache_key, 3600)
                && let Ok(info) = serde_json::from_str::<Value>(&cached)
                && info
                    .get("name")
                    .and_then(|v| v.as_str())
                    .map(|s| !s.is_empty())
                    .unwrap_or(false)
            {
                return json_resp(info, 200);
            }
            let d = netease_fetch(
                "/api/v6/playlist/detail",
                &[
                    ("id", o.id.to_string()),
                    ("n", "1".into()),
                    ("s", "0".into()),
                ],
                o.cookie,
            )
            .await;
            let pl = d.get("playlist").cloned().unwrap_or(Value::Null);
            let name = s_at(&pl, &["name"]);
            if name.is_empty() {
                return json_resp(json!({"error": "playlist metadata unavailable"}), 502);
            }
            let cover_raw = strip_https(&s_at(&pl, &["coverImgUrl"]));
            let mut cover = String::new();
            if !cover_raw.is_empty() {
                kv_set(&format!("pic:pl_{}", o.id), &cover_raw);
                cover = endpoint("netease", "pic", &format!("pl_{}", o.id), Some("800y800"));
            }
            let info = json!({
                "name": name,
                "owner": pl.pointer("/creator/nickname").map(vstr).unwrap_or_default(),
                "count": pl.get("trackCount").and_then(|v| v.as_i64()).unwrap_or(0),
                "cover": cover,
            });
            cache_put(&o.cache_key, &info.to_string());
            return json_resp(info, 200);
        }
        "pic" => {
            let want = if o.param.is_empty() {
                "640y640"
            } else {
                o.param
            };
            let mut url = kv_get(&format!("pic:{}", o.id)).unwrap_or_default();
            if url.is_empty()
                && let Some(pl_id) = o.id.strip_prefix("pl_")
            {
                let pl = netease_fetch(
                    "/api/v6/playlist/detail",
                    &[
                        ("id", pl_id.to_string()),
                        ("n", "1".into()),
                        ("s", "0".into()),
                    ],
                    o.cookie,
                )
                .await;
                url = strip_https(
                    &pl.pointer("/playlist/coverImgUrl")
                        .map(vstr)
                        .unwrap_or_default(),
                );
                if !url.is_empty() {
                    kv_set(&format!("pic:{}", o.id), &url);
                }
            } else if url.is_empty() {
                url = netease_pic_url(o.id, o.cookie).await;
                if !url.is_empty() {
                    kv_set(&format!("pic:{}", o.id), &url);
                }
            }
            if url.is_empty() {
                return text_resp("", 404);
            }
            let sep = if url.contains('?') { '&' } else { '?' };
            let target = format!("{url}{sep}param={want}");
            return proxy_image(&target, None).await;
        }
        "lrc" => {
            if let Some(cached) = cache_get(&o.cache_key, 3600) {
                return text_resp(cached, 200);
            }
            let d = netease_fetch(
                "/api/song/lyric",
                &[
                    ("id", o.id.to_string()),
                    ("lv", "-1".into()),
                    ("kv", "-1".into()),
                    ("tv", "-1".into()),
                ],
                o.cookie,
            )
            .await;
            let text = d.pointer("/lrc/lyric").map(vstr).unwrap_or_default();
            cache_put(&o.cache_key, &text);
            return text_resp(text, 200);
        }
        "url" => {
            let mut u = String::new();
            if let Some(cached) = cache_get(&o.cache_key, 1200)
                && http_location(&cached)
            {
                u = cached;
            }
            if u.is_empty() {
                let br = match o.bitrate {
                    "flac" => "999000",
                    "128" => "128000",
                    _ => "320000",
                };
                let ids = format!("[{}]", o.id);
                let d = netease_fetch(
                    "/api/song/enhance/player/url",
                    &[("ids", ids.clone()), ("br", br.into())],
                    o.cookie,
                )
                .await;
                u = d.pointer("/data/0/url").map(vstr).unwrap_or_default();
                if u.is_empty() && br != "320000" {
                    let d2 = netease_fetch(
                        "/api/song/enhance/player/url",
                        &[("ids", ids.clone()), ("br", "320000".into())],
                        o.cookie,
                    )
                    .await;
                    u = d2.pointer("/data/0/url").map(vstr).unwrap_or_default();
                }
                if u.is_empty() {
                    let d3 = netease_fetch(
                        "/api/song/enhance/player/url/v1",
                        &[
                            ("ids", ids),
                            ("level", "standard".into()),
                            ("encodeType", "mp3".into()),
                        ],
                        o.cookie,
                    )
                    .await;
                    u = d3.pointer("/data/0/url").map(vstr).unwrap_or_default();
                }
                if u.is_empty() {
                    let vk_url = format!(
                        "https://api.vkeys.cn/v2/music/netease?id={}&quality=4",
                        o.id
                    );
                    if let Some(vk) = get_json(&vk_url, &[]).await {
                        u = vk.pointer("/data/url").map(vstr).unwrap_or_default();
                    }
                }
                if u.is_empty() {
                    u = format!("https://music.163.com/song/media/outer/url?id={}.mp3", o.id);
                }
                u = strip_https(&u);
                if http_location(&u) {
                    cache_put(&o.cache_key, &u);
                }
            }
            if u.is_empty() {
                return json_resp(json!({"error": "invalid audio URL"}), 502);
            }
            if o.stream {
                proxy_audio(&u, Some("https://music.163.com/"), o.range).await
            } else {
                redirect_resp(&u)
            }
        }
        "playlist" => {
            if let Some(cached) = cache_get(&o.cache_key, 3600)
                && let Ok(rows) = serde_json::from_str::<Value>(&cached)
                && rows.as_array().map(|a| !a.is_empty()).unwrap_or(false)
            {
                return json_resp(rows, 200);
            }
            let d = netease_fetch(
                "/api/v6/playlist/detail",
                &[
                    ("id", o.id.to_string()),
                    ("n", "1000".into()),
                    ("s", "8".into()),
                ],
                o.cookie,
            )
            .await;
            let mut tracks: Vec<Value> = d
                .pointer("/playlist/tracks")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            if tracks.is_empty() {
                return json_resp(json!({"error": "playlist empty or unavailable"}), 502);
            }
            let track_ids = d
                .pointer("/playlist/trackIds")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            if track_ids.len() > tracks.len() {
                let have: Vec<String> = tracks.iter().map(|t| s_at(t, &["id"])).collect();
                let mut missing: Vec<i64> = Vec::new();
                for row in &track_ids {
                    let sid = s_at(row, &["id"]);
                    if !sid.is_empty() && !have.contains(&sid) {
                        if let Ok(n) = sid.parse::<i64>() {
                            missing.push(n);
                        }
                    }
                }
                for chunk in missing.chunks(100) {
                    let ids = chunk
                        .iter()
                        .map(|n| n.to_string())
                        .collect::<Vec<_>>()
                        .join(",");
                    let more =
                        netease_fetch("/api/song/detail", &[("ids", format!("[{ids}]"))], o.cookie)
                            .await;
                    if let Some(songs) = more.get("songs").and_then(|v| v.as_array()) {
                        for song in songs {
                            let mut adapted = song.clone();
                            if adapted.get("ar").is_none() {
                                if let Some(ar) = song.get("artists").cloned() {
                                    adapted.as_object_mut().map(|m| m.insert("ar".into(), ar));
                                }
                            }
                            if adapted.get("al").is_none() {
                                if let Some(al) = song.get("album").cloned() {
                                    adapted.as_object_mut().map(|m| m.insert("al".into(), al));
                                }
                            }
                            tracks.push(adapted);
                        }
                    }
                }
            }
            let out: Vec<Value> = tracks.iter().filter_map(ne_row).collect();
            let val = Value::Array(out.clone());
            cache_put(&o.cache_key, &val.to_string());
            json_resp(val, 200)
        }
        "song" => {
            if let Some(cached) = cache_get(&o.cache_key, 3600)
                && let Ok(rows) = serde_json::from_str::<Value>(&cached)
                && rows.as_array().map(|a| !a.is_empty()).unwrap_or(false)
            {
                return json_resp(rows, 200);
            }
            let raw_ids: Vec<String> =
                o.id.split(',')
                    .map(str::trim)
                    .filter(|v| !v.is_empty() && v.chars().all(|c| c.is_ascii_digit()))
                    .take(50)
                    .map(String::from)
                    .collect();
            if raw_ids.is_empty() {
                return json_resp(json!({"error": "invalid song id"}), 400);
            }
            let payload: Vec<Value> = raw_ids
                .iter()
                .map(|sid| json!({"id": sid.parse::<i64>().unwrap_or(0)}))
                .collect();
            let d = netease_fetch(
                "/api/v3/song/detail",
                &[("c", Value::Array(payload).to_string())],
                o.cookie,
            )
            .await;
            let mut songs = d
                .get("songs")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            if songs.is_empty() {
                let d2 = netease_fetch(
                    "/api/song/detail",
                    &[("ids", format!("[{}]", raw_ids.join(",")))],
                    o.cookie,
                )
                .await;
                songs = d2
                    .get("songs")
                    .and_then(|v| v.as_array())
                    .cloned()
                    .unwrap_or_default();
            }
            if songs.is_empty() {
                return json_resp(json!({"error": "song unavailable"}), 502);
            }
            let out: Vec<Value> = songs
                .iter()
                .map(|s| {
                    let mut adapted = s.clone();
                    if adapted.get("ar").is_none() {
                        if let Some(ar) = s.get("artists").cloned() {
                            adapted.as_object_mut().map(|m| m.insert("ar".into(), ar));
                        }
                    }
                    if adapted.get("al").is_none() {
                        if let Some(al) = s.get("album").cloned() {
                            adapted.as_object_mut().map(|m| m.insert("al".into(), al));
                        }
                    }
                    adapted
                })
                .filter_map(|s| ne_row(&s))
                .collect();
            let val = Value::Array(out);
            cache_put(&o.cache_key, &val.to_string());
            json_resp(val, 200)
        }
        "album" => {
            if let Some(cached) = cache_get(&o.cache_key, 3600)
                && let Ok(rows) = serde_json::from_str::<Value>(&cached)
                && rows.as_array().map(|a| !a.is_empty()).unwrap_or(false)
            {
                return json_resp(rows, 200);
            }
            let d = netease_fetch(&format!("/api/v1/album/{}", o.id), &[], o.cookie).await;
            let songs = d
                .get("songs")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            if songs.is_empty() {
                return json_resp(json!({"error": "album empty or unavailable"}), 502);
            }
            let album_pic = strip_https(&d.pointer("/album/picUrl").map(vstr).unwrap_or_default());
            let out: Vec<Value> = songs
                .iter()
                .filter_map(|s| {
                    let mut adapted = s.clone();
                    if adapted.get("ar").is_none() {
                        if let Some(ar) = s.get("artists").cloned() {
                            adapted.as_object_mut().map(|m| m.insert("ar".into(), ar));
                        }
                    }
                    if adapted.get("al").is_none() {
                        if let Some(al) = s.get("album").cloned() {
                            adapted.as_object_mut().map(|m| m.insert("al".into(), al));
                        }
                    } else if ne_pic_url_of(&adapted).is_empty() && !album_pic.is_empty() {
                        adapted.as_object_mut().map(|m| {
                            m.insert("al".into(), json!({"picUrl": album_pic}));
                        });
                    }
                    ne_row(&adapted)
                })
                .collect();
            let val = Value::Array(out);
            cache_put(&o.cache_key, &val.to_string());
            json_resp(val, 200)
        }
        _ => json_resp(json!({"error": "unsupported type"}), 400),
    }
}

/* ============================ QQ Music ============================ */

fn tencent_calc_gtk(key: &str) -> i64 {
    let mut hash: i64 = 5381;
    for b in key.bytes() {
        hash = hash.wrapping_add((hash << 5).wrapping_add(i64::from(b))) & 0x7fff_ffff;
    }
    hash
}

fn cookie_pairs(cookie: &str) -> Vec<(String, String)> {
    cookie
        .split(';')
        .filter_map(|part| {
            let (k, v) = part.split_once('=')?;
            Some((k.trim().to_lowercase(), v.trim().to_string()))
        })
        .collect()
}

struct QqAuth {
    uin: String,
    key: String,
    gtk: i64,
    login_type: i64,
}

fn tencent_parse_auth(cookie: &str) -> QqAuth {
    let pairs = cookie_pairs(cookie);
    let mut uin = "0".to_string();
    let mut login_type = 2i64;
    for k in ["uin", "p_uin", "o_cookie", "wxuin"] {
        if let Some((_, v)) = pairs.iter().find(|(name, _)| name == k) {
            let cand = v.trim_start_matches(['o', 'O', '0']).to_string();
            if !cand.is_empty() && cand.chars().all(|c| c.is_ascii_digit()) {
                uin = cand;
                if k == "wxuin" {
                    login_type = 1;
                }
                break;
            }
        }
    }
    let mut key = String::new();
    for k in ["qm_keyst", "qqmusic_key", "p_skey", "skey"] {
        if let Some((_, v)) = pairs.iter().find(|(name, _)| name == k)
            && !v.is_empty()
        {
            key = v.clone();
            if key.to_uppercase().starts_with("W_X_") {
                login_type = 1;
            }
            break;
        }
    }
    let gtk = if key.is_empty() {
        5381
    } else {
        tencent_calc_gtk(&key)
    };
    QqAuth {
        uin,
        key,
        gtk,
        login_type,
    }
}

fn tencent_headers(cookie: &str, is_json: bool) -> Vec<(String, String)> {
    let mut h = vec![
        ("Referer".to_string(), "https://y.qq.com/".to_string()),
        ("Origin".to_string(), "https://y.qq.com".to_string()),
    ];
    if is_json {
        h.push((
            "Content-Type".to_string(),
            "application/json; charset=utf-8".to_string(),
        ));
    }
    if !cookie.is_empty() {
        h.push(("Cookie".to_string(), cookie.to_string()));
    }
    h
}

async fn tencent_musicu(payload: Value, cookie: &str) -> Value {
    let auth = tencent_parse_auth(cookie);
    let mut comm = Map::new();
    comm.insert("uin".into(), json!(auth.uin));
    comm.insert("qq".into(), json!(auth.uin));
    comm.insert("format".into(), json!("json"));
    comm.insert("ct".into(), json!(24));
    comm.insert("cv".into(), json!(0));
    comm.insert("g_tk".into(), json!(auth.gtk));
    if !auth.key.is_empty() {
        comm.insert("authst".into(), json!(auth.key));
        comm.insert("tmeLoginType".into(), json!(auth.login_type));
        comm.insert("tmeAppID".into(), json!("qqmusic"));
    }
    let mut body = Map::new();
    body.insert("comm".into(), Value::Object(comm));
    if let Some(obj) = payload.as_object() {
        for (k, v) in obj {
            body.insert(k.clone(), v.clone());
        }
    }
    let headers = tencent_headers(cookie, true);
    post_json(
        "https://u.y.qq.com/cgi-bin/musicu.fcg",
        &headers,
        &Value::Object(body),
    )
    .await
    .unwrap_or(Value::Null)
}

fn qq_format_tracks(songs: &[Value]) -> Vec<Value> {
    let mut out = Vec::new();
    for t in songs {
        let mid = s_at(t, &["songmid", "mid"]);
        if mid.is_empty()
            || mid.len() > 128
            || !mid
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-'))
        {
            continue;
        }
        let name = s_at(t, &["songname", "name", "title"]);
        if name.trim().is_empty() {
            continue;
        }
        let artist = t
            .get("singer")
            .and_then(|v| v.as_array())
            .map(|rows| {
                rows.iter()
                    .map(|a| s_at(a, &["name"]).trim().to_string())
                    .filter(|s| !s.is_empty())
                    .collect::<Vec<_>>()
                    .join("/")
            })
            .unwrap_or_default();
        let mut album_mid = s_at(t, &["albummid"]);
        if album_mid.is_empty() {
            album_mid = t.pointer("/album/mid").map(vstr).unwrap_or_default();
        }
        if !album_mid.is_empty() {
            kv_set(&format!("qq-alb:{mid}"), &album_mid);
        }
        let media_mid = {
            let a = s_at(t, &["strMediaMid"]);
            if a.is_empty() {
                t.pointer("/file/media_mid").map(vstr).unwrap_or_default()
            } else {
                a
            }
        };
        if !media_mid.is_empty() && media_mid != mid {
            kv_set(&format!("qq-mmid:{mid}"), &media_mid);
        }
        let pic_id = if album_mid.is_empty() {
            mid.clone()
        } else {
            format!("alb_{album_mid}")
        };
        out.push(json!({
            "name": html_unescape(name.trim()),
            "artist": html_unescape(artist.trim()),
            "url": endpoint("tencent", "url", &mid, None),
            "pic": endpoint("tencent", "pic", &pic_id, Some("800y800")),
            "lrc": endpoint("tencent", "lrc", &mid, None),
        }));
    }
    out
}

async fn tencent_playlist_raw(id: &str, cookie: &str) -> Value {
    let qs = build_qs(&[
        ("type", "1".into()),
        ("json", "1".into()),
        ("utf8", "1".into()),
        ("onlysong", "0".into()),
        ("new_format", "1".into()),
        ("disstid", id.to_string()),
        ("format", "json".into()),
        ("inCharset", "utf8".into()),
        ("outCharset", "utf-8".into()),
    ]);
    let url = format!("https://c.y.qq.com/qzone/fcg-bin/fcg_ucc_getcdinfo_byids_cp.fcg?{qs}");
    let headers = tencent_headers(cookie, false);
    if let Some(d) = get_json(&url, &headers).await
        && let Some(cd) = d.pointer("/cdlist/0")
    {
        return cd.clone();
    }
    let mu = tencent_musicu(
        json!({
            "req_0": {
                "module": "music.srfDissInfo.aiDissInfo",
                "method": "uniform_get_Dissinfo",
                "param": {
                    "disstid": id.parse::<i64>().unwrap_or(0),
                    "userinfo": 1,
                    "tag": 1,
                    "song_begin": 0,
                    "song_num": 500
                }
            }
        }),
        cookie,
    )
    .await;
    let info = mu.pointer("/req_0/data").cloned().unwrap_or(Value::Null);
    let has_songs = info
        .get("songlist")
        .and_then(|v| v.as_array())
        .map(|a| !a.is_empty())
        .unwrap_or(false);
    if has_songs || info.get("dirinfo").is_some() {
        let dir = info.get("dirinfo").cloned().unwrap_or(Value::Null);
        let songlist = info
            .get("songlist")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();
        let songnum = dir
            .get("songnum")
            .and_then(|v| v.as_i64())
            .unwrap_or(songlist.len() as i64);
        return json!({
            "dissname": s_at(&dir, &["title"]),
            "nickname": dir.pointer("/creator/nick").map(vstr).unwrap_or_default(),
            "songnum": songnum,
            "logo": s_at(&dir, &["picurl"]),
            "songlist": songlist,
        });
    }
    Value::Null
}

async fn qq_get_vkey_url(song_mid: &str, cookie: &str, bitrate: &str) -> String {
    let auth = tencent_parse_auth(cookie);
    let guid = format!(
        "{}",
        10_000_000 + (chrono::Utc::now().timestamp_millis() % 90_000_000)
    );
    let mut media_mid = kv_get(&format!("qq-mmid:{song_mid}")).unwrap_or_default();
    if media_mid.is_empty() {
        let det = tencent_musicu(
            json!({
                "req_0": {
                    "module": "music.pf_song_detail_svr",
                    "method": "get_song_detail_yqq",
                    "param": {"song_mid": song_mid}
                }
            }),
            cookie,
        )
        .await;
        let resolved = det
            .pointer("/req_0/data/track_info/file/media_mid")
            .map(vstr)
            .unwrap_or_default();
        if !resolved.is_empty() {
            kv_set(&format!("qq-mmid:{song_mid}"), &resolved);
            media_mid = resolved;
        } else {
            media_mid = song_mid.to_string();
        }
    }

    let candidates: Vec<(&str, &str)> = match bitrate {
        "flac" => vec![
            ("F000", ".flac"),
            ("M800", ".mp3"),
            ("M500", ".mp3"),
            ("C400", ".m4a"),
        ],
        "320" => vec![("M800", ".mp3"), ("M500", ".mp3"), ("C400", ".m4a")],
        _ => vec![("M500", ".mp3"), ("C400", ".m4a")],
    };
    let filenames: Vec<String> = candidates
        .iter()
        .map(|(prefix, ext)| format!("{prefix}{media_mid}{ext}"))
        .collect();
    let mids: Vec<String> = candidates.iter().map(|_| song_mid.to_string()).collect();
    let types: Vec<i64> = candidates.iter().map(|_| 0).collect();
    let mut rs_filenames = vec![format!("RS02{media_mid}.mp3")];
    let mut rs_mids = vec![song_mid.to_string()];
    let mut rs_types = vec![0i64];
    if media_mid != song_mid {
        rs_filenames.push(format!("RS02{song_mid}.mp3"));
        rs_mids.push(song_mid.to_string());
        rs_types.push(0);
    }
    let login_flag = if auth.uin != "0" { 1 } else { 0 };
    let payload = json!({
        "req_0": {
            "module": "vkey.GetVkeyServer",
            "method": "CgiGetVkey",
            "param": {
                "guid": guid,
                "songmid": mids,
                "songtype": types,
                "filename": filenames,
                "uin": auth.uin,
                "loginflag": login_flag,
                "platform": "20"
            }
        },
        "req_1": {
            "module": "music.vkey.GetVkey",
            "method": "UrlGetVkey",
            "param": {
                "guid": guid,
                "songmid": mids,
                "songtype": types,
                "filename": filenames,
                "uin": auth.uin,
                "loginflag": login_flag,
                "platform": "20"
            }
        },
        "req_2": {
            "module": "vkey.GetVkeyServer",
            "method": "CgiGetVkey",
            "param": {
                "guid": guid,
                "songmid": [song_mid],
                "songtype": [0],
                "uin": auth.uin,
                "loginflag": login_flag,
                "platform": "20"
            }
        },
        "req_3": {
            "module": "vkey.GetVkeyServer",
            "method": "CgiGetVkey",
            "param": {
                "guid": guid,
                "songmid": rs_mids,
                "songtype": rs_types,
                "filename": rs_filenames,
                "uin": auth.uin,
                "loginflag": login_flag,
                "platform": "20"
            }
        }
    });
    let mu = tencent_musicu(payload, cookie).await;
    for rk in ["req_0", "req_1", "req_2", "req_3"] {
        let data = mu
            .pointer(&format!("/{rk}/data"))
            .cloned()
            .unwrap_or(Value::Null);
        let sip = data
            .get("sip")
            .and_then(|v| v.as_array())
            .and_then(|a| a.first())
            .map(vstr)
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "https://ws.stream.qqmusic.qq.com/".into());
        let sip = strip_https(&sip);
        if let Some(rows) = data.get("midurlinfo").and_then(|v| v.as_array()) {
            for row in rows {
                let purl = s_at(row, &["purl"]).trim().to_string();
                if !purl.is_empty() {
                    return format!(
                        "{}/{}",
                        sip.trim_end_matches('/'),
                        purl.trim_start_matches('/')
                    );
                }
            }
        }
    }
    let vk_url = format!(
        "https://api.vkeys.cn/v2/music/tencent?mid={}&quality=8",
        song_mid
    );
    if let Some(vk) = get_json(&vk_url, &[]).await {
        let u = strip_https(&vk.pointer("/data/url").map(vstr).unwrap_or_default());
        if http_location(&u) {
            return u;
        }
    }
    String::new()
}

async fn handle_tencent(o: &Opts<'_>) -> Response {
    match o.t {
        "search" => {
            if let Some(cached) = cache_get(&o.cache_key, 3600)
                && let Ok(rows) = serde_json::from_str::<Value>(&cached)
                && rows.as_array().map(|a| !a.is_empty()).unwrap_or(false)
            {
                return json_resp(rows, 200);
            }
            let qs = build_qs(&[
                ("format", "json".into()),
                ("p", "1".into()),
                ("n", "30".into()),
                ("w", o.id.to_string()),
            ]);
            let url = format!("https://c.y.qq.com/soso/fcgi-bin/search_for_qq_cp?{qs}");
            let headers = tencent_headers(o.cookie, false);
            let d = get_json(&url, &headers).await.unwrap_or(Value::Null);
            let songs = d
                .pointer("/data/song/list")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            if songs.is_empty() {
                return json_resp(json!({"error": "search unavailable"}), 502);
            }
            let out = qq_format_tracks(&songs);
            let val = Value::Array(out);
            cache_put(&o.cache_key, &val.to_string());
            json_resp(val, 200)
        }
        "playlist-info" => {
            if let Some(cached) = cache_get(&o.cache_key, 3600)
                && let Ok(info) = serde_json::from_str::<Value>(&cached)
                && info
                    .get("name")
                    .and_then(|v| v.as_str())
                    .map(|s| !s.is_empty())
                    .unwrap_or(false)
            {
                return json_resp(info, 200);
            }
            let cd = tencent_playlist_raw(o.id, o.cookie).await;
            let name = html_unescape(s_at(&cd, &["dissname"]).trim());
            if name.is_empty() {
                return json_resp(json!({"error": "playlist metadata unavailable"}), 502);
            }
            let logo = strip_https(&s_at(&cd, &["logo"]));
            let mut cover = String::new();
            if !logo.is_empty() {
                kv_set(&format!("qq-pl:{}", o.id), &logo);
                cover = endpoint("tencent", "pic", &format!("pl_{}", o.id), Some("800y800"));
            }
            let count = cd
                .get("songnum")
                .and_then(|v| v.as_i64())
                .unwrap_or_else(|| {
                    cd.get("songlist")
                        .and_then(|v| v.as_array())
                        .map(|a| a.len() as i64)
                        .unwrap_or(0)
                });
            let info = json!({
                "name": name,
                "owner": html_unescape(s_at(&cd, &["nickname"]).trim()),
                "count": count,
                "cover": cover,
            });
            cache_put(&o.cache_key, &info.to_string());
            return json_resp(info, 200);
        }
        "pic" => {
            let size = if o.param.is_empty() {
                "800x800"
            } else {
                let dim = o
                    .param
                    .split_once('y')
                    .and_then(|(a, _)| a.parse::<u32>().ok())
                    .unwrap_or(0);
                if dim <= 300 {
                    "300x300"
                } else if dim <= 500 {
                    "500x500"
                } else {
                    "800x800"
                }
            };
            let mut album_mid;
            if let Some(pl_id) = o.id.strip_prefix("pl_") {
                let mut logo = kv_get(&format!("qq-pl:{pl_id}")).unwrap_or_default();
                if logo.is_empty() {
                    let cd = tencent_playlist_raw(pl_id, o.cookie).await;
                    logo = strip_https(&s_at(&cd, &["logo"]));
                    if !logo.is_empty() {
                        kv_set(&format!("qq-pl:{pl_id}"), &logo);
                    }
                }
                if !logo.is_empty() {
                    return proxy_image(&logo, Some("https://y.qq.com/")).await;
                }
                return text_resp("", 404);
            } else if let Some(alb) = o.id.strip_prefix("alb_") {
                album_mid = alb.to_string();
            } else {
                album_mid = kv_get(&format!("qq-alb:{}", o.id)).unwrap_or_default();
                if album_mid.is_empty() {
                    let mu = tencent_musicu(
                        json!({
                            "req_0": {
                                "module": "music.pf_song_detail_svr",
                                "method": "get_song_detail_yqq",
                                "param": {"song_mid": o.id}
                            }
                        }),
                        o.cookie,
                    )
                    .await;
                    album_mid = mu
                        .pointer("/req_0/data/track_info/album/mid")
                        .map(vstr)
                        .unwrap_or_default();
                    if !album_mid.is_empty() {
                        kv_set(&format!("qq-alb:{}", o.id), &album_mid);
                    }
                }
            }
            if album_mid.is_empty() {
                return text_resp("", 404);
            }
            let encoded =
                url::form_urlencoded::byte_serialize(album_mid.as_bytes()).collect::<String>();
            let url = format!("https://y.gtimg.cn/music/photo_new/T002R{size}M000{encoded}.jpg");
            return proxy_image(&url, Some("https://y.qq.com/")).await;
        }
        "lrc" => {
            if let Some(cached) = cache_get(&o.cache_key, 3600) {
                return text_resp(cached, 200);
            }
            let qs = build_qs(&[
                ("songmid", o.id.to_string()),
                ("format", "json".into()),
                ("nobase64", "1".into()),
                ("g_tk", "5381".into()),
            ]);
            let url = format!("https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?{qs}");
            let headers = tencent_headers(o.cookie, false);
            if let Some(d) = get_json(&url, &headers).await {
                let mut raw = s_at(&d, &["lyric"]);
                if !raw.is_empty() && !raw.contains('[') {
                    if let Ok(decoded) =
                        base64::engine::general_purpose::STANDARD.decode(raw.trim())
                    {
                        if let Ok(txt) = String::from_utf8(decoded)
                            && !txt.is_empty()
                        {
                            raw = txt;
                        }
                    }
                }
                if !raw.is_empty() {
                    let text = html_unescape(&raw);
                    cache_put(&o.cache_key, &text);
                    return text_resp(text, 200);
                }
            }
            return text_resp("", 200);
        }
        "url" => {
            let mut u = String::new();
            if let Some(cached) = cache_get(&o.cache_key, 900)
                && http_location(&cached)
            {
                u = cached;
            }
            if u.is_empty() {
                u = qq_get_vkey_url(o.id, o.cookie, o.bitrate).await;
                if !u.is_empty() {
                    cache_put(&o.cache_key, &u);
                }
            }
            if !u.is_empty() && http_location(&u) {
                return if o.stream {
                    proxy_audio(&u, Some("https://y.qq.com/"), o.range).await
                } else {
                    redirect_resp(&u)
                };
            }
            return json_resp(
                json!({"error": "tencent track url unavailable (copyright or cookie required)"}),
                404,
            );
        }
        "playlist" => {
            if let Some(cached) = cache_get(&o.cache_key, 3600)
                && let Ok(rows) = serde_json::from_str::<Value>(&cached)
                && rows.as_array().map(|a| !a.is_empty()).unwrap_or(false)
            {
                return json_resp(rows, 200);
            }
            let cd = tencent_playlist_raw(o.id, o.cookie).await;
            let songs = cd
                .get("songlist")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            let out = qq_format_tracks(&songs);
            if out.is_empty() {
                return json_resp(json!({"error": "playlist empty or unavailable"}), 502);
            }
            let val = Value::Array(out);
            cache_put(&o.cache_key, &val.to_string());
            return json_resp(val, 200);
        }
        "song" => {
            if let Some(cached) = cache_get(&o.cache_key, 3600)
                && let Ok(rows) = serde_json::from_str::<Value>(&cached)
                && rows.as_array().map(|a| !a.is_empty()).unwrap_or(false)
            {
                return json_resp(rows, 200);
            }
            let raw_ids: Vec<&str> =
                o.id.split(',')
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .take(30)
                    .collect();
            let mut songs = Vec::new();
            for sid in raw_ids {
                let param = if sid.chars().all(|c| c.is_ascii_digit()) {
                    json!({"song_id": sid.parse::<i64>().unwrap_or(0)})
                } else {
                    json!({"song_mid": sid})
                };
                let mu = tencent_musicu(
                    json!({
                        "req_0": {
                            "module": "music.pf_song_detail_svr",
                            "method": "get_song_detail_yqq",
                            "param": param
                        }
                    }),
                    o.cookie,
                )
                .await;
                let ti = mu
                    .pointer("/req_0/data/track_info")
                    .cloned()
                    .unwrap_or(Value::Null);
                if !s_at(&ti, &["mid"]).is_empty() {
                    songs.push(ti);
                }
            }
            let out = qq_format_tracks(&songs);
            if out.is_empty() {
                return json_resp(json!({"error": "song unavailable"}), 502);
            }
            let val = Value::Array(out);
            cache_put(&o.cache_key, &val.to_string());
            return json_resp(val, 200);
        }
        "album" => {
            if let Some(cached) = cache_get(&o.cache_key, 3600)
                && let Ok(rows) = serde_json::from_str::<Value>(&cached)
                && rows.as_array().map(|a| !a.is_empty()).unwrap_or(false)
            {
                return json_resp(rows, 200);
            }
            let mut pairs = vec![
                ("format", "json".to_string()),
                ("inCharset", "utf8".to_string()),
                ("outCharset", "utf-8".to_string()),
            ];
            if o.id.chars().all(|c| c.is_ascii_digit()) {
                pairs.push(("albumid", o.id.to_string()));
            } else {
                pairs.push(("albummid", o.id.to_string()));
            }
            let url = format!(
                "https://c.y.qq.com/v8/fcg-bin/fcg_v8_album_info_cp.fcg?{}",
                build_qs(&pairs)
            );
            let headers = tencent_headers(o.cookie, false);
            let d = get_json(&url, &headers).await.unwrap_or(Value::Null);
            let songs = d
                .pointer("/data/list")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            let out = qq_format_tracks(&songs);
            if out.is_empty() {
                return json_resp(json!({"error": "album empty or unavailable"}), 502);
            }
            let val = Value::Array(out);
            cache_put(&o.cache_key, &val.to_string());
            return json_resp(val, 200);
        }
        _ => json_resp(json!({"error": "unsupported type"}), 400),
    }
}

/* ============================ KuGou ============================ */

fn max_kbps(bitrate: &str) -> u32 {
    match bitrate {
        "128" => 128,
        "flac" => 2000,
        _ => 320,
    }
}

fn kugou_headers(cookie: &str) -> Vec<(String, String)> {
    let mut h = vec![
        (
            "User-Agent".to_string(),
            "IPhone-8990-searchSong".to_string(),
        ),
        (
            "UNI-UserAgent".to_string(),
            "iOS11.4-Phone8990-1009-0-WiFi".to_string(),
        ),
    ];
    if !cookie.is_empty() {
        h.push(("Cookie".to_string(), cookie.to_string()));
    }
    h
}

fn kugou_plain_headers() -> Vec<(String, String)> {
    vec![
        (
            "User-Agent".to_string(),
            "IPhone-8990-searchSong".to_string(),
        ),
        (
            "UNI-UserAgent".to_string(),
            "iOS11.4-Phone8990-1009-0-WiFi".to_string(),
        ),
    ]
}

fn kugou_format_tracks(songs: &[Value]) -> Vec<Value> {
    let mut out = Vec::new();
    for s in songs {
        let mut hash = s_at(s, &["hash"]);
        if hash.is_empty() {
            hash = s_at(s, &["encode_album_audio_id"]);
        }
        if hash.is_empty() {
            continue;
        }
        let filename = s_at(s, &["filename", "fileName"]);
        let mut name = s_at(s, &["songName", "songname"]);
        if name.is_empty() {
            if let Some((_, n)) = filename.split_once(" - ") {
                name = n.trim().to_string();
            } else {
                name = filename.clone();
            }
        }
        let mut artist = s
            .get("authors")
            .and_then(|v| v.as_array())
            .map(|rows| {
                rows.iter()
                    .map(|a| s_at(a, &["author_name", "name"]).trim().to_string())
                    .filter(|x| !x.is_empty())
                    .collect::<Vec<_>>()
                    .join("/")
            })
            .unwrap_or_default();
        if artist.is_empty() {
            artist = s_at(s, &["singername", "author_name"]).trim().to_string();
        }
        if artist.is_empty() {
            if let Some((a, _)) = filename.split_once(" - ") {
                artist = a
                    .trim()
                    .split('、')
                    .map(str::trim)
                    .filter(|x| !x.is_empty())
                    .collect::<Vec<_>>()
                    .join("/");
            }
        }
        if name.trim().is_empty() {
            continue;
        }
        if let Some(enc) = s.get("encode_album_audio_id").map(vstr) {
            if !enc.is_empty() {
                kv_set(&format!("kg-enc:{hash}"), &enc);
            }
        }
        out.push(json!({
            "name": html_unescape(name.trim()),
            "artist": html_unescape(artist.trim()),
            "url": endpoint("kugou", "url", &hash, None),
            "pic": endpoint("kugou", "pic", &hash, Some("400y400")),
            "lrc": endpoint("kugou", "lrc", &hash, None),
        }));
    }
    out
}

fn is_hash32(s: &str) -> bool {
    s.len() == 32 && s.chars().all(|c| c.is_ascii_hexdigit())
}

async fn kugou_signed_url(id: &str, cookie: &str, max_br: u32) -> String {
    let pairs = cookie_pairs(cookie);
    let get = |name: &str| {
        pairs
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case(name))
            .map(|(_, v)| v.clone())
            .unwrap_or_default()
    };
    let token = get("t");
    let userid = get("KugooID");
    if token.is_empty() || userid.is_empty() {
        return String::new();
    }
    let mid = {
        let m = get("mid");
        if m.is_empty() { get("kg_mid") } else { m }
    };
    let uuid = {
        let u = get("uuid");
        if u.is_empty() { mid.clone() } else { u }
    };
    let dfid = {
        let d = get("dfid");
        if d.is_empty() { get("kg_dfid") } else { d }
    };
    let mut field = if is_hash32(id) {
        "hash"
    } else {
        "encode_album_audio_id"
    };
    for _attempt in 0..2 {
        let params: Vec<(&str, String)> = vec![
            ("srcappid", "2919".into()),
            ("clientver", "20000".into()),
            (
                "clienttime",
                chrono::Utc::now().timestamp_millis().to_string(),
            ),
            ("mid", mid.clone()),
            ("uuid", uuid.clone()),
            ("dfid", dfid.clone()),
            ("appid", "1014".into()),
            ("platid", "4".into()),
            (field, id.to_string()),
            ("token", token.clone()),
            ("userid", userid.clone()),
        ];
        let mut parts: Vec<String> = params.iter().map(|(k, v)| format!("{k}={v}")).collect();
        parts.sort();
        let salt = "NVPh5oo715z5DIWAeQlhMDsWXXQV4hwt";
        let sig = md5_hex(format!("{salt}{}{salt}", parts.join("")).as_bytes());
        let mut query_params: Vec<(&str, String)> = params.clone();
        query_params.push(("signature", sig));
        let url = format!(
            "https://wwwapi.kugou.com/play/songinfo?{}",
            build_qs(&query_params)
        );
        let d = get_json(&url, &kugou_headers(cookie))
            .await
            .unwrap_or(Value::Null);
        let detail = d.get("data").cloned().unwrap_or(Value::Null);
        let bitrate = detail.get("bitrate").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
        let play = {
            let p = s_at(&detail, &["play_url"]);
            if p.is_empty() {
                s_at(&detail, &["play_backup_url"])
            } else {
                p
            }
        };
        if !play.is_empty() && bitrate > 0 && bitrate <= max_br {
            return strip_https(&play);
        }
        let next_id = s_at(&detail, &["encode_album_audio_id"]);
        if field == "hash" && !next_id.is_empty() && next_id != id {
            // Retry once with encode_album_audio_id.
            return kugou_signed_encoded(
                &next_id, &mid, &uuid, &dfid, &token, &userid, cookie, max_br,
            )
            .await;
        }
        field = "encode_album_audio_id";
    }
    String::new()
}

async fn kugou_signed_encoded(
    id: &str,
    mid: &str,
    uuid: &str,
    dfid: &str,
    token: &str,
    userid: &str,
    cookie: &str,
    max_br: u32,
) -> String {
    let params: Vec<(&str, String)> = vec![
        ("srcappid", "2919".into()),
        ("clientver", "20000".into()),
        (
            "clienttime",
            chrono::Utc::now().timestamp_millis().to_string(),
        ),
        ("mid", mid.to_string()),
        ("uuid", uuid.to_string()),
        ("dfid", dfid.to_string()),
        ("appid", "1014".into()),
        ("platid", "4".into()),
        ("encode_album_audio_id", id.to_string()),
        ("token", token.to_string()),
        ("userid", userid.to_string()),
    ];
    let mut parts: Vec<String> = params.iter().map(|(k, v)| format!("{k}={v}")).collect();
    parts.sort();
    let salt = "NVPh5oo715z5DIWAeQlhMDsWXXQV4hwt";
    let sig = md5_hex(format!("{salt}{}{salt}", parts.join("")).as_bytes());
    let mut query_params: Vec<(&str, String)> = params.clone();
    query_params.push(("signature", sig));
    let url = format!(
        "https://wwwapi.kugou.com/play/songinfo?{}",
        build_qs(&query_params)
    );
    let d = get_json(&url, &kugou_headers(cookie))
        .await
        .unwrap_or(Value::Null);
    let detail = d.get("data").cloned().unwrap_or(Value::Null);
    let bitrate = detail.get("bitrate").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
    let play = {
        let p = s_at(&detail, &["play_url"]);
        if p.is_empty() {
            s_at(&detail, &["play_backup_url"])
        } else {
            p
        }
    };
    if !play.is_empty() && bitrate > 0 && bitrate <= max_br {
        strip_https(&play)
    } else {
        String::new()
    }
}

async fn kugou_legacy_url(hash: &str, max_br: u32) -> String {
    let body = json!({
        "relate": 1,
        "userid": "0",
        "vip": 0,
        "appid": 1000,
        "token": "",
        "behavior": "download",
        "area_code": "1",
        "clientver": "8990",
        "resource": [{"id": 0, "type": "audio", "hash": hash}]
    });
    let headers = vec![
        (
            "User-Agent".to_string(),
            "IPhone-8990-searchSong".to_string(),
        ),
        ("Content-Type".to_string(), "application/json".to_string()),
    ];
    let d = post_json(
        "http://media.store.kugou.com/v1/get_res_privilege",
        &headers,
        &body,
    )
    .await
    .unwrap_or(Value::Null);
    let goods = d
        .pointer("/data/0/relate_goods")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    let mut candidates: Vec<(String, u32)> = Vec::new();
    for g in &goods {
        let h = s_at(g, &["hash"]);
        let br = g
            .pointer("/info/bitrate")
            .and_then(|v| v.as_u64())
            .unwrap_or(0) as u32;
        if !h.is_empty() && br > 0 && br <= max_br {
            candidates.push((h, br));
        }
    }
    candidates.sort_by(|a, b| b.1.cmp(&a.1));
    for (h, _) in candidates.into_iter().take(6) {
        let key = md5_hex(format!("{h}kgcloudv2").as_bytes());
        let url = format!(
            "http://trackercdn.kugou.com/i/v2/?{}",
            build_qs(&[
                ("hash", h.clone()),
                ("key", key),
                ("pid", "3".into()),
                ("behavior", "play".into()),
                ("cmd", "25".into()),
                ("version", "8990".into()),
            ])
        );
        if let Some(t) = get_json(&url, &kugou_plain_headers()).await {
            let mut u = s_at(&t, &["url"]);
            if u.is_empty() {
                if let Some(arr) = t.get("url").and_then(|v| v.as_array()) {
                    u = arr.first().map(vstr).unwrap_or_default();
                }
            }
            let br = t.get("bitRate").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
            if !u.is_empty() && (br == 0 || br <= max_br) {
                return strip_https(&u);
            }
        }
    }
    String::new()
}

async fn handle_kugou(o: &Opts<'_>) -> Response {
    match o.t {
        "search" => {
            if let Some(cached) = cache_get(&o.cache_key, 3600)
                && let Ok(rows) = serde_json::from_str::<Value>(&cached)
                && rows.as_array().map(|a| !a.is_empty()).unwrap_or(false)
            {
                return json_resp(rows, 200);
            }
            let url = format!(
                "http://mobilecdn.kugou.com/api/v3/search/song?{}",
                build_qs(&[
                    ("api_ver", "1".into()),
                    ("area_code", "1".into()),
                    ("correct", "1".into()),
                    ("pagesize", "30".into()),
                    ("plat", "2".into()),
                    ("tag", "1".into()),
                    ("sver", "5".into()),
                    ("showtype", "10".into()),
                    ("page", "1".into()),
                    ("keyword", o.id.to_string()),
                    ("version", "8990".into()),
                ])
            );
            let d = get_json(&url, &kugou_plain_headers())
                .await
                .unwrap_or(Value::Null);
            let songs = d
                .pointer("/data/info")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            let out = kugou_format_tracks(&songs);
            if out.is_empty() {
                return json_resp(json!({"error": "search unavailable"}), 502);
            }
            let val = Value::Array(out);
            cache_put(&o.cache_key, &val.to_string());
            return json_resp(val, 200);
        }
        "playlist" => {
            if let Some(cached) = cache_get(&o.cache_key, 3600)
                && let Ok(rows) = serde_json::from_str::<Value>(&cached)
                && rows.as_array().map(|a| !a.is_empty()).unwrap_or(false)
            {
                return json_resp(rows, 200);
            }
            let url = format!(
                "http://mobilecdn.kugou.com/api/v3/special/song?{}",
                build_qs(&[
                    ("specialid", o.id.to_string()),
                    ("area_code", "1".into()),
                    ("page", "1".into()),
                    ("plat", "2".into()),
                    ("pagesize", "-1".into()),
                    ("version", "8990".into()),
                ])
            );
            let d = get_json(&url, &kugou_plain_headers())
                .await
                .unwrap_or(Value::Null);
            let songs = d
                .pointer("/data/info")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            let out = kugou_format_tracks(&songs);
            if out.is_empty() {
                if o.upstream_custom {
                    return handle_upstream(o).await;
                }
                return json_resp(json!({"error": "playlist unavailable"}), 404);
            }
            let val = Value::Array(out);
            cache_put(&o.cache_key, &val.to_string());
            return json_resp(val, 200);
        }
        "album" => {
            if let Some(cached) = cache_get(&o.cache_key, 3600)
                && let Ok(rows) = serde_json::from_str::<Value>(&cached)
                && rows.as_array().map(|a| !a.is_empty()).unwrap_or(false)
            {
                return json_resp(rows, 200);
            }
            let url = format!(
                "http://mobilecdn.kugou.com/api/v3/album/song?{}",
                build_qs(&[
                    ("albumid", o.id.to_string()),
                    ("area_code", "1".into()),
                    ("plat", "2".into()),
                    ("page", "1".into()),
                    ("pagesize", "-1".into()),
                    ("version", "8990".into()),
                ])
            );
            let d = get_json(&url, &kugou_plain_headers())
                .await
                .unwrap_or(Value::Null);
            let songs = d
                .pointer("/data/info")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            let out = kugou_format_tracks(&songs);
            if out.is_empty() {
                return handle_upstream(o).await;
            }
            let val = Value::Array(out);
            cache_put(&o.cache_key, &val.to_string());
            return json_resp(val, 200);
        }
        "artist" => {
            let url = format!(
                "http://mobilecdn.kugou.com/api/v3/singer/song?{}",
                build_qs(&[
                    ("singerid", o.id.to_string()),
                    ("area_code", "1".into()),
                    ("page", "1".into()),
                    ("plat", "0".into()),
                    ("pagesize", "50".into()),
                    ("version", "8990".into()),
                ])
            );
            let d = get_json(&url, &kugou_plain_headers())
                .await
                .unwrap_or(Value::Null);
            let songs = d
                .pointer("/data/info")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            let out = kugou_format_tracks(&songs);
            if out.is_empty() {
                return handle_upstream(o).await;
            }
            return json_resp(Value::Array(out), 200);
        }
        "song" => {
            if let Some(cached) = cache_get(&o.cache_key, 3600)
                && let Ok(rows) = serde_json::from_str::<Value>(&cached)
                && rows.as_array().map(|a| !a.is_empty()).unwrap_or(false)
            {
                return json_resp(rows, 200);
            }
            let url = "http://m.kugou.com/app/i/getSongInfo.php";
            let form = vec![
                ("cmd", "playInfo".to_string()),
                ("hash", o.id.to_string()),
                ("from", "mkugou".to_string()),
            ];
            let d = post_form_json(url, &kugou_plain_headers(), &form)
                .await
                .unwrap_or(Value::Null);
            let out =
                if d.is_object() && !s_at(&d, &["songName", "songname", "fileName"]).is_empty() {
                    kugou_format_tracks(&[d])
                } else {
                    Vec::new()
                };
            if out.is_empty() {
                return handle_upstream(o).await;
            }
            let val = Value::Array(out);
            cache_put(&o.cache_key, &val.to_string());
            return json_resp(val, 200);
        }
        "url" => {
            let max_br = max_kbps(o.bitrate);
            let mut u = String::new();
            if let Some(cached) = cache_get(&o.cache_key, 900)
                && http_location(&cached)
            {
                u = cached;
            }
            if u.is_empty() && !o.cookie.is_empty() {
                u = kugou_signed_url(o.id, o.cookie, max_br).await;
            }
            if u.is_empty() {
                u = kugou_legacy_url(o.id, max_br).await;
            }
            if u.is_empty() {
                if o.upstream_custom {
                    return handle_upstream(o).await;
                }
                return json_resp(
                    json!({"error": "kugou track url unavailable (cookie required)"}),
                    404,
                );
            }
            cache_put(&o.cache_key, &u);
            return if o.stream {
                proxy_audio(&u, None, o.range).await
            } else {
                redirect_resp(&u)
            };
        }
        "lrc" => {
            if let Some(cached) = cache_get(&o.cache_key, 3600)
                && !cached.is_empty()
            {
                return text_resp(cached, 200);
            }
            let search_url = format!(
                "http://krcs.kugou.com/search?{}",
                build_qs(&[
                    ("keyword", "%20-%20".into()),
                    ("ver", "1".into()),
                    ("hash", o.id.to_string()),
                    ("client", "mobi".into()),
                    ("man", "yes".into()),
                ])
            );
            if let Some(d) = get_json_timeout(&search_url, &kugou_plain_headers(), 8).await {
                let accesskey = d
                    .pointer("/candidates/0/accesskey")
                    .map(vstr)
                    .unwrap_or_default();
                let lyric_id = d.pointer("/candidates/0/id").map(vstr).unwrap_or_default();
                if !accesskey.is_empty() && !lyric_id.is_empty() {
                    let dl_url = format!(
                        "http://lyrics.kugou.com/download?{}",
                        build_qs(&[
                            ("charset", "utf8".into()),
                            ("accesskey", accesskey),
                            ("id", lyric_id),
                            ("client", "mobi".into()),
                            ("fmt", "lrc".into()),
                            ("ver", "1".into()),
                        ])
                    );
                    if let Some(ld) = get_json_timeout(&dl_url, &kugou_plain_headers(), 8).await {
                        let content = s_at(&ld, &["content"]);
                        if let Ok(bytes) =
                            base64::engine::general_purpose::STANDARD.decode(content.trim())
                        {
                            let text = String::from_utf8_lossy(&bytes)
                                .trim_start_matches('\u{feff}')
                                .to_string();
                            if !text.is_empty() {
                                cache_put(&o.cache_key, &text);
                                return text_resp(text, 200);
                            }
                        }
                    }
                }
            }
            return handle_upstream(o).await;
        }
        "pic" => {
            let url = "http://m.kugou.com/app/i/getSongInfo.php";
            let form = vec![
                ("cmd", "playInfo".to_string()),
                ("hash", o.id.to_string()),
                ("from", "mkugou".to_string()),
            ];
            let d = post_form_json(url, &kugou_plain_headers(), &form)
                .await
                .unwrap_or(Value::Null);
            let mut img = s_at(&d, &["imgUrl"]);
            if !img.is_empty() {
                let size = if o.param.is_empty() {
                    "400".to_string()
                } else {
                    o.param
                        .split_once('y')
                        .map(|(a, _)| a.to_string())
                        .unwrap_or_else(|| "400".into())
                };
                img = img.replace("{size}", &size);
                img = strip_https(&img);
                return proxy_image(&img, None).await;
            }
            return handle_upstream(o).await;
        }
        _ => json_resp(json!({"error": "unsupported type"}), 404),
    }
}

/* ============================ KuWo ============================ */

const KUWO_DEFAULT_COOKIE: &str = "Hm_lvt_cdb524f42f0ce19b169a8071123a4797=1623339177,1623339183; _ga=GA1.2.1195980605.1579367081; Hm_lpvt_cdb524f42f0ce19b169a8071123a4797=1623339982; kw_token=3E7JFQ7MRPL; _gid=GA1.2.747985028.1623339179; _gat=1";

fn kuwo_headers(cookie: &str) -> Vec<(String, String)> {
    let ck = if cookie.is_empty() {
        KUWO_DEFAULT_COOKIE.to_string()
    } else {
        cookie.to_string()
    };
    let csrf = cookie_pairs(&ck)
        .iter()
        .find(|(k, _)| k == "kw_token")
        .map(|(_, v)| v.clone())
        .unwrap_or_else(|| "3E7JFQ7MRPL".to_string());
    vec![
        ("Cookie".to_string(), ck),
        ("csrf".to_string(), csrf),
        ("Referer".to_string(), "https://www.kuwo.cn/".to_string()),
        ("User-Agent".to_string(), UA.to_string()),
    ]
}

fn kuwo_clear_headers() -> Vec<(String, String)> {
    vec![("User-Agent".to_string(), UA.to_string())]
}

fn kuwo_norm_id(id: &str) -> String {
    id.strip_prefix("MUSIC_").unwrap_or(id).trim().to_string()
}

fn kuwo_artist(artist: &str) -> String {
    artist
        .split('&')
        .map(str::trim)
        .filter(|x| !x.is_empty())
        .collect::<Vec<_>>()
        .join("/")
}

fn kuwo_row(id: &str, name: &str, artist: &str, _album: &str, pic: Option<&str>) -> Value {
    let id = kuwo_norm_id(id);
    if let Some(p) = pic
        && !p.is_empty()
    {
        kv_set(&format!("kuwo-pic:{id}"), p);
    }
    json!({
        "name": html_unescape(name.trim()),
        "artist": html_unescape(&kuwo_artist(&html_unescape(artist))),
        "url": endpoint("kuwo", "url", &id, None),
        "pic": endpoint("kuwo", "pic", &id, Some("400y400")),
        "lrc": endpoint("kuwo", "lrc", &id, None),
    })
}

fn kuwo_rows_from_list(items: &[Value]) -> Vec<Value> {
    let mut out = Vec::new();
    for it in items {
        let mut id = s_at(it, &["MUSICRID", "rid", "id", "DC_TARGETID"]);
        id = kuwo_norm_id(&id);
        if id.is_empty() {
            continue;
        }
        let name = s_at(it, &["NAME", "name", "SONGNAME"]);
        if name.trim().is_empty() {
            continue;
        }
        let artist = s_at(it, &["ARTIST", "artist"]);
        let album = s_at(it, &["ALBUM", "album"]);
        out.push(kuwo_row(&id, &name, &artist, &album, None));
    }
    out
}

async fn kuwo_fetch_song(id: &str) -> Value {
    let norm = kuwo_norm_id(id);
    let url = format!(
        "https://datacenter.kuwo.cn/d.c?{}",
        build_qs(&[
            ("ids", norm),
            ("fpay", "1".into()),
            ("isdownload", "1".into()),
            ("nation", "1".into()),
            ("cmkey", "plist_pl2012".into()),
            ("resenc", "utf8".into()),
            ("force", "no".into()),
            ("ft", "music".into()),
            ("cmd", "query".into()),
        ])
    );
    get_json(&url, &kuwo_clear_headers())
        .await
        .unwrap_or(Value::Null)
}

fn kuwo_parse_album_html(html: &str) -> Vec<Value> {
    let re_id = Regex::new(r"play_detail/(\d+)").ok();
    let re_name = Regex::new(r#"(?s)class="song_name[^"]*"[^>]*>\s*<a[^>]*title="([^"]*)""#).ok();
    let re_name_fallback =
        Regex::new(r#"(?s)class="song_name[^"]*"[^>]*>.*?<a[^>]*>([^<]+)</a>"#).ok();
    let re_artist =
        Regex::new(r#"(?s)class="song_artist[^"]*"[^>]*>.*?<span[^>]*title="([^"]*)""#).ok();
    let re_artist_fallback =
        Regex::new(r#"(?s)class="song_artist[^"]*"[^>]*>.*?<span[^>]*>([^<]+)</span>"#).ok();
    let re_album =
        Regex::new(r#"(?s)class="song_album[^"]*"[^>]*>.*?<span[^>]*title="([^"]*)""#).ok();
    let re_album_fallback =
        Regex::new(r#"(?s)class="song_album[^"]*"[^>]*>.*?<span[^>]*>([^<]+)</span>"#).ok();
    let mut out = Vec::new();
    for block in html.split("class=\"song_item").skip(1) {
        let Some(id_cap) = re_id.as_ref().and_then(|r| r.captures(block)) else {
            continue;
        };
        let id = id_cap
            .get(1)
            .map(|m| m.as_str().to_string())
            .unwrap_or_default();
        if id.is_empty() {
            continue;
        }
        let mut name = re_name
            .as_ref()
            .and_then(|r| r.captures(block))
            .and_then(|c| c.get(1))
            .map(|m| m.as_str().to_string())
            .unwrap_or_default();
        if name.is_empty() {
            name = re_name_fallback
                .as_ref()
                .and_then(|r| r.captures(block))
                .and_then(|c| c.get(1))
                .map(|m| m.as_str().to_string())
                .unwrap_or_default();
        }
        let mut artist = re_artist
            .as_ref()
            .and_then(|r| r.captures(block))
            .and_then(|c| c.get(1))
            .map(|m| m.as_str().to_string())
            .unwrap_or_default();
        if artist.is_empty() {
            artist = re_artist_fallback
                .as_ref()
                .and_then(|r| r.captures(block))
                .and_then(|c| c.get(1))
                .map(|m| m.as_str().to_string())
                .unwrap_or_default();
        }
        let mut album = re_album
            .as_ref()
            .and_then(|r| r.captures(block))
            .and_then(|c| c.get(1))
            .map(|m| m.as_str().to_string())
            .unwrap_or_default();
        if album.is_empty() {
            album = re_album_fallback
                .as_ref()
                .and_then(|r| r.captures(block))
                .and_then(|c| c.get(1))
                .map(|m| m.as_str().to_string())
                .unwrap_or_default();
        }
        if name.trim().is_empty() {
            continue;
        }
        out.push(kuwo_row(&id, &name, &artist, &album, None));
    }
    out
}

async fn handle_kuwo(o: &Opts<'_>) -> Response {
    match o.t {
        "search" => {
            if let Some(cached) = cache_get(&o.cache_key, 3600)
                && let Ok(rows) = serde_json::from_str::<Value>(&cached)
                && rows.as_array().map(|a| !a.is_empty()).unwrap_or(false)
            {
                return json_resp(rows, 200);
            }
            let url = format!(
                "https://www.kuwo.cn/search/searchMusicBykeyWord?{}",
                build_qs(&[
                    ("all", o.id.to_string()),
                    ("pn", "0".into()),
                    ("rn", "30".into()),
                    ("vipver", "1".into()),
                    ("client", "kt".into()),
                    ("ft", "music".into()),
                    ("cluster", "0".into()),
                    ("strategy", "2012".into()),
                    ("encoding", "utf8".into()),
                    ("rformat", "json".into()),
                    ("mobi", "1".into()),
                    ("issubtitle", "1".into()),
                    ("show_copyright_off", "1".into()),
                ])
            );
            let d = get_json(&url, &kuwo_headers(o.cookie))
                .await
                .unwrap_or(Value::Null);
            let items = d
                .get("abslist")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            let out = kuwo_rows_from_list(&items);
            if out.is_empty() {
                return json_resp(json!({"error": "search unavailable"}), 502);
            }
            let val = Value::Array(out);
            cache_put(&o.cache_key, &val.to_string());
            return json_resp(val, 200);
        }
        "song" => {
            if let Some(cached) = cache_get(&o.cache_key, 3600)
                && let Ok(rows) = serde_json::from_str::<Value>(&cached)
                && rows.as_array().map(|a| !a.is_empty()).unwrap_or(false)
            {
                return json_resp(rows, 200);
            }
            let d = kuwo_fetch_song(o.id).await;
            let item = d
                .as_array()
                .and_then(|a| a.first())
                .cloned()
                .or_else(|| d.get("data").cloned())
                .unwrap_or(Value::Null);
            let mut id = s_at(&item, &["id", "rid"]);
            if id.is_empty() {
                id = kuwo_norm_id(o.id);
            }
            let name = s_at(&item, &["name"]);
            if name.is_empty() {
                return handle_upstream(o).await;
            }
            let artist = s_at(&item, &["artist"]);
            let album = s_at(&item, &["album"]);
            let mut pic = s_at(&item, &["albumpic"]);
            if pic.is_empty() {
                pic = s_at(&item, &["pic"]);
            }
            let row = kuwo_row(
                &id,
                &name,
                &artist,
                &album,
                (!pic.is_empty()).then_some(pic.as_str()),
            );
            let val = Value::Array(vec![row]);
            cache_put(&o.cache_key, &val.to_string());
            return json_resp(val, 200);
        }
        "album" => {
            if let Some(cached) = cache_get(&o.cache_key, 3600)
                && let Ok(rows) = serde_json::from_str::<Value>(&cached)
                && rows.as_array().map(|a| !a.is_empty()).unwrap_or(false)
            {
                return json_resp(rows, 200);
            }
            let url = format!("https://www.kuwo.cn/album_detail/{}", o.id);
            let html = get_text(&url, &kuwo_headers(o.cookie))
                .await
                .unwrap_or_default();
            let out = kuwo_parse_album_html(&html);
            if out.is_empty() {
                return handle_upstream(o).await;
            }
            let val = Value::Array(out);
            cache_put(&o.cache_key, &val.to_string());
            return json_resp(val, 200);
        }
        "artist" => {
            let url = format!(
                "https://www.kuwo.cn/api/www/artist/artistMusic?{}",
                build_qs(&[
                    ("artistid", o.id.to_string()),
                    ("pn", "1".into()),
                    ("rn", "50".into()),
                    ("httpsStatus", "1".into()),
                ])
            );
            let d = get_json(&url, &kuwo_headers(o.cookie))
                .await
                .unwrap_or(Value::Null);
            let items = d
                .pointer("/data/list")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            let out = kuwo_rows_from_list(&items);
            if out.is_empty() {
                return handle_upstream(o).await;
            }
            return json_resp(Value::Array(out), 200);
        }
        "playlist" => {
            if let Some(cached) = cache_get(&o.cache_key, 3600)
                && let Ok(rows) = serde_json::from_str::<Value>(&cached)
                && rows.as_array().map(|a| !a.is_empty()).unwrap_or(false)
            {
                return json_resp(rows, 200);
            }
            let url = format!(
                "https://www.kuwo.cn/api/www/playlist/playListInfo?{}",
                build_qs(&[
                    ("pid", o.id.to_string()),
                    ("pn", "1".into()),
                    ("rn", "1000".into()),
                    ("httpsStatus", "1".into()),
                ])
            );
            let d = get_json(&url, &kuwo_headers(o.cookie))
                .await
                .unwrap_or(Value::Null);
            let items = d
                .pointer("/data/musicList")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            let out = kuwo_rows_from_list(&items);
            if out.is_empty() {
                if o.upstream_custom {
                    return handle_upstream(o).await;
                }
                return json_resp(json!({"error": "playlist unavailable"}), 404);
            }
            let val = Value::Array(out);
            cache_put(&o.cache_key, &val.to_string());
            return json_resp(val, 200);
        }
        "url" => {
            let mut u = String::new();
            if let Some(cached) = cache_get(&o.cache_key, 900)
                && http_location(&cached)
            {
                u = cached;
            }
            if u.is_empty() {
                let url = format!(
                    "https://antiserver.kuwo.cn/anti.s?{}",
                    build_qs(&[
                        ("format", "mp3".into()),
                        ("rid", kuwo_norm_id(o.id)),
                        ("response", "url".into()),
                        ("type", "convert_url3".into()),
                    ])
                );
                if let Some(text) = get_text(&url, &kuwo_clear_headers()).await {
                    let trimmed = text.trim();
                    if trimmed.starts_with('{') {
                        if let Ok(v) = serde_json::from_str::<Value>(trimmed) {
                            let code = v.get("code").and_then(|c| c.as_i64()).unwrap_or(200);
                            if code == 200 {
                                let mut cand = s_at(&v, &["url"]);
                                if cand.is_empty() {
                                    cand = v.pointer("/data/url").map(vstr).unwrap_or_default();
                                }
                                if http_location(&cand) {
                                    u = cand;
                                }
                            }
                        }
                    } else if http_location(trimmed) {
                        u = trimmed.to_string();
                    }
                }
                if !u.is_empty() {
                    u = strip_https(&u);
                    cache_put(&o.cache_key, &u);
                }
            }
            if u.is_empty() {
                if o.upstream_custom {
                    return handle_upstream(o).await;
                }
                return json_resp(json!({"error": "kuwo track url unavailable"}), 404);
            }
            return if o.stream {
                proxy_audio(&u, None, o.range).await
            } else {
                redirect_resp(&u)
            };
        }
        "lrc" => {
            if let Some(cached) = cache_get(&o.cache_key, 3600)
                && !cached.is_empty()
            {
                return text_resp(cached, 200);
            }
            let url = format!(
                "https://m.kuwo.cn/newh5/singles/songinfoandlrc?{}",
                build_qs(&[("musicId", kuwo_norm_id(o.id)), ("httpsStatus", "1".into()),])
            );
            let d = get_json(&url, &kuwo_clear_headers())
                .await
                .unwrap_or(Value::Null);
            let mut lyric = String::new();
            if let Some(lines) = d.pointer("/data/lrclist").and_then(|v| v.as_array()) {
                for line in lines {
                    let time = line
                        .get("time")
                        .and_then(|v| v.as_str())
                        .and_then(|s| s.parse::<f64>().ok())
                        .or_else(|| line.get("time").and_then(|v| v.as_f64()));
                    let text = s_at(line, &["lineLyric"]);
                    let Some(t) = time else { continue };
                    if text.is_empty() {
                        continue;
                    }
                    let centis = (t * 100.0).round() as i64;
                    lyric.push_str(&format!(
                        "[{:02}:{:02}.{:02}]{}\n",
                        centis / 6000,
                        (centis / 100) % 60,
                        centis % 100,
                        text
                    ));
                }
            }
            if lyric.is_empty() {
                return handle_upstream(o).await;
            }
            cache_put(&o.cache_key, &lyric);
            return text_resp(lyric, 200);
        }
        "pic" => {
            let id = kuwo_norm_id(o.id);
            let mut pic = kv_get(&format!("kuwo-pic:{id}")).unwrap_or_default();
            if pic.is_empty() {
                let d = kuwo_fetch_song(&id).await;
                let item = d
                    .as_array()
                    .and_then(|a| a.first())
                    .cloned()
                    .or_else(|| d.get("data").cloned())
                    .unwrap_or(Value::Null);
                pic = s_at(&item, &["albumpic"]);
                if pic.is_empty() {
                    pic = s_at(&item, &["pic"]);
                }
                if !pic.is_empty() {
                    kv_set(&format!("kuwo-pic:{id}"), &pic);
                }
            }
            if pic.is_empty() {
                return handle_upstream(o).await;
            }
            let size = if o.param.is_empty() {
                "400".to_string()
            } else {
                o.param
                    .split_once('y')
                    .map(|(a, _)| a.to_string())
                    .unwrap_or_else(|| "400".into())
            };
            let re = Regex::new(r"/albumcover/\d+/").ok();
            if let Some(r) = re {
                pic = r
                    .replace(&pic, format!("/albumcover/{size}/").as_str())
                    .to_string();
            }
            let pic = strip_https(&pic);
            return proxy_image(&pic, Some("https://www.kuwo.cn/")).await;
        }
        _ => json_resp(json!({"error": "unsupported type"}), 404),
    }
}

/* ============================ Qishui ============================ */

const QS_PC_API: &str = "https://api.qishui.com";
const QS_LUNA_API: &str = "https://beta-luna.douyin.com";
const QS_PUBLIC_SEARCH: &str = "https://api-vehicle.volcengine.com/v2/search/type";
const QS_PUBLIC_DETAIL: &str = "https://api-vehicle.volcengine.com/v2/custom/contents";
const QS_WEB_UA: &str = "LunaPC/3.3.0(359450208)";
const QS_PLAYLIST_UA: &str = "LunaPC/3.6.0(424921879)";
const QS_STREAM_UA: &str = "LunaPC/3.0.0(290101097)";
const QS_ANDROID_UA: &str = "Luna/19.1.0 Android";
const QS_MAX_AUDIO_BYTES: usize = 128 * 1024 * 1024;

static QISHUI_CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(90))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent(QS_WEB_UA)
        .build()
        .unwrap_or_else(|_| reqwest::Client::new())
});

static QS_PC_DEVICE_ID: LazyLock<String> = LazyLock::new(|| qs_stable_id());
static QS_PC_INSTALL_ID: LazyLock<String> = LazyLock::new(|| qs_stable_id());
static QS_ANDROID_DEVICE_ID: LazyLock<String> = LazyLock::new(|| qs_stable_id());
static QS_ANDROID_INSTALL_ID: LazyLock<String> = LazyLock::new(|| qs_stable_id());

struct QsAudioCacheEntry {
    at: Instant,
    bytes: Arc<Vec<u8>>,
    ctype: String,
}

static QS_AUDIO_CACHE: LazyLock<Mutex<HashMap<String, QsAudioCacheEntry>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

fn qs_stable_id() -> String {
    let raw = format!(
        "{}{:04}",
        chrono::Utc::now().timestamp_millis(),
        chrono::Utc::now().timestamp_subsec_nanos() % 10000
    );
    raw.chars().take(16).collect()
}

pub(crate) async fn qishui_profile_json(cookie: &str) -> Result<Value, String> {
    let params = qs_pc_params("3.3.0", "359450208", &[]);
    let refs: Vec<(&str, String)> = params
        .iter()
        .map(|(k, v)| (k.as_str(), v.clone()))
        .collect();
    let url = format!("{QS_PC_API}/luna/pc/me?{}", build_qs(&refs));
    qs_request_json(
        &url,
        None,
        cookie,
        &[
            ("Cache-Control", "no-cache, no-store"),
            ("Pragma", "no-cache"),
        ],
        None,
    )
    .await
}

fn qs_merge_params(
    mut base: Vec<(String, String)>,
    extra: &[(&str, String)],
) -> Vec<(String, String)> {
    for (k, v) in extra {
        if let Some(pair) = base.iter_mut().find(|(bk, _)| bk == k) {
            pair.1 = v.clone();
        } else {
            base.push(((*k).to_string(), v.clone()));
        }
    }
    base
}

fn qs_url(base: &str, params: Vec<(String, String)>, include_empty: bool) -> String {
    let filtered: Vec<(String, String)> = params
        .into_iter()
        .filter(|(_, v)| include_empty || !v.is_empty())
        .collect();
    let refs: Vec<(&str, String)> = filtered
        .iter()
        .map(|(k, v)| (k.as_str(), v.clone()))
        .collect();
    format!("{base}?{}", build_qs(&refs))
}

fn qs_pc_params(
    version: &str,
    version_code: &str,
    extra: &[(&str, String)],
) -> Vec<(String, String)> {
    let base = vec![
        ("aid".into(), "386088".into()),
        ("app_name".into(), "luna_pc".into()),
        ("region".into(), "cn".into()),
        ("geo_region".into(), "cn".into()),
        ("os_region".into(), "cn".into()),
        ("sim_region".into(), "".into()),
        ("device_id".into(), QS_PC_DEVICE_ID.clone()),
        ("cdid".into(), "".into()),
        ("version_name".into(), version.to_string()),
        ("version_code".into(), version_code.to_string()),
        ("channel".into(), "official".into()),
        ("build_mode".into(), "master".into()),
        ("network_carrier".into(), "".into()),
        ("ac".into(), "wifi".into()),
        ("tz_name".into(), "Asia/Shanghai".into()),
        ("resolution".into(), "".into()),
        ("device_platform".into(), "windows".into()),
        ("device_type".into(), "Windows".into()),
        ("os_version".into(), "Windows 11".into()),
        ("fp".into(), QS_PC_DEVICE_ID.clone()),
        ("iid".into(), QS_PC_INSTALL_ID.clone()),
    ];
    qs_merge_params(base, extra)
}

fn qs_android_params(extra: &[(&str, String)]) -> Vec<(String, String)> {
    let base = vec![
        ("aid".into(), "386088".into()),
        ("app_name".into(), "luna".into()),
        ("region".into(), "cn".into()),
        ("geo_region".into(), "cn".into()),
        ("os_region".into(), "cn".into()),
        ("sim_region".into(), "".into()),
        ("device_id".into(), QS_ANDROID_DEVICE_ID.clone()),
        ("iid".into(), QS_ANDROID_INSTALL_ID.clone()),
        ("cdid".into(), "".into()),
        ("version_name".into(), "19.1.0".into()),
        ("version_code".into(), "19010000".into()),
        ("channel".into(), "official".into()),
        ("build_mode".into(), "release".into()),
        ("network_carrier".into(), "".into()),
        ("ac".into(), "wifi".into()),
        ("tz_name".into(), "Asia/Shanghai".into()),
        ("resolution".into(), "".into()),
        ("device_platform".into(), "android".into()),
        ("device_type".into(), "Pixel 8".into()),
        ("os_version".into(), "15".into()),
        ("fp".into(), QS_ANDROID_DEVICE_ID.clone()),
    ];
    qs_merge_params(base, extra)
}

fn qs_header_get(obj: &Map<String, Value>, key: &str) -> Option<String> {
    obj.iter()
        .find(|(k, _)| k.eq_ignore_ascii_case(key))
        .map(|(_, v)| vstr(v))
        .filter(|v| !v.is_empty())
}

async fn qs_request_json(
    url: &str,
    body: Option<&Value>,
    cookie: &str,
    extra_headers: &[(&str, &str)],
    signer: Option<(&str, &str)>,
) -> Result<Value, String> {
    let body_text = body.map(|b| b.to_string());
    let trace = format!(
        "00-{}-{}-01",
        md5_hex(
            format!(
                "{}-{}-{}",
                chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0),
                std::process::id(),
                url
            )
            .as_bytes()
        ),
        &md5_hex(body_text.as_deref().unwrap_or("none").as_bytes())[..16]
    );
    let mut headers: Vec<(String, String)> = vec![
        ("Accept".into(), "application/json,text/plain,*/*".into()),
        (
            "Content-Type".into(),
            "application/json; charset=utf-8".into(),
        ),
        ("User-Agent".into(), QS_WEB_UA.into()),
        ("Referer".into(), "https://www.qishui.com/".into()),
        ("x-luna-background-type".into(), "foreground".into()),
        ("x-luna-is-background-req".into(), "0".into()),
        ("x-luna-is-local-user".into(), "1".into()),
        ("x-tt-trace-id".into(), trace),
    ];
    if let Some(bt) = &body_text {
        headers.push(("X-SS-STUB".into(), md5_hex(bt.as_bytes()).to_uppercase()));
    }
    if !cookie.is_empty() {
        headers.push(("Cookie".into(), cookie.to_string()));
    }
    for (k, v) in extra_headers {
        if let Some(pair) = headers
            .iter_mut()
            .find(|(hk, _)| hk.eq_ignore_ascii_case(k))
        {
            pair.1 = (*v).to_string();
        } else {
            headers.push((k.to_string(), v.to_string()));
        }
    }
    if let Some((signer_url, device_id)) = signer {
        let skip = ["cookie", "host", "content-length", "x-helios", "x-medusa"];
        let mut flat: Vec<String> = Vec::new();
        for (k, v) in &headers {
            if skip.contains(&k.to_lowercase().as_str()) {
                continue;
            }
            flat.push(k.to_lowercase());
            flat.push(v.clone());
        }
        let payload = json!({
            "deviceId": device_id,
            "url": url,
            "headers": flat,
        });
        let sign_resp = QISHUI_CLIENT
            .post(signer_url)
            .header("Accept", "application/json")
            .json(&payload)
            .send()
            .await
            .map_err(|e| format!("汽水签名服务不可用: {e}"))?;
        if !sign_resp.status().is_success() {
            return Err(format!("汽水签名服务返回 {}", sign_resp.status().as_u16()));
        }
        let sign_json: Value = sign_resp
            .json()
            .await
            .map_err(|_| "汽水签名服务返回无效 JSON".to_string())?;
        if sign_json.get("ok").and_then(|v| v.as_bool()) != Some(true) {
            return Err("汽水签名服务返回失败".into());
        }
        let nested = sign_json.get("headers").and_then(|v| v.as_object());
        let helios = sign_json
            .as_object()
            .and_then(|m| qs_header_get(m, "X-Helios"))
            .or_else(|| nested.and_then(|m| qs_header_get(m, "x-helios")))
            .unwrap_or_default();
        let medusa = sign_json
            .as_object()
            .and_then(|m| qs_header_get(m, "X-Medusa"))
            .or_else(|| nested.and_then(|m| qs_header_get(m, "x-medusa")))
            .unwrap_or_default();
        if helios.is_empty() || medusa.is_empty() {
            return Err("汽水签名服务返回字段不完整".into());
        }
        headers.push(("X-Helios".into(), helios));
        headers.push(("X-Medusa".into(), medusa));
    }
    let method = if body_text.is_some() {
        reqwest::Method::POST
    } else {
        reqwest::Method::GET
    };
    let mut req = QISHUI_CLIENT.request(method, url);
    for (k, v) in &headers {
        req = req.header(k, v);
    }
    if let Some(bt) = &body_text {
        req = req.body(bt.clone());
    }
    let resp = req.send().await.map_err(|e| format!("汽水请求失败: {e}"))?;
    let status = resp.status();
    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("汽水响应读取失败: {e}"))?;
    if !status.is_success() {
        return Err(format!("汽水接口返回 {}", status.as_u16()));
    }
    let text = String::from_utf8_lossy(&bytes);
    if text.trim().is_empty() {
        return Err("汽水接口返回空响应".into());
    }
    let value: Value =
        serde_json::from_str(&text).map_err(|_| "汽水接口返回无效 JSON".to_string())?;
    let code = value
        .pointer("/status_info/status_code")
        .and_then(|v| v.as_i64())
        .or_else(|| value.get("status_code").and_then(|v| v.as_i64()))
        .unwrap_or(0);
    if code != 0 {
        let msg = value
            .pointer("/status_info/status_msg")
            .or_else(|| value.get("message"))
            .map(vstr)
            .unwrap_or_else(|| format!("汽水状态码 {code}"));
        if code == 1000016 {
            return Err(format!("MUSIC_ACCOUNT_INVALID: {msg}"));
        }
        return Err(msg);
    }
    Ok(value)
}

fn qs_cookie_login(cookie: &str) -> bool {
    cookie_pairs(cookie).iter().any(|(k, v)| {
        !v.is_empty()
            && matches!(
                k.as_str(),
                "sessionid" | "sessionid_ss" | "sid_guard" | "sid_tt"
            )
    })
}

fn qs_first_url(value: &Value) -> String {
    match value {
        Value::String(s) => {
            if s.starts_with("https://") || s.starts_with("http://") {
                s.clone()
            } else {
                String::new()
            }
        }
        Value::Array(arr) => arr
            .iter()
            .map(qs_first_url)
            .find(|s| !s.is_empty())
            .unwrap_or_default(),
        Value::Object(map) => {
            let uri = qs_header_get(map, "uri")
                .or_else(|| qs_header_get(map, "image_uri"))
                .or_else(|| qs_header_get(map, "imageUri"))
                .unwrap_or_default();
            if !uri.is_empty() {
                let bases = map
                    .get("url_list")
                    .or_else(|| map.get("urlList"))
                    .or_else(|| map.get("urls"))
                    .and_then(|v| v.as_array())
                    .cloned()
                    .unwrap_or_default();
                let base = bases
                    .iter()
                    .filter_map(|v| v.as_str())
                    .find(|s| s.starts_with("http://") || s.starts_with("https://"))
                    .unwrap_or("");
                if !base.is_empty() {
                    let prefix = qs_header_get(map, "template_prefix")
                        .or_else(|| qs_header_get(map, "templatePrefix"))
                        .unwrap_or_default();
                    let low = base.to_lowercase();
                    if prefix.is_empty()
                        && (base.contains('?')
                            || base.contains(&uri)
                            || low.ends_with(".jpg")
                            || low.ends_with(".jpeg")
                            || low.ends_with(".png")
                            || low.ends_with(".webp")
                            || low.contains(".jpg?"))
                    {
                        return base.to_string();
                    }
                    if !prefix.is_empty() {
                        return format!(
                            "{}/{}~{}-crop-center:400:400.jpg",
                            base.trim_end_matches('/'),
                            uri.trim_start_matches('/'),
                            prefix
                        );
                    }
                    return format!(
                        "{}/{}",
                        base.trim_end_matches('/'),
                        uri.trim_start_matches('/')
                    );
                }
            }
            for key in ["url", "url_list", "urlList", "urls", "uri"] {
                if let Some(v) = map.get(key) {
                    let u = qs_first_url(v);
                    if !u.is_empty() {
                        return u;
                    }
                }
            }
            String::new()
        }
        _ => String::new(),
    }
}

fn qs_push_name(names: &mut Vec<String>, name: String) {
    let n = name.trim().to_string();
    if !n.is_empty() && !names.contains(&n) {
        names.push(n);
    }
}

fn qs_artist_text(raw: &Value) -> String {
    let mut names: Vec<String> = Vec::new();
    if let Some(a) = raw.get("author_info") {
        let n = s_at(a, &["name", "nickname", "author_name"]);
        if !n.is_empty() {
            qs_push_name(&mut names, n);
        } else if let Some(s) = a.as_str() {
            qs_push_name(&mut names, s.to_string());
        }
    }
    for key in ["author_name", "artist_name", "singername"] {
        let v = s_at(raw, &[key]);
        if !v.is_empty() {
            qs_push_name(&mut names, v);
        }
    }
    for key in ["artists", "singer", "singers"] {
        if let Some(arr) = raw.get(key).and_then(|v| v.as_array()) {
            for item in arr {
                let n = if item.is_string() {
                    vstr(item)
                } else {
                    s_at(item, &["name", "artist_name", "author_name", "nickname"])
                };
                qs_push_name(&mut names, n);
            }
        } else if let Some(s) = raw.get(key).and_then(|v| v.as_str()) {
            qs_push_name(&mut names, s.to_string());
        }
    }
    if names.is_empty() {
        for key in ["artist", "author"] {
            if let Some(s) = raw.get(key).and_then(|v| v.as_str()) {
                qs_push_name(&mut names, s.to_string());
            }
        }
    }
    names.join(" / ")
}

fn qs_map_media(raw: &Value) -> Option<Value> {
    let id = s_at(raw, &["item_id", "id", "track_id", "music_id", "song_id"]);
    let mut name = s_at(raw, &["title", "name"]);
    if name.is_empty() {
        name = s_at(raw, &["song_name", "track_name"]);
    }
    if id.is_empty() || name.trim().is_empty() {
        return None;
    }
    let artist = {
        let a = qs_artist_text(raw);
        if a.is_empty() {
            raw.pointer("/base_info/artists")
                .map(qs_artist_text)
                .unwrap_or_default()
        } else {
            a
        }
    };
    let mut pic = qs_first_url(raw.get("cover_url").unwrap_or(&Value::Null));
    if pic.is_empty() {
        for key in ["url_cover", "cover", "cover_url"] {
            if let Some(v) = raw.get(key) {
                pic = qs_first_url(v);
                if !pic.is_empty() {
                    break;
                }
            }
        }
    }
    if pic.is_empty()
        && let Some(album) = raw.get("album").or_else(|| raw.get("album_info"))
    {
        for key in ["url_cover", "cover_url", "cover"] {
            if let Some(v) = album.get(key) {
                pic = qs_first_url(v);
                if !pic.is_empty() {
                    break;
                }
            }
        }
    }
    Some(json!({
        "name": html_unescape(name.trim()),
        "artist": html_unescape(if artist.trim().is_empty() { "未知歌手" } else { artist.trim() }),
        "url": endpoint("qishui", "url", &id, None),
        "pic": endpoint("qishui", "pic", &id, Some("400y400")),
        "lrc": endpoint("qishui", "lrc", &id, None),
    }))
}

fn qs_extract_tracks(value: &Value) -> Vec<Value> {
    let candidates = [
        "tracks",
        "track_list",
        "songs",
        "song_list",
        "media_resources",
        "media_list",
        "related_media",
        "medias",
        "items",
        "list",
        "recommend_media_list",
    ];
    let roots = [value, value.get("data").unwrap_or(&Value::Null)];
    for root in roots {
        for key in candidates {
            if let Some(arr) = root.get(key).and_then(|v| v.as_array()) {
                let mapped: Vec<Value> = arr.iter().filter_map(qs_map_media).collect();
                if !mapped.is_empty() {
                    return mapped;
                }
            }
        }
    }
    // Deep fallback: find the largest array of track-like objects.
    fn visit(node: &Value, depth: usize, best: &mut Vec<Value>) {
        if depth > 7 {
            return;
        }
        if let Some(arr) = node.as_array() {
            let mapped: Vec<Value> = arr.iter().filter_map(qs_map_media).collect();
            if mapped.len() > best.len() {
                *best = mapped;
            }
            for item in arr.iter().take(80) {
                visit(item, depth + 1, best);
            }
            return;
        }
        if let Some(obj) = node.as_object() {
            for (_, v) in obj.iter().take(120) {
                visit(v, depth + 1, best);
            }
        }
    }
    let mut best = Vec::new();
    visit(value, 0, &mut best);
    best
}

async fn qs_seo_json(id: &str, cookie: &str) -> Result<Value, String> {
    let cache_key = format!("qishui:seo:{id}");
    if let Some(cached) = cache_get(&cache_key, 1800)
        && let Ok(v) = serde_json::from_str::<Value>(&cached)
    {
        return Ok(v);
    }
    let params = qs_android_params(&[
        ("track_id", id.to_string()),
        ("device_platform", "web".into()),
    ]);
    let url = qs_url(&format!("{QS_LUNA_API}/luna/h5/seo_track"), params, false);
    let json = qs_request_json(&url, None, cookie, &[("User-Agent", QS_ANDROID_UA)], None).await?;
    cache_put(&cache_key, &json.to_string());
    Ok(json)
}

async fn qs_public_detail(id: &str, cookie: &str) -> Result<Value, String> {
    let url = format!(
        "{QS_PUBLIC_DETAIL}?{}",
        build_qs(&[
            ("sources", "qishui".into()),
            ("need_author", "true".into()),
            ("need_album", "true".into()),
            ("need_ugc", "true".into()),
            ("need_stat", "true".into()),
            ("item_ids", id.to_string()),
        ])
    );
    qs_request_json(
        &url,
        None,
        cookie,
        &[
            ("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"),
            ("Referer", "https://www.qishui.com/"),
        ],
        None,
    )
    .await
}

async fn qs_song_item(id: &str, cookie: &str) -> Option<Value> {
    if let Ok(seo) = qs_seo_json(id, cookie).await
        && let Some(track) = seo.pointer("/seo_track/track")
    {
        let mut t = track.clone();
        if let Some(a) = seo
            .pointer("/seo_track/track/artists")
            .or_else(|| seo.pointer("/seo_track/track/author_info"))
            .cloned()
        {
            if track.get("artists").is_none() && track.get("author_info").is_none() {
                if let Some(obj) = t.as_object_mut() {
                    obj.insert("artists".into(), a);
                }
            }
        }
        if let Some(row) = qs_map_media(&t) {
            return Some(row);
        }
    }
    if let Ok(detail) = qs_public_detail(id, cookie).await {
        let item = detail
            .pointer("/data/list/0")
            .cloned()
            .unwrap_or(Value::Null);
        if let Some(row) = qs_map_media(&item) {
            return Some(row);
        }
    }
    None
}

fn qs_find_lyric(node: &Value) -> String {
    if let Some(obj) = node.as_object() {
        for (k, v) in obj {
            let lower = k.to_lowercase();
            if lower.contains("lyric") || lower.contains("translation") || lower == "tlyric" {
                if let Some(s) = v.as_str() {
                    if s.contains('[') {
                        return s.to_string();
                    }
                } else if let Some(c) = v.get("content").and_then(|x| x.as_str()) {
                    if c.contains('[') {
                        return c.to_string();
                    }
                }
            }
        }
        for v in obj.values().take(60) {
            let found = qs_find_lyric(v);
            if !found.is_empty() {
                return found;
            }
        }
    } else if let Some(arr) = node.as_array() {
        for v in arr.iter().take(60) {
            let found = qs_find_lyric(v);
            if !found.is_empty() {
                return found;
            }
        }
    }
    String::new()
}

fn qs_normalize_lyric(raw: &str) -> String {
    let text = raw.replace("\\n", "\n");
    let re_line = Regex::new(r"^\[(\d+),(\d+)\](.*)$").ok();
    let re_tag = Regex::new(r"<\d+,\d+,\d+>").ok();
    let mut lines = Vec::new();
    for line in text.split('\n') {
        let trimmed = line.trim();
        if let Some(re) = &re_line
            && let Some(caps) = re.captures(trimmed)
        {
            let start_ms = caps
                .get(1)
                .and_then(|m| m.as_str().parse::<u64>().ok())
                .unwrap_or(0);
            let body = caps.get(3).map(|m| m.as_str()).unwrap_or("");
            let body = re_tag
                .as_ref()
                .map(|r| r.replace_all(body, "").to_string())
                .unwrap_or_else(|| body.to_string());
            let minutes = start_ms / 60000;
            let secs = (start_ms % 60000) as f64 / 1000.0;
            lines.push(format!("[{:02}:{:06.3}]{}", minutes, secs, body));
            continue;
        }
        lines.push(line.to_string());
    }
    lines.join("\n")
}

async fn qs_lyric_text(id: &str, cookie: &str) -> String {
    if let Ok(seo) = qs_seo_json(id, cookie).await {
        let raw = qs_find_lyric(&seo);
        if !raw.is_empty() {
            return qs_normalize_lyric(&raw);
        }
    }
    if let Ok(detail) = qs_public_detail(id, cookie).await {
        let raw = qs_find_lyric(&detail);
        if !raw.is_empty() {
            return qs_normalize_lyric(&raw);
        }
    }
    String::new()
}

async fn qs_pic_url(id: &str, cookie: &str) -> String {
    if let Ok(seo) = qs_seo_json(id, cookie).await {
        for path in [
            "/seo_track/track/album/url_cover",
            "/seo_track/track/url_cover",
            "/seo_track/track/cover_url",
            "/seo_track/track/cover",
        ] {
            if let Some(v) = seo.pointer(path) {
                let u = qs_first_url(v);
                if !u.is_empty() {
                    return u;
                }
            }
        }
    }
    if let Ok(detail) = qs_public_detail(id, cookie).await
        && let Some(item) = detail.pointer("/data/list/0")
    {
        let u = qs_first_url(item.get("cover_url").unwrap_or(&Value::Null));
        if !u.is_empty() {
            return u;
        }
    }
    String::new()
}

#[derive(Clone, Default)]
struct QsStream {
    url: String,
    auth: String,
    bitrate: u32,
    quality: String,
    format: String,
    mime: String,
    is_video: bool,
    is_mp4: bool,
}

fn qs_stream_from_obj(
    node: &Value,
    inherited_auth: &str,
    inherited_quality: &str,
) -> Option<QsStream> {
    let obj = node.as_object()?;
    let url = {
        let mut u = String::new();
        for key in [
            "main_play_url",
            "MainPlayUrl",
            "main_url",
            "url",
            "URL",
            "play_url",
            "PlayURL",
            "backup_play_url",
        ] {
            u = qs_first_url(node.get(key).unwrap_or(&Value::Null));
            if !u.is_empty() {
                break;
            }
        }
        if u.is_empty() {
            u = qs_first_url(node.get("backup_urls").unwrap_or(&Value::Null));
        }
        u
    };
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return None;
    }
    let meta = node
        .get("video_meta")
        .or_else(|| node.get("VideoMeta"))
        .or_else(|| node.get("meta"))
        .cloned()
        .unwrap_or(Value::Null);
    let bitrate = obj
        .get("bitrate")
        .or_else(|| obj.get("Bitrate"))
        .or_else(|| obj.get("real_bitrate"))
        .or_else(|| obj.get("br"))
        .and_then(|v| v.as_u64())
        .or_else(|| meta.get("bitrate").and_then(|v| v.as_u64()))
        .unwrap_or(0) as u32;
    let quality = {
        let mut q = s_at(node, &["quality", "Quality", "definition", "gear_des_key"]);
        if q.is_empty() {
            q = s_at(&meta, &["quality"]);
        }
        if q.is_empty() {
            q = inherited_quality.to_string();
        }
        q
    };
    let format = {
        let mut f = s_at(node, &["format", "Format", "vtype"]);
        if f.is_empty() {
            f = s_at(&meta, &["format", "vtype"]);
        }
        f
    };
    let codec = {
        let mut c = s_at(node, &["codec_type", "codecType"]);
        if c.is_empty() {
            c = s_at(&meta, &["codec_type", "codecType"]);
        }
        c
    };
    let auth = {
        let mut a = s_at(node, &["play_auth", "PlayAuth", "spade_a"]);
        if a.is_empty() {
            a = node
                .pointer("/encrypt_info/spade_a")
                .or_else(|| node.pointer("/encryptInfo/spade_a"))
                .map(vstr)
                .unwrap_or_default();
        }
        if a.is_empty() {
            a = inherited_auth.to_string();
        }
        a
    };
    let mime = url::Url::parse(&url)
        .ok()
        .and_then(|u| {
            u.query_pairs()
                .find(|(k, _)| k == "mime_type")
                .map(|(_, v)| v.to_string())
        })
        .unwrap_or_default();
    let label = format!("{format} {codec}").to_lowercase();
    let audio_codec = ["aac", "flac", "mp3", "m4a", "opus", "audio"]
        .iter()
        .any(|x| label.contains(x));
    let mut is_video = format.to_lowercase().contains("video") && !audio_codec;
    let mime_low = mime.to_lowercase();
    if (mime_low.starts_with("video_") || mime_low.contains("_video_")) && !audio_codec {
        is_video = true;
    }
    let is_mp4 = format!("{format} {mime} {url}")
        .to_lowercase()
        .contains("mp4");
    Some(QsStream {
        url,
        auth,
        bitrate,
        quality,
        format,
        mime,
        is_video,
        is_mp4,
    })
}

fn qs_walk_streams(
    node: &Value,
    inherited_auth: &str,
    inherited_quality: &str,
    depth: usize,
    out: &mut Vec<QsStream>,
) {
    if depth > 8 || out.len() > 400 {
        return;
    }
    match node {
        Value::String(s) => {
            let t = s.trim();
            if (t.starts_with('{') || t.starts_with('[')) && t.len() < 2_000_000 {
                if let Ok(v) = serde_json::from_str::<Value>(t) {
                    qs_walk_streams(&v, inherited_auth, inherited_quality, depth + 1, out);
                }
            }
        }
        Value::Array(arr) => {
            for item in arr.iter().take(250) {
                qs_walk_streams(item, inherited_auth, inherited_quality, depth + 1, out);
            }
        }
        Value::Object(obj) => {
            let mut next_auth = inherited_auth.to_string();
            let mut a = s_at(node, &["play_auth", "PlayAuth", "spade_a"]);
            if a.is_empty() {
                a = node
                    .pointer("/encrypt_info/spade_a")
                    .or_else(|| node.pointer("/encryptInfo/spade_a"))
                    .map(vstr)
                    .unwrap_or_default();
            }
            if !a.is_empty() {
                next_auth = a;
            }
            let mut next_quality = inherited_quality.to_string();
            let q = s_at(node, &["quality", "definition", "gear_des_key"]);
            if !q.is_empty() {
                next_quality = q;
            }
            if let Some(stream) = qs_stream_from_obj(node, &next_auth, &next_quality) {
                out.push(stream);
            }
            for (_, v) in obj.iter().take(250) {
                qs_walk_streams(v, &next_auth, &next_quality, depth + 1, out);
            }
        }
        _ => {}
    }
}

fn qs_collect_streams(payload: &Value) -> Vec<QsStream> {
    let mut out = Vec::new();
    qs_walk_streams(payload, "", "", 0, &mut out);
    let mut seen = Vec::new();
    out.into_iter()
        .filter(|s| {
            if seen.contains(&s.url) {
                false
            } else {
                seen.push(s.url.clone());
                true
            }
        })
        .collect()
}

fn qs_quality_rank(s: &QsStream) -> u32 {
    let label = format!("{} {}", s.quality, s.format).to_lowercase();
    let br = if s.bitrate > 10_000 {
        s.bitrate / 1000
    } else {
        s.bitrate
    };
    if ["studio", "recording", "录音室", "spatial"]
        .iter()
        .any(|x| label.contains(x))
    {
        130
    } else if ["atmos", "dolby", "全景", "hi_res", "hires"]
        .iter()
        .any(|x| label.contains(x))
    {
        120
    } else if ["lossless", "flac", "sq"].iter().any(|x| label.contains(x)) || br >= 900 {
        100
    } else if ["highest", "excellent", "superhigh", "hq"]
        .iter()
        .any(|x| label.contains(x))
    {
        80
    } else if ["higher", "high", "320"].iter().any(|x| label.contains(x)) || br >= 320 {
        70
    } else {
        50
    }
}

fn qs_requested_rank(bitrate: &str) -> u32 {
    match bitrate {
        "flac" => 100,
        "320" => 80,
        _ => 50,
    }
}

fn qs_select_stream(streams: Vec<QsStream>, bitrate: &str) -> Option<QsStream> {
    let audio: Vec<QsStream> = streams.iter().filter(|s| !s.is_video).cloned().collect();
    let mut playable: Vec<QsStream> = if !audio.is_empty() {
        audio
    } else {
        streams.into_iter().filter(|s| s.is_mp4).collect()
    };
    if playable.is_empty() {
        return None;
    }
    playable.sort_by(|a, b| qs_quality_rank(b).cmp(&qs_quality_rank(a)));
    let target = qs_requested_rank(bitrate);
    let chosen = playable
        .iter()
        .find(|s| qs_quality_rank(s) <= target)
        .cloned()
        .unwrap_or_else(|| playable.last().cloned().unwrap());
    Some(chosen)
}

async fn qs_resolve_stream(o: &Opts<'_>) -> Option<QsStream> {
    let cache_key = format!("qishui:url:{}:{}", o.id, o.cache_key);
    if let Some(cached) = cache_get(&cache_key, 900)
        && let Ok(v) = serde_json::from_str::<Value>(&cached)
    {
        let url = s_at(&v, &["url"]);
        if !url.is_empty() {
            return Some(QsStream {
                url,
                auth: s_at(&v, &["auth"]),
                mime: s_at(&v, &["mime"]),
                ..Default::default()
            });
        }
    }
    if qs_cookie_login(o.cookie) && !o.signer_url.is_empty() {
        let params = qs_pc_params("3.0.0", "30000000", &[]);
        let url = qs_url(&format!("{QS_PC_API}/luna/pc/track_v2"), params, true);
        let body = json!({
            "track_id": o.id,
            "media_type": "track",
            "queue_type": "favorite_track_playlist",
            "scene_name": "library"
        });
        if let Ok(json) = qs_request_json(
            &url,
            Some(&body),
            o.cookie,
            &[("User-Agent", QS_STREAM_UA)],
            Some((o.signer_url, &QS_PC_DEVICE_ID)),
        )
        .await
        {
            let streams = qs_collect_streams(&json);
            if let Some(selected) = qs_select_stream(streams, o.bitrate) {
                cache_put(
                    &cache_key,
                    &json!({"url": selected.url, "auth": selected.auth, "mime": selected.mime})
                        .to_string(),
                );
                return Some(selected);
            }
        }
    }
    // Public SEO fallback (full for free tracks, 30s/60s preview for paid tracks).
    if let Ok(seo) = qs_seo_json(o.id, o.cookie).await {
        let payload = seo.get("track_player").cloned().unwrap_or(Value::Null);
        let streams = qs_collect_streams(&payload);
        if let Some(selected) = qs_select_stream(streams, o.bitrate) {
            cache_put(
                &cache_key,
                &json!({"url": selected.url, "auth": selected.auth, "mime": selected.mime})
                    .to_string(),
            );
            return Some(selected);
        }
    }
    None
}

fn qs_validate_audio_url(url: &str) -> bool {
    let Ok(parsed) = url::Url::parse(url) else {
        return false;
    };
    if parsed.scheme() != "https"
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.port().is_some()
        || parsed.fragment().is_some()
    {
        return false;
    }
    let host = parsed.host_str().unwrap_or("");
    host == "douyinvod.com" || host.ends_with(".douyinvod.com")
}

async fn qs_plain_audio(url: &str, range: Option<&str>) -> Response {
    if !qs_validate_audio_url(url) {
        return json_resp(json!({"error": "invalid qishui audio URL"}), 502);
    }
    let mut req = QISHUI_CLIENT
        .get(url)
        .header("Referer", "https://www.qishui.com/");
    if let Some(r) = range
        && r.starts_with("bytes=")
    {
        req = req.header("range", r);
    }
    let resp = match req.send().await {
        Ok(r) => r,
        Err(_) => return json_resp(json!({"error": "qishui audio fetch failed"}), 502),
    };
    if !resp.status().is_success() {
        return json_resp(json!({"error": "qishui audio unavailable"}), 502);
    }
    let status = resp.status();
    let headers = resp.headers().clone();
    let mut out = Response::new(Body::from_stream(resp.bytes_stream()));
    *out.status_mut() = status;
    let h = out.headers_mut();
    h.insert("access-control-allow-origin", HeaderValue::from_static("*"));
    h.insert(
        "access-control-expose-headers",
        HeaderValue::from_static("Content-Length, Content-Range, Accept-Ranges, Content-Type"),
    );
    h.insert(
        "x-content-type-options",
        HeaderValue::from_static("nosniff"),
    );
    h.insert("cache-control", HeaderValue::from_static("no-store"));
    let ctype = headers
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("audio/mp4");
    if let Ok(v) = HeaderValue::from_str(ctype) {
        h.insert("content-type", v);
    }
    let accept = headers
        .get("accept-ranges")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("bytes");
    if let Ok(v) = HeaderValue::from_str(accept) {
        h.insert("accept-ranges", v);
    }
    for key in ["content-length", "content-range"] {
        if let Some(v) = headers.get(key).and_then(|v| v.to_str().ok())
            && let Ok(hv) = HeaderValue::from_str(v)
        {
            h.insert(key, hv);
        }
    }
    out
}

async fn qs_serve_decrypted(
    url: &str,
    auth: &str,
    mime_hint: &str,
    range: Option<&str>,
) -> Response {
    if !qs_validate_audio_url(url) {
        return json_resp(json!({"error": "invalid qishui audio URL"}), 502);
    }
    let key = md5_hex(format!("{url}\n{auth}").as_bytes());
    let mut cached: Option<(Arc<Vec<u8>>, String)> = None;
    if let Ok(guard) = QS_AUDIO_CACHE.lock()
        && let Some(entry) = guard.get(&key)
        && entry.at.elapsed().as_secs() < 6 * 3600
    {
        cached = Some((entry.bytes.clone(), entry.ctype.clone()));
    }
    let (bytes, ctype) = if let Some(hit) = cached {
        hit
    } else {
        let resp = match QISHUI_CLIENT
            .get(url)
            .header("Referer", "https://www.qishui.com/")
            .send()
            .await
        {
            Ok(r) if r.status().is_success() => r,
            _ => return json_resp(json!({"error": "qishui audio fetch failed"}), 502),
        };
        let raw = match resp.bytes().await {
            Ok(b) if b.len() <= QS_MAX_AUDIO_BYTES => b.to_vec(),
            _ => return json_resp(json!({"error": "qishui audio too large"}), 502),
        };
        let (plain, ctype) = if auth.trim().is_empty() {
            let ct = if mime_hint.is_empty() {
                "audio/mp4".to_string()
            } else {
                mime_hint.to_string()
            };
            (raw, ct)
        } else {
            match qs_decrypt_audio(&raw, auth) {
                Ok(v) => v,
                Err(e) => return json_resp(json!({"error": e}), 502),
            }
        };
        let arc = Arc::new(plain);
        if let Ok(mut guard) = QS_AUDIO_CACHE.lock() {
            if guard.len() >= 8 {
                if let Some(oldest) = guard
                    .iter()
                    .min_by_key(|(_, e)| e.at)
                    .map(|(k, _)| k.clone())
                {
                    guard.remove(&oldest);
                }
            }
            guard.insert(
                key.clone(),
                QsAudioCacheEntry {
                    at: Instant::now(),
                    bytes: arc.clone(),
                    ctype: ctype.clone(),
                },
            );
        }
        (arc, ctype)
    };

    let total = bytes.len();
    if total == 0 {
        return json_resp(json!({"error": "qishui audio empty"}), 502);
    }
    let mut start = 0usize;
    let mut end = total - 1;
    let mut status = 200u16;
    if let Some(raw_range) = range
        && let Some(spec) = raw_range.trim().strip_prefix("bytes=")
    {
        let Some((a, b)) = spec.split_once('-') else {
            return range_not_satisfiable(total);
        };
        if a.is_empty() && b.is_empty() {
            return range_not_satisfiable(total);
        }
        if a.is_empty() {
            let suffix = match b.parse::<usize>() {
                Ok(n) if n > 0 && total > 0 => n,
                _ => return range_not_satisfiable(total),
            };
            start = total.saturating_sub(suffix);
            end = total - 1;
        } else {
            let Ok(s) = a.parse::<usize>() else {
                return range_not_satisfiable(total);
            };
            let e = if b.is_empty() {
                total.saturating_sub(1)
            } else {
                match b.parse::<usize>() {
                    Ok(n) => n.min(total.saturating_sub(1)),
                    Err(_) => return range_not_satisfiable(total),
                }
            };
            if s >= total || s > e {
                return range_not_satisfiable(total);
            }
            start = s;
            end = e;
        }
        status = 206;
    }
    let slice = bytes[start..=end].to_vec();
    let mut out = Response::new(Body::from(slice));
    *out.status_mut() = StatusCode::from_u16(status).unwrap_or(StatusCode::OK);
    let h = out.headers_mut();
    if let Ok(v) = HeaderValue::from_str(&ctype) {
        h.insert("content-type", v);
    }
    h.insert("accept-ranges", HeaderValue::from_static("bytes"));
    h.insert("access-control-allow-origin", HeaderValue::from_static("*"));
    h.insert(
        "access-control-expose-headers",
        HeaderValue::from_static("Content-Length, Content-Range, Accept-Ranges, Content-Type"),
    );
    h.insert(
        "cache-control",
        HeaderValue::from_static("private, no-store"),
    );
    h.insert(
        "x-content-type-options",
        HeaderValue::from_static("nosniff"),
    );
    let len = (end - start + 1).to_string();
    if let Ok(v) = HeaderValue::from_str(&len) {
        h.insert("content-length", v);
    }
    if status == 206 {
        if let Ok(v) = HeaderValue::from_str(&format!("bytes {start}-{end}/{total}")) {
            h.insert("content-range", v);
        }
    }
    out
}

fn range_not_satisfiable(total: usize) -> Response {
    let mut out = Response::new(Body::empty());
    *out.status_mut() = StatusCode::RANGE_NOT_SATISFIABLE;
    out.headers_mut().insert(
        "content-range",
        HeaderValue::from_str(&format!("bytes */{total}"))
            .unwrap_or_else(|_| HeaderValue::from_static("bytes */0")),
    );
    out
}

async fn handle_qishui(o: &Opts<'_>) -> Response {
    match o.t {
        "search" => {
            if let Some(cached) = cache_get(&o.cache_key, 3600)
                && let Ok(rows) = serde_json::from_str::<Value>(&cached)
                && rows.as_array().map(|a| !a.is_empty()).unwrap_or(false)
            {
                return json_resp(rows, 200);
            }
            if qs_cookie_login(o.cookie) {
                let params = qs_pc_params(
                    "3.3.0",
                    "359450208",
                    &[
                        ("q", o.id.to_string()),
                        ("cursor", "0".into()),
                        ("count", "30".into()),
                        ("search_method", "input".into()),
                    ],
                );
                let url = qs_url(&format!("{QS_PC_API}/luna/pc/search/track"), params, false);
                if let Ok(json) = qs_request_json(&url, None, o.cookie, &[], None).await {
                    let rows = qs_extract_tracks(&json);
                    if !rows.is_empty() {
                        let val = Value::Array(rows);
                        cache_put(&o.cache_key, &val.to_string());
                        return json_resp(val, 200);
                    }
                }
            }
            let url = format!(
                "{QS_PUBLIC_SEARCH}?{}",
                build_qs(&[
                    ("keyword", o.id.to_string()),
                    ("search_type", "music".into()),
                    ("limit", "30".into()),
                    ("real_offset", "0".into()),
                    ("search_source", "qishui".into()),
                ])
            );
            let json = match qs_request_json(&url, None, "", &[], None).await {
                Ok(v) => v,
                Err(_) => return json_resp(json!({"error": "search unavailable"}), 502),
            };
            let items = json
                .pointer("/data/list")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            let out: Vec<Value> = items.iter().filter_map(qs_map_media).collect();
            if out.is_empty() {
                return json_resp(json!({"error": "search unavailable"}), 502);
            }
            let val = Value::Array(out);
            cache_put(&o.cache_key, &val.to_string());
            json_resp(val, 200)
        }
        "song" => {
            if let Some(cached) = cache_get(&o.cache_key, 3600)
                && let Ok(rows) = serde_json::from_str::<Value>(&cached)
                && rows.as_array().map(|a| !a.is_empty()).unwrap_or(false)
            {
                return json_resp(rows, 200);
            }
            if let Some(row) = qs_song_item(o.id, o.cookie).await {
                let val = Value::Array(vec![row]);
                cache_put(&o.cache_key, &val.to_string());
                return json_resp(val, 200);
            }
            json_resp(json!({"error": "song unavailable"}), 502)
        }
        "lrc" => {
            if let Some(cached) = cache_get(&o.cache_key, 3600)
                && !cached.is_empty()
            {
                return text_resp(cached, 200);
            }
            let text = qs_lyric_text(o.id, o.cookie).await;
            if text.is_empty() {
                return text_resp("", 200);
            }
            cache_put(&o.cache_key, &text);
            text_resp(text, 200)
        }
        "pic" => {
            let url = qs_pic_url(o.id, o.cookie).await;
            if url.is_empty() {
                return text_resp("", 404);
            }
            proxy_image(&url, Some("https://www.qishui.com/")).await
        }
        "album" => {
            if let Some(cached) = cache_get(&o.cache_key, 3600)
                && let Ok(rows) = serde_json::from_str::<Value>(&cached)
                && rows.as_array().map(|a| !a.is_empty()).unwrap_or(false)
            {
                return json_resp(rows, 200);
            }
            let params = qs_pc_params("3.3.0", "359450208", &[("album_id", o.id.to_string())]);
            let detail_url = qs_url(&format!("{QS_PC_API}/luna/pc/album/detail"), params, false);
            let mut rows = Vec::new();
            if let Ok(json) = qs_request_json(&detail_url, None, o.cookie, &[], None).await {
                rows = qs_extract_tracks(&json);
            }
            if rows.is_empty() {
                let params = qs_pc_params("3.6.0", "30060000", &[]);
                let fallback_url = qs_url(
                    &format!("{QS_PC_API}/luna/pc/albums/{}", o.id),
                    params,
                    false,
                );
                if let Ok(json) = qs_request_json(
                    &fallback_url,
                    None,
                    o.cookie,
                    &[("User-Agent", QS_PLAYLIST_UA)],
                    None,
                )
                .await
                {
                    rows = qs_extract_tracks(&json);
                }
            }
            if rows.is_empty() {
                return json_resp(json!({"error": "album empty or unavailable"}), 502);
            }
            let val = Value::Array(rows);
            cache_put(&o.cache_key, &val.to_string());
            json_resp(val, 200)
        }
        "playlist" => {
            if let Some(cached) = cache_get(&o.cache_key, 3600)
                && let Ok(rows) = serde_json::from_str::<Value>(&cached)
                && rows.as_array().map(|a| !a.is_empty()).unwrap_or(false)
            {
                return json_resp(rows, 200);
            }
            if !qs_cookie_login(o.cookie) {
                return json_resp(json!({"error": "qishui cookie required for playlist"}), 401);
            }
            let mut out: Vec<Value> = Vec::new();
            let mut seen: Vec<String> = Vec::new();
            let mut cursor = String::new();
            for _page in 0..5 {
                let params = qs_pc_params(
                    "3.6.0",
                    "30060000",
                    &[
                        ("playlist_id", o.id.to_string()),
                        ("cursor", cursor.clone()),
                        ("count", "100".into()),
                    ],
                );
                let url = qs_url(
                    &format!("{QS_PC_API}/luna/pc/playlist/detail"),
                    params,
                    false,
                );
                let json = match qs_request_json(
                    &url,
                    None,
                    o.cookie,
                    &[("User-Agent", QS_PLAYLIST_UA)],
                    None,
                )
                .await
                {
                    Ok(v) => v,
                    Err(_) => break,
                };
                let batch = qs_extract_tracks(&json);
                for row in batch {
                    let id = s_at(&row, &["url"]);
                    if !seen.contains(&id) {
                        seen.push(id);
                        out.push(row);
                    }
                }
                let next_cursor = s_at(&json, &["next_cursor"]);
                let next_cursor = if next_cursor.is_empty() {
                    s_at(json.get("data").unwrap_or(&Value::Null), &["next_cursor"])
                } else {
                    next_cursor
                };
                let has_more = json
                    .get("has_more")
                    .and_then(|v| v.as_bool())
                    .or_else(|| {
                        json.get("data")
                            .and_then(|d| d.get("has_more"))
                            .and_then(|v| v.as_bool())
                    })
                    .unwrap_or(false);
                if !has_more || next_cursor.is_empty() || next_cursor == cursor {
                    break;
                }
                cursor = next_cursor;
            }
            if out.is_empty() {
                return json_resp(json!({"error": "playlist empty or unavailable"}), 502);
            }
            let val = Value::Array(out);
            cache_put(&o.cache_key, &val.to_string());
            json_resp(val, 200)
        }
        "url" => {
            let Some(stream) = qs_resolve_stream(o).await else {
                return json_resp(json!({"error": "qishui track url unavailable"}), 404);
            };
            if !stream.auth.trim().is_empty() {
                return qs_serve_decrypted(&stream.url, &stream.auth, &stream.mime, o.range).await;
            }
            qs_plain_audio(&stream.url, o.range).await
        }
        _ => json_resp(json!({"error": "unsupported type"}), 404),
    }
}

/* ---------- Qishui encrypted audio (AES-128-CTR / MP4 CENC / FLAC) ---------- */

struct QsBox {
    offset: usize,
    size: usize,
    data_start: usize,
}

fn qs_read_u32(buf: &[u8], off: usize) -> Option<u32> {
    if off + 4 > buf.len() {
        return None;
    }
    Some(u32::from_be_bytes([
        buf[off],
        buf[off + 1],
        buf[off + 2],
        buf[off + 3],
    ]))
}

fn qs_find_box(buf: &[u8], wanted: &[u8; 4], start: usize, end: usize) -> Option<QsBox> {
    let mut offset = start;
    let end = end.min(buf.len());
    while offset + 8 <= end {
        let size = qs_read_u32(buf, offset)? as usize;
        if size < 8 || offset + size > end {
            break;
        }
        if &buf[offset + 4..offset + 8] == wanted {
            return Some(QsBox {
                offset,
                size,
                data_start: offset + 8,
            });
        }
        offset += size;
    }
    None
}

fn qs_find_subslice(hay: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() || hay.len() < needle.len() {
        return None;
    }
    hay.windows(needle.len()).position(|w| w == needle)
}

fn qs_bit_count(mut value: u32) -> u32 {
    value = value.wrapping_sub((value >> 1) & 0x5555_5555);
    value = (value & 0x3333_3333).wrapping_add((value >> 2) & 0x3333_3333);
    (((value.wrapping_add(value >> 4)) & 0x0f0f_0f0f).wrapping_mul(0x0101_0101)) >> 24
}

fn qs_decode_spade_a(value: &str) -> String {
    let raw = value.trim();
    if raw.is_empty() {
        return String::new();
    }
    let source = base64::engine::general_purpose::STANDARD_NO_PAD
        .decode(raw)
        .or_else(|_| base64::engine::general_purpose::STANDARD.decode(raw))
        .unwrap_or_default();
    if source.len() < 3 {
        return String::new();
    }
    let padding = (source[0] ^ source[1] ^ source[2]) as i32 - 48;
    if padding < 0 || source.len() < padding as usize + 2 {
        return String::new();
    }
    let input = &source[1..source.len() - padding as usize];
    let mut working = vec![0xfa, 0x55];
    working.extend_from_slice(input);
    let mut decoded = vec![0u8; input.len()];
    for i in 0..input.len() {
        let mut byte = (input[i] ^ working[i]) as i32 - qs_bit_count(i as u32) as i32 - 21;
        while byte < 0 {
            byte += 0xff;
        }
        decoded[i] = (byte & 0xff) as u8;
    }
    if decoded.is_empty() {
        return String::new();
    }
    let first = decoded[0];
    let skip: i64 = if (48..=57).contains(&first) {
        (first - 48) as i64
    } else if (97..=122).contains(&first) {
        (first - 87) as i64
    } else {
        255
    };
    let end = 1 + source.len() as i64 - padding as i64 - 2 - skip;
    if end > 1 && (end as usize) <= decoded.len() {
        String::from_utf8_lossy(&decoded[1..end as usize]).to_string()
    } else {
        String::new()
    }
}

fn qs_hex_decode(s: &str) -> Option<Vec<u8>> {
    if s.is_empty() || s.len() % 2 != 0 {
        return None;
    }
    let mut out = Vec::with_capacity(s.len() / 2);
    let bytes = s.as_bytes();
    for i in (0..bytes.len()).step_by(2) {
        let hi = (bytes[i] as char).to_digit(16)?;
        let lo = (bytes[i + 1] as char).to_digit(16)?;
        out.push(((hi << 4) | lo) as u8);
    }
    Some(out)
}

fn qs_aes_ctr_decrypt(data: &[u8], key: &[u8; 16], iv: &[u8; 16]) -> Vec<u8> {
    let cipher = Aes128::new(GenericArray::from_slice(key));
    let mut counter = *iv;
    let mut out = Vec::with_capacity(data.len());
    for chunk in data.chunks(16) {
        let mut block = *GenericArray::from_slice(&counter);
        cipher.encrypt_block(&mut block);
        for (i, b) in chunk.iter().enumerate() {
            out.push(b ^ block[i]);
        }
        for i in (0..16).rev() {
            let (v, overflow) = counter[i].overflowing_add(1);
            counter[i] = v;
            if !overflow {
                break;
            }
        }
    }
    out
}

fn qs_is_encrypted_box(typ: &[u8]) -> bool {
    matches!(
        typ,
        b"senc" | b"saio" | b"saiz" | b"sinf" | b"schi" | b"tenc" | b"schm" | b"frma"
    )
}

fn qs_is_container_box(typ: &[u8]) -> bool {
    matches!(
        typ,
        b"moov" | b"trak" | b"mdia" | b"minf" | b"stbl" | b"stsd"
    )
}

struct QsChunkCtx {
    sample_sizes: Vec<u32>,
    entries: Vec<(u32, u32)>,
    chunk_count: usize,
    mdat_offset: usize,
}

fn qs_samples_per_chunk(chunk: u32, entries: &[(u32, u32)]) -> u32 {
    for i in 0..entries.len() {
        let (first, count) = entries[i];
        let next = entries.get(i + 1).map(|e| e.0);
        if chunk >= first && next.map(|n| chunk < n).unwrap_or(true) {
            return count;
        }
    }
    0
}

fn qs_rebuild_chunk_offsets(ctx: &QsChunkCtx) -> Vec<usize> {
    let mut offsets = Vec::new();
    let mut sample_index = 0usize;
    let mut offset = ctx.mdat_offset;
    for chunk in 1..=ctx.chunk_count as u32 {
        offsets.push(offset);
        let count = qs_samples_per_chunk(chunk, &ctx.entries);
        for _ in 0..count {
            if sample_index < ctx.sample_sizes.len() {
                offset += ctx.sample_sizes[sample_index] as usize;
                sample_index += 1;
            }
        }
    }
    offsets
}

fn qs_rewrite_stco(data: &[u8], offsets: &[usize]) -> Result<Vec<u8>, String> {
    let count =
        qs_read_u32(data, 4).ok_or_else(|| "汽水音频 stco 数据不完整".to_string())? as usize;
    if count > offsets.len() {
        return Err("汽水音频 chunk 偏移不足".into());
    }
    if data.len() < 8 || 8 + count * 4 > data.len() {
        return Err("汽水音频 stco 数据不完整".into());
    }
    let mut out = vec![0u8; 8 + count * 4];
    out[..8].copy_from_slice(&data[..8]);
    for (i, off) in offsets.iter().take(count).enumerate() {
        let b = (*off as u32).to_be_bytes();
        out[8 + i * 4..12 + i * 4].copy_from_slice(&b);
    }
    Ok(out)
}

fn qs_clean_box_children(source: &[u8], start: usize, end: usize, ctx: &QsChunkCtx) -> Vec<u8> {
    let mut parts: Vec<u8> = Vec::new();
    let mut offset = start;
    let end = end.min(source.len());
    while offset < end {
        if offset + 8 > end {
            parts.extend_from_slice(&source[offset..end]);
            break;
        }
        let Some(size_u) = qs_read_u32(source, offset) else {
            parts.extend_from_slice(&source[offset..end]);
            break;
        };
        let size = size_u as usize;
        if size < 8 || offset + size > end {
            parts.extend_from_slice(&source[offset..end]);
            break;
        }
        let typ = &source[offset + 4..offset + 8];
        let data_start = offset + 8;
        let box_end = offset + size;
        if qs_is_encrypted_box(typ) {
            offset = box_end;
            continue;
        }
        if typ == b"enca" {
            let fixed_header_end = box_end.min(offset + 36);
            let fixed_header = &source[data_start..fixed_header_end];
            let inner = qs_clean_box_children(source, fixed_header_end, box_end, ctx);
            let total = fixed_header.len() + inner.len() + 8;
            parts.extend_from_slice(&(total as u32).to_be_bytes());
            parts.extend_from_slice(b"mp4a");
            parts.extend_from_slice(fixed_header);
            parts.extend_from_slice(&inner);
        } else if typ == b"stco" {
            let child_data = &source[data_start..box_end];
            let offsets = qs_rebuild_chunk_offsets(ctx);
            match qs_rewrite_stco(child_data, &offsets) {
                Ok(body) => {
                    parts.extend_from_slice(&((body.len() + 8) as u32).to_be_bytes());
                    parts.extend_from_slice(b"stco");
                    parts.extend_from_slice(&body);
                }
                Err(_) => parts.extend_from_slice(&source[offset..box_end]),
            }
        } else if qs_is_container_box(typ) {
            let fixed_header_size = if typ == b"stsd" { 8 } else { 0 };
            let fixed_header_end = box_end.min(data_start + fixed_header_size);
            let fixed_header = &source[data_start..fixed_header_end];
            let inner = qs_clean_box_children(source, fixed_header_end, box_end, ctx);
            let total = fixed_header.len() + inner.len() + 8;
            parts.extend_from_slice(&(total as u32).to_be_bytes());
            parts.extend_from_slice(typ);
            parts.extend_from_slice(fixed_header);
            parts.extend_from_slice(&inner);
        } else {
            parts.extend_from_slice(&source[offset..box_end]);
        }
        offset = box_end;
    }
    parts
}

fn qs_decrypt_audio(encrypted: &[u8], spade_a: &str) -> Result<(Vec<u8>, String), String> {
    let auth = spade_a.trim();
    let hex_key = if !auth.is_empty() && auth.chars().all(|c| c.is_ascii_hexdigit()) {
        auth.to_lowercase()
    } else {
        qs_decode_spade_a(auth).to_lowercase()
    };
    let key_vec = qs_hex_decode(&hex_key).ok_or_else(|| "汽水音频密钥无效".to_string())?;
    if key_vec.len() != 16 {
        return Err("汽水音频密钥无效".into());
    }
    let mut key = [0u8; 16];
    key.copy_from_slice(&key_vec);

    let total_len = encrypted.len();
    let moov = qs_find_box(encrypted, b"moov", 0, total_len)
        .ok_or_else(|| "汽水音频容器缺少必要 MP4 box".to_string())?;
    let trak = qs_find_box(encrypted, b"trak", moov.offset + 8, moov.offset + moov.size)
        .ok_or_else(|| "汽水音频容器缺少必要 MP4 box".to_string())?;
    let mdia = qs_find_box(encrypted, b"mdia", trak.offset + 8, trak.offset + trak.size)
        .ok_or_else(|| "汽水音频容器缺少必要 MP4 box".to_string())?;
    let minf = qs_find_box(encrypted, b"minf", mdia.offset + 8, mdia.offset + mdia.size)
        .ok_or_else(|| "汽水音频容器缺少必要 MP4 box".to_string())?;
    let stbl = qs_find_box(encrypted, b"stbl", minf.offset + 8, minf.offset + minf.size)
        .ok_or_else(|| "汽水音频容器缺少必要 MP4 box".to_string())?;
    let stsd = qs_find_box(encrypted, b"stsd", stbl.offset + 8, stbl.offset + stbl.size)
        .ok_or_else(|| "汽水音频容器缺少必要 MP4 box".to_string())?;
    let stsz = qs_find_box(encrypted, b"stsz", stbl.offset + 8, stbl.offset + stbl.size)
        .ok_or_else(|| "汽水音频容器缺少必要 MP4 box".to_string())?;
    let stsc = qs_find_box(encrypted, b"stsc", stbl.offset + 8, stbl.offset + stbl.size)
        .ok_or_else(|| "汽水音频容器缺少必要 MP4 box".to_string())?;
    let stco = qs_find_box(encrypted, b"stco", stbl.offset + 8, stbl.offset + stbl.size)
        .ok_or_else(|| "汽水音频容器缺少必要 MP4 box".to_string())?;
    let senc = qs_find_box(encrypted, b"senc", moov.offset + 8, moov.offset + moov.size)
        .or_else(|| qs_find_box(encrypted, b"senc", stbl.offset + 8, stbl.offset + stbl.size))
        .ok_or_else(|| "汽水音频容器缺少必要 MP4 box".to_string())?;
    let mdat = qs_find_box(encrypted, b"mdat", 0, total_len)
        .ok_or_else(|| "汽水音频容器缺少必要 MP4 box".to_string())?;
    let _ = mdat;

    let stsz_data = &encrypted[stsz.data_start..stsz.offset + stsz.size];
    let size_fixed = qs_read_u32(stsz_data, 4).ok_or("汽水音频 stsz 数据不完整")? as usize;
    let count = qs_read_u32(stsz_data, 8).ok_or("汽水音频 stsz 数据不完整")? as usize;
    if count > 200_000 {
        return Err("汽水音频样本数量异常".into());
    }
    let sample_sizes: Vec<u32> = if size_fixed != 0 {
        vec![size_fixed as u32; count]
    } else {
        if 12 + count * 4 > stsz_data.len() {
            return Err("汽水音频 stsz 数据不完整".into());
        }
        (0..count)
            .map(|i| qs_read_u32(stsz_data, 12 + i * 4).unwrap_or(0))
            .collect()
    };

    let stsc_data = &encrypted[stsc.data_start..stsc.offset + stsc.size];
    let entry_count = qs_read_u32(stsc_data, 4).ok_or("汽水音频 stsc 数据不完整")? as usize;
    if entry_count > 20_000 || 8 + entry_count * 12 > stsc_data.len() {
        return Err("汽水音频 stsc 数据不完整".into());
    }
    let entries: Vec<(u32, u32)> = (0..entry_count)
        .map(|i| {
            let off = 8 + i * 12;
            (
                qs_read_u32(stsc_data, off).unwrap_or(0),
                qs_read_u32(stsc_data, off + 4).unwrap_or(0),
            )
        })
        .collect();

    let stco_data = &encrypted[stco.data_start..stco.offset + stco.size];
    let chunk_count = qs_read_u32(stco_data, 4).ok_or("汽水音频 stco 数据不完整")? as usize;
    if chunk_count > 200_000 || 8 + chunk_count * 4 > stco_data.len() {
        return Err("汽水音频 stco 数据不完整".into());
    }
    let source_chunk_offsets: Vec<usize> = (0..chunk_count)
        .map(|i| qs_read_u32(stco_data, 8 + i * 4).unwrap_or(0) as usize)
        .collect();

    let senc_data = &encrypted[senc.data_start..senc.offset + senc.size];
    let iv_count = qs_read_u32(senc_data, 4).ok_or("汽水音频 senc 数据不完整")? as usize;
    if iv_count > 200_000 || 8 + iv_count * 8 > senc_data.len() {
        return Err("汽水音频 senc 数据不完整".into());
    }
    let ivs: Vec<[u8; 16]> = (0..iv_count)
        .map(|i| {
            let mut iv = [0u8; 16];
            iv[..8].copy_from_slice(&senc_data[8 + i * 8..16 + i * 8]);
            iv
        })
        .collect();
    if ivs.len() < sample_sizes.len() {
        return Err("汽水音频样本与 IV 数量不一致".into());
    }

    let mut samples: Vec<Vec<u8>> = Vec::with_capacity(sample_sizes.len());
    let mut sample_index = 0usize;
    for chunk in 1..=chunk_count {
        if sample_index >= sample_sizes.len() {
            break;
        }
        let mut offset = source_chunk_offsets[chunk - 1];
        let per_chunk = qs_samples_per_chunk(chunk as u32, &entries);
        if per_chunk == 0 {
            return Err("汽水音频 stsc 缺少 chunk 映射".into());
        }
        for _ in 0..per_chunk {
            if sample_index >= sample_sizes.len() {
                break;
            }
            let size = sample_sizes[sample_index] as usize;
            if offset + size > encrypted.len() {
                return Err("汽水音频样本数据不完整".into());
            }
            samples.push(qs_aes_ctr_decrypt(
                &encrypted[offset..offset + size],
                &key,
                &ivs[sample_index],
            ));
            offset += size;
            sample_index += 1;
        }
    }
    if sample_index != sample_sizes.len() {
        return Err("汽水音频样本数量与 chunk 映射不一致".into());
    }

    let stsd_data = &encrypted[stsd.data_start..stsd.offset + stsd.size];
    let flac_metadata = if let Some(idx) = qs_find_subslice(stsd_data, b"dfLa") {
        if idx >= 4 {
            let size = qs_read_u32(stsd_data, idx - 4).unwrap_or(0) as usize;
            let end = (idx - 4 + size).min(stsd_data.len());
            if idx + 8 <= end {
                stsd_data[idx + 8..end].to_vec()
            } else {
                Vec::new()
            }
        } else {
            Vec::new()
        }
    } else {
        Vec::new()
    };
    if !flac_metadata.is_empty() {
        let mut out = Vec::new();
        out.extend_from_slice(b"fLaC");
        out.extend_from_slice(&flac_metadata);
        for s in &samples {
            out.extend_from_slice(s);
        }
        return Ok((out, "audio/flac".into()));
    }

    let ctx_draft = QsChunkCtx {
        sample_sizes: sample_sizes.clone(),
        entries: entries.clone(),
        chunk_count,
        mdat_offset: 0,
    };
    let draft_moov_len = qs_clean_box_children(
        encrypted,
        moov.offset + 8,
        moov.offset + moov.size,
        &ctx_draft,
    )
    .len();
    let ftyp = qs_find_box(encrypted, b"ftyp", 0, total_len);
    let ftyp_size = ftyp.as_ref().map(|b| b.size).unwrap_or(0);
    let mdat_offset = ftyp_size + draft_moov_len + 16;
    let ctx = QsChunkCtx {
        mdat_offset,
        ..ctx_draft
    };
    let clean_moov_data =
        qs_clean_box_children(encrypted, moov.offset + 8, moov.offset + moov.size, &ctx);
    let mut out = Vec::new();
    if let Some(f) = ftyp {
        out.extend_from_slice(&encrypted[f.offset..f.offset + f.size]);
    }
    out.extend_from_slice(&((clean_moov_data.len() + 8) as u32).to_be_bytes());
    out.extend_from_slice(b"moov");
    out.extend_from_slice(&clean_moov_data);
    let samples_len: usize = samples.iter().map(|s| s.len()).sum();
    out.extend_from_slice(&((samples_len + 8) as u32).to_be_bytes());
    out.extend_from_slice(b"mdat");
    for s in &samples {
        out.extend_from_slice(s);
    }
    Ok((out, "audio/mp4".into()))
}

/* ============================ Upstream fallback ============================ */

fn rewrite_endpoint(server: &str, value: &str, fallback_param: &str) -> String {
    let Ok(parsed) = url::Url::parse(value) else {
        return value.to_string();
    };
    let mut ty = String::new();
    let mut id = String::new();
    let mut param = String::new();
    for (k, v) in parsed.query_pairs() {
        match k.as_ref() {
            "type" => ty = v.to_string(),
            "id" => id = v.to_string(),
            "param" => param = v.to_string(),
            _ => {}
        }
    }
    if ty.is_empty() || id.is_empty() {
        return value.to_string();
    }
    let mut p = None;
    if ty == "pic" {
        let want = if valid_param(&param) {
            param
        } else if valid_param(fallback_param) {
            fallback_param.to_string()
        } else {
            "640y640".to_string()
        };
        p = Some(want);
    }
    endpoint(server, &ty, &id, p.as_deref())
}

async fn handle_upstream(o: &Opts<'_>) -> Response {
    let mut upstream_headers: Vec<(String, String)> = Vec::new();
    if !o.cookie.is_empty() && o.upstream_custom && o.server != "netease" && o.server != "tencent" {
        upstream_headers.push(("Cookie".into(), o.cookie.to_string()));
        upstream_headers.push(("X-Meting-Cookie".into(), o.cookie.to_string()));
    }
    let mut target = format!(
        "{}?{}",
        o.upstream.trim_end_matches('/'),
        build_qs(&[
            ("server", o.server.to_string()),
            ("type", o.t.to_string()),
            ("id", o.id.to_string()),
        ])
    );
    if o.t == "pic" && !o.param.is_empty() {
        target.push_str(&format!("&param={}", o.param));
    }

    if matches!(o.t, "playlist" | "album" | "song" | "search") {
        if let Some(cached) = cache_get(&o.cache_key, 3600)
            && let Ok(v) = serde_json::from_str::<Value>(&cached)
        {
            return json_resp(v, 200);
        }
        let Some(data) = get_json(&target, &upstream_headers).await else {
            return json_resp(json!({"error": "upstream unavailable"}), 502);
        };
        let Some(rows) = data.as_array() else {
            return json_resp(json!({"error": "upstream returned invalid json"}), 502);
        };
        let mut out = Vec::new();
        for row in rows {
            let Some(obj) = row.as_object() else { continue };
            let mut clean = Map::new();
            for field in [
                "id", "name", "title", "artist", "author", "album", "url", "pic", "lrc",
            ] {
                let Some(v) = obj.get(field) else { continue };
                let Some(scalar) = v.as_str().map(String::from).or_else(|| {
                    if v.is_number() || v.is_boolean() {
                        Some(vstr(v))
                    } else {
                        None
                    }
                }) else {
                    continue;
                };
                let mut value = scalar;
                if matches!(field, "url" | "pic" | "lrc") {
                    value = rewrite_endpoint(o.server, &value, o.param);
                }
                if !o.cookie.is_empty() && value.contains(o.cookie) {
                    continue;
                }
                clean.insert(field.to_string(), Value::String(value));
            }
            out.push(Value::Object(clean));
        }
        let val = Value::Array(out);
        cache_put(&o.cache_key, &val.to_string());
        return json_resp(val, 200);
    }

    if o.t == "lrc" {
        if let Some(cached) = cache_get(&o.cache_key, 3600) {
            return text_resp(cached, 200);
        }
        let Some(text) = get_text(&target, &upstream_headers).await else {
            return text_resp("", 502);
        };
        cache_put(&o.cache_key, &text);
        return text_resp(text, 200);
    }

    // url / pic: intercept redirect without following it.
    let mut req = NO_REDIRECT_CLIENT.get(&target);
    for (k, v) in &upstream_headers {
        req = req.header(k, v);
    }
    let resp = req.send().await;
    let mut location = target.clone();
    match resp {
        Ok(r) => {
            let status = r.status();
            if !status.is_redirection() && !status.is_success() {
                return json_resp(json!({"error": "invalid redirect"}), 502);
            }
            if let Some(loc) = r.headers().get("location").and_then(|v| v.to_str().ok())
                && !loc.is_empty()
            {
                location = loc.to_string();
            }
        }
        Err(_) => return json_resp(json!({"error": "invalid redirect"}), 502),
    }
    if o.t == "pic" {
        let size = if o.param.is_empty() {
            "640y640"
        } else {
            o.param
        };
        location = set_query_param(&location, "param", size);
    }
    if !http_location(&location) {
        return json_resp(json!({"error": "invalid redirect"}), 502);
    }
    if o.stream && o.t == "url" {
        return proxy_audio(&location, None, o.range).await;
    }
    redirect_resp(&location)
}

fn set_query_param(url: &str, key: &str, value: &str) -> String {
    let (base, query) = url.split_once('?').unwrap_or((url, ""));
    let mut pairs: Vec<(String, String)> = url::form_urlencoded::parse(query.as_bytes())
        .into_owned()
        .collect();
    let mut found = false;
    for (k, v) in pairs.iter_mut() {
        if k == key {
            *v = value.to_string();
            found = true;
        }
    }
    if !found {
        pairs.push((key.to_string(), value.to_string()));
    }
    let refs: Vec<(&str, String)> = pairs.iter().map(|(k, v)| (k.as_str(), v.clone())).collect();
    format!("{base}?{}", build_qs(&refs))
}
