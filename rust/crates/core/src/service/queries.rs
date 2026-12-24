use super::*;

fn row_post_summary(
    row: &rusqlite::Row,
    reading: &ReadingPolicy,
    opts: &PermalinkOptions,
    include_html: bool,
) -> rusqlite::Result<Value> {
    let id: String = row.get("id")?;
    let content: String = row.get("content").unwrap_or_default();
    let excerpt_auto: Option<i64> = row.get("excerpt_auto").unwrap_or(None);
    let manual_excerpt: Option<String> = row.get("excerpt").unwrap_or(None);
    let excerpt_src: Option<String> = row.get("excerpt_src").unwrap_or(None);
    let html_content: Option<String> = if include_html {
        row.get("html_content").ok()
    } else {
        None
    };
    let title: String = row.get("title")?;
    let slug: String = row.get("slug")?;
    let post_type: String = row.get("type").unwrap_or_else(|_| "post".into());
    let published_at: Option<String> = row.get("published_at").unwrap_or(None);
    let created_at: Option<String> = row.get("created_at").unwrap_or(None);
    let category_slug: Option<String> = row.get("category_slug").unwrap_or(None);
    let automatic = excerpt_auto.unwrap_or(if manual_excerpt.as_deref().unwrap_or("").is_empty() {
        1
    } else {
        0
    }) == 1;
    let raw_excerpt = excerpt_src.unwrap_or_else(|| {
        if automatic {
            content.clone()
        } else {
            manual_excerpt.unwrap_or_default()
        }
    });
    let excerpt_text = if automatic {
        make_excerpt(&raw_excerpt, reading.excerpt_length as usize) // make_excerpt strips markdown
    } else {
        raw_excerpt
    };
    let excerpt_html = if reading.excerpt_html {
        crate::util::render_md(&excerpt_text)
    } else {
        String::new()
    };
    let fields_raw: String = row
        .get::<_, Option<String>>("fields")
        .ok()
        .flatten()
        .unwrap_or_else(|| "{}".into());
    let theme_fields: Value = serde_json::from_str(&fields_raw).unwrap_or_else(|_| json!({}));
    let mut post = json!({
        "id": id,
        "title": title,
        "slug": slug,
        "type": post_type,
        "excerpt": excerpt_text,
        "excerpt_auto": if automatic { 1 } else { 0 },
        "excerpt_html": excerpt_html,
        "cover_image": row.get::<_, Option<String>>("cover_image").unwrap_or(None),
        "view_count": row.get::<_, Option<i64>>("view_count").unwrap_or(None).unwrap_or(0),
        "likes": row.get::<_, Option<i64>>("likes").unwrap_or(None).unwrap_or(0),
        "sticky": row.get::<_, Option<i64>>("sticky").unwrap_or(None).unwrap_or(0),
        "comment_count": row.get::<_, Option<i64>>("comment_count").unwrap_or(None).unwrap_or(0),
        "published_at": published_at,
        "created_at": created_at,
        "category_id": row.get::<_, Option<String>>("category_id").unwrap_or(None),
        "author_nickname": row.get::<_, Option<String>>("author_nickname").unwrap_or(None),
        "category_name": row.get::<_, Option<String>>("category_name").unwrap_or(None),
        "category_slug": category_slug,
        "theme_fields": theme_fields,
        "fields": fields_raw,
    });
    if include_html && let Some(h) = html_content {
        post["html_content"] = json!(crate::util::sanitize_html(&h));
    }
    decorate_post(&mut post, category_slug.as_deref(), opts);
    Ok(post)
}

pub fn decorate_post(post: &mut Value, category_slug: Option<&str>, opts: &PermalinkOptions) {
    let kind = if post.get("type").and_then(|v| v.as_str()) == Some("page") {
        "page"
    } else {
        "post"
    };
    let route = permalink_path(kind, post, category_slug, opts);
    post["route"] = json!(route);
    post["url"] = json!(route);
    let date = post
        .get("published_at")
        .and_then(|v| v.as_str())
        .or_else(|| post.get("created_at").and_then(|v| v.as_str()))
        .unwrap_or("");
    post["date"] = json!(date);
    let site_url = post.get("_site_url").and_then(|v| v.as_str()).unwrap_or("");
    if !site_url.is_empty() {
        let route = post["route"].as_str().unwrap_or("");
        post["permalink"] = json!(format!("{}{}", site_url.trim_end_matches('/'), route));
    } else {
        post["permalink"] = post["route"].clone();
    }
}

