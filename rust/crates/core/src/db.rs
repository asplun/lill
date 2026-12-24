use crate::config::Config;
use crate::util::{plain_text, render_md, sql_now, uid};
use rusqlite::{Connection, OptionalExtension};
use std::collections::BTreeMap;
use std::fs;
use std::sync::{Arc, Mutex, MutexGuard};

pub const SCHEMA_SQL: &str = r#"
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, email TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL, nickname TEXT, avatar TEXT, bio TEXT,
  role TEXT DEFAULT 'subscriber', status TEXT DEFAULT 'active',
  token_version INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS posts (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, slug TEXT UNIQUE NOT NULL,
  content TEXT NOT NULL DEFAULT '', html_content TEXT, excerpt TEXT, excerpt_auto INTEGER, cover_image TEXT,
  type TEXT DEFAULT 'post', status TEXT DEFAULT 'draft', visibility TEXT DEFAULT 'public',
  password TEXT, comment_allowed INTEGER DEFAULT 1, allow_ping INTEGER DEFAULT 1, allow_feed INTEGER DEFAULT 1, view_count INTEGER DEFAULT 0,
  comment_count INTEGER DEFAULT 0, sticky INTEGER DEFAULT 0, "order" INTEGER DEFAULT 0, likes INTEGER DEFAULT 0,
  published_at TEXT, author_id TEXT NOT NULL, category_id TEXT, fields TEXT DEFAULT '{}',
  template TEXT DEFAULT '', parent_id TEXT,
  created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_posts_slug ON posts(slug);
CREATE INDEX IF NOT EXISTS idx_posts_status ON posts(status);
CREATE INDEX IF NOT EXISTS idx_posts_type ON posts(type);
CREATE INDEX IF NOT EXISTS idx_posts_category ON posts(category_id);
CREATE INDEX IF NOT EXISTS idx_posts_published_at ON posts(published_at);
CREATE INDEX IF NOT EXISTS idx_posts_author ON posts(author_id);
CREATE INDEX IF NOT EXISTS idx_posts_type_status ON posts(type, status);
CREATE INDEX IF NOT EXISTS idx_posts_parent ON posts(parent_id);

CREATE TABLE IF NOT EXISTS post_versions (
  id TEXT PRIMARY KEY, post_id TEXT NOT NULL, title TEXT, content TEXT,
  html_content TEXT, excerpt TEXT, status TEXT, author_id TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS post_drafts (
  id TEXT PRIMARY KEY, post_id TEXT UNIQUE NOT NULL, title TEXT, content TEXT,
  excerpt TEXT, author_id TEXT, updated_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY, name TEXT UNIQUE NOT NULL, slug TEXT UNIQUE NOT NULL,
  description TEXT, parent_id TEXT, sort_order INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS tags (
  id TEXT PRIMARY KEY, name TEXT UNIQUE NOT NULL, slug TEXT UNIQUE NOT NULL,
  sort_order INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS post_tags (post_id TEXT, tag_id TEXT, PRIMARY KEY (post_id, tag_id));
CREATE TABLE IF NOT EXISTS post_categories (post_id TEXT NOT NULL, category_id TEXT NOT NULL, PRIMARY KEY (post_id, category_id));
CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY, content TEXT NOT NULL, status TEXT DEFAULT 'pending',
  user_agent TEXT, ip TEXT, parent_id TEXT, author_name TEXT, author_email TEXT, author_url TEXT,
  post_id TEXT NOT NULL, user_id TEXT, likes INTEGER DEFAULT 0, author_qq TEXT,
  created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_comments_post ON comments(post_id);
CREATE INDEX IF NOT EXISTS idx_comments_status ON comments(status);
CREATE INDEX IF NOT EXISTS idx_comments_parent ON comments(parent_id);
CREATE TABLE IF NOT EXISTS media (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, path TEXT NOT NULL, url TEXT NOT NULL,
  mime_type TEXT NOT NULL, size INTEGER DEFAULT 0, width INTEGER, height INTEGER,
  alt TEXT, slug TEXT, description TEXT, post_id TEXT, uploader_id TEXT, thumbnail_url TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS options (
  id TEXT PRIMARY KEY, key TEXT UNIQUE NOT NULL, value TEXT NOT NULL DEFAULT '',
  autoload INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS logs (
  id TEXT PRIMARY KEY, action TEXT NOT NULL, detail TEXT,
  user_id TEXT, ip TEXT, created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS themes (
  id TEXT PRIMARY KEY, theme_id TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
  version TEXT DEFAULT '1.0.0', active INTEGER DEFAULT 0, config TEXT DEFAULT '{}',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS plugins (
  id TEXT PRIMARY KEY, dir TEXT UNIQUE NOT NULL, name TEXT,
  version TEXT DEFAULT '1.0.0', description TEXT, active INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS likes (
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  voter_key TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (target_type, target_id, voter_key)
);
CREATE INDEX IF NOT EXISTS idx_likes_target ON likes(target_type, target_id);
CREATE TABLE IF NOT EXISTS moments (
  id TEXT PRIMARY KEY, content TEXT NOT NULL, images TEXT DEFAULT '[]', location TEXT, mood TEXT, cat TEXT DEFAULT '',
  visibility TEXT DEFAULT 'public', status TEXT DEFAULT 'published', author_id TEXT,
  likes INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS moment_categories (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, slug TEXT UNIQUE NOT NULL,
  sort_order INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_moments_created_at ON moments(created_at);
CREATE TABLE IF NOT EXISTS moment_comments (
  id TEXT PRIMARY KEY, moment_id TEXT NOT NULL, content TEXT NOT NULL, status TEXT DEFAULT 'pending',
  parent_id TEXT, user_id TEXT, author_name TEXT, author_email TEXT, author_url TEXT, author_qq TEXT,
  likes INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_moment_comments_moment ON moment_comments(moment_id);
CREATE TABLE IF NOT EXISTS widgets (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL, content TEXT DEFAULT '',
  position TEXT DEFAULT 'sidebar', sort_order INTEGER DEFAULT 0, enabled INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now'))
);
"#;

#[derive(Clone)]
pub struct AppCtx {
    pub cfg: Arc<Config>,
    pub db: Arc<Mutex<Connection>>,
}

pub type DbGuard<'a> = MutexGuard<'a, Connection>;

impl AppCtx {
    pub fn open(cfg: Arc<Config>) -> anyhow::Result<Self> {
        let conn = Connection::open(&cfg.db_path)?;
        conn.execute_batch("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA synchronous=NORMAL; PRAGMA wal_autocheckpoint=200;")?;
        conn.execute_batch(SCHEMA_SQL)?;
        let ctx = Self {
            cfg,
            db: Arc::new(Mutex::new(conn)),
        };
        ctx.bootstrap_database()?;
        Ok(ctx)
    }

    pub fn conn(&self) -> DbGuard<'_> {
        self.db.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn bootstrap_database(&self) -> anyhow::Result<()> {
        let conn = self.conn();
        // Basic migrations for old-ish databases.
        let ensure_col = |conn: &Connection, table: &str, col: &str, ddl: &str| {
            let exists: Option<String> = conn
                .query_row(
                    "SELECT name FROM sqlite_master WHERE type='table' AND name=?1",
                    [table],
                    |r| r.get(0),
                )
                .optional()
                .ok()
                .flatten();
            if exists.is_none() {
                return;
            }
            let mut stmt = conn.prepare(&format!("PRAGMA table_info({})", table)).ok();
            if let Some(s) = stmt.as_mut() {
                let cols: Vec<String> = s
                    .query_map([], |r| r.get::<_, String>(1))
                    .ok()
                    .map(|it| it.filter_map(|x| x.ok()).collect())
                    .unwrap_or_default();
                if !cols.iter().any(|c| c == col) {
                    let _ =
                        conn.execute_batch(&format!("ALTER TABLE {} ADD COLUMN {}", table, ddl));
                }
            }
        };
        ensure_col(
            &conn,
            "users",
            "token_version",
            "token_version INTEGER NOT NULL DEFAULT 0",
        );
        ensure_col(&conn, "posts", "template", "template TEXT DEFAULT ''");
        ensure_col(&conn, "posts", "parent_id", "parent_id TEXT");
        ensure_col(&conn, "posts", "likes", "likes INTEGER DEFAULT 0");
        ensure_col(&conn, "comments", "likes", "likes INTEGER DEFAULT 0");
        ensure_col(&conn, "comments", "author_qq", "author_qq TEXT");
        ensure_col(&conn, "moments", "cat", "cat TEXT DEFAULT ''");
        ensure_col(
            &conn,
            "widgets",
            "updated_at",
            "updated_at TEXT DEFAULT (datetime('now'))",
        );

        // Seed default options (same defaults as the Node implementation).
        let defaults = [
            ("site_name", "lill 博客"),
            ("site_description", "一个轻量可扩展的博客系统"),
            ("site_keywords", ""),
            ("site_url", ""),
            ("posts_per_page", "10"),
            ("posts_order", "date"),
            ("excerpt_length", "200"),
            ("excerpt_type", "text"),
            ("feed_items", "20"),
            ("allow_register", "false"),
            ("comment_moderation", "true"),
            ("comments_disabled", "false"),
            ("comment_order", "desc"),
            ("comment_max_length", "2000"),
            ("comments_per_page", "20"),
            ("comment_display", "threaded"),
            ("active_theme", "default"),
            ("permalink", "/archives/{cid}/"),
            ("page_pattern", "/page/{slug}"),
            ("category_prefix", "/category/{slug}/"),
            ("tag_prefix", "/tag/{slug}/"),
            ("archive_path", "/archive"),
            ("search_path", "/search"),
        ];
        for (k, v) in defaults {
            let exists: Option<String> = conn
                .query_row("SELECT id FROM options WHERE key=?1", [k], |r| r.get(0))
                .optional()?;
            if exists.is_none() {
                conn.execute(
                    "INSERT INTO options (id, key, value, autoload) VALUES (?1, ?2, ?3, 1)",
                    rusqlite::params![uid(), k, v],
                )?;
            }
        }

        // Register themes from disk.
        self.scan_themes(&conn)?;

        // Default theme row if missing.
        let has_theme: Option<String> = conn
            .query_row("SELECT id FROM themes WHERE theme_id='default'", [], |r| {
                r.get(0)
            })
            .optional()?;
        if has_theme.is_none() {
            conn.execute("INSERT INTO themes (id, theme_id, name, version, active, config) VALUES (?1,'default','默认主题','1.0.0',1,'{}')", [uid()])?;
        }
        let installed: bool = is_installed_conn(&conn);
        if installed
            && conn
                .query_row("SELECT id FROM options WHERE key='installed'", [], |r| {
                    r.get::<_, String>(0)
                })
                .optional()?
                .is_none()
        {
            conn.execute(
                "INSERT INTO options (id, key, value, autoload) VALUES (?1,'installed','true',1)",
                [uid()],
            )?;
        }
        Ok(())
    }

    pub fn scan_themes(&self, conn: &Connection) -> anyhow::Result<()> {
        let Ok(entries) = fs::read_dir(&self.cfg.themes_dir) else {
            return Ok(());
        };
        for entry in entries.flatten() {
            if !entry.path().is_dir() {
                continue;
            }
            let manifest_path = entry.path().join("theme.json");
            let Ok(text) = fs::read_to_string(&manifest_path) else {
                continue;
            };
            let Ok(manifest) = serde_json::from_str::<serde_json::Value>(&text) else {
                continue;
            };
            let Some(id) = manifest.get("id").and_then(|v| v.as_str()) else {
                continue;
            };
            if !entry.path().join("index.html").exists() {
                continue;
            }
            let name = manifest.get("name").and_then(|v| v.as_str()).unwrap_or(id);
            let version = manifest
                .get("version")
                .and_then(|v| v.as_str())
                .unwrap_or("1.0.0");
            let exists: Option<String> = conn
                .query_row("SELECT id FROM themes WHERE theme_id=?1", [id], |r| {
                    r.get(0)
                })
                .optional()?;
            if exists.is_none() {
                let active = if id == "default" { 1 } else { 0 };
                conn.execute(
                    "INSERT INTO themes (id, theme_id, name, version, active, config) VALUES (?1, ?2, ?3, ?4, ?5, '{}')",
                    rusqlite::params![uid(), id, name, version, active],
                )?;
            } else {
                conn.execute(
                    "UPDATE themes SET name=?1, version=?2 WHERE theme_id=?3",
                    rusqlite::params![name, version, id],
                )?;
            }
        }
        Ok(())
    }

    pub fn is_installed(&self) -> bool {
        is_installed_conn(&self.conn())
    }

    pub fn option(&self, key: &str, default: &str) -> String {
        self.conn()
            .query_row("SELECT value FROM options WHERE key=?1", [key], |r| {
                r.get::<_, String>(0)
            })
            .optional()
            .ok()
            .flatten()
            .filter(|v| !v.trim().is_empty())
            .unwrap_or_else(|| default.to_string())
    }

    pub fn options_all(&self) -> BTreeMap<String, String> {
        let conn = self.conn();
        let mut out = BTreeMap::new();
        if let Ok(mut stmt) = conn.prepare("SELECT key, value FROM options")
            && let Ok(rows) =
                stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
        {
            for row in rows.flatten() {
                out.insert(row.0, row.1);
            }
        }
        out
    }

    pub fn bump_render_version(&self) -> String {
        let next = format!("{}", chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0));
        let path = self.cfg.render_version_path();
        let tmp = path.with_extension("tmp");
        if fs::write(&tmp, &next).is_ok() {
            let _ = fs::rename(&tmp, &path);
        }
        next
    }

    pub fn render_version(&self) -> String {
        fs::read_to_string(self.cfg.render_version_path())
            .map(|s| s.trim().to_string())
            .unwrap_or_else(|_| "1".to_string())
    }

    pub fn create_welcome_post_if_needed(
        &self,
        admin_id: &str,
        cat_id: &str,
    ) -> anyhow::Result<()> {
        let conn = self.conn();
        let count: i64 = conn.query_row("SELECT COUNT(*) FROM posts", [], |r| r.get(0))?;
        if count > 0 {
            return Ok(());
        }
        let content = r#"欢迎使用 **lill** —— 一个轻量、可扩展、前后端分离的博客系统。

这是系统为你准备的默认文章。你可以直接编辑它，或删除后开始写作。

## 快速上手

- **后台地址**：`/admin/`
- **发布说说**：`/moments/`
- **更换主题**：后台 → 外观，切换主题并进入主题专属设置
- **发布文章**：后台 → 文章 → 新建文章

## 开始写作

现在，去写下你的第一篇文章吧。"#;
        let id = uid();
        let html = render_md(content);
        let excerpt = plain_text(content).chars().take(200).collect::<String>();
        let now = sql_now();
        conn.execute(
            r#"INSERT INTO posts (id, title, slug, content, html_content, excerpt, excerpt_auto, type, status, visibility, published_at, author_id, category_id, created_at, updated_at)
               VALUES (?1,'Hello World','hello-world',?2,?3,?4,1,'post','published','public',?5,?6,?7,?5,?5)"#,
            rusqlite::params![id, content, html, excerpt, now, admin_id, cat_id],
        )?;
        Ok(())
    }
}

pub fn is_installed_conn(conn: &Connection) -> bool {
    if let Ok(val) = conn.query_row("SELECT value FROM options WHERE key='installed'", [], |r| {
        r.get::<_, String>(0)
    }) && val == "true"
    {
        return true;
    }
    conn.query_row("SELECT COUNT(*) FROM users", [], |r| r.get::<_, i64>(0))
        .unwrap_or(0)
        > 0
}
