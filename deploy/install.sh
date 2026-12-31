#!/usr/bin/env bash
# ==========================================================================
#  عرفان فیکس — سامانه مدیریت تعمیرگاه
#  اسکریپت نصب و راه‌اندازی خودکار
#
#  سیستم‌عامل‌های پشتیبانی‌شده:
#      Ubuntu 22.04 LTS · Ubuntu 24.04 LTS · **Ubuntu 26.04 LTS** · Debian 12/13
#
#  اجرا:
#      sudo DOMAIN=erfanfix.ir bash deploy/install.sh
#      sudo bash deploy/install.sh                 # بدون دامنه (دسترسی با IP)
#
#  ──────────────────────────────────────────────────────────────────────
#  این اسکریپت «چه چیزهایی» نصب می‌کند؟
#  ──────────────────────────────────────────────────────────────────────
#   بسته / مؤلفه            │ چرا لازم است
#  ─────────────────────────┼─────────────────────────────────────────────
#   curl, ca-certificates,   │ افزودن مخزن NodeSource و دریافت HTTPS
#   gnupg                    │
#   Node.js 22 LTS           │ اجرای سرور (حداقل نسخه‌ی مورد نیاز: 20.6)
#   npm (همراه Node)         │ نصب وابستگی‌ها (فقط express)
#   rsync                    │ کپی امن پروژه به مسیر نصب
#   nginx (اگر نصب نباشد)    │ پروکسی معکوس، HTTPS، کش و هدرهای امنیتی
#   (اختیاری) certbot        │ گواهی SSL — با deploy/enable-https.sh
#   (اختیاری) ufw            │ دیوار آتش — از پنل CMD گزینه ۱۲
#
#  ──────────────────────────────────────────────────────────────────────
#  این اسکریپت «چه تنظیماتی» اعمال می‌کند؟
#  ──────────────────────────────────────────────────────────────────────
#   • کاربر سیستمی erfanfix (بدون شل، برای اجرای سرویس با کمترین دسترسی)
#   • مسیر نصب /opt/erfanfix  (با متغیر APP_DIR قابل تغییر)
#   • پوشه‌های data/ و backups/  برای دیتابیس SQLite و پشتیبان‌ها
#   • فایل .env از .env.example با دسترسی 600 (فقط کاربر سرویس)
#   • یونیت systemd: erfanfix.service (اجرای خودکار پس از بوت، Restart=always)
#   • کانفیگ Nginx: /etc/nginx/sites-available/erfanfix  (نسخه‌ی HTTP)
#   • مسیر تأیید گواهی: /var/www/html/.well-known/acme-challenge
#   • حذف سایت پیش‌فرض Nginx و بازخوانی سرویس
#
#  پس از نصب:
#      sudo bash deploy/cmd.sh                 → پنل تنظیمات خط فرمان
#      sudo bash deploy/enable-https.sh ...    → فعال‌سازی HTTPS
# ==========================================================================
set -euo pipefail

# ------------------------------------------------------------- متغیرها
APP_NAME="erfanfix"
APP_USER="erfanfix"
APP_DIR="${APP_DIR:-/opt/erfanfix}"
NODE_MAJOR="${NODE_MAJOR:-22}"
DOMAIN="${DOMAIN:-_}"
PORT_WANTED="${PORT:-3000}"

say()  { printf '\033[1;33m➜\033[0m %s\n' "$*"; }
ok()   { printf '\033[1;32m✔\033[0m %s\n' "$*"; }
warn() { printf '\033[1;31m!\033[0m %s\n' "$*"; }
note() { printf '\033[2m   %s\033[0m\n' "$*"; }

# ------------------------------------------------------------ ۰) بررسی‌ها
if [ "$(id -u)" -ne 0 ]; then
  warn "این اسکریپت باید با sudo اجرا شود:  sudo bash deploy/install.sh"
  exit 1
fi

if [ -r /etc/os-release ]; then
  . /etc/os-release
  case "${ID:-}" in
    ubuntu|debian)
      ok "سیستم‌عامل: ${PRETTY_NAME:-$ID}"
      # هشدار درباره‌ی نسخه‌های قدیمی (Ubuntu < 22.04)
      if [ "${ID}" = "ubuntu" ] && [ -n "${VERSION_ID:-}" ]; then
        vmajor="${VERSION_ID%%.*}"
        if [ "${vmajor:-0}" -lt 22 ]; then
          warn "نسخه‌ی Ubuntu قدیمی است؛ 22.04 یا بالاتر (مثل 26.04) توصیه می‌شود."
        fi
      fi
      ;;
    *) warn "این توزیع تست نشده است (هدف: Ubuntu 22.04/24.04/26.04 و Debian 12/13) — ادامه می‌دهیم." ;;
  esac