pub fn list_categories(conn: &Connection, opts: &PermalinkOptions) -> Vec<Value> {
    let mut out = Vec::new();
    let sql = format!(
        r#"
        SELECT c.id, c.name, c.slug, c.description, c.parent_id, c.sort_order,
          (SELECT COUNT(DISTINCT p.id) FROM posts p
             WHERE (p.category_id = c.id OR p.id IN (SELECT post_id FROM post_categories WHERE category_id = c.id))
               AND p.type='post' AND {PUBLIC_WHERE}) AS post_count
        FROM categories c ORDER BY c.sort_order, c.name
    "#
    );
    if let Ok(mut stmt) = conn.prepare(&sql)
        && let Ok(rows) = stmt.query_map([], |r| {
            Ok(json!({
                "id": r.get::<_, String>("id")?,
                "name": r.get::<_, String>("name")?,
                "slug": r.get::<_, String>("slug")?,
                "description": r.get::<_, Option<String>>("description")?,
                "parent_id": r.get::<_, Option<String>>("parent_id")?,
                "sort_order": r.get::<_, Option<i64>>("sort_order")?.unwrap_or(0),
                "post_count": r.get::<_, Option<i64>>("post_count")?.unwrap_or(0),
            }))
        })
    {
        for row in rows.flatten() {
            out.push(row);
        }
    }
    for cat in &mut out {
        let route = permalink_path("category", cat, None, opts);
        cat["route"] = json!(route);
        cat["url"] = json!(route);
        cat["permalink"] = json!(route);
    }
    out
}

pub fn list_tags(conn: &Connection, opts: &PermalinkOptions) -> Vec<Value> {
    let mut out = Vec::new();
    let sql = format!(
        r#"
        SELECT t.id, t.name, t.slug, t.sort_order,
          (SELECT COUNT(*) FROM post_tags pt JOIN posts p ON p.id=pt.post_id
             WHERE pt.tag_id=t.id AND {PUBLIC_WHERE}) AS post_count
        FROM tags t ORDER BY t.name
    "#
    );
    if let Ok(mut stmt) = conn.prepare(&sql)
        && let Ok(rows) = stmt.query_map([], |r| {
            Ok(json!({
                "id": r.get::<_, String>("id")?,
                "name": r.get::<_, String>("name")?,
                "slug": r.get::<_, String>("slug")?,
                "post_count": r.get::<_, Option<i64>>("post_count")?.unwrap_or(0),
            }))
        })
    {
        for row in rows.flatten() {
            out.push(row);
        }
    }
    for tag in &mut out {
        let route = permalink_path("tag", tag, None, opts);
        tag["route"] = json!(route);
        tag["url"] = json!(route);
        tag["permalink"] = json!(route);
    }
    out
}

pub fn list_archives(conn: &Connection) -> Vec<Value> {
    let sql = format!(
        r#"SELECT strftime('%Y-%m', p.published_at) AS ym, COUNT(*) AS count
        FROM posts p WHERE p.type='post' AND {PUBLIC_WHERE} AND p.published_at IS NOT NULL
        GROUP BY ym ORDER BY ym DESC"#
    );
    let mut out = Vec::new();
    if let Ok(mut stmt) = conn.prepare(&sql)
        && let Ok(rows) = stmt.query_map([], |r| {
            Ok(json!({
                "ym": r.get::<_, String>(0)?,
                "count": r.get::<_, i64>(1)?,
            }))
        })
    {
        for row in rows.flatten() {
            out.push(row);
        }
    }
    out
}

pub struct ListQuery {
    pub page: i64,
    pub page_size: i64,
    pub kind: String,
    pub category_slug: Option<String>,
    pub tag: Option<String>,
    pub keyword: Option<String>,
    pub month: Option<String>,
    pub full: bool,
}

