#!/usr/bin/env bash
# ==========================================================================
#  عرفان فیکس — فعال‌سازی HTTPS با Let's Encrypt
#
#  اجرا:
#      sudo bash deploy/enable-https.sh erfanfix.ir you@mail.com [www.erfanfix.ir]
#
#  کارهایی که انجام می‌دهد:
#      1) نصب certbot در صورت نبود
#      2) صدور گواهی با وب‌روت (بدون توقف سرویس)
#      3) ساخت تنظیمات HTTPS از روی deploy/nginx-ssl.conf با دامنه‌ی شما
#      4) تست و بازخوانی Nginx
#      5) فعال‌سازی تمدید خودکار
# ==========================================================================
set -euo pipefail

DOMAIN="${1:-}"
EMAIL="${2:-}"
WWW_DOMAIN="${3:-www.${1:-}}"

say()  { printf '\033[1;33m➜\033[0m %s\n' "$*"; }
ok()   { printf '\033[1;32m✔\033[0m %s\n' "$*"; }
warn() { printf '\033[1;31m!\033[0m %s\n' "$*"; }

if [ "$(id -u)" -ne 0 ]; then
  warn "این اسکریپت باید با sudo اجرا شود."
  exit 1
fi

if [ -z "$DOMAIN" ] || [ -z "$EMAIL" ]; then
  warn "استفاده: sudo bash deploy/enable-https.sh <domain> <email> [www.domain]"
  echo  "مثال:   sudo bash deploy/enable-https.sh erfanfix.ir admin@erfanfix.ir"
  exit 1
fi

APP_DIR="${APP_DIR:-/opt/erfanfix}"
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
[ -f "$SRC_DIR/deploy/nginx-ssl.conf" ] && APP_DIR="$SRC_DIR"

say "دامنه: $DOMAIN (و $WWW_DOMAIN) — ایمیل: $EMAIL"

# ------------------------------------------------------------ ۱) certbot
if ! command -v certbot >/dev/null 2>&1; then
  say "نصب certbot…"
  apt-get update -qq
  apt-get install -y -qq certbot
fi
ok "certbot آماده است ($(certbot --version 2>&1 | head -1))"

# ------------------------------------------------- ۲) اطمینان از آماده بودن وب‌روت
mkdir -p /var/www/html/.well-known/acme-challenge
chown -R www-data:www-data /var/www/html 2>/dev/null || true

# --------------------------------------------------------- ۳) صدور گواهی
say "صدور گواهی SSL…"
if certbot certificates 2>/dev/null | grep -q "Certificate Name: $DOMAIN"; then
  ok "گواهی برای $DOMAIN از قبل وجود دارد"
else
  certbot certonly --webroot -w /var/www/html \
    --non-interactive --agree-tos -m "$EMAIL" \
    -d "$DOMAIN" ${WWW_DOMAIN:+-d "$WWW_DOMAIN"} \
    --keep-until-expiring
  ok "گواهی صادر شد"
fi

CERT_DIR="/etc/letsencrypt/live/$DOMAIN"
if [ ! -f "$CERT_DIR/fullchain.pem" ]; then
  warn "فایل گواهی پیدا نشد: $CERT_DIR/fullchain.pem"
  warn "بررسی کنید رکورد DNS دامنه به این سرور اشاره می‌کند و پورت ۸۰ باز است."
  exit 1
fi

# ---------------------------------------------------- ۴) ساخت کانفیگ HTTPS
say "ساخت تنظیمات HTTPS از deploy/nginx-ssl.conf…"
TMP_CONF="$(mktemp)"
sed -e "s|your-domain\.ir|$DOMAIN|g" \
    -e "s|server_name $DOMAIN www\.$DOMAIN;|server_name $DOMAIN ${WWW_DOMAIN};|g" \
    "$APP_DIR/deploy/nginx-ssl.conf" > "$TMP_CONF"

install -m 644 -o root -g root "$TMP_CONF" "/etc/nginx/sites-available/erfanfix"
rm -f "$TMP_CONF"
ln -sf "/etc/nginx/sites-available/erfanfix" "/etc/nginx/sites-enabled/erfanfix"

if nginx -t 2>/tmp/nginx-test.err; then
  systemctl reload nginx
  ok "تنظیمات HTTPS فعال شد"
else
  warn "خطا در تنظیمات Nginx:"
  cat /tmp/nginx-test.err
  warn "تنظیمات قبلی (HTTP) دست‌نخورده مانده است؛ خطا را اصلاح و دوباره تلاش کنید."
  exit 1
fi

# --------------------------------------------------- ۵) تمدید خودکار
if systemctl list-timers 2>/dev/null | grep -q certbot; then
  ok "تمدید خودکار گواهی (certbot.timer) فعال است"
else
  say "فعال‌سازی تمدید خودکار…"
  systemctl enable --now certbot.timer 2>/dev/null || \
    (crontab -l 2>/dev/null; echo "17 3 * * * certbot renew --quiet --post-hook 'systemctl reload nginx'") | crontab -
  ok "تمدید خودکار تنظیم شد"
fi

echo
echo "──────────────────────────────────────────────────────────────"
ok "HTTPS فعال شد!"
echo "  https://$DOMAIN/            → وب‌سایت عمومی"
echo "  https://$DOMAIN/blog        → بلاگ"
echo "  https://$DOMAIN/admin.html  → پنل مدیریت"
echo
echo "  تست تمدید:  sudo certbot renew --dry-run"
echo "  لاگ Nginx:  sudo tail -f /var/log/nginx/erfanfix.error.log"
echo "──────────────────────────────────────────────────────────────"
