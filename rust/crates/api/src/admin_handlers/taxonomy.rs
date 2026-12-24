use super::*;

// ─── Categories & Tags ───
pub async fn admin_categories_list(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(
        &ctx,
        &headers,
        false,
        &["admin", "editor", "author", "contributor"],
    )?;
    let conn = ctx.conn();
    let mut items = Vec::new();
    let sql = "SELECT c.id,c.name,c.slug,c.description,c.parent_id,c.sort_order,c.created_at, (SELECT COUNT(DISTINCT p.id) FROM posts p WHERE (p.category_id=c.id OR p.id IN (SELECT post_id FROM post_categories WHERE category_id=c.id))) AS post_count, p.name AS parent_name FROM categories c LEFT JOIN categories p ON c.parent_id=p.id ORDER BY c.sort_order, c.name";
    if let Ok(mut stmt) = conn.prepare(sql)
        && let Ok(rows) = stmt.query_map([], |r| Ok(json!({
            "id": r.get::<_, String>("id")?, "name": r.get::<_, String>("name")?, "slug": r.get::<_, String>("slug")?,
            "description": r.get::<_, Option<String>>("description")?, "parent_id": r.get::<_, Option<String>>("parent_id")?,
            "sort_order": r.get::<_, Option<i64>>("sort_order")?.unwrap_or(0), "created_at": r.get::<_, Option<String>>("created_at")?,
            "post_count": r.get::<_, Option<i64>>("post_count")?.unwrap_or(0), "parent_name": r.get::<_, Option<String>>("parent_name")?,
        }))) {
            for r in rows.flatten() { items.push(r); }
        }
    Ok(ok(json!(items)))
}

pub async fn admin_category_create(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), (StatusCode, Json<Value>)> {
    let claims = require_role(&ctx, &headers, true, &["admin", "editor"])?;
    let body = parse_body(&body)?;
    let name = as_str(body.get("name"))
        .unwrap_or_default()
        .trim()
        .to_string();
    if name.is_empty() {
        return Err(err(400, "分类名称不能为空"));
    }
    let slug = as_str(body.get("slug"))
        .filter(|s| !s.trim().is_empty())
        .map(|s| slugify(&s))
        .unwrap_or_else(|| slugify(&name));
    let conn = ctx.conn();
    let clash: Option<String> = conn
        .query_row(
            "SELECT id FROM categories WHERE name=?1 OR slug=?2",
            params![name, slug],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten();
    if clash.is_some() {
        return Err(err(409, "分类名称或别名已存在"));
    }
    let id = uid();
    let parent = as_str(body.get("parentId")).filter(|s| !s.is_empty());
    let desc = as_str(body.get("description"));
    let sort = body.get("sortOrder").and_then(|v| v.as_i64()).unwrap_or(0);
    conn.execute("INSERT INTO categories (id,name,slug,description,parent_id,sort_order) VALUES (?1,?2,?3,?4,?5,?6)", params![id, name, slug, desc, parent, sort]).map_err(|e| err(500, e.to_string()))?;
    log_action(&conn, &claims.id, "category.create", &name);
    drop(conn);
    ctx.bump_render_version();
    let row = ctx.conn().query_row("SELECT id,name,slug,description,parent_id,sort_order,created_at FROM categories WHERE id=?1", [&id], |r| Ok(json!({
        "id": r.get::<_, String>(0)?, "name": r.get::<_, String>(1)?, "slug": r.get::<_, String>(2)?, "description": r.get::<_, Option<String>>(3)?, "parent_id": r.get::<_, Option<String>>(4)?, "sort_order": r.get::<_, Option<i64>>(5)?.unwrap_or(0), "created_at": r.get::<_, Option<String>>(6)?
    }))).unwrap_or(json!({"id": id}));
    Ok(ok_status(row, StatusCode::CREATED))
}

pub async fn admin_category_update(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Path(id): Path<String>,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, true, &["admin", "editor"])?;
    let body = parse_body(&body)?;
    let conn = ctx.conn();
    let exists: Option<String> = conn
        .query_row("SELECT id FROM categories WHERE id=?1", [&id], |r| r.get(0))
        .optional()
        .ok()
        .flatten();
    if exists.is_none() {
        return Err(err(404, "分类不存在"));
    }
    let name = as_str(body.get("name"))
        .unwrap_or_default()
        .trim()
        .to_string();
    if name.is_empty() {
        return Err(err(400, "分类名称不能为空"));
    }
    let slug = as_str(body.get("slug"))
        .filter(|s| !s.trim().is_empty())
        .map(|s| slugify(&s))
        .unwrap_or_else(|| slugify(&name));
    let clash: Option<String> = conn
        .query_row(
            "SELECT id FROM categories WHERE (name=?1 OR slug=?2) AND id != ?3",
            params![name, slug, id],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten();
    if clash.is_some() {
        return Err(err(409, "分类名称或别名已存在"));
    }
    let parent = as_str(body.get("parentId")).filter(|s| !s.is_empty());
    let desc = as_str(body.get("description"));
    let sort = body.get("sortOrder").and_then(|v| v.as_i64()).unwrap_or(0);
    conn.execute("UPDATE categories SET name=?1, slug=?2, description=?3, parent_id=?4, sort_order=?5 WHERE id=?6", params![name, slug, desc, parent, sort, id]).map_err(|e| err(500, e.to_string()))?;
    drop(conn);
    ctx.bump_render_version();
    Ok(ok(json!({"id": id, "name": name, "slug": slug})))
}

pub async fn admin_category_delete(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, true, &["admin", "editor"])?;
    let conn = ctx.conn();
    let children: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM categories WHERE parent_id=?1",
            [&id],
            |r| r.get(0),
        )
        .unwrap_or(0);
    if children > 0 {
        return Err(err(409, "该分类仍有子分类，请先调整子分类父级"));
    }
    conn.execute(
        "UPDATE posts SET category_id=NULL WHERE category_id=?1",
        [&id],
    )
    .ok();
    conn.execute("DELETE FROM post_categories WHERE category_id=?1", [&id])
        .ok();
    conn.execute("DELETE FROM categories WHERE id=?1", [&id])
        .ok();
    drop(conn);
    ctx.bump_render_version();
    Ok(ok(json!({"id": id})))
}