pub fn list_posts(conn: &Connection, data: &PublicData, q: &ListQuery) -> (Vec<Value>, Value) {
    let (page, page_size, offset) = bounded_pagination(
        Some(q.page),
        Some(q.page_size),
        data.reading.posts_per_page,
        100,
    );
    let include_html = q.full;
    let mut where_sql = format!("WHERE {PUBLIC_WHERE} AND p.type = ?");
    let mut args: Vec<String> = vec![q.kind.clone()];
    if let Some(cat) = &q.category_slug {
        where_sql.push_str(" AND (p.category_id = (SELECT id FROM categories WHERE slug = ?) OR p.id IN (SELECT pc.post_id FROM post_categories pc JOIN categories c ON c.id=pc.category_id WHERE c.slug = ?))");
        args.push(cat.clone());
        args.push(cat.clone());
    }
    if let Some(tag) = &q.tag {
        where_sql.push_str(" AND p.id IN (SELECT pt.post_id FROM post_tags pt JOIN tags t ON t.id=pt.tag_id WHERE t.slug = ?)");
        args.push(tag.clone());
    }
    if let Some(keyword) = &q.keyword
        && !keyword.is_empty()
    {
        where_sql.push_str(" AND (p.title LIKE ? OR p.excerpt LIKE ? OR p.content LIKE ?)");
        let like = format!("%{}%", keyword);
        args.push(like.clone());
        args.push(like.clone());
        args.push(like);
    }
    if let Some(month) = &q.month
        && !month.is_empty()
    {
        where_sql.push_str(" AND strftime('%Y-%m', p.published_at) = ?");
        args.push(month.clone());
    }
    let total: i64 = {
        let count_sql = format!("SELECT COUNT(*) FROM posts p {}", where_sql);
        let refs: Vec<&dyn rusqlite::ToSql> =
            args.iter().map(|s| s as &dyn rusqlite::ToSql).collect();
        conn.query_row(&count_sql, refs.as_slice(), |r| r.get(0))
            .unwrap_or(0)
    };
    let order = if data.reading.posts_order == "title" {
        "p.sticky DESC, p.title COLLATE NOCASE ASC, p.published_at DESC, p.created_at DESC, p.id DESC"
    } else {
        "p.sticky DESC, p.published_at DESC, p.created_at DESC, p.id DESC"
    };
    let sql = format!(
        r#"
        SELECT p.id, p.title, p.slug, p.type, p.content, COALESCE(p.html_content,'') AS html_content,
               p.excerpt, p.excerpt_auto, p.cover_image, p.view_count, p.likes, p.sticky,
               p.published_at, p.created_at, p.category_id, p.fields,
               u.nickname AS author_nickname, c.name AS category_name, c.slug AS category_slug,
               (SELECT COUNT(*) FROM comments cm WHERE cm.post_id=p.id AND cm.status='approved') AS comment_count
        FROM posts p LEFT JOIN users u ON p.author_id=u.id LEFT JOIN categories c ON p.category_id=c.id
        {} ORDER BY {} LIMIT ? OFFSET ?
    "#,
        where_sql, order
    );
    let mut items = Vec::new();
    let mut sql_args: Vec<&dyn rusqlite::ToSql> =
        args.iter().map(|s| s as &dyn rusqlite::ToSql).collect();
    let page_size_i = page_size;
    let offset_i = offset;
    sql_args.push(&page_size_i);
    sql_args.push(&offset_i);
    if let Ok(mut stmt) = conn.prepare(&sql)
        && let Ok(rows) = stmt.query_map(sql_args.as_slice(), |row| {
            row_post_summary(row, &data.reading, &data.permalinks, include_html)
        })
    {
        for row in rows.flatten() {
            items.push(row);
        }
    }
    (items, page_meta(total, page, page_size, true))
}

pub fn public_moment(conn: &Connection, id: &str) -> Option<Value> {
    let sql = r#"
        SELECT m.id, m.content, m.images, m.location, m.mood, m.cat, m.author_id, m.likes, m.created_at, m.updated_at,
               COALESCE(u.nickname, u.username, '匿名') AS author, u.avatar AS author_avatar,
               (SELECT COUNT(*) FROM moment_comments mc WHERE mc.moment_id=m.id AND mc.status='approved') AS comment_count
        FROM moments m LEFT JOIN users u ON m.author_id=u.id
        WHERE m.id=?1 AND m.status='published' AND m.visibility='public'
        LIMIT 1
    "#;
    conn.query_row(sql, [id], |r| {
        let images_raw: Option<String> = r.get("images").unwrap_or(None);
        let images: Value = images_raw
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_else(|| json!([]));
        Ok(json!({
            "id": r.get::<_, String>("id")?,
            "content": r.get::<_, String>("content")?,
            "images": images,
            "location": r.get::<_, Option<String>>("location")?,
            "mood": r.get::<_, Option<String>>("mood")?,
            "cat": r.get::<_, Option<String>>("cat")?.unwrap_or_default(),
            "author_id": r.get::<_, Option<String>>("author_id")?,
            "author": r.get::<_, String>("author")?,
            "author_avatar": r.get::<_, Option<String>>("author_avatar")?,
            "likes": r.get::<_, Option<i64>>("likes")?.unwrap_or(0),
            "comment_count": r.get::<_, Option<i64>>("comment_count")?.unwrap_or(0),
            "created_at": r.get::<_, Option<String>>("created_at")?,
            "updated_at": r.get::<_, Option<String>>("updated_at")?,
        }))
    })
    .optional()
    .ok()
    .flatten()
}

