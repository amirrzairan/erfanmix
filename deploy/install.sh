#!/usr/bin/env bash
# ==========================================================================
#  عرفان فیکس — اسکریپت نصب و استقرار روی Ubuntu/Debian
#  اجرا:  sudo bash deploy/install.sh
# ==========================================================================
set -euo pipefail

APP_NAME="erfanfix"
APP_USER="erfanfix"
APP_DIR="/opt/erfanfix"
NODE_MAJOR="22"
DOMAIN="${DOMAIN:-_}"

say()  { printf '\033[1;33m➜\033[0m %s\n' "$*"; }
ok()   { printf '\033[1;32m✔\033[0m %s\n' "$*"; }
warn() { printf '\033[1;31m!\033[0m %s\n' "$*"; }

if [ "$(id -u)" -ne 0 ]; then
  warn "این اسکریپت باید با sudo اجرا شود."
  exit 1
fi

SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
say "منبع پروژه: $SRC_DIR"

# ---------------------------------------------------------------- ۱) Node.js
if command -v node >/dev/null 2>&1; then
  CURRENT_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
  ok "Node.js نصب است (نسخه $(node -v))"
  if [ "$CURRENT_MAJOR" -lt 20 ]; then
    warn "نسخه‌ی Node.js قدیمی است (حداقل ۲۰ لازم است). نصب نسخه‌ی $NODE_MAJOR…"
    NEED_NODE=1
  else
    NEED_NODE=0
  fi
else
  NEED_NODE=1
fi

if [ "${NEED_NODE:-0}" = "1" ]; then
  say "نصب Node.js $NODE_MAJOR از مخزن NodeSource…"
  apt-get update -qq
  apt-get install -y -qq curl ca-certificates gnupg
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash -
  apt-get install -y -qq nodejs
  ok "Node.js $(node -v) نصب شد"
fi

# ------------------------------------------------------- ۲) کاربر سیستم
if ! id "$APP_USER" >/dev/null 2>&1; then
  say "ساخت کاربر سیستمی $APP_USER…"
  useradd --system --create-home --shell /usr/sbin/nologin "$APP_USER"
  ok "کاربر ساخته شد"
else
  ok "کاربر $APP_USER از قبل وجود دارد"
fi

# ----------------------------------------------- ۲.۵) ابزارهای لازم
if ! command -v rsync >/dev/null 2>&1; then
  say "نصب rsync…"
  apt-get install -y -qq rsync
fi

# ---------------------------------------------------------- ۳) کپی پروژه
if [ "$SRC_DIR" != "$APP_DIR" ]; then
  say "کپی پروژه به $APP_DIR…"
  mkdir -p "$APP_DIR"
  rsync -a --delete \
    --exclude node_modules --exclude .git --exclude data --exclude .env \
    "$SRC_DIR"/ "$APP_DIR"/
  ok "کپی انجام شد"
else
  ok "پروژه همان‌جا در $APP_DIR است"
fi
cd "$APP_DIR"

# ------------------------------------------------------- ۴) نصب پکیج‌ها
say "نصب وابستگی‌ها (npm install --omit=dev)…"
npm install --omit=dev --no-audit --fund=false
ok "وابستگی‌ها نصب شدند"

# ------------------------------------------------------------ ۵) env/data
mkdir -p "$APP_DIR/data" "$APP_DIR/backups"
if [ ! -f "$APP_DIR/.env" ]; then
  cp "$APP_DIR/.env.example" "$APP_DIR/.env"
  # ساخت کلید تصادفی فقط برای نمونه (کلید پیامک باید دستی وارد شود)
  ok "فایل .env از نمونه ساخته شد — مقادیر را ویرایش کنید: nano $APP_DIR/.env"
else
  ok "فایل .env موجود است"
fi
chmod 600 "$APP_DIR/.env" || true

# --------------------------------------------------------- ۶) systemd unit
say "نصب یونیت systemd…"
cat > "/etc/systemd/system/${APP_NAME}.service" <<UNIT
[Unit]
Description=ErfanFIX Manager — سامانه مدیریت تعمیرگاه عرفان فیکس
After=network.target

[Service]
Type=simple
User=${APP_USER}
Group=${APP_USER}
WorkingDirectory=${APP_DIR}
EnvironmentFile=${APP_DIR}/.env
ExecStart=$(command -v node) server.js
Restart=always
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
UNIT

chown -R "$APP_USER:$APP_USER" "$APP_DIR"
systemctl daemon-reload
systemctl enable "$APP_NAME" >/dev/null
systemctl restart "$APP_NAME"
sleep 2
if systemctl is-active --quiet "$APP_NAME"; then
  ok "سرویس $APP_NAME فعال شد"
else
  warn "سرویس بالا نیامد — بررسی کنید: journalctl -u $APP_NAME -n 50"
fi

# ------------------------------------------------------------- ۷) Nginx
if command -v nginx >/dev/null 2>&1; then
  ok "Nginx از قبل نصب است"
else
  say "نصب Nginx…"
  apt-get install -y -qq nginx
fi

if [ -f "$APP_DIR/deploy/nginx.conf" ]; then
  say "نصب تنظیمات Nginx (HTTP)…"
  mkdir -p /var/www/html/.well-known/acme-challenge
  sed -e "s/server_name _;/server_name ${DOMAIN};/" \
      "$APP_DIR/deploy/nginx.conf" > "/etc/nginx/sites-available/${APP_NAME}"
  ln -sf "/etc/nginx/sites-available/${APP_NAME}" "/etc/nginx/sites-enabled/${APP_NAME}"
  rm -f /etc/nginx/sites-enabled/default
  if nginx -t 2>/tmp/erfanfix-nginx.err; then
    systemctl reload nginx
    systemctl enable nginx >/dev/null 2>&1 || true
    ok "Nginx تنظیم و بازخوانی شد"
  else
    warn "خطا در تنظیمات Nginx:"
    cat /tmp/erfanfix-nginx.err
  fi
fi

# ------------------------------------------------------------- گزارش پایانی
echo
echo "──────────────────────────────────────────────────────────────"
ok "نصب کامل شد!"
echo
echo "  آدرس سایت      : http://${DOMAIN/_\<server-ip\>}/"
echo "  پنل مدیریت     : http://${DOMAIN/_\<server-ip\>}/admin.html"
echo "  کاربر پیش‌فرض  : admin / admin   ← همین حالا تغییر دهید!"
echo
echo "  وضعیت سرویس   : systemctl status ${APP_NAME}"
echo "  لاگ زنده       : journalctl -u ${APP_NAME} -f"
echo "  تنظیمات محیطی  : nano ${APP_DIR}/.env"
echo "  فایل‌های Nginx : /etc/nginx/sites-available/${APP_NAME}"
if [ "$DOMAIN" = "_" ]; then
  echo "  HTTPS          : sudo bash deploy/enable-https.sh <domain> <email>"
else
  echo "  HTTPS          : sudo bash deploy/enable-https.sh ${DOMAIN} admin@${DOMAIN}"
fi
echo "──────────────────────────────────────────────────────────────"
