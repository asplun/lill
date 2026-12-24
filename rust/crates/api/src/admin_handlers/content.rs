use super::*;

fn admin_post_item(row: &rusqlite::Row) -> rusqlite::Result<Value> {
    Ok(json!({
        "id": row.get::<_, String>("id")?,
        "title": row.get::<_, String>("title")?,
        "slug": row.get::<_, String>("slug")?,
        "type": row.get::<_, Option<String>>("type")?.unwrap_or_else(|| "post".into()),
        "status": row.get::<_, Option<String>>("status")?.unwrap_or_else(|| "draft".into()),
        "visibility": row.get::<_, Option<String>>("visibility")?.unwrap_or_else(|| "public".into()),
        "excerpt": row.get::<_, Option<String>>("excerpt")?,
        "excerpt_auto": row.get::<_, Option<i64>>("excerpt_auto")?,
        "cover_image": row.get::<_, Option<String>>("cover_image")?,
        "sticky": row.get::<_, Option<i64>>("sticky")?.unwrap_or(0),
        "order": row.get::<_, Option<i64>>("order")?,
        "view_count": row.get::<_, Option<i64>>("view_count")?.unwrap_or(0),
        "comment_count": row.get::<_, Option<i64>>("comment_count")?.unwrap_or(0),
        "likes": row.get::<_, Option<i64>>("likes")?.unwrap_or(0),
        "author_id": row.get::<_, Option<String>>("author_id")?,
        "author_name": row.get::<_, Option<String>>("author_name")?,
        "category_id": row.get::<_, Option<String>>("category_id")?,
        "category_name": row.get::<_, Option<String>>("category_name")?,
        "template": row.get::<_, Option<String>>("template")?.unwrap_or_default(),
        "parent_id": row.get::<_, Option<String>>("parent_id")?,
        "published_at": row.get::<_, Option<String>>("published_at")?,
        "created_at": row.get::<_, Option<String>>("created_at")?,
        "updated_at": row.get::<_, Option<String>>("updated_at")?,
    }))
}

fn list_posts_admin_impl(
    ctx: &AppCtx,
    kind: &str,
    query: &HashMap<String, String>,
    viewer: Option<&Claims>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let conn = ctx.conn();
    let page = q(query, "page")
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(1);
    let page_size = q(query, "pageSize")
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(20)
        .min(100);
    let offset = (page - 1) * page_size;
    let mut where_sql = String::from("WHERE p.type=?1");
    let mut args: Vec<String> = vec![kind.to_string()];
    if let Some(v) = viewer
        && ["author", "contributor"].contains(&v.role.as_str())
    {
        args.push(v.id.clone());
        where_sql.push_str(&format!(" AND p.author_id=?{}", args.len()));
    }
    if let Some(status) = q(query, "status").filter(|s| !s.is_empty()) {
        where_sql.push_str(&format!(" AND p.status=?{}", args.len() + 1));
        args.push(status.to_string());
    }
    if let Some(keyword) = q(query, "keyword").filter(|s| !s.trim().is_empty()) {
        let like = format!("%{}%", keyword.trim());
        where_sql.push_str(&format!(
            " AND (p.title LIKE ?{n} OR p.content LIKE ?{n} OR p.slug LIKE ?{n})",
            n = args.len() + 1
        ));
        args.push(like);
    }
    if let Some(cat) = q(query, "categoryId").filter(|s| !s.is_empty()) {
        where_sql.push_str(&format!(" AND (p.category_id=?{n} OR p.id IN (SELECT post_id FROM post_categories WHERE category_id=?{n}))", n = args.len() + 1));
        args.push(cat.to_string());
    }
    let total: i64 = {
        let sql = format!("SELECT COUNT(*) FROM posts p {}", where_sql);
        let refs: Vec<&dyn rusqlite::ToSql> =
            args.iter().map(|s| s as &dyn rusqlite::ToSql).collect();
        conn.query_row(&sql, refs.as_slice(), |r| r.get(0))
            .unwrap_or(0)
    };
    let sql = format!(
        r#"
        SELECT p.id, p.title, p.slug, p.type, p.status, p.visibility, p.excerpt, p.excerpt_auto, p.cover_image,
               p.sticky, p."order" AS "order", p.view_count, p.comment_count, p.likes, p.author_id,
               p.category_id, p.template, p.parent_id, p.published_at, p.created_at, p.updated_at,
               COALESCE(u.nickname, u.username) AS author_name, c.name AS category_name
        FROM posts p LEFT JOIN users u ON p.author_id=u.id LEFT JOIN categories c ON p.category_id=c.id
        {} ORDER BY p.updated_at DESC, p.created_at DESC, p.id DESC LIMIT ? OFFSET ?
    "#,
        where_sql
    );
    let mut items = Vec::new();
    let mut sql_args: Vec<&dyn rusqlite::ToSql> =
        args.iter().map(|s| s as &dyn rusqlite::ToSql).collect();
    sql_args.push(&page_size);
    sql_args.push(&offset);
    if let Ok(mut stmt) = conn.prepare(&sql)
        && let Ok(rows) = stmt.query_map(sql_args.as_slice(), admin_post_item)
    {
        for row in rows.flatten() {
            items.push(row);
        }
    }
    Ok(ok(
        json!({ "items": items, "meta": page_meta(total, page, page_size, false) }),
    ))
}