pub async fn admin_category_batch(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, true, &["admin", "editor"])?;
    let body = parse_body(&body)?;
    let ids: Vec<String> = body
        .get("ids")
        .and_then(|v| v.as_array())
        .map(|a| {
            a.iter()
                .filter_map(|v| v.as_str().map(String::from))
                .collect()
        })
        .unwrap_or_default();
    if as_str(body.get("action")).as_deref() == Some("delete") {
        let conn = ctx.conn();
        for id in &ids {
            conn.execute(
                "UPDATE posts SET category_id=NULL WHERE category_id=?1",
                [id],
            )
            .ok();
            conn.execute("DELETE FROM post_categories WHERE category_id=?1", [id])
                .ok();
            conn.execute("DELETE FROM categories WHERE id=?1", [id])
                .ok();
        }
        drop(conn);
        ctx.bump_render_version();
    }
    Ok(ok(json!({"updated": ids.len()})))
}

pub async fn admin_categories_reorder(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, true, &["admin", "editor"])?;
    let body = parse_body(&body)?;
    let conn = ctx.conn();
    if let Some(items) = body.as_array() {
        for item in items {
            if let Some(id) = item.get("id").and_then(|v| v.as_str()) {
                let order = item
                    .get("sort_order")
                    .and_then(|v| v.as_i64())
                    .or_else(|| item.get("order").and_then(|v| v.as_i64()))
                    .unwrap_or(0);
                let _ = conn.execute(
                    "UPDATE categories SET sort_order=?1 WHERE id=?2",
                    params![order, id],
                );
            }
        }
    }
    drop(conn);
    ctx.bump_render_version();
    Ok(ok(json!({"ok": true})))
}

pub async fn admin_tags_list(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Query(query): QueryMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(
        &ctx,
        &headers,
        false,
        &["admin", "editor", "author", "contributor"],
    )?;
    let conn = ctx.conn();
    let page = q(&query, "page")
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(1);
    let page_size = q(&query, "pageSize")
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(50)
        .min(200);
    let offset = (page - 1) * page_size;
    let total: i64 = conn
        .query_row("SELECT COUNT(*) FROM tags", [], |r| r.get(0))
        .unwrap_or(0);
    let mut items = Vec::new();
    if let Ok(mut stmt) = conn.prepare("SELECT t.id,t.name,t.slug,t.sort_order,t.created_at,(SELECT COUNT(*) FROM post_tags WHERE tag_id=t.id) AS post_count FROM tags t ORDER BY t.sort_order, t.name LIMIT ?1 OFFSET ?2")
        && let Ok(rows) = stmt.query_map(params![page_size, offset], |r| Ok(json!({
            "id": r.get::<_, String>("id")?, "name": r.get::<_, String>("name")?, "slug": r.get::<_, String>("slug")?,
            "sort_order": r.get::<_, Option<i64>>("sort_order")?.unwrap_or(0), "created_at": r.get::<_, Option<String>>("created_at")?,
            "post_count": r.get::<_, Option<i64>>("post_count")?.unwrap_or(0),
        }))) {
            for r in rows.flatten() { items.push(r); }
        }
    Ok(ok(
        json!({"items": items, "meta": page_meta(total, page, page_size, false)}),
    ))
}

