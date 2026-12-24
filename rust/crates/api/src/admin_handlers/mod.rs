use crate::helpers::{
    ApiError, as_bool, as_str, err, ok, ok_status, parse_body, require_role,
};
use axum::body::Bytes;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Json, Response};
use lill_core::auth::Claims;
use lill_core::db::AppCtx;
use lill_core::permalinks::PermalinkOptions;
use lill_core::service;
use lill_core::themes::{
    admin_theme_settings, fields_of, is_private_key, read_manifest, theme_config,
};
use lill_core::util::{make_excerpt, page_meta, render_md, slugify, sql_now, uid};
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value, json};
use std::collections::HashMap;

type QueryMap = Query<HashMap<String, String>>;

mod comments;
mod content;
mod editor;
mod import;
mod media;
mod options;
mod system;
mod taxonomy;
mod themes;
mod users;
mod widgets;

pub use comments::*;
pub use content::*;
pub use editor::*;
pub use import::*;
pub use media::*;
pub use options::*;
pub use system::*;
pub use taxonomy::*;
pub use themes::*;
pub use users::*;
pub use widgets::*;

fn q<'a>(query: &'a HashMap<String, String>, key: &str) -> Option<&'a str> {
    query.get(key).map(|s| s.as_str())
}

fn log_action(conn: &Connection, user_id: &str, action: &str, detail: &str) {
    let _ = conn.execute(
        "INSERT INTO logs (id, action, detail, user_id) VALUES (?1,?2,?3,?4)",
        params![uid(), action, detail, user_id],
    );
}
