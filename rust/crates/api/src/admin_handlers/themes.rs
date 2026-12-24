use super::*;
use serde_json::Map;
use std::path::{Path as FsPath, PathBuf};

fn valid_theme_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && !id.starts_with('.')
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

fn theme_base(ctx: &AppCtx) -> PathBuf {
    ctx.cfg
        .themes_dir
        .canonicalize()
        .unwrap_or_else(|_| ctx.cfg.themes_dir.clone())
}

fn theme_dir(ctx: &AppCtx, theme_id: &str) -> Result<PathBuf, ApiError> {
    if !valid_theme_id(theme_id) {
        return Err(err(400, "主题标识无效"));
    }
    let base = theme_base(ctx);
    let dir = base.join(theme_id);
    let canon = dir.canonicalize().map_err(|_| err(404, "主题不存在"))?;
    if !canon.is_dir() || !canon.starts_with(&base) {
        return Err(err(400, "主题路径无效"));
    }
    Ok(canon)
}

fn safe_theme_file(dir: &FsPath, rel: &str, must_exist: bool) -> Result<PathBuf, ApiError> {
    if rel.is_empty()
        || rel.starts_with('/')
        || rel.contains('\\')
        || rel.contains('\0')
        || rel.split('/').any(|seg| seg.is_empty() || seg == "." || seg == "..")
    {
        return Err(err(400, "文件路径无效"));
    }
    let target = dir.join(rel);
    if must_exist {
        let canon = target.canonicalize().map_err(|_| err(404, "文件不存在"))?;
        if !canon.starts_with(dir) || !canon.is_file() {
            return Err(err(400, "文件路径无效"));
        }
        return Ok(canon);
    }
    let ext = target
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();
    const WRITABLE: &[&str] = &[
        "html", "htm", "css", "js", "mjs", "json", "svg", "txt", "md", "xml", "woff", "woff2",
        "png", "jpg", "jpeg", "gif", "webp", "ico",
    ];
    if !WRITABLE.contains(&ext.as_str()) {
        return Err(err(400, "不允许写入该类型文件"));
    }
    let parent = target.parent().ok_or_else(|| err(400, "文件路径无效"))?;
    let canon_parent = parent.canonicalize().map_err(|_| err(400, "目标目录不存在"))?;
    if !canon_parent.starts_with(dir) {
        return Err(err(400, "文件路径无效"));
    }
    Ok(target)
}

fn secret_fields(manifest: &Value) -> Vec<String> {
    fields_of(manifest)
        .iter()
        .filter_map(|f| {
            let key = f.get("key")?.as_str()?;
            let kind = f.get("type").and_then(|v| v.as_str()).unwrap_or("");
            if kind == "password" || is_private_key(key) {
                Some(key.to_string())
            } else {
                None
            }
        })
        .collect()
}

fn mask_config(config: &Value, secrets: &[String]) -> (Value, Value) {
    let mut out = config.clone();
    let mut secret_set = Map::new();
    if let Some(obj) = out.as_object_mut() {
        for key in secrets {
            let configured = config
                .get(key)
                .and_then(|v| v.as_str())
                .map(|s| !s.trim().is_empty())
                .unwrap_or(false);
            secret_set.insert(key.clone(), json!(configured));
            obj.insert(key.clone(), json!(""));
        }
    }
    (out, Value::Object(secret_set))
}

// ─── Themes ───
pub async fn admin_themes_list(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, false, &["admin", "editor"])?;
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
            item["hasSettings"] = json!(!admin_theme_settings(m).is_empty());
        } else {
            item["description"] = json!("");
            item["author"] = json!("");
            item["hasSettings"] = json!(false);
        }
        if let Some(raw) = item["config"].as_str()
            && let Ok(mut cfg) = serde_json::from_str::<Value>(raw)
            && let Some(obj) = cfg.as_object_mut()
        {
            if let Some(m) = &manifest {
                for key in secret_fields(m) {
                    obj.insert(key, json!(""));
                }
                item["config"] = json!(cfg.to_string());
            } else {
                // Never echo an undeclared theme's raw config when its manifest is broken.
                item["config"] = json!("{}");
            }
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
    require_role(&ctx, &headers, true, &["admin"])?;
    if !valid_theme_id(&theme_id) {
        return Err(err(400, "主题标识无效"));
    }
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
    if !valid_theme_id(&theme_id) {
        return Err(err(400, "主题标识无效"));
    }
    let dir = theme_dir(&ctx, &theme_id)?;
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
    std::fs::remove_dir_all(&dir).map_err(|e| err(500, e.to_string()))?;
    ctx.bump_render_version();
    Ok(ok(json!({"id": theme_id})))
}

