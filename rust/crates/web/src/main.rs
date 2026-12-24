mod document;
mod template;

use axum::Router;
use axum::body::{Body, to_bytes};
use axum::extract::State;
use axum::http::{HeaderMap, Method, Request, StatusCode};
use axum::response::Response;
use document::{render_document, render_error_page, render_pjax_payload};
use lill_core::config::Config;
use reqwest::header::{HeaderName, HeaderValue};
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use template::ThemeEngine;

#[derive(Clone)]
struct CacheEntry {
    status: u16,
    html: String,
    etag: String,
}

#[derive(Clone)]
struct WebState {
    cfg: Arc<Config>,
    client: reqwest::Client,
    engine: Arc<ThemeEngine>,
    cache: Arc<Mutex<HashMap<String, CacheEntry>>>,
}

fn read_version(cfg: &Config) -> String {
    fs::read_to_string(cfg.render_version_path())
        .map(|s| s.trim().to_string())
        .unwrap_or_else(|_| "1".into())
}

fn etag_of(html: &str) -> String {
    let digest = Sha256::digest(html.as_bytes());
    format!("\"{}\"", hex::encode(&digest[..12]))
}

fn header_str<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    headers.get(name).and_then(|v| v.to_str().ok())
}

fn content_type_for(path: &Path) -> String {
    mime_guess::from_path(path)
        .first_or_octet_stream()
        .to_string()
}

fn safe_join(base: &Path, rel: &str) -> Option<PathBuf> {
    let decoded = percent_encoding::percent_decode_str(rel)
        .decode_utf8_lossy()
        .to_string();
    let mut out = base.to_path_buf();
    for part in decoded.split('/') {
        if part.is_empty() {
            continue;
        }
        if part == "." || part == ".." || part.contains('\\') || part.starts_with('.') {
            return None;
        }
        out.push(part);
    }
    if out.starts_with(base) {
        Some(out)
    } else {
        None
    }
}

fn file_response(path: &Path, cache_control: &str) -> Option<Response> {
    let data = fs::read(path).ok()?;
    let ctype = content_type_for(path);
    let mut builder = Response::builder()
        .status(200)
        .header("content-type", ctype)
        .header("cache-control", cache_control)
        .header("x-content-type-options", "nosniff");
    if path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| {
            matches!(
                e,
                "css" | "js" | "svg" | "woff2" | "woff" | "png" | "jpg" | "jpeg" | "webp" | "ico"
            )
        })
        .unwrap_or(false)
    {
        builder = builder.header("cache-control", "public, max-age=31536000, immutable");
    }
    builder.body(Body::from(data)).ok()
}

fn uploads_response(path: &Path, cache_control: &str) -> Option<Response> {
    let inline_safe = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| {
            matches!(
                e.to_ascii_lowercase().as_str(),
                "jpg" | "jpeg" | "png" | "gif" | "webp" | "avif" | "bmp" | "ico" | "pdf" | "mp3"
                    | "mp4" | "webm" | "ogg" | "wav" | "m4a" | "woff" | "woff2" | "ttf" | "otf"
            )
        })
        .unwrap_or(false);
    let resp = file_response(path, cache_control)?;
    if inline_safe {
        return Some(resp);
    }
    let mut resp = resp;
    resp.headers_mut().insert(
        axum::http::header::CONTENT_DISPOSITION,
        HeaderValue::from_static("attachment"),
    );
    Some(resp)
}

fn resolve_frontend_file(frontend_dir: &Path, path: &str) -> Option<PathBuf> {
    let trimmed = path.trim_start_matches('/');
    let candidates: Vec<String> = if trimmed.is_empty() {
        vec!["index.html".into()]
    } else if path.ends_with('/') {
        vec![format!("{}index.html", trimmed)]
    } else {
        vec![
            trimmed.to_string(),
            format!("{}/index.html", trimmed),
            format!("{}.html", trimmed),
        ]
    };
    for c in candidates {
        if c.contains("..") || c.starts_with('/') {
            continue;
        }
        let p = frontend_dir.join(&c);
        if p.is_file() {
            return Some(p);
        }
    }
    None
}