pub fn public_moment_comments(conn: &Connection, id: &str) -> Vec<Value> {
    let mut items = Vec::new();
    if let Ok(mut stmt) = conn.prepare("SELECT c.id,c.content,c.author_name,c.created_at,c.likes,u.nickname,u.avatar FROM moment_comments c LEFT JOIN users u ON u.id=c.user_id WHERE c.moment_id=?1 AND c.status='approved' ORDER BY c.created_at ASC, c.id ASC")
        && let Ok(rows) = stmt.query_map([id], |r| Ok(json!({
            "id": r.get::<_, String>(0)?,
            "content": r.get::<_, String>(1)?,
            "author": r.get::<_, Option<String>>(5)?.or_else(|| r.get::<_, Option<String>>(2).ok().flatten()).unwrap_or_else(|| "匿名".into()),
            "author_name": r.get::<_, Option<String>>(2)?,
            "avatar": r.get::<_, Option<String>>(6)?,
            "created_at": r.get::<_, Option<String>>(3)?,
            "likes": r.get::<_, Option<i64>>(4)?.unwrap_or(0),
        })))
    {
        for row in rows.flatten() {
            items.push(row);
        }
    }
    items
}

pub fn list_archive_posts(
    conn: &Connection,
    data: &PublicData,
    month: Option<&str>,
) -> (Vec<Value>, usize) {
    let mut where_sql = format!("WHERE {PUBLIC_WHERE} AND p.type='post'");
    let mut args: Vec<String> = Vec::new();
    if let Some(m) = month.filter(|m| !m.is_empty()) {
        where_sql.push_str(" AND strftime('%Y-%m', p.published_at) = ?");
        args.push(m.to_string());
    }
    let order = "p.sticky DESC, p.published_at DESC, p.created_at DESC, p.id DESC";
    let sql = format!(
        r#"
        SELECT p.id, p.title, p.slug, p.type, p.content, p.html_content, p.excerpt, p.excerpt_auto,
               p.cover_image, p.view_count, p.likes, p.sticky, p.published_at, p.created_at, p.category_id, p.fields,
               u.nickname AS author_nickname, c.name AS category_name, c.slug AS category_slug,
               (SELECT COUNT(*) FROM comments cm WHERE cm.post_id=p.id AND cm.status='approved') AS comment_count
        FROM posts p LEFT JOIN users u ON p.author_id=u.id LEFT JOIN categories c ON p.category_id=c.id
        {} ORDER BY {}
    "#,
        where_sql, order
    );
    let refs: Vec<&dyn rusqlite::ToSql> = args.iter().map(|s| s as &dyn rusqlite::ToSql).collect();
    let mut items = Vec::new();
    let mut words = 0usize;
    let mut view_conn_stmt = conn.prepare(&sql).ok();
    if let Some(stmt) = view_conn_stmt.as_mut()
        && let Ok(rows) = stmt.query_map(refs.as_slice(), |row| {
            let mut item = row_post_summary(row, &data.reading, &data.permalinks, false)?;
            let html: String = row.get("html_content").unwrap_or_default();
            let text = strip_html(&html);
            words += text.chars().count();
            if let Some(m) = item.as_object_mut() {
                m.remove("content");
            }
            Ok(item)
        })
    {
        for row in rows.flatten() {
            items.push(row);
        }
    }
    (items, words)
}

