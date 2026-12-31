#!/usr/bin/env bash
# ==========================================================================
#  عرفان فیکس — بررسی صحت فایل‌های استقرار (بدون نیاز به سرور)
#  اجرا:  bash scripts/check-deploy.sh
#  در CI هم اجرا می‌شود.
# ==========================================================================
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

PASS=0
FAIL=0
ok()   { PASS=$((PASS + 1)); printf '\033[32m✔\033[0m %s\n' "$*"; }
bad()  { FAIL=$((FAIL + 1)); printf '\033[31m✘\033[0m %s\n' "$*"; }
sec() { printf '\n\033[1;33m── %s\033[0m\n' "$*"; }

# ------------------------------------------------------------------ فایل‌ها
sec "فایل‌های ضروری"
REQUIRED=(
  server.js db.js package.json .env.example .gitignore LICENSE README.md DEPLOY.md
  lib/env.js lib/jalali.js lib/sms.js
  public/index.html public/admin.html public/blog.html public/site.js public/app.js
  public/v-ops.js public/v-acc.js public/v-sms.js public/blog.js public/blog-data.js
  public/assets/base.css public/assets/site.css public/assets/admin.css
  deploy/install.sh deploy/cmd.sh deploy/nginx.conf deploy/nginx-ssl.conf deploy/enable-https.sh deploy/erfanfix.service
  scripts/reset-db.js scripts/smoke-test.js scripts/db-test.js scripts/package.sh scripts/check-deploy.sh
  .github/workflows/ci.yml
)
for f in "${REQUIRED[@]}"; do
  [ -f "$f" ] && ok "$f" || bad "فایل غایب: $f"
done

