#!/usr/bin/env bash
# ==========================================================================
#  عرفان فیکس — فعال‌سازی HTTPS (Let's Encrypt)
#
#  اجرا:
#      sudo bash deploy/enable-https.sh erfanfix.ir you@mail.com [www.erfanfix.ir]
#
#  سیستم‌عامل: Ubuntu 22.04 / 24.04 / **26.04** و Debian 12/13
#
#  ──────────────────────────────────────────────────────────────────────
#  این اسکریپت چه کارهایی می‌کند؟
#  ──────────────────────────────────────────────────────────────────────
#   ۱) نصب certbot (در صورت نبود)
#   ۲) ساخت مسیر تأیید گواهی در /var/www/html/.well-known/acme-challenge
#   ۳) صدور گواهی با روش «webroot» — بدون توقف سرویس و بدون قطع سایت
#   ۴) ساخت کانفیگ HTTPS از روی deploy/nginx-ssl.conf با دامنه‌ی شما
#      • نسخه‌ی Nginx را تشخیص می‌دهد و دستور http2 را به شکل درست می‌نویسد
#        (Nginx ≥ 1.25.1 → «http2 on;»  |  نسخه‌های قدیمی‌تر → «listen … http2»)
#   ۵) تست (nginx -t) و بازخوانی؛ در صورت خطا، کانفیگ قبلی دست‌نخورده می‌ماند
#   ۶) فعال‌سازی تمدید خودکار (systemd timer یا cron)
#
#  تنظیماتی که اعمال می‌شود: ریدایرکت ۸۰→۴۴۳، TLS 1.2/1.3، HSTS،
#  OCSP stapling، هدرهای امنیتی، کش دارایی‌ها و مسیرهای API.
# ==========================================================================
set -euo pipefail

DOMAIN="${1:-}"
EMAIL="${2:-}"
WWW_DOMAIN="${3:-www.${1:-}}"

say()  { printf '\033[1;33m➜\033[0m %s\n' "$*"; }
ok()   { printf '\033[1;32m✔\033[0m %s\n' "$*"; }
warn() { printf '\033[1;31m!\033[0m %s\n' "$*"; }
note() { printf '\033[2m   %s\033[0m\n' "$*"; }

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
if [ -f "$SRC_DIR/deploy/nginx-ssl.conf" ]; then APP_DIR="$SRC_DIR"; fi

say "دامنه: $DOMAIN  |  www: $WWW_DOMAIN  |  ایمیل: $EMAIL"
note "پیش‌نیاز: رکورد A دامنه به IP این سرور اشاره کند و پورت ۸۰ باز باشد."

# ------------------------------------------------------------ ۱) certbot
if ! command -v certbot >/dev/null 2>&1; then
  say "نصب certbot…"
  apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq certbot
fi
ok "certbot آماده است ($(certbot --version 2>&1 | head -1))"

# --------------------------------------------- ۲) آماده‌سازی مسیر webroot
mkdir -p /var/www/html/.well-known/acme-challenge
chown -R www-data:www-data /var/www/html 2>/dev/null || true
note "اگر Nginx نصب است، مسیر /.well-known/acme-challenge/ باید در کانفیگ باز باشد (deploy/nginx.conf دارد)."

# --------------------------------------------------------- ۳) صدور گواهی
say "صدور گواهی SSL…"
if certbot certificates 2>/dev/null | grep -q "Certificate Name: ${DOMAIN}"; then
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
  warn "۱) رکورد DNS دامنه را بررسی کنید  ۲) پورت ۸۰ باز باشد  ۳) دوباره اجرا کنید."
  exit 1
fi

# ------------------------------------------------ ۴) ساخت کانفیگ HTTPS
say "ساخت تنظیمات HTTPS از deploy/nginx-ssl.conf…"
TMP_CONF="$(mktemp)"
sed -e "s|your-domain\.ir|$DOMAIN|g" \
    -e "s|server_name $DOMAIN www\.$DOMAIN;|server_name $DOMAIN ${WWW_DOMAIN};|g" \
    "$APP_DIR/deploy/nginx-ssl.conf" > "$TMP_CONF"

