use super::*;

pub async fn dashboard_stats(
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
    let count = |sql: &str| -> i64 { conn.query_row(sql, [], |r| r.get(0)).unwrap_or(0) };
    Ok(ok(json!({
        "overview": {
            "postCount": count("SELECT COUNT(*) FROM posts WHERE type='post' AND status='published'"),
            "pageCount": count("SELECT COUNT(*) FROM posts WHERE type='page' AND status='published'"),
            "commentCount": count("SELECT COUNT(*) FROM comments WHERE status='approved'"),
            "pendingCommentCount": count("SELECT COUNT(*) FROM comments WHERE status='pending'"),
            "userCount": count("SELECT COUNT(*) FROM users WHERE status='active'"),
        }
    })))
}

pub async fn system_stats(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, false, &["admin", "editor"])?;
    let conn = ctx.conn();
    let count = |sql: &str| -> i64 { conn.query_row(sql, [], |r| r.get(0)).unwrap_or(0) };
    Ok(ok(json!({
        "nodeVersion": format!("Rust {} / lill-api {}", "1.100", env!("CARGO_PKG_VERSION")),
        "platform": std::env::consts::OS,
        "uptime": 1,
        "dbVersion": rusqlite::version(),
        "postCount": count("SELECT COUNT(*) FROM posts WHERE type='post'"),
        "pageCount": count("SELECT COUNT(*) FROM posts WHERE type='page'"),
        "commentCount": count("SELECT COUNT(*) FROM comments"),
        "categoryCount": count("SELECT COUNT(*) FROM categories"),
        "tagCount": count("SELECT COUNT(*) FROM tags"),
        "mediaCount": count("SELECT COUNT(*) FROM media"),
        "userCount": count("SELECT COUNT(*) FROM users"),
    })))
}

pub async fn system_version(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, false, &["admin", "editor"])?;
    Ok(ok(
        json!({"version": env!("CARGO_PKG_VERSION"), "name": "lill", "runtime": "rust"}),
    ))
}

pub async fn system_health(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, false, &["admin", "editor"])?;
    Ok(ok(
        json!({"status":"ok","database":true,"storage":true,"version":env!("CARGO_PKG_VERSION")}),
    ))
}

pub async fn system_monitor(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, false, &["admin", "editor"])?;
    Ok(ok(
        json!({"uptime":1,"memory":{"rss":0,"heapUsed":0},"loadavg":[0,0,0]}),
    ))
}

pub async fn system_sites(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, false, &["admin", "editor"])?;
    let name = ctx.option("site_name", "lill");
    Ok(ok(
        json!([{"name": name, "url": ctx.option("site_url", "")}]),
    ))
}

pub async fn admin_logs_list(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Query(query): QueryMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, false, &["admin", "editor"])?;
    let conn = ctx.conn();
    let page = q(&query, "page")
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(1);
    let page_size = q(&query, "pageSize")
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(20);
    let offset = (page - 1) * page_size;
    let total: i64 = conn
        .query_row("SELECT COUNT(*) FROM logs", [], |r| r.get(0))
        .unwrap_or(0);
    let mut items = Vec::new();
    if let Ok(mut stmt) = conn.prepare("SELECT l.id,l.action,l.detail,l.user_id,l.ip,l.created_at,u.username FROM logs l LEFT JOIN users u ON u.id=l.user_id ORDER BY l.created_at DESC LIMIT ?1 OFFSET ?2")
        && let Ok(rows) = stmt.query_map(params![page_size, offset], |r| Ok(json!({
            "id": r.get::<_, String>(0)?, "action": r.get::<_, String>(1)?, "detail": r.get::<_, Option<String>>(2)?, "user_id": r.get::<_, Option<String>>(3)?,
            "ip": r.get::<_, Option<String>>(4)?, "created_at": r.get::<_, Option<String>>(5)?, "username": r.get::<_, Option<String>>(6)?,
        }))) {
            for r in rows.flatten() { items.push(r); }
        }
    Ok(ok(
        json!({"items": items, "meta": page_meta(total, page, page_size, false)}),
    ))
}

pub async fn admin_logs_delete(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, true, &["admin"])?;
    let body = parse_body(&body).unwrap_or(json!({}));
    let conn = ctx.conn();
    if let Some(ids) = body.get("ids").and_then(|v| v.as_array()) {
        for id in ids {
            if let Some(id) = id.as_str() {
                conn.execute("DELETE FROM logs WHERE id=?1", [id]).ok();
            }
        }
    } else {
        conn.execute("DELETE FROM logs", []).ok();
    }
    Ok(ok(json!({"ok": true})))
}

pub async fn admin_logs_stats(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, false, &["admin", "editor"])?;
    let conn = ctx.conn();
    let total: i64 = conn
        .query_row("SELECT COUNT(*) FROM logs", [], |r| r.get(0))
        .unwrap_or(0);
    let actions: i64 = conn
        .query_row("SELECT COUNT(DISTINCT action) FROM logs", [], |r| r.get(0))
        .unwrap_or(0);
    let users: i64 = conn
        .query_row("SELECT COUNT(DISTINCT user_id) FROM logs", [], |r| r.get(0))
        .unwrap_or(0);
    Ok(ok(
        json!({"total": total, "actions": actions, "users": users}),
    ))
}

pub async fn admin_plugins_list(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, false, &["admin", "editor"])?;
    let conn = ctx.conn();
    let mut items = Vec::new();
    if let Ok(mut stmt) = conn.prepare("SELECT id, dir, name, version, description, active, created_at FROM plugins ORDER BY name")
        && let Ok(rows) = stmt.query_map([], |r| Ok(json!({
            "id": r.get::<_, String>(0)?, "dir": r.get::<_, String>(1)?, "name": r.get::<_, Option<String>>(2)?,
            "version": r.get::<_, Option<String>>(3)?, "description": r.get::<_, Option<String>>(4)?,
            "active": r.get::<_, Option<i64>>(5)?.unwrap_or(0), "created_at": r.get::<_, Option<String>>(6)?,
        }))) {
            for row in rows.flatten() { items.push(row); }
        }
    Ok(ok(json!(items)))
}

pub async fn admin_plugin_menus(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(
        &ctx,
        &headers,
        false,
        &["admin", "editor", "author", "contributor"],
    )?;
    Ok(ok(json!([])))
}

pub async fn admin_backup_list(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, false, &["admin", "editor"])?;
    let dir = ctx.cfg.data_dir.join("backups");
    let mut items = Vec::new();
    if let Ok(entries) = std::fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            if !(name.ends_with(".db") || name.ends_with(".zip")) {
                continue;
            }
            let meta = entry.metadata().ok();
            let created = meta
                .as_ref()
                .and_then(|m| m.modified().ok())
                .map(|t| chrono::DateTime::<chrono::Utc>::from(t).to_rfc3339())
                .unwrap_or_default();
            items.push(json!({"name": name, "size": meta.map(|m| m.len()).unwrap_or(0), "created_at": created}));
        }
    }
    items.sort_by(|a, b| {
        b["created_at"]
            .as_str()
            .unwrap_or("")
            .cmp(a["created_at"].as_str().unwrap_or(""))
    });
    Ok(ok(json!(items)))
}

pub async fn admin_backup_progress(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, false, &["admin", "editor"])?;
    Ok(ok(json!({"progress": 0, "message": "空闲"})))
}
