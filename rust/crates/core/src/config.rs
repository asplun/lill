use rand::RngCore;
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

#[derive(Clone, Debug)]
pub struct Config {
    pub root: PathBuf,
    pub data_dir: PathBuf,
    pub db_path: PathBuf,
    pub upload_dir: PathBuf,
    pub themes_dir: PathBuf,
    pub frontend_dir: PathBuf,
    pub jwt_secret: String,
    pub host: String,
    pub port: u16,
    pub render_host: String,
    pub render_port: u16,
    pub api_origin: String,
}

fn read_env_file(path: &Path) -> Vec<(String, String)> {
    let Ok(text) = fs::read_to_string(path) else {
        return Vec::new();
    };
    text.lines()
        .filter_map(|line| {
            let line = line.trim();
            if line.is_empty() || line.starts_with('#') {
                return None;
            }
            let (key, value) = line.split_once('=')?;
            let mut value = value.trim().to_string();
            if ((value.starts_with('"') && value.ends_with('"'))
                || (value.starts_with('\'') && value.ends_with('\'')))
                && value.len() >= 2
            {
                value = value[1..value.len() - 1].to_string();
            }
            Some((key.trim().to_string(), value))
        })
        .collect()
}

fn var(pairs: &[(String, String)], key: &str) -> Option<String> {
    env::var(key).ok().filter(|v| !v.is_empty()).or_else(|| {
        pairs
            .iter()
            .rev()
            .find(|(k, _)| k == key)
            .map(|(_, v)| v.clone())
    })
}

fn resolve_from(base: &Path, value: &str) -> PathBuf {
    let path = PathBuf::from(value);
    if path.is_absolute() {
        path
    } else {
        base.join(path)
    }
}

impl Config {
    pub fn load() -> anyhow::Result<Arc<Self>> {
        let root = env::var("LILL_ROOT")
            .map(PathBuf::from)
            .unwrap_or(std::env::current_dir()?);
        let pairs = read_env_file(&root.join(".env"));

        let data_dir = var(&pairs, "DATA_DIR")
            .map(|v| resolve_from(&root, &v))
            .unwrap_or_else(|| root.join("data"));
        fs::create_dir_all(&data_dir)?;

        let db_path = var(&pairs, "DB_PATH")
            .map(|v| resolve_from(&root, &v))
            .unwrap_or_else(|| data_dir.join("lill.db"));
        if let Some(parent) = db_path.parent() {
            fs::create_dir_all(parent)?;
        }

        let upload_dir = var(&pairs, "UPLOAD_DIR")
            .map(|v| resolve_from(&root, &v))
            .unwrap_or_else(|| data_dir.join("uploads"));
        fs::create_dir_all(&upload_dir)?;

        let themes_dir = var(&pairs, "THEMES_DIR")
            .map(|v| resolve_from(&root, &v))
            .unwrap_or_else(|| root.join("frontend/themes"));
        let dist = root.join("frontend/dist");
        let public = root.join("frontend/public");
        let frontend_dir = if dist.is_dir() { dist } else { public };

        let jwt_path = data_dir.join("jwt-secret.txt");
        let jwt_secret = match var(&pairs, "JWT_SECRET") {
            Some(v) => v,
            None => match fs::read_to_string(&jwt_path) {
                Ok(v) if !v.trim().is_empty() => v.trim().to_string(),
                _ => create_secret(&jwt_path)?,
            },
        };

        let host = var(&pairs, "HOST").unwrap_or_else(|| "127.0.0.1".into());
        let port = var(&pairs, "PORT")
            .and_then(|v| v.parse().ok())
            .unwrap_or(3100);
        let render_host = var(&pairs, "RENDER_HOST").unwrap_or_else(|| "127.0.0.1".into());
        let render_port = var(&pairs, "RENDER_PORT")
            .and_then(|v| v.parse().ok())
            .unwrap_or(8080);
        let api_origin =
            var(&pairs, "API_ORIGIN").unwrap_or_else(|| format!("http://127.0.0.1:{port}"));

        Ok(Arc::new(Self {
            root,
            data_dir,
            db_path,
            upload_dir,
            themes_dir,
            frontend_dir,
            jwt_secret,
            host,
            port,
            render_host,
            render_port,
            api_origin,
        }))
    }

    pub fn render_version_path(&self) -> PathBuf {
        self.data_dir.join("render.version")
    }

    pub fn published_dir(&self) -> PathBuf {
        self.data_dir.join("published")
    }
}

fn create_secret(path: &Path) -> anyhow::Result<String> {
    let mut bytes = [0u8; 32];
    rand::rng().fill_bytes(&mut bytes);
    let secret = hex::encode(bytes);
    fs::write(path, &secret)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o600));
    }
    Ok(secret)
}
