# lill 博客系统（Rust 版）v1.0.0

轻量、可扩展、前后端分离的博客系统。后端为 Headless JSON API，前台为独立 SSR 与静态发布服务，主题是模板包（`theme.json` + HTML + CSS/JS），后台为静态 SPA。

## 架构

```text
浏览器
  │
lill-web（Rust / Axum，默认 :8080）
  ├─ /v/<build> 与版本化静态 HTML（STATIC）
  ├─ /api/v1/*、/feed.xml、/sitemap.xml、/robots.txt ──反向代理──▶ lill-api（:3100）
  ├─ /admin/、/*.js、/themes/*、/uploads/* ──静态资源
  └─ 其他页面 ──SSR──▶ 主题模板引擎 + 默认主题 + HTML 缓存
lill-api（Rust / Axum，SQLite WAL）
  ├─ 安装向导 / 认证 / 内容 / 分类标签 / 评论 / 主题设置 / 小工具 / 用户 / 媒体
  ├─ /api/v1/moments 说说与说说评论
  ├─ /api/v1/site/routes、/api/v1/site/snapshot
  └─ 写操作后递增 data/render.version → lill-web 增量预渲染
```

- **前后端分离**：`lill-api` 只返回 JSON；`lill-web` 独立负责模板渲染、SSR、静态发布、缓存与静态资源；后台是独立静态 SPA。
- **复杂主题不卡**：模板只在 Rust 服务端编译渲染；公开页面预渲染为版本化 HTML，正常访问由网关/服务直接返回静态文件，带 ETag/304 与 `X-Render-Cache` 状态。
- **前台发布（说说）**：`/moments/` 公开说说流；管理员、编辑、作者登录后通过右下角「+ 发布说说」直接发布文字、图片、位置与心情，支持点赞、删除。
- **主题协议**：`frontend/themes/<id>/theme.json` + HTML 模板 + `style.css` + `theme.js`；模板语法支持 `{include}`、`{if}/{else}/{/if}`、`{loop ... as ...}`、`{$var|filter}`、`{* comment *}`；默认主题内置 `moments.html`。主题还可在 `theme.json` 中声明 `editorFields` 与 `editorExtension`，向后台编辑器提供字段、显隐条件和自定义脚本/插槽，详见 [主题编辑器扩展](docs/主题编辑器扩展.md)。
- **安装与部署分离**：部署只需要两个 Rust 二进制 + 数据目录；首次通过 `/admin/install/` 可视化向导完成站点、管理员、主题与阅读/评论/永久链接初始化。

## 目录结构

```text
frontend/                 # Astro 后台外壳 + 静态资源 + 主题模板
  src/pages/admin/        # 后台、登录、安装向导
  public/                 # api.js / theme.js / moments.js / admin 资源
  themes/default/         # 默认主题模板与样式
rust/                     # Rust workspace
  crates/core/            # SQLite / 认证 / Markdown / 永久链接 / 主题 / PageData
  crates/api/             # lill-api（public_handlers / admin_handlers / moments）
  crates/web/             # lill-web（模板引擎 / SSR / 发布器 / API 代理）
  deploy-local.sh         # 本地启动/停止脚本
data/                     # 运行时数据（已 gitignore）：SQLite、uploads、published、logs
docs/legacy-node/         # 旧 Node 版历史文档，仅作参考
screenshots/              # 历史界面截图
```

## 安装文档

> Release 安装包已包含 Linux amd64 / arm64 预编译二进制与构建后的前端，可直接按宝塔可视化教程上传部署。

- [Linux 安装教程](docs/Linux安装教程.md)
- [宝塔安装教程](docs/宝塔安装教程.md)

## 本地部署

前置：Rust stable、Node/npm（仅重建前端时需要）。

```bash
cd frontend && npm install && npm run build && cd ..
./rust/deploy-local.sh          # 构建并启动 lill-api + lill-web
./rust/deploy-local.sh --stop   # 停止
```

本地地址：

| 入口 | 地址 |
|---|---|
| 站点 | http://127.0.0.1:8080/ |
| 说说/前台发布 | http://127.0.0.1:8080/moments/ |
| 安装向导 | http://127.0.0.1:8080/admin/install/ |
| 管理后台 | http://127.0.0.1:8080/admin/ |
| Headless API | http://127.0.0.1:3100/api/v1/ |

默认演示数据目录为 `data/`（`lill.db`、`uploads/`、`published/`、`logs/`、`pids/`）。环境变量：`DATA_DIR`、`API_PORT`、`WEB_PORT`、`API_ORIGIN`、`JWT_SECRET`。

## 验证

```bash
cd rust
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test
cargo build --release
```

- 单元测试覆盖：认证密码/JWT、永久链接渲染与解析、主题模板渲染/过滤器、说说模型与公开数据查询。
- 端到端手工验证：安装向导、后台登录与文章/分类/评论/主题/用户/媒体、`/moments/` 前台说说发布/点赞/删除、静态发布 `STATIC` 命中、登录态 401/CSRF 403 门禁。


## 许可协议

本项目采用公开标准协议 **PolyForm Noncommercial License 1.0.0**，禁止商业用途。完整协议文本见仓库根目录 [LICENSE](LICENSE)，Required Notice 见 [NOTICE](NOTICE)。协议取自 PolyForm Project 官方，未自行改写。
