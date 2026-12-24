use crate::config::Config;
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::path::Path;

pub fn fields_of(manifest: &Value) -> Vec<Value> {
    if let Some(arr) = manifest.get("settings").and_then(|v| v.as_array())
        && !arr.is_empty()
    {
        return arr.clone();
    }
    if let Some(groups) = manifest.get("groups").and_then(|v| v.as_array()) {
        let mut out = Vec::new();
        for g in groups {
            if let Some(fields) = g.get("fields").and_then(|v| v.as_array()) {
                out.extend(fields.iter().cloned());
            }
        }
        return out;
    }
    Vec::new()
}

fn normalize_value(field: &Value, value: &Value) -> Value {
    let kind = field.get("type").and_then(|v| v.as_str()).unwrap_or("text");
    match kind {
        "navigation" => {
            let mut out: Vec<Value> = Vec::new();
            if let Some(arr) = value.as_array() {
                for item in arr {
                    if let Some(s) = item.as_str()
                        && s.len() <= 128
                        && !out.iter().any(|v| v.as_str() == Some(s))
                    {
                        out.push(Value::String(s.to_string()));
                    }
                }
            }
            Value::Array(out)
        }
        "checkbox" => match value {
            Value::Bool(b) => Value::Bool(*b),
            _ => {
                let s = value
                    .as_str()
                    .map(|s| s.trim().to_lowercase())
                    .unwrap_or_else(|| value.to_string());
                Value::Bool(matches!(s.as_str(), "1" | "true" | "on" | "yes"))
            }
        },
        "number" => {
            let n = match value {
                Value::Number(n) => n.as_f64().unwrap_or(0.0),
                Value::String(s) => s.parse::<f64>().unwrap_or(0.0),
                _ => 0.0,
            };
            if n.fract() == 0.0 {
                json!(n as i64)
            } else {
                json!(n)
            }
        }
        _ => value.clone(),
    }
}

fn field_is_secret(field: &Value, key: &str) -> bool {
    field.get("private").and_then(|v| v.as_bool()) == Some(true)
        || field.get("type").and_then(|v| v.as_str()) == Some("password")
        || is_private_key(key)
}

pub fn is_private_key(key: &str) -> bool {
    let lower = key.to_lowercase();
    [
        "secret",
        "token",
        "password",
        "passwd",
        "pass",
        "cookie",
        "credential",
        "api_key",
        "api-key",
        "access_key",
        "access-key",
        "sessdata",
        "sessionid",
        "auth_key",
        "auth-key",
    ]
    .iter()
    .any(|needle| lower.contains(needle))
}

pub fn read_manifest(cfg: &Config, theme_id: &str) -> Option<Value> {
    if theme_id.is_empty()
        || theme_id.starts_with('.')
        || theme_id.contains('/')
        || theme_id.contains('\\')
    {
        return None;
    }
    let dir = cfg.themes_dir.join(theme_id);
    if !dir.is_dir() {
        return None;
    }
    let text = fs::read_to_string(dir.join("theme.json")).ok()?;
    let manifest: Value = serde_json::from_str(&text).ok()?;
    if manifest.get("id").and_then(|v| v.as_str()) != Some(theme_id) {
        return None;
    }
    if !dir.join("index.html").exists() {
        return None;
    }
    Some(manifest)
}

fn strip_style_close(input: &str) -> String {
    let lower = input.to_ascii_lowercase();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    while i < input.len() {
        if let Some(offset) = lower[i..].find("</style") {
            let start = i + offset;
            out.push_str(&input[i..start]);
            out.push_str("<\\/style");
            i = start + "</style".len();
        } else {
            out.push_str(&input[i..]);
            break;
        }
    }
    out
}

pub fn theme_config(manifest: Option<&Value>, saved: &Value) -> Value {
    let Some(manifest) = manifest else {
        return json!({});
    };
    let saved_obj = saved.as_object();
    let mut out = Map::new();
    for field in fields_of(manifest) {
        let Some(key) = field.get("key").and_then(|v| v.as_str()) else {
            continue;
        };
        let value = if let Some(saved_val) = saved_obj.and_then(|m| m.get(key)) {
            Some(normalize_value(&field, saved_val))
        } else if let Some(def) = field.get("default")
            && !def.is_null()
        {
            Some(normalize_value(&field, def))
        } else {
            None
        };
        if let Some(mut value) = value {
            if key == "custom_css"
                && let Some(css) = value.as_str()
            {
                value = json!(strip_style_close(css));
            }
            out.insert(key.to_string(), value);
        }
    }
    Value::Object(out)
}

pub fn public_theme_config(manifest: Option<&Value>, config: &Value) -> Value {
    let Some(manifest) = manifest else {
        return json!({});
    };
    let mut out = Map::new();
    let config_obj = config.as_object();
    for field in fields_of(manifest) {
        let Some(key) = field.get("key").and_then(|v| v.as_str()) else {
            continue;
        };
        if field_is_secret(&field, key) {
            continue;
        }
        if let Some(val) = config_obj.and_then(|m| m.get(key)) {
            out.insert(key.to_string(), val.clone());
        }
    }
    Value::Object(out)
}

