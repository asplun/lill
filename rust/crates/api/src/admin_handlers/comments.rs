use super::*;

// ─── Comments admin ───
pub async fn admin_comments_list(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Query(query): QueryMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, false, &["admin", "editor"])?;
    let conn = ctx.conn();
    let page = q(&query, "page")
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(1);
    let page_size = q(&query, "pageSize")
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(20)
        .min(100);
    let offset = (page - 1) * page_size;
    let mut where_sql = String::from("WHERE 1=1");
    let mut args: Vec<String> = Vec::new();
    if let Some(status) = q(&query, "status").filter(|s| !s.is_empty()) {
        where_sql.push_str(&format!(" AND c.status=?{}", args.len() + 1));
        args.push(status.to_string());
    }
    if let Some(post) = q(&query, "postId").filter(|s| !s.is_empty()) {
        where_sql.push_str(&format!(" AND c.post_id=?{}", args.len() + 1));
        args.push(post.to_string());
    }
    if let Some(kw) = q(&query, "keyword").filter(|s| !s.trim().is_empty()) {
        let like = format!("%{}%", kw.trim());
        let n = args.len() + 1;
        where_sql.push_str(&format!(
            " AND (c.content LIKE ?{n} OR c.author_name LIKE ?{n} OR c.author_email LIKE ?{n})",
            n = n
        ));
        args.push(like);
    }
    let total: i64 = {
        let sql = format!("SELECT COUNT(*) FROM comments c {}", where_sql);
        let refs: Vec<&dyn rusqlite::ToSql> =
            args.iter().map(|s| s as &dyn rusqlite::ToSql).collect();
        conn.query_row(&sql, refs.as_slice(), |r| r.get(0))
            .unwrap_or(0)
    };
    let sql = format!(
        "SELECT c.*, p.title AS post_title, u.username FROM comments c LEFT JOIN posts p ON p.id=c.post_id LEFT JOIN users u ON u.id=c.user_id {} ORDER BY c.created_at DESC, c.id DESC LIMIT ? OFFSET ?",
        where_sql
    );
    let mut items = Vec::new();
    let mut sql_args: Vec<&dyn rusqlite::ToSql> =
        args.iter().map(|s| s as &dyn rusqlite::ToSql).collect();
    sql_args.push(&page_size);
    sql_args.push(&offset);
    if let Ok(mut stmt) = conn.prepare(&sql)
        && let Ok(rows) = stmt.query_map(sql_args.as_slice(), |r| Ok(json!({
            "id": r.get::<_, String>("id")?, "content": r.get::<_, String>("content")?, "status": r.get::<_, Option<String>>("status")?,
            "post_id": r.get::<_, String>("post_id")?, "parent_id": r.get::<_, Option<String>>("parent_id")?,
            "author_name": r.get::<_, Option<String>>("author_name")?, "author_email": r.get::<_, Option<String>>("author_email")?,
            "author_url": r.get::<_, Option<String>>("author_url")?, "created_at": r.get::<_, Option<String>>("created_at")?,
            "likes": r.get::<_, Option<i64>>("likes")?.unwrap_or(0), "post_title": r.get::<_, Option<String>>("post_title")?,
            "username": r.get::<_, Option<String>>("username")?,
        }))) {
            for r in rows.flatten() { items.push(r); }
        }
    Ok(ok(
        json!({"items": items, "meta": page_meta(total, page, page_size, false)}),
    ))
}

pub async fn admin_comments_recent(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, false, &["admin", "editor"])?;
    let conn = ctx.conn();
    let mut items = Vec::new();
    if let Ok(mut stmt) = conn.prepare("SELECT c.id, c.content, c.status, c.created_at, p.title AS post_title, c.author_name FROM comments c LEFT JOIN posts p ON p.id=c.post_id ORDER BY c.created_at DESC LIMIT 5")
        && let Ok(rows) = stmt.query_map([], |r| Ok(json!({"id": r.get::<_, String>(0)?, "content": r.get::<_, String>(1)?, "status": r.get::<_, Option<String>>(2)?, "created_at": r.get::<_, Option<String>>(3)?, "post_title": r.get::<_, Option<String>>(4)?, "author_name": r.get::<_, Option<String>>(5)?}))) {
            for r in rows.flatten() { items.push(r); }
        }
    Ok(ok(json!(items)))
}

pub async fn admin_comment_status(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Path(id): Path<String>,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, true, &["admin", "editor"])?;
    let body = parse_body(&body)?;
    let status = as_str(body.get("status")).unwrap_or_default();
    if !["approved", "pending", "spam", "trash"].contains(&status.as_str()) {
        return Err(err(400, "无效状态"));
    }
    let conn = ctx.conn();
    conn.execute(
        "UPDATE comments SET status=?1 WHERE id=?2",
        params![status, id],
    )
    .ok();
    if let Some(post_id) = conn
        .query_row("SELECT post_id FROM comments WHERE id=?1", [&id], |r| {
            r.get::<_, String>(0)
        })
        .optional()
        .ok()
        .flatten()
    {
        let _ = conn.execute("UPDATE posts SET comment_count=(SELECT COUNT(*) FROM comments WHERE post_id=?1 AND status='approved') WHERE id=?1", [&post_id]);
    }
    drop(conn);
    ctx.bump_render_version();
    Ok(ok(json!({"id": id, "status": status})))
}

