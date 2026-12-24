use super::*;

pub async fn admin_users_list(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Query(query): QueryMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, false, &["admin"])?;
    let conn = ctx.conn();
    let page = q(&query, "page")
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(1);
    let page_size = q(&query, "pageSize")
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(20);
    let offset = (page - 1) * page_size;
    let total: i64 = conn
        .query_row("SELECT COUNT(*) FROM users", [], |r| r.get(0))
        .unwrap_or(0);
    let mut items = Vec::new();
    if let Ok(mut stmt) = conn.prepare("SELECT u.id,u.username,u.nickname,u.email,u.avatar,u.bio,u.role,u.status,u.created_at,(SELECT COUNT(*) FROM posts WHERE author_id=u.id) AS post_count FROM users u ORDER BY u.created_at ASC LIMIT ?1 OFFSET ?2")
        && let Ok(rows) = stmt.query_map(params![page_size, offset], |r| Ok(json!({
            "id": r.get::<_, String>(0)?, "username": r.get::<_, String>(1)?, "nickname": r.get::<_, Option<String>>(2)?, "email": r.get::<_, String>(3)?,
            "avatar": r.get::<_, Option<String>>(4)?, "bio": r.get::<_, Option<String>>(5)?, "role": r.get::<_, String>(6)?, "status": r.get::<_, String>(7)?,
            "created_at": r.get::<_, Option<String>>(8)?, "post_count": r.get::<_, Option<i64>>(9)?.unwrap_or(0),
        }))) {
            for r in rows.flatten() { items.push(r); }
        }
    Ok(ok(
        json!({"items": items, "meta": page_meta(total, page, page_size, false)}),
    ))
}

// ─── Users CRUD ───
pub async fn admin_user_get(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, false, &["admin"])?;
    let conn = ctx.conn();
    let row = conn.query_row("SELECT id,username,nickname,email,avatar,bio,role,status,created_at FROM users WHERE id=?1", [&id], |r| Ok(json!({
        "id": r.get::<_, String>(0)?, "username": r.get::<_, String>(1)?, "nickname": r.get::<_, Option<String>>(2)?, "email": r.get::<_, String>(3)?,
        "avatar": r.get::<_, Option<String>>(4)?, "bio": r.get::<_, Option<String>>(5)?, "role": r.get::<_, String>(6)?, "status": r.get::<_, String>(7)?, "created_at": r.get::<_, Option<String>>(8)?,
    }))).optional().ok().flatten().ok_or_else(|| err(404, "用户不存在"))?;
    Ok(ok(row))
}

pub async fn admin_user_create(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, true, &["admin"])?;
    let body = parse_body(&body)?;
    let username = as_str(body.get("username"))
        .unwrap_or_default()
        .trim()
        .to_string();
    let email = as_str(body.get("email"))
        .unwrap_or_default()
        .trim()
        .to_string();
    let password = as_str(body.get("password")).unwrap_or_default();
    if username.is_empty() || email.is_empty() || password.len() < 6 {
        return Err(err(400, "用户名、邮箱必填，密码至少6位"));
    }
    let role = as_str(body.get("role")).unwrap_or_else(|| "subscriber".into());
    if !["admin", "editor", "author", "contributor", "subscriber"].contains(&role.as_str()) {
        return Err(err(400, "无效角色"));
    }
    let status = as_str(body.get("status")).unwrap_or_else(|| "active".into());
    let nickname = as_str(body.get("nickname")).unwrap_or_else(|| username.clone());
    let conn = ctx.conn();
    let clash: Option<String> = conn
        .query_row(
            "SELECT id FROM users WHERE username=?1 OR email=?2",
            params![username, email],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten();
    if clash.is_some() {
        return Err(err(409, "用户名或邮箱已存在"));
    }
    let id = uid();
    conn.execute("INSERT INTO users (id,username,email,password,nickname,role,status) VALUES (?1,?2,?3,?4,?5,?6,?7)",
        params![id, username, email, lill_core::auth::hash_password(&password), nickname, role, status]).map_err(|e| err(500, e.to_string()))?;
    drop(conn);
    Ok(ok_status(
        json!({"id": id, "username": username, "email": email, "nickname": nickname, "role": role, "status": status}),
        StatusCode::CREATED,
    ))
}

