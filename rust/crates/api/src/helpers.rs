use axum::body::Bytes;
use axum::http::{HeaderMap, StatusCode};
use axum::response::Json;
use lill_core::auth::{Claims, verify_jwt};
use lill_core::db::AppCtx;
use serde_json::{Value, json};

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
    let claims = verify_jwt(&ctx.cfg.jwt_secret, token)?;
    let active: Option<String> = ctx
        .conn()
        .query_row("SELECT status FROM users WHERE id=?1", [&claims.id], |r| {
            r.get(0)
        })
        .ok();
    if active.as_deref() == Some("active") {
        Some(claims)
    } else {
        None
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
