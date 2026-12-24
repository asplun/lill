use crate::helpers::{
    as_str, attach_cookie, client_ip, err, note_failure, ok, ok_status, optional_auth, parse_body,
    rate_limited, require_auth, require_role, resolve_voter,
};
use axum::body::Bytes;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Json, Response};
use lill_core::db::AppCtx;
use lill_core::service;
use lill_core::util::{sql_now, uid};
use rusqlite::{OptionalExtension, params};
use serde_json::{Value, json};
use std::collections::HashMap;

type QueryMap = Query<HashMap<String, String>>;

fn q<'a>(query: &'a HashMap<String, String>, key: &str) -> Option<&'a str> {
    query.get(key).map(|s| s.as_str())
}

pub async fn list_moments(State(ctx): State<AppCtx>, Query(query): QueryMap) -> Json<Value> {
    let conn = ctx.conn();
    let page = q(&query, "page")
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(1);
    let page_size = q(&query, "pageSize")
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(20);
    let cat = q(&query, "cat").map(str::trim).filter(|s| !s.is_empty());
    let (items, meta) = if let Some(cat) = cat {
        service::public_moments_filtered(&conn, page, page_size, Some(cat))
    } else {
        service::public_moments(&conn, page, page_size)
    };
    ok(json!({"items": items, "meta": meta}))
}

