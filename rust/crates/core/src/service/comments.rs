use super::*;

pub fn comments_allowed(conn: &Connection, post_id: &str) -> bool {
    let post_allowed: Option<i64> = conn
        .query_row(
            "SELECT comment_allowed FROM posts WHERE id=?1",
            [post_id],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten();
    let disabled: Option<String> = conn
        .query_row(
            "SELECT value FROM options WHERE key='comments_disabled'",
            [],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten();
    post_allowed.unwrap_or(1) != 0 && disabled.as_deref() != Some("true")
}

pub fn comment_moderation_on(conn: &Connection) -> bool {
    let v: Option<String> = conn
        .query_row(
            "SELECT value FROM options WHERE key='comment_moderation'",
            [],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten();
    v.as_deref() != Some("false")
}

pub fn comment_max_length(conn: &Connection) -> usize {
    conn.query_row(
        "SELECT value FROM options WHERE key='comment_max_length'",
        [],
        |r| r.get::<_, String>(0),
    )
    .optional()
    .ok()
    .flatten()
    .and_then(|v| v.trim().parse::<usize>().ok())
    .map(|v| v.clamp(100, 5000))
    .unwrap_or(2000)
}

fn comment_row_json(row: &rusqlite::Row) -> rusqlite::Result<Value> {
    let nickname: Option<String> = row.get("nickname").unwrap_or(None);
    let author_name: Option<String> = row.get("author_name").unwrap_or(None);
    Ok(json!({
        "id": row.get::<_, String>("id")?,
        "content": row.get::<_, String>("content")?,
        "status": row.get::<_, Option<String>>("status")?,
        "parent_id": row.get::<_, Option<String>>("parent_id")?,
        "post_id": row.get::<_, String>("post_id")?,
        "author": nickname.or_else(|| author_name.clone()).unwrap_or_else(|| "匿名".into()),
        "author_name": author_name,
        "author_url": row.get::<_, Option<String>>("author_url").unwrap_or(None),
        "avatar": row.get::<_, Option<String>>("avatar").unwrap_or(None),
        "created_at": row.get::<_, Option<String>>("created_at")?,
        "likes": row.get::<_, Option<i64>>("likes").unwrap_or(None).unwrap_or(0),
        "replies": [],
    }))
}

pub fn read_comments(
    conn: &Connection,
    post_id: &str,
    page: Option<i64>,
    page_size: Option<i64>,
    sort: Option<&str>,
) -> Value {
    let data_opts: Option<String> = conn
        .query_row(
            "SELECT value FROM options WHERE key='comment_display'",
            [],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten();
    let display = if data_opts.as_deref() == Some("flat") {
        "flat"
    } else {
        "threaded"
    };
    let per_page: i64 = conn
        .query_row(
            "SELECT value FROM options WHERE key='comments_per_page'",
            [],
            |r| r.get::<_, String>(0),
        )
        .optional()
        .ok()
        .flatten()
        .and_then(|v| v.parse().ok())
        .filter(|v| *v > 0)
        .unwrap_or(20);
    let (page, page_size, offset) = bounded_pagination(page, page_size, per_page, 100);
    let default_sort: Option<String> = conn
        .query_row(
            "SELECT value FROM options WHERE key='comment_order'",
            [],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten();
    let sort = match sort.or(default_sort.as_deref()).unwrap_or("desc") {
        "asc" => "asc",
        "hot" => "hot",
        _ => "desc",
    };

    let roots = "(c.parent_id IS NULL OR c.parent_id = '' OR NOT EXISTS (SELECT 1 FROM comments parent WHERE parent.id = c.parent_id AND parent.post_id = c.post_id AND parent.status='approved'))";
    let total: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM comments WHERE post_id=?1 AND status='approved'",
            [post_id],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let top_level: i64 = conn
        .query_row(
            &format!(
                "SELECT COUNT(*) FROM comments c WHERE c.post_id=?1 AND c.status='approved' AND {}",
                roots
            ),
            [post_id],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let pagination_total = if display == "flat" { total } else { top_level };
    let total_pages = ((pagination_total + page_size - 1) / page_size).max(1);
    let safe_page = page.min(total_pages).max(1);
    let mut pages = Vec::new();
    for p in [
        1,
        (safe_page - 2).max(1),
        (safe_page - 1).max(1),
        safe_page,
        safe_page + 1,
        safe_page + 2,
        total_pages,
    ] {
        if p >= 1 && p <= total_pages && !pages.contains(&p) {
            pages.push(p);
        }
    }
    pages.sort();
    let mut stmt = conn.prepare(
        "SELECT c.*, u.email AS user_email, u.nickname, u.avatar FROM comments c LEFT JOIN users u ON c.user_id = u.id WHERE c.post_id=?1 AND c.status='approved' ORDER BY c.created_at ASC, c.id ASC"
    ).ok();
    let mut all = Vec::new();
    if let Some(stmt) = stmt.as_mut()
        && let Ok(rows) = stmt.query_map([post_id], comment_row_json)
    {
        for row in rows.flatten() {
            all.push(row);
        }
    }
    for c in &all {
        c.as_object(); // no-op
    }
    let find = |id: &str| all.iter().find(|c| c["id"].as_str() == Some(id)).cloned();
    if display == "threaded" {
        let mut roots_vec: Vec<Value> = all
            .iter()
            .filter(|c| {
                let parent = c["parent_id"].as_str().unwrap_or("");
                parent.is_empty() || find(parent).is_none()
            })
            .cloned()
            .collect();
        if sort == "asc" {
            roots_vec.sort_by(|a, b| {
                a["created_at"]
                    .as_str()
                    .unwrap_or("")
                    .cmp(b["created_at"].as_str().unwrap_or(""))
            });
        } else {
            roots_vec.sort_by(|a, b| {
                b["created_at"]
                    .as_str()
                    .unwrap_or("")
                    .cmp(a["created_at"].as_str().unwrap_or(""))
            });
        }
        let mut items = Vec::new();
        for root in roots_vec
            .into_iter()
            .skip(offset as usize)
            .take(page_size as usize)
        {
            let mut root = root;
            let mut replies = Vec::new();
            fn collect_replies(all: &[Value], parent_id: &str, out: &mut Vec<Value>) {
                for c in all {
                    if c["parent_id"].as_str() == Some(parent_id) {
                        out.push(c.clone());
                        collect_replies(all, c["id"].as_str().unwrap_or(""), out);
                    }
                }
            }
            collect_replies(&all, root["id"].as_str().unwrap_or(""), &mut replies);
            root["replies"] = json!(replies);
            items.push(root);
        }
        let flat: Vec<Value> = all
            .iter()
            .map(|c| {
                let mut item = c.clone();
                if let Some(parent_id) = c["parent_id"].as_str().and_then(&find) {
                    item["parent_author"] = parent_id["author"].clone();
                    item["parent_text"] = json!(
                        parent_id["content"]
                            .as_str()
                            .unwrap_or("")
                            .chars()
                            .take(80)
                            .collect::<String>()
                    );
                }
                item
            })
            .collect();
        json!({
            "items": items, "commentFlat": flat, "sort": sort, "display": display,
            "meta": { "total": total, "topLevelTotal": top_level, "page": safe_page, "pageSize": page_size, "totalPages": total_pages, "hasNext": safe_page < total_pages, "hasPrev": safe_page > 1, "pages": pages }
        })
    } else {
        let mut flat = all.clone();
        if sort == "asc" {
            flat.sort_by(|a, b| {
                a["created_at"]
                    .as_str()
                    .unwrap_or("")
                    .cmp(b["created_at"].as_str().unwrap_or(""))
            });
        } else {
            flat.sort_by(|a, b| {
                b["created_at"]
                    .as_str()
                    .unwrap_or("")
                    .cmp(a["created_at"].as_str().unwrap_or(""))
            });
        }
        let mut items = Vec::new();
        for mut c in flat
            .into_iter()
            .skip(offset as usize)
            .take(page_size as usize)
        {
            if let Some(parent) = c["parent_id"].as_str().and_then(&find) {
                c["parent_author"] = parent["author"].clone();
                c["parent_text"] = json!(
                    parent["content"]
                        .as_str()
                        .unwrap_or("")
                        .chars()
                        .take(80)
                        .collect::<String>()
                );
            }
            items.push(c);
        }
        json!({
            "items": items, "commentFlat": all, "sort": sort, "display": display,
            "meta": { "total": total, "topLevelTotal": top_level, "page": safe_page, "pageSize": page_size, "totalPages": total_pages, "hasNext": safe_page < total_pages, "hasPrev": safe_page > 1, "pages": pages }
        })
    }
}
