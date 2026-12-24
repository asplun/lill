use super::*;

pub async fn install_status(State(ctx): State<AppCtx>) -> Json<Value> {
    let installed = ctx.is_installed();
    let checks = vec![
        json!({"name":"Rust 运行时","pass":true,"detail":format!("{} ({})", env!("CARGO_PKG_VERSION"), std::env::consts::ARCH)}),
        json!({"name":"SQLite 支持","pass":true,"detail":rusqlite::version()}),
        json!({"name":"数据目录权限","pass":true,"detail":"可写"}),
        json!({"name":"数据库连接","pass":ctx.conn().query_row("SELECT 1", [], |r| r.get::<_, i64>(0)).is_ok(),"detail":"正常"}),
    ];
    let themes = available_themes(&ctx.cfg);
    let default_theme = themes
        .iter()
        .find(|t| t["id"] == "default")
        .cloned()
        .or_else(|| themes.first().cloned());
    let default_id = default_theme
        .as_ref()
        .and_then(|t| t["id"].as_str())
        .unwrap_or("default")
        .to_string();
    let manifest = read_manifest(&ctx.cfg, &default_id);
    let default_msg = if manifest.is_some() {
        format!(
            "frontend/themes/{}（{}）",
            default_id,
            manifest
                .as_ref()
                .and_then(|m| m.get("name"))
                .and_then(|v| v.as_str())
                .unwrap_or("默认主题")
        )
    } else {
        "未找到可用的默认主题（需要 theme.json 与 index.html）".to_string()
    };
    let mut checks = checks;
    checks.push(json!({"name":"默认主题模板","pass":manifest.is_some(),"detail":default_msg}));

    let defaults = json!({
        "themeId": default_id,
        "themeConfig": default_theme_config(manifest.as_ref()),
        "options": {
            "posts_per_page": "10", "posts_order": "date", "excerpt_length": "200", "excerpt_type": "text",
            "allow_register": "false", "comment_moderation": "true", "comments_disabled": "false",
            "comments_per_page": "20", "comment_display": "threaded", "permalink": "/archives/{cid}/",
            "page_pattern": "/page/{slug}", "category_prefix": "/category/{slug}/", "tag_prefix": "/tag/{slug}/",
            "archive_path": "/archive", "search_path": "/search",
        }
    });
    ok(json!({ "installed": installed, "checks": checks, "themes": themes, "defaults": defaults }))
}