pub async fn admin_posts_list(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Query(query): QueryMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let claims = require_role(
        &ctx,
        &headers,
        false,
        &["admin", "editor", "author", "contributor"],
    )?;
    list_posts_admin_impl(&ctx, "post", &query, Some(&claims))
}

pub async fn admin_pages_list(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Query(query): QueryMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let claims = require_role(
        &ctx,
        &headers,
        false,
        &["admin", "editor", "author", "contributor"],
    )?;
    list_posts_admin_impl(&ctx, "page", &query, Some(&claims))
}

pub async fn admin_posts_recent(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let claims = require_role(
        &ctx,
        &headers,
        false,
        &["admin", "editor", "author", "contributor"],
    )?;
    let conn = ctx.conn();
    let sql = r#"
        SELECT p.id, p.title, p.slug, p.type, p.status, p.visibility, p.excerpt, p.excerpt_auto, p.cover_image,
               p.sticky, p."order" AS "order", p.view_count, p.comment_count, p.likes, p.author_id,
               p.category_id, p.template, p.parent_id, p.published_at, p.created_at, p.updated_at,
               COALESCE(u.nickname, u.username) AS author_name, c.name AS category_name
        FROM posts p LEFT JOIN users u ON p.author_id=u.id LEFT JOIN categories c ON p.category_id=c.id
        WHERE p.type='post' ORDER BY p.updated_at DESC, p.created_at DESC LIMIT 5
    "#;
    let mut items = Vec::new();
    let restrict = ["author", "contributor"].contains(&claims.role.as_str());
    if restrict {
        if let Ok(mut stmt) = conn.prepare(&sql.replace("WHERE p.type='post'", "WHERE p.type='post' AND p.author_id=?1"))
            && let Ok(rows) = stmt.query_map([&claims.id], admin_post_item)
        {
            for r in rows.flatten() { items.push(r); }
        }
    } else if let Ok(mut stmt) = conn.prepare(sql)
        && let Ok(rows) = stmt.query_map([], admin_post_item)
    {
        for r in rows.flatten() {
            items.push(r);
        }
    }
    Ok(ok(json!(items)))
}

pub async fn admin_posts_get(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let claims = require_role(
        &ctx,
        &headers,
        false,
        &["admin", "editor", "author", "contributor"],
    )?;
    let item = admin_posts_get_sync(&ctx, &id)?;
    if ["author", "contributor"].contains(&claims.role.as_str())
        && item["author_id"].as_str() != Some(claims.id.as_str())
    {
        return Err(err(403, "没有权限查看该内容"));
    }
    Ok(ok(item))
}

fn json_object(value: &Value) -> Option<serde_json::Map<String, Value>> {
    match value {
        Value::Object(map) => Some(map.clone()),
        Value::String(text) => serde_json::from_str::<Value>(text)
            .ok()
            .and_then(|v| v.as_object().cloned()),
        _ => None,
    }
}

