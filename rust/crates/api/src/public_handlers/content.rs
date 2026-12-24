use super::*;

pub async fn list_posts_public(State(ctx): State<AppCtx>, Query(query): QueryMap) -> Json<Value> {
    let conn = ctx.conn();
    let data = service::load_public_data(&ctx, &conn);
    let page = q(&query, "page").and_then(|v| v.parse().ok()).unwrap_or(1);
    let page_size = q(&query, "pageSize")
        .and_then(|v| v.parse().ok())
        .unwrap_or(data.reading.posts_per_page);
    let (items, meta) = service::list_posts(
        &conn,
        &data,
        &ListQuery {
            page,
            page_size,
            kind: q(&query, "type").unwrap_or("post").to_string(),
            category_slug: q(&query, "categorySlug").map(String::from),
            tag: q(&query, "tag").map(String::from),
            keyword: q(&query, "keyword").map(String::from),
            month: q(&query, "month").map(String::from),
            full: q(&query, "full") == Some("1"),
        },
    );
    let site_url = data.options.get("site_url").cloned().unwrap_or_default();
    let items: Vec<Value> = items
        .into_iter()
        .map(|mut p| {
            if !site_url.is_empty() {
                p["url"] = json!(format!(
                    "{}{}",
                    site_url.trim_end_matches('/'),
                    p["route"].as_str().unwrap_or("")
                ));
            }
            p
        })
        .collect();
    ok(json!({ "items": items, "meta": meta }))
}

pub async fn list_pages_public(State(ctx): State<AppCtx>) -> Json<Value> {
    let conn = ctx.conn();
    let data = service::load_public_data(&ctx, &conn);
    let sql = "SELECT p.id, p.title, p.slug, p.excerpt, p.published_at, p.created_at, p.parent_id, p.\"order\" AS \"order\" FROM posts p WHERE p.type='page' AND p.status='published' AND p.visibility='public' AND (p.password IS NULL OR p.password='') ORDER BY p.\"order\" ASC, p.created_at ASC";
    let mut out = Vec::new();
    if let Ok(mut stmt) = conn.prepare(sql)
        && let Ok(rows) = stmt.query_map([], |r| Ok(json!({
            "id": r.get::<_, String>(0)?, "title": r.get::<_, String>(1)?, "slug": r.get::<_, String>(2)?,
            "excerpt": r.get::<_, Option<String>>(3)?, "published_at": r.get::<_, Option<String>>(4)?, "created_at": r.get::<_, Option<String>>(5)?,
            "parent_id": r.get::<_, Option<String>>(6)?, "order": r.get::<_, Option<i64>>(7)?.unwrap_or(0), "type": "page",
        }))) {
            for mut row in rows.flatten() {
                let url = page_path(&conn, &row, &data.permalinks);
                row["route"] = json!(url); row["url"] = json!(url);
                out.push(row);
            }
        }
    ok(json!(out))
}

pub async fn archives_public(State(ctx): State<AppCtx>) -> Json<Value> {
    let conn = ctx.conn();
    ok(json!(service::list_archives(&conn)))
}

pub async fn recent_comments_public(
    State(ctx): State<AppCtx>,
    Query(query): QueryMap,
) -> Json<Value> {
    let limit = q(&query, "limit")
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(5)
        .clamp(1, 50);
    let conn = ctx.conn();
    ok(json!(service::list_recent_comments(&conn, limit)))
}

pub async fn categories_public(State(ctx): State<AppCtx>) -> Json<Value> {
    let conn = ctx.conn();
    let opts = PermalinkOptions::read(&conn);
    ok(json!(service::list_categories(&conn, &opts)))
}

pub async fn tags_public(State(ctx): State<AppCtx>) -> Json<Value> {
    let conn = ctx.conn();
    let opts = PermalinkOptions::read(&conn);
    ok(json!(service::list_tags(&conn, &opts)))
}

pub async fn options_public(State(ctx): State<AppCtx>) -> Json<Value> {
    let conn = ctx.conn();
    let data = service::load_public_data(&ctx, &conn);
    ok(service::public_options_value(&data))
}

