#!/usr/bin/env bash
# ==========================================================================
#  عرفان فیکس — ساخت بسته‌ی استقرار
#  خروجی: dist/erfanfix-<version>-<date>.tar.gz  (+ checksum)
# ==========================================================================
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

VERSION="$(node -p "require('./package.json').version" 2>/dev/null || echo 1.0.0)"
STAMP="$(date +%Y%m%d-%H%M)"
NAME="erfanfix-${VERSION}-${STAMP}"
DIST="$ROOT/dist"
OUT="$DIST/$NAME.tar.gz"

mkdir -p "$DIST"

echo "➜ بسته‌بندی نسخه $VERSION …"

tar -czf "$OUT" \
  --exclude='./node_modules' \
  --exclude='./.git' \
  --exclude='./data' \
  --exclude='./dist' \
  --exclude='./backups' \
  --exclude='./.env' \
  --exclude='./google_drive' \
  --exclude='*.db' --exclude='*.db-wal' --exclude='*.db-shm' \
  --exclude='./.github' \
  -C "$ROOT" .

if command -v sha256sum >/dev/null 2>&1; then
  sha256sum "$OUT" > "$OUT.sha256"
  echo "✔ چک‌سام: $OUT.sha256"
fi

SIZE="$(du -h "$OUT" | cut -f1)"
FILES="$(tar -tzf "$OUT" | wc -l | tr -d ' ')"

cat <<INFO

──────────────────────────────────────────────
  بسته آماده شد
  فایل   : dist/$(basename "$OUT")
  حجم    : $SIZE
  فایل‌ها : $FILES

  نصب روی سرور:
    scp dist/$(basename "$OUT") user@server:/tmp/
    ssh user@server
    mkdir -p /opt/erfanfix && tar -xzf /tmp/$(basename "$OUT") -C /opt/erfanfix
    cd /opt/erfanfix && cp .env.example .env && nano .env
    npm install --omit=dev && sudo bash deploy/install.sh
──────────────────────────────────────────────
INFO
