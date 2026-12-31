'use strict';
/**
 * server.js — سرور Express 5 و تمام APIهای سامانه مدیریت عرفان فیکس
 */

require('./lib/env'); // بارگذاری .env پیش از خواندن متغیرها
const path = require('path');
const fs = require('fs');
const express = require('express');
const J = require('./lib/jalali');
const store = require('./db');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const UPLOAD_DIR = path.join(PUBLIC_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

app.disable('x-powered-by');
// پشت Nginx: IP واقعی کاربر از X-Forwarded-For خوانده می‌شود
// (پیش‌فرض فقط به پروکسی محلی اعتماد می‌شود تا هدر جعلی از اینترنت پذیرفته نشود)
app.set('trust proxy', process.env.TRUST_PROXY || 'loopback');
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

/* ------------------------------------------------------------------ *
 *  ابزارهای پاسخ و خطا
 * ------------------------------------------------------------------ */

const ok = (res, data) => res.json(Object.assign({ ok: true }, data));
const fail = (res, status, message, extra = {}) =>
  res.status(status).json(Object.assign({ ok: false, error: message }, extra));

/** پوشش‌دهنده‌ی هندلرها برای گرفتن خطاهای منطقی */
const h = (fn) => (req, res) => {
  try { fn(req, res); } catch (err) {
    const status = /یافت نشد|نامعتبر|لازم است|قبلاً|بیشتر است|کافی نیست|تراز نیست|مجاز نیست/.test(err.message) ? 400 : 500;
    if (status === 500) console.error('[api]', req.method, req.originalUrl, err);
    fail(res, status, err.message || 'خطای سرور');
  }
};

const toISO = (value, fallback = null) => {
  if (!value) return fallback;
  const d = J.parseJalali(value) || new Date(value);
  if (!d || isNaN(d.getTime())) return fallback;
  d.setHours(12, 0, 0, 0);
  return d.toISOString();
};

const range = (req) => ({
  from: toISO(req.query.from || req.query.start),
  to: toISO(req.query.to || req.query.end)
});

/* ------------------------------------------------------------------ *
 *  احراز هویت و دسترسی
 * ------------------------------------------------------------------ */

function tokenFrom(req) {
  const header = req.headers.authorization || '';
  if (header.toLowerCase().startsWith('bearer ')) return header.slice(7).trim();
  return req.headers['x-token'] || req.query.token || null;
}

function auth(req, res, next) {
  const user = store.sessionUser(tokenFrom(req));
  if (!user) return fail(res, 401, 'نشست معتبر نیست؛ لطفاً دوباره وارد شوید');
  req.user = user;
  return next();
}

const allow = (permission) => (req, res, next) => {
  if (!store.can(req.user, permission)) {
    return fail(res, 403, 'برای این بخش دسترسی ندارید');
  }
  return next();
};

/* ------------------------------------------------------------------ *
 *  سلامت و ورود
 * ------------------------------------------------------------------ */

app.get('/api/health', (req, res) => ok(res, {
  status: 'up',
  driver: store.db.driver,
  time: new Date().toISOString(),
  jalali: J.formatJalali(new Date()),
  sms_configured: store.smsClient.isConfigured(),
  version: require('./package.json').version
}));

app.post('/api/auth/login', h((req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) return fail(res, 400, 'نام کاربری و رمز عبور لازم است');
  const user = store.verifyLogin(username, password);
  if (!user) return fail(res, 401, 'نام کاربری یا رمز عبور اشتباه است');
  const session = store.createSession(user, req.ip, req.headers['user-agent']);
  return ok(res, {
    token: session.token,
    expires_at: session.expires_at,
    user: {
      id: user.id, username: user.username, full_name: user.full_name,
      role: user.role, role_label: store.ROLE_LABEL[user.role]
    },
    permissions: store.ROLE_PERMISSIONS[user.role] || []
  });
}));

app.post('/api/auth/logout', auth, h((req, res) => {
  store.destroySession(tokenFrom(req));
  return ok(res, { message: 'خروج انجام شد' });
}));

app.get('/api/auth/me', auth, h((req, res) => ok(res, {
  user: req.user,
  role_label: store.ROLE_LABEL[req.user.role],
  permissions: store.ROLE_PERMISSIONS[req.user.role] || []
})));

