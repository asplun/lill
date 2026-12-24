//! Typecho 原生 `.dat` 备份导入。
//!
//! POST /api/v1/admin/import/typecho
//! body: `{ name?: string, data: string(base64), dryRun?: boolean = true }`
//!
//! - 解析 Typecho 1.2+ 的二进制 `.dat` 备份（contents/comments/metas/relationships/users/fields）；
//! - `dryRun=true` 在事务内完整执行后回滚，预览计数与写入结果一致；
//! - 内容 ID 固定为 `typecho-<cid>`、用户 `typecho-u-<uid>`、评论 `typecho-c-<coid>`，
//!   重复导入只跳过不覆盖现有内容；
//! - Typecho 使用 phpass 密码哈希，无法迁移密码：导入用户需管理员重置密码后才能登录；
//! - 附件文件不在 `.dat` 中，附件记录会跳过并在预览中计数。

use super::*;

use crate::helpers::ApiError;
use base64::Engine as _;
use chrono::DateTime;
use lill_core::typecho::{ContentRow, TypechoBackup, parse_backup};
use std::collections::{HashMap, HashSet};

const MAX_IMPORT_BYTES: usize = 32 * 1024 * 1024;
const MAX_WARNINGS: usize = 50;

#[derive(Default)]
struct Summary {
    posts: i64,
    pages: i64,
    drafts: i64,
    comments: i64,
    categories: i64,
    tags: i64,
    users: i64,
    fields: i64,
    skipped_contents: i64,
    skipped_comments: i64,
    skipped_users: i64,
    attachments: i64,
    drafts_skipped: i64,
    warnings: Vec<String>,
}

impl Summary {
    fn warn(&mut self, message: impl Into<String>) {
        if self.warnings.len() < MAX_WARNINGS {
            self.warnings.push(message.into());
        }
    }
}

fn ts_to_datetime(ts: i64) -> Option<String> {
    if ts <= 0 {
        return None;
    }
    DateTime::from_timestamp(ts, 0).map(|dt| dt.format("%Y-%m-%d %H:%M:%S").to_string())
}

fn normalize_slug(raw: &str) -> String {
    let trimmed = raw.trim().trim_matches('/');
    if trimmed.is_empty() {
        return String::new();
    }
    let mut out: String = trimmed
        .chars()
        .map(|ch| {
            if ch == '/' || ch == '\\' || ch.is_whitespace() {
                '-'
            } else {
                ch
            }
        })
        .collect();
    while out.contains("--") {
        out = out.replace("--", "-");
    }
    out.trim_matches('-').to_lowercase()
}

fn auto_slug(title: &str, taken: &HashSet<String>) -> String {
    let base = slugify(title);
    let mut candidate = base.clone();
    let mut suffix = 2;
    while taken.contains(&candidate) {
        candidate = format!("{base}-{suffix}");
        suffix += 1;
    }
    candidate
}

fn unique_slug(base: &str, taken: &HashSet<String>) -> String {
    let base = if base.is_empty() {
        format!("typecho-{}", &uid()[..8])
    } else {
        base.to_string()
    };
    let mut candidate = base.clone();
    let mut suffix = 2;
    while taken.contains(&candidate) {
        candidate = format!("{base}-{suffix}");
        suffix += 1;
    }
    candidate
}

fn allow_flag(value: i64) -> i64 {
    if value == 0 { 0 } else { 1 }
}

fn map_role(group: &str) -> &'static str {
    match group.trim().to_lowercase().as_str() {
        "administrator" | "admin" => "admin",
        "editor" => "editor",
        "contributor" => "contributor",
        "author" => "author",
        "subscriber" => "subscriber",
        _ => "subscriber",
    }
}

fn content_payload(content: &ContentRow) -> (String, String, String) {
    // Typecho 用 `<!--markdown-->` 前缀标记 Markdown，否则正文为原始 HTML。
    if let Some(markdown) = content.text.strip_prefix("<!--markdown-->") {
        (
            markdown.to_string(),
            render_md(markdown),
            make_excerpt(markdown, 200),
        )
    } else {
        (
            content.text.clone(),
            lill_core::util::sanitize_html(&content.text),
            make_excerpt(&content.text, 200),
        )
    }
}

