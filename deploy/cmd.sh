#!/usr/bin/env bash
# ==========================================================================
#  عرفان فیکس — پنل تنظیمات خط فرمان (CMD)
#
#  اجرا:
#      sudo bash deploy/cmd.sh          ← روی سرور (توصیه‌شده)
#      bash deploy/cmd.sh               ← اجرای محلی برای مشاهده‌ی وضعیت
#
#  این اسکریپت هیچ چیزی را «حدس» نمی‌زند: قبل از هر کار مخرب تأیید می‌گیرد
#  و پیش از بازنشانی/بازیابی، خودش پشتیبان می‌گیرد.
#
#  کارهایی که از همین‌جا انجام می‌شود:
#    ۱) مشاهده‌ی وضعیت کامل سامانه (سرویس، پورت، دیتابیس، Nginx، SSL، لاگ)
#    ۲) اطلاعات ورود و آدرس‌ها
#    ۳) ویرایش فایل .env  (PORT / HOST / DB_FILE / SESSION_TTL_HOURS / TRUST_PROXY)
#    ۴) پنل پیامک IPPanel: تنظیم کلید و خط ارسال + تست اتصال واقعی
#    ۵) تنظیمات سایت: نام، تلفن، آدرس، اینستاگرام، نرخ مالیات (در دیتابیس)
#    ۶) کاربران: فهرست / افزودن / تغییر رمز / فعال و غیرفعال کردن
#    ۷) دیتابیس: پشتیبان‌گیری / بازیابی / بازنشانی با داده‌ی نمونه
#    ۸) Nginx: نصب کانفیگ، تست، reload، فعال‌سازی HTTPS، لاگ‌ها
#    ۹) سرویس systemd: وضعیت / ری‌استارت / توقف / شروع / لاگ زنده
#   ۱۰) تغییر پورت سامانه و هم‌گام‌سازی upstream در Nginx
#   ۱۱) به‌روزرسانی نسخه از گیت (pull + install + restart)
#   ۱۲) دیوار آتش UFW: باز کردن پورت‌های ۸۰/۴۴۳
#   ۱۳) اجرای آزمون‌های خودکار (npm run check / npm test)
# ==========================================================================
set -uo pipefail

# ------------------------------------------------------------------ مسیرها
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="${APP_DIR:-}"
if [ -z "$APP_DIR" ]; then
  if [ -f "$SCRIPT_DIR/../db.js" ]; then
    APP_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"       # اجرا از داخل مخزن
  elif [ -f /opt/erfanfix/db.js ]; then
    APP_DIR=/opt/erfanfix                          # نصب استاندارد
  else
    APP_DIR="$SCRIPT_DIR/.."
  fi
fi
ENV_FILE="$APP_DIR/.env"
BACKUP_DIR="$APP_DIR/backups"
APP_NAME="erfanfix"
APP_USER="erfanfix"
NGX_SITE="/etc/nginx/sites-available/$APP_NAME"
SERVICE_FILE="/etc/systemd/system/$APP_NAME.service"

# ------------------------------------------------------------------- رنگ‌ها
if [ -t 1 ]; then
  B=$'\033[1m'; D=$'\033[2m'; R=$'\033[0m'
  C1=$'\033[38;5;208m'   # نارنجی برند
  G=$'\033[32m'; Y=$'\033[33m'; RD=$'\033[31m'; BL=$'\033[36m'
else
  B=""; D=""; R=""; C1=""; G=""; Y=""; RD=""; BL=""
fi

say()  { printf '%s➜%s %s\n' "$C1" "$R" "$*"; }
ok()   { printf '%s✔%s %s\n' "$G" "$R" "$*"; }
warn() { printf '%s!%s %s\n' "$RD" "$R" "$*"; }
note() { printf '%s   %s%s\n' "$D" "$*" "$R"; }
line() { printf '%s──────────────────────────────────────────────────────────────%s\n' "$D" "$R"; }

is_root() { [ "$(id -u)" -eq 0 ]; }
need_root() {
  if ! is_root; then
    warn "این گزینه به دسترسی root نیاز دارد:  sudo bash deploy/cmd.sh"
    return 1
  fi
}

pause() { printf '\n%sEnter بزنید تا به منو برگردیم…%s' "$D" "$R"; read -r _ || true; }

ask() {  # ask "سؤال" "پیش‌فرض"  → در متغیر ASK_RESULT
  local q="$1" def="${2:-}"
  if [ -n "$def" ]; then printf '%s [%s]: ' "$q" "$def"; else printf '%s: ' "$q"; fi
  read -r ASK_RESULT || true
  [ -z "$ASK_RESULT" ] && ASK_RESULT="$def"
}

confirm() {  # confirm "متن" → 0 اگر بله
  local q="$1" a
  printf '%s%s (y/N): %s' "$Y" "$q" "$R"
  read -r a || true
  case "$a" in y|Y|yes|YES|بله|ب) return 0;; *) return 1;; esac
}

# --------------------------------------------------------- ابزارهای .env
env_get() { [ -f "$ENV_FILE" ] && grep -E "^$1=" "$ENV_FILE" | tail -1 | cut -d= -f2- || true; }

