'use strict';
/**
 * scripts/smoke-test.js — آزمون دودی سرتاسری API
 *
 *   npm test                 ← سرور آزمایشی خودکار روی پورت ۳۹۹۹ بالا می‌آید
 *   BASE_URL=http://host npm test  ← آزمون روی سرور در حال اجرا
 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const EXTERNAL = process.env.BASE_URL || null;
const PORT = Number(process.env.TEST_PORT || 3999);
const BASE = EXTERNAL ? EXTERNAL.replace(/\/$/, '') : `http://127.0.0.1:${PORT}`;
const TEST_DB = path.join(ROOT, 'data', 'smoke-test.db');

let pass = 0;
let fail = 0;
const failures = [];

function ok(name, extra) {
  pass += 1;
  console.log(`\u001b[32m✔\u001b[0m ${name}${extra ? ' \u001b[2m' + extra + '\u001b[0m' : ''}`);
}
function bad(name, why) {
  fail += 1;
  failures.push(name + ' — ' + why);
  console.log(`\u001b[31m✘\u001b[0m ${name} \u001b[2m${why}\u001b[0m`);
}

async function req(method, url, body, token) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = 'Bearer ' + token;
  const res = await fetch(BASE + url, {
    method, headers, body: body ? JSON.stringify(body) : undefined
  });
  let json = null;
  const text = await res.text();
  try { json = JSON.parse(text); } catch (e) { json = { raw: text.slice(0, 200) }; }
  return { status: res.status, json };
}

async function check(name, method, url, body, token, validate, expectStatus) {
  try {
    const r = await req(method, url, body, token);
    const statusOk = expectStatus ? r.status === expectStatus : (r.status >= 200 && r.status < 300);
    const isOk = statusOk && (!validate || validate(r.json, r));
    if (isOk) ok(name, `${method} ${url} → ${r.status}`);
    else bad(name, `${method} ${url} → ${r.status} ${JSON.stringify(r.json).slice(0, 160)}`);
    return r.json;
  } catch (err) {
    bad(name, err.message);
    return null;
  }
}

async function waitForServer(tries = 60) {
  for (let i = 0; i < tries; i += 1) {
    try {
      const r = await fetch(BASE + '/api/health');
      if (r.ok) return true;
    } catch (e) { /* در انتظار */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

