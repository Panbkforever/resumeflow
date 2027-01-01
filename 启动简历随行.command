#!/usr/bin/env bash
cd "$(dirname "$0")" || exit 1
./scripts/start.sh
status=$?
if [ "$status" -ne 0 ]; then
  echo "启动未完成，请查看上方提示。按回车关闭。"
  if [ -t 0 ]; then read -r; fi
fi
exit "$status"