pub fn list_recent_comments(conn: &Connection, limit: i64) -> Vec<Value> {
    let opts = PermalinkOptions::read(conn);
    let sql = format!(
        r#"
        SELECT c.id, c.content, c.created_at, c.author_name, c.post_id,
               p.title AS post_title, p.slug AS post_slug, p.type AS post_type,
               p.published_at, p.created_at AS post_created_at, cat.slug AS category_slug,
               u.nickname, u.avatar
        FROM comments c LEFT JOIN posts p ON c.post_id=p.id LEFT JOIN users u ON c.user_id=u.id
          LEFT JOIN categories cat ON cat.id=p.category_id
        WHERE c.status='approved' AND {PUBLIC_WHERE}
        ORDER BY c.created_at DESC LIMIT ?
    "#
    );
    let mut out = Vec::new();
    if let Ok(mut stmt) = conn.prepare(&sql)
        && let Ok(rows) = stmt.query_map([limit], |r| {
            let content: String = r.get("content")?;
            let author: String = r
                .get::<_, Option<String>>("nickname")?
                .or_else(|| r.get::<_, Option<String>>("author_name").ok().flatten())
                .unwrap_or_else(|| "匿名".into());
            let post_type: String = r
                .get::<_, Option<String>>("post_type")?
                .unwrap_or_else(|| "post".into());
            let mut item = json!({
                "id": r.get::<_, String>("id")?,
                "content": strip_html(&content),
                "created_at": r.get::<_, Option<String>>("created_at")?,
                "author": author,
                "post_id": r.get::<_, String>("post_id")?,
                "post_title": r.get::<_, Option<String>>("post_title")?,
                "post_slug": r.get::<_, Option<String>>("post_slug")?,
                "published_at": r.get::<_, Option<String>>("published_at")?,
                "created_at_post": r.get::<_, Option<String>>("post_created_at")?,
                "category_slug": r.get::<_, Option<String>>("category_slug")?,
                "avatar": r.get::<_, Option<String>>("avatar")?,
            });
            let mut post_stub = json!({
                "id": item["post_id"],
                "slug": item["post_slug"],
                "published_at": item["published_at"],
                "created_at": item["created_at_post"],
                "type": if post_type == "page" { "page" } else { "post" },
            });
            decorate_post(&mut post_stub, item["category_slug"].as_str(), &opts);
            item["post_url"] = post_stub["route"].clone();
            item["post_route"] = post_stub["route"].clone();
            if let Some(obj) = item.as_object_mut() {
                obj.remove("created_at_post");
                obj.remove("published_at");
                obj.remove("category_slug");
                obj.remove("post_slug");
            }
            Ok(item)
        })
    {
        for row in rows.flatten() {
            out.push(row);
        }
    }
    out
}

pub fn list_hot_posts(conn: &Connection, data: &PublicData, limit: i64) -> Vec<Value> {
    let sql = format!(
        r#"
        SELECT p.id, p.title, p.slug, p.type, p.fields, p.view_count, p.likes, p.published_at, p.created_at, p.category_id,
               c.slug AS category_slug
        FROM posts p LEFT JOIN categories c ON c.id=p.category_id
        WHERE {PUBLIC_WHERE} AND p.type='post'
        ORDER BY p.view_count DESC, p.likes DESC, p.published_at DESC LIMIT ?
    "#
    );
    let mut out = Vec::new();
    if let Ok(mut stmt) = conn.prepare(&sql)
        && let Ok(rows) = stmt.query_map([limit], |r| {
            let mut item = json!({
                "id": r.get::<_, String>("id")?,
                "title": r.get::<_, String>("title")?,
                "slug": r.get::<_, String>("slug")?,
                "type": r.get::<_, Option<String>>("type")?.unwrap_or_else(|| "post".into()),
                "view_count": r.get::<_, Option<i64>>("view_count")?.unwrap_or(0),
                "likes": r.get::<_, Option<i64>>("likes")?.unwrap_or(0),
                "published_at": r.get::<_, Option<String>>("published_at")?,
                "created_at": r.get::<_, Option<String>>("created_at")?,
                "category_slug": r.get::<_, Option<String>>("category_slug")?,
            });
            decorate_post(&mut item, None, &data.permalinks);
            Ok(item)
        })
    {
        for row in rows.flatten() {
            out.push(row);
        }
    }
    out
}