pub async fn create_moment(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), (StatusCode, Json<Value>)> {
    let claims = require_role(&ctx, &headers, true, &["admin", "editor", "author"])?;
    let body = parse_body(&body)?;
    let content = as_str(body.get("content"))
        .unwrap_or_default()
        .trim()
        .to_string();
    if content.is_empty() {
        return Err(err(400, "说说内容不能为空"));
    }
    if content.chars().count() > 2000 {
        return Err(err(400, "说说内容不能超过2000字符"));
    }
    let location = as_str(body.get("location"))
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    if location
        .as_ref()
        .map(|s| s.chars().count() > 80)
        .unwrap_or(false)
    {
        return Err(err(400, "位置不能超过80字符"));
    }
    let mood = as_str(body.get("mood"))
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let cat = as_str(body.get("cat"))
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    if cat
        .as_ref()
        .map(|s| s.chars().count() > 80)
        .unwrap_or(false)
    {
        return Err(err(400, "分类标识不能超过80字符"));
    }
    let cat_val = cat.clone().unwrap_or_default();
    let mut images: Vec<String> = Vec::new();
    if let Some(arr) = body.get("images").and_then(|v| v.as_array()) {
        for item in arr {
            let Some(url) = item.as_str() else {
                continue;
            };
            let url = url.trim();
            if url.is_empty() {
                continue;
            }
            if url.chars().count() > 500
                || (!url.starts_with("http://")
                    && !url.starts_with("https://")
                    && !url.starts_with("/uploads/"))
            {
                return Err(err(400, "图片地址无效"));
            }
            images.push(url.to_string());
            if images.len() >= 9 {
                break;
            }
        }
    }
    let conn = ctx.conn();
    let author: String = conn
        .query_row(
            "SELECT COALESCE(nickname, username) FROM users WHERE id=?1",
            [&claims.id],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten()
        .unwrap_or_else(|| claims.username.clone());
    let id = uid();
    let now = sql_now();
    conn.execute(
        "INSERT INTO moments (id, content, images, location, mood, cat, visibility, status, author_id, likes, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,'public','published',?7,0,?8,?8)",
        params![id, content, serde_json::to_string(&images).unwrap_or_else(|_| "[]".into()), location, mood, cat_val, claims.id, now],
    ).map_err(|e| err(500, e.to_string()))?;
    drop(conn);
    ctx.bump_render_version();
    Ok(ok_status(
        json!({
            "id": id, "content": content, "images": images, "location": location, "mood": mood, "cat": cat,
            "author_id": claims.id, "author": author, "likes": 0, "comment_count": 0, "created_at": now, "updated_at": now,
        }),
        StatusCode::CREATED,
    ))
}

pub async fn delete_moment(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let claims = require_auth(&ctx, &headers, true)?;
    let conn = ctx.conn();
    let author_id: Option<String> = conn
        .query_row("SELECT author_id FROM moments WHERE id=?1", [&id], |r| {
            r.get(0)
        })
        .optional()
        .ok()
        .flatten();
    let Some(author_id) = author_id else {
        return Err(err(404, "说说不存在"));
    };
    if claims.role != "admin" && claims.role != "editor" && author_id != claims.id {
        return Err(err(403, "没有权限删除这条说说"));
    }
    conn.execute("DELETE FROM moments WHERE id=?1", [&id]).ok();
    conn.execute("DELETE FROM moment_comments WHERE moment_id=?1", [&id])
        .ok();
    drop(conn);
    ctx.bump_render_version();
    Ok(ok(json!({"id": id})))
}

pub async fn like_moment(
    State(ctx): State<AppCtx>,
    Path(id): Path<String>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Response, (StatusCode, Json<Value>)> {
    let rate_key = format!("like:{}", client_ip(&headers));
    let window = std::time::Duration::from_secs(300);
    if rate_limited(&rate_key, 120, window) {
        return Err(err(429, "操作过于频繁，请稍后再试"));
    }
    note_failure(&rate_key, window);
    let body = parse_body(&body).unwrap_or(json!({}));
    let unlike = as_str(body.get("action")).as_deref() == Some("unlike");
    let (voter, cookie) = resolve_voter(&ctx, &headers);
    let conn = ctx.conn();
    let exists: Option<i64> = conn
        .query_row(
            "SELECT likes FROM moments WHERE id=?1 AND status='published' AND visibility='public'",
            [&id],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten();
    if exists.is_none() {
        return Err(err(404, "说说不存在"));
    }
    let changed = if unlike {
        conn.execute(
            "DELETE FROM likes WHERE target_type='moment' AND target_id=?1 AND voter_key=?2",
            params![id, voter],
        )
        .unwrap_or(0)
    } else {
        conn.execute(
            "INSERT OR IGNORE INTO likes (target_type,target_id,voter_key) VALUES ('moment',?1,?2)",
            params![id, voter],
        )
        .unwrap_or(0)
    };
    if changed > 0 {
        let delta = if unlike { -1 } else { 1 };
        let _ = conn.execute(
            "UPDATE moments SET likes=MAX(COALESCE(likes,0)+?1,0), updated_at=?2 WHERE id=?3",
            params![delta, sql_now(), id],
        );
    }
    let likes: i64 = conn
        .query_row("SELECT likes FROM moments WHERE id=?1", [&id], |r| r.get(0))
        .unwrap_or(0);
    let liked = conn
        .query_row(
            "SELECT COUNT(*) FROM likes WHERE target_type='moment' AND target_id=?1 AND voter_key=?2",
            params![id, voter],
            |r| r.get::<_, i64>(0),
        )
        .unwrap_or(0)
        > 0;
    Ok(attach_cookie(
        ok(json!({"id": id, "likes": likes, "liked": liked, "action": if unlike {"unlike"} else {"like"}})).into_response(),
        cookie,
    ))
}

pub async fn list_moment_comments(
    State(ctx): State<AppCtx>,
    Path(id): Path<String>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let conn = ctx.conn();
    let exists: Option<String> = conn
        .query_row(
            "SELECT id FROM moments WHERE id=?1 AND status='published' AND visibility='public'",
            [&id],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten();
    if exists.is_none() {
        return Err(err(404, "说说不存在"));
    }
    let mut items = Vec::new();
    if let Ok(mut stmt) = conn.prepare("SELECT c.id,c.content,c.author_name,c.created_at,c.likes,u.nickname,u.avatar FROM moment_comments c LEFT JOIN users u ON u.id=c.user_id WHERE c.moment_id=?1 AND c.status='approved' ORDER BY c.created_at ASC, c.id ASC")
        && let Ok(rows) = stmt.query_map([&id], |r| Ok(json!({
            "id": r.get::<_, String>(0)?, "content": r.get::<_, String>(1)?,
            "author": r.get::<_, Option<String>>(5)?.or_else(|| r.get::<_, Option<String>>(2).ok().flatten()).unwrap_or_else(|| "匿名".into()),
            "author_name": r.get::<_, Option<String>>(2)?,
            "avatar": r.get::<_, Option<String>>(6)?,
            "created_at": r.get::<_, Option<String>>(3)?, "likes": r.get::<_, Option<i64>>(4)?.unwrap_or(0),
        }))) {
            for row in rows.flatten() { items.push(row); }
        }
    Ok(ok(json!({"items": items})))
}

pub async fn create_moment_comment(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Path(id): Path<String>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), (StatusCode, Json<Value>)> {
    let body = parse_body(&body)?;
    let content = as_str(body.get("content"))
        .unwrap_or_default()
        .trim()
        .to_string();
    if content.is_empty() {
        return Err(err(400, "评论内容不能为空"));
    }
    let user = optional_auth(&ctx, &headers);
    let conn = ctx.conn();
    let max_len = service::comment_max_length(&conn);
    if content.chars().count() > max_len {
        return Err(err(400, format!("评论内容不能超过{}字符", max_len)));
    }
    let exists: Option<String> = conn
        .query_row(
            "SELECT id FROM moments WHERE id=?1 AND status='published' AND visibility='public'",
            [&id],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten();
    if exists.is_none() {
        return Err(err(404, "说说不存在"));
    }
    let (author_name, author_email) = if let Some(u) = &user {
        let name: Option<String> = conn
            .query_row(
                "SELECT COALESCE(nickname,username) FROM users WHERE id=?1",
                [&u.id],
                |r| r.get(0),
            )
            .optional()
            .ok()
            .flatten();
        (name.unwrap_or_else(|| u.username.clone()), String::new())
    } else {
        let name = as_str(body.get("authorName"))
            .unwrap_or_default()
            .trim()
            .to_string();
        if name.is_empty() {
            return Err(err(400, "昵称不能为空"));
        }
        (name, as_str(body.get("authorEmail")).unwrap_or_default())
    };
    let can_edit = user
        .as_ref()
        .map(|u| ["admin", "editor"].contains(&u.role.as_str()))
        .unwrap_or(false);
    let status = if can_edit || !service::comment_moderation_on(&conn) {
        "approved"
    } else {
        "pending"
    };
    let cid = uid();
    let now = sql_now();
    conn.execute("INSERT INTO moment_comments (id, moment_id, content, status, user_id, author_name, author_email, likes, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,0,?8,?8)",
        params![cid, id, content, status, user.as_ref().map(|u| u.id.clone()), author_name, author_email, now]).map_err(|e| err(500, e.to_string()))?;
    drop(conn);
    ctx.bump_render_version();
    Ok(ok_status(
        json!({
            "id": cid, "moment_id": id, "content": content, "status": status, "pending": status != "approved",
            "author": author_name, "created_at": now
        }),
        StatusCode::CREATED,
    ))
}
