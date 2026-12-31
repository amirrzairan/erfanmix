# راهنمای استقرار روی سرور — عرفان فیکس

این سند استقرار کامل سامانه روی یک سرور **Ubuntu 22.04/24.04** (یا Debian 12) را گام‌به‌گام
توضیح می‌دهد. هدف: اجرای پایدار روی دامنه با HTTPS.

---

## ۱) پیش‌نیازها

- سرور با دسترسی `root` یا `sudo`
- دامنه‌ای که رکورد A آن به IP سرور اشاره کند (مثلاً `erfanfix.ir`)
- Node.js **20.6+** (اسکریپت نصب، نسخه‌ی 22 LTS را نصب می‌کند)

## ۲) نصب سریع (اسکریپت آماده)

فایل‌ها را در سرور قرار دهید (مثلاً `/opt/erfanfix`) و اجرا کنید:

```bash
sudo bash deploy/install.sh
```

اسکریپت این کارها را انجام می‌دهد:

1. نصب Node.js 22 در صورت نبود
2. ساخت کاربر سیستمی `erfanfix` (بدون شل)
3. کپی پروژه به `/opt/erfanfix` (اگر از جای دیگری اجرا می‌شود)
4. `npm install --omit=dev`
5. ساخت `.env` از نمونه (اگر نبود) و ساخت پوشه‌ی `data`
6. نصب یونیت systemd `erfanfix.service` و فعال‌سازی آن
7. نصب Nginx و کپی `deploy/nginx.conf`

پس از پایان:

```bash
systemctl status erfanfix
curl -s localhost:3000/api/health
```

## ۳) تنظیم دستی (اگر اسکریپت را اجرا نمی‌کنید)

```bash
sudo apt update && sudo apt install -y nginx
cd /opt/erfanfix
cp .env.example .env
nano .env                 # PORT, DB_FILE, IPPANEL_API_KEY, ...
npm install --omit=dev
npm start                 # تست اولیه
```

### سرویس systemd

```ini
# /etc/systemd/system/erfanfix.service
[Unit]
Description=ErfanFIX Manager
After=network.target

[Service]
Type=simple
User=erfanfix
WorkingDirectory=/opt/erfanfix
EnvironmentFile=/opt/erfanfix/.env
ExecStart=/usr/bin/node server.js
Restart=always
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now erfanfix
sudo journalctl -u erfanfix -f
```

### Nginx (پروکسی معکوس)

سه فایل آماده در پوشه‌ی `deploy/` وجود دارد:

| فایل | کاربرد |
|------|--------|
| `deploy/nginx.conf` | نسخه‌ی HTTP (پیش از نصب گواهی) — گزیپ، هدرهای امنیتی، کش دارایی‌ها، محدودسازی فرم عمومی، مسیر تأیید گواهی |
| `deploy/nginx-ssl.conf` | نسخه‌ی کامل HTTPS + ریدایرکت ۸۰→۴۴۳ + HSTS (پس از نصب گواهی) |
| `deploy/enable-https.sh` | صدور گواهی و فعال‌سازی خودکار HTTPS |

نصب نسخه‌ی HTTP:

```bash
sudo cp deploy/nginx.conf /etc/nginx/sites-available/erfanfix
sudo ln -sf /etc/nginx/sites-available/erfanfix /etc/nginx/sites-enabled/erfanfix
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
```

### HTTPS با Let's Encrypt (خودکار)

```bash
sudo bash deploy/enable-https.sh erfanfix.ir admin@erfanfix.ir
```

اسکریپت این کارها را انجام می‌دهد: نصب `certbot`، صدور گواهی با **webroot** (بدون قطع سرویس)،
ساخت `/etc/nginx/sites-available/erfanfix` از روی `nginx-ssl.conf` با دامنه‌ی شما،
`nginx -t` + reload و فعال‌سازی تمدید خودکار.

روش دستی معادل:

```bash
sudo apt install -y certbot
sudo mkdir -p /var/www/html/.well-known/acme-challenge
sudo certbot certonly --webroot -w /var/www/html -d erfanfix.ir -d www.erfanfix.ir
sudo sed -i 's/your-domain.ir/erfanfix.ir/g' deploy/nginx-ssl.conf
sudo cp deploy/nginx-ssl.conf /etc/nginx/sites-available/erfanfix
sudo nginx -t && sudo systemctl reload nginx
```