pub fn default_theme_config(manifest: Option<&Value>) -> Value {
    let mut out = theme_config(manifest, &json!({}));
    if let Some(manifest) = manifest {
        let secrets: Vec<String> = fields_of(manifest)
            .iter()
            .filter_map(|field| {
                let key = field.get("key")?.as_str()?;
                field_is_secret(field, key).then(|| key.to_string())
            })
            .collect();
        if let Some(obj) = out.as_object_mut() {
            for key in secrets {
                obj.remove(&key);
            }
        }
    }
    out
}

pub fn public_theme_settings(manifest: &Value) -> Vec<Value> {
    theme_settings_inner(manifest, false)
}

/// Full settings schema for the authenticated admin UI, including secret fields.
pub fn admin_theme_settings(manifest: &Value) -> Vec<Value> {
    theme_settings_inner(manifest, true)
}

fn theme_settings_inner(manifest: &Value, include_secret: bool) -> Vec<Value> {
    fields_of(manifest)
        .into_iter()
        .filter_map(|field| {
            let key = field.get("key")?.as_str()?;
            if !include_secret && field_is_secret(&field, key) {
                return None;
            }
            let mut item = Map::new();
            item.insert("key".into(), json!(key));
            item.insert(
                "label".into(),
                json!(field.get("label").and_then(|v| v.as_str()).unwrap_or(key)),
            );
            item.insert(
                "type".into(),
                json!(field.get("type").and_then(|v| v.as_str()).unwrap_or("text")),
            );
            item.insert(
                "group".into(),
                json!(field.get("group").and_then(|v| v.as_str()).unwrap_or("")),
            );
            item.insert(
                "description".into(),
                json!(
                    field
                        .get("description")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                ),
            );
            if let Some(d) = field.get("default") {
                item.insert("default".into(), d.clone());
            }
            for key in ["min", "max", "step", "unit"] {
                if let Some(v) = field.get(key) {
                    item.insert(key.into(), v.clone());
                }
            }
            if let Some(opts) = field.get("options") {
                item.insert("options".into(), opts.clone());
            }
            Some(Value::Object(item))
        })
        .collect()
}

fn field_matches_content_type(field: &Value, content_type: &str, allow_default: bool) -> bool {
    let matches = |value: &Value| match value {
        Value::String(s) => s == content_type || s == "both",
        Value::Array(arr) => arr
            .iter()
            .any(|t| t.as_str().is_some_and(|s| s == content_type || s == "both")),
        _ => false,
    };
    if let Some(types) = field.get("types") {
        return matches(types);
    }
    if let Some(scope) = field.get("for") {
        return matches(scope);
    }
    allow_default
}

pub fn editor_fields(manifest: Option<&Value>, content_type: &str) -> Vec<Value> {
    let Some(manifest) = manifest else {
        return Vec::new();
    };
    let Some(raw) = manifest.get("editorFields") else {
        return Vec::new();
    };
    let (list, allow_default): (Vec<Value>, bool) = match raw {
        Value::Array(arr) => (arr.clone(), content_type == "post"),
        Value::Object(map) => (
            map.get(content_type)
                .or_else(|| if content_type == "post" { map.get("post") } else { None })
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default(),
            true,
        ),
        _ => (Vec::new(), false),
    };
    list.into_iter()
        .filter(|field| field_matches_content_type(field, content_type, allow_default))
        .collect()
}

/// 校验主题内的编辑器扩展资源路径：仅允许主题目录内的相对路径。
fn safe_theme_asset(path: &str) -> Option<String> {
    let path = path.trim();
    if path.is_empty() || path.starts_with('/') || path.contains('\\') || path.contains(':') {
        return None;
    }
    for segment in path.split('/') {
        if segment.is_empty() || segment == "." || segment == ".." || segment.starts_with('.') {
            return None;
        }
    }
    Some(path.to_string())
}

fn asset_version(path: &Path) -> String {
    let Ok(bytes) = fs::read(path) else {
        return "0".into();
    };
    let digest = Sha256::digest(&bytes);
    hex::encode(&digest[..6])
}

