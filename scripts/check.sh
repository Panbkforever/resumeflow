#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
source ./scripts/runtime.sh
.venv/bin/python -m pytest -q
pnpm build
.venv/bin/python scripts/smoke-launcher.py
pnpm test
pnpm test:extension
pnpm test:e2e