> **تست تنظیمات پیش از استقرار:** `npm run check` (بدون نیاز به سرور) سینتکس اسکریپت‌ها،
> توازن آکولادها، پورت `upstream`، وجود گواهی/HSTS و مسیرهای کلیدی Nginx را بررسی می‌کند.
> روی سرور همیشه `sudo nginx -t` را قبل از reload اجرا کنید.

## ۴) تنظیمات پس از استقرار

1. ورود با `admin/admin` و **تغییر فوری رمز** (پنل → کاربران)
2. پنل → تنظیمات: نام مجموعه، تلفن، آدرس، اینستاگرام، نرخ مالیات، پیش‌شماره فاکتور
3. پنل → پنل پیامک: وارد کردن کد پترن هر رویداد + تست `/credit`
4. ساخت کاربران واقعی با نقش‌های مناسب و حذف/غیرفعال‌سازی کاربران نمونه
5. در صورت نیاز: `npm run reset` برای پاک‌سازی داده‌های نمونه
   (پیش از آن از `data/erfanfix.db` نسخه‌ی پشتیبان بگیرید)

## ۵) پشتیبان‌گیری خودکار

```bash
sudo mkdir -p /var/backups/erfanfix
sudo crontab -e
```

```cron
# هر شب ساعت ۲ بامداد
0 2 * * * cp /opt/erfanfix/data/erfanfix.db /var/backups/erfanfix/erfanfix-$(date +\%F).db
# نگه‌داشتن ۱۴ نسخه‌ی آخر
30 2 * * * ls -1t /var/backups/erfanfix/*.db | tail -n +15 | xargs -r rm --
```

بازیابی:

```bash
sudo systemctl stop erfanfix
sudo cp /var/backups/erfanfix/erfanfix-2026-01-01.db /opt/erfanfix/data/erfanfix.db
sudo chown erfanfix:erfanfix /opt/erfanfix/data/erfanfix.db
sudo systemctl start erfanfix
```

## ۶) به‌روزرسانی نسخه

```bash
cd /opt/erfanfix
sudo -u erfanfix git pull
sudo -u erfanfix npm install --omit=dev
sudo systemctl restart erfanfix
```

## ۷) رفع اشکال

| نشانه | بررسی |
|-------|--------|
| صفحه‌ی سفید در پنل | کنسول مرورگر و `journalctl -u erfanfix -n 100` |
| `EADDRINUSE` | پورت اشغال است: `ss -ltnp \| grep 3000` یا `PORT` را عوض کنید |
| `502 Bad Gateway` در Nginx | سرویس Node بالا نیست: `systemctl status erfanfix` |
| پیامک ارسال نمی‌شود | `.env` → `IPPANEL_API_KEY`، سپس کنسول آزمون `/credit` |
| خطای دسترسی به دیتابیس | مالکیت پوشه: `chown -R erfanfix:erfanfix /opt/erfanfix/data` |
| `nginx -t` خطای `unknown directive "http2"` | نسخه‌ی Nginx قدیمی است؛ در `nginx-ssl.conf` از `listen 443 ssl http2;` استفاده کنید |
| پنل بدون Nginx باز می‌شود ولی با دامنه نه | `systemctl status nginx` و `tail -f /var/log/nginx/erfanfix.error.log` |
| فرم درخواست با خطای ۴۲۹ | محدودیت ضد اسپم فعال شده؛ `rate` را در `limit_req_zone` تنظیم کنید |
| تاریخ‌ها درست نیست | ساعت سرور: `timedatectl set-timezone Asia/Tehran` |

## ۸) چک‌لیست امنیتی

- [ ] رمز همه‌ی کاربران پیش‌فرض تغییر کرده است
- [ ] HTTPS فعال و ریدایرکت `http → https` برقرار است
- [ ] فایل `.env` فقط برای کاربر سرویس قابل خواندن است (`chmod 600`)
- [ ] پورت ۳۰۰۰ از بیرون قابل دسترسی نیست (فقط Nginx)
- [ ] `sudo nginx -t` بدون خطا و هدرهای امنیتی (HSTS, X-Frame-Options) در پاسخ دامنه دیده می‌شود
- [ ] `/robots.txt` مسیر `/admin.html` را بسته است
- [ ] پشتیبان‌گیری خودکار فعال و یک‌بار بازیابی آزمایش شده است
- [ ] `data/` و `backups/` در گیت نیستند

---

**ساخته‌شده توسط [ARST — امیررضا صالحی](https://amirrezasalehi.ir/)**
