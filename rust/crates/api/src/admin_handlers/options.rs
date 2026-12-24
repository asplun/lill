use super::*;

// ─── Options ───
pub async fn admin_options_get(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, false, &["admin"])?;
    let conn = ctx.conn();
    let mut items = Vec::new();
    if let Ok(mut stmt) = conn.prepare("SELECT id, key, value, autoload, created_at, updated_at FROM options ORDER BY key")
        && let Ok(rows) = stmt.query_map([], |r| Ok(json!({
            "id": r.get::<_, String>(0)?, "key": r.get::<_, String>(1)?, "value": r.get::<_, String>(2)?,
            "autoload": r.get::<_, Option<i64>>(3)?.unwrap_or(0), "created_at": r.get::<_, Option<String>>(4)?, "updated_at": r.get::<_, Option<String>>(5)?,
        }))) {
            for r in rows.flatten() { items.push(r); }
        }
    Ok(ok(json!(items)))
}

pub async fn admin_options_put(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let claims = require_role(&ctx, &headers, true, &["admin"])?;
    let body = parse_body(&body)?;
    let items = body
        .as_array()
        .cloned()
        .ok_or_else(|| err(400, "设置数据格式错误"))?;
    let conn = ctx.conn();
    let now = sql_now();
    let mut updated = 0;
    for item in items {
        let Some(key) = item.get("key").and_then(|v| v.as_str()) else {
            return Err(err(400, "设置键无效"));
        };
        let value = match item.get("value") {
            Some(Value::String(s)) => s.clone(),
            Some(Value::Number(n)) => n.to_string(),
            Some(Value::Bool(b)) => b.to_string(),
            Some(Value::Null) | None => String::new(),
            _ => return Err(err(400, "设置值必须为字符串")),
        };
        let existing: Option<(String, i64)> = conn
            .query_row(
                "SELECT id, autoload FROM options WHERE key=?1",
                [key],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .ok()
            .flatten();
        let autoload = item
            .get("autoload")
            .map(|v| if as_bool(Some(v), true) { 1 } else { 0 })
            .unwrap_or_else(|| existing.as_ref().map(|(_, a)| *a).unwrap_or(1));
        match existing {
            Some(_) => {
                conn.execute(
                    "UPDATE options SET value=?1, autoload=?2, updated_at=?3 WHERE key=?4",
                    params![value, autoload, now, key],
                )
                .ok();
            }
            None => {
                conn.execute(
                    "INSERT INTO options (id,key,value,autoload) VALUES (?1,?2,?3,?4)",
                    params![uid(), key, value, autoload],
                )
                .ok();
            }
        }
        updated += 1;
    }
    log_action(
        &conn,
        &claims.id,
        "options.saved",
        &format!("更新 {} 项设置", updated),
    );
    drop(conn);
    ctx.bump_render_version();
    Ok(ok(json!({"updated": updated})))
}

pub async fn admin_permalink_resolve(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, false, &["admin", "editor"])?;
    let body = parse_body(&body)?;
    let url = as_str(body.get("url")).unwrap_or_default();
    let path = url
        .split_once("://")
        .map(|(_, rest)| {
            rest.split_once('/')
                .map(|(_, p)| format!("/{}", p))
                .unwrap_or_default()
        })
        .unwrap_or_else(|| url.clone());
    let conn = ctx.conn();
    let opts = PermalinkOptions::read(&conn);
    let result = lill_core::permalinks::resolve_permalink(&conn, &path, &opts);
    Ok(ok(
        json!({"result": result.map(|(t, s)| json!({"type": t, "slug": s}))}),
    ))
}
