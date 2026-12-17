use super::*;

#[derive(Default, Clone, Copy)]
pub struct BootstrapQuery<'a> {
    pub path: Option<&'a str>,
    pub type_param: Option<&'a str>,
    pub slug_param: Option<&'a str>,
    pub page: i64,
    pub q: &'a str,
    pub month: &'a str,
    pub comment_page: Option<i64>,
    pub comment_sort: Option<&'a str>,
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
        } else if let Some((t, s)) = resolve_permalink(conn, &front_path, &data.permalinks) {
            page_type = t;
            slug = s;
        } else {
            // legacy /slug.html page aliases
            if let Some(file) = front_path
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
        _ => format!("/{}/", page_type),
    };
    let mut page_info = json!({
        "type": page_type,
        "slug": slug,
        "url": if front_path.is_empty() { default_page_url } else { front_path.clone() },
        "title": "",
        "query": { "page": page, "q": q, "month": month },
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
            if let Some(post) = get_post_detail(conn, &data, &page_type, &slug) {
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
            let (moments, meta) = public_moments(conn, page, 20);
            data_map.insert("moments".into(), json!(moments));
            data_map.insert("pagination".into(), meta);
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