fn merge_post_fields(existing_raw: Option<&str>, body: &Value) -> Option<String> {
    let has_fields = body.get("fields").is_some();
    let has_theme = body.get("themeFields").is_some();
    if !has_fields && !has_theme {
        return None;
    }
    let existing = existing_raw
        .and_then(|text| serde_json::from_str::<Value>(text).ok())
        .and_then(|v| v.as_object().cloned())
        .unwrap_or_default();
    let mut out = serde_json::Map::new();
    if has_fields {
        // 保留主题/插件写入的结构化字段；普通键以编辑器提交的列表为准，删掉即删除。
        for (key, value) in &existing {
            if value.is_array() || value.is_object() {
                out.insert(key.clone(), value.clone());
            }
        }
        if let Some(map) = body.get("fields").and_then(json_object) {
            for (key, value) in map {
                out.insert(key, value);
            }
        }
    } else {
        out = existing;
    }
    if let Some(map) = body.get("themeFields").and_then(json_object) {
        for (key, value) in map {
            out.insert(key, value);
        }
    }
    Some(Value::Object(out).to_string())
}

fn admin_posts_get_sync(ctx: &AppCtx, id: &str) -> Result<Value, (StatusCode, Json<Value>)> {
    let conn = ctx.conn();
    let sql = r#"
        SELECT p.*, c.name AS category_name, u.username AS author_name
        FROM posts p LEFT JOIN categories c ON p.category_id=c.id LEFT JOIN users u ON p.author_id=u.id
        WHERE p.id=?1
    "#;
    let mut stmt = conn.prepare(sql).map_err(|e| err(500, e.to_string()))?;
    let mut rows = stmt.query([id]).map_err(|e| err(500, e.to_string()))?;
    let Some(row) = rows.next().map_err(|e| err(500, e.to_string()))? else {
        return Err(err(404, "内容不存在"));
    };
    let mut item = admin_post_item(row).map_err(|e| err(500, e.to_string()))?;
    let content: Option<String> = row.get("content").unwrap_or(None);
    item["content"] = json!(content.unwrap_or_default());
    let fields_raw: Option<String> = row.get("fields").unwrap_or(None);
    let fields_raw = fields_raw.unwrap_or_else(|| "{}".into());
    let fields_obj: Value = serde_json::from_str::<Value>(&fields_raw)
        .ok()
        .filter(|v| v.is_object())
        .unwrap_or_else(|| json!({}));
    item["fields"] = json!(fields_raw);
    item["themeFields"] = fields_obj;
    item["cover_image"] = json!(row.get::<_, Option<String>>("cover_image").unwrap_or(None));
    item["allow_ping"] = json!(
        row.get::<_, Option<i64>>("allow_ping")
            .unwrap_or(None)
            .unwrap_or(1)
    );
    item["allow_feed"] = json!(
        row.get::<_, Option<i64>>("allow_feed")
            .unwrap_or(None)
            .unwrap_or(1)
    );
    item["comment_allowed"] = json!(
        row.get::<_, Option<i64>>("comment_allowed")
            .unwrap_or(None)
            .unwrap_or(1)
    );
    drop(rows);
    drop(stmt);
    let mut tags = Vec::new();
    if let Ok(mut s) = conn.prepare("SELECT t.id, t.name, t.slug FROM tags t JOIN post_tags pt ON pt.tag_id=t.id WHERE pt.post_id=?1")
        && let Ok(rs) = s.query_map([id], |r| Ok(json!({"id": r.get::<_, String>(0)?, "name": r.get::<_, String>(1)?, "slug": r.get::<_, String>(2)?}))) {
            for r in rs.flatten() { tags.push(r); }
        }
    item["tags"] = json!(tags);
    let mut cats = Vec::new();
    if let Ok(mut s) = conn.prepare("SELECT c.id, c.name, c.slug FROM categories c JOIN post_categories pc ON pc.category_id=c.id WHERE pc.post_id=?1")
        && let Ok(rs) = s.query_map([id], |r| Ok(json!({"id": r.get::<_, String>(0)?, "name": r.get::<_, String>(1)?, "slug": r.get::<_, String>(2)?}))) {
            for r in rs.flatten() { cats.push(r); }
        }
    if cats.is_empty()
        && let Some(cat_id) = item["category_id"].as_str()
            && let Ok(cat) = conn.query_row("SELECT id, name, slug FROM categories WHERE id=?1", [cat_id], |r| Ok(json!({"id": r.get::<_, String>(0)?, "name": r.get::<_, String>(1)?, "slug": r.get::<_, String>(2)?}))) {
                cats.push(cat);
            }
    item["categories"] = json!(cats);
    item["categoryIds"] = json!(
        cats.iter()
            .filter_map(|c| c["id"].as_str().map(String::from))
            .collect::<Vec<_>>()
    );
    item["pluginFields"] = json!({});
    Ok(item)
}