env_set() {
  local key="$1" val="$2" tmp
  [ -f "$ENV_FILE" ] || : > "$ENV_FILE"
  tmp="$(mktemp)"
  awk -v k="$key" -v v="$val" 'BEGIN{FS=OFS="="} $1==k{print k"="v; found=1; next} {print} END{if(!found) print k"="v}' \
    "$ENV_FILE" > "$tmp" && mv "$tmp" "$ENV_FILE"
  chmod 600 "$ENV_FILE" 2>/dev/null || true
  [ -n "$(getent passwd "$APP_USER" 2>/dev/null)" ] && chown "$APP_USER:$APP_USER" "$ENV_FILE" 2>/dev/null || true
}

app_port() { local p; p="$(env_get PORT)"; echo "${p:-3000}"; }

db_path() {
  local f; f="$(env_get DB_FILE)"; [ -z "$f" ] && f="./data/erfanfix.db"
  case "$f" in /*) echo "$f";; *) echo "$APP_DIR/${f#./}";; esac
}

service_active() { systemctl is-active --quiet "$APP_NAME" 2>/dev/null; }

nginx_conf_file() { [ -f "$NGX_SITE" ] && echo "$NGX_SITE" || echo "/etc/nginx/sites-available/$APP_NAME"; }

# اجرای node داخل پوشه‌ی پروژه (تا .env و مسیر دیتابیس درست خوانده شوند)
run_node() { ( cd "$APP_DIR" && node --no-warnings "$@" ); }

# ==========================================================================
#  ۱) وضعیت کامل
# ==========================================================================
show_status() {
  line; printf '%s  وضعیت سامانه عرفان فیکس%s\n' "$B" "$R"; line

  printf '%sمسیر پروژه%s      : %s\n' "$D" "$R" "$APP_DIR"
  if [ -f "$APP_DIR/package.json" ]; then
    printf '%sنسخه%s            : %s\n' "$D" "$R" "$(node --no-warnings -p "require('$APP_DIR/package.json').version" 2>/dev/null || echo '—')"
  fi
  printf '%sNode.js%s          : %s\n' "$D" "$R" "$(node -v 2>/dev/null || echo 'نصب نیست')"
  printf '%sسیستم‌عامل%s        : %s\n' "$D" "$R" "$( (. /etc/os-release 2>/dev/null && echo "$PRETTY_NAME") || uname -sr)"

  # سرویس
  if service_active; then
    ok "سرویس $APP_NAME فعال است  ($(systemctl show -p ActiveEnterTimestamp --value "$APP_NAME" 2>/dev/null | cut -d' ' -f2-3))"
  else
    warn "سرویس $APP_NAME فعال نیست"
  fi

  # پورت و سلامت API
  local port; port="$(app_port)"
  printf '%sپورت%s             : %s\n' "$D" "$R" "$port"
  local health
  health="$(curl -s -m 5 "http://127.0.0.1:$port/api/health" 2>/dev/null || true)"
  if [ -n "$health" ]; then
    ok "پاسخ API: $health"
  else
    warn "API روی پورت $port پاسخ نمی‌دهد"
  fi

  # دیتابیس
  local db; db="$(db_path)"
  if [ -f "$db" ]; then
    printf '%sدیتابیس%s          : %s (%s)\n' "$D" "$R" "$db" "$(du -h "$db" | cut -f1)"
    run_node -e "
      const s = require('./db.js');
      const g = (q) => { try { return s.db.get(q).n; } catch (e) { return 0; } };
      console.log('   مشتری:', g('SELECT COUNT(*) n FROM customers'),
        '| تعمیر:', g('SELECT COUNT(*) n FROM repairs'),
        '| فاکتور:', g('SELECT COUNT(*) n FROM invoices'),
        '| سند:', g('SELECT COUNT(*) n FROM entries'),
        '| قطعه:', g('SELECT COUNT(*) n FROM parts'));
      try { const tb = s.trialBalance(); console.log('   تراز آزمایشی:', tb.balanced ? 'تراز است ✔' : 'تراز نیست ✘'); } catch (e) {}
      s.db.close();
    " 2>/dev/null || warn "خواندن دیتابیس ناموفق بود"
  else
    warn "فایل دیتابیس پیدا نشد: $db"
  fi

  # Nginx
  if command -v nginx >/dev/null 2>&1; then
    if systemctl is-active --quiet nginx; then
      ok "Nginx فعال است — $(nginx -v 2>&1 | cut -d/ -f2)"
    else
      warn "Nginx نصب است اما فعال نیست"
    fi
    if nginx -t >/dev/null 2>&1; then
      ok "تنظیمات Nginx سالم است"
    else
      warn "تنظیمات Nginx خطا دارد (گزینه ۸ → تست Nginx)"
    fi
    printf '%sفایل سایت Nginx%s  : %s\n' "$D" "$R" "$(nginx_conf_file)"
  else
    warn "Nginx نصب نیست (گزینه ۸)"
  fi

  # SSL
  if [ -d /etc/letsencrypt/live ] && [ -n "$(ls -A /etc/letsencrypt/live 2>/dev/null)" ]; then
    ok "گواهی SSL موجود است: $(ls /etc/letsencrypt/live | tr '\n' ' ')"
  else
    note "گواهی SSL نصب نشده است (گزینه ۸ → فعال‌سازی HTTPS)"
  fi

  # پنل پیامک
  local key; key="$(env_get IPPANEL_API_KEY)"
  if [ -n "$key" ]; then
    ok "کلید پیامک تنظیم شده است (…${key: -4})"
  else
    warn "کلید پیامک تنظیم نشده — ارسال‌ها با دلیل «کلید تنظیم نشده» لاگ می‌شوند"
  fi

  # پشتیبان‌ها
  if [ -d "$BACKUP_DIR" ]; then
    printf '%sپشتیبان‌ها%s        : %s فایل در %s\n' "$D" "$R" "$(ls -1 "$BACKUP_DIR"/*.db 2>/dev/null | wc -l | tr -d ' ')" "$BACKUP_DIR"
  fi
}

# ==========================================================================
#  ۲) اطلاعات ورود و آدرس‌ها
# ==========================================================================
login_info() {
  local port; port="$(app_port)"
  local host_ip; host_ip="$(hostname -I 2>/dev/null | awk '{print $1}')"
  line; printf '%s  آدرس‌ها و ورود%s\n' "$B" "$R"; line
  printf '  وب‌سایت عمومی : http://%s:%s/\n' "${host_ip:-SERVER_IP}" "$port"
  printf '  بلاگ          : http://%s:%s/blog\n' "${host_ip:-SERVER_IP}" "$port"
  printf '  پنل مدیریت    : http://%s:%s/admin.html\n' "${host_ip:-SERVER_IP}" "$port"
  note "اگر Nginx تنظیم شده باشد، آدرس‌ها بدون پورت هستند:  http://YOUR-DOMAIN/"
  echo
  printf '%s  کاربران سامانه%s\n' "$B" "$R"
  run_node -e "
    const s = require('./db.js');
    const users = s.listUsers();
    users.forEach(u => console.log('  -', u.username.padEnd(12), '|', (u.role_label || u.role).padEnd(12), '|', u.full_name || '', u.active ? '' : '(غیرفعال)'));
    s.db.close();
  " 2>/dev/null || echo "  (دیتابیس در دسترس نیست)"
  echo
  warn "رمز کاربران پیش‌فرض (admin/admin، hesabdari/…، anbar/…، paziresh/…) را تغییر دهید — گزینه ۶"
}

# ==========================================================================
#  ۳) ویرایش .env
# ==========================================================================
env_edit() {
  line; printf '%s  فایل تنظیمات .env%s  %s\n' "$B" "$R" "$ENV_FILE"; line
  if [ ! -f "$ENV_FILE" ]; then
    warn "فایل .env وجود ندارد؛ از .env.example ساخته می‌شود"
    cp "$APP_DIR/.env.example" "$ENV_FILE" 2>/dev/null || : > "$ENV_FILE"
  fi

  local k v
  for k in PORT HOST DB_FILE SESSION_TTL_HOURS TRUST_PROXY IPPANEL_API_KEY IPPANEL_FROM_NUMBER IPPANEL_BASE_URL IPPANEL_TIMEOUT_MS; do
    v="$(env_get "$k")"
    case "$k" in
      IPPANEL_API_KEY) [ -n "$v" ] && v="••••${v: -4}";;
    esac
    printf '  %-22s = %s\n' "$k" "${v:-—}"
  done
  echo
  echo "  ۱) ویرایش با nano"
  echo "  ۲) تنظیم تک‌تک مقادیر (بدون nano)"
  echo "  ۳) بازگشت"
  local ch; ask "انتخاب" ""; ch="$ASK_RESULT"
  case "$ch" in
    1)
      if need_root && command -v nano >/dev/null 2>&1; then
        nano "$ENV_FILE"
        ok "پس از تغییر .env سرویس را ری‌استارت کنید (گزینه ۹ → ری‌استارت)"
      else
        warn "nano در دسترس نیست؛ از گزینه ۲ استفاده کنید"
      fi
      ;;
    2)
      local key val
      for key in PORT HOST DB_FILE SESSION_TTL_HOURS TRUST_PROXY IPPANEL_API_KEY IPPANEL_FROM_NUMBER; do
        v="$(env_get "$key")"
        [ "$key" = "IPPANEL_API_KEY" ] && [ -n "$v" ] && v_masked="••••${v: -4}" || v_masked="$v"
        ask "  $key" "$v_masked"
        [ -z "$ASK_RESULT" ] && continue
        case "$ASK_RESULT" in *••••*) continue;; esac
        env_set "$key" "$ASK_RESULT"
        ok "  $key ذخیره شد"
      done
      warn "برای اعمال تغییرات، سرویس را ری‌استارت کنید (گزینه ۹)"
      ;;
    *) return 0;;
  esac
}

# ==========================================================================
#  ۴) پنل پیامک IPPanel
# ==========================================================================
sms_menu() {
  line; printf '%s  پنل پیامک IPPanel%s\n' "$B" "$R"; line
  local cur_key; cur_key="$(env_get IPPANEL_API_KEY)"
  if [ -n "$cur_key" ]; then printf '  کلید فعلی  : تنظیم شده (…%s)\n' "${cur_key: -4}"
  else printf '  کلید فعلی  : — تنظیم نشده\n'; fi
  printf '  خط ارسال   : %s\n' "$(env_get IPPANEL_FROM_NUMBER || echo '—')"
  printf '  آدرس API   : %s\n' "$(env_get IPPANEL_BASE_URL || echo 'https://edge.ippanel.com/v1')"
  echo
  echo "  ۱) تنظیم کلید دسترسی (API Key)"
  echo "  ۲) تنظیم شماره خط ارسال"
  echo "  ۳) تست اتصال به IPPanel (اعتبار حساب)"
  echo "  ۴) بازگشت"
  local ch; ask "انتخاب" ""; ch="$ASK_RESULT"
  case "$ch" in
    1)
      need_root || return 0
      ask "  کلید دسترسی IPPanel (از پنل ← برنامه‌نویسان ← کلیدهای دسترسی)" ""
      [ -n "$ASK_RESULT" ] && env_set IPPANEL_API_KEY "$ASK_RESULT" && ok "کلید ذخیره شد"
      note "برای اعمال: گزینه ۹ → ری‌استارت سرویس"
      ;;
    2)
      need_root || return 0
      ask "  شماره خط ارسال (مثل +983000505)" "$(env_get IPPANEL_FROM_NUMBER)"
      [ -n "$ASK_RESULT" ] && env_set IPPANEL_FROM_NUMBER "$ASK_RESULT" && ok "شماره خط ذخیره شد"
      ;;
    3)
      local key base
      key="$(env_get IPPANEL_API_KEY)"; base="$(env_get IPPANEL_BASE_URL)"; base="${base:-https://edge.ippanel.com/v1}"
      if [ -z "$key" ]; then warn "اول کلید را تنظیم کنید (گزینه ۱)"; return 0; fi
      say "در حال تست اتصال به $base/credit …"
      local res
      res="$(curl -s -m 20 -w '\nHTTP:%{http_code}' -H "Authorization: $key" -H 'Content-Type: application/json' "$base/credit" 2>&1)"
      echo "$res"
      note "اگر HTTP:200 و اعتبار برگشت، اتصال درست است. برای ارسال واقعی، کد پترن هر رویداد را در پنل وب → پنل پیامک وارد کنید."
      ;;
    *) return 0;;
  esac
}

# ==========================================================================
#  ۵) تنظیمات سایت (در دیتابیس)
# ==========================================================================
site_settings() {
  line; printf '%s  تنظیمات مجموعه (داخل دیتابیس)%s\n' "$B" "$R"; line
  local current
  current="$(run_node -e "
    const s=require('./db.js'); const st=s.allSettings();
    console.log(JSON.stringify({shop_name:st.shop_name||'',phone:st.phone||'',phone2:st.phone2||'',
      address:st.address||'',instagram:st.instagram||'',email:st.email||'',tax_rate:st.tax_rate||'9',
      invoice_prefix:st.invoice_prefix||'FIX',work_hours:st.work_hours||''}));
    s.db.close();" 2>/dev/null)" || current="{}"

  get_json() { node --no-warnings -e "try{console.log(JSON.parse(process.argv[1])[process.argv[2]]||'')}catch(e){console.log('')}" "$current" "$1"; }

  local key prompt_var val
  for key in shop_name phone phone2 address instagram email work_hours tax_rate invoice_prefix; do
    case "$key" in
      shop_name)      p="نام مجموعه";;
      phone)          p="موبایل";;
      phone2)         p="تلفن ثابت";;
      address)        p="آدرس";;
      instagram)      p="اینستاگرام (بدون @)";;
      email)          p="ایمیل";;
      work_hours)     p="ساعات کاری";;
      tax_rate)       p="نرخ مالیات (٪)";;
      invoice_prefix) p="پیش‌شماره فاکتور";;
    esac
    val="$(get_json "$key")"
    ask "  $p" "$val"
    [ "$ASK_RESULT" = "$val" ] && continue
    run_node -e "const s=require('./db.js'); s.setSetting(process.argv[1], process.argv[2]); s.db.close();" "$key" "$ASK_RESULT" \
      && ok "  $p ← $ASK_RESULT"
  done
  ok "تنظیمات سایت ذخیره شد (در وب‌سایت و فاکتورها اعمال می‌شود)"
}

# ==========================================================================
#  ۶) کاربران
# ==========================================================================
list_users() {
  run_node -e "
    const s=require('./db.js');
    const u=s.listUsers();
    console.log('  ' + 'ID'.padEnd(4) + 'نام کاربری'.padEnd(16) + 'نقش'.padEnd(16) + 'نام'.padEnd(20) + 'وضعیت');
    u.forEach(x=>console.log('  ' + String(x.id).padEnd(4) + String(x.username).padEnd(16) +
      String(x.role_label||x.role).padEnd(16) + String(x.full_name||'').padEnd(20) + (x.active?'فعال':'غیرفعال')));
    s.db.close();" 2>/dev/null || warn "دیتابیس در دسترس نیست"
}

users_menu() {
  line; printf '%s  مدیریت کاربران%s\n' "$B" "$R"; line
  list_users; echo
  echo "  ۱) افزودن کاربر"
  echo "  ۲) تغییر رمز کاربر"
  echo "  ۳) فعال / غیرفعال کردن کاربر"
  echo "  ۴) بازگشت"
  local ch; ask "انتخاب" ""; ch="$ASK_RESULT"
  case "$ch" in
    1)
      local un pw role fn
      ask "  نام کاربری" ""; un="$ASK_RESULT"
      ask "  رمز عبور" ""; pw="$ASK_RESULT"
      echo "  نقش: admin (مدیر) | hesabdari (حسابدار) | anbar (انباردار) | paziresh (پذیرش) | tech (تکنسین)"
      ask "  نقش" "paziresh"; role="$ASK_RESULT"
      ask "  نام و نام خانوادگی" ""; fn="$ASK_RESULT"
      [ -z "$un" ] || [ -z "$pw" ] && { warn "نام کاربری و رمز لازم است"; return 0; }
      run_node -e "
        const s=require('./db.js');
        try { s.saveUser({username:process.argv[1], password:process.argv[2], role:process.argv[3], full_name:process.argv[4]});
              console.log('✔ کاربر ساخته شد'); }
        catch(e){ console.log('✘ ' + e.message); }
        s.db.close();" "$un" "$pw" "$role" "$fn"
      ;;
    2)
      ask "  شناسه (ID) کاربر" ""
      local id; id="$ASK_RESULT"
      ask "  رمز جدید" ""; local np; np="$ASK_RESULT"
      [ -z "$id" ] || [ -z "$np" ] && { warn "شناسه و رمز جدید لازم است"; return 0; }
      run_node -e "
        const s=require('./db.js');
        const u=s.db.get('SELECT * FROM users WHERE id=?',[Number(process.argv[1])]);
        if(!u){ console.log('✘ کاربر پیدا نشد'); }
        else { s.saveUser({id:u.id, role:u.role, full_name:u.full_name, phone:u.phone, active:!!u.active, password:process.argv[2]});
               console.log('✔ رمز کاربر ' + u.username + ' تغییر کرد'); }
        s.db.close();" "$id" "$np"
      ;;
    3)
      ask "  شناسه (ID) کاربر" ""
      local id2; id2="$ASK_RESULT"
      run_node -e "
        const s=require('./db.js');
        const u=s.db.get('SELECT * FROM users WHERE id=?',[Number(process.argv[1])]);
        if(!u){ console.log('✘ کاربر پیدا نشد'); }
        else if(u.username==='admin'){ console.log('✘ کاربر admin را نمی‌توان غیرفعال کرد'); }
        else { s.saveUser({id:u.id, role:u.role, full_name:u.full_name, phone:u.phone, active:!u.active});
               console.log('✔ وضعیت ' + u.username + ' → ' + (!u.active?'فعال':'غیرفعال')); }
        s.db.close();" "$id2"
      ;;
    *) return 0;;
  esac
}

# ==========================================================================
#  ۷) دیتابیس: پشتیبان / بازیابی / بازنشانی
# ==========================================================================
db_backup() {
  local db; db="$(db_path)"
  [ -f "$db" ] || { warn "دیتابیس پیدا نشد: $db"; return 1; }
  mkdir -p "$BACKUP_DIR"
  local dest="$BACKUP_DIR/erfanfix-$(date +%Y%m%d-%H%M%S).db"
  say "پشتیبان‌گیری امن (VACUUM INTO) → $dest"
  if run_node -e "
      const s=require('./db.js');
      s.db.exec(\"VACUUM INTO '\" + process.argv[1].replace(/'/g, \"''\") + \"'\");
      s.db.close();" "$dest"; then
    ok "پشتیبان ساخته شد ($(du -h "$dest" | cut -f1))"
    # نگه‌داشتن ۱۴ نسخه‌ی آخر
    ls -1t "$BACKUP_DIR"/*.db 2>/dev/null | tail -n +15 | xargs -r rm -f
    note "۱۴ پشتیبان آخر نگه داشته می‌شود: $BACKUP_DIR"
    echo "$dest"
  else
    warn "پشتیبان‌گیری ناموفق بود"
    return 1
  fi
}

db_restore() {
  need_root || return 0
  local list; list="$(ls -1t "$BACKUP_DIR"/*.db 2>/dev/null || true)"
  [ -z "$list" ] && { warn "هیچ پشتیبانی در $BACKUP_DIR نیست"; return 0; }
  line; echo "  پشتیبان‌های موجود:"
  local i=0; local -a files=()
  while IFS= read -r f; do i=$((i+1)); files+=("$f"); printf '   %2d) %s  (%s)\n' "$i" "$(basename "$f")" "$(du -h "$f" | cut -f1)"; done <<< "$list"
  ask "  شماره‌ی پشتیبان برای بازیابی" ""
  local idx="$ASK_RESULT"
  [[ "$idx" =~ ^[0-9]+$ ]] && [ "$idx" -ge 1 ] && [ "$idx" -le "${#files[@]}" ] || { warn "شماره نامعتبر"; return 0; }
  local src="${files[$((idx-1))]}"
  confirm "دیتابیس فعلی با $(basename "$src") جایگزین شود؟ (اول یک پشتیبان تازه گرفته می‌شود)" || { note "لغو شد"; return 0; }
  db_backup >/dev/null
  local db; db="$(db_path)"
  systemctl stop "$APP_NAME" 2>/dev/null || true
  cp "$src" "$db" && chown "$APP_USER:$APP_USER" "$db" 2>/dev/null || true
  systemctl start "$APP_NAME" 2>/dev/null || true
  sleep 2
  if service_active; then ok "بازیابی انجام شد و سرویس بالا آمد"; else warn "سرویس بالا نیامد — لاگ را ببینید (گزینه ۹)"; fi
}

db_reset() {
  need_root || return 0
  warn "این کار تمام داده‌های فعلی (تعمیرات، فاکتورها، اسناد) را حذف می‌کند."
  confirm "مطمئن هستید؟ (پیش از بازنشانی خودکار پشتیبان گرفته می‌شود)" || { note "لغو شد"; return 0; }
  confirm "تأیید نهایی: همه‌چیز پاک و داده‌ی نمونه بارگذاری شود؟" || { note "لغو شد"; return 0; }
  db_backup >/dev/null && ok "پشتیبان ایمنی گرفته شد"
  say "بازنشانی دیتابیس…"
  ( cd "$APP_DIR" && node scripts/reset-db.js ) || { warn "بازنشانی ناموفق"; return 1; }
  systemctl restart "$APP_NAME" 2>/dev/null || true
  ok "بازنشانی کامل شد — کاربران پیش‌فرض بازگشتند (admin/admin)"
}

db_menu() {
  line; printf '%s  پایگاه داده%s\n' "$B" "$R"; line
  printf '  مسیر: %s\n' "$(db_path)"
  [ -f "$(db_path)" ] && printf '  حجم : %s\n' "$(du -h "$(db_path)" | cut -f1)"
  printf '  پشتیبان‌ها: %s فایل\n' "$(ls -1 "$BACKUP_DIR"/*.db 2>/dev/null | wc -l | tr -d ' ')"
  echo
  echo "  ۱) پشتیبان‌گیری همین حالا"
  echo "  ۲) بازیابی از پشتیبان"
  echo "  ۳) بازنشانی کامل با داده‌ی نمونه (خطرناک)"
  echo "  ۴) بازگشت"
  local ch; ask "انتخاب" ""; ch="$ASK_RESULT"
  case "$ch" in
    1) db_backup;;
    2) db_restore;;
    3) db_reset;;
    *) return 0;;
  esac
}

# ==========================================================================
#  ۸) Nginx
# ==========================================================================
nginx_install_conf() {
  need_root || return 0
  command -v nginx >/dev/null 2>&1 || { warn "Nginx نصب نیست:  sudo apt install -y nginx"; return 0; }
  local domain; ask "  نام دامنه (برای بدون دامنه: _)" "$(env_get APP_DOMAIN)"
  [ -z "$ASK_RESULT" ] && ASK_RESULT="_"
  domain="$ASK_RESULT"
  local src="$APP_DIR/deploy/nginx.conf"
  [ -f "$src" ] || { warn "فایل $src پیدا نشد"; return 0; }
  sed -e "s/server_name _;/server_name ${domain};/" "$src" > "$NGX_SITE"
  ln -sf "$NGX_SITE" "/etc/nginx/sites-enabled/$APP_NAME"
  rm -f /etc/nginx/sites-enabled/default
  mkdir -p /var/www/html/.well-known/acme-challenge
  if nginx -t 2>/dev/null; then
    systemctl reload nginx && ok "کانفیگ نصب و Nginx بازخوانی شد (دامنه: $domain)"
    env_set APP_DOMAIN "$domain"
  else
    warn "کانفیگ خطا دارد:  sudo nginx -t"
  fi
}

nginx_menu() {
  line; printf '%s  Nginx%s\n' "$B" "$R"; line
  command -v nginx >/dev/null 2>&1 \
    && printf '  نسخه: %s | وضعیت: %s\n' "$(nginx -v 2>&1 | cut -d/ -f2)" "$(systemctl is-active nginx 2>/dev/null)" \
    || warn "Nginx نصب نیست (sudo apt install -y nginx)"
  printf '  فایل سایت: %s\n' "$(nginx_conf_file)"
  [ -d /etc/letsencrypt/live ] && printf '  گواهی‌ها: %s\n' "$(ls /etc/letsencrypt/live 2>/dev/null | tr '\n' ' ')"
  echo
  echo "  ۱) نصب/به‌روزرسانی کانفیگ HTTP (با نام دامنه)"
  echo "  ۲) تست تنظیمات (nginx -t)"
  echo "  ۳) بازخوانی (reload)"
  echo "  ۴) فعال‌سازی HTTPS (Let's Encrypt)"
  echo "  ۵) مشاهده‌ی لاگ خطاها"
  echo "  ۶) بازگشت"
  local ch; ask "انتخاب" ""; ch="$ASK_RESULT"
  case "$ch" in
    1) nginx_install_conf;;
    2) need_root || return 0; nginx -t && ok "تنظیمات سالم است";;
    3) need_root || return 0; systemctl reload nginx && ok "Nginx بازخوانی شد";;
    4)
      need_root || return 0
      local d m; ask "  نام دامنه (مثل erfanfix.ir)" "$(env_get APP_DOMAIN)"; d="$ASK_RESULT"
      ask "  ایمیل برای Let's Encrypt" "admin@${d#www.}"; m="$ASK_RESULT"
      [ -z "$d" ] && { warn "دامنه لازم است"; return 0; }
      env_set APP_DOMAIN "$d"
      bash "$APP_DIR/deploy/enable-https.sh" "$d" "$m"
      ;;
    5) tail -n 40 /var/log/nginx/erfanfix.error.log 2>/dev/null || tail -n 40 /var/log/nginx/error.log;;
    *) return 0;;
  esac
}

# ==========================================================================
#  ۹) سرویس
# ==========================================================================
service_menu() {
  line; printf '%s  سرویس systemd: %s%s\n' "$B" "$APP_NAME" "$R"; line
  systemctl status "$APP_NAME" --no-pager -n 8 2>/dev/null | head -14 || warn "سرویس نصب نیست"
  echo
  echo "  ۱) ری‌استارت"
  echo "  ۲) توقف"
  echo "  ۳) شروع"
  echo "  ۴) لاگ زنده (Ctrl+C برای خروج)"
  echo "  ۵) بازگشت"
  local ch; ask "انتخاب" ""; ch="$ASK_RESULT"
  case "$ch" in
    1) need_root || return 0; systemctl restart "$APP_NAME" && sleep 1 && (service_active && ok "ری‌استارت شد" || warn "بالا نیامد — لاگ را ببینید");;
    2) need_root || return 0; systemctl stop "$APP_NAME" && ok "متوقف شد";;
    3) need_root || return 0; systemctl start "$APP_NAME" && sleep 1 && (service_active && ok "شروع شد" || warn "بالا نیامد");;
    4) note "Ctrl+C برای خروج"; journalctl -u "$APP_NAME" -f -n 30;;
    *) return 0;;
  esac
}

# ==========================================================================
#  ۱۰) تغییر پورت + همگام‌سازی Nginx
# ==========================================================================
port_menu() {
  need_root || return 0
  local old new; old="$(app_port)"
  ask "  پورت جدید" "$old"; new="$ASK_RESULT"
  [[ "$new" =~ ^[0-9]+$ ]] && [ "$new" -ge 1 ] && [ "$new" -le 65535 ] || { warn "پورت نامعتبر"; return 0; }
  [ "$new" = "$old" ] && { note "تغییری نکرد"; return 0; }
  if ss -ltn 2>/dev/null | grep -q ":$new "; then warn "پورت $new در حال استفاده است"; return 0; fi
  env_set PORT "$new" && ok "PORT در .env → $new"
  local conf; conf="$(nginx_conf_file)"
  if [ -f "$conf" ]; then
    sed -i -E "s/server 127\.0\.0\.1:[0-9]+;/server 127.0.0.1:$new;/" "$conf" && ok "upstream در Nginx → 127.0.0.1:$new"
    nginx -t >/dev/null 2>&1 && systemctl reload nginx && ok "Nginx بازخوانی شد"
  fi
  systemctl restart "$APP_NAME" 2>/dev/null || true
  sleep 2
  if curl -s -m 5 "http://127.0.0.1:$new/api/health" >/dev/null; then ok "سامانه روی پورت $new پاسخ می‌دهد"; else warn "پاسخی از پورت $new نیامد — لاگ را ببینید"; fi
}

# ==========================================================================
#  ۱۱) به‌روزرسانی نسخه
# ==========================================================================
update_app() {
  need_root || return 0
  cd "$APP_DIR" || return 0
  confirm "آخرین نسخه از گیت گرفته شود و سرویس ری‌استارت شود؟" || return 0
  db_backup >/dev/null && ok "پشتیبان پیش از به‌روزرسانی گرفته شد"
  if [ -d .git ]; then
    sudo -u "$APP_USER" git pull --ff-only 2>&1 | tail -3 || git pull --ff-only 2>&1 | tail -3
  else
    note "این پوشه مخزن گیت نیست؛ مرحله‌ی pull رد شد"
  fi
  npm install --omit=dev --no-audit --fund=false 2>&1 | tail -2
  systemctl restart "$APP_NAME" 2>/dev/null || true
  sleep 2
  service_active && ok "به‌روزرسانی انجام شد" || warn "سرویس بالا نیامد"
}

# ==========================================================================
#  ۱۲) دیوار آتش
# ==========================================================================
firewall_menu() {
  need_root || return 0
  if ! command -v ufw >/dev/null 2>&1; then
    warn "UFW نصب نیست (اختیاری):  sudo apt install -y ufw"
    return 0
  fi
  ufw status | head -6
  echo
  echo "  ۱) باز کردن ۸۰ و ۴۴۳ (Nginx) + SSH"
  echo "  ۲) فعال‌سازی UFW"
  echo "  ۳) بازگشت"
  local ch; ask "انتخاب" ""; ch="$ASK_RESULT"
  case "$ch" in
    1)
      ufw allow 'Nginx Full' 2>/dev/null || { ufw allow 80/tcp; ufw allow 443/tcp; }
      ufw allow OpenSSH 2>/dev/null || ufw allow 22/tcp
      ok "پورت‌های ۸۰/۴۴۳ و SSH باز شدند"
      warn "پورت ۳۰۰۰ را از بیرون باز نکنید؛ فقط Nginx باید به آن دسترسی داشته باشد"
      ;;
    2) confirm "UFW فعال شود؟ (پیش از آن مطمئن شوید SSH باز است)" && ufw --force enable && ok "UFW فعال شد";;
    *) return 0;;
  esac
}

# ==========================================================================
#  ۱۳) آزمون‌ها
# ==========================================================================
tests_menu() {
  cd "$APP_DIR" || return 0
  echo "  ۱) بررسی فایل‌های استقرار (npm run check — سریع، بدون توقف سرویس)"
  echo "  ۲) آزمون پایگاه داده (npm run test:db — یکتایی کدها، seed، تراز)"
  echo "  ۳) آزمون دودی API (npm test — سرور آزمایشی روی پورت ۳۹۹۹)"
  echo "  ۴) هر سه"
  echo "  ۵) بازگشت"
  local ch; ask "انتخاب" ""; ch="$ASK_RESULT"
  case "$ch" in
    1) npm run check;;
    2) npm run test:db;;
    3) npm test;;
    4) npm run check; npm run test:db; npm test;;
    *) return 0;;
  esac
}

# ==========================================================================
#  منو
# ==========================================================================
banner() {
  clear 2>/dev/null || true
  printf '%s' "$C1"
  cat <<'LOGO'
   ___  ____  ____    _    _   _ _____  __
  / _ \|  _ \|  __|  / \  | \ | |  ___| \ \
 | |_| | |_) | |_   / _ \ |  \| | |_     | |
 |  _  |  _ <|  _| / ___ \| |\  |  _|    | |
 |_| |_|_| \_\_|  /_/   \_\_| \_|_|      | |
LOGO
  printf '%s' "$R"
  printf '%s   سامانه مدیریت تعمیرگاه عرفان فیکس — پنل خط فرمان (CMD)%s\n' "$B" "$R"
  printf '%s   پوشه: %s   |   پورت: %s   |   سرویس: %s%s\n' "$D" "$APP_DIR" "$(app_port)" "$(service_active && echo 'فعال' || echo 'غیرفعال')" "$R"
  line
}

menu() {
  cat <<'MENU'
  ۱) وضعیت کامل سامانه
  ۲) آدرس‌ها و اطلاعات ورود
  ۳) تنظیمات .env (پورت، دیتابیس، نشست، پیامک)
  ۴) پنل پیامک IPPanel (کلید، خط، تست اتصال)
  ۵) تنظیمات مجموعه (نام، تلفن، آدرس، مالیات)
  ۶) کاربران (افزودن، تغییر رمز، فعال/غیرفعال)
  ۷) پایگاه داده (پشتیبان، بازیابی، بازنشانی)
  ۸) Nginx (کانفیگ، تست، HTTPS، لاگ)
  ۹) سرویس (ری‌استارت، توقف، لاگ زنده)
 ۱۰) تغییر پورت (با هم‌گام‌سازی Nginx)
 ۱۱) به‌روزرسانی نسخه از گیت
 ۱۲) دیوار آتش UFW
 ۱۳) اجرای آزمون‌ها
  ۰) خروج
MENU
}

main() {
  while true; do
    banner
    menu
    printf '\n%sانتخاب شما:%s ' "$Y" "$R"
    read -r choice || exit 0
    case "$choice" in
      1) show_status; pause;;
      2) login_info; pause;;
      3) env_edit; pause;;
      4) sms_menu; pause;;
      5) site_settings; pause;;
      6) users_menu; pause;;
      7) db_menu; pause;;
      8) nginx_menu; pause;;
      9) service_menu; pause;;
      10) port_menu; pause;;
      11) update_app; pause;;
      12) firewall_menu; pause;;
      13) tests_menu; pause;;
      0|q|Q|خروج) echo "خداحافظ 👋"; exit 0;;
      "") ;;
      *) warn "گزینه‌ی نامعتبر"; sleep 1;;
    esac
  done
}

# اجرای مستقیم یک گزینه هم ممکن است:  bash deploy/cmd.sh status
case "${1:-}" in
  status) show_status; exit 0;;
  backup) db_backup; exit $?;;
  login)  login_info; exit 0;;
  ""|menu) main;;
  *) echo "استفاده: bash deploy/cmd.sh [status|backup|login]  (یا بدون آرگومان برای منو)"; exit 1;;
esac