/* ------------------------------------------------------------------ *
 *  کاربران
 * ------------------------------------------------------------------ */

app.get('/api/users', auth, allow('users'), h((req, res) => ok(res, {
  users: store.listUsers(),
  roles: store.ROLE_LABEL
})));

app.post('/api/users', auth, allow('users'), h((req, res) => ok(res, { user: store.saveUser(req.body || {}) })));

app.put('/api/users/:id', auth, allow('users'), h((req, res) => {
  const data = Object.assign({}, req.body, { id: Number(req.params.id) });
  return ok(res, { user: store.saveUser(data) });
}));

/* ------------------------------------------------------------------ *
 *  مشتریان و تأمین‌کنندگان
 * ------------------------------------------------------------------ */

app.get('/api/customers', auth, allow('customers'), h((req, res) =>
  ok(res, { customers: store.listCustomers({ q: req.query.q || '' }) })));

app.get('/api/customers/:id', auth, allow('customers'), h((req, res) => {
  const customer = store.getCustomer(Number(req.params.id));
  if (!customer) return fail(res, 404, 'مشتری یافت نشد');
  return ok(res, { customer });
}));

app.post('/api/customers', auth, allow('customers'), h((req, res) =>
  ok(res, { customer: store.saveCustomer(req.body || {}) })));

app.put('/api/customers/:id', auth, allow('customers'), h((req, res) =>
  ok(res, { customer: store.saveCustomer(Object.assign({}, req.body, { id: Number(req.params.id) })) })));

app.get('/api/suppliers', auth, allow('suppliers'), h((req, res) =>
  ok(res, { suppliers: store.listSuppliers({ q: req.query.q || '' }) })));

app.post('/api/suppliers', auth, allow('suppliers'), h((req, res) =>
  ok(res, { supplier: store.saveSupplier(req.body || {}) })));

app.put('/api/suppliers/:id', auth, allow('suppliers'), h((req, res) =>
  ok(res, { supplier: store.saveSupplier(Object.assign({}, req.body, { id: Number(req.params.id) })) })));

/* ------------------------------------------------------------------ *
 *  انبار
 * ------------------------------------------------------------------ */

app.get('/api/parts', auth, allow('parts'), h((req, res) => ok(res, {
  parts: store.listParts({ q: req.query.q || '', low: req.query.low === '1' || req.query.low === 'true' }),
  suppliers: store.listSuppliers({})
})));

app.post('/api/parts', auth, allow('parts'), h((req, res) => ok(res, { part: store.savePart(req.body || {}) })));

app.put('/api/parts/:id', auth, allow('parts'), h((req, res) =>
  ok(res, { part: store.savePart(Object.assign({}, req.body, { id: Number(req.params.id) })) })));

app.post('/api/parts/:id/adjust', auth, allow('parts'), h((req, res) => {
  const { qty, note } = req.body || {};
  const stock = store.adjustStock(Number(req.params.id), Number(qty), note);
  return ok(res, { stock });
}));

app.get('/api/parts/movements', auth, allow('parts'), h((req, res) => {
  const { from, to } = range(req);
  return ok(res, {
    moves: store.stockMovements({
      part_id: req.query.part_id ? Number(req.query.part_id) : null,
      from, to, limit: Number(req.query.limit) || 300
    })
  });
}));

app.get('/api/parts/:id', auth, allow('parts'), h((req, res) => {
  const part = store.db.get('SELECT * FROM parts WHERE id = ?', [Number(req.params.id)]);
  if (!part) return fail(res, 404, 'قطعه یافت نشد');
  return ok(res, { part, moves: store.stockMovements({ part_id: part.id, limit: 50 }) });
}));

/* ------------------------------------------------------------------ *
 *  تعمیرات
 * ------------------------------------------------------------------ */

app.get('/api/repairs/meta', auth, h((req, res) => ok(res, {
  statuses: store.REPAIR_STATUS,
  flow: store.REPAIR_STATUS_FLOW,
  technicians: store.db.all(`SELECT DISTINCT technician FROM repairs WHERE technician <> '' ORDER BY technician`).map((r) => r.technician),
  device_types: store.db.all(`SELECT DISTINCT device_type FROM repairs WHERE device_type <> '' ORDER BY device_type`).map((r) => r.device_type),
  priorities: { low: 'کم', normal: 'عادی', high: 'بالا', urgent: 'فوری' }
})));