fi

SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
say "منبع پروژه: $SRC_DIR"

apt_install() {  # نصب بسته‌ها فقط در صورت نبود
  local missing=()
  for pkg in "$@"; do
    dpkg -s "$pkg" >/dev/null 2>&1 || missing+=("$pkg")
  done
  if [ "${#missing[@]}" -gt 0 ]; then
    say "نصب بسته‌ها: ${missing[*]}"
    DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "${missing[@]}"
  fi
}

# ------------------------------------------------- ۱) پیش‌نیازهای سیستمی
say "به‌روزرسانی فهرست بسته‌ها…"
apt-get update -qq

# ۱.۱) ابزارهای پایه: curl و gpg برای مخزن NodeSource، rsync برای کپی پروژه
apt_install curl ca-certificates gnupg rsync

# ------------------------------------------------------------ ۲) Node.js
NEED_NODE=1
if command -v node >/dev/null 2>&1; then
  CURRENT_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
  if [ "$CURRENT_MAJOR" -ge 20 ]; then
    NEED_NODE=0
    ok "Node.js موجود است: $(node -v)  (بدون تغییر)"
  else
    warn "Node.js $(node -v) قدیمی است (حداقل ۲۰ لازم است) — نسخه‌ی $NODE_MAJOR نصب می‌شود"
  fi
fi

if [ "$NEED_NODE" = "1" ]; then
  say "افزودن مخزن NodeSource و نصب Node.js $NODE_MAJOR LTS…"
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" -o /tmp/nodesource_setup.sh
  bash /tmp/nodesource_setup.sh >/dev/null
  apt_install nodejs
  ok "Node.js $(node -v) نصب شد — npm $(npm -v)"
fi

# ------------------------------------------------------ ۳) کاربر سرویس
if id "$APP_USER" >/dev/null 2>&1; then
  ok "کاربر سیستمی $APP_USER از قبل وجود دارد"
else
  say "ساخت کاربر سیستمی $APP_USER (بدون شل، بدون دسترسی تعاملی)…"
  useradd --system --create-home --shell /usr/sbin/nologin "$APP_USER"
  ok "کاربر ساخته شد"
fi

# --------------------------------------------------------- ۴) کپی پروژه
if [ "$SRC_DIR" != "$APP_DIR" ]; then
  say "کپی پروژه به $APP_DIR (بدون node_modules / .git / data / .env)…"
  mkdir -p "$APP_DIR"
  rsync -a --delete \
    --exclude node_modules --exclude .git --exclude data --exclude .env \
    --exclude backups --exclude dist \
    "$SRC_DIR"/ "$APP_DIR"/
  ok "کپی انجام شد"
else
  ok "پروژه در همان مسیر $APP_DIR است"
fi
cd "$APP_DIR"

# ------------------------------------------------------ ۵) نصب وابستگی‌ها
say "نصب وابستگی‌های Node (npm install --omit=dev)…"
npm install --omit=dev --no-audit --fund=false
ok "وابستگی‌ها نصب شدند (express، درایور دیتابیس داخلی Node)"

# ---------------------------------------------- ۶) پوشه‌ها و فایل تنظیمات
mkdir -p "$APP_DIR/data" "$APP_DIR/backups"

if [ ! -f "$APP_DIR/.env" ]; then
  cp "$APP_DIR/.env.example" "$APP_DIR/.env"
  # پورت درخواستی را در .env بنویس (اگر کاربر PORT داده باشد)
  if [ -n "${PORT:-}" ]; then
    sed -i -E "s|^PORT=.*|PORT=${PORT_WANTED}|" "$APP_DIR/.env"
  fi
  ok "فایل .env از نمونه ساخته شد"
  note "ویرایش: nano $APP_DIR/.env   (یا از پنل CMD → گزینه ۳)"
else
  ok "فایل .env موجود است (دست نخورد)"
fi
chmod 600 "$APP_DIR/.env"
note "متغیرهای مهم .env: PORT، HOST، DB_FILE، SESSION_TTL_HOURS، TRUST_PROXY، IPPANEL_API_KEY، IPPANEL_FROM_NUMBER"

# ------------------------------------------------------- ۷) یونیت systemd
say "نصب یونیت systemd (اجرای خودکار پس از بوت)…"
cat > "/etc/systemd/system/${APP_NAME}.service" <<UNIT
# سامانه مدیریت تعمیرگاه عرفان فیکس
# مدیریت: systemctl {start|stop|restart|status} ${APP_NAME}
# لاگ:     journalctl -u ${APP_NAME} -f
[Unit]
Description=ErfanFIX Manager — سامانه مدیریت تعمیرگاه عرفان فیکس
Documentation=https://amirrezasalehi.ir/
After=network.target

