'use strict';
/**
 * scripts/db-test.js — آزمون پایگاه داده (بدون نیاز به سرور)
 *
 *   npm run test:db
 *
 * چه چیزی را بررسی می‌کند؟
 *   ۱) ساخت داده‌های نمونه روی دیتابیس خالی (seed)
 *   ۲) یکتایی کدهای کالا و مشتری — حتی وقتی ساعت سیستم ثابت است
 *      (این همان اشکالی بود که در CI رخ داد: تولید کد بر پایه‌ی Date.now()
 *       در حلقه‌ی سریع، کد تکراری می‌ساخت و UNIQUE constraint failed می‌داد)
 *   ۳) تکرارپذیر بودن seed (اجرای دوباره چیزی را خراب یا تکراری نمی‌کند)
 *   ۴) تراز بودن اسناد حسابداری
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP_DB = path.join(os.tmpdir(), 'erfanfix-dbtest-' + process.pid + '.db');
process.env.DB_FILE = TMP_DB;

let pass = 0;
let fail = 0;
const ok = (name, extra) => { pass += 1; console.log(`\u001b[32m✔\u001b[0m ${name}${extra ? ' \u001b[2m' + extra + '\u001b[0m' : ''}`); };
const bad = (name, why) => { fail += 1; console.log(`\u001b[31m✘\u001b[0m ${name} \u001b[2m${why}\u001b[0m`); };
const check = (name, cond, extra) => (cond ? ok(name, extra) : bad(name, extra || 'شرط برقرار نشد'));

function cleanup() {
  ['', '-wal', '-shm'].forEach((sfx) => {
    try { fs.unlinkSync(TMP_DB + sfx); } catch (e) { /* نبود فایل */ }
  });
}

cleanup();
const store = require('../db');

try {
  /* ---------- ۱) داده‌های نمونه ---------- */
  const t0 = Date.now();
  store.seedIfEmpty();
  const ms = Date.now() - t0;
  const counts = {
    customers: store.db.get('SELECT COUNT(*) n FROM customers').n,
    parts: store.db.get('SELECT COUNT(*) n FROM parts').n,
    repairs: store.db.get('SELECT COUNT(*) n FROM repairs').n,
    invoices: store.db.get('SELECT COUNT(*) n FROM invoices').n,
    entries: store.db.get('SELECT COUNT(*) n FROM entries').n
  };
  check('ساخت داده‌های نمونه', counts.customers > 0 && counts.parts > 0 && counts.repairs > 0,
    `مشتری ${counts.customers} · کالا ${counts.parts} · تعمیر ${counts.repairs} · فاکتور ${counts.invoices} · سند ${counts.entries} (${ms}ms)`);
  ok('درایور دیتابیس', store.db.driver);

  /* ---------- ۲) یکتایی کدها ---------- */
  const partCodes = store.db.all('SELECT code FROM parts').map((r) => r.code);
  check('کد کالاها یکتاست', partCodes.length === new Set(partCodes).size,
    `${partCodes.length} کالا، ${new Set(partCodes).size} کد یکتا`);
  const custCodes = store.db.all('SELECT code FROM customers').map((r) => r.code);
  check('کد مشتری‌ها یکتاست', custCodes.length === new Set(custCodes).size,
    `${custCodes.length} مشتری، ${new Set(custCodes).size} کد یکتا`);

  /* ---------- ۳) ساعت ثابت: تولید سریع کدها نباید تکراری بسازد ----------
     (شبیه‌سازی CI: درایور سریع، چند درج در یک میلی‌ثانیه)                */
  const realNow = Date.now;
  Date.now = () => 1767225600000; // زمان ثابت
  let frozenFail = '';
  const frozen = [];
  try {
    for (let i = 0; i < 15; i += 1) {
      const p = store.savePart({ name: 'کالای آزمون ' + i, purchase_price: 1000, sale_price: 2000, min_stock: 1 });
      frozen.push(p.code);
    }
  } catch (e) {
    frozenFail = e.message;
  }
  Date.now = realNow;
  if (frozenFail) bad('درج ۱۵ کالا با ساعت ثابت', frozenFail);
  else check('درج ۱۵ کالا با ساعت ثابت (بدون خطای UNIQUE)',
    frozen.length === 15 && new Set(frozen).size === 15,
    `${frozen.length} کالا، ${new Set(frozen).size} کد یکتا`);

  const realNow2 = Date.now;
  Date.now = () => 1767225600000;
  let custFail = '';
  const frozenCust = [];
  try {
    for (let i = 0; i < 8; i += 1) {
      const c = store.saveCustomer({ full_name: 'مشتری آزمون ' + i, phone: '0912000000' + i });
      frozenCust.push(c.code);
    }
  } catch (e) { custFail = e.message; }
  Date.now = realNow2;
  if (custFail) bad('درج ۸ مشتری با ساعت ثابت', custFail);
  else check('درج ۸ مشتری با ساعت ثابت', frozenCust.length === 8 && new Set(frozenCust).size === 8,
    `${frozenCust.length} مشتری، ${new Set(frozenCust).size} کد یکتا`);

  /* ---------- ۴) کد پرونده و درخواست ---------- */
  const repCodes = new Set();
  for (let i = 0; i < 6; i += 1) {
    const rep = store.createRepair({
      customer_id: store.db.get('SELECT id FROM customers LIMIT 1').id,
      device_type: 'باند اکتیو', brand: 'آزمون', problem: 'آزمون یکتایی کد'
    });
    repCodes.add(rep.code);
  }
  check('کد رهگیری تعمیرات یکتاست', repCodes.size === 6, `${repCodes.size} کد از ۶ پرونده`);

  const reqCodes = new Set();
  for (let i = 0; i < 5; i += 1) {
    const rq = store.createRequest({ name: 'آزمون', phone: '09120000000', device_type: 'باند اکتیو', problem: 'تست یکتایی' });
    reqCodes.add(rq.code);
  }
  check('کد درخواست آنلاین یکتاست', reqCodes.size === 5, `${reqCodes.size} کد از ۵ درخواست`);

  /* ---------- ۵) تکرارپذیری seed ---------- */
  const before = store.db.get('SELECT COUNT(*) n FROM parts').n;
  store.seedIfEmpty();
  const after = store.db.get('SELECT COUNT(*) n FROM parts').n;
  check('اجرای دوباره‌ی seed چیزی اضافه نمی‌کند', before === after, `${before} → ${after} کالا`);

  /* ---------- ۶) تراز اسناد ---------- */
  const tb = store.trialBalance();
  check('اسناد حسابداری تراز است', tb.balanced === true,
    `بدهکار ${tb.totals.debit} = بستانکار ${tb.totals.credit}`);

  const bs = store.balanceSheet();
  check('ترازنامه متوازن است', bs.balanced === true, `اختلاف ${bs.diff}`);
} catch (err) {
  bad('اجرای آزمون', err.message);
  console.error(err);
} finally {
  try { store.db.close(); } catch (e) { /* ignore */ }
  cleanup();
}

console.log(`\n──────── نتیجه: \u001b[32m${pass} موفق\u001b[0m${fail ? `, \u001b[31m${fail} ناموفق\u001b[0m` : ''} ────────\n`);
process.exit(fail ? 1 : 0);