app.get('/api/repairs', auth, allow('repairs'), h((req, res) => {
  const { from, to } = range(req);
  return ok(res, {
    repairs: store.listRepairs({
      status: req.query.status || '', q: req.query.q || '', technician: req.query.technician || '',
      from, to, late: req.query.late === '1' || req.query.late === 'true'
    }),
    statuses: store.REPAIR_STATUS
  });
}));

app.get('/api/repairs/:id', auth, allow('repairs'), h((req, res) => {
  const repair = store.getRepair(Number(req.params.id));
  if (!repair) return fail(res, 404, 'تعمیر یافت نشد');
  return ok(res, { repair, statuses: store.REPAIR_STATUS, flow: store.REPAIR_STATUS_FLOW });
}));

app.post('/api/repairs', auth, allow('repairs'), h((req, res) => {
  const body = Object.assign({}, req.body);
  body.received_at = toISO(body.received_at) || store.todayISO();
  body.due_at = toISO(body.due_at);
  return ok(res, { repair: store.createRepair(body, req.user) });
}));

app.put('/api/repairs/:id', auth, allow('repairs'), h((req, res) => {
  const body = Object.assign({}, req.body);
  if (body.received_at) body.received_at = toISO(body.received_at);
  if (body.due_at) body.due_at = toISO(body.due_at);
  return ok(res, { repair: store.updateRepair(Number(req.params.id), body) });
}));

app.post('/api/repairs/:id/status', auth, allow('repairs'), h((req, res) => {
  const { status, note } = req.body || {};
  return ok(res, { repair: store.setRepairStatus(Number(req.params.id), status, note, req.user) });
}));

app.post('/api/repairs/:id/parts', auth, allow('repairs'), h((req, res) => {
  const { part_id, qty } = req.body || {};
  if (!part_id) return fail(res, 400, 'قطعه انتخاب نشده است');
  return ok(res, { repair: store.addRepairPart(Number(req.params.id), Number(part_id), Number(qty) || 1) });
}));

app.delete('/api/repairs/parts/:usageId', auth, allow('repairs'), h((req, res) =>
  ok(res, { repair: store.removeRepairPart(Number(req.params.usageId)) })));

app.post('/api/repairs/:id/deliver', auth, allow('repairs'), h((req, res) => {
  const body = req.body || {};
  const result = store.deliverRepair(Number(req.params.id), {
    discount: body.discount, tax_rate: body.tax_rate, warranty_days: body.warranty_days,
    note: body.note, date: toISO(body.date) || undefined
  }, req.user);
  return ok(res, result);
}));

app.post('/api/repairs/:id/payment', auth, allow('sales'), h((req, res) => {
  const body = req.body || {};
  const result = store.receiveRepairPayment(Number(req.params.id), Object.assign({}, body, {
    amount: Number(body.amount) || 0, date: toISO(body.date) || undefined
  }), req.user);
  return ok(res, result);
}));

/* ------------------------------------------------------------------ *
 *  فاکتورها و پرداخت‌ها
 * ------------------------------------------------------------------ */

app.get('/api/invoices', auth, allow('sales'), h((req, res) => {
  const { from, to } = range(req);
  return ok(res, { invoices: store.listInvoices({ from, to, status: req.query.status || '', q: req.query.q || '' }) });
}));

app.get('/api/invoices/:id', auth, allow('sales'), h((req, res) => {
  const invoice = store.getInvoice(Number(req.params.id));
  if (!invoice) return fail(res, 404, 'فاکتور یافت نشد');
  return ok(res, { invoice, settings: store.allSettings() });
}));

app.get('/api/payments', auth, allow('sales'), h((req, res) => {
  const { from, to } = range(req);
  return ok(res, {
    payments: store.listPayments({ from, to, kind: req.query.kind || '', limit: Number(req.query.limit) || 300 }),
    customers: store.listCustomers({}),
    suppliers: store.listSuppliers({})
  });
}));

