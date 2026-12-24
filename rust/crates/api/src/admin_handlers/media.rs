use super::*;

use base64::Engine as _;

fn allowed_media_ext(name: &str) -> Option<String> {
    let ext = std::path::Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())?;
    const ALLOWED: &[&str] = &[
        "jpg", "jpeg", "png", "gif", "webp", "avif", "bmp", "ico", "pdf", "zip", "mp3", "mp4",
        "webm", "ogg", "wav", "m4a", "txt", "md", "woff", "woff2", "ttf", "otf",
    ];
    ALLOWED.contains(&ext.as_str()).then_some(ext)
}

fn can_edit_media(claims: &Claims, uploader_id: Option<&str>) -> bool {
    ["admin", "editor"].contains(&claims.role.as_str())
        || uploader_id == Some(claims.id.as_str())
}

// ─── Media (JSON base64 upload, matches admin SPA) ───
fn media_item(row: &rusqlite::Row) -> rusqlite::Result<Value> {
    Ok(json!({
        "id": row.get::<_, String>("id")?, "name": row.get::<_, String>("name")?, "path": row.get::<_, String>("path")?, "url": row.get::<_, String>("url")?,
        "mime_type": row.get::<_, String>("mime_type")?, "size": row.get::<_, Option<i64>>("size")?.unwrap_or(0),
        "width": row.get::<_, Option<i64>>("width")?, "height": row.get::<_, Option<i64>>("height")?,
        "alt": row.get::<_, Option<String>>("alt")?, "slug": row.get::<_, Option<String>>("slug")?,
        "description": row.get::<_, Option<String>>("description")?, "post_id": row.get::<_, Option<String>>("post_id")?,
        "uploader_id": row.get::<_, Option<String>>("uploader_id")?, "thumbnail_url": row.get::<_, Option<String>>("thumbnail_url")?,
        "created_at": row.get::<_, Option<String>>("created_at")?,
    }))
}

pub async fn admin_media_list(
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
        .unwrap_or(48)
        .min(200);
    let offset = (page - 1) * page_size;
    let total: i64 = conn
        .query_row("SELECT COUNT(*) FROM media", [], |r| r.get(0))
        .unwrap_or(0);
    let mut items = Vec::new();
    if let Ok(mut stmt) =
        conn.prepare("SELECT * FROM media ORDER BY created_at DESC, rowid DESC LIMIT ?1 OFFSET ?2")
        && let Ok(rows) = stmt.query_map(params![page_size, offset], media_item)
    {
        for r in rows.flatten() {
            items.push(r);
        }
    }
    Ok(ok(
        json!({"items": items, "meta": page_meta(total, page, page_size, false)}),
    ))
}

pub async fn admin_media_get(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(
        &ctx,
        &headers,
        false,
        &["admin", "editor", "author", "contributor"],
    )?;
    let conn = ctx.conn();
    let item = conn
        .query_row("SELECT * FROM media WHERE id=?1", [&id], media_item)
        .optional()
        .ok()
        .flatten()
        .ok_or_else(|| err(404, "附件不存在"))?;
    Ok(ok(item))
}

pub async fn admin_media_upload(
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
    let name = as_str(body.get("name"))
        .unwrap_or_else(|| "upload.bin".into())
        .trim()
        .to_string();
    let data_b64 = as_str(body.get("data")).ok_or_else(|| err(400, "缺少文件数据"))?;
    let data_b64 = data_b64
        .split_once(',')
        .map(|(_, b)| b)
        .unwrap_or(&data_b64);
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data_b64)
        .map_err(|_| err(400, "文件数据不是有效 Base64"))?;
    if bytes.len() > 20 * 1024 * 1024 {
        return Err(err(413, "文件过大"));
    }
    let ext = allowed_media_ext(&name).ok_or_else(|| err(400, "不支持上传该类型的文件"))?;
    let file_name = format!("{}.{}", uid(), ext);
    let mime = mime_guess::from_path(&file_name)
        .first_or_octet_stream()
        .to_string();
    let target = ctx.cfg.upload_dir.join(&file_name);
    std::fs::write(&target, &bytes).map_err(|e| err(500, e.to_string()))?;
    let url = format!("/uploads/{}", file_name);
    let id = uid();
    let slug = slugify(
        std::path::Path::new(&name)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or(&name),
    );
    let conn = ctx.conn();
    conn.execute("INSERT INTO media (id,name,path,url,mime_type,size,slug,uploader_id) VALUES (?1,?2,?3,?4,?5,?6,?7,?8)",
        params![id, name, file_name, url, mime, bytes.len() as i64, slug, claims.id]).map_err(|e| err(500, e.to_string()))?;
    let item = conn
        .query_row("SELECT * FROM media WHERE id=?1", [&id], media_item)
        .map_err(|e| err(500, e.to_string()))?;
    Ok(ok_status(item, StatusCode::CREATED))
}