pub async fn admin_tag_create(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, true, &["admin", "editor"])?;
    let body = parse_body(&body)?;
    let name = as_str(body.get("name"))
        .unwrap_or_default()
        .trim()
        .to_string();
    if name.is_empty() {
        return Err(err(400, "标签名称不能为空"));
    }
    let slug = as_str(body.get("slug"))
        .filter(|s| !s.trim().is_empty())
        .map(|s| slugify(&s))
        .unwrap_or_else(|| slugify(&name));
    let conn = ctx.conn();
    let clash: Option<String> = conn
        .query_row(
            "SELECT id FROM tags WHERE name=?1 OR slug=?2",
            params![name, slug],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten();
    if clash.is_some() {
        return Err(err(409, "标签名称或别名已存在"));
    }
    let id = uid();
    conn.execute(
        "INSERT INTO tags (id,name,slug) VALUES (?1,?2,?3)",
        params![id, name, slug],
    )
    .map_err(|e| err(500, e.to_string()))?;
    drop(conn);
    ctx.bump_render_version();
    Ok(ok_status(
        json!({"id": id, "name": name, "slug": slug}),
        StatusCode::CREATED,
    ))
}

pub async fn admin_tag_update(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Path(id): Path<String>,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, true, &["admin", "editor"])?;
    let body = parse_body(&body)?;
    let conn = ctx.conn();
    let exists: Option<String> = conn
        .query_row("SELECT id FROM tags WHERE id=?1", [&id], |r| r.get(0))
        .optional()
        .ok()
        .flatten();
    if exists.is_none() {
        return Err(err(404, "标签不存在"));
    }
    let name = as_str(body.get("name"))
        .unwrap_or_default()
        .trim()
        .to_string();
    if name.is_empty() {
        return Err(err(400, "标签名称不能为空"));
    }
    let slug = as_str(body.get("slug"))
        .filter(|s| !s.trim().is_empty())
        .map(|s| slugify(&s))
        .unwrap_or_else(|| slugify(&name));
    conn.execute(
        "UPDATE tags SET name=?1, slug=?2 WHERE id=?3",
        params![name, slug, id],
    )
    .ok();
    drop(conn);
    ctx.bump_render_version();
    Ok(ok(json!({"id": id, "name": name, "slug": slug})))
}

pub async fn admin_tag_delete(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, true, &["admin", "editor"])?;
    let conn = ctx.conn();
    conn.execute("DELETE FROM post_tags WHERE tag_id=?1", [&id])
        .ok();
    conn.execute("DELETE FROM tags WHERE id=?1", [&id]).ok();
    drop(conn);
    ctx.bump_render_version();
    Ok(ok(json!({"id": id})))
}

pub async fn admin_tag_batch(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, true, &["admin", "editor"])?;
    let body = parse_body(&body)?;
    let ids: Vec<String> = body
        .get("ids")
        .and_then(|v| v.as_array())
        .map(|a| {
            a.iter()
                .filter_map(|v| v.as_str().map(String::from))
                .collect()
        })
        .unwrap_or_default();
    if as_str(body.get("action")).as_deref() == Some("delete") {
        let conn = ctx.conn();
        for id in &ids {
            conn.execute("DELETE FROM post_tags WHERE tag_id=?1", [id])
                .ok();
            conn.execute("DELETE FROM tags WHERE id=?1", [id]).ok();
        }
        drop(conn);
        ctx.bump_render_version();
    }
    Ok(ok(json!({"updated": ids.len()})))
}

pub async fn admin_tags_reorder(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, true, &["admin", "editor"])?;
    let body = parse_body(&body)?;
    let conn = ctx.conn();
    if let Some(items) = body.as_array() {
        for item in items {
            if let Some(id) = item.get("id").and_then(|v| v.as_str()) {
                let order = item
                    .get("sort_order")
                    .and_then(|v| v.as_i64())
                    .or_else(|| item.get("order").and_then(|v| v.as_i64()))
                    .unwrap_or(0);
                let _ = conn.execute(
                    "UPDATE tags SET sort_order=?1 WHERE id=?2",
                    params![order, id],
                );
            }
        }
    }
    drop(conn);
    ctx.bump_render_version();
    Ok(ok(json!({"ok": true})))
}
