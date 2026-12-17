# Linux 安装教程（Rust 版 1.0.0）

适用于 Ubuntu 22.04/24.04、Debian 12、Rocky Linux / AlmaLinux 9。生产环境只需要两个 Rust 二进制、SQLite 数据文件和 Nginx 反向代理，不需要 Node.js、MySQL 或 PHP。

> 架构：`lill-api`（127.0.0.1:3100，JSON API）+ `lill-web`（127.0.0.1:8080，SSR / 静态发布 / API 反代 / 静态资源）。对外只暴露 Nginx 的 80/443。

---

## 1. 准备系统与依赖

### Ubuntu / Debian

```bash
sudo apt-get update
sudo apt-get install -y build-essential pkg-config curl git ca-certificates nginx
```

安装 Node.js（仅在服务器上构建前端时需要，推荐 22 LTS）：

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs
node -v && npm -v
```

安装 Rust 工具链：

```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal
source "$HOME/.cargo/env"
rustc --version && cargo --version
```

### Rocky Linux / AlmaLinux 9

```bash
sudo dnf install -y gcc gcc-c++ make pkgconf-pkg-config curl git nginx
curl -fsSL https://rpm.nodesource.com/setup_22.x | sudo bash -
sudo dnf install -y nodejs
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal
source "$HOME/.cargo/env"
```

> `rusqlite` 使用 bundled SQLite，编译需要 C 编译器（`build-essential` 或 `gcc`/`make`）。生产机也可以只上传在**同架构、同 glibc 版本或更高版本** Linux 上编译好的二进制，跳过 Node/Rust 安装。

---

## 2. 获取程序

### 方式 A：使用预编译安装包（推荐，服务器无需 Node/Rust）

前提：Linux x86_64 服务器。

```bash
sudo mkdir -p /opt
cd /tmp
curl -fLO https://github.com/asplun/lill/releases/download/v1.0.0/lill-v1.0.0.tar.gz
sudo tar -xzf lill-v1.0.0.tar.gz -C /opt
sudo chown -R "$USER":"$USER" /opt/lill
```

安装包已包含预编译的 `lill-api`、`lill-web`、构建好的 `frontend/dist`、默认主题和文档。ARM64 服务器用包内 `bin/linux-arm64/lill-api`、`bin/linux-arm64/lill-web` 覆盖根目录同名文件即可。完成后直接跳到 **第 3 步**。

### 方式 B：从源码构建

```bash
sudo mkdir -p /opt/lill
sudo chown "$USER":"$USER" /opt/lill
git clone https://github.com/asplun/lill.git /opt/lill
cd /opt/lill

# 1) 构建后台静态资源
cd frontend
npm install
npm run build          # 产物在 frontend/dist
cd ..

# 2) 构建 Rust 二进制
cd rust
cargo build --release
cd ..
```

构建完成后，将二进制放到部署根目录：

```bash
install -m 755 rust/target/release/lill-api /opt/lill/lill-api
install -m 755 rust/target/release/lill-web /opt/lill/lill-web
```

最终生产目录应类似：

```text
/opt/lill/
├── lill-api
├── lill-web
├── frontend/
│   ├── dist/            # 后台/安装/登录静态外壳 + api.js + moments.js
│   └── themes/default/  # 默认主题模板与静态资源
├── data/                # 运行后生成：lill.db、uploads、published、logs
├── .env
└── LICENSE / NOTICE
```

> 如果使用交叉编译，目标必须是 Linux 架构并确认能运行（例如 `rustup target add x86_64-unknown-linux-gnu` 后构建，或在 Linux CI 上产出后上传）。

---

## 3. 创建运行用户与配置

```bash
sudo useradd --system --home-dir /opt/lill --shell /usr/sbin/nologin lill
sudo mkdir -p /opt/lill/data
sudo cp /opt/lill/.env.example /opt/lill/.env
sudo nano /opt/lill/.env
```

`.env` 示例：

```dotenv
HOST=127.0.0.1
PORT=3100
RENDER_HOST=127.0.0.1
RENDER_PORT=8080
API_ORIGIN=http://127.0.0.1:3100
DATA_DIR=/opt/lill/data
# 留空会自动生成并保存到 data/jwt-secret.txt
# JWT_SECRET=
```

设置权限：

```bash
sudo chown -R lill:lill /opt/lill
sudo chmod 600 /opt/lill/.env
```

---

## 4. 配置 systemd 服务

### `/etc/systemd/system/lill-api.service`

```ini
[Unit]
Description=lill API (Rust)
After=network.target

[Service]
Type=simple
User=lill
Group=lill
WorkingDirectory=/opt/lill
Environment=LILL_ROOT=/opt/lill
EnvironmentFile=/opt/lill/.env
ExecStart=/opt/lill/lill-api
Restart=always
RestartSec=2
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

### `/etc/systemd/system/lill-web.service`

