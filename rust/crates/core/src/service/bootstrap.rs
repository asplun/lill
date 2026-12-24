use super::*;

#[derive(Default, Clone, Copy)]
pub struct BootstrapQuery<'a> {
    pub path: Option<&'a str>,
    pub type_param: Option<&'a str>,
    pub slug_param: Option<&'a str>,
    pub page: i64,
    pub q: &'a str,
    pub month: &'a str,
    pub cat: &'a str,
    pub comment_page: Option<i64>,
    pub comment_sort: Option<&'a str>,
    pub cookie: Option<&'a str>,
}

fn add_moment_cat(out: &mut Vec<(String, String)>, name: &str, slug: &str) {
    let n = name.trim();
    let s = slug.trim();
    if n.is_empty() && s.is_empty() {
        return;
    }
    let name = if n.is_empty() { s.to_string() } else { n.to_string() };
    let slug = if s.is_empty() {
        name.to_lowercase().replace(' ', "-")
    } else {
        s.to_string()
    };
    if !out.iter().any(|(_, x)| x == &slug) {
        out.push((name, slug));
    }
}

fn parse_moment_categories(cfg: &Value) -> Vec<(String, String)> {
    let raw = cfg.get("momentCategories").cloned().unwrap_or(Value::Null);
    let mut out: Vec<(String, String)> = Vec::new();
    let from_array = |arr: &Vec<Value>, out: &mut Vec<(String, String)>| {
        for item in arr {
            match item {
                Value::String(line) => {
                    let mut parts = line.splitn(2, '|');
                    let name = parts.next().unwrap_or("").trim();
                    let slug = parts.next().unwrap_or("").trim();
                    add_moment_cat(out, name, slug);
                }
                Value::Object(o) => {
                    let name = o.get("name").and_then(|v| v.as_str()).unwrap_or("");
                    let slug = o.get("slug").and_then(|v| v.as_str()).unwrap_or("");
                    add_moment_cat(out, name, slug);
                }
                _ => {}
            }
        }
    };
    match raw {
        Value::String(s) => {
            let t = s.trim();
            if t.starts_with('[') {
                if let Ok(Value::Array(arr)) = serde_json::from_str::<Value>(t) {
                    from_array(&arr, &mut out);
                }
            } else {
                for line in t.lines() {
                    let line = line.trim();
                    if line.is_empty() || line.starts_with('#') {
                        continue;
                    }
                    let mut parts = line.splitn(2, '|');
                    let name = parts.next().unwrap_or("").trim();
                    let slug = parts.next().unwrap_or("").trim();
                    add_moment_cat(&mut out, name, slug);
                }
            }
        }
        Value::Array(arr) => from_array(&arr, &mut out),
        _ => {}
    }
    out
}

fn effective_moment_cat(moment: &Value, fallback_mood: bool) -> String {
    let cat = moment
        .get("cat")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim();
    if !cat.is_empty() {
        return cat.to_string();
    }
    if fallback_mood {
        return moment
            .get("mood")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
    }
    String::new()
}

fn build_moment_categories(
    conn: &Connection,
    cfg: &Value,
    moments: Option<&[Value]>,
) -> Vec<Value> {
    let configured = parse_moment_categories(cfg);
    let fallback = configured.is_empty();
    let mut items: Vec<(String, String, i64)> = Vec::new();
    if !fallback {
        for (name, slug) in &configured {
            items.push((name.clone(), slug.clone(), 0));
        }
    }
    match moments {
        Some(list) => {
            for m in list {
                let cat = effective_moment_cat(m, fallback);
                if cat.is_empty() {
                    continue;
                }
                if let Some(it) = items.iter_mut().find(|(_, s, _)| s == &cat) {
                    it.2 += 1;
                } else if fallback {
                    items.push((cat.clone(), cat.clone(), 1));
                }
            }
        }
        None => {
            let sql = if fallback {
                "SELECT COALESCE(mood,'') AS c, COUNT(*) FROM moments WHERE status='published' AND visibility='public' AND COALESCE(cat,'')='' AND COALESCE(mood,'')<>'' GROUP BY mood ORDER BY MAX(created_at) DESC, mood ASC"
            } else {
                "SELECT COALESCE(cat,'') AS c, COUNT(*) FROM moments WHERE status='published' AND visibility='public' AND COALESCE(cat,'')<>'' GROUP BY cat ORDER BY COUNT(*) DESC, cat ASC"
            };
            let mut extra: Vec<(String, i64)> = Vec::new();
            if let Ok(mut stmt) = conn.prepare(sql)
                && let Ok(rows) = stmt.query_map([], |r| {
                    Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))
                })
            {
                for (c, n) in rows.flatten() {
                    let c = c.trim().to_string();
                    if c.is_empty() {
                        continue;
                    }
                    if let Some(it) = items.iter_mut().find(|(_, s, _)| s == &c) {
                        it.2 = n;
                    } else if fallback {
                        extra.push((c, n));
                    }
                }
            }
            for (c, n) in extra {
                items.push((c.clone(), c, n));
            }
        }
    }
    items
        .into_iter()
        .map(|(name, slug, count)| json!({"name": name, "slug": slug, "count": count}))
        .collect()
}