app.post('/api/payments', auth, allow('sales'), h((req, res) => {
  const body = Object.assign({}, req.body);
  body.date = toISO(body.date) || store.todayISO();
  body.due_date = toISO(body.due_date);
  return ok(res, { payment: store.createPayment(body, req.user) });
}));

/* ------------------------------------------------------------------ *
 *  خرید
 * ------------------------------------------------------------------ */

app.get('/api/purchases', auth, allow('purchases'), h((req, res) => {
  const { from, to } = range(req);
  return ok(res, { purchases: store.listPurchases({ from, to }), suppliers: store.listSuppliers({}), parts: store.listParts({}) });
}));

app.get('/api/purchases/:id', auth, allow('purchases'), h((req, res) => {
  const purchase = store.getPurchase(Number(req.params.id));
  if (!purchase) return fail(res, 404, 'فاکتور خرید یافت نشد');
  return ok(res, { purchase });
}));

app.post('/api/purchases', auth, allow('purchases'), h((req, res) => {
  const body = Object.assign({}, req.body);
  body.date = toISO(body.date) || store.todayISO();
  return ok(res, { purchase: store.createPurchase(body, req.user) });
}));

/* ------------------------------------------------------------------ *
 *  هزینه‌ها
 * ------------------------------------------------------------------ */

app.get('/api/expenses', auth, allow('expenses'), h((req, res) => {
  const { from, to } = range(req);
  return ok(res, {
    expenses: store.listExpenses({ from, to }),
    accounts: store.db.all(`SELECT code, name FROM accounts WHERE type = 'expense' ORDER BY code`)
  });
}));

app.post('/api/expenses', auth, allow('expenses'), h((req, res) => {
  const body = Object.assign({}, req.body);
  body.date = toISO(body.date) || store.todayISO();
  return ok(res, { expense: store.createExpense(body, req.user) });
}));

/* ------------------------------------------------------------------ *
 *  حسابداری
 * ------------------------------------------------------------------ */

app.get('/api/accounts', auth, allow('accounting'), h((req, res) => {
  const { from, to } = range(req);
  const accounts = store.db.all('SELECT * FROM accounts ORDER BY code').map((a) => Object.assign(a, {
    balance: store.accountBalance(a.code, { from, to })
  }));
  return ok(res, { accounts });
}));

app.get('/api/journal', auth, allow('accounting'), h((req, res) => {
  const { from, to } = range(req);
  return ok(res, {
    entries: store.journal({ from, to, limit: Number(req.query.limit) || 200, account: req.query.account || null }),
    accounts: store.db.all('SELECT code, name, type FROM accounts ORDER BY code')
  });
}));

app.post('/api/journal', auth, allow('accounting'), h((req, res) => {
  const { date, description, lines } = req.body || {};
  if (!Array.isArray(lines) || !lines.length) return fail(res, 400, 'آرتیکل‌های سند خالی است');
  const id = store.postEntry({
    date: toISO(date) || store.todayISO(), description, lines, by: req.user.username
  });
  return ok(res, { entry_id: id, entry: store.journal({ limit: 1 }).find((e) => e.id === id) });
}));

/* ------------------------------------------------------------------ *
 *  گزارش‌ها
 * ------------------------------------------------------------------ */

app.get('/api/reports/dashboard', auth, h((req, res) => ok(res, { dashboard: store.dashboard() })));

app.get('/api/reports/trial-balance', auth, allow('reports'), h((req, res) => {
  const { from, to } = range(req);
  return ok(res, store.trialBalance({ from, to }));
}));

app.get('/api/reports/income-statement', auth, allow('reports'), h((req, res) => {
  const { from, to } = range(req);
  return ok(res, store.incomeStatement({ from, to }));
}));

app.get('/api/reports/balance-sheet', auth, allow('reports'), h((req, res) => {
  const { to } = range(req);
  return ok(res, store.balanceSheet({ to }));
}));

app.get('/api/reports/ledger', auth, allow('reports'), h((req, res) => {
  const { from, to } = range(req);
  return ok(res, store.ledger({ account_code: req.query.account_code || req.query.code, from, to }));
}));

app.get('/api/reports/inventory', auth, allow('reports'), h((req, res) => ok(res, store.inventoryReport())));