pub async fn admin_comment_delete(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, true, &["admin", "editor"])?;
    let conn = ctx.conn();
    let post_id: Option<String> = conn
        .query_row("SELECT post_id FROM comments WHERE id=?1", [&id], |r| {
            r.get(0)
        })
        .optional()
        .ok()
        .flatten();
    conn.execute("DELETE FROM comments WHERE id=?1 OR parent_id=?1", [&id])
        .ok();
    if let Some(pid) = post_id {
        let _ = conn.execute("UPDATE posts SET comment_count=(SELECT COUNT(*) FROM comments WHERE post_id=?1 AND status='approved') WHERE id=?1", [&pid]);
    }
    drop(conn);
    ctx.bump_render_version();
    Ok(ok(json!({"id": id})))
}

pub async fn admin_comment_update(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Path(id): Path<String>,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, true, &["admin", "editor"])?;
    let body = parse_body(&body)?;
    let content = as_str(body.get("content")).unwrap_or_default();
    if content.trim().is_empty() {
        return Err(err(400, "评论内容不能为空"));
    }
    let conn = ctx.conn();
    conn.execute(
        "UPDATE comments SET content=?1 WHERE id=?2",
        params![content, id],
    )
    .ok();
    drop(conn);
    ctx.bump_render_version();
    Ok(ok(json!({"id": id})))
}

pub async fn admin_comment_reply(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    Path(id): Path<String>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), (StatusCode, Json<Value>)> {
    let claims = require_role(&ctx, &headers, true, &["admin", "editor"])?;
    let body = parse_body(&body)?;
    let content = as_str(body.get("content"))
        .unwrap_or_default()
        .trim()
        .to_string();
    if content.is_empty() {
        return Err(err(400, "回复内容不能为空"));
    }
    let conn = ctx.conn();
    let parent: Option<(String, Option<String>)> = conn
        .query_row(
            "SELECT post_id, parent_id FROM comments WHERE id=?1",
            [&id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .ok()
        .flatten();
    let Some((post_id, parent_id)) = parent else {
        return Err(err(404, "评论不存在"));
    };
    let new_id = uid();
    let author: String = conn
        .query_row(
            "SELECT COALESCE(nickname,username) FROM users WHERE id=?1",
            [&claims.id],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten()
        .unwrap_or_else(|| claims.username.clone());
    conn.execute("INSERT INTO comments (id, content, post_id, parent_id, user_id, author_name, status) VALUES (?1,?2,?3,?4,?5,?6,'approved')",
        params![new_id, content, post_id, parent_id.unwrap_or(id.clone()), claims.id, author]).ok();
    let _ = conn.execute("UPDATE posts SET comment_count=(SELECT COUNT(*) FROM comments WHERE post_id=?1 AND status='approved') WHERE id=?1", [&post_id]);
    drop(conn);
    ctx.bump_render_version();
    Ok(ok_status(json!({"id": new_id}), StatusCode::CREATED))
}

pub async fn admin_comments_batch_status(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, true, &["admin", "editor"])?;
    let body = parse_body(&body)?;
    let status = as_str(body.get("status")).unwrap_or_default();
    if !["approved", "pending", "spam", "trash"].contains(&status.as_str()) {
        return Err(err(400, "无效状态"));
    }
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
        conn.execute(
            "UPDATE comments SET status=?1 WHERE id=?2",
            params![status, id],
        )
        .ok();
    }
    drop(conn);
    ctx.bump_render_version();
    Ok(ok(json!({"updated": ids.len()})))
}

pub async fn admin_comments_batch_delete(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    require_role(&ctx, &headers, true, &["admin", "editor"])?;
    let body = parse_body(&body)?;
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
        conn.execute("DELETE FROM comments WHERE id=?1", [id]).ok();
    }
    drop(conn);
    ctx.bump_render_version();
    Ok(ok(json!({"deleted": ids.len()})))
}

pub async fn admin_comments_export(State(ctx): State<AppCtx>, headers: HeaderMap) -> Response {
    if require_role(&ctx, &headers, false, &["admin", "editor"]).is_err() {
        return err(403, "权限不足").into_response();
    }
    let conn = ctx.conn();
    let mut rows = String::from("\u{feff}ID,内容,文章,作者,邮箱,状态,日期\n");
    if let Ok(mut stmt) = conn.prepare("SELECT c.id,c.content,p.title,c.author_name,c.author_email,c.status,c.created_at FROM comments c LEFT JOIN posts p ON p.id=c.post_id ORDER BY c.created_at DESC")
        && let Ok(rs) = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, Option<String>>(2)?.unwrap_or_default(), r.get::<_, Option<String>>(3)?.unwrap_or_default(), r.get::<_, Option<String>>(4)?.unwrap_or_default(), r.get::<_, Option<String>>(5)?.unwrap_or_default(), r.get::<_, Option<String>>(6)?.unwrap_or_default()))) {
            for (id, content, post, author, email, status, date) in rs.flatten() {
                let esc = |s: &str| {
                    let safe = if s
                        .trim_start()
                        .starts_with(['=', '+', '-', '@', '\t', '\r'])
                    {
                        format!("'{}", s)
                    } else {
                        s.to_string()
                    };
                    format!("\"{}\"", safe.replace('"', "\"\""))
                };
                rows.push_str(&format!(
                    "{},{},{},{},{},{},{}\n",
                    esc(&id),
                    esc(&content),
                    esc(&post),
                    esc(&author),
                    esc(&email),
                    esc(&status),
                    esc(&date)
                ));
            }
        }
    Response::builder()
        .status(200)
        .header("content-type", "text/csv; charset=utf-8")
        .header(
            "content-disposition",
            "attachment; filename=\"comments.csv\"",
        )
        .body(axum::body::Body::from(rows))
        .unwrap()
}