fn upsert_post_tags(
    conn: &Connection,
    post_id: &str,
    names: &[String],
    can_create: bool,
) -> Result<(), (StatusCode, Json<Value>)> {
    conn.execute("DELETE FROM post_tags WHERE post_id=?1", [post_id])
        .ok();
    for name in names {
        let name = name.trim();
        if name.is_empty() {
            continue;
        }
        let existing: Option<String> = conn
            .query_row("SELECT id FROM tags WHERE name=?1", [name], |r| r.get(0))
            .optional()
            .ok()
            .flatten();
        let tag_id = match existing {
            Some(id) => id,
            None if can_create => {
                let id = uid();
                conn.execute(
                    "INSERT INTO tags (id, name, slug) VALUES (?1,?2,?3)",
                    params![id, name, slugify(name)],
                )
                .ok();
                id
            }
            None => {
                return Err(err(
                    400,
                    format!("没有创建标签的权限，请使用已有标签（{} 不存在）", name),
                ));
            }
        };
        conn.execute(
            "INSERT OR IGNORE INTO post_tags (post_id, tag_id) VALUES (?1,?2)",
            params![post_id, tag_id],
        )
        .ok();
    }
    Ok(())
}

fn upsert_post_categories(conn: &Connection, post_id: &str, ids: &[String]) {
    conn.execute("DELETE FROM post_categories WHERE post_id=?1", [post_id])
        .ok();
    for id in ids {
        if id.is_empty() {
            continue;
        }
        conn.execute(
            "INSERT OR IGNORE INTO post_categories (post_id, category_id) VALUES (?1,?2)",
            params![post_id, id],
        )
        .ok();
    }
}

