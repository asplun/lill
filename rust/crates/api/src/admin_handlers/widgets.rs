use super::*;

pub async fn admin_widgets_list(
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
    if let Ok(mut stmt) = conn.prepare("SELECT id,name,type,content,position,sort_order,enabled,created_at,updated_at FROM widgets ORDER BY sort_order ASC, rowid ASC")
        && let Ok(rows) = stmt.query_map([], |r| Ok(json!({
            "id": r.get::<_, String>(0)?, "name": r.get::<_, String>(1)?, "type": r.get::<_, String>(2)?, "content": r.get::<_, Option<String>>(3)?.unwrap_or_default(),
            "position": r.get::<_, Option<String>>(4)?.unwrap_or_else(|| "sidebar".into()), "sort_order": r.get::<_, Option<i64>>(5)?.unwrap_or(0),
            "enabled": r.get::<_, Option<i64>>(6)?.unwrap_or(1), "created_at": r.get::<_, Option<String>>(7)?, "updated_at": r.get::<_, Option<String>>(8)?,
        }))) {
            for r in rows.flatten() { items.push(r); }
        }
    Ok(ok(json!(items)))
}

pub async fn admin_widget_create(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, true, &["admin", "editor"])?;
    let body = parse_body(&body)?;
    let name = as_str(body.get("name"))
        .unwrap_or_default()
        .trim()
        .to_string();
    let kind = as_str(body.get("type"))
        .unwrap_or_default()
        .trim()
        .to_string();
    if name.is_empty() || kind.is_empty() {
        return Err(err(400, "缺少组件名称或类型"));
    }
    let id = uid();
    let content = as_str(body.get("content")).unwrap_or_default();
    let position = as_str(body.get("position")).unwrap_or_else(|| "sidebar".into());
    let sort = body.get("sort_order").and_then(|v| v.as_i64()).unwrap_or(0);
    let enabled = if as_bool(body.get("enabled"), true) {
        1
    } else {
        0
    };
    let conn = ctx.conn();
    conn.execute("INSERT INTO widgets (id,name,type,content,position,sort_order,enabled) VALUES (?1,?2,?3,?4,?5,?6,?7)", params![id, name, kind, content, position, sort, enabled]).ok();
    Ok(ok(
        json!({"id": id, "name": name, "type": kind, "content": content, "position": position, "sort_order": sort, "enabled": enabled}),
    ))
}

pub async fn admin_widget_update(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Path(id): Path<String>,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, true, &["admin", "editor"])?;
    let body = parse_body(&body)?;
    let conn = ctx.conn();
    let exists: Option<String> = conn
        .query_row("SELECT id FROM widgets WHERE id=?1", [&id], |r| r.get(0))
        .optional()
        .ok()
        .flatten();
    if exists.is_none() {
        return Err(err(404, "组件不存在"));
    }
    let name = as_str(body.get("name")).unwrap_or_default();
    let kind = as_str(body.get("type")).unwrap_or_default();
    let content = as_str(body.get("content")).unwrap_or_default();
    let position = as_str(body.get("position")).unwrap_or_else(|| "sidebar".into());
    let sort = body.get("sort_order").and_then(|v| v.as_i64()).unwrap_or(0);
    let enabled = if as_bool(body.get("enabled"), true) {
        1
    } else {
        0
    };
    conn.execute("UPDATE widgets SET name=?1,type=?2,content=?3,position=?4,sort_order=?5,enabled=?6,updated_at=datetime('now') WHERE id=?7", params![name, kind, content, position, sort, enabled, id]).ok();
    Ok(ok(json!({"id": id, "name": name, "type": kind})))
}

pub async fn admin_widget_delete(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, true, &["admin", "editor"])?;
    ctx.conn()
        .execute("DELETE FROM widgets WHERE id=?1", [&id])
        .ok();
    Ok(ok(json!({"id": id})))
}

pub async fn admin_widget_batch(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, true, &["admin", "editor"])?;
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
    let conn = ctx.conn();
    for id in &ids {
        match action.as_str() {
            "delete" => {
                conn.execute("DELETE FROM widgets WHERE id=?1", [id]).ok();
            }
            "enable" => {
                conn.execute("UPDATE widgets SET enabled=1 WHERE id=?1", [id])
                    .ok();
            }
            "disable" => {
                conn.execute("UPDATE widgets SET enabled=0 WHERE id=?1", [id])
                    .ok();
            }
            _ => {}
        }
    }
    Ok(ok(json!({"updated": ids.len(), "skipped": []})))
}