app.get('/api/reports/repairs', auth, allow('reports'), h((req, res) => {
  const { from, to } = range(req);
  return ok(res, store.repairsReport({ from, to }));
}));

app.get('/api/reports/customers-balance', auth, allow('reports'), h((req, res) => ok(res, {
  customers: store.listCustomers({}).sort((a, b) => b.balance - a.balance)
})));

app.get('/api/reports/suppliers-balance', auth, allow('reports'), h((req, res) => ok(res, {
  suppliers: store.listSuppliers({}).sort((a, b) => b.balance - a.balance)
})));

app.get('/api/reports/stock-movements', auth, allow('reports'), h((req, res) => {
  const { from, to } = range(req);
  return ok(res, {
    moves: store.stockMovements({ part_id: req.query.part_id ? Number(req.query.part_id) : null, from, to, limit: Number(req.query.limit) || 300 }),
    parts: store.listParts({})
  });
}));

/* ------------------------------------------------------------------ *
 *  حقوق و دستمزد
 * ------------------------------------------------------------------ */

app.get('/api/payroll/personnel', auth, allow('payroll'), h((req, res) =>
  ok(res, { personnel: store.listPersonnel() })));

app.post('/api/payroll/personnel', auth, allow('payroll'), h((req, res) =>
  ok(res, { person: store.savePersonnel(req.body || {}) })));

app.put('/api/payroll/personnel/:id', auth, allow('payroll'), h((req, res) =>
  ok(res, { person: store.savePersonnel(Object.assign({}, req.body, { id: Number(req.params.id) })) })));

app.get('/api/payroll/payslips', auth, allow('payroll'), h((req, res) => ok(res, {
  payslips: store.listPayslips({ month: req.query.month || '' }),
  personnel: store.listPersonnel()
})));

app.post('/api/payroll/payslips', auth, allow('payroll'), h((req, res) =>
  ok(res, { payslip: store.createPayslip(req.body || {}, req.user) })));

app.post('/api/payroll/payslips/:id/pay', auth, allow('payroll'), h((req, res) =>
  ok(res, { payslip: store.payPayslip(Number(req.params.id), req.user) })));

/* ------------------------------------------------------------------ *
 *  پنل پیامک
 * ------------------------------------------------------------------ */

app.get('/api/sms/status', auth, allow('sms'), h(async (req, res) => {
  const status = store.smsClient.status();
  const counts = store.db.get(`SELECT
      SUM(CASE WHEN status='sent' THEN 1 ELSE 0 END) sent,
      SUM(CASE WHEN status='failed' THEN 1 ELSE 0 END) failed,
      SUM(CASE WHEN status='skipped' THEN 1 ELSE 0 END) skipped,
      COUNT(*) total FROM sms_log`) || {};
  ok(res, { status, stats: counts, last_log: store.db.get('SELECT * FROM sms_log ORDER BY id DESC LIMIT 1') || null });
}));

app.get('/api/sms/patterns', auth, allow('sms'), h((req, res) => ok(res, {
  patterns: store.smsPatterns(), status: store.smsClient.status(),
  events: store.SMS_EVENTS.map(([event, title, template]) => ({ event, title, template }))
})));

app.post('/api/sms/patterns', auth, allow('sms'), h((req, res) => {
  const { event, code, enabled, template } = req.body || {};
  return ok(res, { pattern: store.saveSmsPattern({ event, code, enabled, template }) });
}));

app.get('/api/sms/log', auth, allow('sms'), h((req, res) => ok(res, {
  log: store.db.all('SELECT * FROM sms_log ORDER BY id DESC LIMIT ?', [Number(req.query.limit) || 100])
})));

