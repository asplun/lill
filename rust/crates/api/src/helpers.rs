use axum::body::Bytes;
use axum::http::{HeaderMap, StatusCode};
use axum::response::{Json, Response};
use lill_core::auth::{Claims, verify_jwt};
use lill_core::db::AppCtx;
use rusqlite::OptionalExtension;
use serde_json::{Value, json};
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

struct RateBucket {
    started: Instant,
    failures: u32,
}

static FAILURES: LazyLock<Mutex<HashMap<String, RateBucket>>> = LazyLock::new(|| {
    Mutex::new(HashMap::new())
});

pub fn rate_limited(key: &str, max_failures: u32, window: Duration) -> bool {
    let Ok(map) = FAILURES.lock() else {
        return false;
    };
    match map.get(key) {
        Some(bucket) => bucket.started.elapsed() < window && bucket.failures >= max_failures,
        None => false,
    }
}

pub fn note_failure(key: &str, window: Duration) {
    if let Ok(mut map) = FAILURES.lock() {
        if map.len() > 10_000 {
            map.retain(|_, b| b.started.elapsed() < window);
        }
        let entry = map
            .entry(key.to_string())
            .or_insert(RateBucket { started: Instant::now(), failures: 0 });
        if entry.started.elapsed() >= window {
            *entry = RateBucket { started: Instant::now(), failures: 0 };
        }
        entry.failures = entry.failures.saturating_add(1);
    }
}

pub fn clear_failures(key: &str) {
    if let Ok(mut map) = FAILURES.lock() {
        map.remove(key);
    }
}

pub fn attach_cookie(mut resp: Response, cookie: Option<String>) -> Response {
    if let Some(cookie) = cookie
        && let Ok(value) = cookie.parse()
    {
        resp.headers_mut().append("set-cookie", value);
    }
    resp
}

fn voter_signature(secret: &str, id: &str) -> String {
    use sha2::{Digest, Sha256};
    hex::encode(Sha256::digest(
        format!("lill-voter:{}:{}", secret, id).as_bytes(),
    ))
}

/// Return a stable identity for like de-duplication. Logged-in users use their
/// account id; guests get a signed, HttpOnly cookie so they cannot trivially
/// toggle the same vote by changing a plain cookie value.
pub fn resolve_voter(ctx: &AppCtx, headers: &HeaderMap) -> (String, Option<String>) {
    if let Some(claims) = optional_auth(ctx, headers) {
        return (format!("user:{}", claims.id), None);
    }
    if let Some(cookie_header) = header(headers, "cookie") {
        for part in cookie_header.split(';') {
            if let Some((key, value)) = part.trim().split_once('=')
                && key.trim() == "lill_voter"
            {
                if let Some((id, sig)) = value.trim().split_once('.') {
                    let expected = voter_signature(&ctx.cfg.jwt_secret, id);
                    if expected.len() == sig.len()
                        && expected
                            .bytes()
                            .zip(sig.bytes())
                            .fold(0u8, |acc, (a, b)| acc | (a ^ b))
                            == 0
                    {
                        return (format!("guest:{}", id), None);
                    }
                }
                break;
            }
        }
    }
    let id = uuid::Uuid::new_v4().to_string();
    let sig = voter_signature(&ctx.cfg.jwt_secret, &id);
    let cookie = format!(
        "lill_voter={}.{}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000",
        id, sig
    );
    (format!("guest:{}", id), Some(cookie))
}

pub fn client_ip(headers: &HeaderMap) -> String {
    header(headers, "x-real-ip")
        .or_else(|| header(headers, "x-forwarded-for").and_then(|v| v.split(',').next()))
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| "unknown".into())
}

pub type ApiError = (StatusCode, Json<Value>);

pub fn ok(data: Value) -> Json<Value> {
    Json(json!({ "code": 0, "message": "ok", "data": data }))
}

pub fn ok_status(data: Value, status: StatusCode) -> (StatusCode, Json<Value>) {
    (
        status,
        Json(json!({ "code": 0, "message": "ok", "data": data })),
    )
}

pub fn err(status: u16, message: impl Into<String>) -> ApiError {
    (
        StatusCode::from_u16(status).unwrap_or(StatusCode::BAD_REQUEST),
        Json(json!({ "code": 1, "message": message.into(), "data": null })),
    )
}

pub fn parse_body(body: &Bytes) -> Result<Value, ApiError> {
    if body.is_empty() {
        return Ok(json!({}));
    }
    serde_json::from_slice(body).map_err(|_| err(400, "请求体不是有效 JSON"))
}

pub fn header<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    headers.get(name).and_then(|v| v.to_str().ok())
}

pub fn bearer_token(headers: &HeaderMap) -> Option<&str> {
    header(headers, "authorization").and_then(|v| v.strip_prefix("Bearer ").map(|s| s.trim()))
}

pub fn optional_auth(ctx: &AppCtx, headers: &HeaderMap) -> Option<Claims> {
    let token = bearer_token(headers)?;
    let mut claims = verify_jwt(&ctx.cfg.jwt_secret, token)?;
    // Always read the live account state so role/status changes take effect
    // immediately instead of waiting for the JWT to expire.
    let row: Option<(String, String, String, i64)> = ctx
        .conn()
        .query_row(
            "SELECT status, role, username, COALESCE(token_version,0) FROM users WHERE id=?1",
            [&claims.id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .optional()
        .ok()
        .flatten();
    match row {
        Some((status, role, username, ver)) if status == "active" && ver == claims.ver => {
            claims.role = role;
            claims.username = username;
            Some(claims)
        }
        _ => None,
    }
}

pub fn require_auth(ctx: &AppCtx, headers: &HeaderMap, write: bool) -> Result<Claims, ApiError> {
    let claims = optional_auth(ctx, headers).ok_or_else(|| err(401, "未登录或登录已过期"))?;
    if write {
        let csrf = header(headers, "x-csrf-token").unwrap_or("");
        if csrf.is_empty() || csrf != claims.csrf {
            return Err(err(403, "CSRF 校验失败"));
        }
    }
    Ok(claims)
}

pub fn require_role(
    ctx: &AppCtx,
    headers: &HeaderMap,
    write: bool,
    roles: &[&str],
) -> Result<Claims, ApiError> {
    let claims = require_auth(ctx, headers, write)?;
    if !roles.contains(&claims.role.as_str()) {
        return Err(err(403, "没有权限执行该操作"));
    }
    Ok(claims)
}

pub fn as_bool(v: Option<&Value>, default: bool) -> bool {
    match v {
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_i64().map(|n| n != 0).unwrap_or(default),
        Some(Value::String(s)) => matches!(
            s.trim().to_lowercase().as_str(),
            "true" | "1" | "on" | "yes"
        ),
        _ => default,
    }
}

pub fn as_str(v: Option<&Value>) -> Option<String> {
    match v {
        Some(Value::String(s)) => Some(s.clone()),
        Some(Value::Number(n)) => Some(n.to_string()),
        Some(Value::Bool(b)) => Some(b.to_string()),
        _ => None,
    }
}

pub async fn not_implemented() -> ApiError {
    err(501, "该接口尚未迁移到 Rust 版")
}
