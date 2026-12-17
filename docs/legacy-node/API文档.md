# lill API 文档

> 版本：v1.4.0 ｜ 后端：Node.js 原生 HTTP + SQLite ｜ 前端：Astro 静态站点
>
> 前后端分离：后端只暴露 `/api/*`，前端静态文件由 Nginx 直接服务。

---

## 目录

- [1. 通用约定](#1-通用约定)
- [2. 公开 API（无需登录）](#2-公开-api无需登录)
- [3. 认证 API](#3-认证-api)
- [4. 安装 API](#4-安装-api)
- [5. 管理 API（需登录）](#5-管理-api需登录)
- [6. 错误码](#6-错误码)
- [7. 主题开发相关](#7-主题开发相关)
- [8. 插件开发相关](#8-插件开发相关)

---

## 1. 通用约定

### 1.1 Base URL

```
https://your-domain.com/api/v1
```

本地开发默认后端端口：`http://localhost:3000/api/v1`

### 1.2 统一响应格式

**成功：**

```json
{
  "code": 0,
  "message": "ok",
  "data": { }
}
```

**失败：**

```json
{
  "code": 1,
  "message": "错误描述",
  "data": null
}
```

> 所有接口都包在 `{ code, message, data }` 里，前端取数据统一用 `res.data`。

### 1.3 认证方式

管理类接口需要在请求头携带 JWT：

```
Authorization: Bearer <token>
```

token 通过 [`POST /auth/login`](#31-登录) 或 [`POST /install`](#42-执行安装) 获取，默认有效期见后端配置。

受保护接口每次请求都读取数据库中的当前账号和角色。账号停用、删除后，旧 token 返回 `401`；角色调整立即影响旧 token 的权限。有效账号无权执行操作时返回 `403`。写操作还需携带登录/安装响应中的 `csrfToken`，请求头为 `X-CSRF-Token`。

#### 管理 API 权限

| 角色 | 文章和独立页面 | 分类/标签 | 评论管理 | 媒体管理 | 用户、设置、主题、插件、备份、日志及系统接口 |
|---|---|---|---|---|---|
| `admin` 管理员 | 全部 | 全部 | 全部 | 全部 | 允许 |
| `editor` 编辑 | 全部 | 全部 | 全部 | 全部 | 禁止 |
| `author` 作者 | 仅自己的内容，可发布 | 只读并选用已有项 | 禁止 | 上传、列出和删除自己的媒体 | 禁止 |
| `contributor` 投稿者 | 仅自己的草稿，不可发布 | 只读并选用已有项 | 禁止 | 上传、列出和删除自己的媒体 | 禁止 |
| `subscriber` 订阅者 | 禁止 | 禁止 | 禁止 | 禁止 | 禁止 |

- 作者/投稿者不能通过 `tagNames` 创建新标签；可关联已有标签。页面模板列表可供有撰写权限的用户读取。
- 单篇读取、更新、删除以及最近文章列表使用相同的归属限制。批量文章操作先检查所有 ID，任何一项不存在或无权限都会拒绝整个请求，不修改其他项。
- `/auth/me` 和 `/auth/profile` 仅要求有效账号，不要求管理权限。
- `/api/v1/admin/*` 扩展接口默认仅管理员可调用；扩展可显式注册 `{ auth: true, roles: ['admin', 'editor'] }` 策略。公开扩展接口不受此默认策略影响。

### 1.4 分页格式

列表类接口统一返回：

```json
{
  "items": [],
  "meta": {
    "total": 100,
    "page": 1,
    "pageSize": 10,
    "totalPages": 10,
    "hasNext": true,
    "hasPrev": false
  }
}
```

通用查询参数：`page`（默认 1）、`pageSize`（默认 10~50，管理列表和公开列表统一限制最大 100）。
非法页码/页大小会回退到默认值；会导致 SQLite 偏移量溢出的超大参数返回 400。

### 1.5 时间格式

所有时间字段为 `YYYY-MM-DD HH:MM:SS`（UTC）或 ISO 8601 字符串。

---

## 2. 公开 API（无需登录）

公开内容必须同时满足 `status = published`、`visibility = public`、未设置密码，且发布时间为空（兼容旧记录）或已到当前 UTC 时间。文章列表、详情、页面、bootstrap、导航、归档、RSS、分类/标签计数、评论及点赞入口均遵循此限制。`status=draft` 等查询参数不会放宽访问权限；直接读取受限内容返回 `404`。目前没有访客密码文章解锁接口。

公开文章使用字段白名单，不返回 `password`。bootstrap 的 `theme` 和 `options.theme_config` 均过滤已声明的后端私用配置键。
公开文章、页面及 bootstrap 内容对象包含 `theme_fields`：仅包含当前启用主题声明的字段，并对缺失值合并默认值；其他主题和未声明的字段不会公开。

### 2.1 文章列表

```
GET /api/v1/posts
```

| 参数 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `page` | int | 1 | 页码 |
| `pageSize` | int | 10 | 每页数量 |
| `status` | string | `published` | 文章状态 |
| `type` | string | `post` | `post` 文章 / `page` 独立页面 |
| `categoryId` | string | - | 按分类 ID 过滤 |
| `categorySlug` | string | - | 按分类别名过滤 |
| `tag` | string | - | 按标签别名过滤 |
| `keyword` | string | - | 标题/摘要关键词搜索 |
| `full` | `0`/`1` | 0 | 是否返回 `html_content` 全文 |

**示例：**

```bash
curl "https://your-domain.com/api/v1/posts?page=1&pageSize=10&categorySlug=tech"
```

**响应 `data`：**

```json
{
  "items": [
    {
      "id": "pmusfm3c1ffc9372b870d",
      "title": "Hello World",
      "slug": "hello-world",
      "excerpt": "欢迎使用 lill……",
      "excerpt_auto": 1,
      "excerpt_html": "",
      "cover_image": null,
      "view_count": 12,
      "sticky": 0,
      "published_at": "2026-10-05 10:00:00",
      "author_nickname": "管理员",
      "category_name": "未分类",
      "category_slug": "uncategorized",
      "url": "https://your-domain.com/archives/pmusfm3c1ffc9372b870d/",
      "route": "/archives/pmusfm3c1ffc9372b870d/"
    }
  ],
  "meta": { "total": 1, "page": 1, "pageSize": 10, "totalPages": 1, "hasNext": false, "hasPrev": false }
}
```

> `url` 是正式绝对地址，`route` 是同一永久链接的本站路径，二者不再分用不同规则。
> `excerpt_auto` 区分自动/手填；安全 HTML 摘要仅在阅读设置启用 HTML 时由 `excerpt_html` 提供，
> 不要直接把 `excerpt` 当可信 HTML。

### 2.2 文章详情

```
GET /api/v1/posts/:slug
```

按 `slug` 获取文章，返回内容含 `tags`、`prev`、`next`，并自动累加 `view_count`。

**响应 `data`（节选）：**

```json
{
  "id": "pmusfm3c1ffc9372b870d",
  "title": "Hello World",
  "slug": "hello-world",
  "content": "Markdown 原文",
  "html_content": "<p>渲染后的 HTML</p>",
  "view_count": 13,
  "author_nickname": "管理员",
  "category_name": "未分类",
  "tags": [{ "name": "公告", "slug": "notice" }],
  "prev": { "title": "上一篇", "slug": "prev-post" },
  "next": { "title": "下一篇", "slug": "next-post" },
  "url": "https://your-domain.com/archives/pmusfm3c1ffc9372b870d/",
  "route": "/archives/pmusfm3c1ffc9372b870d/"
}
```

### 2.3 独立页面列表

```
GET /api/v1/pages
```

返回所有已发布的独立页面（用于导航菜单）。

```json
[{ "id": "p1", "title": "关于", "slug": "about", "excerpt": "……", "created_at": "2026-10-05 10:00:00" }]
```

### 2.4 归档（按年月分组）

```
GET /api/v1/archives
```

```json
[{ "ym": "2026-10", "count": 5 }]
```

### 2.5 分类列表

```
GET /api/v1/categories
```

```json
[
  {
    "id": "c1", "name": "技术", "slug": "tech", "description": null,
    "parent_id": null, "sort_order": 0, "post_count": 5,
    "url": "https://your-domain.com/category/tech/",
    "route": "/category/tech/"
  }
]
```

### 2.6 标签列表

```
GET /api/v1/tags
```

```json
[{ "id": "t1", "name": "JavaScript", "slug": "javascript", "post_count": 3, "url": "…", "route": "/tag/javascript/" }]
```

### 2.7 最新评论（侧边栏 Widget）

```
GET /api/v1/comments/recent?limit=5
```

```json
[
  {
    "id": "cm1", "content": "写得很好", "created_at": "2026-10-05 10:00:00",
    "author_name": "访客", "post_id": "p1", "post_title": "Hello World",
    "post_slug": "hello-world", "nickname": null, "avatar": null,
    "post_url": "/archives/pmusfm3c1ffc9372b870d/", "post_route": "/archives/pmusfm3c1ffc9372b870d/"
  }
]
```

### 2.8 某文章的评论列表

```
GET /api/v1/comments?postId=<postId>&page=1&pageSize=20
```

只返回 `approved` 状态的顶级评论，每条评论带 `replies` 子数组（楼中楼）。

```json
{
  "items": [
    { "id": "cm1", "content": "不错", "author_name": "访客", "replies": [] }
  ],
  "meta": { "total": 1, "page": 1, "pageSize": 20, "totalPages": 1, "hasNext": false, "hasPrev": false }
}
```

### 2.9 发表评论

```
POST /api/v1/comments
Content-Type: application/json
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `postId` | ✅ | 文章 ID |
| `content` | ✅ | 评论内容，最长 2000 字 |
| `parentId` | - | 父评论 ID（回复） |
| `authorName` | - | 昵称，最长 50 |
| `authorEmail` | - | 邮箱（需合法） |
| `authorUrl` | - | 网站（需合法 URL） |

**响应（201）：**

```json
{ "id": "cm2", "status": "pending" }
```

> 是否需审核由后台「评论设置 → 评论审核」控制。开启时 `status` 为 `pending`。
> 只有管理员、编辑及该文章的作者角色免审。普通登录用户并不自动免审，独立的垃圾评论检查仍然生效。

### 2.10 站点公开配置

```
GET /api/v1/options/public
```

仅返回核心公开白名单中且 `autoload = 1` 的站点配置，并合并当前主题声明为公开的默认值与已保存值。
插件配置、安装标记、邮件或安全密钥不会因 `autoload = 1` 而公开；插件需要通过自己的公开接口选择性输出数据。

```json
{
  "site_name": "我的 lill 博客",
  "site_description": "记录技术与生活",
  "site_url": "https://your-domain.com",
  "permalink": "/archives/{cid}/",
  "active_theme": "default",
  "theme_config": { "show_sidebar": "1", "accent_color": "#4f46e5" },
  "theme_meta": { "name": "默认主题", "version": "1.1.0", "author": "lill" }
}
```

> **主题开发者注意**：前台只需读这一个接口即可拿到站点信息 + 主题设置，无需再单独请求主题设置接口。

### 2.11 RSS Feed

```
GET /api/v1/feed
```

返回 `application/rss+xml`，非 JSON 包装。默认输出最新 20 篇已发布文章。

### 2.12 站点渲染引导

```
GET /api/v1/site/bootstrap?type=index&slug=&page=1&q=&month=&path=/
```

主题前端页面的主数据源：一次请求返回站点信息、主题设置、导航、当前页内容与分页元数据。

| 参数 | 说明 |
|---|---|
| `type` | `index` / `post` / `page` / `category` / `tag` / `archive` / `search`，默认 `index` |
| `slug` | `post` / `page` / `category` / `tag` 类页面使用 |
| `page` | 页码，默认 `1` |
| `q` | 搜索关键词（`type=search`） |
| `month` | 归档月份 `YYYY-MM`（`type=archive`） |
| `path` | 当前前台 pathname；服务端优先按已保存永久链接规则解析，返回实际 `page.type/slug`，不存在返回 `404` |
| `commentPage` | 内容页的评论页码，默认 `1` |
| `commentSort` | `asc` / `desc` / `hot`，未指定时使用排序 cookie 或倒序 |

> 仅返回已到发布时间、`status = 'published'`、`visibility = 'public'` 且未设密码的内容。
> 主题设置中标为「后端私用」的密钥（支付/存储/SMTP 凭据等）会在此接口中剔除，不再下发。
>
> 该接口只返回 JSON PageData，不再返回 `rendered` / `renderedHead`。公开页面的整页 HTML 由独立 Renderer 服务读取本接口后渲染；`themeAssets.version` 是主题目录内容指纹，Renderer 与客户端回退用它给 `style.css` / `theme.js` 生成长缓存版本参数。

文章 `url/route/permalink` 使用同一规则生成，默认 `/archives/{cid}/`，旧 `/post/<slug>` 仍可读取。
历史保存的非法规则、动态值命中系统前缀或 `/archive/`、`/search/` 等内置地址时，生成可访问的旧 slug 地址，
不会回退成无法解析的默认 ID 路径，也不占用内置页。
分类与标签路径支持 `{mid}` 或 `{slug}`。后台拒绝外站地址、系统路径、未知变量及不含内容身份的规则。
Nginx 将页面路径转发给 Renderer，Renderer 输出完整 HTML 与真实状态码（不存在的路径为 `404`）；bootstrap 响应大于 1KB 且客户端支持 gzip 时，后端会压缩 JSON。旧的静态外壳只作为客户端回退兼容层保留。API 写操作成功后会递增 `DATA_DIR/render.version`，Renderer 据此立即淘汰对应 HTML 缓存。

`data.commentMeta` 与 `/comments` 的 `meta` 统一提供 `total`、`replyTotal`、`topLevelTotal`、
`paginationTotal`、`page`、`pageSize`、`totalPages`、`hasPrev`、`hasNext`、`pages`。
嵌套显示按顶层评论分页并带齐回复；平铺显示按所有通过的评论分页。
全站 `comments_per_page/comment_display` 为默认。文章页数以全站 `posts_per_page` 为默认，
主题仅显式保存的有效数值可覆盖，主题清单的默认数值不再覆盖全站。

文章或页面内容对象中的 `theme_fields` 仅投影当前主题 `theme.json` 声明的字段及其默认值。模板可用 `{$post.theme_fields.<key>}` 读取；`$page` 是路由信息对象，不用于访问内容字段。

### 2.13 静态发布路由清单

```
GET /api/v1/site/routes
```

返回独立 Renderer 后台静态发布所需的匿名公开页面 pathname 清单：

```json
{
  "themeId": "default",
  "paths": ["/", "/archive", "/search", "/archives/{cid}/", "/page/about", "/category/tech/", "/tag/node/"]
}
```

只包含已到发布时间、`status = 'published'`、`visibility = 'public'` 且未设密码的文章与页面，以及分类、标签、首页、归档和搜索基础页；草稿、私密、密码文章和评论分页等带查询参数的动态页面不会进入静态清单。Renderer 按 `DATA_DIR/render.version` 生成版本目录并原子切换 `published/current`。

### 2.14 静态发布快照（Renderer 内部使用）

```
GET /api/v1/site/snapshot
```

按当前 `DATA_DIR/render.version` 一次性返回全部匿名公开页面的 PageData，供独立 Renderer 构建静态页面和在 SSR 未命中时直接取数，避免逐页请求 `site/bootstrap`：

```json
{
  "version": "m3x...",
  "themeId": "default",
  "paths": ["/", "/archives/p1/"],
  "routes": {
    "/": { "page": { "type": "index" } },
    "/archives/p1/": { "page": { "type": "post" } }
  }
}
```

- 同一版本只构建一次并缓存；渲染期间若有新写入，返回 `409`，Renderer 下一轮重试。
- 只包含匿名公开页面；带查询参数、Cookie、Authorization 的请求仍走 `site/bootstrap`。
- 快照由 API 内存缓存，不落盘；Renderer 只在版本匹配时使用。

### 2.15 点赞 / 取消点赞

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/posts/:id/like` | 文章点赞，`{ "action": "unlike" }` 取消 |
| POST | `/comments/:id/like` | 评论点赞，规则同上 |

```json
{ "id": "p1", "likes": 3, "action": "like" }

```

> 匿名可调。服务端只维护计数，不记录「谁赞过」（由浏览器本地记忆）。
> 草稿/私密/密码文章与非公开评论下的点赞返回 `404`，不能用于探测未公开内容。

---

## 3. 认证 API

### 3.1 登录

```
POST /api/v1/auth/login
Content-Type: application/json

{ "username": "admin", "password": "admin123" }
```

`username` 字段也接受邮箱。

**成功响应：**

```json
{
  "token": "eyJhbGciOi...",
  "user": { "id": "u1", "username": "admin", "nickname": "管理员", "email": "a@b.com", "role": "admin" }
}
```

**失败：** `401`，并在 `message` 中提示剩余尝试次数。同一 IP 连续失败会被锁定 15 分钟（返回 `429`）。

### 3.2 当前用户

```
GET /api/v1/auth/me
Authorization: Bearer <token>
```

```json
{ "id": "u1", "username": "admin", "nickname": "管理员", "email": "a@b.com", "avatar": null, "bio": null, "role": "admin" }
```

### 3.3 更新个人资料

```
PUT /api/v1/auth/profile
Authorization: Bearer <token>
```

可传字段：`nickname`、`email`、`avatar`、`bio`、`password`（至少 6 位）。返回更新后的用户信息。

### 3.4 注册（受后台开关控制）

```
POST /api/v1/auth/register
Content-Type: application/json

{ "username": "newuser", "password": "secret123", "email": "new@example.com" }
```

> 仅当后台「设置 → 阅读/基本 → 允许注册」为 `true` 时可用，否则返回 `403`。注册用户角色为 `subscriber`。

---

## 4. 安装 API

安装状态查询和首次安装可匿名访问；安装完成后不能重复安装。系统不提供 `/api/v1/install/reset` 接口，该地址返回 `404`，不会清空数据库。

### 4.1 安装状态

```
GET /api/v1/install/status
```

无需登录，前端安装向导用于判断是否已安装、检查环境、发现可用主题并读取初始默认值。

```json
{
  "installed": false,
  "checks": [
    { "name": "Node.js 版本", "pass": true, "detail": "v24.19.0" },
    { "name": "SQLite 支持", "pass": true, "detail": "3.53.3" },
    { "name": "数据目录权限", "pass": true, "detail": "可写" },
    { "name": "数据库连接", "pass": true, "detail": "正常" },
    { "name": "默认主题模板", "pass": true, "detail": "frontend/themes/default（默认主题）" }
  ],
  "themes": [
    { "id": "default", "name": "默认主题", "version": "1.4.0", "isDefault": true, "description": "...", "settings": [] }
  ],
  "defaults": {
    "themeId": "default",
    "themeConfig": { "color": "#23282b", "layout": "sidebar-right", "content_width": "normal", "home_mode": "excerpt" },
    "options": { "posts_per_page": "10", "posts_order": "date", "comment_moderation": "true" }
  }
}
```

> `installed` 判定规则：`options.installed === 'true'` **或** 已存在任意用户（兼容旧站点）。

### 4.2 执行安装

```
POST /api/v1/install
Content-Type: application/json
```

| 字段 | 必填 | 约束 |
|---|---|---|
| `site_name` | ✅ | 最长 60 |
| `site_description` | - | 最长 200 |
| `site_url` | - | 需以 `http://` 或 `https://` 开头 |
| `admin_username` | ✅ | 3-30 位，仅字母/数字/下划线/短横线 |
| `admin_password` | ✅ | 至少 6 位 |
| `admin_email` | ✅ | 合法邮箱 |
| `theme_id` | - | 默认 `default`；必须是可用主题目录且含 `index.html` |
| `theme_config` | - | 所选主题 `settings` 中声明的初始配置对象（如默认主题 `color`/`layout`/`content_width`/`home_mode`） |
| `allow_register` | - | `true` / `false`，默认 `false` |
| `comment_moderation` | - | `true` / `false`，默认 `true` |
| `comments_disabled` | - | `true` / `false`，默认 `false`（开启评论） |
| `comment_display` | - | `threaded` / `flat`，默认 `threaded` |
| `comments_per_page` | - | 1-100，默认 20 |
| `posts_per_page` | - | 1-100，默认 10 |
| `posts_order` | - | `date` / `title`，默认 `date` |
| `excerpt_length` | - | 1-1000，默认 200 |
| `excerpt_type` | - | `text` / `html`，默认 `text` |
| `permalink` | - | 文章永久链接模板，默认 `/archives/{cid}/`；同时接受 `page_pattern`、`category_prefix`、`tag_prefix`、`archive_path`、`search_path` |

**成功响应：**

```json
{
  "installed": true,
  "token": "eyJhbGciOi...",
  "csrfToken": "随机 CSRF token",
  "user": { "id": "u1", "username": "admin", "nickname": "admin", "email": "a@b.com", "role": "admin" },
  "theme": { "id": "default", "name": "默认主题", "version": "1.4.0" },
  "summary": {
    "siteName": "我的博客", "siteUrl": "https://example.com", "adminUsername": "admin",
    "themeId": "default", "themeName": "默认主题", "postsPerPage": 10,
    "postsOrder": "date", "commentsEnabled": true, "commentModeration": true,
    "permalink": "/archives/{cid}/"
  }
}
```

**行为说明：**

- 事务化执行，失败自动回滚
- 创建：管理员账号、站点及后台/前台初始配置、默认分类「未分类」、所选默认主题及初始 `config`、Hello World 文章，并自动启用内置「Hello World 公告栏」插件
- 主题选择、主题配置、阅读/摘要/评论/永久链接参数在事务前完成校验；非法值返回 `400`，不会写入部分安装数据
- 若所选主题声明 `migrate`，安装前会在独立连接上执行幂等主题迁移，失败则中止安装
- 返回的 `csrfToken` 要与 `token` 一起保存；后台所有写操作都要通过 `X-CSRF-Token` 请求头带回
- 已安装时返回 `403`；同一 IP 每分钟最多 10 次尝试（超出返回 `429`）
- 并发安装在写事务内重新检查状态，只允许一个安装成功。核心安装已提交而可选内置插件失败时，
  仍返回成功和登录 session，另附 `data.warnings: string[]`；失败插件会被停用，不需要重装或清库。

### 4.3 安装日志

```
GET /api/v1/install/log
```

返回最近 100 行安装日志（`{ "logs": ["..."] }`），供安装向导排查失败原因。
日志文件缺失时返回空数组。

---

## 5. 管理 API（需登录）

> 以下接口均需请求头 `Authorization: Bearer <token>`。

### 5.1 文章 / 页面

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/admin/posts` | 文章列表（分页） |
| GET | `/admin/pages` | 独立页面列表 |
| GET | `/admin/page-templates` | 当前激活主题提供的页面模板列表 |
| GET | `/admin/editor-fields?type=post\|page` | 当前主题声明的文章或页面字段 |
| GET | `/admin/editor-extensions?type=post\|page` | 当前启用插件的编辑器字段、动作和模块清单 |
| GET | `/admin/editor-assets/:dir?path=...` | 读取启用插件已声明的 `.js` / `.css` 编辑器资源 |
| POST | `/admin/editor-actions/:plugin/:action` | 执行插件编辑器动作并返回受限编辑器操作 |
| POST | `/admin/posts` | 新建文章/页面 |
| GET | `/admin/posts/:id` | 文章详情（含标签和当前主题字段） |
| PUT | `/admin/posts/:id` | 更新文章 |
| DELETE | `/admin/posts/:id` | 删除文章 |
| POST | `/admin/posts/batch` | 批量操作 |

**新建 / 更新字段：**

| 字段 | 类型 | 说明 |
|---|---|---|
| `title` | string | 标题（必填，最长 200） |
| `slug` | string | 别名，留空自动生成 |
| `content` | string | Markdown 原文（最长 50000） |
| `excerpt` | string | 手填摘要；未指定 `excerptAuto` 时，留空兼容自动模式 |
| `excerptAuto` | bool | 是否自动摘要；显式 `false` 保留手填摘要，`true` 随全站长度及 `<!--more-->` 输出 |
| `coverImage` | string | 封面图 URL |
| `type` | string | `post` / `page` |
| `status` | string | `draft` / `published` / `pending`；投稿者只能保存草稿 |
| `sticky` | bool | 是否置顶 |
| `order` | int | 页面排序 |
| `publishedAt` | string | 有效 SQL UTC 时间或 ISO 8601；首次发布省略自动填充，后续省略保持。未来时间在到点前不会公开 |
| `commentAllowed` | bool | 单篇允许评论，默认 `true`；全站关闭评论优先 |
| `categoryId` | string | 分类 ID |
| `tagNames` | string[] | 标签名数组（自动创建不存在的标签） |
| `themeFields` | object | 当前主题声明的文章/页面字段；缺省时更新不会清除已有主题字段 |
| `pluginFields` | object | 当前启用插件声明的字段，按插件目录名隔离；缺省时更新不会清除已有插件字段 |
| `fields` | object | 兼容旧版的通用自定义字段 |

`GET /admin/editor-fields?type=post|page` 需要内容编辑权限，返回当前主题 ID 和对应字段 schema：

```json
{
  "themeId": "my-theme",
  "fields": [
    {
      "key": "subtitle",
      "label": "副标题",
      "type": "text",
      "for": "post",
      "group": "文章信息",
      "default": "",
      "description": "显示在文章标题下方"
    }
  ]
}
```

支持 `text`、`textarea`、`number`、`checkbox`、`select`、`url`。写入时服务端按当前主题 schema 校验字段名、类型和选项；校验失败返回 `400`，不保存内容。管理员文章详情的 `themeFields` 是当前主题字段值；公开响应中的 `theme_fields` 只包含当前主题声明字段。

`type/status` 等非法枚举返回 `400`。未实现私密阅读或密码解锁，因此非 `public` 的
`visibility` 和非空 `password` 会明确返回 `400`，而非静默保存成公开内容。
文章、版本快照、标签及关联更新在同一事务内执行，失败整体回滚；重复标签按名称复用。
跨域独立部署时，服务端允许预检中的 `X-CSRF-Token`，`FRONTEND_URL` 应设为前端的准确 origin。

**批量操作：**

```json
POST /admin/posts/batch
{ "ids": ["p1", "p2"], "action": "publish" }
```

`action` 取值：`publish` / `draft` / `delete`。

**页面模板响应：**

```json
GET /admin/page-templates
{ "theme": "default", "templates": [{ "key": "page-links", "name": "友情链接" }] }
```

> 模板来自当前激活主题目录下的 `page-*.html`，对标 Typecho 的「自定义模板」下拉框。
> 写入文章的 `template` 字段时会在服务端重新校验，主题切换后失效的模板会自动置空。

插件编辑器清单示例：

```json
{
  "extensions": [{
    "plugin": "image-tools",
    "fields": [{
      "key": "image_credit",
      "label": "图片来源",
      "type": "text",
      "for": ["post"],
      "default": ""
    }],
    "actions": [{
      "id": "insert-image",
      "label": "插入图片",
      "placement": "toolbar",
      "for": ["post"]
    }],
    "modules": [{
      "id": "image-tools",
      "entry": "/api/v1/admin/editor-assets/image-tools?path=editor%2Findex.js",
      "styles": [],
      "slots": ["toolbar", "sidebar"],
      "apiVersion": 1
    }]
  }]
}
```

三个编辑器接口都需要内容编辑权限（管理员、编辑、作者、投稿者）和登录会话；
写动作仍需 `X-CSRF-Token`。动作请求体为
`{ postId, contentType: "post"|"page", selection }`。服务端校验文章归属、
内容类型和 handler 返回值，只允许 `insertText`、`replaceSelection` 或当前插件
已声明字段的 `setPluginField`。动作失败不会修改文章。

文章详情的 `pluginFields` 只投影当前启用插件的声明字段，并合并声明默认值。
停用插件后投影为空，但数据库中的 `_lillPluginFields` 历史值不删除；重新启用
后恢复。公开文章、页面和 bootstrap 不自动返回插件后台字段。

资源接口只接受活动插件已声明的相对 `.js` / `.css` 文件，并检查真实路径仍在
插件目录内；响应为 `{ content, mime }` 且不缓存。插件扩展代码以管理员信任的
后台 ESM 运行，核心 DOM 不是公共 API，插件必须使用 `toolbar` / `sidebar`
slot 和 editor bridge。

### 5.2 分类

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/admin/categories` | 分类列表（含 `post_count`、`parent_name`） |
| POST | `/admin/categories` | 新建分类 |
| PUT | `/admin/categories/:id` | 更新分类 |
| DELETE | `/admin/categories/:id` | 删除分类（该分类下文章转为未分类） |

**字段：** `name`（必填）、`slug`、`description`、`parentId`、`sortOrder`。

### 5.3 标签

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/admin/tags` | 标签列表（分页，含 `post_count`） |
| POST | `/admin/tags` | 新建标签 |
| PUT | `/admin/tags/:id` | 更新标签 |
| DELETE | `/admin/tags/:id` | 删除标签 |

### 5.4 评论

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/admin/comments` | 评论列表，支持 `status`、`postId` 过滤 |
| PATCH | `/admin/comments/:id/status` | 修改单条状态 |
| PUT | `/admin/comments/:id` | 编辑评论内容 |
| DELETE | `/admin/comments/:id` | 删除评论 |
| POST | `/admin/comments/:id/reply` | 管理员回复（自动 approved） |
| PATCH | `/admin/comments/batch-status` | 批量改状态 |
| GET | `/admin/comments/export` | 导出全部评论为 CSV（`text/csv`，仅 admin/editor） |

**状态值：** `approved`（已通过）/ `pending`（待审核）/ `spam`（垃圾）/ `trash`（回收站）

```json
PATCH /admin/comments/batch-status
{ "ids": ["cm1", "cm2"], "status": "approved" }
```

### 5.5 媒体文件

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/admin/media` | 文件列表（分页） |
| POST | `/admin/media/upload` | 上传文件（Base64） |
| DELETE | `/admin/media/:id` | 删除文件（同时删除物理文件） |

**上传格式：**

```json
POST /admin/media/upload
{ "name": "photo.png", "data": "iVBORw0KGgo...", "mime": "image/png", "alt": "描述" }
```

允许扩展名：`.jpg .jpeg .png .gif .webp .svg .pdf .txt .md .zip`
返回 `url` 形如 `/uploads/xxxx.png`，可直接用于文章封面或正文。

### 5.6 用户

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/admin/users` | 用户列表（分页，含 `post_count`） |
| GET | `/admin/users/:id` | 用户详情（不返回密码哈希） |
| POST | `/admin/users` | 新建用户 |
| PUT | `/admin/users/:id` | 更新用户 |
| DELETE | `/admin/users/:id` | 删除用户 |

**字段：** `username`（创建时必填）、`email`（创建时必填）、`password`（创建时必填，至少 6 位）、`nickname`、`role`、`status`、`avatar`、`bio`。

**角色：** `admin`（管理员）/ `editor`（编辑）/ `author`（作者）/ `contributor`（贡献者）/ `subscriber`（订阅者）

> `contributor` 只能编辑/删除自己的文章。
> 用户名创建后不可修改；最后一个有效管理员不能被降级或禁用；仍有文章的用户不能被删除。

### 5.7 站点设置

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/admin/options` | 获取全部配置项 |
| PUT | `/admin/options` | 批量更新配置 |

**更新格式（数组）：**

```json
PUT /admin/options
[
  { "key": "site_name", "value": "我的博客", "autoload": true },
  { "key": "posts_per_page", "value": "10" }
]
```

### 5.8 主题

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/admin/themes` | 主题列表（含 `hasSettings`、`settingsUrl`、清单同步后的名称/版本/作者） |
| POST | `/admin/themes/:themeId/activate` | 启用主题 |
| GET | `/admin/themes/:themeId/settings` | 获取主题设置结构 + 当前值 |
| PUT | `/admin/themes/:themeId/settings` | 保存主题设置 |
| POST | `/admin/themes/install` | 安装主题包（Base64 ZIP，单包上限 30MB） |
| GET | `/admin/themes/files` | 递归列出主题目录文件（`?theme=<id>`） |
| GET | `/admin/themes/file` | 读取单个主题文件（`?theme=<id>&path=<相对路径>`） |
| PUT | `/admin/themes/file` | 写回主题文件（`{theme, path, content}`，内容必须是字符串） |

**获取主题设置响应：**

```json
{
  "theme": { "theme_id": "default", "name": "默认主题", "version": "1.3.2", "active": 1, "config": "{}" },
  "schema": [
    {
      "key": "navigation", "label": "顶部导航", "type": "navigation",
      "default": ["index", "archive"],
      "options": [
        { "value": "index", "label": "首页", "url": "/" },
        { "value": "page:abc", "label": "关于", "url": "/page/about" },
        { "value": "archive", "label": "归档", "url": "/archive" }
      ]
    }
  ],
  "values": { "navigation": ["index", "page:abc", "archive"] },
  "settingsUrl": ""
}
```

`settingsUrl` 自 v1.3.1 提供。主题在 `theme.json` 声明有效且实际存在的 `settingsPage` 时，
此字段为 `/themes/<主题ID>/<相对HTML路径>`，外观卡片的设置按钮会跳转到该页。
否则返回空字符串，后台继续渲染 `schema` 自动表单。主题列表也返回该字段，
`hasSettings` 在存在有效自定义设置页或非空 `settings` 时为 `true`。
该字段只控制入口；设置读写的认证、字段声明、私密字段过滤及按主题保存的行为保持一致。
自定义页示例见 [主题开发指南](主题开发指南.md#22-主题自己的可视化设置页)。

> `schema` 来自主题目录下的 `theme.json` 的 `settings` 字段，详见 [主题开发指南](./主题开发指南.md)。
> `navigation` 类型的 `options` 由接口填入公开内容候选项，保存值为按显示顺序排列的引用数组。

**保存主题设置：**

```json
PUT /admin/themes/default/settings
{ "navigation": ["page:abc", "index"], "color": "#23282b" }
```

`navigation: []` 表示不显示导航。页面改名或修改 slug 时，引用继续有效；暂不可用的页面不会出现在前台导航中。默认主题将筛选结果放在 bootstrap 的 `theme.extension.navigation`，其他主题可以自行决定如何使用配置及通用候选 `nav`。

**安装主题包：**

```json
POST /admin/themes/install
{ "data": "UEsDBBQAAAAIA..." }
```

> 主题包必须是 ZIP，且包含 `theme.json`；文件写入 `frontend/themes/<themeId>/`。
> 目录名取自 `theme.json` 的 `id`，包含 `..` 等非法路径会直接拒绝；同 ID 主题会被覆盖。
>
> `themes/file` 的读写同样限定在 `frontend/themes/` 之内，用于后台的在线文件编辑器。

### 5.9 统计 / 日志 / 备份

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/admin/stats/dashboard` | 控制台概览数据 |
| GET | `/admin/stats/system` | 系统信息（版本、运行时间、各表数量） |
| GET | `/admin/posts/recent` | 最近文章 |
| GET | `/admin/comments/recent` | 最近评论 |
| GET | `/admin/logs` | 操作日志（分页） |
| GET | `/admin/logs/stats` | 日志聚合统计（`total` / `actions` / `users`） |
| DELETE | `/admin/logs` | 清理 N 天前日志（`{ "days": 30 }`，默认 30） |
| POST | `/admin/backup` | 对实际 `DB_PATH` 创建 WAL 一致性 SQLite 快照，并归档实际 `UPLOAD_DIR` 附件 |
| GET | `/admin/backup/list` | 已有备份列表（按时间倒序，含 `size`） |
| GET | `/admin/backup/:name/download` | 下载备份文件（仅 `.db` / `.zip`） |
| GET | `/admin/backup/progress` | 备份进度（同步备份，恒为 `idle`） |
| GET | `/admin/system/version` | 版本信息（`version` / `node` / `platform`） |
| GET | `/admin/system/health` | 健康检查（数据库、磁盘余量、运行时间） |
| GET | `/admin/system/monitor` | 实时监控（内存 `used` / `total` / `rss`、CPU、连接数） |
| GET | `/admin/sites` | 站点列表（单站点部署，固定返回 `default`） |

**控制台概览响应：**

```json
{
  "overview": {
    "postCount": 2, "pageCount": 0, "commentCount": 2,
    "pendingCommentCount": 0, "userCount": 2
  }
}
```

**系统信息响应：**

```json
{
  "nodeVersion": "v24.21.0", "platform": "linux", "uptime": 3600,
  "dbVersion": "3.53.4", "postCount": 2, "pageCount": 0, "commentCount": 2,
  "categoryCount": 1, "tagCount": 0, "mediaCount": 0, "userCount": 2
}
```

> 本版为单站点部署：`/admin/sites` 仅用于兼容旧版前端，不提供站点切换接口（`POST /admin/sites/switch` 已移除，返回 `404`）。
>
> 备份位于实际数据库同目录的 `backups/`，不是从主题目录推导。只有管理员可生成、列出和下载；
> 下载只允许规范命名的普通 `.db/.zip` 文件，拒绝目录及符号链接。产物校验失败或附件打包失败
> 会返回错误，而非报告备份成功。数据库与附件是两份文件，尚未提供后台一键恢复功能。
> 依赖系统 `zip`；缺失会明确失败。大库在较旧 Node 的 `VACUUM INTO` 回退及校验阶段仍有同步成本。
> 备份在本次请求内完成，不是后台任务：附件归档期限 120 秒，后端请求期限 150 秒。
> 反向代理应设置 `proxy_read_timeout 160s`，客户端建议至少 180 秒；超时或断连会取消归档并清理暂存，
> 不会在错误响应后继续发布备份或二次写响应。

### 5.10 插件

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/admin/plugins` | 插件列表（扫描 `backend/plugins/`，含 `dir`、`active`） |
| POST | `/admin/plugins/toggle` | 启用 / 禁用插件（**热加载，无需重启**） |
| POST | `/admin/plugins/install` | 上传 ZIP 安装插件（base64） |
| DELETE | `/admin/plugins/:dir` | 卸载插件（目录移入 `.trash-*` 回收，不直接删除） |
| GET | `/admin/plugin-menus` | 插件注册的后台菜单项 |
| GET | `/admin/plugins/:dir/config` | 插件设置结构（`plugin.json` 的 `settings`）+ 当前值 |
| PUT | `/admin/plugins/:dir/config` | 保存插件设置（只接受 schema 中声明过的 key） |

**插件列表响应：**

```json
[
  {
    "name": "Hello World",
    "version": "1.0.0",
    "description": "示例插件",
    "author": "lill",
    "dir": "hello-world",
    "active": false
  }
]
```

**启用 / 禁用：**

```json
POST /admin/plugins/toggle
{ "dir": "hello-world" }
```

```json
{
  "dir": "hello-world",
  "active": true,
  "hot": "ok",
  "message": "插件已启用"
}
```

> `active` 为切换后的状态。启用时服务会热加载 `index.js` 并调用 `activate(ctx)`；禁用时调用 `deactivate(ctx)` 并摘除该插件注册的路由、钩子与后台菜单。`hot` 为 `ok` 表示热加载成功，否则附带失败原因（插件已记入数据库，重启服务可重试加载）。

**上传安装：**

```json
POST /admin/plugins/install
{ "name": "my-plugin.zip", "data": "<base64 编码的 ZIP 内容>" }
```

```json
{ "dir": "my-plugin", "name": "我的插件", "version": "1.0.0", "message": "插件已安装，请在列表中启用" }
```

> ZIP 支持「根目录直接是插件内容」或「带一层插件目录」两种结构；必须包含 `plugin.json`。安装后默认**未启用**。

**插件设置响应：**

```json
{
  "dir": "hello-world",
  "name": "Hello World 公告栏",
  "active": true,
  "schema": [
    { "group": "公告内容", "key": "enabled", "label": "启用公告", "type": "checkbox", "default": true },
    { "group": "公告内容", "key": "text", "label": "公告文字", "type": "textarea", "default": "欢迎来到 lill 博客系统！" }
  ],
  "values": { "enabled": true, "text": "欢迎来到 lill 博客系统！" }
}
```

**保存插件设置：**

```json
PUT /admin/plugins/hello-world/config
{ "enabled": true, "text": "你好，lill！" }
```

```json
{ "dir": "hello-world", "saved": 2, "message": "设置已保存" }
```

> 值按 `type` 归一化（`checkbox` → boolean、`number` → number、其余 → string）后写入 `options` 表，
> key 前缀为 `plugin_<目录名>_`，插件用 `ctx.getConfig()` 读到的就是这份数据。
> 未在 `settings` 中声明的字段会被忽略（不会写入）。

**插件后台菜单响应：**

```json
[
  { "plugin": "hello-world", "id": "hello-world", "title": "Hello 插件", "icon": "👋", "order": 100 }
]
```

> 插件运行时能力（`ctx.route` / `ctx.on` / `ctx.addAdminMenu` / `ctx.getConfig`）、可用钩子清单与完整示例，见 **[插件开发指南](./插件开发指南.md)**。

### 5.11 小工具（侧边栏）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/admin/widgets` | 小工具列表（按 `sort_order` 升序） |
| POST | `/admin/widgets` | 新建小工具 |
| PUT | `/admin/widgets/:id` | 更新小工具 |
| DELETE | `/admin/widgets/:id` | 删除小工具 |

**字段：**

| 字段 | 类型 | 说明 |
|---|---|---|
| `name` | string | 必填，小工具标题 |
| `type` | string | 必填，类型（如 `html`） |
| `content` | string | 内容，`html` 类型为原始 HTML |
| `position` | string | 位置，默认 `sidebar` |
| `sort_order` | int | 排序，默认 `0` |
| `enabled` | bool | 是否启用 |

```json
POST /admin/widgets
{ "name": "公告", "type": "html", "content": "<p>你好</p>", "position": "sidebar", "enabled": true }
```

> `PUT` 为全量更新，`name` 与 `type` 缺失会返回 `400`。

---

## 6. 错误码

| HTTP | `code` | 含义 |
|---|---|---|
| 200 | 0 | 成功 |
| 201 | 0 | 创建成功 |
| 400 | 1 | 参数错误（`message` 说明具体字段） |
| 401 | 1 | 未登录 / 用户名密码错误 |
| 403 | 1 | 无权限 / 站点已安装 / 注册未开放 |
| 404 | 1 | 资源不存在 |
| 409 | 1 | 状态或唯一性冲突（重复用户/分类/标签、受保护记录等） |
| 413 | 1 | 请求体超过大小上限 |
| 429 | 1 | 请求过于频繁（登录锁定 / 安装限流） |
| 500 | 1 | 服务器内部错误 |

**前端处理建议：**

```js
const res = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
const body = await res.json();
if (body.code !== 0) throw new Error(body.message);
// 使用 body.data
```

---

## 7. 主题开发相关

主题只需要调用 **公开 API**，无需接触管理接口：

| 用途 | 接口 |
|---|---|
| 站点信息 + 主题设置 | `GET /options/public` |
| 文章列表 / 搜索 / 分类 / 标签过滤 | `GET /posts` |
| 文章详情 | `GET /posts/:slug` |
| 独立页面（导航） | `GET /pages` |
| 分类 / 标签云 | `GET /categories`、`GET /tags` |
| 归档 Widget | `GET /archives` |
| 最新评论 Widget | `GET /comments/recent` |
| 文章评论 + 发评论 | `GET /comments?postId=`、`POST /comments` |

完整的主题目录结构、`theme.json` 规范、模板标签与设置控件类型，见 **[主题开发指南](./主题开发指南.md)**。

---

## 8. 插件开发相关

插件通过 **运行时上下文 `ctx`** 注册路由、监听钩子、注册后台菜单、读写配置：

| 能力 | 调用 |
|---|---|
| 注册 REST 路由 | `ctx.route(method, path, handler, auth?)` |
| 监听系统钩子 | `ctx.on(hookName, handler)` |
| 注册后台菜单 | `ctx.addAdminMenu({ id, title, icon, order })` |
| 读写插件配置 | `ctx.getConfig(key, default)` / `ctx.setConfig(key, value)` |
| 数据库 | `ctx.db` |
| 编辑器字段 | `ctx.registerEditorField(field)` |
| 编辑器动作 | `ctx.registerEditorAction(action)` |
| 编辑器前端模块 | `ctx.registerEditorExtension(extension)` |

**系统钩子：** `post.saved`、`post.deleted`、`comment.saved`、`comment.status`、`comment.deleted`、`user.created`、`user.login`、`media.uploaded`、`media.deleted`、`theme.activated`、`options.saved`、`plugin.config.saved`。

完整的插件目录结构、`plugin.json` 规范、`ctx` API、钩子参数与打包安装流程，见 **[插件开发指南](./插件开发指南.md)**。

*本文档随代码同步维护。接口有变动时请同时更新本文件。*
