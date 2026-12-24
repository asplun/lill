mod admin_handlers;
mod helpers;
mod media;
mod meting;
mod moments;
mod public_handlers;
mod qishui_cdp;
mod qr_login;

use axum::Router;
use axum::extract::DefaultBodyLimit;
use axum::routing::{delete, get, patch, post, put};
use lill_core::config::Config;
use lill_core::db::AppCtx;

async fn health() -> axum::Json<serde_json::Value> {
    axum::Json(
        serde_json::json!({"code":0,"message":"ok","data":{"service":"lill-api","version":env!("CARGO_PKG_VERSION")}}),
    )
}

fn app(ctx: AppCtx) -> Router {
    Router::new()
        .route("/health", get(health))
        // install / auth
        .route(
            "/api/v1/install/status",
            get(public_handlers::install_status),
        )
        .route("/api/v1/install", post(public_handlers::install))
        .route("/api/v1/auth/login", post(public_handlers::login))
        .route("/api/v1/auth/me", get(public_handlers::me))
        .route("/api/v1/auth/profile", put(public_handlers::update_profile))
        .route("/api/v1/auth/register", post(public_handlers::register))
        // public site
        .route(
            "/api/v1/site/bootstrap",
            get(public_handlers::site_bootstrap),
        )
        .route("/api/v1/site/routes", get(public_handlers::site_routes))
        .route("/api/v1/site/snapshot", get(public_handlers::site_snapshot))
        .route("/api/v1/posts", get(public_handlers::list_posts_public))
        .route("/api/v1/pages", get(public_handlers::list_pages_public))
        .route("/api/v1/archives", get(public_handlers::archives_public))
        .route(
            "/api/v1/comments/recent",
            get(public_handlers::recent_comments_public),
        )
        .route(
            "/api/v1/posts/{slug}",
            get(public_handlers::post_detail_public),
        )
        .route(
            "/api/v1/posts/{slug}/unlock",
            post(public_handlers::unlock_post),
        )
        .route(
            "/api/v1/categories",
            get(public_handlers::categories_public),
        )
        .route("/api/v1/tags", get(public_handlers::tags_public))
        .route(
            "/api/v1/options/public",
            get(public_handlers::options_public),
        )
        .route("/api/v1/meting", get(meting::meting_handler))
        .route("/api/v1/media", get(media::media_list_handler))
        .route("/api/v1/media/cover", get(media::media_cover_handler))
        .route("/api/v1/media/reviews", get(media::media_reviews_handler))
        .route("/api/v1/admin/meting/qr/create", post(qr_login::create_qr))
        .route("/api/v1/admin/meting/qr/check", post(qr_login::check_qr))
        .route("/api/v1/admin/meting/qr/status", get(qr_login::qr_status))
        .route(
            "/api/v1/admin/meting/qr/refresh",
            post(qr_login::qr_refresh),
        )
        .route(
            "/api/v1/admin/meting/qr/qishui/verify/start",
            post(qr_login::qishui_verify_start),
        )
        .route(
            "/api/v1/admin/meting/qr/qishui/verify/request",
            post(qr_login::qishui_verify_request),
        )
        .route(
            "/api/v1/admin/meting/qr/qishui/verify/complete",
            post(qr_login::qishui_verify_complete),
        )
        .route(
            "/api/v1/comments",
            get(public_handlers::comments_get).post(public_handlers::comments_create),
        )
        .route(
            "/api/v1/comments/{id}/like",
            post(public_handlers::comment_like),
        )
        .route("/api/v1/posts/{id}/like", post(public_handlers::post_like))
        .route(
            "/api/v1/comments/{id}",
            delete(public_handlers::comment_delete),
        )
        .route("/api/v1/feed", get(public_handlers::feed))
        .route("/api/v1/sitemap.xml", get(public_handlers::sitemap))
        .route("/robots.txt", get(public_handlers::robots))
        .route(
            "/api/v1/moments",
            get(moments::list_moments).post(moments::create_moment),
        )
        .route("/api/v1/moments/{id}", delete(moments::delete_moment))
        .route("/api/v1/moments/{id}/like", post(moments::like_moment))
        .route(
            "/api/v1/moments/{id}/comments",
            get(moments::list_moment_comments).post(moments::create_moment_comment),
        )
        // admin content
        .route(
            "/api/v1/admin/stats/dashboard",
            get(admin_handlers::dashboard_stats),
        )
        .route(
            "/api/v1/admin/stats/system",
            get(admin_handlers::system_stats),
        )
        .route(
            "/api/v1/admin/system/version",
            get(admin_handlers::system_version),
        )
        .route(
            "/api/v1/admin/system/health",
            get(admin_handlers::system_health),
        )
        .route(
            "/api/v1/admin/system/monitor",
            get(admin_handlers::system_monitor),
        )
        .route("/api/v1/admin/sites", get(admin_handlers::system_sites))
        .route(
            "/api/v1/admin/posts",
            get(admin_handlers::admin_posts_list).post(admin_handlers::admin_post_create),
        )
        .route(
            "/api/v1/admin/posts/recent",
            get(admin_handlers::admin_posts_recent),
        )
        .route(
            "/api/v1/admin/posts/batch",
            post(admin_handlers::admin_posts_batch),
        )
        .route(
            "/api/v1/admin/posts/{id}",
            get(admin_handlers::admin_posts_get)
                .put(admin_handlers::admin_post_update)
                .delete(admin_handlers::admin_post_delete),
        )
        .route(
            "/api/v1/admin/posts/{id}/autosave",
            get(admin_handlers::admin_autosave_get)
                .post(admin_handlers::admin_autosave_put)
                .put(admin_handlers::admin_autosave_put)
                .delete(admin_handlers::admin_autosave_delete),
        )
        .route(
            "/api/v1/admin/posts/{id}/versions",
            get(admin_handlers::admin_versions_list),
        )
        .route("/api/v1/admin/pages", get(admin_handlers::admin_pages_list))
        .route(
            "/api/v1/admin/pages/reorder",
            post(admin_handlers::admin_pages_reorder),
        )
        .route(
            "/api/v1/admin/pages/batch",
            post(admin_handlers::admin_posts_batch),
        )
        .route(
            "/api/v1/admin/page-templates",
            get(admin_handlers::admin_page_templates),
        )
        .route(
            "/api/v1/admin/editor-fields",
            get(admin_handlers::admin_editor_fields),
        )
        .route(
            "/api/v1/admin/editor-extensions",
            get(admin_handlers::admin_editor_extensions),
        )
        // taxonomy
        .route(
            "/api/v1/admin/categories",
            get(admin_handlers::admin_categories_list).post(admin_handlers::admin_category_create),
        )
        .route(
            "/api/v1/admin/categories/reorder",
            post(admin_handlers::admin_categories_reorder),
        )
        .route(
            "/api/v1/admin/categories/batch",
            post(admin_handlers::admin_category_batch),
        )
        .route(
            "/api/v1/admin/categories/{id}",
            put(admin_handlers::admin_category_update)
                .delete(admin_handlers::admin_category_delete),
        )
        .route(
            "/api/v1/admin/tags",
            get(admin_handlers::admin_tags_list).post(admin_handlers::admin_tag_create),
        )
        .route(
            "/api/v1/admin/tags/reorder",
            post(admin_handlers::admin_tags_reorder),
        )
        .route(
            "/api/v1/admin/tags/batch",
            post(admin_handlers::admin_tag_batch),
        )
        .route(
            "/api/v1/admin/tags/{id}",
            put(admin_handlers::admin_tag_update).delete(admin_handlers::admin_tag_delete),
        )
        // options
        .route(
            "/api/v1/admin/options",
            get(admin_handlers::admin_options_get).put(admin_handlers::admin_options_put),
        )
        .route(
            "/api/v1/admin/permalinks/resolve",
            post(admin_handlers::admin_permalink_resolve),
        )
        // themes
        .route(
            "/api/v1/admin/themes",
            get(admin_handlers::admin_themes_list),
        )
        .route(
            "/api/v1/admin/themes/batch",
            post(admin_handlers::admin_themes_batch),
        )
        .route(
            "/api/v1/admin/themes/install",
            post(helpers::not_implemented),
        )
        .route(
            "/api/v1/admin/themes/files",
            get(admin_handlers::admin_themes_files),
        )
        .route(
            "/api/v1/admin/themes/file",
            get(admin_handlers::admin_themes_file_get).put(admin_handlers::admin_themes_file_put),
        )
        .route(
            "/api/v1/admin/themes/{theme_id}/activate",
            post(admin_handlers::admin_theme_activate),
        )
        .route(
            "/api/v1/admin/themes/{theme_id}/settings",
            get(admin_handlers::admin_theme_settings_get)
                .put(admin_handlers::admin_theme_settings_put),
        )
        .route(
            "/api/v1/admin/themes/{theme_id}",
            delete(admin_handlers::admin_theme_delete),
        )
        // comments
        .route(
            "/api/v1/admin/comments",
            get(admin_handlers::admin_comments_list),
        )
        .route(
            "/api/v1/admin/comments/recent",
            get(admin_handlers::admin_comments_recent),
        )
        .route(
            "/api/v1/admin/comments/export",
            get(admin_handlers::admin_comments_export),
        )
        .route(
            "/api/v1/admin/comments/batch-status",
            patch(admin_handlers::admin_comments_batch_status),
        )
        .route(
            "/api/v1/admin/comments/batch-delete",
            post(admin_handlers::admin_comments_batch_delete),
        )
        .route(
            "/api/v1/admin/comments/{id}",
            put(admin_handlers::admin_comment_update).delete(admin_handlers::admin_comment_delete),
        )
        .route(
            "/api/v1/admin/comments/{id}/status",
            patch(admin_handlers::admin_comment_status),
        )
        .route(
            "/api/v1/admin/comments/{id}/reply",
            post(admin_handlers::admin_comment_reply),
        )
        // users / widgets / logs / misc
        .route(
            "/api/v1/admin/users",
            get(admin_handlers::admin_users_list).post(admin_handlers::admin_user_create),
        )
        .route(
            "/api/v1/admin/users/batch",
            post(admin_handlers::admin_users_batch),
        )
        .route(
            "/api/v1/admin/users/{id}",
            get(admin_handlers::admin_user_get)
                .put(admin_handlers::admin_user_update)
                .delete(admin_handlers::admin_user_delete),
        )
        .route(
            "/api/v1/admin/widgets",
            get(admin_handlers::admin_widgets_list).post(admin_handlers::admin_widget_create),
        )
        .route(
            "/api/v1/admin/widgets/batch",
            post(admin_handlers::admin_widget_batch),
        )
        .route(
            "/api/v1/admin/widgets/{id}",
            put(admin_handlers::admin_widget_update).delete(admin_handlers::admin_widget_delete),
        )
        .route(
            "/api/v1/admin/logs",
            get(admin_handlers::admin_logs_list)
                .delete(admin_handlers::admin_logs_delete)
                .post(admin_handlers::admin_logs_delete),
        )
        .route(
            "/api/v1/admin/logs/batch",
            post(admin_handlers::admin_logs_delete),
        )
        .route(
            "/api/v1/admin/logs/stats",
            get(admin_handlers::admin_logs_stats),
        )
        .route(
            "/api/v1/admin/plugins",
            get(admin_handlers::admin_plugins_list),
        )
        .route(
            "/api/v1/admin/plugin-menus",
            get(admin_handlers::admin_plugin_menus),
        )
        .route("/api/v1/admin/media", get(admin_handlers::admin_media_list))
        .route(
            "/api/v1/admin/media/upload",
            post(admin_handlers::admin_media_upload),
        )
        .route(
            "/api/v1/admin/media/batch",
            post(admin_handlers::admin_media_batch),
        )
        .route(
            "/api/v1/admin/media/{id}",
            get(admin_handlers::admin_media_get)
                .put(admin_handlers::admin_media_update)
                .delete(admin_handlers::admin_media_delete),
        )
        .route(
            "/api/v1/admin/media/{id}/replace",
            post(admin_handlers::admin_media_replace),
        )
        .route(
            "/api/v1/admin/backup/list",
            get(admin_handlers::admin_backup_list),
        )
        .route(
            "/api/v1/admin/import/typecho",
            post(admin_handlers::admin_import_typecho)
                .layer(DefaultBodyLimit::max(48 * 1024 * 1024)),
        )
        .route(
            "/api/v1/admin/backup/progress",
            get(admin_handlers::admin_backup_progress),
        )
        .fallback(public_handlers::not_found)
        .with_state(ctx)
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::from_default_env()
                .add_directive("lill_api=info".parse()?),
        )
        .init();
    let cfg = Config::load()?;
    let ctx = AppCtx::open(cfg.clone())?;
    qr_login::spawn_cookie_monitor(ctx.clone());
    let listener = tokio::net::TcpListener::bind((cfg.host.as_str(), cfg.port)).await?;
    tracing::info!("lill-api listening on http://{}:{}", cfg.host, cfg.port);
    axum::serve(listener, app(ctx)).await?;
    Ok(())
}