pub fn build_bootstrap(
    ctx: &AppCtx,
    conn: &Connection,
    params: &BootstrapQuery<'_>,
) -> (u16, Value) {
    let data = load_public_data(ctx, conn);
    let mut page_type = params.type_param.unwrap_or("index").to_string();
    let mut slug = params.slug_param.unwrap_or("").to_string();
    let front_path = params.path.unwrap_or("").to_string();
    let page = params.page.max(1);
    let q = params.q;
    let month = params.month;
    let moment_cat_query = params.cat.trim();
    let comment_page = params.comment_page;
    let comment_sort = params.comment_sort;
    if !front_path.is_empty() {
        let ap = data.permalinks.archive_path.clone();
        let sp = data.permalinks.search_path.clone();
        let builtin = match front_path.as_str() {
            "/" => Some("index"),
            p if p == ap || p == format!("{}/", ap) || p == "/archive" || p == "/archive/" => {
                Some("archive")
            }
            p if p == sp || p == format!("{}/", sp) || p == "/search" || p == "/search/" => {
                Some("search")
            }
            "/moments" | "/moments/" => Some("moments"),
            _ => None,
        };
        if let Some(t) = builtin {
            page_type = t.to_string();
            slug.clear();
        } else if let Some(rest) = front_path
            .strip_prefix("/search/")
            .or_else(|| front_path.strip_prefix("/index.php/search/"))
        {
            page_type = "search".into();
            slug.clear();
            let _ = rest;
        } else if let Some(rest) = front_path.strip_prefix("/index.php/") {
            if let Some((t, s)) = resolve_permalink(conn, &format!("/{}", rest), &data.permalinks) {
                page_type = t;
                slug = s;
            } else {
                page_type = "404".into();
                slug.clear();
            }
        } else if let Some(rest) = front_path
            .strip_prefix("/moments/")
            .or_else(|| front_path.strip_prefix("/moment/"))
        {
            let id = rest.trim_matches('/');
            if !id.is_empty() && !id.contains('/') {
                page_type = "moment".into();
                slug = id.to_string();
            } else {
                page_type = "404".into();
                slug.clear();
            }
        } else if let Some((t, s)) = resolve_permalink(conn, &front_path, &data.permalinks) {
            page_type = t;
            slug = s;
        } else {
            // Check virtual theme page templates (e.g. /page/bangumi -> page-bangumi.html)
            let norm_front = front_path.trim_end_matches('/');
            let matched_tpl_slug = data.page_templates.iter().find_map(|t| {
                let key = t["key"].as_str()?;
                let tpl_slug = key.strip_prefix("page-")?;
                if tpl_slug.is_empty() {
                    return None;
                }
                let expected = page_path(conn, &json!({"slug": tpl_slug}), &data.permalinks);
                let expected_norm = expected.trim_end_matches('/');
                if norm_front == expected_norm
                    || norm_front == format!("/page/{tpl_slug}")
                    || norm_front == format!("/{tpl_slug}.html")
                {
                    Some(tpl_slug.to_string())
                } else {
                    None
                }
            });
            if let Some(tpl_slug) = matched_tpl_slug {
                page_type = "page".into();
                slug = tpl_slug;
            } else if let Some(file) = front_path
                .strip_prefix('/')
                .and_then(|p| p.strip_suffix(".html"))
            {
                if !file.contains('/') {
                    let page_exists: i64 = conn.query_row(&format!("SELECT COUNT(*) FROM posts p WHERE p.type='page' AND p.slug=?1 AND {PUBLIC_WHERE}"), [file], |r| r.get(0)).unwrap_or(0);
                    if page_exists > 0 {
                        page_type = "page".into();
                        slug = file.to_string();
                    } else {
                        page_type = "404".into();
                        slug.clear();
                    }
                } else {
                    page_type = "404".into();
                    slug.clear();
                }
            } else {
                page_type = "404".into();
                slug.clear();
            }
        }
    }
    // archives.html legacy page
    let is_archives_page = page_type == "page"
        && slug == "archives"
        && (front_path.is_empty() || front_path.eq_ignore_ascii_case("/archives.html"));
    if is_archives_page {
        page_type = "archive".into();
        slug.clear();
    }

    let cats = list_categories(conn, &data.permalinks);
    let tags = list_tags(conn, &data.permalinks);
    let nav = navigation_items(conn, &data, &cats, &page_type, &slug);
    let recent_posts = list_posts(
        conn,
        &data,
        &ListQuery {
            page: 1,
            page_size: 5,
            kind: "post".into(),
            category_slug: None,
            tag: None,
            keyword: None,
            month: None,
            full: false,
        },
    )
    .0;
    let hot_posts = list_hot_posts(conn, &data, 5);
    let archives = list_archives(conn);
    let recent_comments = list_recent_comments(conn, 5);
    let hot_tags: Vec<Value> = {
        let mut t = tags.clone();
        t.sort_by_key(|x| -(x["post_count"].as_i64().unwrap_or(0)));
        t.into_iter().take(10).collect()
    };
    let sidebar = json!({
        "recentPosts": recent_posts,
        "categories": cats,
        "tags": tags,
        "archives": archives,
        "recentComments": recent_comments,
        "hotPosts": hot_posts,
        "hotTags": hot_tags,
        "widgets": { "left": [], "right": [] },
    });

    // Theme navigation extension: default theme picks configured navigation keys from candidates.
    let selected_keys: Vec<String> = data
        .public_config
        .get("navigation")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(String::from))
                .collect()
        })
        .unwrap_or_else(|| vec!["index".into(), "moments".into(), "archive".into()]);
    let selected_nav: Vec<Value> =
        if data.theme_id == "default" || data.public_config.get("navigation").is_some() {
            selected_keys
                .iter()
                .filter_map(|key| {
                    nav.iter()
                        .find(|item| item["key"].as_str() == Some(key.as_str()))
                        .cloned()
                })
                .collect()
        } else {
            nav.clone()
        };
    let mut theme_value = data.public_config.clone();
    if let Some(obj) = theme_value.as_object_mut() {
        obj.insert("extension".into(), json!({ "navigation": selected_nav }));
    }

    let comment_total: i64 = conn.query_row(
        &format!("SELECT COUNT(*) FROM comments c JOIN posts p ON p.id=c.post_id WHERE c.status='approved' AND {PUBLIC_WHERE}"),
        [], |r| r.get(0),
    ).unwrap_or(0);
    let post_total: i64 = conn
        .query_row(
            &format!("SELECT COUNT(*) FROM posts p WHERE p.type='post' AND {PUBLIC_WHERE}"),
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);

    let default_page_url = match page_type.as_str() {
        "index" => "/".to_string(),
        "category" => format!(
            "{}/",
            data.permalinks
                .category_prefix
                .replace("{slug}", &slug)
                .trim_end_matches('/')
        ),
        "tag" => format!(
            "{}/",
            data.permalinks
                .tag_prefix
                .replace("{slug}", &slug)
                .trim_end_matches('/')
        ),
        "search" => data.permalinks.search_path.clone(),
        "archive" => data.permalinks.archive_path.clone(),
        "moments" => "/moments".to_string(),
        "moment" => format!("/moments/{}", slug),
        _ => format!("/{}/", page_type),
    };
    let mut page_info = json!({
        "type": page_type,
        "slug": slug,
        "url": if front_path.is_empty() { default_page_url } else { front_path.clone() },
        "title": "",
        "query": { "page": page, "q": q, "month": month, "cat": moment_cat_query },
    });
    if is_archives_page {
        page_info["template"] = json!("archive");
        page_info["url"] = json!(if front_path.is_empty() {
            "/archives.html".to_string()
        } else {
            front_path.clone()
        });
    }
    let mut data_map = Map::new();
    if is_archives_page {
        data_map.insert("legacyArchives".into(), json!(true));
    }
    data_map.insert("commentTotal".into(), json!(comment_total));
    data_map.insert("postTotal".into(), json!(post_total));

    let mut status: u16 = 200;
    match page_type.as_str() {
        "post" | "page" => {
            let mut post_opt = get_post_detail(conn, &data, &page_type, &slug, false);
            let mut unlocked_view = false;
            if let Some(p) = post_opt.as_ref()
                && p.get("passwordRequired").and_then(|v| v.as_bool()) == Some(true)
                && let Some(id) = p.get("id").and_then(|v| v.as_str())
                && post_is_unlocked(conn, id, params.cookie)
            {
                post_opt = get_post_detail(conn, &data, &page_type, &slug, true);
                unlocked_view = true;
            }
            let _ = unlocked_view;
            let post_opt = post_opt.filter(|p| {
                p.get("visibility").and_then(|v| v.as_str()) != Some("private")
            });
            if let Some(post) = post_opt {
                let password_required = post
                    .get("passwordRequired")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                page_info["title"] = json!(post["title"]);
                if password_required {
                    data_map.insert("post".into(), post);
                } else {
                    if page_type == "page" {
                        let tpl_key = post["template"].as_str().unwrap_or("");
                        if !tpl_key.is_empty()
                            && data
                                .page_templates
                                .iter()
                                .any(|t| t["key"].as_str() == Some(tpl_key))
                        {
                            data_map.insert("pageTemplate".into(), json!(tpl_key));
                            page_info["template"] = json!(tpl_key);
                        }
                    }
                    let post_id = post["id"].as_str().unwrap_or("").to_string();
                    let comments = read_comments(
                        conn,
                        &post_id,
                        comment_page,
                        if page_type == "page" { Some(500) } else { None },
                        comment_sort,
                    );
                    data_map.insert("comments".into(), comments["items"].clone());
                    data_map.insert("commentFlat".into(), comments["commentFlat"].clone());
                    data_map.insert("commentSort".into(), comments["sort"].clone());
                    data_map.insert("commentDisplay".into(), comments["display"].clone());
                    data_map.insert("commentMeta".into(), comments["meta"].clone());
                    data_map.insert(
                        "commentAllowed".into(),
                        json!(comments_allowed(conn, &post_id)),
                    );
                    data_map.insert("post".into(), post);
                }
            } else if page_type == "page"
                && let Some(tpl) = data.page_templates.iter().find(|t| {
                    t["key"].as_str() == Some(format!("page-{}", slug).as_str())
                })
            {
                let tpl_key = tpl["key"].as_str().unwrap_or("").to_string();
                let tpl_name = tpl["name"].as_str().unwrap_or(&slug).to_string();
                let page_url = if front_path.is_empty() {
                    page_path(conn, &json!({"slug": slug}), &data.permalinks)
                } else {
                    front_path.clone()
                };
                let virtual_post = json!({
                    "id": format!("tpl-{}", slug),
                    "slug": slug,
                    "title": tpl_name,
                    "type": "page",
                    "status": "published",
                    "template": tpl_key,
                    "content": "",
                    "html_content": "",
                    "excerpt": "",
                    "fields": "{}",
                    "url": page_url,
                    "route": page_url,
                });
                page_info["title"] = json!(tpl_name);
                page_info["template"] = json!(tpl_key);
                data_map.insert("pageTemplate".into(), json!(tpl_key));
                data_map.insert("comments".into(), json!([]));
                data_map.insert("commentFlat".into(), json!([]));
                data_map.insert("commentAllowed".into(), json!(false));
                data_map.insert("post".into(), virtual_post);
            } else if front_path.is_empty() {
                return (404, json!({"error":"内容不存在"}));
            } else {
                page_type = "404".into();
                slug.clear();
                page_info["type"] = json!("404");
                page_info["slug"] = json!("");
                page_info["title"] = json!("页面没找到");
                page_info["url"] = json!(front_path);
                data_map.insert("notFound".into(), json!(true));
                status = 404;
            }
        }
        "archive" => {
            let (posts, words) = list_archive_posts(
                conn,
                &data,
                if month.is_empty() { None } else { Some(month) },
            );
            let mut groups_map: BTreeMap<String, Vec<Value>> = BTreeMap::new();
            for p in &posts {
                let ym = p["published_at"]
                    .as_str()
                    .unwrap_or("")
                    .chars()
                    .take(7)
                    .collect::<String>();
                let ym = if ym.is_empty() {
                    "未知".to_string()
                } else {
                    ym
                };
                groups_map.entry(ym).or_default().push(p.clone());
            }
            let groups: Vec<Value> = groups_map
                .into_iter()
                .rev()
                .map(|(ym, posts)| json!({"ym": ym, "count": posts.len(), "posts": posts}))
                .collect();
            data_map.insert("groups".into(), json!(groups));
            data_map.insert("month".into(), json!(month));
            data_map.insert("posts".into(), json!(posts));
            data_map.insert("archWords".into(), json!(words));
            data_map.insert(
                "archWordsText".into(),
                json!(if words >= 10000 {
                    format!("{:.1} 万字", words as f64 / 10000.0)
                } else {
                    format!("{} 字", words)
                }),
            );
            page_info["title"] = json!(if month.is_empty() {
                "归档".to_string()
            } else {
                format!("归档：{}", month)
            });
        }
        "moment" => {
            if let Some(mut moment) = public_moment(conn, &slug) {
                let moment_cats = build_moment_categories(conn, &data.public_config, None);
                let fallback_mood = parse_moment_categories(&data.public_config).is_empty();
                let eff = effective_moment_cat(&moment, fallback_mood);
                if let Some(obj) = moment.as_object_mut() {
                    obj.insert("cat".into(), json!(eff));
                    if let Some(name) = moment_cats
                        .iter()
                        .find(|c| c["slug"].as_str() == Some(eff.as_str()))
                        .and_then(|c| c["name"].as_str())
                    {
                        obj.insert("cat_name".into(), json!(name));
                    }
                }
                let raw = moment["content"].as_str().unwrap_or("");
                let first = raw.lines().next().unwrap_or("").trim();
                let short: String = first.chars().take(36).collect();
                page_info["title"] = json!(if short.is_empty() { "说说".to_string() } else { short });
                data_map.insert("moment".into(), moment);
                data_map.insert("momentComments".into(), json!(public_moment_comments(conn, &slug)));
            } else {
                page_type = "404".into();
                slug.clear();
                page_info["type"] = json!("404");
                page_info["slug"] = json!("");
                page_info["title"] = json!("页面没找到");
                page_info["url"] = json!(front_path);
                data_map.insert("notFound".into(), json!(true));
                status = 404;
            }
        }
        "category" => {
            let cat = cats
                .iter()
                .find(|c| c["slug"].as_str() == Some(slug.as_str()))
                .cloned();
            match cat {
                Some(cat) => {
                    let (posts, meta) = list_posts(
                        conn,
                        &data,
                        &ListQuery {
                            page,
                            page_size: data.reading.posts_per_page,
                            kind: "post".into(),
                            category_slug: Some(slug.clone()),
                            tag: None,
                            keyword: None,
                            month: None,
                            full: false,
                        },
                    );
                    data_map.insert("category".into(), cat.clone());
                    data_map.insert("posts".into(), json!(posts));
                    data_map.insert("pagination".into(), meta);
                    page_info["title"] =
                        json!(format!("分类 {}", cat["name"].as_str().unwrap_or("")));
                }
                None => {
                    page_type = "404".into();
                    page_info["type"] = json!("404");
                    status = 404;
                    data_map.insert("notFound".into(), json!(true));
                }
            }
        }
        "tag" => {
            let tag = tags
                .iter()
                .find(|t| t["slug"].as_str() == Some(slug.as_str()))
                .cloned();
            match tag {
                Some(tag) => {
                    let (posts, meta) = list_posts(
                        conn,
                        &data,
                        &ListQuery {
                            page,
                            page_size: data.reading.posts_per_page,
                            kind: "post".into(),
                            category_slug: None,
                            tag: Some(slug.clone()),
                            keyword: None,
                            month: None,
                            full: false,
                        },
                    );
                    data_map.insert("tag".into(), tag.clone());
                    data_map.insert("posts".into(), json!(posts));
                    data_map.insert("pagination".into(), meta);
                    page_info["title"] =
                        json!(format!("标签 {}", tag["name"].as_str().unwrap_or("")));
                }
                None => {
                    page_type = "404".into();
                    page_info["type"] = json!("404");
                    status = 404;
                    data_map.insert("notFound".into(), json!(true));
                }
            }
        }
        "moments" => {
            // 拉取全部说说（含后台「内容模板 → 动态」的文章），统一按说说分类过滤后再分页
            let (mut moments, _) = public_moments_filtered(conn, 1, 100, None);
            let (posts, _) = list_posts(
                conn,
                &data,
                &ListQuery {
                    page: 1,
                    page_size: 100,
                    kind: "post".into(),
                    category_slug: None,
                    tag: None,
                    keyword: None,
                    month: None,
                    full: false,
                },
            );
            let mut extra: Vec<Value> = Vec::new();
            for post in posts {
                let raw_fields = post.get("fields").and_then(|v| v.as_str()).unwrap_or("{}");
                let fields: Value = serde_json::from_str(raw_fields).unwrap_or_else(|_| json!({}));
                let raw_type = fields
                    .get("contentType")
                    .or_else(|| fields.get("xContentType"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim()
                    .to_lowercase();
                let category = post
                    .get("category_slug")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_lowercase();
                let is_moment = raw_type == "moment"
                    || (raw_type.is_empty() && matches!(category.as_str(), "moments" | "moment"));
                if !is_moment {
                    continue;
                }
                let text = |key: &str| -> Option<String> {
                    fields
                        .get(key)
                        .and_then(|v| v.as_str())
                        .map(|s| s.trim().to_string())
                        .filter(|s| !s.is_empty())
                };
                let cover = post
                    .get("cover_image")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.is_empty())
                    .map(String::from)
                    .or_else(|| text("cover"))
                    .or_else(|| text("xGalleryCover"))
                    .or_else(|| text("videoPoster"));
                let images = cover.map(|c| vec![c]).unwrap_or_default();
                let content = post
                    .get("excerpt")
                    .and_then(|v| v.as_str())
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
                    .or_else(|| text("note"))
                    .unwrap_or_default();
                let mood = text("mediaMeta").or_else(|| text("note"));
                let moment_cat = text("moment_cat").or_else(|| text("cat")).unwrap_or_default();
                extra.push(json!({
                    "id": post.get("id").cloned().unwrap_or(Value::Null),
                    "kind": "post",
                    "title": post.get("title").cloned().unwrap_or(Value::Null),
                    "permalink": post.get("route").or_else(|| post.get("url")).cloned().unwrap_or(Value::Null),
                    "content": content,
                    "images": images,
                    "location": "",
                    "mood": mood,
                    "cat": moment_cat,
                    "author": post.get("author_nickname").cloned().unwrap_or(Value::Null),
                    "author_avatar": Value::Null,
                    "likes": post.get("likes").cloned().unwrap_or(json!(0)),
                    "view_count": post.get("view_count").cloned().unwrap_or(json!(0)),
                    "comment_count": post.get("comment_count").cloned().unwrap_or(json!(0)),
                    "created_at": post.get("published_at").or_else(|| post.get("created_at")).cloned().unwrap_or(Value::Null),
                }));
            }
            moments.extend(extra);
            moments.sort_by(|a, b| {
                let ka = a.get("created_at").and_then(|v| v.as_str()).unwrap_or("");
                let kb = b.get("created_at").and_then(|v| v.as_str()).unwrap_or("");
                kb.cmp(ka)
            });
            let moment_cats = build_moment_categories(conn, &data.public_config, Some(&moments));
            let fallback_mood = parse_moment_categories(&data.public_config).is_empty();
            for m in moments.iter_mut() {
                let eff = effective_moment_cat(m, fallback_mood);
                if let Some(obj) = m.as_object_mut() {
                    obj.insert("cat".into(), json!(eff));
                    if let Some(name) = moment_cats
                        .iter()
                        .find(|c| c["slug"].as_str() == Some(eff.as_str()))
                        .and_then(|c| c["name"].as_str())
                    {
                        obj.insert("cat_name".into(), json!(name));
                    }
                }
            }
            data_map.insert("momentCategories".into(), json!(moment_cats));
            data_map.insert("momentCategoriesCustom".into(), json!(!fallback_mood));
            if !moment_cat_query.is_empty() {
                moments.retain(|m| effective_moment_cat(m, fallback_mood) == moment_cat_query);
            }
            let total = moments.len();
            let page_size = 20usize;
            let start = ((page as usize).saturating_sub(1)) * page_size;
            let page_items: Vec<Value> = if start >= total {
                Vec::new()
            } else {
                moments[start..(start + page_size).min(total)].to_vec()
            };
            data_map.insert("moments".into(), json!(page_items));
            data_map.insert(
                "pagination".into(),
                crate::util::page_meta(total as i64, page, 20, true),
            );
            page_info["title"] = json!("说说");
        }
        "search" => {
            let (posts, meta) = list_posts(
                conn,
                &data,
                &ListQuery {
                    page,
                    page_size: data.reading.posts_per_page,
                    kind: "post".into(),
                    category_slug: None,
                    tag: None,
                    keyword: if q.is_empty() {
                        None
                    } else {
                        Some(q.to_string())
                    },
                    month: None,
                    full: false,
                },
            );
            data_map.insert("keyword".into(), json!(q));
            data_map.insert("posts".into(), json!(posts));
            data_map.insert("pagination".into(), meta);
            page_info["title"] = json!(if q.is_empty() {
                "搜索".to_string()
            } else {
                format!("搜索 {}", q)
            });
        }
        "index" => {
            let (posts, meta) = list_posts(
                conn,
                &data,
                &ListQuery {
                    page,
                    page_size: data.reading.posts_per_page,
                    kind: "post".into(),
                    category_slug: None,
                    tag: None,
                    keyword: None,
                    month: None,
                    full: data.theme_config.get("home_mode").and_then(|v| v.as_str())
                        == Some("full"),
                },
            );
            data_map.insert("posts".into(), json!(posts));
            data_map.insert("pagination".into(), meta);
            page_info["title"] = json!(
                data.options
                    .get("site_name")
                    .cloned()
                    .unwrap_or_else(|| "首页".into())
            );
        }
        _ => {
            page_type = "404".into();
            page_info["type"] = json!("404");
            page_info["title"] = json!("页面没找到");
            status = 404;
            data_map.insert("notFound".into(), json!(true));
        }
    }
    if !data_map.contains_key("momentCategories") {
        data_map.insert(
            "momentCategories".into(),
            json!(build_moment_categories(conn, &data.public_config, None)),
        );
    }
    if !data_map.contains_key("momentCategoriesCustom") {
        data_map.insert(
            "momentCategoriesCustom".into(),
            json!(!parse_moment_categories(&data.public_config).is_empty()),
        );
    }
    if page_type == "404" {
        page_info["type"] = json!("404");
        page_info["slug"] = json!("");
        page_info["title"] = json!("页面没找到");
        status = 404;
    }
    page_info["type"] = json!(page_type);

    let site_url = data.options.get("site_url").cloned().unwrap_or_default();
    let year = chrono::Utc::now().format("%Y").to_string();
    let site = json!({
        "name": data.options.get("site_name").cloned().unwrap_or_else(|| "lill 博客".into()),
        "description": data.options.get("site_description").cloned().unwrap_or_default(),
        "url": site_url.trim_end_matches('/'),
        "year": year,
    });
    let nav_menu = build_nav_menu(&theme_value, &page_info);
    if let Some(obj) = theme_value.as_object_mut() {
        obj.insert("navMenu".into(), json!(nav_menu));
    }
    let data_value = Value::Object(data_map);
    let mut view = json!({
        "options": public_options_value(&data),
        "site": site,
        "theme": theme_value,
        "themeId": data.theme_id,
        "themeMeta": data.theme_meta,
        "themeAssets": data.theme_assets,
        "pageTemplates": data.page_templates,
        "nav": nav,
        "sidebar": sidebar,
        "page": page_info,
        "data": data_value,
    });
    // Flatten data keys to top-level for the template engine (mirrors renderer buildScope).
    if let (Some(view_obj), Some(data_obj)) = (view.as_object_mut(), data_value.as_object()) {
        for (k, v) in data_obj {
            view_obj.insert(k.clone(), v.clone());
        }
    }
    (status, view)
}