fn serve_static(state: &WebState, path: &str) -> Option<Response> {
    // Theme assets
    if let Some(rest) = path.strip_prefix("/themes/") {
        let mut parts = rest.splitn(2, '/');
        let theme_id = parts.next().unwrap_or("");
        let file = parts.next().unwrap_or("");
        if theme_id.is_empty() || file.is_empty() || theme_id.starts_with('.') {
            return None;
        }
        if file
            .split('/')
            .any(|seg| matches!(seg, "backend" | "node_modules" | ".git") || seg.starts_with('.'))
        {
            return None;
        }
        let base = state.cfg.themes_dir.join(theme_id);
        if let Some(full) = safe_join(&base, file)
            && full.is_file()
        {
            return file_response(&full, "public, max-age=0, must-revalidate");
        }
        return None;
    }
    if let Some(rest) = path.strip_prefix("/uploads/")
        && let Some(full) = safe_join(&state.cfg.upload_dir, rest)
        && full.is_file()
    {
        return uploads_response(&full, "public, max-age=31536000, immutable");
    }
    let is_static_prefix = path == "/api.js"
        || path == "/theme.js"
        || path == "/moments.js"
        || path == "/favicon.svg"
        || path == "/logo.svg"
        || path.starts_with("/admin")
        || path.starts_with("/_astro/")
        || path.starts_with("/chunks/")
        || path.starts_with("/pages/");
    if !is_static_prefix {
        return None;
    }
    if let Some(file) = resolve_frontend_file(&state.cfg.frontend_dir, path) {
        return file_response(&file, "public, max-age=0, must-revalidate");
    }
    // Do not let unknown admin deep paths fall through into theme rendering.
    if path.starts_with("/admin") || path.starts_with("/_astro/") {
        return Some(
            Response::builder()
                .status(404)
                .header("content-type", "text/plain; charset=utf-8")
                .body(Body::from("Not Found"))
                .unwrap(),
        );
    }
    None
}

fn proxy_upstream_path(path: &str) -> String {
    match path {
        "/feed.xml" => "/api/v1/feed".into(),
        "/sitemap.xml" => "/api/v1/sitemap.xml".into(),
        "/robots.txt" => "/robots.txt".into(),
        _ => path.to_string(),
    }
}

