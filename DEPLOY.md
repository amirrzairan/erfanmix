# راهنمای کامل استقرار — عرفان فیکس

استقرار سامانه روی **Ubuntu 26.04 LTS** (و 24.04 / 22.04 و Debian 12/13) به‌صورت
گام‌به‌گام: چه چیزی نصب می‌شود، چه تنظیماتی اعمال می‌شود، و چطور همه‌ی تنظیمات را
هم از **پنل وب** و هم از **پنل خط فرمان (CMD)** تغییر دهید.

---

## فهرست

1. [پیش‌نیازها](#۱-پیشنیازها)
2. [نصب سریع (یک خط)](#۲-نصب-سریع-یک-خط)
3. [این اسکریپت چه چیزهایی نصب می‌کند؟](#۳-این-اسکریپت-چه-چیزهایی-نصب-میکند)
4. [چه تنظیماتی اعمال می‌شود؟](#۴-چه-تنظیماتی-اعمال-میشود)
5. [تنظیمات `.env`](#۵-تنظیمات-env)
6. [پنل خط فرمان (CMD)](#۶-پنل-خط-فرمان-cmd)
7. [Nginx و HTTPS](#۷-nginx-و-https)
8. [پشتیبان‌گیری و بازیابی](#۸-پشتیبانگیری-و-بازیابی)
9. [به‌روزرسانی نسخه](#۹-بهروزرسانی-نسخه)
10. [عیب‌یابی](#۱۰-عیبیابی)
11. [چک‌لیست امنیتی](#۱۱-چکلیست-امنیتی)

---

## ۱) پیش‌نیازها

| مورد | حداقل | توصیه‌شده |
|------|--------|-----------|
| سیستم‌عامل | Ubuntu 22.04 / Debian 12 | **Ubuntu 26.04 LTS** |
| پردازنده | ۱ هسته | ۲ هسته |
| رم | ۵۱۲ مگابایت | ۱ گیگابایت |
| دیسک | ۲ گیگابایت | ۱۰ گیگابایت (پشتیبان + تصاویر) |
| Node.js | ۲۰.۶ | ۲۲ LTS (اسکریپت خودش نصب می‌کند) |
| دسترسی | `root` یا `sudo` | — |
| دامنه (برای HTTPS) | رکورد `A` به IP سرور | + رکورد `www` |

پورت‌های لازم: **۸۰** و **۴۴۳** (Nginx). پورت **۳۰۰۰** فقط داخلی است و نباید از بیرون باز شود.

---

## ۲) نصب سریع (یک خط)

```bash
sudo apt update && sudo apt install -y git rsync && sudo git clone https://github.com/amirrzairan/erfanmix.git /opt/erfanfix && cd /opt/erfanfix && sudo DOMAIN=erfanfix.ir bash deploy/install.sh
```

بدون دامنه (دسترسی با IP):

```bash
sudo bash deploy/install.sh
```

سپس HTTPS:

```bash
sudo bash deploy/enable-https.sh erfanfix.ir admin@erfanfix.ir
```

و از این به بعد همه‌ی تنظیمات از پنل خط فرمان:

```bash
sudo bash deploy/cmd.sh
```

> اگر پروژه از قبل روی سرور است و فقط می‌خواهید نصب/به‌روزرسانی کنید، همان
> `sudo bash deploy/install.sh` کافی است؛ اسکریپت idempotent است (تکرارپذیر) و
> `.env` و دیتابیس را دست نمی‌زند.

### نصب دستی (بدون اسکریپت)

```bash
sudo apt install -y nodejs npm nginx rsync
sudo useradd --system --create-home --shell /usr/sbin/nologin erfanfix
sudo rsync -a --exclude node_modules --exclude .git --exclude data /path/to/project/ /opt/erfanfix/
cd /opt/erfanfix
sudo -u erfanfix npm install --omit=dev
sudo cp .env.example .env && sudo nano .env
sudo cp deploy/erfanfix.service /etc/systemd/system/erfanfix.service
sudo systemctl daemon-reload && sudo systemctl enable --now erfanfix
sudo cp deploy/nginx.conf /etc/nginx/sites-available/erfanfix
sudo ln -sf /etc/nginx/sites-available/erfanfix /etc/nginx/sites-enabled/erfanfix
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
```

---

## ۳) این اسکریپت چه چیزهایی نصب می‌کند؟

`deploy/install.sh` این مؤلفه‌ها را نصب می‌کند (هر کدام فقط اگر نبود):

| مؤلفه | نقش |
|-------|-----|
| `curl`, `ca-certificates`, `gnupg` | افزودن مخزن NodeSource و دریافت HTTPS |
| **Node.js 22 LTS** (از NodeSource) | اجرای سرور؛ حداقل لازم ۲۰.۶ |
| `npm` | نصب وابستگی‌ها (تنها `express`؛ درایور دیتابیس داخلی Node است) |
| `rsync` | کپی امن پروژه به مسیر نصب |
| **nginx** | پروکسی معکوس، گزیپ، هدرهای امنیتی، HTTPS |
| `certbot` (اختیاری، با `enable-https.sh`) | گواهی SSL رایگان Let's Encrypt |
| `ufw` (اختیاری) | دیوار آتش — از CMD گزینه ۱۲ |

> دیتابیس **SQLite** است و بسته‌ی جداگانه نمی‌خواهد: از `better-sqlite3` استفاده می‌کند و
> اگر نصب نشود، روی درایور داخلی `node:sqlite` کار می‌کند (بدون نیاز به build-essential).

---

## ۴) چه تنظیماتی اعمال می‌شود؟

| تنظیم | مقدار / مسیر |
|-------|---------------|
| کاربر سرویس | `erfanfix` (سیستمی، بدون شل و بدون ورود تعاملی) |
| مسیر نصب | `/opt/erfanfix` (با `APP_DIR=...` قابل تغییر) |
| پوشه‌ی داده | `/opt/erfanfix/data/erfanfix.db` |
| پوشه‌ی پشتیبان | `/opt/erfanfix/backups/` |
| فایل تنظیمات | `/opt/erfanfix/.env` با دسترسی `600` |
| یونیت systemd | `/etc/systemd/system/erfanfix.service` — `Restart=always`، اجرا پس از بوت، `NoNewPrivileges`، `ProtectSystem=full` |
| کانفیگ Nginx | `/etc/nginx/sites-available/erfanfix` (لینک در `sites-enabled`) |
| مسیر تأیید گواهی | `/var/www/html/.well-known/acme-challenge/` |
| سایت پیش‌فرض Nginx | حذف می‌شود تا تداخل نداشته باشد |
| دیوار آتش | اگر UFW فعال باشد، ۸۰ و ۴۴۳ باز می‌شوند (پورت ۳۰۰۰ باز **نمی‌شود**) |
| صحت Nginx | بعد از هر تغییر `nginx -t` اجرا و در صورت خطا گزارش می‌شود |

---

## ۵) تنظیمات `.env`

فایل `/opt/erfanfix/.env` (نمونه در `.env.example`):

```ini
PORT=3000
HOST=0.0.0.0
DB_FILE=./data/erfanfix.db
SESSION_TTL_HOURS=72
TRUST_PROXY=loopback

IPPANEL_API_KEY=
IPPANEL_FROM_NUMBER=+983000505
IPPANEL_BASE_URL=https://edge.ippanel.com/v1
IPPANEL_TIMEOUT_MS=15000
```

| متغیر | پیش‌فرض | توضیح |
|-------|---------|-------|
| `PORT` | `3000` | پورت داخلی سامانه (باید با `upstream` در Nginx یکی باشد) |
| `HOST` | `0.0.0.0` | آدرس شنود |
| `DB_FILE` | `./data/erfanfix.db` | مسیر دیتابیس (نسبی به پوشه‌ی پروژه یا مطلق) |
| `SESSION_TTL_HOURS` | `72` | مدت اعتبار ورود |
| `TRUST_PROXY` | `loopback` | اعتماد به `X-Forwarded-For` فقط از پروکسی محلی (Nginx) |
| `IPPANEL_API_KEY` | — | کلید دسترسی پنل پیامک |
| `IPPANEL_FROM_NUMBER` | `+983000505` | خط ارسال |
| `IPPANEL_BASE_URL` | `https://edge.ippanel.com/v1` | آدرس Edge API |
| `IPPANEL_TIMEOUT_MS` | `15000` | مهلت پاسخ پنل پیامک |

پس از هر تغییر: `sudo systemctl restart erfanfix`
(یا از CMD → گزینه ۹ → ری‌استارت).

---

## ۶) پنل خط فرمان (CMD)

همه‌ی تنظیمات سرور، بدون حفظ کردن دستور — یک منو:

```bash
sudo bash deploy/cmd.sh          # منوی تعاملی
```

| گزینه | کار |
|-------|-----|
| ۱ | **وضعیت کامل**: سرویس، نسخه‌ها، پورت، سلامت API، حجم و آمار دیتابیس، تراز آزمایشی، Nginx، SSL، کلید پیامک، پشتیبان‌ها |
| ۲ | آدرس‌ها و فهرست کاربران + هشدار رمزهای پیش‌فرض |
| ۳ | **ویرایش `.env`**: با `nano` یا تنظیم تک‌تک مقادیر (پورت، دیتابیس، نشست، پیامک) |
| ۴ | **پنل پیامک IPPanel**: تنظیم کلید و خط ارسال + **تست واقعی اعتبار** (`/credit`) |
| ۵ | **تنظیمات مجموعه**: نام، تلفن، آدرس، اینستاگرام، ایمیل، ساعات کاری، نرخ مالیات، پیش‌شماره فاکتور (در دیتابیس ⇒ در سایت و فاکتورها) |
| ۶ | **کاربران**: فهرست، افزودن، تغییر رمز، فعال/غیرفعال |
| ۷ | **دیتابیس**: پشتیبان‌گیری امن (`VACUUM INTO`)، بازیابی، بازنشانی با داده‌ی نمونه (با پشتیبان خودکار پیش از عمل) |
| ۸ | **Nginx**: نصب/به‌روزرسانی کانفیگ با دامنه، `nginx -t`، reload، فعال‌سازی HTTPS، لاگ خطاها |
| ۹ | **سرویس**: وضعیت، ری‌استارت، توقف، شروع، لاگ زنده |
| ۱۰ | **تغییر پورت** + هم‌گام‌سازی خودکار `upstream` در Nginx و تست سلامت |
| ۱۱ | **به‌روزرسانی نسخه** از گیت (`git pull` + `npm install` + restart، با پشتیبان) |
| ۱۲ | **دیوار آتش UFW**: باز کردن ۸۰/۴۴۳ و SSH |
| ۱۳ | اجرای آزمون‌ها (`npm run check` و `npm test`) |

اجرای غیرتعاملی (برای اسکریپت و cron):

```bash
bash deploy/cmd.sh status     # گزارش وضعیت
bash deploy/cmd.sh backup     # پشتیبان‌گیری از دیتابیس
bash deploy/cmd.sh login      # آدرس‌ها و کاربران
```

> نکته: کارهای سیستمی (سرویس، Nginx، `.env`، کاربران، بازنشانی) نیاز به `sudo` دارند؛
> مشاهده‌ی وضعیت و پشتیبان‌گیری با کاربر عادی هم کار می‌کند.

---

## ۷) Nginx و HTTPS

| فایل | کاربرد |
|------|--------|
| `deploy/nginx.conf` | نسخه‌ی **HTTP**: گزیپ، هدرهای امنیتی، مسیر ACME، `/api/` بدون کش، کش دارایی‌ها، محدودسازی نرخ فرم عمومی، بستن فایل‌های حساس، `noindex` روی پنل، upstream با keepalive |
| `deploy/nginx-ssl.conf` | نسخه‌ی **HTTPS**: ریدایرکت ۸۰→۴۴۳، HSTS، TLS 1.2/1.3، OCSP stapling |
| `deploy/enable-https.sh` | صدور گواهی + ساخت کانفیگ SSL + `nginx -t` + تمدید خودکار |

### فعال‌سازی HTTPS

```bash
sudo bash deploy/enable-https.sh erfanfix.ir admin@erfanfix.ir
# اختیاری: sudo bash deploy/enable-https.sh erfanfix.ir admin@erfanfix.ir www.erfanfix.ir
```

اسکریپت نسخه‌ی Nginx را تشخیص می‌دهد و دستور `http2` را درست می‌نویسد:

- Nginx ≥ 1.25.1 (مثل **Ubuntu 26.04**) → `listen 443 ssl;` + `http2 on;`
- Nginx قدیمی‌تر (Ubuntu 22.04: 1.18) → `listen 443 ssl http2;`

اگر `nginx -t` خطا بدهد، **کانفیگ HTTP قبلی برمی‌گردد** تا سایت از دسترس خارج نشود.

### دستورهای پرکاربرد

```bash
sudo nginx -t                        # تست تنظیمات
sudo systemctl reload nginx          # اعمال بدون قطع سرویس
sudo tail -f /var/log/nginx/erfanfix.error.log
sudo certbot renew --dry-run         # تست تمدید گواهی
curl -sI https://erfanfix.ir | grep -i strict-transport-security
```

---

## ۸) پشتیبان‌گیری و بازیابی

### از پنل CMD (توصیه‌شده)

```bash
sudo bash deploy/cmd.sh      # گزینه ۷ → ۱ (پشتیبان) یا ۲ (بازیابی)
```

پشتیبان با `VACUUM INTO` گرفته می‌شود (سازگار با WAL و بدون توقف سرویس) و
۱۴ نسخه‌ی آخر در `/opt/erfanfix/backups/` نگه داشته می‌شود.

### خودکار با cron

```bash
sudo crontab -e
```

```cron
# هر شب ۳:۱۵ بامداد
15 3 * * * cd /opt/erfanfix && bash deploy/cmd.sh backup >> /var/log/erfanfix-backup.log 2>&1
```

### بازیابی دستی

```bash
sudo systemctl stop erfanfix
sudo cp /opt/erfanfix/backups/erfanfix-20260101-031500.db /opt/erfanfix/data/erfanfix.db
sudo chown erfanfix:erfanfix /opt/erfanfix/data/erfanfix.db
sudo systemctl start erfanfix && curl -s localhost:3000/api/health
```

---

## ۹) به‌روزرسانی نسخه

از CMD → گزینه ۱۱ (خودش پشتیبان می‌گیرد) یا دستی:

```bash
cd /opt/erfanfix
sudo bash deploy/cmd.sh backup
sudo -u erfanfix git pull --ff-only
sudo -u erfanfix npm install --omit=dev
sudo systemctl restart erfanfix
curl -s localhost:3000/api/health
```

---

## ۱۰) عیب‌یابی

| نشانه | بررسی |
|-------|--------|
| صفحه سفید در پنل | کنسول مرورگر؛ `journalctl -u erfanfix -n 100` |
| `EADDRINUSE` | `ss -ltnp \| grep 3000` — پورت را با CMD گزینه ۱۰ عوض کنید |
| `502 Bad Gateway` | سرویس Node بالا نیست: `systemctl status erfanfix` |
| `403` روی فایل‌ها | مسیر `.well-known` یا مجوز فایل؛ `tail -f /var/log/nginx/erfanfix.error.log` |
| پیامک ارسال نمی‌شود | CMD → گزینه ۴ → تست اتصال؛ یا `.env` → `IPPANEL_API_KEY` |
| خطای دسترسی دیتابیس | `chown -R erfanfix:erfanfix /opt/erfanfix/data` |
| تاریخ‌ها اشتباه | `sudo timedatectl set-timezone Asia/Tehran` |
| `unknown directive "http2"` | Nginx قدیمی است؛ `enable-https.sh` را دوباره اجرا کنید (خودش نسخه را تشخیص می‌دهد) |
| فرم درخواست ۴۲۹ | محدودیت ضد اسپم؛ `rate` را در `limit_req_zone` تنظیم کنید |
| سرویس بعد از بوت بالا نمی‌آید | `systemctl is-enabled erfanfix` — باید `enabled` باشد |

بررسی سلامت کل استقرار پیش از تحویل:

```bash
cd /opt/erfanfix && npm run check    # ۷۲ بررسی آفلاین (اسکریپت‌ها، Nginx، پورت‌ها)
npm test                             # آزمون دودی API (سرور آزمایشی روی ۳۹۹۹)
```

---

## ۱۱) چک‌لیست امنیتی

- [ ] رمز همه‌ی کاربران پیش‌فرض تغییر کرده است (CMD → گزینه ۶)
- [ ] HTTPS فعال و ریدایرکت `http → https` برقرار است
- [ ] `chmod 600 /opt/erfanfix/.env` و مالکیت `erfanfix`
- [ ] پورت ۳۰۰۰ از بیرون در دسترس نیست (`ss -ltn` + UFW)
- [ ] `sudo nginx -t` بدون خطا؛ هدرهای `HSTS` و `X-Frame-Options` در پاسخ دامنه دیده می‌شوند
- [ ] `/robots.txt` مسیر `/admin.html` و `/api/` را می‌بندد
- [ ] پشتیبان شبانه فعال و **یک‌بار بازیابی آزمایش شده** است
- [ ] `data/` و `backups/` و `.env` در گیت نیستند
- [ ] `sudo certbot renew --dry-run` موفق است

---

**ساخته‌شده توسط [ARST — امیررضا صالحی](https://amirrezasalehi.ir/)**