pub async fn admin_post_create(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), (StatusCode, Json<Value>)> {
    let claims = require_role(
        &ctx,
        &headers,
        true,
        &["admin", "editor", "author", "contributor"],
    )?;
    let body = parse_body(&body)?;
    let title = as_str(body.get("title"))
        .unwrap_or_default()
        .trim()
        .to_string();
    if title.is_empty() {
        return Err(err(400, "标题不能为空"));
    }
    let kind = as_str(body.get("type")).unwrap_or_else(|| "post".into());
    let kind = if kind == "page" { "page" } else { "post" };
    if kind == "page" && !["admin", "editor"].contains(&claims.role.as_str()) {
        return Err(err(403, "没有权限创建独立页面"));
    }
    let status_raw = as_str(body.get("status")).unwrap_or_else(|| "draft".into());
    if !["draft", "published", "pending"].contains(&status_raw.as_str()) {
        return Err(err(400, "无效内容状态，仅支持 draft/published/pending"));
    }
    if claims.role == "contributor" && status_raw == "published" {
        return Err(err(403, "投稿者不能直接发布"));
    }
    let status = status_raw.as_str();
    let content = as_str(body.get("content")).unwrap_or_default();
    let slug_input = as_str(body.get("slug"))
        .unwrap_or_default()
        .trim()
        .to_string();
    let slug = if slug_input.is_empty() {
        slugify(&title)
    } else {
        slugify(&slug_input)
    };
    let conn = ctx.conn();
    let exists: Option<String> = conn
        .query_row("SELECT id FROM posts WHERE slug=?1", [&slug], |r| r.get(0))
        .optional()
        .ok()
        .flatten();
    let slug = if exists.is_some() {
        format!("{}-{}", slug, &uid()[..6])
    } else {
        slug
    };
    let id = uid();
    let now = sql_now();
    let excerpt_auto = if body
        .get("excerptAuto")
        .map(|v| as_bool(Some(v), true))
        .unwrap_or(true)
    {
        1
    } else {
        0
    };
    let manual_excerpt = as_str(body.get("excerpt"));
    let excerpt = if excerpt_auto == 1 {
        make_excerpt(&content, 200)
    } else {
        manual_excerpt.unwrap_or_default()
    };
    let visibility = match as_str(body.get("visibility")).as_deref() {
        Some("private") => "private",
        Some("password") => "password",
        _ => "public",
    };
    let password_hash = if visibility == "password" {
        as_str(body.get("password"))
            .filter(|p| p.len() >= 4)
            .map(|p| lill_core::auth::hash_password(&p))
    } else {
        None
    };
    let published_at = as_str(body.get("publishedAt"))
        .filter(|s| !s.is_empty())
        .or_else(|| {
            if status == "published" {
                Some(now.clone())
            } else {
                None
            }
        });
    let category_ids: Vec<String> = body
        .get("categoryIds")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(String::from))
                .collect()
        })
        .unwrap_or_else(|| {
            as_str(body.get("categoryId"))
                .map(|c| vec![c])
                .unwrap_or_default()
        });
    let primary_cat = category_ids.first().cloned();
    let fields = merge_post_fields(None, &body).unwrap_or_else(|| "{}".into());
    let template = as_str(body.get("template")).unwrap_or_default();
    let parent_id = as_str(body.get("parentId")).filter(|s| !s.is_empty());
    let sticky = if as_bool(body.get("sticky"), false) {
        1
    } else {
        0
    };
    let order = body.get("order").and_then(|v| v.as_i64()).unwrap_or(0);
    let comment_allowed = if body
        .get("commentAllowed")
        .map(|v| as_bool(Some(v), true))
        .unwrap_or(true)
    {
        1
    } else {
        0
    };
    let allow_ping = if body
        .get("allowPing")
        .map(|v| as_bool(Some(v), true))
        .unwrap_or(true)
    {
        1
    } else {
        0
    };
    let allow_feed = if body
        .get("allowFeed")
        .map(|v| as_bool(Some(v), true))
        .unwrap_or(true)
    {
        1
    } else {
        0
    };
    let cover = as_str(body.get("coverImage")).filter(|s| !s.is_empty());
    conn.execute(
        r#"INSERT INTO posts (id,title,slug,content,html_content,excerpt,cover_image,type,status,visibility,password,sticky,published_at,author_id,category_id,fields,template,comment_allowed,allow_ping,allow_feed,"order",excerpt_auto,parent_id,created_at,updated_at)
           VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,?23,?24,?24)"#,
        params![id, title, slug, content, render_md(&content), excerpt, cover, kind, status, visibility, password_hash, sticky, published_at, claims.id, primary_cat, fields, template, comment_allowed, allow_ping, allow_feed, order, excerpt_auto, parent_id, now],
    ).map_err(|e| err(500, e.to_string()))?;
    upsert_post_categories(&conn, &id, &category_ids);
    let tag_names: Vec<String> = body
        .get("tagNames")
        .and_then(|v| v.as_array())
        .map(|a| {
            a.iter()
                .filter_map(|v| v.as_str().map(String::from))
                .collect()
        })
        .unwrap_or_default();
    let can_create_tags = ["admin", "editor"].contains(&claims.role.as_str());
    upsert_post_tags(&conn, &id, &tag_names, can_create_tags)?;
    log_action(
        &conn,
        &claims.id,
        "post.create",
        &format!("创建内容: {} ({})", title, id),
    );
    drop(conn);
    ctx.bump_render_version();
    let out = admin_posts_get_sync(&ctx, &id)?;
    Ok(ok_status(out, StatusCode::CREATED))
}

