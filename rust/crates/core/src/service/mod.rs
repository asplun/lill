use crate::db::AppCtx;
use crate::permalinks::{PermalinkOptions, page_path, permalink_path, resolve_permalink};
use crate::themes::{
    public_theme_config, read_manifest, scan_page_templates, theme_assets, theme_config, theme_meta,
};
use crate::util::{bounded_pagination, make_excerpt, page_meta, strip_html};
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Map, Value, json};
use std::collections::{BTreeMap, HashSet};

const PUBLIC_WHERE: &str = "p.status = 'published' AND p.visibility = 'public' AND (p.password IS NULL OR p.password = '') AND (p.published_at IS NULL OR datetime(p.published_at) <= datetime('now'))";

#[derive(Clone, Debug)]
pub struct ReadingPolicy {
    pub posts_per_page: i64,
    pub excerpt_length: i64,
    pub excerpt_html: bool,
    pub posts_order: String,
    pub comments_per_page: i64,
    pub comment_display: String,
}

pub struct PublicData {
    pub options: BTreeMap<String, String>,
    pub permalinks: PermalinkOptions,
    pub theme_id: String,
    pub manifest: Option<Value>,
    pub saved_config: Value,
    pub theme_config: Value,
    pub public_config: Value,
    pub theme_meta: Value,
    pub theme_assets: Value,
    pub page_templates: Vec<Value>,
    pub reading: ReadingPolicy,
}

pub fn load_public_data(ctx: &AppCtx, conn: &Connection) -> PublicData {
    let mut options: BTreeMap<String, String> = BTreeMap::new();
    if let Ok(mut stmt) = conn.prepare("SELECT key, value FROM options")
        && let Ok(rows) =
            stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
    {
        for (k, v) in rows.flatten() {
            options.insert(k, v);
        }
    }
    let permalinks = PermalinkOptions::read(conn);
    let active: Option<(String, String)> = conn.query_row(
        "SELECT theme_id, COALESCE(config,'{}') FROM themes WHERE active=1 ORDER BY created_at ASC, rowid ASC LIMIT 1",
        [], |r| Ok((r.get(0)?, r.get(1)?)),
    ).optional().ok().flatten();
    let (theme_id, saved_raw) = active.unwrap_or_else(|| ("default".into(), "{}".into()));
    let saved_config: Value = serde_json::from_str(&saved_raw).unwrap_or_else(|_| json!({}));
    let manifest = read_manifest(&ctx.cfg, &theme_id);
    let theme_config = theme_config(manifest.as_ref(), &saved_config);
    let public_config = public_theme_config(manifest.as_ref(), &theme_config);
    let theme_meta = theme_meta(manifest.as_ref(), &theme_id);
    let theme_assets = theme_assets(&ctx.cfg, &theme_id, manifest.as_ref());
    let page_templates = scan_page_templates(&ctx.cfg, &theme_id, manifest.as_ref());

    let positive = |key: &str, default: i64| -> i64 {
        options
            .get(key)
            .and_then(|v| v.trim().parse::<i64>().ok())
            .filter(|v| *v > 0)
            .unwrap_or(default)
    };
    let theme_ppp = theme_config
        .get("posts_per_page")
        .and_then(|v| match v {
            Value::Number(n) => n.as_i64(),
            Value::String(s) => s.trim().parse::<i64>().ok(),
            _ => None,
        })
        .filter(|v| *v > 0);
    let reading = ReadingPolicy {
        posts_per_page: theme_ppp.unwrap_or_else(|| positive("posts_per_page", 10)),
        excerpt_length: positive("excerpt_length", 200),
        excerpt_html: options
            .get("excerpt_type")
            .map(|v| v == "html")
            .unwrap_or(false),
        posts_order: if options
            .get("posts_order")
            .map(|v| v == "title")
            .unwrap_or(false)
        {
            "title".into()
        } else {
            "date".into()
        },
        comments_per_page: positive("comments_per_page", 20),
        comment_display: if options
            .get("comment_display")
            .map(|v| v == "flat")
            .unwrap_or(false)
        {
            "flat".into()
        } else {
            "threaded".into()
        },
    };

    PublicData {
        options,
        permalinks,
        theme_id,
        manifest,
        saved_config,
        theme_config,
        public_config,
        theme_meta,
        theme_assets,
        page_templates,
        reading,
    }
}

pub fn public_options_value(data: &PublicData) -> Value {
    let allowed = [
        "site_name",
        "site_description",
        "site_keywords",
        "site_url",
        "posts_per_page",
        "allow_register",
        "comment_moderation",
        "comment_display",
        "comments_disabled",
        "comment_order",
        "comment_max_length",
        "comments_per_page",
        "excerpt_length",
        "excerpt_type",
        "posts_order",
        "permalink",
        "page_pattern",
        "category_prefix",
        "tag_prefix",
        "archive_path",
        "search_path",
    ];
    let mut out = Map::new();
    for key in allowed {
        if let Some(v) = data.options.get(key) {
            out.insert(key.to_string(), Value::String(v.clone()));
        }
    }
    out.insert("active_theme".into(), json!(data.theme_id));
    out.insert("theme_config".into(), data.public_config.clone());
    out.insert("theme_meta".into(), data.theme_meta.clone());
    Value::Object(out)
}

mod bootstrap;
mod comments;
mod queries;

pub use bootstrap::*;
pub use comments::*;
pub use queries::*;
