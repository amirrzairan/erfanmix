'use strict';
/**
 * scripts/dom-smoke.js — آزمون دودی رابط کاربری پنل با jsdom
 * (فقط برای توسعه: npm install --no-save jsdom && node scripts/dom-smoke.js)
 * تمام مسیرهای پنل را باز می‌کند و خطاهای اجرایی جاوااسکریپت را گزارش می‌کند.
 */
const { JSDOM, VirtualConsole } = require('jsdom');

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const ROUTES = ['dashboard', 'repairs', 'customers', 'parts', 'purchases', 'sales', 'payments',
  'suppliers', 'requests', 'accounting', 'reports', 'expenses', 'payroll', 'sms', 'users', 'settings'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const loginRes = await fetch(BASE + '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'admin' })
  });
  const login = await loginRes.json();
  if (!login.ok) throw new Error('ورود ناموفق: ' + JSON.stringify(login));

  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (e) => errors.push('jsdomError: ' + e.message));
  virtualConsole.on('error', (...args) => errors.push('console.error: ' + args.join(' ')));

  const html = await (await fetch(BASE + '/admin.html')).text();
  const dom = new JSDOM(html, {
    url: BASE + '/admin.html',
    runScripts: 'dangerously',
    resources: 'usable',
    pretendToBeVisual: true,
    virtualConsole,
    beforeParse(window) {
      window.fetch = (input, init) => {
        const url = typeof input === 'string' && input.startsWith('/') ? BASE + input : input;
        return fetch(url, init);
      };
      window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
      window.navigator.clipboard = { writeText: async () => {} };
      window.print = () => {};
      window.scrollTo = () => {};
      window.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
      try { window.localStorage.setItem('erfanfix-token', login.token); } catch (e) { /* ignore */ }
    }
  });

  const { window } = dom;
  await sleep(1800);
  const report = [];
  for (const route of ROUTES) {
    window.location.hash = '#/' + route;
    await sleep(750);
    const view = window.document.querySelector('#view');
    const text = (view ? view.textContent : '').replace(/\s+/g, ' ').trim();
    const spinner = /در حال بارگذاری/.test(text);
    const errorBlock = /خطا در بارگذاری/.test(text);
    report.push({ route, len: text.length, empty: text.length < 30, spinner, errorBlock });
  }

  /* آزمون تب‌های داخلی */
  const tabChecks = [];
  for (const [route, expects] of [['accounting', 3], ['reports', 8], ['payroll', 2], ['sms', 4]]) {
    window.location.hash = '#/' + route;
    await sleep(500);
    const tabs = window.document.querySelectorAll('.tab');
    tabChecks.push({ route, tabs: tabs.length, expected: expects });
    for (let i = 0; i < tabs.length; i += 1) {
      const t = window.document.querySelectorAll('.tab')[i];
      t.click();
      await sleep(450);
      const body = window.document.querySelector('#view').textContent;
      if (/خطا در بارگذاری|undefined|\[object Object\]|NaN/.test(body)) {
        errors.push(`تب ${route}#${i} محتوای مشکل‌دار دارد`);
      }
    }
  }

  /* آزمون فرم پذیرش جدید */
  window.location.hash = '#/repairs';
  await sleep(700);
  const newBtn = window.document.querySelector('#newRepairBtn');
  if (newBtn) {
    newBtn.click();
    await sleep(700);
    if (!window.document.querySelector('.modal-backdrop')) errors.push('فرم پذیرش جدید باز نشد');
    else {
      const cancel = window.document.querySelector('.modal [data-close]');
      if (cancel) cancel.click();
      await sleep(250);
    }
  }

  /* آزمون تعاملی: باز کردن پرونده‌ی یک تعمیر */
  window.location.hash = '#/repairs';
  await sleep(800);
  const openBtn = window.document.querySelector('[data-open]');
  let detailOk = false;
  let detailText = '';
  if (openBtn) {
    openBtn.click();
    await sleep(900);
    const backdrop = window.document.querySelector('.modal-backdrop');
    detailOk = !!backdrop;
    detailText = backdrop ? backdrop.textContent.replace(/\s+/g, ' ').trim().slice(0, 160) : '';
  }

  console.log('\n=== گزارش آزمون DOM پنل ===');
  report.forEach((r) => {
    const flag = r.errorBlock ? '✘ خطا' : r.spinner ? '… در انتظار' : r.empty ? '⚠ خالی' : '✔';
    console.log(`${flag}  ${r.route.padEnd(12)} طول متن: ${String(r.len).padStart(5)}`);
  });
  console.log('\nتب‌ها:');
  tabChecks.forEach((t) => console.log(`   ${t.route}: ${t.tabs} تب (انتظار ${t.expected}) ${t.tabs === t.expected ? '✔' : '⚠'}`));
  console.log('\nمودال پرونده تعمیر:', detailOk ? '✔ باز شد' : '✘ باز نشد');
  if (detailText) console.log('   ', detailText);
  if (errors.length) {
    console.log('\nخطاهای جاوااسکریپت:');
    Array.from(new Set(errors)).slice(0, 25).forEach((e) => console.log(' -', e.slice(0, 400)));
  } else {
    console.log('\nهیچ خطای جاوااسکریپتی ثبت نشد ✔');
  }
  dom.window.close();
  const failed = report.filter((r) => r.errorBlock || r.empty).length;
  process.exit(failed || errors.length ? 1 : 0);
})().catch((err) => { console.error('آزمون شکست خورد:', err); process.exit(1); });