pub async fn admin_post_update(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Path(id): Path<String>,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let claims = require_role(
        &ctx,
        &headers,
        true,
        &["admin", "editor", "author", "contributor"],
    )?;
    let body = parse_body(&body)?;
    let conn = ctx.conn();
    let existing: Option<(Option<String>, Option<String>)> = conn
        .query_row(
            "SELECT status, author_id FROM posts WHERE id=?1",
            [&id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .ok()
        .flatten();
    let Some((old_status, author_id)) = existing else {
        return Err(err(404, "内容不存在"));
    };
    if ["author", "contributor"].contains(&claims.role.as_str())
        && author_id.as_deref() != Some(claims.id.as_str())
    {
        return Err(err(403, "没有权限编辑该内容"));
    }
    let now = sql_now();
    let title = as_str(body.get("title"))
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let content = as_str(body.get("content"));
    let status = as_str(body.get("status"));
    if let Some(ref st) = status {
        if !["draft", "published", "pending"].contains(&st.as_str()) {
            return Err(err(400, "无效内容状态"));
        }
        if claims.role == "contributor" && st == "published" {
            return Err(err(403, "投稿者不能直接发布"));
        }
    }
    if let Some(t) = &title {
        let slug = as_str(body.get("slug"))
            .filter(|s| !s.trim().is_empty())
            .map(|s| slugify(&s));
        let raw_content = content.clone().unwrap_or_else(|| {
            conn.query_row("SELECT content FROM posts WHERE id=?1", [&id], |r| {
                r.get::<_, String>(0)
            })
            .unwrap_or_default()
        });
        let excerpt_auto_in = body.get("excerptAuto");
        let excerpt = as_str(body.get("excerpt"));
        let html = render_md(&raw_content);
        let _ = conn.execute(
            "UPDATE posts SET title=?1, html_content=?2, content=?3, updated_at=?4 WHERE id=?5",
            params![t, html, raw_content, now, id],
        );
        let _ = slug;
        if let Some(ex) = excerpt {
            let auto = excerpt_auto_in
                .map(|v| as_bool(Some(v), true))
                .unwrap_or(ex.is_empty());
            let auto_i = if auto { 1 } else { 0 };
            let final_excerpt = if auto {
                make_excerpt(&raw_content, 200)
            } else {
                ex
            };
            let _ = conn.execute(
                "UPDATE posts SET excerpt=?1, excerpt_auto=?2 WHERE id=?3",
                params![final_excerpt, auto_i, id],
            );
        }
    } else if let Some(c) = &content {
        let html = render_md(c);
        let _ = conn.execute(
            "UPDATE posts SET content=?1, html_content=?2, updated_at=?3 WHERE id=?4",
            params![c, html, now, id],
        );
    }
    if let Some(slug) = as_str(body.get("slug")).filter(|s| !s.trim().is_empty()) {
        let s = slugify(&slug);
        let clash: Option<String> = conn
            .query_row(
                "SELECT id FROM posts WHERE slug=?1 AND id != ?2",
                params![s, id],
                |r| r.get(0),
            )
            .optional()
            .ok()
            .flatten();
        if clash.is_none() {
            let _ = conn.execute(
                "UPDATE posts SET slug=?1, updated_at=?2 WHERE id=?3",
                params![s, now, id],
            );
        }
    }
    if let Some(st) = status {
        let was_published: Option<String> = conn
            .query_row("SELECT published_at FROM posts WHERE id=?1", [&id], |r| {
                r.get(0)
            })
            .optional()
            .ok()
            .flatten();
        if st == "published" {
            if was_published.as_deref().unwrap_or("").is_empty() {
                let _ = conn.execute(
                    "UPDATE posts SET status=?1, published_at=?2, updated_at=?3 WHERE id=?4",
                    params![st, now, now, id],
                );
            } else {
                let _ = conn.execute(
                    "UPDATE posts SET status=?1, updated_at=?2 WHERE id=?3",
                    params![st, now, id],
                );
            }
        } else {
            let _ = conn.execute(
                "UPDATE posts SET status=?1, updated_at=?2 WHERE id=?3",
                params![st, now, id],
            );
        }
    }
    if let Some(Value::Bool(st)) = body.get("sticky") {
        let _ = conn.execute(
            "UPDATE posts SET sticky=?1 WHERE id=?2",
            params![if *st { 1 } else { 0 }, id],
        );
    }
    if let Some(v) = body.get("order").and_then(|v| v.as_i64()) {
        let _ = conn.execute("UPDATE posts SET \"order\"=?1 WHERE id=?2", params![v, id]);
    }
    if let Some(v) = body.get("coverImage").and_then(|v| v.as_str()) {
        let _ = conn.execute(
            "UPDATE posts SET cover_image=?1 WHERE id=?2",
            params![if v.is_empty() { None } else { Some(v) }, id],
        );
    }
    if let Some(v) = body.get("template").and_then(|v| v.as_str()) {
        let _ = conn.execute("UPDATE posts SET template=?1 WHERE id=?2", params![v, id]);
    }
    if let Some(Value::Null) = body.get("parentId") {
        let _ = conn.execute("UPDATE posts SET parent_id=NULL WHERE id=?1", [&id]);
    } else if let Some(v) = body.get("parentId").and_then(|v| v.as_str()) {
        let _ = conn.execute("UPDATE posts SET parent_id=?1 WHERE id=?2", params![v, id]);
    }
    if let Some(vis) = as_str(body.get("visibility"))
        && ["public", "private", "password"].contains(&vis.as_str())
    {
        let _ = conn.execute(
            "UPDATE posts SET visibility=?1 WHERE id=?2",
            params![vis, id],
        );
        if vis == "password" {
            if let Some(pw) = as_str(body.get("password")).filter(|p| p.len() >= 4) {
                let _ = conn.execute(
                    "UPDATE posts SET password=?1 WHERE id=?2",
                    params![lill_core::auth::hash_password(&pw), id],
                );
            }
        } else if vis == "public" {
            let _ = conn.execute("UPDATE posts SET password=NULL WHERE id=?1", [&id]);
        }
    }
    if body.get("categoryIds").is_some() || body.get("categoryId").is_some() {
        let ids: Vec<String> = body
            .get("categoryIds")
            .and_then(|v| v.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|v| v.as_str().map(String::from))
                    .collect()
            })
            .unwrap_or_else(|| {
                as_str(body.get("categoryId"))
                    .map(|c| vec![c])
                    .unwrap_or_default()
            });
        let primary = ids.first().cloned();
        let _ = conn.execute(
            "UPDATE posts SET category_id=?1 WHERE id=?2",
            params![primary, id],
        );
        upsert_post_categories(&conn, &id, &ids);
    }
    if let Some(tag_names) = body.get("tagNames").and_then(|v| v.as_array()) {
        let names: Vec<String> = tag_names
            .iter()
            .filter_map(|v| v.as_str().map(String::from))
            .collect();
        let can_create = ["admin", "editor"].contains(&claims.role.as_str());
        upsert_post_tags(&conn, &id, &names, can_create)?;
    }
    if body.get("fields").is_some() || body.get("themeFields").is_some() {
        let existing_fields: Option<String> = conn
            .query_row("SELECT COALESCE(fields, '{}') FROM posts WHERE id=?1", [&id], |r| {
                r.get::<_, String>(0)
            })
            .ok();
        if let Some(fields) = merge_post_fields(existing_fields.as_deref(), &body) {
            let _ = conn.execute(
                "UPDATE posts SET fields=?1 WHERE id=?2",
                params![fields, id],
            );
        }
    }
    if let Some(v) = body.get("publishedAt") {
        let date = if v.is_null() {
            None
        } else {
            as_str(Some(v)).filter(|s| !s.is_empty())
        };
        let _ = conn.execute(
            "UPDATE posts SET published_at=?1 WHERE id=?2",
            params![date, id],
        );
    }
    let _ = old_status;
    log_action(
        &conn,
        &claims.id,
        "post.update",
        &format!("更新内容: {}", id),
    );
    drop(conn);
    ctx.bump_render_version();
    let _ = headers;
    admin_posts_get_sync(&ctx, &id).map(ok)
}

