use regex::Regex;
use rusqlite::{Connection, OptionalExtension};
use serde_json::Value;
use std::collections::HashMap;

#[derive(Clone, Debug)]
pub struct PermalinkOptions {
    pub permalink: String,
    pub page_pattern: String,
    pub category_prefix: String,
    pub tag_prefix: String,
    pub archive_path: String,
    pub search_path: String,
}

impl Default for PermalinkOptions {
    fn default() -> Self {
        Self {
            permalink: "/archives/{cid}/".into(),
            page_pattern: "/page/{slug}".into(),
            category_prefix: "/category/{slug}/".into(),
            tag_prefix: "/tag/{slug}/".into(),
            archive_path: "/archive".into(),
            search_path: "/search".into(),
        }
    }
}

impl PermalinkOptions {
    pub fn read(conn: &Connection) -> Self {
        let mut opts = Self::default();
        if let Ok(mut stmt) = conn.prepare("SELECT key, value FROM options WHERE key IN ('permalink','page_pattern','category_prefix','tag_prefix','archive_path','search_path')")
            && let Ok(rows) = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))) {
                for (k, v) in rows.flatten() {
                    match k.as_str() {
                        "permalink" => opts.permalink = v,
                        "page_pattern" => opts.page_pattern = v,
                        "category_prefix" => opts.category_prefix = v,
                        "tag_prefix" => opts.tag_prefix = v,
                        "archive_path" => opts.archive_path = v,
                        "search_path" => opts.search_path = v,
                        _ => {}
                    }
                }
            }
        opts
    }

    pub fn template_for(&self, kind: &str) -> &str {
        match kind {
            "post" => &self.permalink,
            "page" => &self.page_pattern,
            "category" => &self.category_prefix,
            "tag" => &self.tag_prefix,
            _ => &self.permalink,
        }
    }
}

fn encode_segment(segment: &str) -> String {
    percent_encoding::utf8_percent_encode(segment, percent_encoding::NON_ALPHANUMERIC)
        .to_string()
        .replace("%2D", "-")
        .replace("%2E", ".")
        .replace("%5F", "_")
        .replace("%7E", "~")
}

fn token_regex() -> &'static Regex {
    static RE: std::sync::OnceLock<Regex> = std::sync::OnceLock::new();
    RE.get_or_init(|| Regex::new(r"\{([^{}]+)\}").expect("valid token regex"))
}

fn render_template(template: &str, values: &HashMap<&str, String>) -> Option<String> {
    if !template.starts_with('/') {
        return None;
    }
    let trailing = template.ends_with('/');
    let trimmed = template.trim_end_matches('/');
    let mut out = Vec::new();
    for raw_seg in trimmed.trim_start_matches('/').split('/') {
        let mut seg = raw_seg.to_string();
        for cap in token_regex().captures_iter(raw_seg) {
            let key = cap.get(1)?.as_str();
            let val = values.get(key)?;
            seg = seg.replace(&cap[0], val);
        }
        if seg.contains('{') || seg.contains('}') {
            return None;
        }
        out.push(encode_segment(&seg));
    }
    if out.is_empty() {
        return None;
    }
    Some(format!(
        "/{}{}",
        out.join("/"),
        if trailing { "/" } else { "" }
    ))
}

fn date_parts(item: &Value) -> HashMap<&'static str, String> {
    let mut map = HashMap::new();
    let raw = item
        .get("published_at")
        .and_then(|v| v.as_str())
        .or_else(|| item.get("created_at").and_then(|v| v.as_str()))
        .unwrap_or("");
    if let Some(dt) = crate::util::parse_sqlite_date(raw) {
        map.insert("year", dt.format("%Y").to_string());
        map.insert("month", dt.format("%m").to_string());
        map.insert("day", dt.format("%d").to_string());
    }
    map
}