pub fn navigation_items(
    conn: &Connection,
    data: &PublicData,
    cats: &[Value],
    page_type: &str,
    slug: &str,
) -> Vec<Value> {
    let mut out = Vec::new();
    out.push(json!({"key":"index","title":"首页","url":"/","type":"index","slug":"","active": page_type == "index"}));
    out.push(json!({"key":"moments","title":"说说","url":"/moments","type":"moments","slug":"","active": page_type == "moments" || page_type == "moment"}));
    for c in cats {
        out.push(json!({
            "key": format!("category:{}", c["id"].as_str().unwrap_or("")),
            "title": c["name"], "url": c["url"], "type": "category", "slug": c["slug"],
            "active": page_type == "category" && slug == c["slug"].as_str().unwrap_or(""),
        }));
    }
    let sql = format!(
        "SELECT p.id, p.title, p.slug, p.parent_id FROM posts p WHERE p.type='page' AND {PUBLIC_WHERE} ORDER BY p.\"order\" ASC, p.created_at ASC"
    );
    if let Ok(mut stmt) = conn.prepare(&sql)
        && let Ok(rows) = stmt.query_map([], |r| Ok(json!({
            "id": r.get::<_, String>(0)?, "title": r.get::<_, String>(1)?, "slug": r.get::<_, String>(2)?, "parent_id": r.get::<_, Option<String>>(3)?,
        }))) {
            for mut page in rows.flatten() {
                let url = page_path(conn, &page, &data.permalinks);
                page["url"] = json!(url);
                out.push(json!({
                    "key": format!("page:{}", page["id"].as_str().unwrap_or("")),
                    "title": page["title"], "url": page["url"], "type": "page", "slug": page["slug"],
                    "active": page_type == "page" && slug == page["slug"].as_str().unwrap_or(""),
                }));
            }
        }
    out.push(json!({"key":"archive","title":"归档","url":data.permalinks.archive_path,"type":"archive","slug":"","active": page_type == "archive"}));
    out
}

fn reading_time(html: &str) -> i64 {
    let text = strip_html(html);
    let cjk = text
        .chars()
        .filter(|c| {
            ('\u{4e00}'..='\u{9fff}').contains(c)
                || ('\u{3040}'..='\u{30ff}').contains(c)
                || ('\u{ac00}'..='\u{d7af}').contains(c)
        })
        .count();
    let latin: usize = text
        .split(|c: char| !(c.is_ascii_alphanumeric() || c == '_' || c == '\'' || c == '-'))
        .filter(|w| !w.is_empty())
        .count();
    ((cjk as f64 + latin as f64 * 1.5) / 300.0).round().max(1.0) as i64
}

pub fn unlock_token(stored_password: &str, post_id: &str) -> String {
    use sha2::{Digest, Sha256};
    hex::encode(Sha256::digest(
        format!("{}:{}", stored_password, post_id).as_bytes(),
    ))
}

fn cookie_value<'a>(cookie_header: &'a str, name: &str) -> Option<&'a str> {
    for part in cookie_header.split(';') {
        let part = part.trim();
        if let Some((key, value)) = part.split_once('=')
            && key.trim() == name
        {
            return Some(value.trim());
        }
    }
    None
}