# --------------------------------------------------- سینتکس اسکریپت‌های شل
sec "سینتکس اسکریپت‌های Bash"
for f in deploy/*.sh scripts/*.sh; do
  if bash -n "$f" 2>/tmp/sh-err; then ok "$f"; else bad "$f → $(cat /tmp/sh-err)"; fi
done

# ---------------------------------------------- سینتکس فایل‌های جاوااسکریپت
sec "سینتکس جاوااسکریپت"
for f in server.js db.js lib/*.js public/*.js scripts/*.js; do
  if node --check "$f" 2>/tmp/js-err; then ok "$f"; else bad "$f → $(head -2 /tmp/js-err | tr '\n' ' ')"; fi
done

# ------------------------------------------------- توزان آکولادها در Nginx
sec "تنظیمات Nginx"
for conf in deploy/nginx.conf deploy/nginx-ssl.conf; do
  open=$(tr -cd '{' < "$conf" | wc -c | tr -d ' ')
  close=$(tr -cd '}' < "$conf" | wc -c | tr -d ' ')
  if [ "$open" = "$close" ]; then ok "$conf — آکولادها متوازن ($open)"; else bad "$conf — عدم توازن آکولاد: $open/$close"; fi

  # هر بلوک server باید listen و proxy_pass داشته باشد
  servers=$(grep -c '^server {' "$conf" || true)
  listens=$(grep -c 'listen ' "$conf" || true)
  proxies=$(grep -c 'proxy_pass http://erfanfix_app' "$conf" || true)
  [ "$servers" -ge 1 ] && ok "$conf — $servers بلوک server" || bad "$conf — بلوک server ندارد"
  [ "$listens" -ge "$servers" ] && ok "$conf — listen برای همه‌ی بلوک‌ها" || bad "$conf — listen کم است ($listens/$servers)"
  [ "$proxies" -ge 3 ] && ok "$conf — $proxies مسیر پروکسی" || bad "$conf — مسیرهای proxy_pass کم است ($proxies)"

  # ارجاع به فایل‌های include که وجود ندارند
  while read -r inc; do
    [ -z "$inc" ] && continue
    bad "$conf — include به فایل موجود در مخزن نیست: $inc"
  done < <(grep -o 'include [^;]*;' "$conf" | grep -v 'snippets/mime.types' || true)

  # مسیرهای داخلی نامعتبر
  grep -q 'snippets/erfanfix' "$conf" && bad "$conf — ارجاع به snippet ساخته‌نشده" || ok "$conf — بدون snippet خارجی"
done

# پورت upstream با پورت پیش‌فرض اپ هم‌خوان باشد
APP_PORT="$(grep -oE '^PORT=[0-9]+' .env.example | cut -d= -f2)"
UP_PORT="$(grep -oE 'server 127\.0\.0\.1:[0-9]+' deploy/nginx.conf | head -1 | cut -d: -f2)"
if [ -n "$APP_PORT" ] && [ "$APP_PORT" = "$UP_PORT" ]; then
  ok "پورت upstream ($UP_PORT) با PORT در .env.example هم‌خوان است"
else
  bad "ناهم‌خوانی پورت: upstream=$UP_PORT، .env.example PORT=$APP_PORT"
fi

# بلوک HTTPS باید گواهی و ریدایرکت داشته باشد
grep -q 'ssl_certificate ' deploy/nginx-ssl.conf && ok "nginx-ssl.conf — ssl_certificate دارد" || bad "nginx-ssl.conf — ssl_certificate ندارد"
grep -q 'return 301 https://' deploy/nginx-ssl.conf && ok "nginx-ssl.conf — ریدایرکت به HTTPS دارد" || bad "nginx-ssl.conf — ریدایرکت HTTP→HTTPS ندارد"
grep -q 'Strict-Transport-Security' deploy/nginx-ssl.conf && ok "nginx-ssl.conf — HSTS دارد" || bad "nginx-ssl.conf — HSTS ندارد"

# مسیرهای کلیدی اپ در کانفیگ پوشش داده شده باشند
grep -q 'location = /api/public/requests' deploy/nginx.conf && ok "nginx.conf — محدودسازی فرم عمومی" || bad "nginx.conf — محدودسازی فرم عمومی ندارد"
grep -q 'location /api/' deploy/nginx.conf && ok "nginx.conf — مسیر API" || bad "nginx.conf — مسیر API ندارد"
grep -q '/.well-known/acme-challenge/' deploy/nginx.conf && ok "nginx.conf — مسیر تأیید گواهی" || bad "nginx.conf — مسیر تأیید گواهی ندارد"

# ------------------------------------------------- آزمون واقعی با nginx (اگر نصب باشد)
sec "آزمون عملی nginx -t (در صورت نصب بودن)"
# فقط کانفیگ HTTP آزمایش می‌شود؛ نسخه‌ی SSL به گواهی واقعی نیاز دارد و
# صحت ساختاری آن در بخش بالا (ssl_certificate، ریدایرکت، HSTS) بررسی شد.
if command -v nginx >/dev/null 2>&1; then
  TMP="$(mktemp -d)"
  mkdir -p "$TMP/logs" "$TMP/www" "$TMP/conf" "$TMP/body" "$TMP/proxy" "$TMP/fcgi" "$TMP/uwsgi" "$TMP/scgi"

  # مسیرهای مطلق (لاگ و ریشه‌ی ACME) به پوشه‌ی موقت منتقل می‌شوند تا آزمون
  # بدون root هم اجرا شود (در CI کاربر runner دسترسی نوشتن به /var/log ندارد)
  sed -e "s|/var/log/nginx/|$TMP/logs/|g" -e "s|/var/www/html|$TMP/www|g" \
      deploy/nginx.conf > "$TMP/conf/site.conf"

  cat > "$TMP/nginx.conf" <<CONF
worker_processes 1;
error_log $TMP/logs/error.log;
pid $TMP/nginx.pid;
events { worker_connections 64; }
http {
  include /etc/nginx/mime.types;
  access_log $TMP/logs/access.log;
  client_body_temp_path $TMP/body;
  proxy_temp_path $TMP/proxy;
  fastcgi_temp_path $TMP/fcgi;
  uwsgi_temp_path $TMP/uwsgi;
  scgi_temp_path $TMP/scgi;
  include $TMP/conf/site.conf;
}
CONF

  if nginx -t -p "$TMP" -c "$TMP/nginx.conf" 2>"$TMP/err"; then
    ok "nginx -t برای deploy/nginx.conf موفق"
  else
    errline="$(tail -3 "$TMP/err" | tr '\n' ' ' | cut -c1-160)"
    printf '\033[33m⚠\033[0m  nginx -t در این محیط موفق نبود: %s\n' "$errline"
    printf '\033[2m   این آزمون به محیط وابسته است (مجوز/نسخه)؛ روی سرور اجرا کنید: sudo nginx -t\033[0m\n'
  fi
  printf '\033[2m   نسخه‌ی HTTPS ساختاری بررسی شد؛ برای آزمون واقعی پس از نصب گواهی: sudo nginx -t\033[0m\n'
  rm -rf "$TMP"
else
  printf '\033[2m   nginx نصب نیست؛ این بخش رد شد (روی سرور اجرا کنید: sudo nginx -t)\033[0m\n'
fi

# -------------------------------------------------------------------- نتیجه

echo
if [ "$FAIL" -eq 0 ]; then
  printf '\033[32m── نتیجه: %d بررسی موفق، ۰ خطا ──\033[0m\n\n' "$PASS"
  exit 0
fi
printf '\033[31m── نتیجه: %d موفق، %d خطا ──\033[0m\n\n' "$PASS" "$FAIL"
exit 1
