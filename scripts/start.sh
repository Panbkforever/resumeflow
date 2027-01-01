#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
source ./scripts/runtime.sh
resumeflow_port="${RESUMEFLOW_PORT:-8000}"
if ! [[ "$resumeflow_port" =~ ^[0-9]+$ ]] || [ "$resumeflow_port" -lt 1 ] || [ "$resumeflow_port" -gt 65535 ]; then
  echo "RESUMEFLOW_PORT 必须是 1–65535 之间的端口号。"
  exit 1
fi
resumeflow_url="http://127.0.0.1:$resumeflow_port"
resumeflow_rebuild=false
if [ "${1:-}" = "--rebuild" ]; then
  resumeflow_rebuild=true
elif [ "$#" -gt 0 ]; then
  echo "用法：./scripts/start.sh [--rebuild]"
  exit 1
fi

open_resumeflow() {
  if [ "${RESUMEFLOW_NO_BROWSER:-0}" != "1" ] && command -v open >/dev/null 2>&1; then
    if [ -d '/Applications/Google Chrome.app' ]; then
      open -a 'Google Chrome' "$resumeflow_url" >/dev/null 2>&1 || true
    else
      open "$resumeflow_url" >/dev/null 2>&1 || true
    fi
  fi
}

# An already running instance can be opened even before Python / build tools
# are checked. The probe reads the public health endpoint only.
resumeflow_probe=""
if [ -x .venv/bin/python ]; then
  resumeflow_probe="$PWD/.venv/bin/python"
elif command -v python3 >/dev/null 2>&1; then
  resumeflow_probe="$(command -v python3)"
fi
running_resumeflow() {
  [ -n "$resumeflow_probe" ] || return 1
  "$resumeflow_probe" - "$resumeflow_url" <<'PY' 2>/dev/null
import json, sys, urllib.request
try:
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with opener.open(sys.argv[1] + '/api/health', timeout=2) as response:
        health = json.load(response)
    sys.exit(0 if health.get('status') == 'ok' and health.get('parser') == 'local' and 'ai_configured' in health else 1)
except Exception:
    sys.exit(1)
PY
}
if running_resumeflow; then
  echo "简历随行已经在运行：$resumeflow_url"
  if [ "$resumeflow_rebuild" = true ]; then
    echo "如需重新构建，请先在原服务终端按 Ctrl+C 停止，再运行 --rebuild。"
    exit 1
  fi
  open_resumeflow
  exit 0
fi

if [ ! -x .venv/bin/python ]; then
  if command -v uv >/dev/null 2>&1; then
    uv venv --python 3.12 .venv
  elif command -v python3 >/dev/null 2>&1; then
    python3 -m venv .venv
  else
    echo "未找到 Python。请安装 Python 3.10+（推荐 3.12）或 uv 后重试。"
    exit 1
  fi
fi
.venv/bin/python -c 'import sys; assert sys.version_info >= (3,10), "需要 Python 3.10+，推荐 3.12"'
if ! .venv/bin/python -c 'import fastapi, uvicorn, sqlalchemy, pypdf, docx, pwdlib, cryptography, psycopg, httpx, multipart, dotenv' >/dev/null 2>&1; then
  echo "正在准备后端依赖（首次运行需要联网）…"
  if command -v uv >/dev/null 2>&1; then
    uv pip install --python .venv/bin/python -r backend/requirements.lock
  else
    if ! .venv/bin/python -m pip --version >/dev/null 2>&1; then
      .venv/bin/python -m ensurepip --upgrade
    fi
    .venv/bin/python -m pip install -r backend/requirements.lock
  fi
fi

# Published build files are sufficient for normal use. Node / pnpm are only
# needed to build missing artifacts or explicitly rebuild changed source code.
if [ "$resumeflow_rebuild" = true ] || [ ! -f frontend/dist/index.html ] || [ ! -d frontend/dist/assets ] || [ ! -f extension/dist/manifest.json ] || [ ! -f extension/dist/panel.js ]; then
  if ! command -v node >/dev/null 2>&1 || ! command -v pnpm >/dev/null 2>&1; then
    echo "缺少网页或插件构建文件，需要 Node.js 22.12+ 和 pnpm 才能构建。"
    echo "当前已尝试查找系统工具和本机 Codex 工作区工具，未找到完整构建环境。"
    exit 1
  fi
  node -e 'const [major,minor]=process.versions.node.split(".").map(Number); if(major<22 || major===22 && minor<12){console.error("需要 Node.js 22.12+，当前版本："+process.versions.node);process.exit(1);}'
  pnpm install --frozen-lockfile
  pnpm build
fi

if .venv/bin/python - "$resumeflow_port" <<'PY'
import socket, sys
with socket.socket() as sock:
    sock.settimeout(1)
    sys.exit(0 if sock.connect_ex(('127.0.0.1', int(sys.argv[1]))) == 0 else 1)
PY
then
  echo "端口 $resumeflow_port 已被占用，但未检测到就绪的简历随行服务。"
  echo "请检查原服务终端的错误提示，或停止占用该端口的程序后重试。"
  exit 1
fi
resumeflow_probe="$PWD/.venv/bin/python"
echo
echo "正在启动简历随行：$resumeflow_url"
echo "启动成功后会自动打开网页；终端保持打开，按 Ctrl+C 停止服务。"
if [ "${RESUMEFLOW_NO_BROWSER:-0}" != "1" ]; then
  (
    for resumeflow_attempt in {1..40}; do
      if running_resumeflow; then
        open_resumeflow
        exit 0
      fi
      sleep 0.25
    done
  ) &
fi
exec .venv/bin/python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port "$resumeflow_port"