pub async fn install(
    State(ctx): State<AppCtx>,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    if ctx.is_installed() {
        return Err(err(403, "站点已安装，如需重装请先清空数据库"));
    }
    let body = parse_body(&body)?;
    let field = |k: &str| as_str(body.get(k));
    let site_name = field("site_name")
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| err(400, "站点名称不能为空"))?;
    if site_name.chars().count() > 60 {
        return Err(err(400, "站点名称不能超过60字符"));
    }
    let site_desc = field("site_description").unwrap_or_default();
    let site_url = field("site_url").unwrap_or_default();
    if !site_url.is_empty() && !site_url.starts_with("http://") && !site_url.starts_with("https://")
    {
        return Err(err(
            400,
            "站点地址必须是有效 URL（以 http:// 或 https:// 开头）",
        ));
    }
    let admin_user = field("admin_username")
        .map(|s| s.trim().to_string())
        .unwrap_or_default();
    if !(3..=30).contains(&admin_user.len())
        || !admin_user
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Err(err(
            400,
            "用户名只能包含字母、数字、下划线、短横线，长度 3-30",
        ));
    }
    let admin_email = field("admin_email")
        .map(|s| s.trim().to_string())
        .unwrap_or_default();
    if !admin_email.contains('@') || !admin_email.contains('.') {
        return Err(err(400, "管理员邮箱格式不正确"));
    }
    let admin_pass = field("admin_password").unwrap_or_default();
    if admin_pass.len() < 6 {
        return Err(err(400, "密码长度至少 6 位"));
    }
    let theme_id = field("theme_id")
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "default".into());
    let manifest = read_manifest(&ctx.cfg, &theme_id);
    if (body.get("theme_id").is_some() || theme_id != "default") && manifest.is_none() {
        return Err(err(400, "选择的主题不存在或缺少默认模板（index.html）"));
    }
    let theme_name = manifest
        .as_ref()
        .and_then(|m| m.get("name"))
        .and_then(|v| v.as_str())
        .unwrap_or("默认主题")
        .to_string();
    let theme_version = manifest
        .as_ref()
        .and_then(|m| m.get("version"))
        .and_then(|v| v.as_str())
        .unwrap_or("1.0.0")
        .to_string();
    let raw_theme_config = body.get("theme_config").cloned().unwrap_or(json!({}));
    let saved_theme_config = theme_config(manifest.as_ref(), &raw_theme_config);
    // Only keep declared keys; theme_config() already filters. Merge explicit config into defaults.
    let merged_theme_config = if raw_theme_config
        .as_object()
        .map(|m| m.is_empty())
        .unwrap_or(true)
    {
        default_theme_config(manifest.as_ref())
    } else {
        let mut map = default_theme_config(manifest.as_ref())
            .as_object()
            .cloned()
            .unwrap_or_default();
        if let Some(obj) = saved_theme_config.as_object() {
            for (k, v) in obj {
                map.insert(k.clone(), v.clone());
            }
        }
        Value::Object(map)
    };

    let int_field = |key: &str,
                     label: &str,
                     def: i64,
                     min: i64,
                     max: i64|
     -> Result<i64, (StatusCode, Json<Value>)> {
        match body.get(key) {
            None | Some(Value::Null) => Ok(def),
            Some(v) => {
                let n = match v {
                    Value::Number(n) => n.as_i64(),
                    Value::String(s) => s.trim().parse().ok(),
                    _ => None,
                };
                match n {
                    Some(n) if n >= min && n <= max => Ok(n),
                    _ => Err(err(400, format!("{}必须在 {}-{} 之间", label, min, max))),
                }
            }
        }
    };
    let posts_per_page = int_field("posts_per_page", "每页文章数", 10, 1, 100)?;
    let excerpt_length = int_field("excerpt_length", "摘要长度", 200, 1, 1000)?;
    let comments_per_page = int_field("comments_per_page", "评论每页数量", 20, 1, 100)?;
    let enum_field = |key: &str,
                      label: &str,
                      allowed: &[&str],
                      def: &str|
     -> Result<String, (StatusCode, Json<Value>)> {
        let value = body
            .get(key)
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| def.to_string());
        if allowed.contains(&value.as_str()) {
            Ok(value)
        } else {
            Err(err(400, format!("{}的值无效", label)))
        }
    };
    let posts_order = enum_field("posts_order", "文章列表排序", &["date", "title"], "date")?;
    let excerpt_type = enum_field("excerpt_type", "摘要截取方式", &["text", "html"], "text")?;
    let comment_display = enum_field(
        "comment_display",
        "评论显示方式",
        &["threaded", "flat"],
        "threaded",
    )?;
    let allow_register = as_bool(body.get("allow_register"), false);
    let comment_moderation = as_bool(body.get("comment_moderation"), true);
    let comments_disabled = as_bool(body.get("comments_disabled"), false);
    let permalink = body
        .get("permalink")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "/archives/{cid}/".into());
    let page_pattern = body
        .get("page_pattern")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "/page/{slug}".into());
    let category_prefix = body
        .get("category_prefix")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "/category/{slug}/".into());
    let tag_prefix = body
        .get("tag_prefix")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "/tag/{slug}/".into());
    let archive_path = body
        .get("archive_path")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "/archive".into());
    let search_path = body
        .get("search_path")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "/search".into());

    let admin_id = uid();
    let now = sql_now();
    let conn = ctx.conn();
    conn.execute("BEGIN IMMEDIATE", [])
        .map_err(|e| err(500, format!("安装失败：{}", e)))?;
    let already: Option<String> = conn
        .query_row(
            "SELECT value FROM options WHERE key='installed'",
            [],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten();
    if already.as_deref() == Some("true") {
        let _ = conn.execute("ROLLBACK", []);
        return Err(err(409, "站点已安装，如需重装请先清空数据库"));
    }
    let result: Result<(), rusqlite::Error> = (|| {
        conn.execute("INSERT INTO users (id, username, email, password, nickname, role, status) VALUES (?1,?2,?3,?4,?5,'admin','active')",
            params![admin_id, admin_user, admin_email, hash_password(&admin_pass), admin_user])?;
        let cat_id: String = match conn
            .query_row(
                "SELECT id FROM categories WHERE slug='uncategorized'",
                [],
                |r| r.get(0),
            )
            .optional()?
        {
            Some(id) => id,
            None => {
                let id = uid();
                conn.execute("INSERT INTO categories (id, name, slug, description) VALUES (?1,'未分类','uncategorized','默认分类')", [&id])?;
                id
            }
        };
        let options: Vec<(&str, String)> = vec![
            ("installed", "true".into()),
            ("site_name", site_name.clone()),
            (
                "site_description",
                if site_desc.is_empty() {
                    "一个轻量可扩展的博客系统".into()
                } else {
                    site_desc.clone()
                },
            ),
            ("site_url", site_url.clone()),
            ("posts_per_page", posts_per_page.to_string()),
            ("posts_order", posts_order.clone()),
            ("excerpt_length", excerpt_length.to_string()),
            ("excerpt_type", excerpt_type.clone()),
            ("allow_register", allow_register.to_string()),
            ("comment_moderation", comment_moderation.to_string()),
            ("comments_disabled", comments_disabled.to_string()),
            ("comments_per_page", comments_per_page.to_string()),
            ("comment_display", comment_display.clone()),
            ("active_theme", theme_id.clone()),
            ("permalink", permalink.clone()),
            ("page_pattern", page_pattern.clone()),
            ("category_prefix", category_prefix.clone()),
            ("tag_prefix", tag_prefix.clone()),
            ("archive_path", archive_path.clone()),
            ("search_path", search_path.clone()),
        ];
        for (k, v) in options {
            let exists: Option<String> = conn
                .query_row("SELECT id FROM options WHERE key=?1", [&k], |r| r.get(0))
                .optional()?;
            if exists.is_some() {
                conn.execute(
                    "UPDATE options SET value=?1, updated_at=?2 WHERE key=?3",
                    params![v, now, k],
                )?;
            } else {
                conn.execute(
                    "INSERT INTO options (id, key, value, autoload) VALUES (?1,?2,?3,1)",
                    params![uid(), k, v],
                )?;
            }
        }
        conn.execute("UPDATE themes SET active=0", [])?;
        let existing: Option<String> = conn
            .query_row(
                "SELECT id FROM themes WHERE theme_id=?1",
                [&theme_id],
                |r| r.get(0),
            )
            .optional()?;
        if existing.is_some() {
            conn.execute(
                "UPDATE themes SET name=?1, version=?2, active=1, config=?3 WHERE theme_id=?4",
                params![
                    theme_name,
                    theme_version,
                    merged_theme_config.to_string(),
                    theme_id
                ],
            )?;
        } else {
            conn.execute("INSERT INTO themes (id, theme_id, name, version, active, config) VALUES (?1,?2,?3,?4,1,?5)",
                params![uid(), theme_id, theme_name, theme_version, merged_theme_config.to_string()])?;
        }
        let post_count: i64 = conn.query_row("SELECT COUNT(*) FROM posts", [], |r| r.get(0))?;
        if post_count == 0 {
            let content = r#"欢迎使用 **lill** —— 一个轻量、可扩展、前后端分离的博客系统。

这是系统为你准备的默认文章。你可以直接编辑它，或删除后开始写作。

## 快速上手

- **后台地址**：`/admin/`
- **发布说说**：`/moments/`
- **更换主题**：后台 → 外观，切换主题并进入主题专属设置
- **发布文章**：后台 → 文章 → 新建文章

## 开始写作

现在，去写下你的第一篇文章吧。"#;
            let pid = uid();
            let excerpt = plain_text(content).chars().take(200).collect::<String>();
            conn.execute(
                r#"INSERT INTO posts (id, title, slug, content, html_content, excerpt, excerpt_auto, type, status, visibility, published_at, author_id, category_id, created_at, updated_at)
                   VALUES (?1,'Hello World','hello-world',?2,?3,?4,1,'post','published','public',?5,?6,?7,?5,?5)"#,
                params![pid, content, render_md(content), excerpt, now, admin_id, cat_id],
            )?;
        }
        Ok(())
    })();
    match result {
        Ok(()) => {
            let _ = conn.execute("COMMIT", []);
            drop(conn);
            ctx.bump_render_version();
            let csrf = generate_csrf();
            let token = sign_jwt(
                &ctx.cfg.jwt_secret,
                &admin_id,
                &admin_user,
                "admin",
                &csrf,
                0,
                7 * 24 * 3600 * 1000,
            );
            Ok(Json(json!({
                "code": 0, "message": "ok",
                "data": {
                    "installed": true,
                    "token": token,
                    "csrfToken": csrf,
                    "user": {"id": admin_id, "username": admin_user, "nickname": admin_user, "email": admin_email, "role": "admin"},
                    "theme": {"id": theme_id, "name": theme_name, "version": theme_version},
                    "summary": {
                        "siteName": site_name, "siteUrl": site_url, "adminUsername": admin_user,
                        "themeId": theme_id, "themeName": theme_name, "postsPerPage": posts_per_page,
                        "postsOrder": posts_order, "commentsEnabled": !comments_disabled,
                        "commentModeration": comment_moderation, "permalink": permalink,
                    }
                }
            })))
        }
        Err(e) => {
            let _ = conn.execute("ROLLBACK", []);
            Err(err(500, format!("安装失败：{}", e)))
        }
    }
}
