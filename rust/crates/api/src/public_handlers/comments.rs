use super::*;

pub async fn comments_get(
    State(ctx): State<AppCtx>,
    Query(query): QueryMap,
    headers: HeaderMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let post_id = q(&query, "postId").ok_or_else(|| err(400, "缺少 postId"))?;
    let conn = ctx.conn();
    let exists: Option<String> = conn.query_row(&format!("SELECT p.id FROM posts p WHERE p.id=?1 AND {}", "p.status='published' AND p.visibility='public' AND (p.password IS NULL OR p.password='')"), [post_id], |r| r.get(0)).optional().ok().flatten();
    if exists.is_none() {
        return Err(err(404, "文章不存在"));
    }
    let page = q(&query, "page").and_then(|v| v.parse().ok());
    let page_size = q(&query, "pageSize").and_then(|v| v.parse().ok());
    let sort = q(&query, "sort").or_else(|| q(&query, "commentSort"));
    let data = service::read_comments(&conn, post_id, page, page_size, sort);
    let _ = headers;
    Ok(ok(data))
}

pub async fn comments_create(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), (StatusCode, Json<Value>)> {
    let body = parse_body(&body)?;
    let post_id = as_str(body.get("postId")).unwrap_or_default();
    let content = as_str(body.get("content"))
        .unwrap_or_default()
        .trim()
        .to_string();
    if post_id.is_empty() {
        return Err(err(400, "文章ID不能为空"));
    }
    if content.is_empty() {
        return Err(err(400, "评论内容不能为空"));
    }
    let user = optional_auth(&ctx, &headers);
    let conn = ctx.conn();
    let max_len = service::comment_max_length(&conn);
    if content.chars().count() > max_len {
        return Err(err(400, format!("评论内容不能超过{}字符", max_len)));
    }
    let post: Option<String> = conn
        .query_row(
            "SELECT id FROM posts WHERE id=?1 AND status='published' AND visibility='public' AND (password IS NULL OR password='')",
            [&post_id],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten();
    if post.is_none() {
        return Err(err(404, "文章不存在"));
    }
    if !service::comments_allowed(&conn, &post_id) {
        return Err(err(400, "评论已关闭"));
    }
    let (author_name, author_email, author_url) = if let Some(u) = &user {
        let name: Option<String> = conn
            .query_row(
                "SELECT COALESCE(nickname, username) FROM users WHERE id=?1",
                [&u.id],
                |r| r.get(0),
            )
            .optional()
            .ok()
            .flatten();
        (
            name.unwrap_or_else(|| u.username.clone()),
            String::new(),
            String::new(),
        )
    } else {
        let name = as_str(body.get("authorName"))
            .unwrap_or_default()
            .trim()
            .to_string();
        if name.is_empty() {
            return Err(err(400, "昵称不能为空"));
        }
        let email = as_str(body.get("authorEmail")).unwrap_or_default();
        let url = as_str(body.get("authorUrl")).unwrap_or_default();
        (name, email, url)
    };
    let mut parent_id: Option<String> = None;
    if let Some(pid) = as_str(body.get("parentId")).filter(|s| !s.is_empty()) {
        let parent: Option<(String, Option<String>)> = conn
            .query_row(
                "SELECT id, parent_id FROM comments WHERE id=?1 AND post_id=?2",
                params![pid, post_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .ok()
            .flatten();
        if parent.is_none() {
            return Err(err(400, "要回复的评论不存在"));
        }
        parent_id = parent.map(|(id, p)| p.unwrap_or(id));
    }
    let moderation = service::comment_moderation_on(&conn);
    let can_edit = user
        .as_ref()
        .map(|u| ["admin", "editor"].contains(&u.role.as_str()))
        .unwrap_or(false);
    let status = if can_edit || !moderation {
        "approved"
    } else {
        "pending"
    };
    let id = uid();
    conn.execute("INSERT INTO comments (id, content, post_id, parent_id, user_id, author_name, author_email, author_url, user_agent, ip, status, likes) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,'',?10,0)",
        params![id, content, post_id, parent_id, user.as_ref().map(|u| u.id.clone()), author_name, author_email, author_url, header(&headers, "user-agent").unwrap_or(""), status])
        .map_err(|e| err(500, e.to_string()))?;
    if status == "approved" {
        let _ = conn.execute(
            "UPDATE posts SET comment_count = COALESCE(comment_count,0)+1 WHERE id=?1",
            [&post_id],
        );
    }
    drop(conn);
    ctx.bump_render_version();
    Ok(ok_status(
        json!({
            "id": id, "status": status, "pending": status != "approved",
            "comment": {"id": id, "content": content, "status": status, "post_id": post_id, "parent_id": parent_id, "author": author_name, "author_name": author_name, "created_at": sql_now(), "likes": 0}
        }),
        StatusCode::CREATED,
    ))
}

fn like_rate_ok(headers: &HeaderMap) -> bool {
    let key = format!("like:{}", client_ip(headers));
    let window = std::time::Duration::from_secs(300);
    if rate_limited(&key, 120, window) {
        return false;
    }
    note_failure(&key, window);
    true
}

pub async fn comment_like(
    State(ctx): State<AppCtx>,
    Path(id): Path<String>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Response, (StatusCode, Json<Value>)> {
    if !like_rate_ok(&headers) {
        return Err(err(429, "操作过于频繁，请稍后再试"));
    }
    let body = parse_body(&body)?;
    let unlike = as_str(body.get("action")).as_deref() == Some("unlike");
    let (voter, cookie) = resolve_voter(&ctx, &headers);
    let conn = ctx.conn();
    let exists: Option<i64> = conn
        .query_row(
            "SELECT c.likes FROM comments c JOIN posts p ON p.id=c.post_id WHERE c.id=?1 AND c.status='approved' AND p.status='published' AND p.visibility='public' AND (p.password IS NULL OR p.password='')",
            [&id],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten();
    if exists.is_none() {
        return Err(err(404, "评论不存在"));
    }
    let changed = if unlike {
        conn.execute(
            "DELETE FROM likes WHERE target_type='comment' AND target_id=?1 AND voter_key=?2",
            params![id, voter],
        )
        .unwrap_or(0)
    } else {
        conn.execute(
            "INSERT OR IGNORE INTO likes (target_type,target_id,voter_key) VALUES ('comment',?1,?2)",
            params![id, voter],
        )
        .unwrap_or(0)
    };
    if changed > 0 {
        let delta = if unlike { -1 } else { 1 };
        let _ = conn.execute(
            "UPDATE comments SET likes=MAX(COALESCE(likes,0)+?1,0) WHERE id=?2",
            params![delta, id],
        );
    }
    let likes: i64 = conn
        .query_row("SELECT likes FROM comments WHERE id=?1", [&id], |r| r.get(0))
        .unwrap_or(0);
    let liked = conn
        .query_row(
            "SELECT COUNT(*) FROM likes WHERE target_type='comment' AND target_id=?1 AND voter_key=?2",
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

pub async fn post_like(
    State(ctx): State<AppCtx>,
    Path(id): Path<String>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Response, (StatusCode, Json<Value>)> {
    if !like_rate_ok(&headers) {
        return Err(err(429, "操作过于频繁，请稍后再试"));
    }
    let body = parse_body(&body)?;
    let unlike = as_str(body.get("action")).as_deref() == Some("unlike");
    let (voter, cookie) = resolve_voter(&ctx, &headers);
    let conn = ctx.conn();
    let exists: Option<i64> = conn
        .query_row(
            "SELECT likes FROM posts WHERE id=?1 AND status='published' AND visibility='public' AND (password IS NULL OR password='')",
            [&id],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten();
    if exists.is_none() {
        return Err(err(404, "文章不存在"));
    }
    let changed = if unlike {
        conn.execute(
            "DELETE FROM likes WHERE target_type='post' AND target_id=?1 AND voter_key=?2",
            params![id, voter],
        )
        .unwrap_or(0)
    } else {
        conn.execute(
            "INSERT OR IGNORE INTO likes (target_type,target_id,voter_key) VALUES ('post',?1,?2)",
            params![id, voter],
        )
        .unwrap_or(0)
    };
    if changed > 0 {
        let delta = if unlike { -1 } else { 1 };
        let _ = conn.execute(
            "UPDATE posts SET likes=MAX(COALESCE(likes,0)+?1,0) WHERE id=?2",
            params![delta, id],
        );
    }
    let likes: i64 = conn
        .query_row("SELECT likes FROM posts WHERE id=?1", [&id], |r| r.get(0))
        .unwrap_or(0);
    let liked = conn
        .query_row(
            "SELECT COUNT(*) FROM likes WHERE target_type='post' AND target_id=?1 AND voter_key=?2",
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

pub async fn comment_delete(
    State(ctx): State<AppCtx>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let claims = crate::helpers::require_auth(&ctx, &headers, true)?;
    let conn = ctx.conn();
    let row: Option<(String, String, Option<String>)> = conn
        .query_row(
            "SELECT id, post_id, user_id FROM comments WHERE id=?1",
            [&id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()
        .ok()
        .flatten();
    let Some((_, post_id, owner_id)) = row else {
        return Err(err(404, "评论不存在"));
    };
    let can_delete = ["admin", "editor"].contains(&claims.role.as_str())
        || owner_id.as_deref() == Some(claims.id.as_str());
    if !can_delete {
        return Err(err(403, "没有权限删除该评论"));
    }
    let removed = conn
        .execute("DELETE FROM comments WHERE id=?1 OR parent_id=?1", [&id])
        .unwrap_or(0);
    let total: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM comments WHERE post_id=?1 AND status='approved'",
            [&post_id],
            |r| r.get(0),
        )
        .unwrap_or(0);
    drop(conn);
    ctx.bump_render_version();
    Ok(ok(json!({"id": id, "removed": removed, "total": total})))
}