pub async fn admin_import_typecho(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let claims = require_role(&ctx, &headers, true, &["admin"])?;
    let body = parse_body(&body)?;
    let data_b64 =
        as_str(body.get("data")).ok_or_else(|| err(400, "请选择 Typecho .dat 备份文件"))?;
    let data_b64 = data_b64
        .split_once(',')
        .map(|(_, b)| b)
        .unwrap_or(&data_b64);
    let data = base64::engine::general_purpose::STANDARD
        .decode(data_b64.trim())
        .map_err(|_| err(400, "文件内容不是有效 Base64"))?;
    if data.len() > MAX_IMPORT_BYTES {
        return Err(err(413, "备份文件不能超过 32MB"));
    }
    let dry_run = body
        .get("dryRun")
        .map(|v| as_bool(Some(v), true))
        .unwrap_or(true);
    let backup = parse_backup(&data).map_err(|e| err(400, e.to_string()))?;
    if backup.record_count == 0 {
        return Err(err(400, "备份文件中没有可导入的数据"));
    }
    if backup.contents.is_empty()
        && backup.comments.is_empty()
        && backup.metas.is_empty()
        && backup.users.is_empty()
    {
        return Err(err(400, "备份文件中没有可导入的内容数据"));
    }

    let mut summary = Summary::default();
    let conn = ctx.conn();
    {
        let tx = conn
            .unchecked_transaction()
            .map_err(|e| err(500, format!("无法开始导入事务：{e}")))?;
        import_into(&tx, &backup, &claims.id, &mut summary)?;
        if dry_run {
            tx.rollback()
                .map_err(|e| err(500, format!("回滚预览事务失败：{e}")))?;
        } else {
            tx.commit()
                .map_err(|e| err(500, format!("提交导入事务失败：{e}")))?;
        }
    }

    if !dry_run {
        let detail = format!(
            "Typecho 导入：文章 {}、页面 {}、草稿 {}、评论 {}、分类 {}、标签 {}、用户 {}、跳过 {}",
            summary.posts,
            summary.pages,
            summary.drafts,
            summary.comments,
            summary.categories,
            summary.tags,
            summary.users,
            summary.skipped_contents + summary.skipped_comments + summary.skipped_users
        );
        log_action(&conn, &claims.id, "import.typecho", &detail);
        drop(conn);
        ctx.bump_render_version();
    }

    Ok(ok(json!({
        "dryRun": dry_run,
        "version": backup.version,
        "recordCount": backup.record_count,
        "unknownRecords": backup.unknown_records,
        "posts": summary.posts,
        "pages": summary.pages,
        "drafts": summary.drafts,
        "comments": summary.comments,
        "categories": summary.categories,
        "tags": summary.tags,
        "users": summary.users,
        "fields": summary.fields,
        "skipped": summary.skipped_contents + summary.skipped_comments + summary.skipped_users,
        "skippedContents": summary.skipped_contents,
        "skippedComments": summary.skipped_comments,
        "skippedUsers": summary.skipped_users,
        "attachments": summary.attachments,
        "draftsSkipped": summary.drafts_skipped,
        "warnings": summary.warnings,
    })))
}