pub fn list_publish_paths(ctx: &AppCtx, conn: &Connection) -> (String, Vec<String>) {
    let data = load_public_data(ctx, conn);
    let mut paths: HashSet<String> = HashSet::new();
    paths.insert("/".into());
    paths.insert(data.permalinks.archive_path.clone());
    paths.insert(data.permalinks.search_path.clone());
    paths.insert("/moments".into());
    let sql = format!(
        "SELECT p.id, p.title, p.slug, p.type, p.published_at, p.created_at, p.parent_id, p.category_id, c.slug AS category_slug FROM posts p LEFT JOIN categories c ON c.id=p.category_id WHERE {PUBLIC_WHERE}"
    );
    if let Ok(mut stmt) = conn.prepare(&sql)
        && let Ok(rows) = stmt.query_map([], |r| {
            let kind: String = r.get("type")?;
            let id: String = r.get("id")?;
            let slug: String = r.get("slug")?;
            let published_at: Option<String> = r.get("published_at")?;
            let created_at: Option<String> = r.get("created_at")?;
            let parent_id: Option<String> = r.get("parent_id")?;
            let category_slug: Option<String> = r.get("category_slug")?;
            Ok((
                kind,
                id,
                slug,
                published_at,
                created_at,
                parent_id,
                category_slug,
            ))
        })
    {
        for (kind, id, slug, published_at, created_at, parent_id, category_slug) in rows.flatten() {
            let item = json!({"id": id, "slug": slug, "published_at": published_at, "created_at": created_at, "parent_id": parent_id, "category_slug": category_slug});
            if kind == "page" {
                paths.insert(page_path(conn, &item, &data.permalinks));
            } else {
                paths.insert(permalink_path(
                    "post",
                    &item,
                    category_slug.as_deref(),
                    &data.permalinks,
                ));
            }
        }
    }
    for t in &data.page_templates {
        if let Some(key) = t["key"].as_str()
            && let Some(slug) = key.strip_prefix("page-")
            && !slug.is_empty()
        {
            paths.insert(page_path(conn, &json!({"slug": slug}), &data.permalinks));
        }
    }
    for c in list_categories(conn, &data.permalinks) {
        if let Some(u) = c["route"].as_str() {
            paths.insert(u.to_string());
        }
    }
    for t in list_tags(conn, &data.permalinks) {
        if let Some(u) = t["route"].as_str() {
            paths.insert(u.to_string());
        }
    }
    let mut out: Vec<String> = paths.into_iter().collect();
    out.sort();
    (data.theme_id, out)
}