app.post('/api/sms/send', auth, allow('sms'), h(async (req, res) => {
  const { mode, event, pattern_code, phone, text, values, name } = req.body || {};
  if (!phone) return fail(res, 400, 'شماره موبایل لازم است');
  if (mode === 'text') {
    if (!store.smsClient.isConfigured()) {
      store.logSms({ event: 'manual', phone, recipient_name: name, status: 'failed', reason: 'کلید تنظیم نشده (IPPANEL_API_KEY)' });
      return fail(res, 400, 'کلید پنل پیامک تنظیم نشده است (IPPANEL_API_KEY)');
    }
    const result = await store.smsClient.sendText({ recipient: phone, message: text });
    store.logSms({
      event: 'manual', phone, recipient_name: name, parts: text, status: result.ok ? 'sent' : 'failed',
      reason: result.ok ? null : (result.data && (result.data.error || result.data.message)) || 'خطا',
      response: JSON.stringify(result.data)
    });
    return ok(res, { result });
  }
  if (pattern_code) {
    const result = await store.smsClient.sendPattern({ pattern_code, recipient: phone, values: values || {} });
    store.logSms({
      event: event || 'manual', pattern_code, phone, recipient_name: name,
      parts: JSON.stringify(values || {}), status: result.ok ? 'sent' : 'failed',
      reason: result.ok ? null : (result.data && (result.data.error || result.data.message)) || 'خطا',
      response: JSON.stringify(result.data)
    });
    return ok(res, { result });
  }
  const result = await store.sendEventSms(event, {
    phone, name, values: values || {}, force: true
  });
  return ok(res, { result });
}));