pub fn post_is_unlocked(
    conn: &Connection,
    post_id: &str,
    cookie_header: Option<&str>,
) -> bool {
    let stored: Option<String> = conn
        .query_row(
            "SELECT password FROM posts WHERE id=?1",
            [post_id],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten();
    let Some(stored) = stored.filter(|p| !p.is_empty()) else {
        return true;
    };
    let Some(cookie) = cookie_header else {
        return false;
    };
    let expected = unlock_token(&stored, post_id);
    let Some(actual) = cookie_value(cookie, &format!("lill_post_{}", post_id)) else {
        return false;
    };
    expected.len() == actual.len()
        && expected
            .bytes()
            .zip(actual.bytes())
            .fold(0u8, |acc, (a, b)| acc | (a ^ b))
            == 0
}

pub fn get_post_detail(
    conn: &Connection,
    data: &PublicData,
    kind: &str,
    slug: &str,
    unlocked: bool,
) -> Option<Value> {
    let sql = r#"
        SELECT p.id, p.title, p.slug, p.content, COALESCE(p.html_content,'') AS html_content, p.excerpt, p.excerpt_auto,
               p.cover_image, p.type, p.status, p.visibility, p.comment_allowed, p.allow_ping, p.allow_feed,
               p.view_count, p.comment_count, p.sticky, p."order" AS "order", p.likes, p.published_at, p.author_id,
               p.category_id, p.template, p.fields, p.created_at, p.updated_at, p.password,
               u.nickname AS author_nickname, u.avatar AS author_avatar,
               c.name AS category_name, c.slug AS category_slug
        FROM posts p LEFT JOIN users u ON p.author_id=u.id LEFT JOIN categories c ON p.category_id=c.id
        WHERE p.slug=?1 AND p.type=?2 AND p.status='published'
          AND (p.published_at IS NULL OR datetime(p.published_at) <= datetime('now'))
        LIMIT 1
    "#.to_string();
    let mut stmt = conn.prepare(&sql).ok()?;
    let mut rows = stmt.query(params![slug, kind]).ok()?;
    let row = rows.next().ok()??;
    let password: Option<String> = row.get("password").unwrap_or(None);
    let detail_fields_raw: String = row
        .get::<_, Option<String>>("fields")
        .unwrap_or(None)
        .unwrap_or_else(|| "{}".into());
    let detail_theme_fields: Value =
        serde_json::from_str(&detail_fields_raw).unwrap_or_else(|_| json!({}));
    let mut post = json!({
        "id": row.get::<_, String>("id").ok()?,
        "title": row.get::<_, String>("title").ok()?,
        "slug": row.get::<_, String>("slug").ok()?,
        "html_content": crate::util::sanitize_html(&row.get::<_, String>("html_content").unwrap_or_default()),
        "excerpt": row.get::<_, Option<String>>("excerpt").unwrap_or(None),
        "cover_image": row.get::<_, Option<String>>("cover_image").unwrap_or(None),
        "type": row.get::<_, Option<String>>("type").unwrap_or(None).unwrap_or_else(|| kind.into()),
        "status": row.get::<_, Option<String>>("status").unwrap_or(None),
        "visibility": row.get::<_, Option<String>>("visibility").unwrap_or(None),
        "comment_allowed": row.get::<_, Option<i64>>("comment_allowed").unwrap_or(None).unwrap_or(1),
        "view_count": row.get::<_, Option<i64>>("view_count").unwrap_or(None).unwrap_or(0),
        "comment_count": row.get::<_, Option<i64>>("comment_count").unwrap_or(None).unwrap_or(0),
        "sticky": row.get::<_, Option<i64>>("sticky").unwrap_or(None).unwrap_or(0),
        "likes": row.get::<_, Option<i64>>("likes").unwrap_or(None).unwrap_or(0),
        "published_at": row.get::<_, Option<String>>("published_at").unwrap_or(None),
        "created_at": row.get::<_, Option<String>>("created_at").unwrap_or(None),
        "updated_at": row.get::<_, Option<String>>("updated_at").unwrap_or(None),
        "author_id": row.get::<_, Option<String>>("author_id").unwrap_or(None),
        "author_nickname": row.get::<_, Option<String>>("author_nickname").unwrap_or(None),
        "author_avatar": row.get::<_, Option<String>>("author_avatar").unwrap_or(None),
        "category_id": row.get::<_, Option<String>>("category_id").unwrap_or(None),
        "category_name": row.get::<_, Option<String>>("category_name").unwrap_or(None),
        "category_slug": row.get::<_, Option<String>>("category_slug").unwrap_or(None),
        "template": row.get::<_, Option<String>>("template").unwrap_or(None).unwrap_or_default(),
        "fields": detail_fields_raw,
        "theme_fields": detail_theme_fields,
        "password": password.clone().unwrap_or_default(),
    });
    if let Some(_pw) = password.filter(|p| !p.is_empty()).filter(|_| !unlocked) {
        return Some(json!({
            "id": post["id"], "title": post["title"], "slug": post["slug"], "passwordRequired": true,
            "type": post["type"], "url": post["url"].clone(),
        }));
    }
    if let Some(obj) = post.as_object_mut() {
        obj.remove("password");
    }
    // category slug needed before decorate
    let cat_slug = post
        .get("category_slug")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    decorate_post(&mut post, cat_slug.as_deref(), &data.permalinks);
    let id = post["id"].as_str().unwrap_or("").to_string();
    // tags
    let mut tags = Vec::new();
    if let Ok(mut stmt) = conn.prepare(
        "SELECT t.name, t.slug FROM tags t JOIN post_tags pt ON pt.tag_id=t.id WHERE pt.post_id=?1",
    ) && let Ok(rows) = stmt.query_map([&id], |r| {
        Ok(json!({"name": r.get::<_, String>(0)?, "slug": r.get::<_, String>(1)?}))
    }) {
        for row in rows.flatten() {
            tags.push(row);
        }
    }
    for tag in &mut tags {
        let route = permalink_path("tag", tag, None, &data.permalinks);
        tag["url"] = json!(route);
    }
    post["tags"] = json!(tags);
    post["readTime"] = json!(reading_time(post["html_content"].as_str().unwrap_or("")));
    // adjacent posts
    let pub_time = post["published_at"].as_str().unwrap_or("").to_string();
    for (key, cmp, dir) in [("prev", "<", "DESC"), ("next", ">", "ASC")] {
        let sql = format!(
            r#"
            SELECT p.id, p.title, p.slug, p.type, p.published_at, p.created_at, c.slug AS category_slug
            FROM posts p LEFT JOIN categories c ON c.id=p.category_id
            WHERE p.type=?1 AND p.status='published' AND p.visibility='public' AND (p.password IS NULL OR p.password='') AND (p.published_at IS NULL OR datetime(p.published_at) <= datetime('now'))
              AND p.published_at {} ? ORDER BY p.published_at {} LIMIT 1
        "#,
            cmp, dir
        );
        let mut neighbor: Option<Value> = None;
        if let Ok(mut stmt) = conn.prepare(&sql)
            && let Ok(rows) = stmt.query_map(params![kind, pub_time], |r| {
                let mut item = json!({
                    "id": r.get::<_, String>("id")?,
                    "title": r.get::<_, String>("title")?,
                    "slug": r.get::<_, String>("slug")?,
                    "type": r.get::<_, Option<String>>("type")?.unwrap_or_else(|| "post".into()),
                    "published_at": r.get::<_, Option<String>>("published_at")?,
                    "created_at": r.get::<_, Option<String>>("created_at")?,
                    "category_slug": r.get::<_, Option<String>>("category_slug")?,
                });
                decorate_post(&mut item, None, &data.permalinks);
                Ok(item)
            })
        {
            neighbor = rows.flatten().next();
        }
        post[key] = neighbor.unwrap_or(Value::Null);
    }
    Some(post)
}

pub fn public_moments(conn: &Connection, page: i64, page_size: i64) -> (Vec<Value>, Value) {
    public_moments_filtered(conn, page, page_size, None)
}

pub fn public_moments_filtered(
    conn: &Connection,
    page: i64,
    page_size: i64,
    cat: Option<&str>,
) -> (Vec<Value>, Value) {
    let (page, page_size, offset) = bounded_pagination(Some(page), Some(page_size), 20, 100);
    let cat_param = cat.map(str::trim).filter(|s| !s.is_empty());
    let total: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM moments WHERE status='published' AND visibility='public' AND (?1 IS NULL OR COALESCE(cat,'') = ?1)",
            params![cat_param],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let sql = r#"
        SELECT m.id, m.content, m.images, m.location, m.mood, m.cat, m.author_id, m.likes, m.created_at, m.updated_at,
               COALESCE(u.nickname, u.username, '匿名') AS author, u.avatar AS author_avatar,
               (SELECT COUNT(*) FROM moment_comments mc WHERE mc.moment_id=m.id AND mc.status='approved') AS comment_count
        FROM moments m LEFT JOIN users u ON m.author_id=u.id
        WHERE m.status='published' AND m.visibility='public' AND (?3 IS NULL OR COALESCE(m.cat,'') = ?3)
        ORDER BY m.created_at DESC, m.id DESC LIMIT ?1 OFFSET ?2
    "#;
    let mut items = Vec::new();
    if let Ok(mut stmt) = conn.prepare(sql)
        && let Ok(rows) = stmt.query_map(params![page_size, offset, cat_param], |r| {
            let images_raw: Option<String> = r.get("images").unwrap_or(None);
            let images: Value = images_raw
                .and_then(|s| serde_json::from_str(&s).ok())
                .unwrap_or_else(|| json!([]));
            Ok(json!({
                "id": r.get::<_, String>("id")?,
                "content": r.get::<_, String>("content")?,
                "images": images,
                "location": r.get::<_, Option<String>>("location")?,
                "mood": r.get::<_, Option<String>>("mood")?,
                "cat": r.get::<_, Option<String>>("cat")?.unwrap_or_default(),
                "author_id": r.get::<_, Option<String>>("author_id")?,
                "author": r.get::<_, String>("author")?,
                "author_avatar": r.get::<_, Option<String>>("author_avatar")?,
                "likes": r.get::<_, Option<i64>>("likes")?.unwrap_or(0),
                "comment_count": r.get::<_, Option<i64>>("comment_count")?.unwrap_or(0),
                "created_at": r.get::<_, Option<String>>("created_at")?,
                "updated_at": r.get::<_, Option<String>>("updated_at")?,
            }))
        })
    {
        for row in rows.flatten() {
            items.push(row);
        }
    }
    (items, page_meta(total, page, page_size, true))
}
