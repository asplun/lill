use super::*;

// ─── Themes ───
pub async fn admin_themes_list(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_auth(&ctx, &headers, false)?;
    let conn = ctx.conn();
    let mut out = Vec::new();
    if let Ok(mut stmt) = conn.prepare("SELECT id, theme_id, name, version, active, config, created_at FROM themes ORDER BY name")
        && let Ok(rows) = stmt.query_map([], |r| Ok(json!({
            "id": r.get::<_, String>(0)?, "theme_id": r.get::<_, String>(1)?, "name": r.get::<_, String>(2)?,
            "version": r.get::<_, Option<String>>(3)?, "active": r.get::<_, Option<i64>>(4)?.unwrap_or(0),
            "config": r.get::<_, Option<String>>(5)?, "created_at": r.get::<_, Option<String>>(6)?,
        }))) {
            for row in rows.flatten() { out.push(row); }
        }
    let mut final_out = Vec::new();
    for mut item in out {
        let theme_id = item["theme_id"].as_str().unwrap_or("default").to_string();
        let manifest = read_manifest(&ctx.cfg, &theme_id);
        if let Some(m) = &manifest {
            item["name"] = m.get("name").cloned().unwrap_or(item["name"].clone());
            item["version"] = m.get("version").cloned().unwrap_or(item["version"].clone());
            item["description"] =
                json!(m.get("description").and_then(|v| v.as_str()).unwrap_or(""));
            item["author"] = json!(m.get("author").and_then(|v| v.as_str()).unwrap_or(""));
            item["hasSettings"] = json!(!public_theme_settings(m).is_empty());
        } else {
            item["description"] = json!("");
            item["author"] = json!("");
            item["hasSettings"] = json!(false);
        }
        item["settingsUrl"] = json!("");
        final_out.push(item);
    }
    Ok(ok(json!(final_out)))
}

pub async fn admin_theme_activate(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Path(theme_id): Path<String>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, true, &["admin", "editor"])?;
    let conn = ctx.conn();
    let registered: Option<String> = conn
        .query_row(
            "SELECT id FROM themes WHERE theme_id=?1",
            [&theme_id],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten();
    let manifest = read_manifest(&ctx.cfg, &theme_id);
    if manifest.is_none() && !(theme_id == "default" && registered.is_some()) {
        return Err(err(404, "主题不存在或 manifest 无效"));
    }
    conn.execute(
        "UPDATE themes SET active = CASE WHEN theme_id=?1 THEN 1 ELSE 0 END",
        [&theme_id],
    )
    .ok();
    conn.execute(
        "UPDATE options SET value=?1 WHERE key='active_theme'",
        [&theme_id],
    )
    .ok();
    drop(conn);
    ctx.bump_render_version();
    Ok(ok(json!({"active": theme_id})))
}

pub async fn admin_theme_delete(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Path(theme_id): Path<String>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, true, &["admin"])?;
    if theme_id == "default" {
        return Err(err(400, "内置主题不可删除"));
    }
    let conn = ctx.conn();
    let active: Option<i64> = conn
        .query_row(
            "SELECT active FROM themes WHERE theme_id=?1",
            [&theme_id],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten();
    if active == Some(1) {
        return Err(err(409, "当前启用中的主题不可删除"));
    }
    conn.execute("DELETE FROM themes WHERE theme_id=?1", [&theme_id])
        .ok();
    drop(conn);
    Ok(ok(json!({"id": theme_id})))
}

