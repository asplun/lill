#!/usr/bin/env bash
# lill Rust 本地部署脚本
# 启动 lill-api（Headless API）与 lill-web（独立 SSR / 静态发布 / API 网关）
set -euo pipefail

RUST_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT_DIR="$(cd "$RUST_DIR/.." && pwd)"
DATA_DIR="${DATA_DIR:-$ROOT_DIR/data}"
API_PORT="${API_PORT:-3100}"
WEB_PORT="${WEB_PORT:-8080}"
API_BIN="$RUST_DIR/target/release/lill-api"
WEB_BIN="$RUST_DIR/target/release/lill-web"
LOG_DIR="$DATA_DIR/logs"
PID_DIR="$DATA_DIR/pids"

stop() {
  for name in lill-web lill-api; do
    pidfile="$PID_DIR/$name.pid"
    if [ -f "$pidfile" ]; then
      pid="$(cat "$pidfile" 2>/dev/null || true)"
      if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
        kill "$pid" 2>/dev/null || true
        sleep 0.4
      fi
      rm -f "$pidfile"
    fi
  done
}

if [ "${1:-}" = "--stop" ]; then
  stop
  echo "已停止 lill Rust 本地服务"
  exit 0
fi

if [ ! -x "$API_BIN" ] || [ ! -x "$WEB_BIN" ]; then
  echo "▶ 构建 Rust 二进制（release）…"
  (cd "$RUST_DIR" && . "$HOME/.cargo/env" 2>/dev/null || true; cargo build --release)
fi

stop
mkdir -p "$DATA_DIR" "$LOG_DIR" "$PID_DIR"
export LILL_ROOT="$ROOT_DIR"
export DATA_DIR
export HOST="127.0.0.1"
export PORT="$API_PORT"
export RENDER_HOST="127.0.0.1"
export RENDER_PORT="$WEB_PORT"
export API_ORIGIN="http://127.0.0.1:$API_PORT"
export RUST_LOG="${RUST_LOG:-lill_api=info,lill_web=info}"

echo "▶ 启动 lill-api ($HOST:$PORT)"
nohup "$API_BIN" >"$LOG_DIR/lill-api.log" 2>&1 &
echo $! > "$PID_DIR/lill-api.pid"

echo "▶ 启动 lill-web ($RENDER_HOST:$RENDER_PORT)"
nohup "$WEB_BIN" >"$LOG_DIR/lill-web.log" 2>&1 &
echo $! > "$PID_DIR/lill-web.pid"

for i in $(seq 1 40); do
  if curl -sf "http://127.0.0.1:$API_PORT/health" >/dev/null && curl -sf "http://127.0.0.1:$WEB_PORT/health" >/dev/null; then
    break
  fi
  sleep 0.25
done

if ! curl -sf "http://127.0.0.1:$API_PORT/health" >/dev/null; then
  echo "❌ lill-api 启动失败，日志：$LOG_DIR/lill-api.log" >&2
  tail -30 "$LOG_DIR/lill-api.log" >&2 || true
  exit 1
fi
if ! curl -sf "http://127.0.0.1:$WEB_PORT/health" >/dev/null; then
  echo "❌ lill-web 启动失败，日志：$LOG_DIR/lill-web.log" >&2
  tail -30 "$LOG_DIR/lill-web.log" >&2 || true
  exit 1
fi

echo
echo "✅ lill Rust 本地部署已启动"
echo "   站点入口:     http://127.0.0.1:$WEB_PORT/"
echo "   安装向导:     http://127.0.0.1:$WEB_PORT/admin/install/"
echo "   管理后台:     http://127.0.0.1:$WEB_PORT/admin/"
echo "   发布说说:     http://127.0.0.1:$WEB_PORT/moments/"
echo "   Headless API: http://127.0.0.1:$API_PORT/api/v1/"
echo "   数据目录:     $DATA_DIR"
echo "   发布目录:     $DATA_DIR/published/"
echo "   日志:         $LOG_DIR/lill-api.log, $LOG_DIR/lill-web.log"