fn import_into(
    conn: &Connection,
    backup: &TypechoBackup,
    importer_id: &str,
    summary: &mut Summary,
) -> Result<(), ApiError> {
    let db_err = |e: rusqlite::Error| err(500, format!("导入失败：{e}"));
    let now = sql_now();

    // ─── 预加载现有数据，避免逐条查询 ───
    let mut post_ids: HashSet<String> = HashSet::new();
    let mut post_slugs: HashSet<String> = HashSet::new();
    let mut stmt = conn.prepare("SELECT id, slug FROM posts").map_err(db_err)?;
    let rows = stmt
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
        .map_err(db_err)?;
    for row in rows {
        let (id, slug) = row.map_err(db_err)?;
        post_ids.insert(id);
        post_slugs.insert(slug);
    }
    drop(stmt);

    let mut cat_ids: HashSet<String> = HashSet::new();
    let mut cat_by_name: HashMap<String, String> = HashMap::new();
    let mut cat_slugs: HashSet<String> = HashSet::new();
    {
        let mut stmt = conn
            .prepare("SELECT id, name, slug FROM categories")
            .map_err(db_err)?;
        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                ))
            })
            .map_err(db_err)?;
        for row in rows {
            let (id, name, slug) = row.map_err(db_err)?;
            cat_by_name.insert(name, id.clone());
            cat_ids.insert(id);
            cat_slugs.insert(slug);
        }
    }

    let mut tag_ids: HashSet<String> = HashSet::new();
    let mut tag_by_name: HashMap<String, String> = HashMap::new();
    let mut tag_slugs: HashSet<String> = HashSet::new();
    {
        let mut stmt = conn
            .prepare("SELECT id, name, slug FROM tags")
            .map_err(db_err)?;
        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                ))
            })
            .map_err(db_err)?;
        for row in rows {
            let (id, name, slug) = row.map_err(db_err)?;
            tag_by_name.insert(name, id.clone());
            tag_ids.insert(id);
            tag_slugs.insert(slug);
        }
    }

    let mut user_ids: HashSet<String> = HashSet::new();
    let mut user_by_username: HashMap<String, String> = HashMap::new();
    let mut user_by_email: HashMap<String, String> = HashMap::new();
    let mut username_by_user_id: HashMap<String, String> = HashMap::new();
    {
        let mut stmt = conn
            .prepare("SELECT id, username, email FROM users")
            .map_err(db_err)?;
        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                ))
            })
            .map_err(db_err)?;
        for row in rows {
            let (id, username, email) = row.map_err(db_err)?;
            user_by_username.insert(username.clone(), id.clone());
            user_by_email.insert(email.to_lowercase(), id.clone());
            username_by_user_id.insert(id.clone(), username);
            user_ids.insert(id);
        }
    }

    let mut comment_ids: HashSet<String> = HashSet::new();
    {
        let mut stmt = conn.prepare("SELECT id FROM comments").map_err(db_err)?;
        let rows = stmt
            .query_map([], |r| r.get::<_, String>(0))
            .map_err(db_err)?;
        for row in rows {
            comment_ids.insert(row.map_err(db_err)?);
        }
    }

    // ─── 用户 ───
    let mut user_map: HashMap<i64, String> = HashMap::new();
    for user in &backup.users {
        if user.uid <= 0 {
            continue;
        }
        let base_id = format!("typecho-u-{}", user.uid);
        let name = user.name.trim();
        if user_ids.contains(&base_id) {
            let same_user = name.is_empty()
                || username_by_user_id
                    .get(&base_id)
                    .map(|existing| existing == name)
                    .unwrap_or(false);
            if same_user {
                user_map.insert(user.uid, base_id);
                summary.skipped_users += 1;
                continue;
            }
        }
        let mail = user.mail.trim();
        if !name.is_empty()
            && let Some(existing) = user_by_username.get(name)
        {
            user_map.insert(user.uid, existing.clone());
            summary.skipped_users += 1;
            continue;
        }
        if !mail.is_empty() && user_by_email.contains_key(&mail.to_lowercase()) {
            summary.warn(format!(
                "用户 {name}（uid {}）邮箱 {mail} 已被占用，未导入，其内容归属当前管理员",
                user.uid
            ));
            summary.skipped_users += 1;
            continue;
        }
        let mut username = if name.is_empty() {
            format!("typecho-user-{}", user.uid)
        } else {
            name.to_string()
        };
        let mut suffix = 2;
        while user_by_username.contains_key(&username) {
            username = format!("{name}-{suffix}");
            suffix += 1;
        }
        let email = if mail.is_empty() {
            format!("typecho-{}.invalid@typecho.invalid", user.uid)
        } else {
            mail.to_lowercase()
        };
        let email = if user_by_email.contains_key(&email) {
            format!("typecho-{}.invalid@typecho.invalid", user.uid)
        } else {
            email
        };
        let nickname = if user.screen_name.trim().is_empty() {
            username.clone()
        } else {
            user.screen_name.trim().to_string()
        };
        let id = if user_ids.contains(&base_id) {
            format!("typecho-u-{}-{}", user.uid, &uid()[..8])
        } else {
            base_id
        };
        let created = ts_to_datetime(user.created).unwrap_or_else(|| now.clone());
        conn.execute(
            "INSERT INTO users (id,username,email,password,nickname,role,status,created_at,updated_at) VALUES (?1,?2,?3,?4,?5,?6,'active',?7,?7)",
            params![
                id,
                username,
                email,
                "!typecho-import",
                nickname,
                map_role(&user.group),
                created
            ],
        )
        .map_err(db_err)?;
        user_ids.insert(id.clone());
        user_by_username.insert(username.clone(), id.clone());
        user_by_email.insert(email, id.clone());
        username_by_user_id.insert(id.clone(), username);
        user_map.insert(user.uid, id);
        summary.users += 1;
    }
    if summary.users > 0 {
        summary.warn(format!(
            "已导入 {} 个用户，但 Typecho 密码哈希无法迁移，需管理员重置密码后才能登录",
            summary.users
        ));
    }

    // ─── 分类与标签 ───
    let mut cat_by_mid: HashMap<i64, String> = HashMap::new();
    let mut tag_by_mid: HashMap<i64, String> = HashMap::new();
    let mut pending_cat_parents: Vec<(String, i64)> = Vec::new();
    for meta in &backup.metas {
        let name = meta.name.trim();
        if meta.mid <= 0 || name.is_empty() {
            continue;
        }
        match meta.kind.as_str() {
            "category" => {
                if let Some(existing) = cat_by_name.get(name) {
                    cat_by_mid.insert(meta.mid, existing.clone());
                    continue;
                }
                let mut id = format!("typecho-m-{}", meta.mid);
                if cat_ids.contains(&id) {
                    id = format!("typecho-m-{}-{}", meta.mid, &uid()[..8]);
                }
                let base = normalize_slug(&meta.slug);
                let fallback = slugify(name);
                let slug = unique_slug(if base.is_empty() { &fallback } else { &base }, &cat_slugs);
                conn.execute(
                    "INSERT INTO categories (id,name,slug,description,parent_id,sort_order,created_at) VALUES (?1,?2,?3,?4,NULL,?5,?6)",
                    params![id, name, slug, meta.description.trim(), meta.order, now],
                )
                .map_err(db_err)?;
                cat_ids.insert(id.clone());
                cat_by_name.insert(name.to_string(), id.clone());
                cat_slugs.insert(slug);
                if meta.parent > 0 {
                    pending_cat_parents.push((id.clone(), meta.parent));
                }
                cat_by_mid.insert(meta.mid, id);
                summary.categories += 1;
            }
            "tag" => {
                if let Some(existing) = tag_by_name.get(name) {
                    tag_by_mid.insert(meta.mid, existing.clone());
                    continue;
                }
                let mut id = format!("typecho-m-{}", meta.mid);
                if tag_ids.contains(&id) {
                    id = format!("typecho-m-{}-{}", meta.mid, &uid()[..8]);
                }
                let base = normalize_slug(&meta.slug);
                let fallback = slugify(name);
                let slug = unique_slug(if base.is_empty() { &fallback } else { &base }, &tag_slugs);
                conn.execute(
                    "INSERT INTO tags (id,name,slug,sort_order,created_at) VALUES (?1,?2,?3,?4,?5)",
                    params![id, name, slug, meta.order, now],
                )
                .map_err(db_err)?;
                tag_ids.insert(id.clone());
                tag_by_name.insert(name.to_string(), id.clone());
                tag_slugs.insert(slug);
                tag_by_mid.insert(meta.mid, id);
                summary.tags += 1;
            }
            _ => {}
        }
    }
    for (cat_id, parent_mid) in pending_cat_parents {
        if let Some(parent_id) = cat_by_mid.get(&parent_mid)
            && parent_id != &cat_id
        {
            conn.execute(
                "UPDATE categories SET parent_id=?1 WHERE id=?2",
                params![parent_id, cat_id],
            )
            .map_err(db_err)?;
        }
    }

    // ─── 自定义字段 ───
    let mut fields_by_cid: HashMap<i64, Vec<&lill_core::typecho::FieldRow>> = HashMap::new();
    for field in &backup.fields {
        if field.cid > 0 && !field.name.trim().is_empty() {
            fields_by_cid.entry(field.cid).or_default().push(field);
        }
    }

    // ─── 文章与页面 ───
    let mut imported_contents: HashMap<i64, (String, String)> = HashMap::new();
    let mut pending_page_parents: Vec<(String, i64)> = Vec::new();
    for content in &backup.contents {
        if content.cid <= 0 {
            summary.skipped_contents += 1;
            continue;
        }
        let kind = content.kind.trim();
        if kind == "attachment" {
            summary.attachments += 1;
            continue;
        }
        if kind.ends_with("_draft") || kind == "draft" || kind == "revision" {
            summary.drafts_skipped += 1;
            continue;
        }
        let post_type = match kind {
            "post" => "post",
            "page" => "page",
            _ => {
                summary.skipped_contents += 1;
                continue;
            }
        };
        let id = format!("typecho-{}", content.cid);
        if post_ids.contains(&id) {
            summary.skipped_contents += 1;
            continue;
        }
        let explicit_slug = normalize_slug(&content.slug);
        let slug = if explicit_slug.is_empty() {
            auto_slug(content.title.trim(), &post_slugs)
        } else if post_slugs.contains(&explicit_slug) {
            summary.warn(format!(
                "内容「{}」的别名 {} 已被占用，已跳过（不覆盖现有内容）",
                content.title.trim(),
                explicit_slug
            ));
            summary.skipped_contents += 1;
            continue;
        } else {
            explicit_slug
        };
        let title = {
            let t = content.title.trim();
            if t.is_empty() {
                "未命名".to_string()
            } else {
                content.title.clone()
            }
        };
        let status = match content.status.trim() {
            "publish" | "private" => "published",
            "waiting" => "pending",
            "hidden" => "draft",
            _ => "draft",
        };
        let mut visibility = match content.status.trim() {
            "private" => "private",
            _ => "public",
        };
        let password_hash = if content.password.trim().is_empty() {
            None
        } else {
            visibility = "password";
            Some(lill_core::auth::hash_password(content.password.trim()))
        };
        let created_at = ts_to_datetime(content.created).unwrap_or_else(|| now.clone());
        let updated_at = ts_to_datetime(content.modified).unwrap_or_else(|| created_at.clone());
        let published_at = if status == "published" {
            Some(created_at.clone())
        } else {
            None
        };
        let (text, html_content, excerpt) = content_payload(content);

        let mut field_map = serde_json::Map::new();
        if let Some(rows) = fields_by_cid.get(&content.cid) {
            for field in rows {
                let value = match field.kind.trim() {
                    "int" => json!(field.int_value),
                    "float" => json!(field.float_value),
                    "json" => serde_json::from_str::<Value>(&field.str_value)
                        .unwrap_or_else(|_| json!(field.str_value)),
                    _ => json!(field.str_value),
                };
                field_map.insert(field.name.trim().to_string(), value);
                summary.fields += 1;
            }
        }
        let fields_json = Value::Object(field_map).to_string();

        let author_id = user_map
            .get(&content.author_id)
            .cloned()
            .unwrap_or_else(|| importer_id.to_string());
        let template = content.template.trim().to_string();
        conn.execute(
            r#"INSERT INTO posts
               (id,title,slug,content,html_content,excerpt,excerpt_auto,type,status,visibility,password,
                comment_allowed,allow_ping,allow_feed,view_count,comment_count,sticky,"order",
                published_at,author_id,category_id,fields,template,parent_id,created_at,updated_at)
               VALUES (?1,?2,?3,?4,?5,?6,1,?7,?8,?9,?10,?11,?12,?13,0,0,0,?14,?15,?16,NULL,?17,?18,NULL,?19,?20)"#,
            params![
                id,
                title,
                slug,
                text,
                html_content,
                excerpt,
                post_type,
                status,
                visibility,
                password_hash,
                allow_flag(content.allow_comment),
                allow_flag(content.allow_ping),
                allow_flag(content.allow_feed),
                content.order,
                published_at,
                author_id,
                fields_json,
                template,
                created_at,
                updated_at
            ],
        )
        .map_err(db_err)?;

        post_ids.insert(id.clone());
        post_slugs.insert(slug);
        imported_contents.insert(content.cid, (id.clone(), post_type.to_string()));
        if post_type == "page" && content.parent > 0 {
            pending_page_parents.push((id, content.parent));
        }
        if status == "published" {
            if post_type == "page" {
                summary.pages += 1;
            } else {
                summary.posts += 1;
            }
        } else {
            summary.drafts += 1;
        }
    }

    // 页面父子关系（父页面可能在后面才导入）
    for (page_id, parent_cid) in pending_page_parents {
        let parent_id = imported_contents
            .get(&parent_cid)
            .map(|(id, _)| id.clone())
            .or_else(|| {
                let candidate = format!("typecho-{parent_cid}");
                post_ids.contains(&candidate).then_some(candidate)
            });
        if let Some(parent_id) = parent_id
            && parent_id != page_id
        {
            conn.execute(
                "UPDATE posts SET parent_id=?1 WHERE id=?2",
                params![parent_id, page_id],
            )
            .map_err(db_err)?;
        }
    }

    // ─── 分类/标签关联 ───
    let mut primary_cat_set: HashSet<String> = HashSet::new();
    for (cid, mid) in &backup.relationships {
        let Some((post_id, post_type)) = imported_contents.get(cid) else {
            continue;
        };
        if let Some(cat_id) = cat_by_mid.get(mid)
            && post_type == "post"
        {
            if primary_cat_set.insert(post_id.clone()) {
                conn.execute(
                    "UPDATE posts SET category_id=?1 WHERE id=?2",
                    params![cat_id, post_id],
                )
                .map_err(db_err)?;
            }
            conn.execute(
                "INSERT OR IGNORE INTO post_categories (post_id, category_id) VALUES (?1,?2)",
                params![post_id, cat_id],
            )
            .map_err(db_err)?;
        } else if let Some(tag_id) = tag_by_mid.get(mid) {
            conn.execute(
                "INSERT OR IGNORE INTO post_tags (post_id, tag_id) VALUES (?1,?2)",
                params![post_id, tag_id],
            )
            .map_err(db_err)?;
        }
    }

    // ─── 评论 ───
    let mut pending_comment_parents: Vec<(String, i64)> = Vec::new();
    let mut affected_posts: HashSet<String> = HashSet::new();
    for comment in &backup.comments {
        if comment.coid <= 0 {
            summary.skipped_comments += 1;
            continue;
        }
        if comment.kind.trim() != "comment" {
            summary.skipped_comments += 1;
            continue;
        }
        let id = format!("typecho-c-{}", comment.coid);
        if comment_ids.contains(&id) {
            summary.skipped_comments += 1;
            continue;
        }
        let post_id = format!("typecho-{}", comment.cid);
        if comment.cid <= 0 || !post_ids.contains(&post_id) {
            summary.skipped_comments += 1;
            continue;
        }
        let status = match comment.status.trim() {
            "approved" => "approved",
            "waiting" => "pending",
            "spam" => "spam",
            _ => "pending",
        };
        let text = comment
            .text
            .strip_prefix("<!--markdown-->")
            .unwrap_or(&comment.text)
            .to_string();
        let author_name = {
            let name = comment.author.trim();
            if name.is_empty() {
                "匿名".to_string()
            } else {
                name.to_string()
            }
        };
        let author_email = {
            let mail = comment.mail.trim();
            (!mail.is_empty()).then(|| mail.to_string())
        };
        let author_url = {
            let url = comment.url.trim();
            (!url.is_empty()).then(|| url.to_string())
        };
        let user_id = if comment.author_id > 0 {
            user_map.get(&comment.author_id).cloned()
        } else {
            None
        };
        let created_at = ts_to_datetime(comment.created).unwrap_or_else(|| now.clone());
        conn.execute(
            r#"INSERT INTO comments
               (id,content,status,user_agent,ip,parent_id,author_name,author_email,author_url,
                post_id,user_id,likes,created_at,updated_at)
               VALUES (?1,?2,?3,?4,?5,NULL,?6,?7,?8,?9,?10,0,?11,?11)"#,
            params![
                id,
                text,
                status,
                (!comment.agent.trim().is_empty()).then(|| comment.agent.trim().to_string()),
                (!comment.ip.trim().is_empty()).then(|| comment.ip.trim().to_string()),
                author_name,
                author_email,
                author_url,
                post_id,
                user_id,
                created_at
            ],
        )
        .map_err(db_err)?;
        comment_ids.insert(id.clone());
        affected_posts.insert(post_id);
        if comment.parent > 0 {
            pending_comment_parents.push((id, comment.parent));
        }
        summary.comments += 1;
    }
    for (comment_id, parent_coid) in pending_comment_parents {
        let candidate = format!("typecho-c-{parent_coid}");
        if comment_ids.contains(&candidate) && candidate != comment_id {
            conn.execute(
                "UPDATE comments SET parent_id=?1 WHERE id=?2",
                params![candidate, comment_id],
            )
            .map_err(db_err)?;
        }
    }
    for post_id in affected_posts {
        conn.execute(
            "UPDATE posts SET comment_count=(SELECT COUNT(*) FROM comments WHERE post_id=?1 AND status='approved') WHERE id=?1",
            [&post_id],
        )
        .map_err(db_err)?;
    }

    Ok(())
}