pub async fn admin_user_update(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Path(id): Path<String>,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let claims = require_role(&ctx, &headers, true, &["admin"])?;
    let body = parse_body(&body)?;
    let conn = ctx.conn();
    let exists: Option<String> = conn
        .query_row("SELECT id FROM users WHERE id=?1", [&id], |r| r.get(0))
        .optional()
        .ok()
        .flatten();
    if exists.is_none() {
        return Err(err(404, "用户不存在"));
    }
    for key in ["nickname", "email"] {
        if let Some(v) = body.get(key).and_then(|v| v.as_str()) {
            let _ = conn.execute(
                &format!("UPDATE users SET {}=?1, updated_at=?2 WHERE id=?3", key),
                params![v, sql_now(), id],
            );
        }
    }
    if let Some(role) = body.get("role").and_then(|v| v.as_str())
        && ["admin", "editor", "author", "contributor", "subscriber"].contains(&role)
    {
        if claims.id == id && role != "admin" {
            return Err(err(400, "不能取消自己的管理员角色"));
        }
        let _ = conn.execute("UPDATE users SET role=?1 WHERE id=?2", params![role, id]);
    }
    if let Some(status) = body.get("status").and_then(|v| v.as_str())
        && ["active", "banned"].contains(&status)
    {
        if claims.id == id && status != "active" {
            return Err(err(400, "不能禁用自己"));
        }
        let _ = conn.execute(
            "UPDATE users SET status=?1 WHERE id=?2",
            params![status, id],
        );
    }
    if let Some(pw) = body
        .get("password")
        .and_then(|v| v.as_str())
        .filter(|p| !p.is_empty())
    {
        if pw.len() < 6 {
            return Err(err(400, "密码至少6位"));
        }
        let _ = conn.execute(
            "UPDATE users SET password=?1, token_version=COALESCE(token_version,0)+1 WHERE id=?2",
            params![lill_core::auth::hash_password(pw), id],
        );
    }
    let row = conn.query_row("SELECT id,username,nickname,email,avatar,bio,role,status,created_at FROM users WHERE id=?1", [&id], |r| Ok(json!({
        "id": r.get::<_, String>(0)?, "username": r.get::<_, String>(1)?, "nickname": r.get::<_, Option<String>>(2)?, "email": r.get::<_, String>(3)?,
        "avatar": r.get::<_, Option<String>>(4)?, "bio": r.get::<_, Option<String>>(5)?, "role": r.get::<_, String>(6)?, "status": r.get::<_, String>(7)?, "created_at": r.get::<_, Option<String>>(8)?,
    }))).optional().ok().flatten().ok_or_else(|| err(404, "用户不存在"))?;
    Ok(ok(row))
}

pub async fn admin_user_delete(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let claims = require_role(&ctx, &headers, true, &["admin"])?;
    if claims.id == id {
        return Err(err(400, "不能删除当前登录用户"));
    }
    let conn = ctx.conn();
    let admin_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM users WHERE role='admin' AND status='active'",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let target_role: Option<String> = conn
        .query_row("SELECT role FROM users WHERE id=?1", [&id], |r| r.get(0))
        .optional()
        .ok()
        .flatten();
    if target_role.as_deref() == Some("admin") && admin_count <= 1 {
        return Err(err(400, "至少保留一个管理员"));
    }
    conn.execute("DELETE FROM users WHERE id=?1", [&id]).ok();
    Ok(ok(json!({"id": id})))
}

pub async fn admin_users_batch(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let claims = require_role(&ctx, &headers, true, &["admin"])?;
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
    let mut updated = 0;
    let mut skipped = Vec::new();
    for id in ids {
        if id == claims.id && action != "activate" {
            skipped.push(json!({"id": id, "reason": "不能操作当前登录用户"}));
            continue;
        }
        match action.as_str() {
            "activate" => {
                conn.execute("UPDATE users SET status='active' WHERE id=?1", [&id])
                    .ok();
                updated += 1;
            }
            "ban" => {
                conn.execute("UPDATE users SET status='banned' WHERE id=?1", [&id])
                    .ok();
                updated += 1;
            }
            "delete" => {
                conn.execute("DELETE FROM users WHERE id=?1", [&id]).ok();
                updated += 1;
            }
            _ => {}
        }
    }
    Ok(ok(json!({"updated": updated, "skipped": skipped})))
}