pub async fn post_detail_public(
    State(ctx): State<AppCtx>,
    Path(slug): Path<String>,
    headers: HeaderMap,
) -> Response {
    let viewer = optional_auth(&ctx, &headers);
    let conn = ctx.conn();
    let data = service::load_public_data(&ctx, &conn);
    let cookie = header(&headers, "cookie");
    let mut post = match service::get_post_detail(&conn, &data, "post", &slug, false) {
        Some(p) => p,
        None => return err(404, "文章不存在").into_response(),
    };
    if post
        .get("passwordRequired")
        .and_then(|v| v.as_bool())
        .unwrap_or(false)
    {
        let unlocked = post["id"]
            .as_str()
            .map(|id| service::post_is_unlocked(&conn, id, cookie))
            .unwrap_or(false);
        if unlocked {
            if let Some(full) = service::get_post_detail(&conn, &data, "post", &slug, true) {
                post = full;
            }
        } else {
            return (StatusCode::FORBIDDEN, Json(json!({"code":"post_password_required","postId":post["id"],"message":"此文章受密码保护"}))).into_response();
        }
    }
    if post["visibility"].as_str() == Some("private") {
        let Some(user) = viewer else {
            return err(404, "文章不存在").into_response();
        };
        if user.id != post["author_id"].as_str().unwrap_or("")
            && !["admin", "editor"].contains(&user.role.as_str())
        {
            return err(404, "文章不存在").into_response();
        }
    }
    if let Some(id) = post["id"].as_str() {
        let _ = conn.execute(
            "UPDATE posts SET view_count = COALESCE(view_count,0)+1 WHERE id=?1",
            [id],
        );
    }
    let cats: Vec<Value> = {
        let mut out = Vec::new();
        if let Ok(mut stmt) = conn.prepare("SELECT c.id,c.name,c.slug FROM categories c JOIN post_categories pc ON pc.category_id=c.id WHERE pc.post_id=?1 ORDER BY c.sort_order,c.name")
            && let Some(id) = post["id"].as_str()
                && let Ok(rows) = stmt.query_map([id], |r| Ok(json!({"id": r.get::<_, String>(0)?, "name": r.get::<_, String>(1)?, "slug": r.get::<_, String>(2)?}))) {
                    for row in rows.flatten() { out.push(row); }
                }
        out
    };
    post["categories"] = json!(cats);
    let site_url = data.options.get("site_url").cloned().unwrap_or_default();
    if !site_url.is_empty() {
        post["url"] = json!(format!(
            "{}{}",
            site_url.trim_end_matches('/'),
            post["route"].as_str().unwrap_or("")
        ));
        post["permalink"] = post["url"].clone();
    }
    ok(post).into_response()
}

pub async fn unlock_post(
    State(ctx): State<AppCtx>,
    Path(slug): Path<String>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let body = parse_body(&body).unwrap_or(json!({}));
    let rate_key = format!("unlock:{}:{}", client_ip(&headers), slug);
    let window = std::time::Duration::from_secs(300);
    if rate_limited(&rate_key, 10, window) {
        return err(429, "尝试过于频繁，请稍后再试").into_response();
    }
    let conn = ctx.conn();
    let row: Option<(String, String)> = conn.query_row(
        "SELECT id, password FROM posts WHERE slug=?1 AND type='post' AND status='published' AND password IS NOT NULL AND password != ''",
        [&slug], |r| Ok((r.get(0)?, r.get(1)?)),
    ).optional().ok().flatten();
    let Some((id, stored)) = row else {
        return err(404, "文章不存在").into_response();
    };
    let input = as_str(body.get("password")).unwrap_or_default();
    if !verify_password(&input, &stored) {
        note_failure(&rate_key, window);
        return err(400, "密码错误").into_response();
    }
    clear_failures(&rate_key);
    let token = service::unlock_token(&stored, &id);
    let cookie = format!(
        "lill_post_{}={}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800",
        id, token
    );
    let mut resp = Json(json!({"code":0,"message":"ok","data":{"ok":true}})).into_response();
    resp.headers_mut()
        .insert("set-cookie", cookie.parse().unwrap());
    resp
}