pub async fn admin_theme_settings_get(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Path(theme_id): Path<String>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, false, &["admin", "editor"])?;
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
    let secrets = secret_fields(&manifest);
    let (masked, secret_set) = mask_config(&config, &secrets);
    let settings_url = manifest
        .get("settingsUrl")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    Ok(ok(json!({
        "theme": {"id": theme_id, "name": manifest.get("name").and_then(|v| v.as_str()).unwrap_or(&theme_id)},
        "schema": admin_theme_settings(&manifest),
        "values": masked,
        "secretSet": secret_set,
        "settingsUrl": settings_url,
    })))
}

pub async fn admin_theme_settings_put(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Path(theme_id): Path<String>,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, true, &["admin"])?;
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
    let clear_secrets: Vec<String> = body
        .get("_clearSecrets")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(String::from))
                .collect()
        })
        .unwrap_or_default();
    let mut input = body.as_object().cloned().unwrap_or_default();
    input.remove("_clearSecrets");
    let mut config = theme_config(Some(&manifest), &Value::Object(input));
    let secrets = secret_fields(&manifest);
    if let Some(cfg_obj) = config.as_object_mut() {
        for key in &secrets {
            let submitted = body
                .get(key)
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string())
                .unwrap_or_default();
            if clear_secrets.iter().any(|k| k == key) {
                cfg_obj.insert(key.clone(), json!(""));
            } else if submitted.is_empty() {
                let old = saved
                    .as_object()
                    .and_then(|m| m.get(key))
                    .cloned()
                    .unwrap_or_else(|| json!(""));
                cfg_obj.insert(key.clone(), old);
            }
        }
    }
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
    let (masked, secret_set) = mask_config(&merged_value, &secrets);
    Ok(ok(
        json!({"theme": theme_id, "values": masked, "secretSet": secret_set}),
    ))
}

pub async fn admin_themes_files(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Query(query): QueryMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, false, &["admin", "editor"])?;
    let theme = q(&query, "theme").unwrap_or("default");
    let dir = theme_dir(&ctx, theme)?;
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
    require_role(&ctx, &headers, false, &["admin", "editor"])?;
    let theme = q(&query, "theme").unwrap_or("default");
    let path = q(&query, "path").unwrap_or("");
    let dir = theme_dir(&ctx, theme)?;
    let full = safe_theme_file(&dir, path, true)?;
    let content = std::fs::read_to_string(full).map_err(|_| err(404, "文件不存在"))?;
    Ok(ok(json!({"path": path, "content": content})))
}

pub async fn admin_themes_file_put(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, true, &["admin"])?;
    let body = parse_body(&body)?;
    let theme = as_str(body.get("theme")).unwrap_or_default();
    let path = as_str(body.get("path")).unwrap_or_default();
    let content = as_str(body.get("content")).unwrap_or_default();
    let dir = theme_dir(&ctx, &theme)?;
    let full = safe_theme_file(&dir, &path, false)?;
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
        if !valid_theme_id(&theme_id) {
            skipped.push(json!({"id": theme_id, "reason": "主题标识无效"}));
            continue;
        }
        let Ok(dir) = theme_dir(&ctx, &theme_id) else {
            skipped.push(json!({"id": theme_id, "reason": "主题不存在"}));
            continue;
        };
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
        if let Err(e) = std::fs::remove_dir_all(&dir) {
            skipped.push(json!({"id": theme_id, "reason": format!("删除失败: {}", e)}));
            continue;
        }
        deleted.push(theme_id);
    }
    drop(conn);
    ctx.bump_render_version();
    Ok(ok(json!({"deleted": deleted, "skipped": skipped})))
}