app.post('/api/sms/console', auth, allow('sms'), h(async (req, res) => {
  const { method = 'GET', endpoint = '/credit', body = null } = req.body || {};
  const allowed = ['/credit', '/patterns', '/messages', '/messages/pattern'];
  if (!allowed.includes(endpoint)) return fail(res, 400, 'این endpoint در کنسول مجاز نیست');
  if (!store.smsClient.isConfigured()) return fail(res, 400, 'کلید پنل پیامک تنظیم نشده است (IPPANEL_API_KEY)');
  const url = store.smsClient.BASE_URL + endpoint;
  const started = Date.now();
  try {
    const response = await fetch(url, {
      method: method.toUpperCase(),
      headers: {
        Authorization: process.env.IPPANEL_API_KEY,
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: ['POST', 'PUT'].includes(method.toUpperCase()) && body ? JSON.stringify(body) : undefined
    });
    const raw = await response.text();
    let parsed = raw;
    try { parsed = JSON.parse(raw); } catch (_) { /* متن خام */ }
    return ok(res, {
      request: { method: method.toUpperCase(), url, body },
      status: response.status,
      took_ms: Date.now() - started,
      response: parsed
    });
  } catch (err) {
    return ok(res, {
      request: { method: method.toUpperCase(), url, body },
      status: 0, took_ms: Date.now() - started, response: { error: err.message }
    });
  }
}));

/* ------------------------------------------------------------------ *
 *  درخواست‌های آنلاین (پنل)
 * ------------------------------------------------------------------ */

app.get('/api/requests', auth, allow('repairs'), h((req, res) =>
  ok(res, { requests: store.listRequests({ status: req.query.status || '' }) })));

app.patch('/api/requests/:id', auth, allow('repairs'), h((req, res) =>
  ok(res, { request: store.updateRequest(Number(req.params.id), req.body || {}) })));

/* ------------------------------------------------------------------ *
 *  تنظیمات و بارگذاری تصویر
 * ------------------------------------------------------------------ */

app.get('/api/settings', auth, h((req, res) => ok(res, { settings: store.allSettings() })));

app.post('/api/settings', auth, allow('users'), h((req, res) => {
  Object.keys(req.body || {}).forEach((key) => {
    if (/^[a-z0-9_]{2,40}$/i.test(key)) store.setSetting(key, req.body[key]);
  });
  return ok(res, { settings: store.allSettings() });
}));

app.post('/api/uploads', auth, h((req, res) => {
  const { data, filename } = req.body || {};
  if (!data) return fail(res, 400, 'فایلی ارسال نشده است');
  const match = String(data).match(/^data:image\/(png|jpe?g|webp);base64,(.+)$/i);
  if (!match) return fail(res, 400, 'فقط تصویر PNG، JPG یا WEBP مجاز است');
  const ext = match[1].toLowerCase().replace('jpeg', 'jpg');
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length > 6 * 1024 * 1024) return fail(res, 400, 'حجم تصویر باید کمتر از ۶ مگابایت باشد');
  const base = (filename || 'upload').replace(/[^\w\u0600-\u06FF-]+/g, '-').slice(0, 40);
  const name = `${base}-${Date.now().toString(36)}.${ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, name), buffer);
  return ok(res, { url: '/uploads/' + name, size: buffer.length });
}));

app.post('/api/admin/reseed', auth, allow('users'), h((req, res) => {
  store.resetDatabase();
  return ok(res, { message: 'پایگاه داده بازنشانی و داده‌های نمونه بارگذاری شد' });
}));

/* ------------------------------------------------------------------ *
 *  APIهای عمومی (بدون احراز هویت)
 * ------------------------------------------------------------------ */

const publicHits = new Map();
function publicLimit(req, res, next) {
  const ip = req.ip || 'x';
  const now = Date.now();
  const bucket = (publicHits.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  if (bucket.length >= 12) return fail(res, 429, 'تعداد درخواست‌ها زیاد است؛ چند دقیقه بعد تلاش کنید');
  bucket.push(now);
  publicHits.set(ip, bucket);
  return next();
}

app.get('/api/public/site', h((req, res) => {
  const counts = {
    repairs: store.db.get('SELECT COUNT(*) n FROM repairs').n,
    delivered: store.db.get(`SELECT COUNT(*) n FROM repairs WHERE status='delivered'`).n,
    customers: store.db.get('SELECT COUNT(*) n FROM customers').n,
    parts: store.db.get('SELECT COUNT(*) n FROM parts').n
  };
  return ok(res, {
    settings: store.allSettings(),
    stats: counts,
    statuses: store.REPAIR_STATUS
  });
}));

app.get('/api/public/tracking/:code', h((req, res) => {
  const result = store.publicTracking(req.params.code);
  if (!result) return fail(res, 404, 'کد رهگیری یافت نشد؛ لطفاً کد روی رسید را بررسی کنید');
  return ok(res, { tracking: result });
}));

app.post('/api/public/requests', publicLimit, h((req, res) => {
  const body = req.body || {};
  if (!body.name || String(body.name).trim().length < 3) return fail(res, 400, 'نام و نام خانوادگی را کامل وارد کنید');
  const phone = store.smsClient.prettyPhone(body.phone);
  if (!phone) return fail(res, 400, 'شماره موبایل معتبر نیست (مثال: 09121234567)');
  if (!body.device_type) return fail(res, 400, 'نوع دستگاه را انتخاب کنید');
  if (!body.problem || String(body.problem).trim().length < 5) return fail(res, 400, 'شرح مشکل را وارد کنید');
  const request = store.createRequest(Object.assign({}, body, { phone }));
  return ok(res, {
    request: { code: request.code, status: request.status },
    message: 'درخواست شما ثبت شد. کد پیگیری: ' + request.code
  });
}));

/* ------------------------------------------------------------------ *
 *  فایل‌های ایستا
 * ------------------------------------------------------------------ */

app.get('/blog', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'blog.html')));
app.get('/blog/:slug', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'blog.html')));
app.use(express.static(PUBLIC_DIR, {
  extensions: ['html'],
  setHeaders: (res, filePath) => {
    if (/[\\/](assets|uploads)[\\/]/.test(filePath)) res.setHeader('Cache-Control', 'public, max-age=604800');
  }
}));

app.use((req, res) => {
  if (req.path.startsWith('/api/')) return fail(res, 404, 'این مسیر API وجود ندارد');
  return res.status(404).sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

/* راه‌اندازی */

store.seedIfEmpty();

const server = app.listen(PORT, HOST, () => {
  console.log('');
  console.log('  ⚡ عرفان فیکس — سامانه مدیریت جامع تعمیرگاه');
  console.log('  ────────────────────────────────────────────');
  console.log(`  وب‌سایت عمومی : http://localhost:${PORT}/`);
  console.log(`  بلاگ تخصصی    : http://localhost:${PORT}/blog`);
  console.log(`  پنل مدیریت    : http://localhost:${PORT}/admin.html`);
  console.log(`  درایور دیتابیس: ${store.db.driver} — ${store.DB_FILE}`);
  console.log(`  پنل پیامک     : ${store.smsClient.isConfigured() ? 'متصل' : 'کلید تنظیم نشده (حالت آزمایشی)'}`);
  console.log('');
});

process.on('SIGTERM', () => server.close(() => process.exit(0)));
process.on('SIGINT', () => server.close(() => process.exit(0)));

module.exports = app;