```ini
[Unit]
Description=lill Web / SSR / Publisher (Rust)
After=network.target lill-api.service
Wants=lill-api.service

[Service]
Type=simple
User=lill
Group=lill
WorkingDirectory=/opt/lill
Environment=LILL_ROOT=/opt/lill
EnvironmentFile=/opt/lill/.env
ExecStart=/opt/lill/lill-web
Restart=always
RestartSec=2
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

启动并检查：

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now lill-api lill-web
sudo systemctl status lill-api lill-web --no-pager
curl -s http://127.0.0.1:3100/health
curl -s http://127.0.0.1:8080/health
```

返回 JSON 中应包含 `"version":"1.0.0"`。

---

## 5. Nginx 反向代理与 HTTPS

编辑 `/etc/nginx/sites-available/lill`（Rocky 系为 `/etc/nginx/conf.d/lill.conf`）：

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name example.com;

    client_max_body_size 64m;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 120s;
    }
}
```

启用站点并重载：

```bash
# Ubuntu / Debian
sudo ln -s /etc/nginx/sites-available/lill /etc/nginx/sites-enabled/lill
sudo nginx -t && sudo systemctl reload nginx

# Rocky / AlmaLinux
# 文件放到 /etc/nginx/conf.d/lill.conf 后执行：
# sudo nginx -t && sudo systemctl reload nginx
```

HTTPS（Let's Encrypt）：

```bash
sudo apt-get install -y certbot python3-certbot-nginx
sudo certbot --nginx -d example.com
sudo certbot renew --dry-run
```

> 所有请求（包括 `/api/`、`/admin/`、`/moments/`、静态资源）都交给 `lill-web`，不要为 `/api/` 或 `/themes/` 单独写静态规则，也不要缓存 `/api/` 响应。`lill-web` 自己处理静态发布缓存、ETag、SSR 和 API 反代。

防火墙只开放 80/443：

```bash
# Ubuntu
sudo ufw allow 'Nginx Full'
sudo ufw enable
# firewalld
# sudo firewall-cmd --permanent --add-service=http --add-service=https
# sudo firewall-cmd --reload
```

不要对公网开放 3100/8080；它们只绑定 `127.0.0.1`。

---

## 6. 首次安装向导

浏览器打开：

- `https://example.com/admin/install/`

按向导填写：

1. 环境检查（Rust 运行时、SQLite、数据目录、默认主题模板）
2. 站点名称/描述/站点地址（填写 `https://example.com`）
3. 管理员用户名、邮箱、密码
4. 选择默认主题与初始外观、阅读、评论、永久链接设置
5. 确认安装

安装完成后：

- 前台：`https://example.com/`
- 说说/前台发布：`https://example.com/moments/`
- 后台：`https://example.com/admin/`

---

## 7. 更新与备份

### 更新版本

```bash
sudo systemctl stop lill-web lill-api
cd /opt/lill
sudo -u lill sqlite3 data/lill.db ".backup '/var/backups/lill-$(date +%F-%H%M).db'" || true
# 备份整个数据目录更简单：
sudo cp -a data "/var/backups/lill-data-$(date +%F-%H%M)"
git pull
cd frontend && npm install && npm run build && cd ..
cd rust && cargo build --release && cd ..
sudo install -m 755 rust/target/release/lill-api /opt/lill/lill-api
sudo install -m 755 rust/target/release/lill-web /opt/lill/lill-web
sudo chown lill:lill /opt/lill/lill-api /opt/lill/lill-web
sudo systemctl start lill-api lill-web
curl -s http://127.0.0.1:8080/health
```

更新不会覆盖 `data/`（数据库、上传、发布缓存、JWT 密钥）。

### 备份

- 必须备份：`data/lill.db`（SQLite，建议使用 `.backup` 或先停服务）、`data/uploads/`、`data/jwt-secret.txt`（或 `.env` 中的 `JWT_SECRET`）、`.env`
- `data/published/` 可以重新生成；`data/publish/current` 是当前版本指针
- 恢复后把 `data/` 与 `.env` 放回 `/opt/lill`，确认权限属于 `lill` 用户后重启

---

## 8. 常见问题

| 现象 | 排查 |
|---|---|
| 502 Bad Gateway | `systemctl status lill-web lill-api`；`journalctl -u lill-api -u lill-web -f`；确认 8080 在监听 |
| 页面 404（安装完成后） | 确认 `frontend/dist` 与 `frontend/themes/default` 存在；检查 `.env` 中 `DATA_DIR` |
| 权限错误 / SQLite read-only | `chown -R lill:lill /opt/lill/data`，确认 systemd 以 `lill` 运行 |
| 上传 413 | Nginx `client_max_body_size` 调大（默认给到 64m），重启 Nginx |
| 接口 401/403 | 确认通过同一域名访问后台；写接口需要登录态 + `X-CSRF-Token`；不要用不同域名混用登录 |
| 静态页面没有更新 | 查看 `/data/logs/lill-web.log`；`lill-web` 会在写入后自动重新发布，正常返回 `X-Render-Cache: STATIC` |
| 端口冲突 | `ss -lntp | grep -E '3100|8080'`，修改 `.env` 的 `PORT`/`RENDER_PORT` 后重启两个服务 |

---

## 9. 许可提醒

本项目采用 **PolyForm Noncommercial License 1.0.0**（禁止商业用途）。协议原文见仓库根目录 `LICENSE`，Required Notice 见 `NOTICE`。