// ─── Theme navigation menu (one level of submenus) ───

fn nav_theme_url(theme: &Value, key: &str, fallback: &str) -> String {
    theme
        .get(key)
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .unwrap_or(fallback)
        .to_string()
}

fn sanitize_nav_href(raw: &str) -> String {
    let s = raw.trim();
    if s.is_empty() || s.chars().any(|c| c.is_control()) {
        return String::new();
    }
    let lower = s.to_ascii_lowercase();
    if lower.starts_with("javascript:")
        || lower.starts_with("data:")
        || lower.starts_with("vbscript:")
    {
        return String::new();
    }
    s.chars().take(300).collect()
}

fn sanitize_nav_label(raw: &str) -> String {
    raw.trim().chars().take(40).collect()
}

fn normalize_menu_path(raw: &str) -> String {
    let path = raw.trim().split(['?', '#']).next().unwrap_or("").trim();
    if path.is_empty() {
        return String::new();
    }
    let mut p = path.to_string();
    if !p.starts_with('/') {
        p.insert(0, '/');
    }
    let trimmed = p.trim_end_matches('/');
    if trimmed.is_empty() { "/".into() } else { trimmed.into() }
}

fn menu_href_path(href: &str) -> Option<String> {
    let s = href.trim();
    if s.is_empty() || s.starts_with('#') {
        return None;
    }
    let lower = s.to_ascii_lowercase();
    if lower.starts_with("http://")
        || lower.starts_with("https://")
        || lower.starts_with("//")
        || lower.starts_with("mailto:")
        || lower.starts_with("tel:")
    {
        return None;
    }
    Some(normalize_menu_path(s))
}

