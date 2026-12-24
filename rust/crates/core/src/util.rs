use chrono::{DateTime, NaiveDateTime, Utc};
use pulldown_cmark::{Options, Parser, html};
use serde_json::{Value, json};

pub fn uid() -> String {
    uuid::Uuid::new_v4().to_string()
}

pub fn html_escape(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(ch),
        }
    }
    out
}

pub fn render_md(source: &str) -> String {
    let mut options = Options::empty();
    options.insert(Options::ENABLE_TABLES);
    options.insert(Options::ENABLE_STRIKETHROUGH);
    options.insert(Options::ENABLE_TASKLISTS);
    options.insert(Options::ENABLE_FOOTNOTES);
    let parser = Parser::new_ext(source, options);
    let mut html_out = String::new();
    html::push_html(&mut html_out, parser);
    sanitize_html(&html_out)
}

/// Remove dangerous markup from HTML before it is stored or served.
/// Markdown and imported HTML both pass through this allow-list sanitizer.
pub fn sanitize_html(input: &str) -> String {
    ammonia::clean(input)
}

pub fn strip_html(input: &str) -> String {
    let re = regex::Regex::new(r"(?is)<[^>]*>").unwrap();
    re.replace_all(input, " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

pub fn plain_text(source: &str) -> String {
    // Drop common markdown markers, then strip tags.
    let re = regex::Regex::new(r"(?m)^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+").unwrap();
    let text = re.replace_all(source, "");
    let re = regex::Regex::new(r"!\[[^\]]*\]\([^)]*\)|\[([^\]]*)\]\([^)]*\)").unwrap();
    let text = re.replace_all(&text, "$1");
    let text = text
        .replace("**", "")
        .replace("__", "")
        .replace('`', "")
        .replace("~~", "");
    strip_html(&text)
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn before_more(source: &str) -> &str {
    // Ignore markers in code fences where possible.
    let mut in_fence = false;
    let mut offset = 0usize;
    for line in source.split_inclusive('\n') {
        let trimmed = line.trim_start();
        if trimmed.starts_with("```") {
            in_fence = !in_fence;
        }
        if !in_fence
            && (trimmed.to_lowercase().starts_with("<!-- more -->")
                || line.to_lowercase().contains("<!-- more -->"))
            && let Some(idx) = line.to_lowercase().find("<!-- more -->")
        {
            return &source[..offset + idx];
        }
        offset += line.len();
    }
    source
}

pub fn make_excerpt(source: &str, length: usize) -> String {
    let text = plain_text(before_more(source));
    let chars: Vec<char> = text.chars().collect();
    if chars.len() > length {
        format!("{}…", chars[..length].iter().collect::<String>())
    } else {
        text
    }
}

pub fn slugify(input: &str) -> String {
    let mut out = String::new();
    let mut last_dash = false;
    for ch in input.trim().to_lowercase().chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch);
            last_dash = false;
        } else if ch.is_alphanumeric() {
            // Keep CJK characters for readable slugs.
            out.push(ch);
            last_dash = false;
        } else if (ch.is_whitespace() || ch == '-' || ch == '_' || ch == '.')
            && !last_dash
            && !out.is_empty()
        {
            out.push('-');
            last_dash = true;
        }
    }
    let out = out.trim_matches('-').to_string();
    if out.is_empty() {
        format!("post-{}", &uid()[..8])
    } else {
        out
    }
}

pub fn sql_now() -> String {
    Utc::now().format("%Y-%m-%d %H:%M:%S").to_string()
}

pub fn iso_now() -> String {
    Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

pub fn parse_sqlite_date(raw: &str) -> Option<DateTime<Utc>> {
    if raw.is_empty() {
        return None;
    }
    if let Ok(dt) = DateTime::parse_from_rfc3339(raw) {
        return Some(dt.with_timezone(&Utc));
    }
    for fmt in ["%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M:%S%.f"] {
        if let Ok(ndt) = NaiveDateTime::parse_from_str(raw, fmt) {
            return Some(DateTime::<Utc>::from_naive_utc_and_offset(ndt, Utc));
        }
    }
    // SQLite datetime('now') strings are UTC.
    None
}

pub fn format_date(raw: &str, fmt: Option<&str>) -> String {
    let Some(dt) = parse_sqlite_date(raw) else {
        return raw.to_string();
    };
    match fmt {
        None | Some("") | Some("date") => dt.format("%Y-%m-%d").to_string(),
        Some(f) => {
            let mut out = String::new();
            let chars = f.chars();
            for c in chars {
                let rep = match c {
                    'Y' => dt.format("%Y").to_string(),
                    'm' => dt.format("%m").to_string(),
                    'd' => dt.format("%d").to_string(),
                    'H' => dt.format("%H").to_string(),
                    'i' => dt.format("%M").to_string(),
                    's' => dt.format("%S").to_string(),
                    other => {
                        out.push(other);
                        continue;
                    }
                };
                out.push_str(&rep);
            }
            out
        }
    }
}

pub fn page_meta(total: i64, page: i64, page_size: i64, min_one: bool) -> Value {
    let pages = ((total + page_size - 1) / page_size).max(if min_one { 1 } else { 0 });
    json!({
        "total": total,
        "page": page,
        "pageSize": page_size,
        "totalPages": pages,
        "hasNext": page * page_size < total,
        "hasPrev": page > 1,
    })
}

pub fn bounded_pagination(
    page: Option<i64>,
    page_size: Option<i64>,
    default_size: i64,
    max_size: i64,
) -> (i64, i64, i64) {
    let page = page.filter(|p| *p > 0).unwrap_or(1);
    let page_size = page_size
        .filter(|p| *p > 0)
        .unwrap_or(default_size)
        .min(max_size);
    let offset = (page - 1) * page_size;
    (page, page_size, offset)
}

pub fn url_encode(input: &str) -> String {
    percent_encoding::utf8_percent_encode(input, percent_encoding::NON_ALPHANUMERIC).to_string()
}

pub fn parse_bool(value: &Value) -> Option<bool> {
    match value {
        Value::Bool(b) => Some(*b),
        Value::Number(n) => n.as_i64().map(|v| v != 0),
        Value::String(s) => match s.trim().to_lowercase().as_str() {
            "true" | "1" | "on" | "yes" => Some(true),
            "false" | "0" | "off" | "no" => Some(false),
            _ => None,
        },
        _ => None,
    }
}
