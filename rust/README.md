# lill Rust 工作区（lill 1.0.0）

`lill-api`（Headless API）与 `lill-web`（SSR / 静态发布 / API 网关）两个独立二进制。

## 目录

```text
crates/
  core/src/
    config.rs      # .env / 环境变量 / 路径与密钥
    db.rs          # SQLite schema、迁移、种子数据
    auth.rs        # scrypt 密码、JWT、CSRF
    util.rs        # Markdown、摘要、日期、分页、slug
    permalinks.rs  # 永久链接渲染与解析
    themes.rs      # theme.json 解析、主题配置与设置投影
    service.rs     # PublicData、list/bootstrap/moments 查询
  api/src/
    main.rs
    helpers.rs
    moments.rs     # /api/v1/moments 说说发布/点赞/评论
    public_handlers/
      mod.rs auth.rs install.rs site.rs content.rs comments.rs feed.rs
    admin_handlers/
      mod.rs content.rs editor.rs taxonomy.rs options.rs themes.rs
      comments.rs users.rs widgets.rs media.rs system.rs
  web/src/
    main.rs        # 静态资源、API 代理、SSR 缓存、静态发布器
    template.rs    # lill 主题模板引擎
    document.rs    # HTML 文档与 SEO/SSR 注入
deploy-local.sh
```

## 命令

```bash
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test
cargo build --release
../rust/deploy-local.sh
```

## 门禁

- 所有写接口要求有效 JWT + 角色权限；Admin/Moments 写操作还要求 `X-CSRF-Token`。
- 未登录 `POST /api/v1/moments` 返回 401；伪造 token 返回 401；缺 CSRF 返回 403。
- 公开页面缓存旁路带 Cookie/Authorization/preview 的请求；发布产物按 `data/render.version` 切换。

## 许可

PolyForm Noncommercial License 1.0.0（禁止商业用途），见根目录 `LICENSE` 与 `NOTICE`。