pub async fn admin_post_delete(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let claims = require_role(
        &ctx,
        &headers,
        true,
        &["admin", "editor", "author", "contributor"],
    )?;
    let conn = ctx.conn();
    let info: Option<(Option<String>, Option<String>)> = conn
        .query_row(
            "SELECT author_id, type FROM posts WHERE id=?1",
            [&id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .ok()
        .flatten();
    let Some((author_id, kind)) = info else {
        return Err(err(404, "内容不存在"));
    };
    if claims.role != "admin" && author_id.as_deref() != Some(claims.id.as_str()) {
        return Err(err(403, "没有权限删除该内容"));
    }
    conn.execute("DELETE FROM posts WHERE id=?1", [&id]).ok();
    conn.execute("DELETE FROM post_tags WHERE post_id=?1", [&id])
        .ok();
    conn.execute("DELETE FROM post_categories WHERE post_id=?1", [&id])
        .ok();
    log_action(
        &conn,
        &claims.id,
        "post.delete",
        &format!("删除内容: {} ({})", id, kind.unwrap_or_default()),
    );
    drop(conn);
    ctx.bump_render_version();
    Ok(ok(json!({"id": id})))
}

pub async fn admin_posts_batch(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let claims = require_role(
        &ctx,
        &headers,
        true,
        &["admin", "editor", "author", "contributor"],
    )?;
    let body = parse_body(&body)?;
    let action = as_str(body.get("action")).unwrap_or_default();
    let ids: Vec<String> = body
        .get("ids")
        .and_then(|v| v.as_array())
        .map(|a| {
            a.iter()
                .filter_map(|v| v.as_str().map(String::from))
                .collect()
        })
        .unwrap_or_default();
    if ids.is_empty() {
        return Err(err(400, "缺少内容ID列表"));
    }
    if ![
        "publish", "draft", "delete", "sticky", "unsticky", "category",
    ]
    .contains(&action.as_str())
    {
        return Err(err(400, "无效操作"));
    }
    if claims.role == "contributor" && action == "publish" {
        return Err(err(403, "投稿者不能发布文章"));
    }
    let conn = ctx.conn();
    let mut updated = 0usize;
    for id in &ids {
        let meta: Option<(Option<String>, Option<String>)> = conn
            .query_row(
                "SELECT author_id, type FROM posts WHERE id=?1",
                [id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .ok()
            .flatten();
        let Some((author_id, kind)) = meta else {
            continue;
        };
        if ["author", "contributor"].contains(&claims.role.as_str()) {
            if author_id.as_deref() != Some(claims.id.as_str()) {
                continue;
            }
            if kind.as_deref() == Some("page") {
                continue;
            }
        }
        match action.as_str() {
            "publish" => {
                let _ = conn.execute("UPDATE posts SET status='published', published_at=COALESCE(NULLIF(published_at,''),?1) WHERE id=?2", params![sql_now(), id]);
            }
            "draft" => {
                let _ = conn.execute("UPDATE posts SET status='draft' WHERE id=?1", [id]);
            }
            "delete" => {
                let _ = conn.execute("DELETE FROM posts WHERE id=?1", [id]);
                let _ = conn.execute("DELETE FROM post_tags WHERE post_id=?1", [id]);
                let _ = conn.execute("DELETE FROM post_categories WHERE post_id=?1", [id]);
            }
            "sticky" => {
                let _ = conn.execute("UPDATE posts SET sticky=1 WHERE id=?1", [id]);
            }
            "unsticky" => {
                let _ = conn.execute("UPDATE posts SET sticky=0 WHERE id=?1", [id]);
            }
            "category" => {
                let cat = as_str(body.get("categoryId"));
                let _ = conn.execute(
                    "UPDATE posts SET category_id=?1 WHERE id=?2",
                    params![cat, id],
                );
                if let Some(cat) = as_str(body.get("categoryId")) {
                    upsert_post_categories(&conn, id, &[cat]);
                }
            }
            _ => {}
        }
        updated += 1;
    }
    drop(conn);
    ctx.bump_render_version();
    Ok(ok(json!({"updated": updated})))
}

pub async fn admin_pages_reorder(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, true, &["admin", "editor"])?;
    let body = parse_body(&body)?;
    let items = body.as_array().cloned().unwrap_or_default();
    let conn = ctx.conn();
    for item in items {
        if let Some(id) = item.get("id").and_then(|v| v.as_str()) {
            let order = item.get("order").and_then(|v| v.as_i64()).unwrap_or(0);
            let _ = conn.execute(
                "UPDATE posts SET \"order\"=?1 WHERE id=?2",
                params![order, id],
            );
        }
    }
    drop(conn);
    ctx.bump_render_version();
    Ok(ok(json!({"ok": true})))
}
