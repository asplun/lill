use super::*;

pub async fn login(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let body = parse_body(&body)?;
    let username = as_str(body.get("username"))
        .unwrap_or_default()
        .trim()
        .to_string();
    let password = as_str(body.get("password")).unwrap_or_default();
    if username.is_empty() || password.is_empty() {
        return Err(err(400, "用户名和密码不能为空"));
    }
    let rate_key = format!("login:{}:{}", client_ip(&headers), username.to_lowercase());
    let window = std::time::Duration::from_secs(300);
    if rate_limited(&rate_key, 10, window) {
        return Err(err(429, "登录尝试过于频繁，请稍后再试"));
    }
    let conn = ctx.conn();
    let user: Option<UserRow> = conn.query_row(
        "SELECT id, username, email, password, role, nickname, avatar, status FROM users WHERE (username=?1 OR email=?1) AND status='active'",
        [&username], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?, r.get(7)?)),
    ).optional().ok().flatten();
    let Some((id, uname, email, stored, role, nickname, avatar, _status)) = user else {
        note_failure(&rate_key, window);
        return Err(err(401, "用户名或密码错误"));
    };
    if !verify_password(&password, &stored) {
        note_failure(&rate_key, window);
        return Err(err(401, "用户名或密码错误"));
    }
    clear_failures(&rate_key);
    let token_version: i64 = conn
        .query_row(
            "SELECT COALESCE(token_version,0) FROM users WHERE id=?1",
            [&id],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let remember = body
        .get("rememberMe")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let csrf = generate_csrf();
    let ttl = if remember {
        30 * 24 * 3600 * 1000
    } else {
        2 * 3600 * 1000
    };
    let token = sign_jwt(
        &ctx.cfg.jwt_secret,
        &id,
        &uname,
        &role,
        &csrf,
        token_version,
        ttl,
    );
    Ok(Json(json!({ "code":0,"message":"ok","data": {
        "token": token, "csrfToken": csrf,
        "user": {"id": id, "username": uname, "nickname": nickname, "email": email, "role": role, "avatar": avatar}
    }})))
}

pub async fn me(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let claims = optional_auth(&ctx, &headers).ok_or_else(|| err(401, "未登录"))?;
    let conn = ctx.conn();
    let row = conn.query_row("SELECT id, username, nickname, email, avatar, bio, role FROM users WHERE id=?1", [&claims.id], |r| {
        Ok(json!({
            "id": r.get::<_, String>(0)?, "username": r.get::<_, String>(1)?, "nickname": r.get::<_, Option<String>>(2)?,
            "email": r.get::<_, String>(3)?, "avatar": r.get::<_, Option<String>>(4)?, "bio": r.get::<_, Option<String>>(5)?, "role": r.get::<_, String>(6)?,
        }))
    }).optional().ok().flatten().ok_or_else(|| err(401, "用户不存在"))?;
    Ok(ok(row))
}

pub async fn update_profile(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let claims = crate::helpers::require_auth(&ctx, &headers, true)?;
    let body = parse_body(&body)?;
    let mut password_changed = false;
    let mut new_token_version = 0i64;
    {
        let conn = ctx.conn();
        for key in ["nickname", "email", "avatar", "bio"] {
            if let Some(v) = body.get(key)
                && let Some(s) = as_str(Some(v))
            {
                conn.execute(
                    &format!("UPDATE users SET {} = ?1, updated_at=?2 WHERE id=?3", key),
                    params![s, sql_now(), claims.id],
                )
                .ok();
            }
        }
        if let Some(pw) = body
            .get("password")
            .and_then(|v| v.as_str())
            .filter(|p| !p.is_empty())
        {
            if pw.len() < 6 {
                return Err(err(400, "密码至少6位"));
            }
            conn.execute(
                "UPDATE users SET password=?1, token_version=COALESCE(token_version,0)+1, updated_at=?2 WHERE id=?3",
                params![hash_password(pw), sql_now(), claims.id],
            )
            .ok();
            password_changed = true;
            new_token_version = conn
                .query_row(
                    "SELECT COALESCE(token_version,0) FROM users WHERE id=?1",
                    [&claims.id],
                    |r| r.get(0),
                )
                .unwrap_or(0);
        }
    }
    let conn = ctx.conn();
    let mut user = conn
        .query_row(
            "SELECT id, username, nickname, email, avatar, bio, role FROM users WHERE id=?1",
            [&claims.id],
            |r| {
                Ok(json!({
                    "id": r.get::<_, String>(0)?, "username": r.get::<_, String>(1)?, "nickname": r.get::<_, Option<String>>(2)?,
                    "email": r.get::<_, String>(3)?, "avatar": r.get::<_, Option<String>>(4)?, "bio": r.get::<_, Option<String>>(5)?, "role": r.get::<_, String>(6)?,
                }))
            },
        )
        .optional()
        .ok()
        .flatten()
        .ok_or_else(|| err(401, "用户不存在"))?;
    if password_changed {
        let csrf = generate_csrf();
        let token = sign_jwt(
            &ctx.cfg.jwt_secret,
            &claims.id,
            &claims.username,
            &claims.role,
            &csrf,
            new_token_version,
            2 * 3600 * 1000,
        );
        user["token"] = json!(token);
        user["csrfToken"] = json!(csrf);
    }
    drop(conn);
    Ok(ok(user))
}

pub async fn register(
    State(ctx): State<AppCtx>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), (StatusCode, Json<Value>)> {
    let body = parse_body(&body)?;
    let allow = ctx.option("allow_register", "false");
    if allow != "true" {
        return Err(err(403, "注册未开放"));
    }
    let username = as_str(body.get("username"))
        .unwrap_or_default()
        .trim()
        .to_string();
    let password = as_str(body.get("password")).unwrap_or_default();
    let email = as_str(body.get("email"))
        .unwrap_or_default()
        .trim()
        .to_string();
    if username.is_empty() || password.is_empty() || email.is_empty() {
        return Err(err(400, "用户名、密码和邮箱不能为空"));
    }
    if password.len() < 6 {
        return Err(err(400, "密码至少6位"));
    }
    let conn = ctx.conn();
    let exists: Option<String> = conn
        .query_row(
            "SELECT id FROM users WHERE username=?1 OR email=?2",
            params![username, email],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten();
    if exists.is_some() {
        return Err(err(409, "用户名或邮箱已存在"));
    }
    let id = uid();
    conn.execute("INSERT INTO users (id, username, email, password, nickname, role) VALUES (?1,?2,?3,?4,?5,'subscriber')",
        params![id, username, email, hash_password(&password), username]).map_err(|e| err(500, e.to_string()))?;
    let csrf = generate_csrf();
    let token = sign_jwt(
        &ctx.cfg.jwt_secret,
        &id,
        &username,
        "subscriber",
        &csrf,
        0,
        7 * 24 * 3600 * 1000,
    );
    Ok(ok_status(
        json!({
            "token": token, "csrfToken": csrf,
            "user": {"id": id, "username": username, "nickname": username, "email": email, "role": "subscriber"}
        }),
        StatusCode::CREATED,
    ))
}
