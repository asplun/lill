use crate::config::Config;
use serde_json::{Map, Value, json};
use std::collections::HashMap;
use std::fs;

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

fn is_private_key(key: &str) -> bool {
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
        if let Some(saved_val) = saved_obj.and_then(|m| m.get(key)) {
            out.insert(key.to_string(), normalize_value(&field, saved_val));
        } else if let Some(def) = field.get("default")
            && !def.is_null()
        {
            out.insert(key.to_string(), normalize_value(&field, def));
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
        if field.get("private").and_then(|v| v.as_bool()) == Some(true) || is_private_key(key) {
            continue;
        }
        if let Some(val) = config_obj.and_then(|m| m.get(key)) {
            out.insert(key.to_string(), val.clone());
        }
    }
    Value::Object(out)
}

pub fn default_theme_config(manifest: Option<&Value>) -> Value {
    theme_config(manifest, &json!({}))
}

pub fn public_theme_settings(manifest: &Value) -> Vec<Value> {
    fields_of(manifest)
        .into_iter()
        .filter_map(|field| {
            let key = field.get("key")?.as_str()?;
            if field.get("private").and_then(|v| v.as_bool()) == Some(true) {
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
            if let Some(opts) = field.get("options") {
                item.insert("options".into(), opts.clone());
            }
            Some(Value::Object(item))
        })
        .collect()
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