# ۴.۱) تشخیص نسخه‌ی Nginx و انتخاب شکل درست دستور http2
NGX_VERSION="$(nginx -v 2>&1 | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' | head -1 || true)"
NGX_VERSION="${NGX_VERSION:-0.0.0}"
NGX_MAJOR="${NGX_VERSION%%.*}"
REST="${NGX_VERSION#*.}"; NGX_MINOR="${REST%%.*}"
NGX_PATCH="${REST#*.}"; NGX_PATCH="${NGX_PATCH%%.*}"

USE_NEW_HTTP2=0
if [ "$NGX_MAJOR" -gt 1 ]; then USE_NEW_HTTP2=1
elif [ "$NGX_MAJOR" -eq 1 ]; then
  if [ "$NGX_MINOR" -gt 25 ]; then USE_NEW_HTTP2=1
  elif [ "$NGX_MINOR" -eq 25 ] && [ "$NGX_PATCH" -ge 1 ]; then USE_NEW_HTTP2=1
  fi
fi

if [ "$USE_NEW_HTTP2" = "1" ]; then
  # Nginx >= 1.25.1 : پارامتر http2 در listen منسوخ شده است
  sed -i -E 's/^([[:space:]]*)listen 443 ssl http2;/\1listen 443 ssl;/' "$TMP_CONF"
  sed -i -E 's/^([[:space:]]*)listen \[::\]:443 ssl http2;/\1listen [::]:443 ssl;/' "$TMP_CONF"
  sed -i '/^[[:space:]]*listen \[::\]:443 ssl;$/a\    http2 on;' "$TMP_CONF"
  ok "Nginx $NGX_VERSION → استفاده از «http2 on;» (سازگار با Ubuntu 26.04)"
else
  ok "Nginx $NGX_VERSION → استفاده از «listen 443 ssl http2;»"
fi

install -m 644 -o root -g root "$TMP_CONF" /etc/nginx/sites-available/erfanfix
rm -f "$TMP_CONF"
ln -sf /etc/nginx/sites-available/erfanfix /etc/nginx/sites-enabled/erfanfix
rm -f /etc/nginx/sites-enabled/default

if nginx -t 2>/tmp/nginx-ssl-test.err; then
  systemctl reload nginx
  ok "تنظیمات HTTPS فعال و Nginx بازخوانی شد"
else
  warn "خطا در تنظیمات Nginx:"
  cat /tmp/nginx-ssl-test.err
  warn "کانفیگ قبلی (HTTP) دوباره فعال می‌شود تا سایت از دسترس خارج نشود."
  if [ -f "$APP_DIR/deploy/nginx.conf" ]; then
    sed -e "s/server_name _;/server_name $DOMAIN;/" "$APP_DIR/deploy/nginx.conf" \
      > /etc/nginx/sites-available/erfanfix
    nginx -t >/dev/null 2>&1 && systemctl reload nginx || true
  fi
  exit 1
fi

# ----------------------------------------------------- ۵) تمدید خودکار
if systemctl list-timers --all 2>/dev/null | grep -q certbot; then
  systemctl enable --now certbot.timer >/dev/null 2>&1 || true
  ok "تمدید خودکار گواهی فعال است (certbot.timer)"
else
  say "تنظیم تمدید خودکار از طریق cron…"
  ( crontab -l 2>/dev/null | grep -v 'certbot renew' || true
    echo "17 3 * * * certbot renew --quiet --deploy-hook 'systemctl reload nginx'" ) | crontab -
  ok "تمدید خودکار (cron) تنظیم شد"
fi

# ------------------------------------------------------- ۶) گزارش پایانی
echo
echo "──────────────────────────────────────────────────────────────"
ok "HTTPS فعال شد!"
echo
echo "  https://${DOMAIN}/            → وب‌سایت عمومی"
echo "  https://${DOMAIN}/blog        → بلاگ تخصصی"
echo "  https://${DOMAIN}/admin.html  → پنل مدیریت"
echo
echo "  تست تمدید :  sudo certbot renew --dry-run"
echo "  بررسی گواهی:  echo | openssl s_client -connect ${DOMAIN}:443 2>/dev/null | openssl x509 -noout -dates"
echo "  لاگ Nginx  :  sudo tail -f /var/log/nginx/erfanfix.error.log"
echo "──────────────────────────────────────────────────────────────"