fn default_nav_menu(theme: &Value) -> Vec<Value> {
    let articles = nav_theme_url(theme, "articlesPageUrl", "/page/articles");
    let moments = nav_theme_url(theme, "momentsPageUrl", "/moments");
    let gallery = nav_theme_url(theme, "galleryPageUrl", "/page/gallery");
    let videos = nav_theme_url(theme, "videosPageUrl", "/page/videos");
    let music = nav_theme_url(theme, "musicPageUrl", "/page/music");
    let about = nav_theme_url(theme, "aboutPageUrl", "/page/about");
    vec![
        json!({"label": "首页", "href": "/", "children": []}),
        json!({"label": "文章", "href": articles, "children": []}),
        json!({"label": "动态", "href": moments, "children": []}),
        json!({"label": "相册", "href": gallery, "children": []}),
        json!({"label": "视频", "href": videos, "children": []}),
        json!({"label": "音乐", "href": music, "children": []}),
        json!({"label": "关于", "href": about, "children": []}),
    ]
}

fn parse_nav_menu_children(raw: Option<&Value>) -> Vec<Value> {
    let mut children = Vec::new();
    if let Some(arr) = raw.and_then(|v| v.as_array()) {
        for entry in arr.iter().take(16) {
            let label = sanitize_nav_label(entry.get("label").and_then(|v| v.as_str()).unwrap_or(""));
            if label.is_empty() {
                continue;
            }
            let href = sanitize_nav_href(entry.get("href").and_then(|v| v.as_str()).unwrap_or(""));
            children.push(json!({"label": label, "href": href}));
        }
    }
    children
}