pub async fn admin_media_update(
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
    let exists: Option<(String, Option<String>)> = conn
        .query_row(
            "SELECT id, uploader_id FROM media WHERE id=?1",
            [&id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .ok()
        .flatten();
    let Some((_, uploader_id)) = exists else {
        return Err(err(404, "附件不存在"));
    };
    if !can_edit_media(&claims, uploader_id.as_deref()) {
        return Err(err(403, "没有权限修改该附件"));
    }
    for key in ["name", "slug", "alt", "description"] {
        if let Some(v) = body.get(key).and_then(|v| v.as_str()) {
            let _ = conn.execute(
                &format!("UPDATE media SET {}=?1 WHERE id=?2", key),
                params![v, id],
            );
        }
    }
    let item = conn
        .query_row("SELECT * FROM media WHERE id=?1", [&id], media_item)
        .map_err(|e| err(500, e.to_string()))?;
    Ok(ok(item))
}

pub async fn admin_media_delete(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, true, &["admin", "editor"])?;
    let conn = ctx.conn();
    let path: Option<String> = conn
        .query_row("SELECT path FROM media WHERE id=?1", [&id], |r| r.get(0))
        .optional()
        .ok()
        .flatten();
    if let Some(p) = path {
        let _ = std::fs::remove_file(ctx.cfg.upload_dir.join(p));
    }
    conn.execute("DELETE FROM media WHERE id=?1", [&id]).ok();
    Ok(ok(json!({"id": id})))
}

pub async fn admin_media_batch(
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
        if action == "delete" {
            if let Ok(Some(p)) = conn
                .query_row("SELECT path FROM media WHERE id=?1", [id], |r| {
                    r.get::<_, String>(0)
                })
                .optional()
            {
                let _ = std::fs::remove_file(ctx.cfg.upload_dir.join(p));
            }
            conn.execute("DELETE FROM media WHERE id=?1", [id]).ok();
        } else if action == "alt"
            && let Some(alt) = as_str(body.get("alt"))
        {
            let _ = conn.execute("UPDATE media SET alt=?1 WHERE id=?2", params![alt, id]);
        }
    }
    Ok(ok(json!({"updated": ids.len()})))
}

pub async fn admin_media_replace(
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
    let data_b64 = as_str(body.get("data")).ok_or_else(|| err(400, "缺少文件数据"))?;
    let data_b64 = data_b64
        .split_once(',')
        .map(|(_, b)| b)
        .unwrap_or(&data_b64);
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data_b64)
        .map_err(|_| err(400, "文件数据不是有效 Base64"))?;
    if bytes.len() > 20 * 1024 * 1024 {
        return Err(err(413, "文件过大"));
    }
    let conn = ctx.conn();
    let (path, name_old, uploader_id): (String, String, Option<String>) = conn
        .query_row(
            "SELECT path, name, uploader_id FROM media WHERE id=?1",
            [&id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()
        .ok()
        .flatten()
        .ok_or_else(|| err(404, "附件不存在"))?;
    if !can_edit_media(&claims, uploader_id.as_deref()) {
        return Err(err(403, "没有权限修改该附件"));
    }
    if allowed_media_ext(&path).is_none() {
        return Err(err(400, "不允许替换该类型的附件"));
    }
    let name = as_str(body.get("name")).unwrap_or(name_old);
    std::fs::write(ctx.cfg.upload_dir.join(&path), &bytes)
        .map_err(|e| err(500, e.to_string()))?;
    conn.execute(
        "UPDATE media SET name=?1, size=?2 WHERE id=?3",
        params![name, bytes.len() as i64, id],
    )
    .ok();
    let item = conn
        .query_row("SELECT * FROM media WHERE id=?1", [&id], media_item)
        .map_err(|e| err(500, e.to_string()))?;
    Ok(ok(item))
}