[Service]
Type=simple
User=${APP_USER}
Group=${APP_USER}
WorkingDirectory=${APP_DIR}
EnvironmentFile=${APP_DIR}/.env
ExecStart=$(command -v node) server.js
# بالا آمدن مجدد خودکار در صورت خطا
Restart=always
RestartSec=5
# محدودسازی دسترسی‌ها
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ReadWritePaths=${APP_DIR}/data ${APP_DIR}/backups

[Install]
WantedBy=multi-user.target
UNIT

chown -R "$APP_USER:$APP_USER" "$APP_DIR"
systemctl daemon-reload
systemctl enable "$APP_NAME" >/dev/null 2>&1 || true
systemctl restart "$APP_NAME"
sleep 2
if systemctl is-active --quiet "$APP_NAME"; then
  ok "سرویس $APP_NAME فعال شد"
  note "بررسی سلامت: curl -s http://127.0.0.1:${PORT_WANTED}/api/health"
else
  warn "سرویس بالا نیامد — بررسی کنید: journalctl -u $APP_NAME -n 50"
fi

# -------------------------------------------------------------- ۸) Nginx
if command -v nginx >/dev/null 2>&1; then
  ok "Nginx موجود است: $(nginx -v 2>&1 | cut -d/ -f2)"
else
  say "نصب Nginx…"
  apt_install nginx
fi

say "نصب کانفیگ Nginx (نسخه‌ی HTTP)…"
mkdir -p /var/www/html/.well-known/acme-challenge
sed -e "s/server_name _;/server_name ${DOMAIN};/" \
    "$APP_DIR/deploy/nginx.conf" > "/etc/nginx/sites-available/${APP_NAME}"
ln -sf "/etc/nginx/sites-available/${APP_NAME}" "/etc/nginx/sites-enabled/${APP_NAME}"
rm -f /etc/nginx/sites-enabled/default
systemctl enable nginx >/dev/null 2>&1 || true

if nginx -t 2>/tmp/erfanfix-nginx.err; then
  systemctl reload nginx
  ok "Nginx تنظیم و بازخوانی شد (server_name: ${DOMAIN})"
else
  warn "خطا در تنظیمات Nginx:"
  cat /tmp/erfanfix-nginx.err
fi

# --------------------------------------------------- ۹) دیوار آتش (اختیاری)
if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q "Status: active"; then
  say "UFW فعال است — باز کردن پورت‌های ۸۰/۴۴۳…"
  ufw allow 'Nginx Full' >/dev/null 2>&1 || { ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; }
  ok "پورت‌های ۸۰ و ۴۴۳ باز شدند (پورت $PORT_WANTED از بیرون باز نمی‌شود)"
else
  note "UFW فعال نیست؛ در صورت نیاز از پنل CMD گزینه ۱۲ استفاده کنید."
fi

# ------------------------------------------------------ ۱۰) گزارش پایانی
if [ "$DOMAIN" = "_" ]; then
  BASE_URL="http://<IP-سرور>/"
else
  BASE_URL="http://${DOMAIN}/"
fi

echo
echo "──────────────────────────────────────────────────────────────"
ok "نصب کامل شد!"
echo
echo "  وب‌سایت عمومی : ${BASE_URL}"
echo "  بلاگ          : ${BASE_URL}blog"
echo "  پنل مدیریت    : ${BASE_URL}admin.html"
echo
echo "  ورود پیش‌فرض  : admin / admin        ← همین حالا تغییر دهید (CMD → گزینه ۶)"
echo
echo "  مسیر نصب      : ${APP_DIR}"
echo "  تنظیمات .env  : nano ${APP_DIR}/.env"
echo "  یونیت سرویس   : ${SERVICE_FILE:-/etc/systemd/system/${APP_NAME}.service}"
echo "  کانفیگ Nginx  : /etc/nginx/sites-available/${APP_NAME}"
echo
echo "  پنل تنظیمات خط فرمان:   sudo bash deploy/cmd.sh"
if [ "$DOMAIN" = "_" ]; then
  echo "  فعال‌سازی HTTPS      :   sudo bash deploy/enable-https.sh <domain> <email>"
else
  echo "  فعال‌سازی HTTPS      :   sudo bash deploy/enable-https.sh ${DOMAIN} admin@${DOMAIN}"
fi
echo "──────────────────────────────────────────────────────────────"
