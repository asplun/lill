use super::*;

fn check_draft_access(
    conn: &Connection,
    claims: &Claims,
    post_id: &str,
) -> Result<(), ApiError> {
    if ["admin", "editor"].contains(&claims.role.as_str()) {
        return Ok(());
    }
    if let Ok(Some(author_id)) = conn
        .query_row(
            "SELECT author_id FROM posts WHERE id=?1",
            [post_id],
            |r| r.get::<_, Option<String>>(0),
        )
        .optional()
        && author_id.as_deref() != Some(claims.id.as_str())
    {
        return Err(err(403, "没有权限操作该内容"));
    }
    if let Ok(Some(author_id)) = conn
        .query_row(
            "SELECT author_id FROM post_drafts WHERE post_id=?1",
            [post_id],
            |r| r.get::<_, Option<String>>(0),
        )
        .optional()
        && author_id.as_deref() != Some(claims.id.as_str())
    {
        return Err(err(403, "没有权限操作该内容"));
    }
    Ok(())
}

pub async fn admin_autosave_get(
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
    let conn = ctx.conn();
    check_draft_access(&conn, &claims, &id)?;
    let draft: Option<(Option<String>, Option<String>, Option<String>)> = conn
        .query_row(
            "SELECT title, content, excerpt FROM post_drafts WHERE post_id=?1",
            [&id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()
        .ok()
        .flatten();
    Ok(ok(match draft {
        Some((t, c, e)) => {
            json!({"hasDraft": true, "title": t.unwrap_or_default(), "content": c.unwrap_or_default(), "excerpt": e.unwrap_or_default()})
        }
        None => json!({"hasDraft": false}),
    }))
}

pub async fn admin_autosave_put(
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
    check_draft_access(&conn, &claims, &id)?;
    let title = as_str(body.get("title")).unwrap_or_default();
    let content = as_str(body.get("content")).unwrap_or_default();
    let excerpt = as_str(body.get("excerpt")).unwrap_or_default();
    let _ = conn.execute("INSERT INTO post_drafts (id, post_id, title, content, excerpt, author_id) VALUES (?1,?2,?3,?4,?5,?6) ON CONFLICT(post_id) DO UPDATE SET title=excluded.title, content=excluded.content, excerpt=excluded.excerpt, author_id=excluded.author_id, updated_at=datetime('now')",
        params![uid(), id, title, content, excerpt, claims.id]);
    Ok(ok(json!({"saved": true})))
}

pub async fn admin_autosave_delete(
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
    check_draft_access(&conn, &claims, &id)?;
    conn.execute("DELETE FROM post_drafts WHERE post_id=?1", [&id])
        .ok();
    Ok(ok(json!({"ok": true})))
}

pub async fn admin_versions_list(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Path(_id): Path<String>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(
        &ctx,
        &headers,
        false,
        &["admin", "editor", "author", "contributor"],
    )?;
    Ok(ok(json!({"items": []})))
}

pub async fn admin_page_templates(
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
    let data = service::load_public_data(&ctx, &conn);
    Ok(ok(json!({"templates": data.page_templates})))
}

pub async fn admin_editor_fields(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    params: QueryMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(
        &ctx,
        &headers,
        false,
        &["admin", "editor", "author", "contributor"],
    )?;
    let kind = params.get("type").map(String::as_str).unwrap_or("post");
    let conn = ctx.conn();
    let data = service::load_public_data(&ctx, &conn);
    let fields = lill_core::themes::editor_fields(data.manifest.as_ref(), kind);
    Ok(ok(json!({"fields": fields})))
}

pub async fn admin_editor_extensions(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    params: QueryMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(
        &ctx,
        &headers,
        false,
        &["admin", "editor", "author", "contributor"],
    )?;
    let kind = params.get("type").map(String::as_str).unwrap_or("post");
    let conn = ctx.conn();
    let data = service::load_public_data(&ctx, &conn);
    let theme =
        lill_core::themes::editor_extension(&ctx.cfg, &data.theme_id, data.manifest.as_ref(), kind);
    Ok(ok(json!({"theme": theme, "extensions": []})))
}
