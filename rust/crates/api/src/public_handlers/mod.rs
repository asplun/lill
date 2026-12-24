use crate::helpers::{
    as_bool, as_str, attach_cookie, clear_failures, client_ip, err, header, note_failure, ok,
    ok_status, optional_auth, parse_body, rate_limited, resolve_voter,
};
use axum::body::{Body, Bytes};
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Json, Response};
use lill_core::auth::{generate_csrf, hash_password, internal_token, sign_jwt, verify_password};
use lill_core::db::AppCtx;
use lill_core::permalinks::{PermalinkOptions, page_path, permalink_path};
use lill_core::service::{self, ListQuery};
use lill_core::themes::{available_themes, default_theme_config, read_manifest, theme_config};
use lill_core::util::{plain_text, render_md, sql_now, uid};
use rusqlite::{OptionalExtension, params};
use serde_json::{Map, Value, json};
use std::collections::HashMap;

mod auth;
mod comments;
mod content;
mod feed;
mod install;
mod site;

pub use auth::*;
pub use comments::*;
pub use content::*;
pub use feed::*;
pub use install::*;
pub use site::*;

type QueryMap = Query<HashMap<String, String>>;
type UserRow = (
    String,
    String,
    String,
    String,
    String,
    Option<String>,
    Option<String>,
    String,
);

fn q<'a>(query: &'a HashMap<String, String>, key: &str) -> Option<&'a str> {
    query.get(key).map(|s| s.as_str())
}