(async () => {
  let child = null;

  if (!EXTERNAL) {
    console.log('\u001b[2mآماده‌سازی سرور آزمایشی…\u001b[0m');
    for (const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) {
      try { fs.unlinkSync(f); } catch (e) { /* نبود فایل */ }
    }
    child = spawn(process.execPath, ['server.js'], {
      cwd: ROOT,
      env: Object.assign({}, process.env, {
        PORT: String(PORT), HOST: '127.0.0.1', DB_FILE: TEST_DB, IPPANEL_API_KEY: ''
      }),
      stdio: ['ignore', 'ignore', 'ignore']
    });
  }

  const up = await waitForServer();
  if (!up) {
    console.error('\u001b[31mسرور بالا نیامد.\u001b[0m');
    if (child) child.kill('SIGKILL');
    process.exit(1);
  }

  console.log(`\n=== آزمون دودی عرفان فیکس (${BASE}) ===\n`);

  /* ---------- عمومی ---------- */
  await check('سلامت سرویس', 'GET', '/api/health', null, null, (j) => j.ok === true);
  const site = await check('اطلاعات سایت', 'GET', '/api/public/site', null, null, (j) => j.ok && j.settings);
  await check('درخواست آنلاین', 'POST', '/api/public/requests', {
    name: 'آزمون خودکار', phone: '09120000000', device_type: 'باند اکتیو', problem: 'تست سامانه'
  }, null, (j) => j.ok && j.request && /^REQ-/.test(j.request.code || ''));

  /* ---------- احراز هویت ---------- */
  const login = await check('ورود مدیر', 'POST', '/api/auth/login',
    { username: 'admin', password: 'admin' }, null, (j) => j.ok && !!j.token);
  const token = login && login.token;
  if (!token) {
    console.error('\nورود ناموفق؛ آزمون متوقف شد.');
    if (child) child.kill('SIGKILL');
    process.exit(1);
  }
  await check('کاربر جاری', 'GET', '/api/auth/me', null, token, (j) => j.ok && j.user.username === 'admin');
  await check('رد رمز اشتباه', 'POST', '/api/auth/login', { username: 'admin', password: 'bad' }, null,
    (j) => j.ok === false, 401);
  await check('رد دسترسی بدون توکن', 'GET', '/api/customers', null, null, (j) => j.ok === false, 401);

  /* ---------- داده‌های پایه ---------- */
  const customers = await check('فهرست مشتریان', 'GET', '/api/customers', null, token, (j) => j.ok && j.customers.length > 0);
  await check('فهرست تأمین‌کنندگان', 'GET', '/api/suppliers', null, token, (j) => j.ok);
  await check('فهرست قطعات', 'GET', '/api/parts', null, token, (j) => j.ok && j.parts.length > 0);
  const meta = await check('متادیتای تعمیرات', 'GET', '/api/repairs/meta', null, token, (j) => j.ok && j.statuses);
  const repairs = await check('فهرست تعمیرات', 'GET', '/api/repairs', null, token, (j) => j.ok && j.repairs.length > 0);

  /* ---------- چرخه‌ی کامل یک تعمیر ---------- */
  const customerId = customers && customers.customers[0] && customers.customers[0].id;
  const created = await check('ایجاد پرونده تعمیر', 'POST', '/api/repairs', {
    customer_id: customerId, device_type: 'باند اکتیو', brand: 'تست', model: 'SMK-1',
    problem: 'آزمون خودکار سامانه', priority: 'normal', labor_fee: 500000
  }, token, (j) => j.ok && j.repair && /^TRK-/.test(j.repair.code || ''));
  const repair = created && created.repair;

  if (repair) {
    await check('پیگیری عمومی با کد', 'GET', '/api/public/tracking/' + repair.code, null, null,
      (j) => j.ok && j.tracking.code === repair.code);
    await check('تغییر وضعیت', 'POST', `/api/repairs/${repair.id}/status`, { status: 'repairing' }, token,
      (j) => j.ok && j.repair.status === 'repairing');
    const part = (await req('GET', '/api/parts', null, token)).json.parts[0];
    const before = part.stock;
    await check('افزودن قطعه به پرونده', 'POST', `/api/repairs/${repair.id}/parts`,
      { part_id: part.id, qty: 2 }, token, (j) => j.ok);
    const after = (await req('GET', `/api/parts/${part.id}`, null, token)).json.part;
    if (after && after.stock === before - 2) ok('کاهش خودکار موجودی انبار', `${before} → ${after.stock}`);
    else bad('کاهش خودکار موجودی انبار', `انتظار ${before - 2}، دریافت ${after && after.stock}`);

    await check('تحویل دستگاه و صدور فاکتور', 'POST', `/api/repairs/${repair.id}/deliver`,
      { discount: 0, tax_rate: 9 }, token, (j) => j.ok && j.invoice && !!j.invoice.no);
    await check('ثبت پرداخت', 'POST', '/api/payments', {
      invoice_id: null, amount: 100000, method: 'cash', description: 'آزمون خودکار'
    }, token, (j) => j.ok);
  }

  /* ---------- حسابداری و گزارش‌ها ---------- */
  const trial = await check('تراز آزمایشی', 'GET', '/api/reports/trial-balance', null, token,
    (j) => j.ok && j.balanced === true);
  if (trial) ok('سندها تراز هستند', `بدهکار ${trial.totals.debit} = بستانکار ${trial.totals.credit}`);
  const bs = await check('ترازنامه', 'GET', '/api/reports/balance-sheet', null, token, (j) => j.ok && j.balanced);
  if (bs) ok('ترازنامه متوازن است', `اقلام دارایی ${bs.assets.length}`);
  await check('سود و زیان', 'GET', '/api/reports/income-statement', null, token, (j) => j.ok && typeof j.netProfit === 'number');
  await check('دفتر روزنامه', 'GET', '/api/journal?limit=5', null, token, (j) => j.ok && j.entries.length > 0);
  await check('دفتر معین', 'GET', '/api/reports/ledger?account_code=1010', null, token, (j) => j.ok && j.account);
  await check('کدینگ حساب‌ها', 'GET', '/api/accounts', null, token, (j) => j.ok && j.accounts.length >= 30);
  await check('داشبورد', 'GET', '/api/reports/dashboard', null, token, (j) => j.ok && j.dashboard);
  await check('گزارش انبار', 'GET', '/api/reports/inventory', null, token, (j) => j.ok);
  await check('گزارش تعمیرات', 'GET', '/api/reports/repairs', null, token, (j) => j.ok);
  await check('مانده مشتریان', 'GET', '/api/reports/customers-balance', null, token, (j) => j.ok);
  await check('مانده تأمین‌کنندگان', 'GET', '/api/reports/suppliers-balance', null, token, (j) => j.ok);
  await check('گردش انبار', 'GET', '/api/reports/stock-movements', null, token, (j) => j.ok);

  /* ---------- بخش‌های دیگر ---------- */
  await check('فاکتورها', 'GET', '/api/invoices', null, token, (j) => j.ok);
  await check('پرداخت‌ها', 'GET', '/api/payments', null, token, (j) => j.ok);
  await check('خریدها', 'GET', '/api/purchases', null, token, (j) => j.ok);
  await check('هزینه‌ها', 'GET', '/api/expenses', null, token, (j) => j.ok);
  await check('پرسنل', 'GET', '/api/payroll/personnel', null, token, (j) => j.ok);
  await check('فیش‌های حقوقی', 'GET', '/api/payroll/payslips', null, token, (j) => j.ok);
  await check('وضعیت پیامک', 'GET', '/api/sms/status', null, token, (j) => j.ok && j.status);
  await check('الگوهای پیامک (۱۰ رویداد)', 'GET', '/api/sms/patterns', null, token,
    (j) => j.ok && j.patterns.length === 10);
  await check('لاگ پیامک', 'GET', '/api/sms/log', null, token, (j) => j.ok);
  await check('ارسال پیامک بدون کلید (نباید خطا دهد)', 'POST', '/api/sms/send',
    { mode: 'event', event: 'delivered', phone: '09120000000' }, token, (j) => j.ok);
  await check('درخواست‌های آنلاین', 'GET', '/api/requests', null, token, (j) => j.ok);
  await check('تنظیمات', 'GET', '/api/settings', null, token, (j) => j.ok && j.settings);
  await check('کاربران', 'GET', '/api/users', null, token, (j) => j.ok && j.users.length >= 4);

  /* ---------- صفحات ایستا ---------- */
  for (const page of ['/', '/blog', '/admin.html', '/site.js', '/app.js', '/v-ops.js', '/v-acc.js',
    '/v-sms.js', '/blog.js', '/blog-data.js', '/assets/base.css', '/assets/admin.css', '/assets/site.css',
    '/assets/logo.svg', '/assets/logo.png', '/uploads/hero.jpg', '/robots.txt']) {
    const r2 = await fetch(BASE + page);
    if (r2.ok) ok('صفحه/فایل ' + page, r2.status);
    else bad('صفحه/فایل ' + page, String(r2.status));
  }

  /* ---------- خلاصه ---------- */
  console.log(`\n──────── نتیجه: \u001b[32m${pass} موفق\u001b[0m${fail ? `, \u001b[31m${fail} ناموفق\u001b[0m` : ''} ────────\n`);
  if (fail) failures.forEach((f) => console.log(' • ' + f));

  if (child) {
    child.kill('SIGKILL');
    await new Promise((r) => setTimeout(r, 300));
    for (const f of [TEST_DB, TEST_DB + '-wal', TEST_DB + '-shm']) {
      try { fs.unlinkSync(f); } catch (e) { /* ignore */ }
    }
  }
  process.exit(fail ? 1 : 0);
})().catch((err) => {
  console.error('خطای غیرمنتظره در آزمون:', err);
  process.exit(1);
});