/// 读取当前主题在 `theme.json` 中声明的后台编辑器扩展（`editorExtension`）。
/// 返回给管理端编辑器的模块清单；无声明或资源无效时返回 `None`。
pub fn editor_extension(
    cfg: &Config,
    theme_id: &str,
    manifest: Option<&Value>,
    content_type: &str,
) -> Option<Value> {
    let manifest = manifest?;
    let ext = manifest
        .get("editorExtension")
        .or_else(|| manifest.get("editor"))
        .and_then(|v| v.as_object())?;
    if let Some(scope) = ext.get("for") {
        let applies = match scope {
            Value::String(s) => s == content_type || s == "both",
            Value::Array(arr) => arr
                .iter()
                .any(|v| v.as_str().is_some_and(|s| s == content_type || s == "both")),
            _ => true,
        };
        if !applies {
            return None;
        }
    }
    let script_rel = ext
        .get("script")
        .and_then(|v| v.as_str())
        .and_then(safe_theme_asset)?;
    if !(script_rel.ends_with(".js") || script_rel.ends_with(".mjs")) {
        return None;
    }
    let dir = cfg.themes_dir.join(theme_id);
    let script_path = dir.join(&script_rel);
    if !script_path.is_file() {
        return None;
    }
    let version = manifest
        .get("version")
        .and_then(|v| v.as_str())
        .unwrap_or("1");
    let mut styles = Vec::new();
    if let Some(list) = ext.get("styles").and_then(|v| v.as_array()) {
        for item in list {
            let Some(rel) = item.as_str().and_then(safe_theme_asset) else {
                continue;
            };
            if !rel.ends_with(".css") {
                continue;
            }
            let style_path = dir.join(&rel);
            if !style_path.is_file() {
                continue;
            }
            styles.push(json!(format!(
                "/themes/{theme_id}/{rel}?v={version}-{}",
                asset_version(&style_path)
            )));
        }
    }
    Some(json!({
        "id": theme_id,
        "name": manifest.get("name").and_then(|v| v.as_str()).unwrap_or(theme_id),
        "version": version,
        "apiVersion": 1,
        "modules": [{
            "id": "editor",
            "entry": format!(
                "/themes/{theme_id}/{script_rel}?v={version}-{}",
                asset_version(&script_path)
            ),
            "styles": styles,
        }],
    }))
}

pub fn scan_page_templates(cfg: &Config, theme_id: &str, manifest: Option<&Value>) -> Vec<Value> {
    let Some(manifest) = manifest else {
        return Vec::new();
    };
    let Some(list) = manifest.get("templates").and_then(|v| v.as_array()) else {
        return Vec::new();
    };
    list.iter()
        .filter_map(|entry| {
            let file = entry.get("file")?.as_str()?;
            let key = file.trim_end_matches(".html");
            if key.is_empty()
                || key.contains('/')
                || !cfg.themes_dir.join(theme_id).join(file).exists()
            {
                return None;
            }
            Some(json!({
                "key": key,
                "file": file,
                "name": entry.get("name").and_then(|v| v.as_str()).unwrap_or(key),
            }))
        })
        .collect()
}

pub fn theme_assets(cfg: &Config, theme_id: &str, manifest: Option<&Value>) -> Value {
    let dir = cfg.themes_dir.join(theme_id);
    let version = manifest
        .and_then(|m| m.get("version"))
        .and_then(|v| v.as_str())
        .unwrap_or("1");
    json!({
        "style": dir.join("style.css").exists(),
        "script": dir.join("theme.js").exists(),
        "version": version,
    })
}

pub fn available_themes(cfg: &Config) -> Vec<Value> {
    let mut ids: Vec<String> = Vec::new();
    if let Ok(entries) = fs::read_dir(&cfg.themes_dir) {
        for entry in entries.flatten() {
            if entry.path().is_dir()
                && let Some(name) = entry.file_name().to_str()
            {
                ids.push(name.to_string());
            }
        }
    }
    ids.sort();
    ids.into_iter()
        .filter_map(|id| {
            let manifest = read_manifest(cfg, &id)?;
            Some(json!({
                "id": id,
                "name": manifest.get("name").and_then(|v| v.as_str()).unwrap_or(&id),
                "version": manifest.get("version").and_then(|v| v.as_str()).unwrap_or("1.0.0"),
                "description": manifest.get("description").and_then(|v| v.as_str()).unwrap_or(""),
                "author": manifest.get("author").and_then(|v| v.as_str()).unwrap_or(""),
                "screenshot": manifest.get("screenshot").and_then(|v| v.as_str()).unwrap_or(""),
                "isDefault": id == "default",
                "settings": public_theme_settings(&manifest),
            }))
        })
        .collect()
}

pub fn theme_meta(manifest: Option<&Value>, theme_id: &str) -> Value {
    match manifest {
        Some(m) => json!({
            "id": theme_id,
            "name": m.get("name").and_then(|v| v.as_str()).unwrap_or(theme_id),
            "version": m.get("version").and_then(|v| v.as_str()).unwrap_or("1.0.0"),
            "author": m.get("author").and_then(|v| v.as_str()).unwrap_or(""),
            "description": m.get("description").and_then(|v| v.as_str()).unwrap_or(""),
            "screenshot": m.get("screenshot").and_then(|v| v.as_str()).unwrap_or(""),
        }),
        None => json!({}),
    }
}

pub fn as_object_map(v: &Value) -> HashMap<String, Value> {
    v.as_object()
        .map(|m| m.iter().map(|(k, v)| (k.clone(), v.clone())).collect())
        .unwrap_or_default()
}