pub async fn admin_theme_settings_get(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Path(theme_id): Path<String>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_auth(&ctx, &headers, false)?;
    let manifest = read_manifest(&ctx.cfg, &theme_id).ok_or_else(|| err(404, "主题不存在"))?;
    let conn = ctx.conn();
    let saved_raw: String = conn
        .query_row(
            "SELECT COALESCE(config,'{}') FROM themes WHERE theme_id=?1",
            [&theme_id],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten()
        .unwrap_or_else(|| "{}".into());
    let saved: Value = serde_json::from_str(&saved_raw).unwrap_or_else(|_| json!({}));
    let config = theme_config(Some(&manifest), &saved);
    Ok(ok(json!({
        "theme": {"id": theme_id, "name": manifest.get("name").and_then(|v| v.as_str()).unwrap_or(&theme_id)},
        "schema": public_theme_settings(&manifest),
        "values": config,
    })))
}

pub async fn admin_theme_settings_put(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Path(theme_id): Path<String>,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, true, &["admin", "editor"])?;
    let manifest = read_manifest(&ctx.cfg, &theme_id).ok_or_else(|| err(404, "主题不存在"))?;
    let body = parse_body(&body)?;
    let conn = ctx.conn();
    let saved_raw: String = conn
        .query_row(
            "SELECT COALESCE(config,'{}') FROM themes WHERE theme_id=?1",
            [&theme_id],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten()
        .unwrap_or_else(|| "{}".into());
    let saved: Value = serde_json::from_str(&saved_raw).unwrap_or_else(|_| json!({}));
    let config = theme_config(Some(&manifest), &body);
    let mut merged = saved.as_object().cloned().unwrap_or_default();
    if let Some(obj) = config.as_object() {
        for (k, v) in obj {
            merged.insert(k.clone(), v.clone());
        }
    }
    let merged_value = Value::Object(merged);
    conn.execute(
        "UPDATE themes SET config=?1 WHERE theme_id=?2",
        params![merged_value.to_string(), theme_id],
    )
    .ok();
    drop(conn);
    ctx.bump_render_version();
    Ok(ok(json!({"theme": theme_id, "values": merged_value})))
}

pub async fn admin_themes_files(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Query(query): QueryMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_auth(&ctx, &headers, false)?;
    let theme = q(&query, "theme").unwrap_or("default");
    let dir = ctx.cfg.themes_dir.join(theme);
    let mut files = Vec::new();
    if let Ok(entries) = std::fs::read_dir(&dir) {
        for entry in entries.flatten() {
            if let Some(name) = entry.file_name().to_str()
                && entry.path().is_file()
                && !name.contains('/')
            {
                files.push(
                    json!({"path": name, "size": entry.metadata().map(|m| m.len()).unwrap_or(0)}),
                );
            }
        }
    }
    Ok(ok(json!(files)))
}

pub async fn admin_themes_file_get(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Query(query): QueryMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_auth(&ctx, &headers, false)?;
    let theme = q(&query, "theme").unwrap_or("default");
    let path = q(&query, "path").unwrap_or("");
    if path.contains("..") || path.starts_with('/') {
        return Err(err(400, "文件路径无效"));
    }
    let full = ctx.cfg.themes_dir.join(theme).join(path);
    let content = std::fs::read_to_string(full).map_err(|_| err(404, "文件不存在"))?;
    Ok(ok(json!({"path": path, "content": content})))
}

pub async fn admin_themes_file_put(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, true, &["admin", "editor"])?;
    let body = parse_body(&body)?;
    let theme = as_str(body.get("theme")).unwrap_or_default();
    let path = as_str(body.get("path")).unwrap_or_default();
    if path.contains("..") || path.starts_with('/') {
        return Err(err(400, "文件路径无效"));
    }
    let content = as_str(body.get("content")).unwrap_or_default();
    let full = ctx.cfg.themes_dir.join(&theme).join(&path);
    std::fs::write(full, content).map_err(|e| err(500, e.to_string()))?;
    ctx.bump_render_version();
    Ok(ok(json!({"saved": true})))
}

pub async fn admin_themes_batch(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, true, &["admin"])?;
    let body = parse_body(&body)?;
    let themes = body
        .get("themes")
        .and_then(|v| v.as_array())
        .map(|a| {
            a.iter()
                .filter_map(|v| v.as_str().map(String::from))
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    if as_str(body.get("action")).as_deref() != Some("delete") {
        return Err(err(400, "无效操作"));
    }
    let conn = ctx.conn();
    let mut deleted = Vec::new();
    let mut skipped = Vec::new();
    for theme_id in themes {
        if theme_id == "default" {
            skipped.push(json!({"id": theme_id, "reason": "内置主题不可删除"}));
            continue;
        }
        let active: Option<i64> = conn
            .query_row(
                "SELECT active FROM themes WHERE theme_id=?1",
                [&theme_id],
                |r| r.get(0),
            )
            .optional()
            .ok()
            .flatten();
        if active == Some(1) {
            skipped.push(json!({"id": theme_id, "reason": "当前启用中的主题不可删除"}));
            continue;
        }
        conn.execute("DELETE FROM themes WHERE theme_id=?1", [&theme_id])
            .ok();
        let dir = ctx.cfg.themes_dir.join(&theme_id);
        if dir.is_dir() {
            let _ = std::fs::remove_dir_all(dir);
        }
        deleted.push(theme_id);
    }
    Ok(ok(json!({"deleted": deleted, "skipped": skipped})))
}