pub fn permalink_path(
    kind: &str,
    item: &Value,
    category_slug: Option<&str>,
    opts: &PermalinkOptions,
) -> String {
    let template = opts.template_for(kind);
    let mut values: HashMap<&str, String> = HashMap::new();
    if kind == "post" || kind == "page" {
        let id = item.get("id").and_then(|v| v.as_str()).unwrap_or("");
        let cid = id.strip_prefix("typecho-").unwrap_or(id).to_string();
        values.insert("cid", cid);
        if let Some(slug) = item.get("slug").and_then(|v| v.as_str()) {
            values.insert("slug", slug.to_string());
        }
        if let Some(cat) =
            category_slug.or_else(|| item.get("category_slug").and_then(|v| v.as_str()))
        {
            values.insert("category", cat.to_string());
        }
        values.extend(date_parts(item));
    } else {
        let id = item
            .get("id")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        values.insert("mid", id);
        if let Some(slug) = item.get("slug").and_then(|v| v.as_str()) {
            values.insert("slug", slug.to_string());
        }
    }
    if let Some(path) = render_template(template, &values) {
        return path;
    }
    let slug = item.get("slug").and_then(|v| v.as_str()).unwrap_or("");

    match kind {
        "category" => format!("/category/{}/", encode_segment(slug)),
        "tag" => format!("/tag/{}/", encode_segment(slug)),
        _ => format!("/{}/{}", kind, encode_segment(slug)),
    }
}

pub fn page_path(conn: &Connection, page: &Value, opts: &PermalinkOptions) -> String {
    let id = page.get("id").and_then(|v| v.as_str()).unwrap_or("");
    let parent_id = page.get("parent_id").and_then(|v| v.as_str()).unwrap_or("");
    let has_children: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM posts WHERE type='page' AND parent_id=?1 AND status='published' AND visibility='public')",
        [id], |r| r.get::<_, i64>(0),
    ).map(|v| v != 0).unwrap_or(false);
    if parent_id.is_empty() && !has_children {
        return permalink_path("page", page, None, opts);
    }
    // Build ancestor chain (root..parent), guarding cycles.
    let mut slugs = vec![
        page.get("slug")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string(),
    ];
    let mut seen = std::collections::HashSet::new();
    seen.insert(id.to_string());
    let mut cursor = parent_id.to_string();
    let mut guard = 0;
    while !cursor.is_empty() && guard < 16 {
        guard += 1;
        if !seen.insert(cursor.clone()) {
            break;
        }
        let parent: Option<(String, String)> = conn
            .query_row(
                "SELECT slug, COALESCE(parent_id,'') FROM posts WHERE id=?1 AND type='page'",
                [&cursor],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .ok()
            .flatten();
        let Some((slug, next)) = parent else {
            break;
        };
        slugs.insert(0, slug);
        cursor = next;
    }
    format!(
        "/{}",
        slugs
            .iter()
            .map(|s| encode_segment(s))
            .collect::<Vec<_>>()
            .join("/")
    )
}

fn escape_regex(s: &str) -> String {
    let mut out = String::new();
    for ch in s.chars() {
        if "\\.[]{}()*+?^$|".contains(ch) {
            out.push('\\');
        }
        out.push(ch);
    }
    out
}

fn compile_template(template: &str) -> Option<(Regex, Vec<String>, bool)> {
    if !template.starts_with('/') {
        return None;
    }
    let trailing = template.ends_with('/');
    let trimmed = template.trim_end_matches('/');
    let mut segments = Vec::new();
    let mut tokens = Vec::new();
    for raw in trimmed.trim_start_matches('/').split('/') {
        let mut pattern = String::new();
        let mut cursor = 0usize;
        for cap in token_regex().captures_iter(raw) {
            let m = cap.get(0)?;
            let token = cap.get(1)?.as_str().to_string();
            pattern.push_str(&escape_regex(&raw[cursor..m.start()]));
            let token_pattern = match token.as_str() {
                "year" => r"(\d{4})",
                "month" | "day" => r"(\d{2})",
                _ => r"(.+?)",
            };
            pattern.push_str(token_pattern);
            tokens.push(token);
            cursor = m.end();
        }
        pattern.push_str(&escape_regex(&raw[cursor..]));
        segments.push(pattern);
    }
    if segments.is_empty() {
        return None;
    }
    let regex = Regex::new(&format!("^{}$", segments.join("/"))).ok()?;
    Some((regex, tokens, trailing))
}

