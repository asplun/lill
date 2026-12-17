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
    if content.chars().count() > 2000 {
        return Err(err(400, "评论内容不能超过2000字符"));
    }
    let user = optional_auth(&ctx, &headers);
    let conn = ctx.conn();
    let post: Option<String> = conn
        .query_row(
            "SELECT id FROM posts WHERE id=?1 AND status='published' AND visibility='public'",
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

pub async fn comment_like(
    State(ctx): State<AppCtx>,
    Path(id): Path<String>,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let body = parse_body(&body)?;
    let unlike = as_str(body.get("action")).as_deref() == Some("unlike");
    let conn = ctx.conn();
    let likes: Option<i64> = conn
        .query_row(
            "SELECT likes FROM comments WHERE id=?1 AND status='approved'",
            [&id],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten();
    let Some(likes) = likes else {
        return Err(err(404, "评论不存在"));
    };
    let next = if unlike {
        (likes - 1).max(0)
    } else {
        likes + 1
    };
    conn.execute(
        "UPDATE comments SET likes=?1 WHERE id=?2",
        params![next, id],
    )
    .ok();
    Ok(ok(
        json!({"id": id, "likes": next, "action": if unlike {"unlike"} else {"like"}}),
    ))
}

pub async fn post_like(
    State(ctx): State<AppCtx>,
    Path(id): Path<String>,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let body = parse_body(&body)?;
    let unlike = as_str(body.get("action")).as_deref() == Some("unlike");
    let conn = ctx.conn();
    let likes: Option<i64> = conn
        .query_row(
            "SELECT likes FROM posts WHERE id=?1 AND status='published'",
            [&id],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten();
    let Some(likes) = likes else {
        return Err(err(404, "文章不存在"));
    };
    let next = if unlike {
        (likes - 1).max(0)
    } else {
        likes + 1
    };
    conn.execute("UPDATE posts SET likes=?1 WHERE id=?2", params![next, id])
        .ok();
    Ok(ok(
        json!({"id": id, "likes": next, "action": if unlike {"unlike"} else {"like"}}),
    ))
}

pub async fn comment_delete(
    State(ctx): State<AppCtx>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let _ = crate::helpers::require_auth(&ctx, &headers, true)?;
    let conn = ctx.conn();
    let row: Option<(String, String)> = conn
        .query_row("SELECT id, post_id FROM comments WHERE id=?1", [&id], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })
        .optional()
        .ok()
        .flatten();
    let Some((_, post_id)) = row else {
        return Err(err(404, "评论不存在"));
    };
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