fn parse_nav_menu(theme: &Value) -> Vec<Value> {
    let raw = theme.get("navMenuItems");
    let parsed: Option<Vec<Value>> = match raw {
        Some(Value::String(s)) if !s.trim().is_empty() => {
            serde_json::from_str::<Value>(s).ok().and_then(|v| v.as_array().cloned())
        }
        Some(Value::Array(arr)) => Some(arr.clone()),
        _ => None,
    };
    let Some(entries) = parsed else {
        return default_nav_menu(theme);
    };
    let mut out = Vec::new();
    for entry in entries.iter().take(24) {
        let label = sanitize_nav_label(entry.get("label").and_then(|v| v.as_str()).unwrap_or(""));
        if label.is_empty() {
            continue;
        }
        let href = sanitize_nav_href(entry.get("href").and_then(|v| v.as_str()).unwrap_or(""));
        let children = parse_nav_menu_children(entry.get("children"));
        out.push(json!({"label": label, "href": href, "children": children}));
    }
    out
}

fn menu_href_active(
    href: &str,
    page_type: &str,
    slug: &str,
    current_path: &str,
    theme: &Value,
) -> bool {
    let Some(path) = menu_href_path(href) else {
        return false;
    };
    let articles = normalize_menu_path(&nav_theme_url(theme, "articlesPageUrl", "/page/articles"));
    let moments = normalize_menu_path(&nav_theme_url(theme, "momentsPageUrl", "/moments"));
    let current = normalize_menu_path(current_path);
    match page_type {
        "index" => path == "/",
        "post" => path == articles || path == current,
        "moments" => path == moments || path == current,
        "moment" => {
            path == moments
                || path == current
                || (!moments.is_empty()
                    && current.starts_with(&format!("{}/", moments.trim_end_matches('/'))))
        }
        "archive" => path == current || path == "/archive" || path == "/archives.html",
        "search" => path == current || path == "/search",
        "category" | "tag" => path == current,
        "page" => {
            path == current
                || (slug == "articles" && path == articles)
                || (slug == "moments" && path == moments)
                || (slug == "gallery"
                    && path == normalize_menu_path(&nav_theme_url(theme, "galleryPageUrl", "/page/gallery")))
                || (slug == "videos"
                    && path == normalize_menu_path(&nav_theme_url(theme, "videosPageUrl", "/page/videos")))
                || (slug == "music"
                    && path == normalize_menu_path(&nav_theme_url(theme, "musicPageUrl", "/page/music")))
                || (slug == "about"
                    && path == normalize_menu_path(&nav_theme_url(theme, "aboutPageUrl", "/page/about")))
        }
        _ => path == current,
    }
}

fn build_nav_menu(theme: &Value, page_info: &Value) -> Vec<Value> {
    let mut items = parse_nav_menu(theme);
    let page_type = page_info.get("type").and_then(|v| v.as_str()).unwrap_or("index");
    let slug = page_info.get("slug").and_then(|v| v.as_str()).unwrap_or("");
    let current_path = page_info.get("url").and_then(|v| v.as_str()).unwrap_or("");
    for item in items.iter_mut() {
        let href = item.get("href").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let self_active = menu_href_active(&href, page_type, slug, current_path, theme);
        let mut child_active = false;
        if let Some(children) = item.get_mut("children").and_then(|v| v.as_array_mut()) {
            for child in children.iter_mut() {
                let chref = child.get("href").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let active = menu_href_active(&chref, page_type, slug, current_path, theme);
                if let Some(obj) = child.as_object_mut() {
                    obj.insert("active".into(), json!(active));
                }
                child_active = child_active || active;
            }
        }
        if let Some(obj) = item.as_object_mut() {
            obj.insert("active".into(), json!(self_active || child_active));
        }
    }
    items
}
