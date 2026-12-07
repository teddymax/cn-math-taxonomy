#!/usr/bin/env bash
# 一键启动复刻站：先确保 kp/ 知识点页已生成，再起静态服务。
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SITE="$ROOT/site"

if [ ! -f "$SITE/kp/index.html" ]; then
  echo "[site] 首次启动：生成 kp 知识点页（约 4234 页）..."
  node "$SITE/gen-kp-pages.mjs" --out "$SITE"
else
  echo "[site] kp 页面已存在，跳过生成。数据更新后如需重建，运行："
  echo "       node site/gen-kp-pages.mjs --out site"
fi

cd "$SITE"
docker compose up -d
echo "[site] 已启动 → http://localhost:8100"