fn path_segments(path: &str) -> Option<Vec<String>> {
    if !path.starts_with('/') || path.contains('?') || path.contains('#') || path.contains("//") {
        return None;
    }
    let trimmed = path.trim_end_matches('/');
    let parts: Vec<String> = trimmed
        .trim_start_matches('/')
        .split('/')
        .map(|p| {
            percent_encoding::percent_decode_str(p)
                .decode_utf8_lossy()
                .to_string()
        })
        .collect();
    if parts.iter().any(|p| p.is_empty() || p == "." || p == "..") {
        return None;
    }
    let reserved = ["api", "admin", "uploads", "themes", "_astro"];
    if let Some(first) = parts.first()
        && reserved.contains(&first.to_lowercase().as_str())
    {
        return None;
    }
    Some(parts)
}

fn lookup(
    conn: &Connection,
    kind: &str,
    values: &HashMap<String, String>,
) -> Option<(String, String)> {
    if kind == "post" || kind == "page" {
        let mut sql = "SELECT p.id, p.slug FROM posts p LEFT JOIN categories c ON c.id=p.category_id WHERE p.type=?1 AND p.status='published' AND p.visibility='public' AND (p.password IS NULL OR p.password='') AND (p.published_at IS NULL OR datetime(p.published_at) <= datetime('now'))".to_string();
        let mut params: Vec<String> = vec![kind.to_string()];
        if let Some(cid) = values.get("cid") {
            sql.push_str(&format!(" AND (p.id = ?{}", params.len() + 1));
            params.push(cid.clone());
            sql.push_str(&format!(" OR p.id = ?{})", params.len() + 1));
            params.push(format!("typecho-{}", cid));
        }
        if let Some(slug) = values.get("slug") {
            sql.push_str(&format!(" AND p.slug = ?{}", params.len() + 1));
            params.push(slug.clone());
        }
        if let Some(cat) = values.get("category") {
            sql.push_str(&format!(" AND c.slug = ?{}", params.len() + 1));
            params.push(cat.clone());
        }
        sql.push_str(" LIMIT 1");
        let param_refs: Vec<&dyn rusqlite::ToSql> =
            params.iter().map(|s| s as &dyn rusqlite::ToSql).collect();
        return conn
            .query_row(&sql, param_refs.as_slice(), |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
            })
            .optional()
            .ok()
            .flatten();
    }
    let table = if kind == "category" {
        "categories"
    } else {
        "tags"
    };
    let mut sql = format!("SELECT id, slug FROM {} WHERE 1=1", table);
    let mut params: Vec<String> = Vec::new();
    if let Some(mid) = values.get("mid") {
        sql.push_str(&format!(" AND id = ?{}", params.len() + 1));
        params.push(mid.clone());
    }
    if let Some(slug) = values.get("slug") {
        sql.push_str(&format!(" AND slug = ?{}", params.len() + 1));
        params.push(slug.clone());
    }
    sql.push_str(" LIMIT 1");
    let param_refs: Vec<&dyn rusqlite::ToSql> =
        params.iter().map(|s| s as &dyn rusqlite::ToSql).collect();
    conn.query_row(&sql, param_refs.as_slice(), |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
    })
    .optional()
    .ok()
    .flatten()
}

