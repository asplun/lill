use super::*;

fn xml_escape(v: &str) -> String {
    v.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

pub async fn feed(State(ctx): State<AppCtx>) -> Response {
    let conn = ctx.conn();
    let data = service::load_public_data(&ctx, &conn);
    let site_name = data
        .options
        .get("site_name")
        .cloned()
        .unwrap_or_else(|| "lill 博客".into());
    let site_desc = data
        .options
        .get("site_description")
        .cloned()
        .unwrap_or_default();
    let site_url = data.options.get("site_url").cloned().unwrap_or_default();
    let feed_items = data
        .options
        .get("feed_items")
        .and_then(|v| v.trim().parse::<i64>().ok())
        .map(|v| v.clamp(1, 100))
        .unwrap_or(20);
    let sql = format!(
        "SELECT p.id, p.title, p.slug, p.excerpt, p.published_at, c.slug AS category_slug FROM posts p LEFT JOIN categories c ON c.id=p.category_id WHERE p.type='post' AND {PUBLIC_WHERE_ARGS} AND (p.allow_feed IS NULL OR p.allow_feed=1) ORDER BY p.published_at DESC LIMIT {}",
        feed_items
    );
    let mut xml = String::from(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<rss version=\"2.0\"><channel>\n",
    );
    xml.push_str(&format!("<title>{}</title>\n<link>{}</link>\n<description>{}</description>\n<language>zh-CN</language>\n", xml_escape(&site_name), xml_escape(&site_url), xml_escape(&site_desc)));
    if let Ok(mut stmt) = conn.prepare(&sql)
        && let Ok(rows) = stmt.query_map([], |r| Ok(json!({
            "id": r.get::<_, String>(0)?, "title": r.get::<_, String>(1)?, "slug": r.get::<_, String>(2)?,
            "excerpt": r.get::<_, Option<String>>(3)?, "published_at": r.get::<_, Option<String>>(4)?, "category_slug": r.get::<_, Option<String>>(5)?,
        }))) {
            for mut post in rows.flatten() {
                let route = permalink_path("post", &post, post["category_slug"].as_str(), &data.permalinks);
                let link = format!("{}{}", site_url.trim_end_matches('/'), route);
                xml.push_str(&format!("<item>\n<title>{}</title>\n<link>{}</link>\n<guid isPermaLink=\"true\">{}</guid>\n<description>{}</description>\n", xml_escape(post["title"].as_str().unwrap_or("")), xml_escape(&link), xml_escape(&link), xml_escape(post["excerpt"].as_str().unwrap_or(""))));
                if let Some(dt) = post["published_at"].as_str().and_then(lill_core::util::parse_sqlite_date) {
                    xml.push_str(&format!("<pubDate>{}</pubDate>\n", dt.format("%a, %d %b %Y %H:%M:%S GMT")));
                }
                xml.push_str("</item>\n");
                post["url"] = json!(link);
            }
        }
    xml.push_str("</channel></rss>");
    Response::builder()
        .status(200)
        .header("content-type", "application/rss+xml; charset=utf-8")
        .header("cache-control", "public, max-age=300")
        .body(Body::from(xml))
        .unwrap()
}

const PUBLIC_WHERE_ARGS: &str = "p.status='published' AND p.visibility='public' AND (p.password IS NULL OR p.password='') AND (p.published_at IS NULL OR datetime(p.published_at) <= datetime('now'))";

pub async fn sitemap(State(ctx): State<AppCtx>) -> Response {
    let site_url = ctx.option("site_url", "").trim_end_matches('/').to_string();
    let conn = ctx.conn();
    let (theme_id, paths) = service::list_publish_paths(&ctx, &conn);
    let _ = theme_id;
    let mut entries = Vec::new();
    for p in paths {
        let loc = format!("{}{}", site_url, p);
        entries.push(format!("<url><loc>{}</loc></url>", xml_escape(&loc)));
    }
    let xml = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n{}\n</urlset>",
        entries.join("\n")
    );
    Response::builder()
        .status(200)
        .header("content-type", "application/xml; charset=utf-8")
        .body(Body::from(xml))
        .unwrap()
}

pub async fn robots(State(ctx): State<AppCtx>) -> Response {
    let site_url = ctx.option("site_url", "");
    let text = format!(
        "User-agent: *\nAllow: /\n\nSitemap: {}/sitemap.xml\n",
        site_url.trim_end_matches('/')
    );
    Response::builder()
        .status(200)
        .header("content-type", "text/plain; charset=utf-8")
        .body(Body::from(text))
        .unwrap()
}

pub async fn not_found() -> (StatusCode, Json<Value>) {
    err(404, "接口不存在")
}