async fn proxy_api(
    state: &WebState,
    method: Method,
    path_with_query: &str,
    headers: &HeaderMap,
    body: Vec<u8>,
) -> Response {
    let upstream_path = proxy_upstream_path(path_with_query);
    let url = format!(
        "{}{}",
        state.cfg.api_origin.trim_end_matches('/'),
        upstream_path
    );
    let req_method =
        reqwest::Method::from_bytes(method.as_str().as_bytes()).unwrap_or(reqwest::Method::GET);
    let mut builder = state.client.request(req_method, &url);
    for key in [
        "authorization",
        "cookie",
        "content-type",
        "x-csrf-token",
        "user-agent",
        "accept",
        "range",
        "if-range",
        "x-real-ip",
        "x-forwarded-for",
        "referer",
    ] {
        if let Some(v) = header_str(headers, key) {
            builder = builder.header(key, v);
        }
    }
    if !body.is_empty() {
        builder = builder.body(body);
    }
    match builder.send().await {
        Ok(resp) => {
            let status =
                StatusCode::from_u16(resp.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
            let mut out_headers = HeaderMap::new();
            for key in [
                "content-type",
                "cache-control",
                "etag",
                "location",
                "set-cookie",
                "accept-ranges",
                "content-range",
                "content-length",
                "last-modified",
                "content-disposition",
                "access-control-allow-origin",
                "access-control-expose-headers",
                "x-content-type-options",
            ] {
                if let Some(v) = resp.headers().get(key)
                    && let (Ok(name), Ok(val)) = (
                        HeaderName::from_bytes(key.as_bytes()),
                        HeaderValue::from_bytes(v.as_bytes()),
                    )
                {
                    out_headers.append(name, val);
                }
            }
            let mut resp = Response::new(Body::from_stream(resp.bytes_stream()));
            *resp.status_mut() = status;
            *resp.headers_mut() = out_headers;
            resp.headers_mut().insert(
                "x-content-type-options",
                HeaderValue::from_static("nosniff"),
            );
            resp
        }
        Err(e) => Response::builder()
            .status(502)
            .header("content-type", "application/json; charset=utf-8")
            .body(Body::from(format!(
                "{{\"code\":1,\"message\":\"API 服务暂不可用：{}\",\"data\":null}}",
                e.to_string().replace('"', "'")
            )))
            .unwrap(),
    }
}

fn build_scope(boot: &Value) -> Map<String, Value> {
    let mut scope = Map::new();
    let obj = boot.as_object();
    for key in [
        "site",
        "theme",
        "page",
        "nav",
        "sidebar",
        "options",
        "themeMeta",
        "data",
    ] {
        if let Some(v) = obj.and_then(|o| o.get(key)) {
            scope.insert(key.to_string(), v.clone());
        }
    }
    if let Some(data) = boot.get("data").and_then(|v| v.as_object()) {
        for (k, v) in data {
            scope.insert(k.clone(), v.clone());
        }
    }
    scope
}

struct RenderedBoot {
    doc: String,
    ssr: bool,
    html: Option<String>,
    head: Option<String>,
}

fn render_boot_parts(state: &WebState, boot: &Value, scope: &Map<String, Value>) -> RenderedBoot {
    let theme_id = boot
        .get("themeId")
        .and_then(|v| v.as_str())
        .unwrap_or("default");
    let password_required = boot
        .pointer("/data/post/passwordRequired")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    if !password_required {
        let page_type = boot
            .pointer("/page/type")
            .and_then(|v| v.as_str())
            .unwrap_or("index");
        let page_template = boot.pointer("/data/pageTemplate").and_then(|v| v.as_str());
        let template_name = match (page_type, page_template) {
            ("page", Some(tpl)) => tpl,
            _ => page_type,
        };
        if let Some(html) = state.engine.render_page(theme_id, template_name, scope) {
            let head = state.engine.render_partial(theme_id, "head", scope);
            let doc = render_document(
                boot,
                &Value::Object(scope.clone()),
                Some(&html),
                head.as_deref(),
                true,
            );
            return RenderedBoot {
                doc,
                ssr: true,
                html: Some(html),
                head,
            };
        }
    }
    let doc = render_document(boot, &Value::Object(scope.clone()), None, None, false);
    RenderedBoot {
        doc,
        ssr: false,
        html: None,
        head: None,
    }
}

fn render_boot(state: &WebState, boot: &Value, scope: &Map<String, Value>) -> (String, bool) {
    let parts = render_boot_parts(state, boot, scope);
    (parts.doc, parts.ssr)
}

async fn fetch_bootstrap(
    state: &WebState,
    original_uri: &str,
    headers: &HeaderMap,
) -> Result<(u16, Value), String> {
    let (path, query) = original_uri.split_once('?').unwrap_or((original_uri, ""));
    let mut url = reqwest::Url::parse(&format!(
        "{}/api/v1/site/bootstrap",
        state.cfg.api_origin.trim_end_matches('/')
    ))
    .map_err(|e| e.to_string())?;
    let allowed = [
        "page",
        "q",
        "month",
        "commentPage",
        "commentSort",
        "album",
        "layout",
        "cat",
    ];
    let query_pairs: Vec<(String, String)> = if query.is_empty() {
        Vec::new()
    } else {
        url::form_urlencoded::parse(query.as_bytes())
            .into_owned()
            .filter(|(k, _)| allowed.contains(&k.as_str()))
            .collect()
    };
    {
        let mut pairs = url.query_pairs_mut();
        pairs.append_pair("path", path);
        for (k, v) in &query_pairs {
            pairs.append_pair(k, v);
        }
    }
    let mut req = state.client.get(url).timeout(Duration::from_secs(20));
    for key in [
        "cookie",
        "authorization",
        "user-agent",
        "x-real-ip",
        "x-forwarded-for",
    ] {
        if let Some(v) = header_str(headers, key) {
            req = req.header(key, v);
        }
    }
    let resp = req.send().await.map_err(|e| e.to_string())?;
    let status = resp.status().as_u16();
    let text = resp.text().await.map_err(|e| e.to_string())?;
    let payload: Value =
        serde_json::from_str(&text).map_err(|_| format!("API 返回非 JSON（HTTP {}）", status))?;
    if payload.get("code").and_then(|v| v.as_i64()) != Some(0) {
        return Err(payload
            .get("message")
            .and_then(|v| v.as_str())
            .unwrap_or("API 错误")
            .to_string());
    }
    let data = payload.get("data").cloned().unwrap_or(Value::Null);
    let final_status =
        if status == 404 || data.pointer("/page/type").and_then(|v| v.as_str()) == Some("404") {
            404
        } else {
            200
        };
    Ok((final_status, data))
}

fn publish_rel_path(path: &str) -> Option<PathBuf> {
    let trimmed = path.trim_start_matches('/');
    let candidate = if trimmed.is_empty() {
        "index.html".to_string()
    } else if trimmed.ends_with('/') {
        format!("{}/index.html", trimmed.trim_end_matches('/'))
    } else if trimmed
        .rsplit('/')
        .next()
        .map(|s| s.contains('.'))
        .unwrap_or(false)
    {
        trimmed.to_string()
    } else {
        format!("{}/index.html", trimmed)
    };
    if candidate
        .split('/')
        .any(|seg| seg == ".." || seg == "." || seg.is_empty())
        && candidate != "index.html"
    {
        return None;
    }
    Some(PathBuf::from(candidate))
}

fn read_published(state: &WebState, path: &str) -> Option<Vec<u8>> {
    let version = fs::read_to_string(state.cfg.published_dir().join("current"))
        .ok()?
        .trim()
        .to_string();
    if version.is_empty() || version != read_version(&state.cfg) {
        return None;
    }
    let rel = publish_rel_path(path)?;
    let file = state.cfg.published_dir().join(&version).join(rel);
    fs::read(file).ok()
}

fn publish_pjax_rel_path(path: &str) -> Option<PathBuf> {
    let rel = publish_rel_path(path)?;
    let text = rel.to_string_lossy();
    let base = text.strip_suffix(".html").unwrap_or(&text);
    Some(PathBuf::from(format!("{}.pjax.json", base)))
}

fn read_published_pjax(state: &WebState, path: &str) -> Option<Vec<u8>> {
    let version = fs::read_to_string(state.cfg.published_dir().join("current"))
        .ok()?
        .trim()
        .to_string();
    if version.is_empty() || version != read_version(&state.cfg) {
        return None;
    }
    let rel = publish_pjax_rel_path(path)?;
    let file = state.cfg.published_dir().join(&version).join(rel);
    fs::read(file).ok()
}

async fn fetch_api_json(state: &WebState, path: &str) -> Result<Value, String> {
    let url = format!("{}{}", state.cfg.api_origin.trim_end_matches('/'), path);
    let resp = state
        .client
        .get(url)
        .header(
            "x-lill-internal",
            lill_core::auth::internal_token(&state.cfg.jwt_secret),
        )
        .timeout(Duration::from_secs(120))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = resp.status();
    let text = resp.text().await.map_err(|e| e.to_string())?;
    let payload: Value =
        serde_json::from_str(&text).map_err(|_| format!("API 非 JSON: HTTP {}", status))?;
    if payload.get("code").and_then(|v| v.as_i64()) != Some(0) {
        return Err(payload
            .get("message")
            .and_then(|v| v.as_str())
            .unwrap_or("API 错误")
            .to_string());
    }
    Ok(payload.get("data").cloned().unwrap_or(Value::Null))
}

async fn publish_loop(state: WebState) {
    let mut last_version = String::new();
    loop {
        tokio::time::sleep(Duration::from_secs(2)).await;
        let version = read_version(&state.cfg);
        let current_pointer = fs::read_to_string(state.cfg.published_dir().join("current"))
            .map(|s| s.trim().to_string())
            .unwrap_or_default();
        if version == last_version && current_pointer == version {
            continue;
        }
        if let Err(e) = publish_version(&state, &version).await {
            tracing::warn!("publish v{} deferred: {}", version, e);
            continue;
        }
        last_version = version;
    }
}

async fn publish_version(state: &WebState, version: &str) -> Result<(), String> {
    let snapshot = fetch_api_json(state, "/api/v1/site/snapshot").await?;
    let routes = snapshot
        .get("routes")
        .and_then(|v| v.as_object())
        .cloned()
        .ok_or_else(|| "snapshot 缺少 routes".to_string())?;
    let published_root = state.cfg.published_dir();
    fs::create_dir_all(&published_root).map_err(|e| e.to_string())?;
    let tmp = published_root.join(format!(".tmp-{}", version));
    let final_dir = published_root.join(version);
    if tmp.exists() {
        let _ = fs::remove_dir_all(&tmp);
    }
    fs::create_dir_all(&tmp).map_err(|e| e.to_string())?;
    let mut count = 0usize;
    for (route, boot) in routes {
        let scope = build_scope(&boot);
        let parts = render_boot_parts(state, &boot, &scope);
        let Some(rel) = publish_rel_path(&route) else {
            continue;
        };
        let out_path = tmp.join(&rel);
        if let Some(parent) = out_path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        fs::write(&out_path, parts.doc.as_bytes()).map_err(|e| e.to_string())?;
        if let Some(pjax_rel) = publish_pjax_rel_path(&route) {
            let mut payload = render_pjax_payload(
                &boot,
                &scope,
                parts.html.as_deref(),
                parts.head.as_deref(),
                parts.ssr,
            );
            if let Some(obj) = payload.as_object_mut() {
                obj.insert("status".into(), serde_json::json!(200));
                obj.insert("version".into(), serde_json::json!(version));
                obj.insert("url".into(), serde_json::json!(route));
            }
            if let Ok(json) = serde_json::to_string(&payload) {
                let pjax_path = tmp.join(&pjax_rel);
                if let Some(parent) = pjax_path.parent() {
                    let _ = fs::create_dir_all(parent);
                }
                let _ = fs::write(&pjax_path, json.as_bytes());
            }
        }
        count += 1;
    }
    if final_dir.exists() {
        let _ = fs::remove_dir_all(&final_dir);
    }
    fs::rename(&tmp, &final_dir).map_err(|e| e.to_string())?;
    let pointer_tmp = published_root.join("current.tmp");
    fs::write(&pointer_tmp, version).map_err(|e| e.to_string())?;
    fs::rename(&pointer_tmp, published_root.join("current")).map_err(|e| e.to_string())?;
    tracing::info!("published v{}: {} routes", version, count);
    Ok(())
}

fn canonical_cache_uri(uri: &str) -> String {
    const ALLOWED: &[&str] = &[
        "page",
        "q",
        "month",
        "commentPage",
        "commentSort",
        "album",
        "layout",
        "cat",
    ];
    let (path, query) = uri.split_once('?').unwrap_or((uri, ""));
    let mut pairs: Vec<(String, String)> = url::form_urlencoded::parse(query.as_bytes())
        .into_owned()
        .filter(|(k, _)| ALLOWED.contains(&k.as_str()))
        .collect();
    pairs.sort();
    let mut serializer = url::form_urlencoded::Serializer::new(String::new());
    for (k, v) in pairs {
        serializer.append_pair(&k, &v);
    }
    format!("{}?{}", path, serializer.finish())
}

async fn handle_page(
    state: &WebState,
    method: &Method,
    uri: &str,
    headers: &HeaderMap,
) -> Response {
    let is_head = method == Method::HEAD;
    let path = uri.split('?').next().unwrap_or("/");
    let has_query = uri.contains('?');
    let cacheable = header_str(headers, "authorization").is_none()
        && header_str(headers, "cookie").is_none()
        && !uri.contains("preview");
    let want_pjax = header_str(headers, "x-pjax")
        .map(|v| {
            v.split(',')
                .any(|part| part.trim() == "1" || part.trim().eq_ignore_ascii_case("true"))
        })
        .unwrap_or(false);

    if want_pjax {
        return handle_pjax(&state, &path, uri, headers, cacheable && !has_query).await;
    }

    if cacheable
        && !has_query
        && let Some(bytes) = read_published(state, path)
    {
        let etag = etag_of(&String::from_utf8_lossy(&bytes));
        if header_str(headers, "if-none-match") == Some(etag.as_str()) {
            return Response::builder()
                .status(304)
                .header("etag", etag)
                .header("x-render-cache", "STATIC")
                .body(Body::empty())
                .unwrap();
        }
        return Response::builder()
            .status(200)
            .header("content-type", "text/html; charset=utf-8")
            .header("cache-control", "public, max-age=0, must-revalidate")
            .header("etag", etag)
            .header("x-render-cache", "STATIC")
            .header("x-content-type-options", "nosniff")
            .header("referrer-policy", "strict-origin-when-cross-origin")
            .body(Body::from(if is_head { Vec::new() } else { bytes }))
            .unwrap();
    }

    let version = read_version(&state.cfg);
    let cache_key = format!("{}\0{}", version, canonical_cache_uri(uri));
    let entry;

    if cacheable {
        if let Some(hit) = state
            .cache
            .lock()
            .ok()
            .and_then(|c| c.get(&cache_key).cloned())
        {
            entry = CacheEntry {
                status: hit.status,
                html: hit.html,
                etag: hit.etag,
            };
        } else {
            match build_entry(state, uri, headers).await {
                Ok(e) => {
                    if let Ok(mut cache) = state.cache.lock() {
                        if cache.len() > 1000 {
                            cache.clear();
                        }
                        cache.insert(cache_key.clone(), e.clone());
                    }
                    entry = e;
                }
                Err(msg) => {
                    tracing::warn!("render failed {}: {}", uri, msg);
                    let html = render_error_page(502, "页面渲染服务暂时不可用");
                    return Response::builder()
                        .status(502)
                        .header("content-type", "text/html; charset=utf-8")
                        .header("cache-control", "no-store")
                        .body(Body::from(html))
                        .unwrap();
                }
            }
        }
    } else {
        match build_entry(state, uri, headers).await {
            Ok(e) => entry = e,
            Err(msg) => {
                tracing::warn!("render failed {}: {}", uri, msg);
                let html = render_error_page(502, "页面渲染服务暂时不可用");
                return Response::builder()
                    .status(502)
                    .header("content-type", "text/html; charset=utf-8")
                    .header("cache-control", "no-store")
                    .body(Body::from(html))
                    .unwrap();
            }
        }
    }

    let cache_state = if cacheable { "MISS" } else { "BYPASS" };
    if cacheable && header_str(headers, "if-none-match") == Some(entry.etag.as_str()) {
        return Response::builder()
            .status(304)
            .header("etag", entry.etag)
            .header("x-render-cache", cache_state)
            .body(Body::empty())
            .unwrap();
    }
    Response::builder()
        .status(StatusCode::from_u16(entry.status).unwrap_or(StatusCode::OK))
        .header("content-type", "text/html; charset=utf-8")
        .header(
            "cache-control",
            if cacheable {
                "public, max-age=0, must-revalidate"
            } else {
                "private, no-store"
            },
        )
        .header("vary", "Cookie, Authorization")
        .header("etag", entry.etag)
        .header("x-render-cache", cache_state)
        .header("x-content-type-options", "nosniff")
        .header("referrer-policy", "strict-origin-when-cross-origin")
        .body(Body::from(if is_head { String::new() } else { entry.html }))
        .unwrap()
}

async fn build_pjax_entry(
    state: &WebState,
    uri: &str,
    headers: &HeaderMap,
) -> Result<CacheEntry, String> {
    let (status, boot) = fetch_bootstrap(state, uri, headers).await?;
    let scope = build_scope(&boot);
    let parts = render_boot_parts(state, &boot, &scope);
    let mut payload = render_pjax_payload(
        &boot,
        &scope,
        parts.html.as_deref(),
        parts.head.as_deref(),
        parts.ssr,
    );
    if let Some(obj) = payload.as_object_mut() {
        obj.insert("status".into(), serde_json::json!(status));
        obj.insert(
            "version".into(),
            serde_json::json!(read_version(&state.cfg)),
        );
        obj.insert("url".into(), serde_json::json!(uri));
    }
    let json = serde_json::to_string(&payload).map_err(|e| e.to_string())?;
    let etag = etag_of(&json);
    Ok(CacheEntry {
        status,
        html: json,
        etag,
    })
}

fn pjax_json_response(
    body: String,
    status: u16,
    etag: &str,
    cache_state: &str,
    cacheable: bool,
    if_none_match: Option<&str>,
) -> Response {
    if if_none_match == Some(etag) {
        return Response::builder()
            .status(304)
            .header("etag", etag)
            .header("x-render-cache", cache_state)
            .header("vary", "X-PJAX, Cookie, Authorization")
            .body(Body::empty())
            .unwrap();
    }
    Response::builder()
        .status(StatusCode::from_u16(status).unwrap_or(StatusCode::OK))
        .header("content-type", "application/json; charset=utf-8")
        .header(
            "cache-control",
            if cacheable {
                "public, max-age=0, must-revalidate"
            } else {
                "private, no-store"
            },
        )
        .header("vary", "X-PJAX, Cookie, Authorization")
        .header("etag", etag)
        .header("x-render-cache", cache_state)
        .header("x-content-type-options", "nosniff")
        .body(Body::from(body))
        .unwrap()
}

async fn handle_pjax(
    state: &WebState,
    path: &str,
    uri: &str,
    headers: &HeaderMap,
    allow_static: bool,
) -> Response {
    if allow_static && let Some(bytes) = read_published_pjax(state, path) {
        let body = String::from_utf8_lossy(&bytes).to_string();
        let etag = etag_of(&body);
        let if_none = header_str(headers, "if-none-match");
        let payload_body = if if_none == Some(etag.as_str()) {
            String::new()
        } else {
            body
        };
        return pjax_json_response(payload_body, 200, &etag, "STATIC", true, if_none);
    }
    let version = read_version(&state.cfg);
    let dynamic_cacheable = allow_static;
    let cache_key = format!("pjax\0{}\0{}", version, uri);
    let entry = if dynamic_cacheable {
        if let Some(hit) = state
            .cache
            .lock()
            .ok()
            .and_then(|c| c.get(&cache_key).cloned())
        {
            hit
        } else {
            match build_pjax_entry(state, uri, headers).await {
                Ok(e) => {
                    if let Ok(mut cache) = state.cache.lock() {
                        if cache.len() > 1000 {
                            cache.clear();
                        }
                        cache.insert(cache_key.clone(), e.clone());
                    }
                    e
                }
                Err(msg) => {
                    tracing::warn!("pjax render failed {}: {}", uri, msg);
                    return Response::builder()
                        .status(502)
                        .header("content-type", "application/json; charset=utf-8")
                        .header("cache-control", "no-store")
                        .body(Body::from(
                            serde_json::json!({"code": 1, "message": msg, "data": null})
                                .to_string(),
                        ))
                        .unwrap();
                }
            }
        }
    } else {
        match build_pjax_entry(state, uri, headers).await {
            Ok(e) => e,
            Err(msg) => {
                tracing::warn!("pjax render failed {}: {}", uri, msg);
                return Response::builder()
                    .status(502)
                    .header("content-type", "application/json; charset=utf-8")
                    .header("cache-control", "no-store")
                    .body(Body::from(
                        serde_json::json!({"code": 1, "message": msg, "data": null}).to_string(),
                    ))
                    .unwrap();
            }
        }
    };
    let cache_state = if dynamic_cacheable { "MISS" } else { "BYPASS" };
    let if_none = header_str(headers, "if-none-match");
    let body = if if_none == Some(entry.etag.as_str()) {
        String::new()
    } else {
        entry.html.clone()
    };
    pjax_json_response(
        body,
        entry.status,
        &entry.etag,
        cache_state,
        dynamic_cacheable,
        if_none,
    )
}

async fn build_entry(
    state: &WebState,
    uri: &str,
    headers: &HeaderMap,
) -> Result<CacheEntry, String> {
    let (status, boot) = fetch_bootstrap(state, uri, headers).await?;
    let scope = build_scope(&boot);
    let (html, ssr) = render_boot(state, &boot, &scope);
    let final_status = if ssr {
        status
    } else if boot.pointer("/page/type").and_then(|v| v.as_str()) == Some("404") {
        404
    } else {
        status
    };
    let etag = etag_of(&html);
    Ok(CacheEntry {
        status: final_status,
        html,
        etag,
    })
}

async fn handle(State(state): State<WebState>, req: Request<Body>) -> Response {
    let (parts, body) = req.into_parts();
    let method = parts.method.clone();
    let uri = parts.uri.to_string();
    let path = parts.uri.path().to_string();
    let headers = parts.headers;

    if path.starts_with("/api/")
        || path == "/feed.xml"
        || path == "/sitemap.xml"
        || path == "/robots.txt"
    {
        let bytes = to_bytes(body, 50 * 1024 * 1024)
            .await
            .map(|b| b.to_vec())
            .unwrap_or_default();
        let mut target = path.clone();
        if let Some(q) = parts.uri.query() {
            target = format!("{}?{}", path, q);
        }
        return proxy_api(&state, method, &target, &headers, bytes).await;
    }
    let _ = body;
    if method != Method::GET && method != Method::HEAD {
        return Response::builder()
            .status(405)
            .header("allow", "GET, HEAD")
            .body(Body::from("Method Not Allowed"))
            .unwrap();
    }
    if let Some(resp) = serve_static(&state, &path) {
        return resp;
    }
    handle_page(&state, &method, &uri, &headers).await
}

async fn security_headers(
    req: axum::extract::Request,
    next: axum::middleware::Next,
) -> Response {
    let mut resp = next.run(req).await;
    let headers = resp.headers_mut();
    let defaults = [
        (
            "x-content-type-options",
            "nosniff",
        ),
        ("x-frame-options", "SAMEORIGIN"),
        ("referrer-policy", "strict-origin-when-cross-origin"),
        ("permissions-policy", "camera=(), microphone=(), geolocation=()"),
        (
            "content-security-policy",
            "frame-ancestors 'self'; base-uri 'self'; object-src 'none'",
        ),
    ];
    for (name, value) in defaults {
        if !headers.contains_key(name)
            && let Ok(value) = value.parse()
        {
            headers.insert(name, value);
        }
    }
    resp
}

async fn health(State(state): State<WebState>) -> axum::Json<Value> {
    axum::Json(
        serde_json::json!({"code":0,"message":"ok","data":{"service":"lill-web","version":env!("CARGO_PKG_VERSION"),"api":state.cfg.api_origin}}),
    )
}

fn app(state: WebState) -> Router {
    Router::new()
        .route("/health", axum::routing::get(health))
        .fallback(handle)
        .layer(axum::middleware::from_fn(security_headers))
        .with_state(state)
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::from_default_env()
                .add_directive("lill_web=info".parse()?),
        )
        .init();
    let cfg = Config::load()?;
    let state = WebState {
        cfg: cfg.clone(),
        client: reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(10))
            .build()?,
        engine: Arc::new(ThemeEngine::new(cfg.themes_dir.clone())),
        cache: Arc::new(Mutex::new(HashMap::new())),
    };
    let listener =
        tokio::net::TcpListener::bind((cfg.render_host.as_str(), cfg.render_port)).await?;
    tracing::info!(
        "lill-web listening on http://{}:{} (api: {})",
        cfg.render_host,
        cfg.render_port,
        cfg.api_origin
    );
    tokio::spawn(publish_loop(state.clone()));
    axum::serve(listener, app(state)).await?;
    Ok(())
}