pub fn resolve_permalink(
    conn: &Connection,
    path: &str,
    opts: &PermalinkOptions,
) -> Option<(String, String)> {
    let segments = path_segments(path)?;
    let joined = segments.join("/");
    let mut matches: Vec<(String, String)> = Vec::new();
    for kind in ["post", "page", "category", "tag"] {
        let mut templates = vec![opts.template_for(kind).to_string()];
        let legacy = format!("/{}/{{slug}}", kind);
        if !templates.contains(&legacy) {
            templates.push(legacy);
        }
        if kind == "post" {
            let alt = "/archives/{slug}/".to_string();
            if !templates.contains(&alt) {
                templates.push(alt);
            }
        }
        for template in templates {
            let Some((re, tokens, _trailing)) = compile_template(&template) else {
                continue;
            };
            let Some(caps) = re.captures(&joined) else {
                continue;
            };
            let mut values = HashMap::new();
            for (i, token) in tokens.iter().enumerate() {
                values.insert(
                    token.clone(),
                    caps.get(i + 1)
                        .map(|m| m.as_str().to_string())
                        .unwrap_or_default(),
                );
            }
            let Some((id, slug)) = lookup(conn, kind, &values) else {
                continue;
            };
            matches.push((kind.to_string(), format!("{}:{}", id, slug)));
        }
    }
    // Hierarchical pages (and single-segment pages with children).
    if segments.len() == 1 {
        let page: Option<(String, String)> = conn.query_row(
            "SELECT id, slug FROM posts WHERE type='page' AND slug=?1 AND (parent_id IS NULL OR parent_id='') AND status='published' AND visibility='public' LIMIT 1",
            [&segments[0]], |r| Ok((r.get(0)?, r.get(1)?)),
        ).optional().ok().flatten();
        if let Some((id, slug)) = page {
            let has_children: i64 = conn.query_row("SELECT COUNT(*) FROM posts WHERE type='page' AND parent_id=?1 AND status='published'", [&id], |r| r.get(0)).unwrap_or(0);
            if has_children > 0 {
                matches.push(("page".into(), format!("{}:{}", id, slug)));
            }
        }
    } else if segments.len() > 1
        && let Some((id, slug)) = lookup(conn, "page", &{
            let mut m = HashMap::new();
            m.insert(
                "slug".to_string(),
                segments.last().cloned().unwrap_or_default(),
            );
            m
        })
    {
        let parent: Option<String> = conn
            .query_row("SELECT parent_id FROM posts WHERE id=?1", [&id], |r| {
                r.get::<_, Option<String>>(0)
            })
            .optional()
            .ok()
            .flatten()
            .flatten();
        if parent.as_deref() == Some(segments[segments.len() - 2].as_str()) {
            matches.push(("page".into(), format!("{}:{}", id, slug)));
        }
    }
    matches.dedup();
    if matches.len() == 1 {
        let (kind, combined) = matches.remove(0);
        let (_, slug) = combined.split_once(':')?;
        return Some((kind, slug.to_string()));
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(r#"
            CREATE TABLE options (key TEXT UNIQUE, value TEXT);
            CREATE TABLE categories (id TEXT, slug TEXT);
            CREATE TABLE tags (id TEXT, slug TEXT);
            CREATE TABLE posts (id TEXT, title TEXT, slug TEXT, type TEXT, status TEXT, visibility TEXT, password TEXT, published_at TEXT, created_at TEXT, category_id TEXT);
            INSERT INTO posts VALUES ('post-1', 'Hello', 'hello-world', 'post', 'published', 'public', NULL, '2026-01-02 03:04:05', '2026-01-02 03:04:05', NULL);
        "#).unwrap();
        conn
    }

    #[test]
    fn renders_and_resolves_default_permalink() {
        let conn = test_conn();
        let opts = PermalinkOptions::read(&conn);
        let path = permalink_path(
            "post",
            &serde_json::json!({"id": "post-1", "slug": "hello-world", "published_at": "2026-01-02 03:04:05"}),
            None,
            &opts,
        );
        assert_eq!(path, "/archives/post-1/");
        let resolved = resolve_permalink(&conn, &path, &opts).expect("resolved");
        assert_eq!(resolved, ("post".to_string(), "hello-world".to_string()));
        assert!(resolve_permalink(&conn, "/archives/missing/", &opts).is_none());
    }

    #[test]
    fn supports_slug_and_date_patterns() {
        let conn = test_conn();
        let opts = PermalinkOptions {
            permalink: "/{year}/{month}/{slug}/".into(),
            ..Default::default()
        };
        let path = permalink_path(
            "post",
            &serde_json::json!({"id": "post-1", "slug": "hello-world", "published_at": "2026-01-02 03:04:05"}),
            None,
            &opts,
        );
        assert_eq!(path, "/2026/01/hello-world/");
        let resolved = resolve_permalink(&conn, &path, &opts).expect("resolved date permalink");
        assert_eq!(resolved.1, "hello-world");
    }
}
