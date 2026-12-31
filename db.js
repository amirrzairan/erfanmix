'use strict';
/**
 * db.js — پایگاه داده، طرح جداول، کدینگ حسابداری، منطق کسب‌وکار و داده‌های نمونه
 * درایور: better-sqlite3 در صورت نصب، در غیر این صورت ماژول توکار node:sqlite
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const J = require('./lib/jalali');

const DB_FILE = path.resolve(process.env.DB_FILE || path.join(__dirname, 'data', 'erfanfix.db'));
fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });

/* ------------------------------------------------------------------ *
 *  ۱) لایه‌ی درایور (سازگار با better-sqlite3 و node:sqlite)
 * ------------------------------------------------------------------ */

function createDriver(file) {
  try {
    const Better = require('better-sqlite3');
    const raw = new Better(file);
    raw.pragma('journal_mode = WAL');
    raw.pragma('foreign_keys = ON');
    return { raw, name: 'better-sqlite3' };
  } catch (_) {
    let DatabaseSync;
    try {
      ({ DatabaseSync } = require('node:sqlite'));
    } catch (err) {
      throw new Error(
        'هیچ درایور SQLite در دسترس نیست. یکی از این دو کار را انجام دهید:\n' +
        '  ۱) Node.js نسخه ۲۲.۵ یا بالاتر نصب کنید (ماژول توکار node:sqlite)\n' +
        '  ۲) یا better-sqlite3 را نصب کنید:  npm install better-sqlite3\n' +
        'نسخه‌ی فعلی Node: ' + process.version
      );
    }
    const raw = new DatabaseSync(file);
    raw.exec('PRAGMA journal_mode = WAL');
    raw.exec('PRAGMA foreign_keys = ON');
    return { raw, name: 'node:sqlite' };
  }
}

function norm(v) {
  if (v === undefined || v === null) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v instanceof Date) return v.toISOString();
  return v;
}

class Db {
  constructor(file) {
    const d = createDriver(file);
    this.raw = d.raw;
    this.driver = d.name;
    this.cache = new Map();
  }

  stmt(sql) {
    let s = this.cache.get(sql);
    if (!s) { s = this.raw.prepare(sql); this.cache.set(sql, s); }
    return s;
  }

  all(sql, params = []) {
    const rows = this.stmt(sql).all(...params.map(norm));
    return rows.map((r) => Object.assign({}, r));
  }

  get(sql, params = []) {
    const row = this.stmt(sql).get(...params.map(norm));
    return row ? Object.assign({}, row) : undefined;
  }

  run(sql, params = []) {
    const res = this.stmt(sql).run(...params.map(norm));
    return {
      changes: Number(res.changes || 0),
      lastInsertRowid: Number(res.lastInsertRowid || 0)
    };
  }

  exec(sql) { this.raw.exec(sql); }

  /** تراکنش با پشتیبانی از تو‌در‌تو شدن (SAVEPOINT) */
  tx(fn) {
    this.depth = (this.depth || 0) + 1;
    const name = 'sp_' + this.depth;
    this.exec('SAVEPOINT ' + name);
    try {
      const out = fn();
      this.exec('RELEASE ' + name);
      return out;
    } catch (err) {
      try { this.exec('ROLLBACK TO ' + name); this.exec('RELEASE ' + name); } catch (_) { /* ignore */ }
      throw err;
    } finally {
      this.depth -= 1;
    }
  }

  close() { try { this.raw.close(); } catch (_) { /* ignore */ } }
}

const db = new Db(DB_FILE);

/* ------------------------------------------------------------------ *
 *  ۲) طرح جداول
 * ------------------------------------------------------------------ */

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  full_name TEXT,
  role TEXT NOT NULL DEFAULT 'paziresh',
  phone TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  ip TEXT, agent TEXT
);
CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT,
  full_name TEXT NOT NULL,
  phone TEXT,
  phone2 TEXT,
  national_id TEXT,
  address TEXT,
  note TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS suppliers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT,
  address TEXT,
  note TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS parts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE,
  name TEXT NOT NULL,
  group_name TEXT,
  unit TEXT DEFAULT 'عدد',
  barcode TEXT,
  location TEXT,
  supplier_id INTEGER,
  purchase_price REAL NOT NULL DEFAULT 0,
  sale_price REAL NOT NULL DEFAULT 0,
  stock REAL NOT NULL DEFAULT 0,
  min_stock REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (supplier_id) REFERENCES suppliers(id)
);
CREATE TABLE IF NOT EXISTS stock_moves (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  part_id INTEGER NOT NULL,
  type TEXT NOT NULL,             -- in | out | adjust | opening
  qty REAL NOT NULL,
  balance REAL NOT NULL DEFAULT 0,
  ref_type TEXT, ref_id INTEGER,
  note TEXT,
  date TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (part_id) REFERENCES parts(id)
);
CREATE TABLE IF NOT EXISTS repairs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,
  customer_id INTEGER NOT NULL,
  device_type TEXT, brand TEXT, model TEXT, serial TEXT, accessories TEXT,
  problem TEXT, diagnosis TEXT,
  priority TEXT DEFAULT 'normal',       -- low | normal | high | urgent
  technician TEXT,
  received_at TEXT NOT NULL,
  due_at TEXT,
  labor_fee REAL NOT NULL DEFAULT 0,
  discount REAL NOT NULL DEFAULT 0,
  tax_rate REAL NOT NULL DEFAULT 0,
  warranty_days INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'accepted',
  photo TEXT,
  note TEXT,
  invoice_id INTEGER,
  delivered_at TEXT,
  created_at TEXT NOT NULL,
  created_by TEXT,
  FOREIGN KEY (customer_id) REFERENCES customers(id)
);
CREATE TABLE IF NOT EXISTS repair_status_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  repair_id INTEGER NOT NULL,
  status TEXT NOT NULL,
  note TEXT,
  at TEXT NOT NULL,
  user TEXT,
  FOREIGN KEY (repair_id) REFERENCES repairs(id)
);
CREATE TABLE IF NOT EXISTS repair_parts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  repair_id INTEGER NOT NULL,
  part_id INTEGER NOT NULL,
  qty REAL NOT NULL,
  unit_price REAL NOT NULL,
  cost_price REAL NOT NULL,
  total REAL NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (repair_id) REFERENCES repairs(id),
  FOREIGN KEY (part_id) REFERENCES parts(id)
);
CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  no TEXT NOT NULL,
  customer_id INTEGER,
  repair_id INTEGER,
  date TEXT NOT NULL,
  subtotal REAL NOT NULL DEFAULT 0,
  discount REAL NOT NULL DEFAULT 0,
  tax REAL NOT NULL DEFAULT 0,
  total REAL NOT NULL DEFAULT 0,
  paid REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'unpaid',
  note TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (customer_id) REFERENCES customers(id)
);
CREATE TABLE IF NOT EXISTS invoice_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_id INTEGER NOT NULL,
  kind TEXT NOT NULL,             -- service | part
  description TEXT NOT NULL,
  qty REAL NOT NULL DEFAULT 1,
  unit_price REAL NOT NULL DEFAULT 0,
  total REAL NOT NULL DEFAULT 0,
  cost REAL NOT NULL DEFAULT 0,
  FOREIGN KEY (invoice_id) REFERENCES invoices(id)
);
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  no TEXT NOT NULL,
  kind TEXT NOT NULL,             -- receipt | payment
  method TEXT NOT NULL,           -- cash | bank | cheque
  party_type TEXT,                -- customer | supplier | other
  party_id INTEGER,
  amount REAL NOT NULL,
  date TEXT NOT NULL,
  bank TEXT, cheque_no TEXT, due_date TEXT,
  ref_type TEXT, ref_id INTEGER,
  note TEXT,
  created_at TEXT NOT NULL,
  created_by TEXT
);
CREATE TABLE IF NOT EXISTS purchases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  no TEXT NOT NULL,
  supplier_id INTEGER,
  date TEXT NOT NULL,
  subtotal REAL NOT NULL DEFAULT 0,
  discount REAL NOT NULL DEFAULT 0,
  tax REAL NOT NULL DEFAULT 0,
  total REAL NOT NULL DEFAULT 0,
  paid REAL NOT NULL DEFAULT 0,
  method TEXT DEFAULT 'credit',
  note TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (supplier_id) REFERENCES suppliers(id)
);
CREATE TABLE IF NOT EXISTS purchase_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_id INTEGER NOT NULL,
  part_id INTEGER NOT NULL,
  qty REAL NOT NULL,
  unit_cost REAL NOT NULL,
  total REAL NOT NULL,
  FOREIGN KEY (purchase_id) REFERENCES purchases(id)
);
CREATE TABLE IF NOT EXISTS accounts (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL,             -- asset | liability | equity | revenue | expense
  side TEXT NOT NULL              -- debit | credit
);
CREATE TABLE IF NOT EXISTS entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  no TEXT NOT NULL,
  date TEXT NOT NULL,
  description TEXT,
  ref_type TEXT, ref_id INTEGER,
  created_by TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS entry_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_id INTEGER NOT NULL,
  account_code TEXT NOT NULL,
  debit REAL NOT NULL DEFAULT 0,
  credit REAL NOT NULL DEFAULT 0,
  description TEXT,
  FOREIGN KEY (entry_id) REFERENCES entries(id)
);
CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  title TEXT NOT NULL,
  account_code TEXT NOT NULL,
  amount REAL NOT NULL,
  method TEXT DEFAULT 'cash',
  note TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS personnel (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name TEXT NOT NULL,
  position TEXT,
  phone TEXT,
  base_salary REAL NOT NULL DEFAULT 0,
  insurance_rate REAL NOT NULL DEFAULT 0.07,
  hire_date TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS payslips (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  personnel_id INTEGER NOT NULL,
  month TEXT NOT NULL,
  base REAL NOT NULL DEFAULT 0,
  benefits REAL NOT NULL DEFAULT 0,
  deductions REAL NOT NULL DEFAULT 0,
  insurance REAL NOT NULL DEFAULT 0,
  net REAL NOT NULL DEFAULT 0,
  paid INTEGER NOT NULL DEFAULT 0,
  paid_at TEXT,
  note TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (personnel_id) REFERENCES personnel(id)
);
CREATE TABLE IF NOT EXISTS sms_patterns (
  event TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  code TEXT,
  enabled INTEGER NOT NULL DEFAULT 0,
  template TEXT,
  updated_at TEXT
);
CREATE TABLE IF NOT EXISTS sms_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event TEXT,
  pattern_code TEXT,
  phone TEXT,
  recipient_name TEXT,
  parts TEXT,
  status TEXT NOT NULL,           -- sent | failed | skipped
  reason TEXT,
  response TEXT,
  ref_type TEXT, ref_id INTEGER,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  device_type TEXT,
  problem TEXT,
  status TEXT NOT NULL DEFAULT 'new',   -- new | contacted | accepted | rejected
  note TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);
CREATE INDEX IF NOT EXISTS idx_repairs_status ON repairs(status);
CREATE INDEX IF NOT EXISTS idx_repairs_customer ON repairs(customer_id);
CREATE INDEX IF NOT EXISTS idx_entries_date ON entries(date);
CREATE INDEX IF NOT EXISTS idx_lines_entry ON entry_lines(entry_id);
CREATE INDEX IF NOT EXISTS idx_lines_account ON entry_lines(account_code);
CREATE INDEX IF NOT EXISTS idx_moves_part ON stock_moves(part_id);
`;

db.exec(SCHEMA);

/* ------------------------------------------------------------------ *
 *  ۳) کدینگ حسابداری (۳۴ حساب قابل استفاده)
 * ------------------------------------------------------------------ */

const ACCOUNTS = [
  // دارایی‌ها
  ['1010', 'صندوق (نقد)', 'asset', 'debit'],
  ['1015', 'تنخواه‌گردان', 'asset', 'debit'],
  ['1020', 'بانک — حساب جاری', 'asset', 'debit'],
  ['1030', 'حساب‌های دریافتنی (مشتریان)', 'asset', 'debit'],
  ['1040', 'موجودی قطعات و کالا', 'asset', 'debit'],
  ['1050', 'پیش‌پرداخت‌ها و علی‌الحساب', 'asset', 'debit'],
  ['1060', 'سپرده و ودیعه', 'asset', 'debit'],
  ['1070', 'مالیات بر ارزش افزوده (اعتبار)', 'asset', 'debit'],
  ['1080', 'دارایی ثابت — تجهیزات کارگاه', 'asset', 'debit'],
  ['1090', 'استهلاک انباشته دارایی ثابت', 'asset', 'credit'],
  ['1100', 'اسناد دریافتنی (چک‌های دریافتی)', 'asset', 'debit'],
  // بدهی‌ها
  ['2010', 'حساب‌های پرداختنی (تأمین‌کنندگان)', 'liability', 'credit'],
  ['2020', 'مالیات پرداختنی', 'liability', 'credit'],
  ['2030', 'بیمه پرداختنی', 'liability', 'credit'],
  ['2040', 'حقوق پرداختنی', 'liability', 'credit'],
  ['2050', 'اسناد پرداختنی (چک‌های پرداختی)', 'liability', 'credit'],
  ['2060', 'وام و تسهیلات بانکی', 'liability', 'credit'],
  ['2070', 'پیش‌دریافت از مشتریان', 'liability', 'credit'],
  ['2080', 'کسورات و بدهی‌های پرسنلی', 'liability', 'credit'],
  // سرمایه
  ['3010', 'سرمایه صاحب مجموعه', 'equity', 'credit'],
  ['3020', 'سود و زیان انباشته', 'equity', 'credit'],
  ['3030', 'برداشت صاحب سرمایه', 'equity', 'debit'],
  // درآمدها
  ['4010', 'درآمد خدمات تعمیر و سرویس', 'revenue', 'credit'],
  ['4020', 'درآمد فروش قطعات', 'revenue', 'credit'],
  ['4030', 'درآمد نصب و راه‌اندازی', 'revenue', 'credit'],
  ['4040', 'درآمد متفرقه', 'revenue', 'credit'],
  // بهای تمام‌شده و هزینه‌ها
  ['5010', 'بهای تمام‌شده قطعات مصرفی', 'expense', 'debit'],
  ['5020', 'هزینه حقوق و دستمزد', 'expense', 'debit'],
  ['5030', 'هزینه بیمه سهم کارفرما', 'expense', 'debit'],
  ['5040', 'هزینه اجاره کارگاه', 'expense', 'debit'],
  ['5050', 'هزینه آب، برق، گاز و تلفن', 'expense', 'debit'],
  ['5060', 'هزینه حمل و نقل و ارسال', 'expense', 'debit'],
  ['5070', 'هزینه ملزومات و ابزار مصرفی', 'expense', 'debit'],
  ['5080', 'هزینه تبلیغات و بازاریابی', 'expense', 'debit'],
  ['5090', 'هزینه تعمیر و نگهداری تجهیزات', 'expense', 'debit'],
  ['5100', 'هزینه استهلاک', 'expense', 'debit'],
  ['5110', 'هزینه کارمزد بانکی', 'expense', 'debit'],
  ['5120', 'هزینه‌های متفرقه', 'expense', 'debit'],
  ['5130', 'تخفیف و برگشت از فروش', 'expense', 'debit']
];

const ACC = {
  CASH: '1010', BANK: '1020', AR: '1030', INVENTORY: '1040', VAT_IN: '1070',
  CHEQUES_IN: '1100', AP: '2010', VAT_OUT: '2020', INSURANCE: '2030',
  SALARY: '2040', CHEQUES_OUT: '2050', OTHER_DEDUCT: '2080', CAPITAL: '3010',
  REV_SERVICE: '4010', REV_PARTS: '4020', REV_INSTALL: '4030',
  COGS: '5010', SALARY_EXP: '5020', DISCOUNT: '5130'
};

const SETTINGS_DEFAULT = {
  shop_name: 'عرفان فیکس',
  shop_name_en: 'ErfanFIX',
  tagline: 'تعمیرات تخصصی سیستم‌های صوتی و نوری',
  phone: '0912 000 0000',
  phone2: '021 0000 0000',
  address: 'تهران، خیابان ولیعصر، پاساژ فنی، طبقه اول',
  instagram: 'erfanfix',
  email: 'info@erfanfix.ir',
  about: 'مجموعه عرفان فیکس با بیش از یک دهه تجربه در تعمیر تخصصی باند اکتیو، میکسر دیجیتال، دی‌جی، ارگ و سیستم‌های نورپردازی و رقص نور فعالیت می‌کند.',
  work_hours: 'شنبه تا پنجشنبه، ۹ صبح تا ۸ شب',
  tax_rate: '9',
  invoice_prefix: 'FIX',
  sms_auto: '1',
  tracking_note: 'برای رهگیری، کد روی رسید پذیرش را وارد کنید. نمونه: TRK-XXXXXX'
};

const SMS_EVENTS = [
  ['accepted', 'پذیرش دستگاه', 'پذیرش {device} با کد رهگیری {code} در {shop} ثبت شد. مبلغ برآوردی: {amount} تومان.'],
  ['diagnosing', 'شروع عیب‌یابی', '{name} عزیز، عیب‌یابی {device} آغاز شد. کد رهگیری {code}.'],
  ['repairing', 'شروع تعمیر', '{name} عزیز، تعمیر {device} شروع شد. کد رهگیری {code}.'],
  ['waiting_part', 'انتظار تأمین قطعه', '{name} عزیز، {device} در انتظار تأمین قطعه است. کد {code}.'],
  ['ready', 'آماده تحویل', '{name} عزیز، {device} آماده تحویل است. مبلغ نهایی: {amount} تومان. کد {code}.'],
  ['delivered', 'تحویل دستگاه', '{name} عزیز، {device} تحویل شد. ضمانت: {warranty} روز. سپاس از اعتماد شما — {shop}'],
  ['canceled', 'لغو سفارش', '{name} عزیز، سفارش {code} لغو شد. برای اطلاعات بیشتر تماس بگیرید.'],
  ['invoice', 'صدور فاکتور', 'فاکتور {code} به مبلغ {amount} تومان صادر شد. {shop}'],
  ['payment', 'دریافت پرداخت', 'پرداخت {amount} تومان برای {code} ثبت شد. سپاس — {shop}'],
  ['online_request', 'ثبت درخواست آنلاین', '{name} عزیز، درخواست شما با کد {code} ثبت شد. همکاران ما تماس می‌گیرند.']
];

const ROLE_PERMISSIONS = {
  admin: ['*'],
  hesabdari: ['dashboard', 'repairs:read', 'customers', 'suppliers', 'sales', 'purchases:read',
    'accounting', 'reports', 'payroll', 'expenses', 'parts:read'],
  anbar: ['dashboard', 'parts', 'purchases', 'suppliers', 'reports:inventory'],
  paziresh: ['dashboard', 'repairs', 'customers', 'sales:receipt', 'sms', 'requests'],
  technician: ['dashboard', 'repairs:read', 'repairs:status', 'parts:read']
};

const ROLE_LABEL = {
  admin: 'مدیر سیستم',
  hesabdari: 'حسابدار',
  anbar: 'انباردار',
  paziresh: 'مسئول پذیرش',
  technician: 'تکنسین'
};

/* ------------------------------------------------------------------ *
 *  ۴) ابزارهای عمومی
 * ------------------------------------------------------------------ */

const nowISO = () => new Date().toISOString();
const todayISO = () => {
  const d = new Date();
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), 12)).toISOString();
};

function hashPassword(password, salt) {
  return crypto.createHash('sha256').update(String(salt) + '::' + String(password)).digest('hex');
}

function makeSalt() { return crypto.randomBytes(8).toString('hex'); }

function randomCode(prefix, len = 6) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < len; i += 1) out += alphabet[crypto.randomInt(alphabet.length)];
  return prefix ? prefix + '-' + out : out;
}

/** کد یکتای کوتاه (مشتری/کالا/پرونده/درخواست) — تصادفی و با بررسی تکراری‌نبودن */
function uniqueCode(table, prefix, len = 6) {
  for (let i = 0; i < 40; i += 1) {
    const code = randomCode(prefix, len);
    if (!db.get(`SELECT 1 AS x FROM ${table} WHERE code = ?`, [code])) return code;
  }
  // پشتیبان مطمئن در صورت برخورد پی‌درپی
  return prefix + '-' + crypto.randomBytes(5).toString('hex').toUpperCase();
}

function nextDocNo(table, prefix) {
  const row = db.get(`SELECT no FROM ${table} ORDER BY id DESC LIMIT 1`);
  let seq = 1;
  if (row && row.no) {
    const m = String(row.no).match(/(\d+)\s*$/);
    if (m) seq = Number(m[1]) + 1;
  }
  const jy = J.toJalaali(new Date());
  return `${prefix}-${jy.jy}-${String(seq).padStart(4, '0')}`;
}

function setting(key, fallback = '') {
  const row = db.get('SELECT value FROM settings WHERE key = ?', [key]);
  return row ? row.value : (SETTINGS_DEFAULT[key] !== undefined ? SETTINGS_DEFAULT[key] : fallback);
}

function setSetting(key, value) {
  db.run(`INSERT INTO settings (key, value) VALUES (?, ?)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value`, [key, String(value)]);
}

function allSettings() {
  const out = Object.assign({}, SETTINGS_DEFAULT);
  db.all('SELECT key, value FROM settings').forEach((r) => { out[r.key] = r.value; });
  return out;
}

/* ------------------------------------------------------------------ *
 *  ۵) حسابداری دوطرفه
 * ------------------------------------------------------------------ */

function postEntry({ date, description, lines, ref_type = null, ref_id = null, by = null }) {
  const clean = (lines || []).filter((l) => l && l.account_code && (Number(l.debit) || Number(l.credit)));
  if (!clean.length) return null;
  let dr = 0; let cr = 0;
  clean.forEach((l) => { dr += Number(l.debit) || 0; cr += Number(l.credit) || 0; });
  if (Math.abs(dr - cr) > 0.5) {
    throw new Error(`سند حسابداری تراز نیست (بدهکار ${Math.round(dr)} / بستانکار ${Math.round(cr)})`);
  }
  return db.tx(() => {
    const no = nextDocNo('entries', 'JV');
    const { lastInsertRowid: entryId } = db.run(
      `INSERT INTO entries (no, date, description, ref_type, ref_id, created_by, created_at)
       VALUES (?,?,?,?,?,?,?)`,
      [no, date || todayISO(), description || '', ref_type, ref_id, by, nowISO()]
    );
    clean.forEach((l) => {
      const code = String(l.account_code);
      if (!db.get('SELECT code FROM accounts WHERE code = ?', [code])) {
        throw new Error('حساب ' + code + ' در کدینگ موجود نیست');
      }
      db.run(`INSERT INTO entry_lines (entry_id, account_code, debit, credit, description)
              VALUES (?,?,?,?,?)`,
      [entryId, code, Number(l.debit) || 0, Number(l.credit) || 0, l.description || description || '']);
    });
    return entryId;
  });
}

function accountBalance(code, { from = null, to = null } = {}) {
  const acc = db.get('SELECT * FROM accounts WHERE code = ?', [code]);
  if (!acc) return 0;
  const params = [code];
  let sql = `SELECT COALESCE(SUM(debit),0) AS dr, COALESCE(SUM(credit),0) AS cr
             FROM entry_lines l JOIN entries e ON e.id = l.entry_id WHERE l.account_code = ?`;
  if (from) { sql += ' AND e.date >= ?'; params.push(from); }
  if (to) { sql += ' AND e.date <= ?'; params.push(to); }
  const row = db.get(sql, params) || { dr: 0, cr: 0 };
  const signed = acc.side === 'debit' ? row.dr - row.cr : row.cr - row.dr;
  return Math.round(signed);
}

function customerBalance(customerId) {
  const inv = db.get('SELECT COALESCE(SUM(total),0) t, COALESCE(SUM(paid),0) p FROM invoices WHERE customer_id = ?', [customerId]);
  return Math.round((inv.t || 0) - (inv.p || 0));
}

function supplierBalance(supplierId) {
  const pur = db.get('SELECT COALESCE(SUM(total),0) t, COALESCE(SUM(paid),0) p FROM purchases WHERE supplier_id = ?', [supplierId]);
  return Math.round((pur.t || 0) - (pur.p || 0));
}

/* ------------------------------------------------------------------ *
 *  ۶) پیامک — لایه‌ی ذخیره‌سازی و ارسال
 * ------------------------------------------------------------------ */

const smsClient = require('./lib/sms');

function smsPatterns() {
  return db.all('SELECT * FROM sms_patterns ORDER BY rowid');
}

function saveSmsPattern({ event, code, enabled, template }) {
  const exists = db.get('SELECT event FROM sms_patterns WHERE event = ?', [event]);
  if (!exists) throw new Error('رویداد پیامک نامعتبر است: ' + event);
  db.run(`UPDATE sms_patterns SET code = ?, enabled = ?, template = COALESCE(?, template), updated_at = ?
          WHERE event = ?`,
  [code || '', enabled ? 1 : 0, template || null, nowISO(), event]);
  return db.get('SELECT * FROM sms_patterns WHERE event = ?', [event]);
}

function logSms(row) {
  db.run(`INSERT INTO sms_log (event, pattern_code, phone, recipient_name, parts, status, reason, response, ref_type, ref_id, created_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
  [row.event || null, row.pattern_code || null, row.phone || null, row.recipient_name || null,
    row.parts || null, row.status, row.reason || null,
    row.response ? String(row.response).slice(0, 2000) : null,
    row.ref_type || null, row.ref_id || null, nowISO()]);
}

/**
 * ارسال پیامک یک رویداد؛ در صورت نبود کلید یا خاموش بودن الگو فقط لاگ می‌شود.
 * هرگز خطا را به عملیات اصلی پرتاب نمی‌کند.
 */
async function sendEventSms(event, { phone, name, values = {}, ref_type = null, ref_id = null, force = false } = {}) {
  try {
    const pattern = db.get('SELECT * FROM sms_patterns WHERE event = ?', [event]);
    const pretty = smsClient.prettyPhone(phone);
    if (!phone || !pretty) {
      logSms({ event, phone: phone || '', recipient_name: name, status: 'skipped', reason: 'شماره موبایل نامعتبر یا خالی', ref_type, ref_id });
      return { ok: false, skipped: true, reason: 'شماره موبایل نامعتبر یا خالی' };
    }
    if (!smsClient.isConfigured()) {
      logSms({ event, phone: pretty, recipient_name: name, status: 'failed', reason: 'کلید تنظیم نشده (IPPANEL_API_KEY)', ref_type, ref_id });
      return { ok: false, reason: 'کلید تنظیم نشده' };
    }
    if (!force && (!pattern || !pattern.enabled || !pattern.code)) {
      logSms({ event, phone: pretty, recipient_name: name, status: 'skipped', reason: 'الگوی این رویداد فعال یا تنظیم نشده است', ref_type, ref_id });
      return { ok: false, skipped: true, reason: 'الگو غیرفعال است' };
    }
    const code = pattern ? pattern.code : null;
    const res = await smsClient.sendPattern({ pattern_code: code, recipient: pretty, values });
    logSms({
      event, pattern_code: code, phone: pretty, recipient_name: name,
      parts: JSON.stringify(values), status: res.ok ? 'sent' : 'failed',
      reason: res.ok ? null : (res.data && (res.data.error || res.data.message)) || 'خطای نامشخص',
      response: JSON.stringify(res.data), ref_type, ref_id
    });
    return { ok: res.ok, response: res.data, took_ms: res.took_ms };
  } catch (err) {
    logSms({ event, phone, recipient_name: name, status: 'failed', reason: err.message, ref_type, ref_id });
    return { ok: false, reason: err.message };
  }
}

/* ------------------------------------------------------------------ *
 *  ۷) منطق کسب‌وکار — مشتریان
 * ------------------------------------------------------------------ */

function listCustomers({ q = '' } = {}) {
  const like = '%' + q + '%';
  const rows = db.all(`SELECT * FROM customers
    WHERE (? = '%%' OR full_name LIKE ? OR phone LIKE ? OR code LIKE ?)
    ORDER BY id DESC`, [like, like, like, like]);
  return rows.map((c) => Object.assign(c, {
    balance: customerBalance(c.id),
    active_repairs: (db.get(`SELECT COUNT(*) n FROM repairs WHERE customer_id = ? AND status NOT IN ('delivered','canceled')`, [c.id]) || {}).n,
    total_business: (db.get('SELECT COALESCE(SUM(total),0) t FROM invoices WHERE customer_id = ?', [c.id]) || {}).t,
    repairs_count: (db.get('SELECT COUNT(*) n FROM repairs WHERE customer_id = ?', [c.id]) || {}).n
  }));
}

function getCustomer(id) {
  const c = db.get('SELECT * FROM customers WHERE id = ?', [id]);
  if (!c) return null;
  return Object.assign(c, {
    balance: customerBalance(c.id),
    repairs: db.all('SELECT * FROM repairs WHERE customer_id = ? ORDER BY id DESC', [id]),
    invoices: db.all('SELECT * FROM invoices WHERE customer_id = ? ORDER BY id DESC', [id]),
    payments: db.all('SELECT * FROM payments WHERE party_type = ? AND party_id = ? ORDER BY id DESC', ['customer', id])
  });
}

function saveCustomer(data) {
  const values = [data.full_name || '', data.phone || '', data.phone2 || '', data.national_id || '', data.address || '', data.note || ''];
  if (data.id) {
    db.run(`UPDATE customers SET full_name=?, phone=?, phone2=?, national_id=?, address=?, note=? WHERE id=?`,
      values.concat([data.id]));
    return db.get('SELECT * FROM customers WHERE id = ?', [data.id]);
  }
  const { lastInsertRowid } = db.run(
    `INSERT INTO customers (full_name, phone, phone2, national_id, address, note, code, created_at)
     VALUES (?,?,?,?,?,?,?,?)`,
    values.concat([uniqueCode('customers', 'C'), nowISO()])
  );
  return db.get('SELECT * FROM customers WHERE id = ?', [lastInsertRowid]);
}

function saveSupplier(data) {
  if (data.id) {
    db.run('UPDATE suppliers SET name=?, phone=?, address=?, note=? WHERE id=?',
      [data.name || '', data.phone || '', data.address || '', data.note || '', data.id]);
    return db.get('SELECT * FROM suppliers WHERE id = ?', [data.id]);
  }
  const { lastInsertRowid } = db.run(
    'INSERT INTO suppliers (name, phone, address, note, created_at) VALUES (?,?,?,?,?)',
    [data.name || '', data.phone || '', data.address || '', data.note || '', nowISO()]);
  return db.get('SELECT * FROM suppliers WHERE id = ?', [lastInsertRowid]);
}

function listSuppliers({ q = '' } = {}) {
  const like = '%' + q + '%';
  return db.all(`SELECT * FROM suppliers WHERE (? = '%%' OR name LIKE ? OR phone LIKE ?) ORDER BY id DESC`,
    [like, like, like]).map((s) => Object.assign(s, {
    balance: supplierBalance(s.id),
    parts_count: (db.get('SELECT COUNT(*) n FROM parts WHERE supplier_id = ?', [s.id]) || {}).n
  }));
}

/* ------------------------------------------------------------------ *
 *  ۸) انبار
 * ------------------------------------------------------------------ */

function addStockMove(partId, type, qty, { ref_type = null, ref_id = null, note = '', date = null } = {}) {
  const part = db.get('SELECT * FROM parts WHERE id = ?', [partId]);
  if (!part) throw new Error('قطعه یافت نشد');
  const delta = type === 'out' ? -Math.abs(qty) : (type === 'in' ? Math.abs(qty) : Number(qty));
  const balance = Number(part.stock || 0) + delta;
  db.run('UPDATE parts SET stock = ? WHERE id = ?', [balance, partId]);
  db.run(`INSERT INTO stock_moves (part_id, type, qty, balance, ref_type, ref_id, note, date, created_at)
          VALUES (?,?,?,?,?,?,?,?,?)`,
  [partId, type, Math.abs(delta), balance, ref_type, ref_id, note, date || todayISO(), nowISO()]);
  return balance;
}

function listParts({ q = '', low = false } = {}) {
  const like = '%' + q + '%';
  let sql = `SELECT p.*, s.name AS supplier_name FROM parts p LEFT JOIN suppliers s ON s.id = p.supplier_id
             WHERE (? = '%%' OR p.name LIKE ? OR p.code LIKE ? OR p.barcode LIKE ? OR p.group_name LIKE ?)`;
  if (low === true || low === 'true' || low === 1) sql += ' AND p.stock <= p.min_stock';
  sql += ' ORDER BY p.id DESC';
  const rows = db.all(sql, [like, like, like, like, like]);
  return rows.map((p) => Object.assign(p, {
    stock_value_cost: Math.round((p.stock || 0) * (p.purchase_price || 0)),
    stock_value_sale: Math.round((p.stock || 0) * (p.sale_price || 0)),
    low: Number(p.stock) <= Number(p.min_stock)
  }));
}

function savePart(data) {
  const vals = [
    data.name || '', data.group_name || '', data.unit || 'عدد', data.barcode || '',
    data.location || '', data.supplier_id || null,
    Number(data.purchase_price) || 0, Number(data.sale_price) || 0, Number(data.min_stock) || 0
  ];
  if (data.id) {
    db.run(`UPDATE parts SET name=?, group_name=?, unit=?, barcode=?, location=?, supplier_id=?,
            purchase_price=?, sale_price=?, min_stock=? WHERE id=?`, vals.concat([data.id]));
    if (data.stock !== undefined && data.stock !== null && data.stock !== '') {
      const part = db.get('SELECT stock FROM parts WHERE id = ?', [data.id]);
      const diff = Number(data.stock) - Number(part.stock);
      if (diff !== 0) addStockMove(data.id, 'adjust', diff, { note: 'اصلاح از فرم ویرایش کالا' });
    }
    return db.get('SELECT * FROM parts WHERE id = ?', [data.id]);
  }
  const { lastInsertRowid } = db.run(
    `INSERT INTO parts (code, name, group_name, unit, barcode, location, supplier_id,
      purchase_price, sale_price, min_stock, stock, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,0,?)`,
    [uniqueCode('parts', 'P')].concat([data.name || ''], vals.slice(1), [nowISO()])
  );
  const opening = Number(data.stock) || 0;
  if (opening > 0) addStockMove(lastInsertRowid, 'opening', opening, { note: 'موجودی ابتدای دوره' });
  return db.get('SELECT * FROM parts WHERE id = ?', [lastInsertRowid]);
}

function adjustStock(partId, qty, note) {
  return db.tx(() => addStockMove(partId, 'adjust', Number(qty), { note: note || 'شمارش فیزیکی' }));
}

function stockMovements({ part_id = null, from = null, to = null, limit = 300 } = {}) {
  const params = [];
  let sql = `SELECT m.*, p.name AS part_name, p.code AS part_code, p.unit
             FROM stock_moves m JOIN parts p ON p.id = m.part_id WHERE 1=1`;
  if (part_id) { sql += ' AND m.part_id = ?'; params.push(part_id); }
  if (from) { sql += ' AND m.date >= ?'; params.push(from); }
  if (to) { sql += ' AND m.date <= ?'; params.push(to); }
  sql += ' ORDER BY m.id DESC LIMIT ?';
  params.push(limit);
  return db.all(sql, params);
}

/* ------------------------------------------------------------------ *
 *  ۹) تعمیرات
 * ------------------------------------------------------------------ */

const REPAIR_STATUS = {
  accepted: 'پذیرش شده',
  diagnosing: 'در حال عیب‌یابی',
  repairing: 'در حال تعمیر',
  waiting_part: 'منتظر تأمین قطعه',
  ready: 'آماده تحویل',
  delivered: 'تحویل شده',
  canceled: 'لغو شده'
};
const REPAIR_STATUS_FLOW = ['accepted', 'diagnosing', 'repairing', 'waiting_part', 'ready', 'delivered'];

function repairTotals(repair) {
  const parts = db.all('SELECT * FROM repair_parts WHERE repair_id = ?', [repair.id]);
  const partsTotal = parts.reduce((s, p) => s + Number(p.total || 0), 0);
  const partsCost = parts.reduce((s, p) => s + Number(p.cost_price || 0) * Number(p.qty || 0), 0);
  const labor = Number(repair.labor_fee || 0);
  const subtotal = labor + partsTotal;
  const discount = Number(repair.discount || 0);
  const taxable = Math.max(0, subtotal - discount);
  const tax = Math.round(taxable * (Number(repair.tax_rate || 0) / 100));
  const total = taxable + tax;
  const invoice = repair.invoice_id ? db.get('SELECT * FROM invoices WHERE id = ?', [repair.invoice_id]) : null;
  const paid = invoice ? Number(invoice.paid || 0) : 0;
  return {
    parts_total: Math.round(partsTotal), parts_cost: Math.round(partsCost),
    labor_fee: labor, subtotal: Math.round(subtotal), discount, tax,
    total: Math.round(total), paid: Math.round(paid), remaining: Math.round(total - paid),
    parts_count: parts.length
  };
}

function listRepairs({ status = '', q = '', technician = '', from = null, to = null, late = false } = {}) {
  const params = [];
  let sql = `SELECT r.*, c.full_name AS customer_name, c.phone AS customer_phone
             FROM repairs r JOIN customers c ON c.id = r.customer_id WHERE 1=1`;
  if (status) { sql += ' AND r.status = ?'; params.push(status); }
  if (technician) { sql += ' AND r.technician = ?'; params.push(technician); }
  if (from) { sql += ' AND r.received_at >= ?'; params.push(from); }
  if (to) { sql += ' AND r.received_at <= ?'; params.push(to); }
  if (q) {
    sql += ' AND (r.code LIKE ? OR c.full_name LIKE ? OR c.phone LIKE ? OR r.model LIKE ? OR r.serial LIKE ? OR r.brand LIKE ?)';
    const like = '%' + q + '%';
    params.push(like, like, like, like, like, like);
  }
  sql += ' ORDER BY r.id DESC';
  let rows = db.all(sql, params).map((r) => Object.assign(r, repairTotals(r)));
  if (late) {
    const now = Date.now();
    rows = rows.filter((r) => r.due_at && r.status !== 'delivered' && r.status !== 'canceled' &&
      new Date(r.due_at).getTime() < now);
  }
  return rows;
}

function getRepair(id) {
  const r = db.get(`SELECT r.*, c.full_name AS customer_name, c.phone AS customer_phone, c.address AS customer_address
                    FROM repairs r JOIN customers c ON c.id = r.customer_id WHERE r.id = ?`, [id]);
  if (!r) return null;
  const totals = repairTotals(r);
  return Object.assign(r, totals, {
    parts: db.all(`SELECT rp.*, p.name AS part_name, p.code AS part_code, p.unit
                   FROM repair_parts rp JOIN parts p ON p.id = rp.part_id WHERE rp.repair_id = ?`, [id]),
    history: db.all('SELECT * FROM repair_status_log WHERE repair_id = ? ORDER BY id', [id]),
    invoice: r.invoice_id ? db.get('SELECT * FROM invoices WHERE id = ?', [r.invoice_id]) : null,
    payments: db.all(`SELECT * FROM payments WHERE ref_type = 'repair' AND ref_id = ? ORDER BY id DESC`, [id])
  });
}

function getRepairByCode(code) {
  const row = db.get('SELECT id FROM repairs WHERE code = ?', [String(code || '').trim().toUpperCase()]);
  return row ? getRepair(row.id) : null;
}

function createRepair(data, user) {
  const customerId = Number(data.customer_id) ||
    (data.customer && data.customer.full_name ? saveCustomer(data.customer).id : null);
  if (!customerId) throw new Error('مشتری انتخاب نشده است');
  const code = uniqueCode('repairs', 'TRK');
  const received = data.received_at || todayISO();
  const { lastInsertRowid: id } = db.run(
    `INSERT INTO repairs (code, customer_id, device_type, brand, model, serial, accessories, problem, diagnosis,
      priority, technician, received_at, due_at, labor_fee, discount, tax_rate, warranty_days, status, photo, note, created_at, created_by)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [code, customerId, data.device_type || '', data.brand || '', data.model || '', data.serial || '',
      data.accessories || '', data.problem || '', data.diagnosis || '', data.priority || 'normal',
      data.technician || '', received, data.due_at || null,
      Number(data.labor_fee) || 0, Number(data.discount) || 0,
      Number(data.tax_rate !== undefined && data.tax_rate !== '' ? data.tax_rate : setting('tax_rate', 9)) || 0,
      Number(data.warranty_days) || 0, 'accepted', data.photo || '', data.note || '', nowISO(),
      user ? user.full_name || user.username : null]
  );
  db.run(`INSERT INTO repair_status_log (repair_id, status, note, at, user) VALUES (?,?,?,?,?)`,
    [id, 'accepted', 'ثبت پذیرش دستگاه', nowISO(), user ? user.username : 'system']);
  const repair = getRepair(id);
  sendEventSms('accepted', {
    phone: repair.customer_phone, name: repair.customer_name, ref_type: 'repair', ref_id: id,
    values: {
      name: repair.customer_name, device: deviceLabel(repair), code: repair.code,
      amount: String(repair.total), shop: setting('shop_name')
    }
  });
  return repair;
}

function deviceLabel(r) {
  return [r.device_type, r.brand, r.model].filter(Boolean).join(' ') || 'دستگاه';
}

function updateRepair(id, data) {
  const fields = ['device_type', 'brand', 'model', 'serial', 'accessories', 'problem', 'diagnosis',
    'priority', 'technician', 'received_at', 'due_at', 'labor_fee', 'discount', 'tax_rate',
    'warranty_days', 'note', 'photo', 'customer_id'];
  const sets = []; const params = [];
  fields.forEach((f) => {
    if (data[f] !== undefined) { sets.push(f + ' = ?'); params.push(data[f]); }
  });
  if (!sets.length) return getRepair(id);
  params.push(id);
  db.run(`UPDATE repairs SET ${sets.join(', ')} WHERE id = ?`, params);
  return getRepair(id);
}

function setRepairStatus(id, status, note, user, at) {
  const when = at || nowISO();
  if (!REPAIR_STATUS[status]) throw new Error('وضعیت نامعتبر است');
  const repair = getRepair(id);
  if (!repair) throw new Error('تعمیر یافت نشد');
  if (repair.status === 'delivered' && status !== 'delivered') {
    throw new Error('دستگاه تحویل شده است و وضعیت آن قابل بازگشت نیست');
  }
  db.run('UPDATE repairs SET status = ? WHERE id = ?', [status, id]);
  db.run(`INSERT INTO repair_status_log (repair_id, status, note, at, user) VALUES (?,?,?,?,?)`,
    [id, status, note || '', when, user ? user.username : 'system']);
  const updated = getRepair(id);
  const eventMap = {
    diagnosing: 'diagnosing', repairing: 'repairing', waiting_part: 'waiting_part',
    ready: 'ready', delivered: 'delivered', canceled: 'canceled'
  };
  if (eventMap[status]) {
    sendEventSms(eventMap[status], {
      phone: updated.customer_phone, name: updated.customer_name, ref_type: 'repair', ref_id: id,
      values: {
        name: updated.customer_name, device: deviceLabel(updated), code: updated.code,
        amount: String(updated.total), warranty: String(updated.warranty_days),
        shop: setting('shop_name')
      }
    });
  }
  return updated;
}

function addRepairPart(repairId, partId, qty) {
  const repair = getRepair(repairId);
  if (!repair) throw new Error('تعمیر یافت نشد');
  if (repair.status === 'delivered') throw new Error('برای دستگاه تحویل‌شده امکان ثبت قطعه نیست');
  const part = db.get('SELECT * FROM parts WHERE id = ?', [partId]);
  if (!part) throw new Error('قطعه یافت نشد');
  const q = Number(qty) || 1;
  if (Number(part.stock) < q) throw new Error(`موجودی «${part.name}» کافی نیست (موجودی: ${part.stock})`);
  return db.tx(() => {
    const unit = Number(part.sale_price) || 0;
    db.run(`INSERT INTO repair_parts (repair_id, part_id, qty, unit_price, cost_price, total, created_at)
            VALUES (?,?,?,?,?,?,?)`,
    [repairId, partId, q, unit, Number(part.purchase_price) || 0, unit * q, nowISO()]);
    addStockMove(partId, 'out', q, { ref_type: 'repair', ref_id: repairId, note: 'مصرف در تعمیر ' + repair.code });
    return getRepair(repairId);
  });
}

function removeRepairPart(usageId) {
  const usage = db.get('SELECT * FROM repair_parts WHERE id = ?', [usageId]);
  if (!usage) throw new Error('ردیف قطعه یافت نشد');
  const repair = getRepair(usage.repair_id);
  if (repair.status === 'delivered') throw new Error('دستگاه تحویل شده است');
  return db.tx(() => {
    addStockMove(usage.part_id, 'in', usage.qty, { ref_type: 'repair_return', ref_id: usage.repair_id, note: 'برگشت قطعه از تعمیر' });
    db.run('DELETE FROM repair_parts WHERE id = ?', [usageId]);
    return getRepair(usage.repair_id);
  });
}

/** تحویل دستگاه: صدور فاکتور + اسناد حسابداری */
function deliverRepair(id, { discount, tax_rate, warranty_days, note, date } = {}, user) {
  const docDate = date || todayISO();
  const repair = getRepair(id);
  if (!repair) throw new Error('تعمیر یافت نشد');
  if (repair.status === 'delivered') throw new Error('این دستگاه قبلاً تحویل شده است');
  if (discount !== undefined) db.run('UPDATE repairs SET discount = ? WHERE id = ?', [Number(discount) || 0, id]);
  if (tax_rate !== undefined) db.run('UPDATE repairs SET tax_rate = ? WHERE id = ?', [Number(tax_rate) || 0, id]);
  if (warranty_days !== undefined) db.run('UPDATE repairs SET warranty_days = ? WHERE id = ?', [Number(warranty_days) || 0, id]);
  const fresh = getRepair(id);

  return db.tx(() => {
    const no = nextDocNo('invoices', setting('invoice_prefix', 'FIX'));
    const { lastInsertRowid: invoiceId } = db.run(
      `INSERT INTO invoices (no, customer_id, repair_id, date, subtotal, discount, tax, total, paid, status, note, created_at)
       VALUES (?,?,?,?,?,?,?,?,0,'unpaid',?,?)`,
      [no, fresh.customer_id, id, docDate, fresh.subtotal, fresh.discount, fresh.tax, fresh.total,
        note || ('فاکتور تعمیر ' + fresh.code), nowISO()]
    );
    if (fresh.labor_fee > 0) {
      db.run(`INSERT INTO invoice_items (invoice_id, kind, description, qty, unit_price, total, cost)
              VALUES (?,?,?,?,?,?,?)`,
      [invoiceId, 'service', `دستمزد تعمیر ${deviceLabel(fresh)}`, 1, fresh.labor_fee, fresh.labor_fee, 0]);
    }
    fresh.parts.forEach((p) => {
      db.run(`INSERT INTO invoice_items (invoice_id, kind, description, qty, unit_price, total, cost)
              VALUES (?,?,?,?,?,?,?)`,
      [invoiceId, 'part', p.part_name, p.qty, p.unit_price, p.total, p.cost_price * p.qty]);
    });
    // سند حسابداری فروش
    const lines = [
      { account_code: ACC.AR, debit: fresh.total, description: 'بدهی مشتری — ' + no },
      { account_code: ACC.REV_SERVICE, credit: fresh.labor_fee, description: 'درآمد تعمیرات' },
      { account_code: ACC.REV_PARTS, credit: fresh.parts_total, description: 'درآمد قطعات' }
    ];
    if (fresh.discount > 0) lines.push({ account_code: ACC.DISCOUNT, debit: fresh.discount, description: 'تخفیف فروش' });
    if (fresh.tax > 0) lines.push({ account_code: ACC.VAT_OUT, credit: fresh.tax, description: 'مالیات بر ارزش افزوده' });
    // COGS
    if (fresh.parts_cost > 0) {
      lines.push({ account_code: ACC.COGS, debit: fresh.parts_cost, description: 'بهای تمام‌شده قطعات' });
      lines.push({ account_code: ACC.INVENTORY, credit: fresh.parts_cost, description: 'خروج قطعه از انبار' });
    }
    postEntry({
      date: docDate, description: `فاکتور ${no} — تعمیر ${fresh.code}`, lines,
      ref_type: 'invoice', ref_id: invoiceId, by: user ? user.username : 'system'
    });
    db.run(`UPDATE repairs SET status='delivered', invoice_id=?, delivered_at=? WHERE id = ?`,
      [invoiceId, docDate, id]);
    db.run(`INSERT INTO repair_status_log (repair_id, status, note, at, user) VALUES (?,?,?,?,?)`,
      [id, 'delivered', 'تحویل دستگاه و صدور فاکتور ' + no, docDate, user ? user.username : 'system']);
    return { repair: getRepair(id), invoice: getInvoice(invoiceId) };
  });
}

/** دریافت وجه از مشتری بابت تعمیر */
function receiveRepairPayment(id, { amount, method = 'cash', bank = '', cheque_no = '', due_date = null, note = '', date }, user) {
  const payDate = date || todayISO();
  const repair = getRepair(id);
  if (!repair) throw new Error('تعمیر یافت نشد');
  if (!repair.invoice_id) throw new Error('ابتدا باید دستگاه تحویل و فاکتور صادر شود');
  const invoice = getInvoice(repair.invoice_id);
  const remaining = invoice.total - invoice.paid;
  const value = Math.round(Number(amount) || 0);
  if (value <= 0) throw new Error('مبلغ پرداخت نامعتبر است');
  if (value > remaining + 1) throw new Error(`مبلغ از باقی‌مانده فاکتور (${Math.round(remaining)} تومان) بیشتر است`);

  return db.tx(() => {
    const no = nextDocNo('payments', 'RC');
    const debitAccount = method === 'cash' ? ACC.CASH : method === 'bank' ? ACC.BANK : ACC.CHEQUES_IN;
    const { lastInsertRowid: payId } = db.run(
      `INSERT INTO payments (no, kind, method, party_type, party_id, amount, date, bank, cheque_no, due_date,
        ref_type, ref_id, note, created_at, created_by)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [no, 'receipt', method, 'customer', repair.customer_id, value, payDate, bank, cheque_no, due_date,
        'repair', id, note, nowISO(), user ? user.username : 'system']
    );
    postEntry({
      date: payDate, description: `دریافت وجه ${no} — ${repair.code}`,
      lines: [
        { account_code: debitAccount, debit: value, description: method === 'cash' ? 'دریافت نقدی' : method === 'bank' ? 'واریز بانکی' : 'چک دریافتی' },
        { account_code: ACC.AR, credit: value, description: 'کاهش بدهی مشتری' }
      ],
      ref_type: 'payment', ref_id: payId, by: user ? user.username : 'system'
    });
    const paid = invoice.paid + value;
    db.run('UPDATE invoices SET paid = ?, status = ? WHERE id = ?',
      [paid, paid >= invoice.total - 1 ? 'paid' : 'partial', invoice.id]);
    sendEventSms('payment', {
      phone: repair.customer_phone, name: repair.customer_name, ref_type: 'repair', ref_id: id,
      values: { name: repair.customer_name, amount: String(value), code: repair.code, shop: setting('shop_name') }
    });
    return { payment: db.get('SELECT * FROM payments WHERE id = ?', [payId]), repair: getRepair(id), invoice: getInvoice(invoice.id) };
  });
}

/* ------------------------------------------------------------------ *
 *  ۱۰) فاکتورها و دریافتی/پرداختی
 * ------------------------------------------------------------------ */

function getInvoice(id) {
  const inv = db.get(`SELECT i.*, c.full_name AS customer_name, c.phone AS customer_phone, c.address AS customer_address
                      FROM invoices i LEFT JOIN customers c ON c.id = i.customer_id WHERE i.id = ?`, [id]);
  if (!inv) return null;
  return Object.assign(inv, {
    items: db.all('SELECT * FROM invoice_items WHERE invoice_id = ?', [id]),
    payments: db.all(`SELECT * FROM payments WHERE party_type='customer' AND party_id = ?
                      AND (ref_type='repair' OR ref_type='invoice') ORDER BY id DESC`, [inv.customer_id]),
    repair: inv.repair_id ? db.get('SELECT * FROM repairs WHERE id = ?', [inv.repair_id]) : null
  });
}

function listInvoices({ from = null, to = null, status = '', q = '' } = {}) {
  const params = [];
  let sql = `SELECT i.*, c.full_name AS customer_name, r.code AS repair_code
             FROM invoices i LEFT JOIN customers c ON c.id = i.customer_id
             LEFT JOIN repairs r ON r.id = i.repair_id WHERE 1=1`;
  if (from) { sql += ' AND i.date >= ?'; params.push(from); }
  if (to) { sql += ' AND i.date <= ?'; params.push(to); }
  if (status) { sql += ' AND i.status = ?'; params.push(status); }
  if (q) { sql += ' AND (i.no LIKE ? OR c.full_name LIKE ?)'; params.push('%' + q + '%', '%' + q + '%'); }
  sql += ' ORDER BY i.id DESC';
  return db.all(sql, params).map((i) => Object.assign(i, { remaining: Math.round(i.total - i.paid) }));
}

function createPayment(data, user) {
  const value = Math.round(Number(data.amount) || 0);
  if (value <= 0) throw new Error('مبلغ نامعتبر است');
  const kind = data.kind === 'payment' ? 'payment' : 'receipt';
  const method = ['cash', 'bank', 'cheque'].includes(data.method) ? data.method : 'cash';
  return db.tx(() => {
    const prefix = kind === 'receipt' ? 'RC' : 'PY';
    const no = nextDocNo('payments', prefix);
    const { lastInsertRowid: payId } = db.run(
      `INSERT INTO payments (no, kind, method, party_type, party_id, amount, date, bank, cheque_no, due_date,
        ref_type, ref_id, note, created_at, created_by)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [no, kind, method, data.party_type || 'other', data.party_id || null, value,
        data.date || todayISO(), data.bank || '', data.cheque_no || '', data.due_date || null,
        data.ref_type || null, data.ref_id || null, data.note || '', nowISO(), user ? user.username : 'system']
    );
    const cashAcc = method === 'cash' ? ACC.CASH : method === 'bank' ? ACC.BANK
      : (kind === 'receipt' ? ACC.CHEQUES_IN : ACC.CHEQUES_OUT);
    const partyAcc = data.party_type === 'supplier' ? ACC.AP : ACC.AR;
    const lines = kind === 'receipt'
      ? [{ account_code: cashAcc, debit: value, description: 'دریافت وجه' },
         { account_code: partyAcc, credit: value, description: 'تسویه بدهی مشتری' }]
      : [{ account_code: partyAcc, debit: value, description: 'پرداخت به تأمین‌کننده' },
         { account_code: cashAcc, credit: value, description: 'پرداخت وجه' }];
    postEntry({
      date: data.date || todayISO(),
      description: `${kind === 'receipt' ? 'دریافت' : 'پرداخت'} ${no}`,
      lines, ref_type: 'payment', ref_id: payId, by: user ? user.username : 'system'
    });
    if (kind === 'receipt' && data.party_type === 'customer' && data.party_id) {
      settleCustomerInvoices(data.party_id, value);
    }
    if (kind === 'payment' && data.party_type === 'supplier' && data.party_id) {
      settleSupplierPurchases(data.party_id, value);
    }
    return db.get('SELECT * FROM payments WHERE id = ?', [payId]);
  });
}

function settleCustomerInvoices(customerId, amount) {
  let left = amount;
  const invoices = db.all(`SELECT * FROM invoices WHERE customer_id = ? AND paid < total ORDER BY id`, [customerId]);
  invoices.forEach((inv) => {
    if (left <= 0) return;
    const rem = inv.total - inv.paid;
    const apply = Math.min(rem, left);
    const paid = inv.paid + apply;
    db.run('UPDATE invoices SET paid = ?, status = ? WHERE id = ?',
      [paid, paid >= inv.total - 1 ? 'paid' : 'partial', inv.id]);
    left -= apply;
  });
}

function settleSupplierPurchases(supplierId, amount) {
  let left = amount;
  const rows = db.all('SELECT * FROM purchases WHERE supplier_id = ? AND paid < total ORDER BY id', [supplierId]);
  rows.forEach((p) => {
    if (left <= 0) return;
    const rem = p.total - p.paid;
    const apply = Math.min(rem, left);
    db.run('UPDATE purchases SET paid = ? WHERE id = ?', [p.paid + apply, p.id]);
    left -= apply;
  });
}

function listPayments({ from = null, to = null, kind = '', limit = 300 } = {}) {
  const params = [];
  let sql = `SELECT * FROM payments WHERE 1=1`;
  if (from) { sql += ' AND date >= ?'; params.push(from); }
  if (to) { sql += ' AND date <= ?'; params.push(to); }
  if (kind) { sql += ' AND kind = ?'; params.push(kind); }
  sql += ' ORDER BY id DESC LIMIT ?';
  params.push(limit);
  return db.all(sql, params).map((p) => {
    let party = '';
    if (p.party_type === 'customer' && p.party_id) party = (db.get('SELECT full_name n FROM customers WHERE id = ?', [p.party_id]) || {}).n;
    else if (p.party_type === 'supplier' && p.party_id) party = (db.get('SELECT name n FROM suppliers WHERE id = ?', [p.party_id]) || {}).n;
    return Object.assign(p, { party_name: party || '—' });
  });
}

/* ------------------------------------------------------------------ *
 *  ۱۱) خرید
 * ------------------------------------------------------------------ */

function createPurchase(data, user) {
  const items = (data.items || []).filter((i) => i.part_id && Number(i.qty) > 0);
  if (!items.length) throw new Error('هیچ قلمی در فاکتور خرید نیست');
  return db.tx(() => {
    const subtotal = items.reduce((s, i) => s + Number(i.qty) * Number(i.unit_cost || 0), 0);
    const discount = Number(data.discount) || 0;
    const tax = Number(data.tax) || 0;
    const total = Math.round(subtotal - discount + tax);
    const paid = data.method === 'credit' ? Number(data.paid) || 0 : Math.min(Number(data.paid) || total, total);
    const no = nextDocNo('purchases', 'PR');
    const { lastInsertRowid: id } = db.run(
      `INSERT INTO purchases (no, supplier_id, date, subtotal, discount, tax, total, paid, method, note, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [no, data.supplier_id || null, data.date || todayISO(), Math.round(subtotal), discount, tax, total,
        Math.round(paid), data.method || 'credit', data.note || '', nowISO()]
    );
    items.forEach((i) => {
      const part = db.get('SELECT * FROM parts WHERE id = ?', [i.part_id]);
      if (!part) throw new Error('قطعه یافت نشد');
      const lineTotal = Math.round(Number(i.qty) * Number(i.unit_cost || 0));
      db.run(`INSERT INTO purchase_items (purchase_id, part_id, qty, unit_cost, total) VALUES (?,?,?,?,?)`,
        [id, i.part_id, Number(i.qty), Number(i.unit_cost || 0), lineTotal]);
      addStockMove(i.part_id, 'in', Number(i.qty), { ref_type: 'purchase', ref_id: id, note: 'خرید ' + no, date: data.date });
      if (Number(i.unit_cost) > 0) {
        db.run('UPDATE parts SET purchase_price = ? WHERE id = ?', [Number(i.unit_cost), i.part_id]);
      }
    });
    const lines = [];
    lines.push({ account_code: ACC.INVENTORY, debit: Math.round(subtotal - discount), description: 'افزایش موجودی انبار' });
    if (tax > 0) lines.push({ account_code: ACC.VAT_IN, debit: tax, description: 'مالیات بر ارزش افزوده خرید' });
    lines.push({ account_code: ACC.AP, credit: total, description: 'بدهی به تأمین‌کننده' });
    if (paid > 0) {
      lines.push({ account_code: ACC.AP, debit: Math.round(paid), description: 'پرداخت نقدی خرید' });
      const cashAcc = data.method === 'bank' ? ACC.BANK : ACC.CASH;
      lines.push({ account_code: cashAcc, credit: Math.round(paid), description: 'پرداخت وجه خرید' });
    }
    postEntry({
      date: data.date || todayISO(), description: `فاکتور خرید ${no}`, lines,
      ref_type: 'purchase', ref_id: id, by: user ? user.username : 'system'
    });
    return getPurchase(id);
  });
}

function getPurchase(id) {
  const p = db.get(`SELECT p.*, s.name AS supplier_name FROM purchases p
                    LEFT JOIN suppliers s ON s.id = p.supplier_id WHERE p.id = ?`, [id]);
  if (!p) return null;
  return Object.assign(p, {
    items: db.all(`SELECT pi.*, pa.name AS part_name, pa.code AS part_code, pa.unit
                   FROM purchase_items pi JOIN parts pa ON pa.id = pi.part_id WHERE pi.purchase_id = ?`, [id]),
    remaining: Math.round(p.total - p.paid)
  });
}

function listPurchases({ from = null, to = null } = {}) {
  const params = [];
  let sql = `SELECT p.*, s.name AS supplier_name FROM purchases p
             LEFT JOIN suppliers s ON s.id = p.supplier_id WHERE 1=1`;
  if (from) { sql += ' AND p.date >= ?'; params.push(from); }
  if (to) { sql += ' AND p.date <= ?'; params.push(to); }
  sql += ' ORDER BY p.id DESC';
  return db.all(sql, params).map((p) => Object.assign(p, { remaining: Math.round(p.total - p.paid) }));
}

/* ------------------------------------------------------------------ *
 *  ۱۲) هزینه‌ها
 * ------------------------------------------------------------------ */

function createExpense(data, user) {
  const amount = Math.round(Number(data.amount) || 0);
  if (amount <= 0) throw new Error('مبلغ هزینه نامعتبر است');
  const account = data.account_code || '5120';
  return db.tx(() => {
    const { lastInsertRowid: id } = db.run(
      `INSERT INTO expenses (date, title, account_code, amount, method, note, created_at) VALUES (?,?,?,?,?,?,?)`,
      [data.date || todayISO(), data.title || 'هزینه', account, amount, data.method || 'cash', data.note || '', nowISO()]
    );
    const cashAcc = data.method === 'bank' ? ACC.BANK : ACC.CASH;
    postEntry({
      date: data.date || todayISO(), description: 'هزینه: ' + (data.title || ''),
      lines: [
        { account_code: account, debit: amount, description: data.title || 'هزینه جاری' },
        { account_code: cashAcc, credit: amount, description: 'پرداخت هزینه' }
      ],
      ref_type: 'expense', ref_id: id, by: user ? user.username : 'system'
    });
    return db.get('SELECT * FROM expenses WHERE id = ?', [id]);
  });
}

function listExpenses({ from = null, to = null } = {}) {
  const params = [];
  let sql = `SELECT e.*, a.name AS account_name FROM expenses e LEFT JOIN accounts a ON a.code = e.account_code WHERE 1=1`;
  if (from) { sql += ' AND e.date >= ?'; params.push(from); }
  if (to) { sql += ' AND e.date <= ?'; params.push(to); }
  sql += ' ORDER BY e.id DESC';
  return db.all(sql, params);
}

/* ------------------------------------------------------------------ *
 *  ۱۳) حقوق و دستمزد
 * ------------------------------------------------------------------ */

function listPersonnel() {
  return db.all('SELECT * FROM personnel ORDER BY id');
}

function savePersonnel(data) {
  if (data.id) {
    db.run(`UPDATE personnel SET full_name=?, position=?, phone=?, base_salary=?, insurance_rate=?, hire_date=?, active=? WHERE id=?`,
      [data.full_name || '', data.position || '', data.phone || '', Number(data.base_salary) || 0,
        Number(data.insurance_rate) || 0.07, data.hire_date || null, data.active ? 1 : 0, data.id]);
    return db.get('SELECT * FROM personnel WHERE id = ?', [data.id]);
  }
  const { lastInsertRowid: id } = db.run(
    `INSERT INTO personnel (full_name, position, phone, base_salary, insurance_rate, hire_date, active, created_at)
     VALUES (?,?,?,?,?,?,?,?)`,
    [data.full_name || '', data.position || '', data.phone || '', Number(data.base_salary) || 0,
      Number(data.insurance_rate) || 0.07, data.hire_date || null, data.active === false ? 0 : 1, nowISO()]
  );
  return db.get('SELECT * FROM personnel WHERE id = ?', [id]);
}

function createPayslip(data, user) {
  const person = db.get('SELECT * FROM personnel WHERE id = ?', [data.personnel_id]);
  if (!person) throw new Error('پرسنل یافت نشد');
  const base = Number(data.base !== undefined ? data.base : person.base_salary) || 0;
  const benefits = Number(data.benefits) || 0;
  const deductions = Number(data.deductions) || 0;
  const rate = Number(data.insurance_rate !== undefined ? data.insurance_rate : person.insurance_rate) || 0;
  const insurance = Math.round(base * rate);
  const net = Math.round(base + benefits - insurance - deductions);
  return db.tx(() => {
    const { lastInsertRowid: id } = db.run(
      `INSERT INTO payslips (personnel_id, month, base, benefits, deductions, insurance, net, paid, note, created_at)
       VALUES (?,?,?,?,?,?,?,0,?,?)`,
      [person.id, data.month || J.formatJalali(new Date()), base, benefits, deductions, insurance, net, data.note || '', nowISO()]
    );
    postEntry({
      date: data.date || todayISO(), description: `فیش حقوقی ${person.full_name} — ${data.month || ''}`,
      lines: [
        { account_code: ACC.SALARY_EXP, debit: base + benefits, description: 'هزینه حقوق و مزایا' },
        { account_code: ACC.INSURANCE, credit: insurance, description: 'بیمه سهم کارمند' },
        { account_code: ACC.OTHER_DEDUCT, credit: deductions, description: 'کسورات پرسنلی' },
        { account_code: ACC.SALARY, credit: net, description: 'حقوق پرداختنی (خالص)' }
      ],
      ref_type: 'payslip', ref_id: id, by: user ? user.username : 'system'
    });
    return db.get('SELECT * FROM payslips WHERE id = ?', [id]);
  });
}

function payPayslip(id, user) {
  const slip = db.get('SELECT ps.*, p.full_name FROM payslips ps JOIN personnel p ON p.id = ps.personnel_id WHERE ps.id = ?', [id]);
  if (!slip) throw new Error('فیش یافت نشد');
  if (slip.paid) throw new Error('این فیش قبلاً پرداخت شده است');
  return db.tx(() => {
    db.run('UPDATE payslips SET paid = 1, paid_at = ? WHERE id = ?', [nowISO(), id]);
    postEntry({
      date: todayISO(), description: `پرداخت حقوق ${slip.full_name}`,
      lines: [
        { account_code: ACC.SALARY, debit: slip.net, description: 'تسویه حقوق پرداختنی' },
        { account_code: ACC.BANK, credit: slip.net, description: 'واریز حقوق به بانک' }
      ],
      ref_type: 'payslip', ref_id: id, by: user ? user.username : 'system'
    });
    return db.get('SELECT * FROM payslips WHERE id = ?', [id]);
  });
}

function listPayslips({ month = '' } = {}) {
  const params = [];
  let sql = `SELECT ps.*, p.full_name, p.position FROM payslips ps JOIN personnel p ON p.id = ps.personnel_id WHERE 1=1`;
  if (month) { sql += ' AND ps.month = ?'; params.push(month); }
  sql += ' ORDER BY ps.id DESC';
  return db.all(sql, params);
}

/* ------------------------------------------------------------------ *
 *  ۱۴) گزارش‌ها
 * ------------------------------------------------------------------ */

function journal({ from = null, to = null, limit = 200, account = null } = {}) {
  const params = [];
  let sql = `SELECT e.* FROM entries e WHERE 1=1`;
  if (account) sql += ' AND EXISTS (SELECT 1 FROM entry_lines l WHERE l.entry_id = e.id AND l.account_code = ?)';
  if (account) params.push(account);
  if (from) { sql += ' AND e.date >= ?'; params.push(from); }
  if (to) { sql += ' AND e.date <= ?'; params.push(to); }
  sql += ' ORDER BY e.id DESC LIMIT ?';
  params.push(limit);
  const entries = db.all(sql, params);
  return entries.map((e) => Object.assign(e, {
    lines: db.all(`SELECT l.*, a.name AS account_name FROM entry_lines l
                   LEFT JOIN accounts a ON a.code = l.account_code WHERE l.entry_id = ? ORDER BY l.id`, [e.id]),
    total: Math.round(db.get('SELECT COALESCE(SUM(debit),0) s FROM entry_lines WHERE entry_id = ?', [e.id]).s)
  }));
}

function trialBalance({ from = null, to = null } = {}) {
  const params = [];
  let where = '1=1';
  if (from) { where += ' AND e.date >= ?'; params.push(from); }
  if (to) { where += ' AND e.date <= ?'; params.push(to); }
  const rows = db.all(`SELECT a.code, a.name, a.type, a.side,
      COALESCE(SUM(l.debit),0) AS debit, COALESCE(SUM(l.credit),0) AS credit
    FROM accounts a LEFT JOIN entry_lines l ON l.account_code = a.code
    LEFT JOIN entries e ON e.id = l.entry_id AND ${where}
    GROUP BY a.code ORDER BY a.code`, params);
  const lines = rows.map((r) => {
    const net = r.side === 'debit' ? r.debit - r.credit : r.credit - r.debit;
    return Object.assign(r, {
      debit: Math.round(r.debit), credit: Math.round(r.credit),
      balance: Math.round(net), balance_side: net >= 0 ? r.side : (r.side === 'debit' ? 'credit' : 'debit')
    });
  }).filter((r) => r.debit || r.credit);
  const totals = lines.reduce((acc, r) => ({
    debit: acc.debit + r.debit, credit: acc.credit + r.credit,
    debitBalance: acc.debitBalance + (r.balance > 0 && r.balance_side === 'debit' ? r.balance : 0),
    creditBalance: acc.creditBalance + (r.balance > 0 && r.balance_side === 'credit' ? r.balance : 0)
  }), { debit: 0, credit: 0, debitBalance: 0, creditBalance: 0 });
  return { lines, totals, balanced: Math.abs(totals.debit - totals.credit) < 1 };
}

function incomeStatement({ from = null, to = null } = {}) {
  const rows = db.all(`SELECT a.code, a.name, a.type, a.side,
      COALESCE(SUM(l.debit),0) AS debit, COALESCE(SUM(l.credit),0) AS credit
    FROM accounts a JOIN entry_lines l ON l.account_code = a.code
    JOIN entries e ON e.id = l.entry_id
    WHERE a.type IN ('revenue','expense')
      ${from ? 'AND e.date >= ?' : ''} ${to ? 'AND e.date <= ?' : ''}
    GROUP BY a.code ORDER BY a.code`,
  [from, to].filter(Boolean));
  const revenue = rows.filter((r) => r.type === 'revenue')
    .map((r) => ({ code: r.code, name: r.name, amount: Math.round(r.credit - r.debit) }))
    .filter((r) => r.amount !== 0);
  const expense = rows.filter((r) => r.type === 'expense')
    .map((r) => ({ code: r.code, name: r.name, amount: Math.round(r.debit - r.credit) }))
    .filter((r) => r.amount !== 0);
  const totalRevenue = revenue.reduce((s, r) => s + r.amount, 0);
  const totalExpense = expense.reduce((s, r) => s + r.amount, 0);
  return {
    revenue, expense, totalRevenue, totalExpense,
    netProfit: totalRevenue - totalExpense,
    margin: totalRevenue ? Math.round(((totalRevenue - totalExpense) / totalRevenue) * 1000) / 10 : 0
  };
}

function balanceSheet({ to = null } = {}) {
  const rows = db.all(`SELECT a.code, a.name, a.type, a.side,
      COALESCE(SUM(l.debit),0) AS debit, COALESCE(SUM(l.credit),0) AS credit
    FROM accounts a LEFT JOIN entry_lines l ON l.account_code = a.code
    LEFT JOIN entries e ON e.id = l.entry_id ${to ? 'AND e.date <= ?' : ''}
    WHERE a.type IN ('asset','liability','equity')
    GROUP BY a.code ORDER BY a.code`, to ? [to] : []);
  const pick = (type) => rows.filter((r) => r.type === type).map((r) => {
    const raw = type === 'asset' ? r.debit - r.credit : r.credit - r.debit;
    return { code: r.code, name: r.name, amount: Math.round(raw) };
  }).filter((r) => r.amount !== 0);
  const assets = pick('asset');
  const liabilities = pick('liability');
  const equity = pick('equity');
  // سود انباشته محاسبه‌نشده به حقوق صاحبان اضافه می‌شود
  const is = incomeStatement({ to });
  const totalAssets = assets.reduce((s, r) => s + r.amount, 0);
  const totalLiabilities = liabilities.reduce((s, r) => s + r.amount, 0);
  const equityRows = equity.concat([{ code: '—', name: 'سود (زیان) دوره', amount: is.netProfit }]);
  const totalEquity = equityRows.reduce((s, r) => s + r.amount, 0);
  return {
    assets, liabilities, equity: equityRows, totalAssets, totalLiabilities, totalEquity,
    balanced: Math.abs(totalAssets - (totalLiabilities + totalEquity)) < 2,
    diff: Math.round(totalAssets - (totalLiabilities + totalEquity))
  };
}

function ledger({ account_code, from = null, to = null }) {
  const acc = db.get('SELECT * FROM accounts WHERE code = ?', [account_code]);
  if (!acc) throw new Error('حساب یافت نشد');
  const params = [account_code];
  let sql = `SELECT l.*, e.date, e.no, e.description AS entry_desc FROM entry_lines l
             JOIN entries e ON e.id = l.entry_id WHERE l.account_code = ?`;
  if (from) { sql += ' AND e.date >= ?'; params.push(from); }
  if (to) { sql += ' AND e.date <= ?'; params.push(to); }
  sql += ' ORDER BY e.date, e.id';
  let running = 0;
  const lines = db.all(sql, params).map((l) => {
    const delta = acc.side === 'debit' ? l.debit - l.credit : l.credit - l.debit;
    running += delta;
    return Object.assign(l, { running: Math.round(running) });
  });
  return { account: acc, lines, balance: Math.round(running) };
}

function inventoryReport() {
  const parts = listParts({});
  const totalCost = parts.reduce((s, p) => s + p.stock_value_cost, 0);
  const totalSale = parts.reduce((s, p) => s + p.stock_value_sale, 0);
  return { parts, totalCost: Math.round(totalCost), totalSale: Math.round(totalSale), count: parts.length };
}

function repairsReport({ from = null, to = null } = {}) {
  const rows = listRepairs({ from, to });
  const byStatus = {};
  const byType = {};
  const byTech = {};
  rows.forEach((r) => {
    byStatus[r.status] = (byStatus[r.status] || 0) + 1;
    const t = r.device_type || 'نامشخص';
    byType[t] = (byType[t] || 0) + 1;
    const tech = r.technician || 'نامشخص';
    byTech[tech] = byTech[tech] || { count: 0, delivered: 0, revenue: 0 };
    byTech[tech].count += 1;
    if (r.status === 'delivered') { byTech[tech].delivered += 1; byTech[tech].revenue += r.total; }
  });
  return {
    count: rows.length,
    delivered: rows.filter((r) => r.status === 'delivered').length,
    inProgress: rows.filter((r) => !['delivered', 'canceled'].includes(r.status)).length,
    revenue: Math.round(rows.filter((r) => r.status === 'delivered').reduce((s, r) => s + r.total, 0)),
    byStatus, byType, byTech,
    statusLabels: REPAIR_STATUS
  };
}

function dashboard() {
  const month = J.currentJalaliMonthRange(0);
  const from = month.start.toISOString();
  const to = month.end.toISOString();
  const is = incomeStatement({ from, to });
  const repairs = listRepairs({});
  const inProgress = repairs.filter((r) => !['delivered', 'canceled'].includes(r.status));
  const lateRepairs = inProgress.filter((r) => r.due_at && new Date(r.due_at) < new Date());
  const lowStock = listParts({ low: true });
  const receivables = db.get(`SELECT COALESCE(SUM(total - paid),0) s FROM invoices WHERE paid < total`).s;
  const payables = db.get(`SELECT COALESCE(SUM(total - paid),0) s FROM purchases WHERE paid < total`).s;
  const cash = accountBalance(ACC.CASH) + accountBalance(ACC.BANK);

  const months = J.lastJalaliMonths(6).map((m) => {
    const ins = incomeStatement({ from: m.start.toISOString(), to: m.end.toISOString() });
    return { label: m.label, key: `${m.jy}/${String(m.jm).padStart(2, '0')}`, revenue: ins.totalRevenue, expense: ins.totalExpense, profit: ins.netProfit };
  });

  const topParts = db.all(`SELECT p.name, SUM(rp.qty) qty, SUM(rp.total) amount
    FROM repair_parts rp JOIN parts p ON p.id = rp.part_id GROUP BY p.id ORDER BY qty DESC LIMIT 6`);

  const statusCounts = {};
  Object.keys(REPAIR_STATUS).forEach((s) => { statusCounts[s] = repairs.filter((r) => r.status === s).length; });

  return {
    month_label: month.label,
    revenue_month: is.totalRevenue,
    expense_month: is.totalExpense,
    profit_month: is.netProfit,
    repairs_total: repairs.length,
    repairs_in_progress: inProgress.length,
    repairs_delivered_month: repairs.filter((r) => r.status === 'delivered' && r.delivered_at && r.delivered_at >= from).length,
    receivables: Math.round(receivables),
    payables: Math.round(payables),
    cash: Math.round(cash),
    low_stock_count: lowStock.length,
    low_stock: lowStock.slice(0, 6),
    late_repairs: lateRepairs.length,
    late_list: lateRepairs.slice(0, 5),
    months, top_parts: topParts, status_counts: statusCounts,
    status_labels: REPAIR_STATUS,
    recent_repairs: repairs.slice(0, 6),
    requests_new: (db.get(`SELECT COUNT(*) n FROM requests WHERE status='new'`) || { n: 0 }).n
  };
}

/* ------------------------------------------------------------------ *
 *  ۱۵) کاربران و نشست‌ها
 * ------------------------------------------------------------------ */

function verifyLogin(username, password) {
  const user = db.get('SELECT * FROM users WHERE username = ? AND active = 1', [String(username || '').trim()]);
  if (!user) return null;
  if (hashPassword(password, user.salt) !== user.password_hash) return null;
  return user;
}

function createSession(user, ip, agent) {
  const token = crypto.randomBytes(24).toString('hex');
  const ttlHours = Number(process.env.SESSION_TTL_HOURS) > 0 ? Number(process.env.SESSION_TTL_HOURS) : 72;
  const expires = new Date(Date.now() + ttlHours * 3600 * 1000).toISOString();
  db.run('INSERT INTO sessions (token, user_id, created_at, expires_at, ip, agent) VALUES (?,?,?,?,?,?)',
    [token, user.id, nowISO(), expires, ip || null, agent || null]);
  return { token, expires_at: expires };
}

function sessionUser(token) {
  if (!token) return null;
  const s = db.get('SELECT * FROM sessions WHERE token = ?', [token]);
  if (!s) return null;
  if (s.expires_at < nowISO()) { db.run('DELETE FROM sessions WHERE token = ?', [token]); return null; }
  const user = db.get('SELECT id, username, full_name, role, phone, active FROM users WHERE id = ?', [s.user_id]);
  return user || null;
}

function destroySession(token) { db.run('DELETE FROM sessions WHERE token = ?', [token]); }

function listUsers() {
  return db.all('SELECT id, username, full_name, role, phone, active, created_at FROM users ORDER BY id')
    .map((u) => Object.assign(u, { role_label: ROLE_LABEL[u.role] || u.role }));
}

function saveUser(data) {
  const role = Object.keys(ROLE_LABEL).includes(data.role) ? data.role : 'paziresh';
  if (data.id) {
    db.run('UPDATE users SET full_name=?, role=?, phone=?, active=? WHERE id=?',
      [data.full_name || '', role, data.phone || '', data.active === false ? 0 : 1, data.id]);
    if (data.password) {
      const salt = makeSalt();
      db.run('UPDATE users SET salt=?, password_hash=? WHERE id=?', [salt, hashPassword(data.password, salt), data.id]);
    }
    return db.get('SELECT id, username, full_name, role, phone, active FROM users WHERE id = ?', [data.id]);
  }
  if (!data.username || !data.password) throw new Error('نام کاربری و رمز عبور لازم است');
  if (db.get('SELECT id FROM users WHERE username = ?', [data.username])) throw new Error('این نام کاربری قبلاً ثبت شده است');
  const salt = makeSalt();
  const { lastInsertRowid: id } = db.run(
    `INSERT INTO users (username, password_hash, salt, full_name, role, phone, active, created_at)
     VALUES (?,?,?,?,?,?,?,?)`,
    [data.username, hashPassword(data.password, salt), salt, data.full_name || data.username, role,
      data.phone || '', data.active === false ? 0 : 1, nowISO()]
  );
  return db.get('SELECT id, username, full_name, role, phone, active FROM users WHERE id = ?', [id]);
}

function can(user, permission) {
  if (!user) return false;
  const perms = ROLE_PERMISSIONS[user.role] || [];
  if (perms.includes('*')) return true;
  if (perms.includes(permission)) return true;
  const head = permission.split(':')[0];
  if (perms.includes(head)) return true;
  // دسترسی read همراهش می‌آید
  if (perms.includes(head + ':read') && permission.split(':')[1] === 'read') return true;
  return false;
}

/* ------------------------------------------------------------------ *
 *  ۱۶) درخواست‌های آنلاین
 * ------------------------------------------------------------------ */

function createRequest(data) {
  const code = uniqueCode('requests', 'REQ');
  const { lastInsertRowid: id } = db.run(
    `INSERT INTO requests (code, name, phone, device_type, problem, status, note, created_at)
     VALUES (?,?,?,?,?,'new',?,?)`,
    [code, data.name || '', data.phone || '', data.device_type || '', data.problem || '',
      data.note || '', nowISO()]
  );
  sendEventSms('online_request', {
    phone: data.phone, name: data.name, ref_type: 'request', ref_id: id,
    values: { name: data.name || 'مشتری', code, device: data.device_type || 'دستگاه', shop: setting('shop_name') }
  });
  return db.get('SELECT * FROM requests WHERE id = ?', [id]);
}

function listRequests({ status = '' } = {}) {
  const params = [];
  let sql = 'SELECT * FROM requests WHERE 1=1';
  if (status) { sql += ' AND status = ?'; params.push(status); }
  sql += ' ORDER BY id DESC';
  return db.all(sql, params);
}

function updateRequest(id, { status, note }) {
  db.run('UPDATE requests SET status = COALESCE(?, status), note = COALESCE(?, note) WHERE id = ?',
    [status || null, note || null, id]);
  return db.get('SELECT * FROM requests WHERE id = ?', [id]);
}

/* ------------------------------------------------------------------ *
 *  ۱۷) رهگیری عمومی
 * ------------------------------------------------------------------ */

/** پوشاندن بخشی از شماره موبایل برای صفحه‌ی عمومی رهگیری */
function maskPhone(phone) {
  const pretty = smsClient.prettyPhone(phone);
  if (!pretty) return '';
  return pretty.slice(0, 4) + '***' + pretty.slice(-4);
}

function publicTracking(code) {
  const repair = getRepairByCode(code);
  if (!repair) return null;
  const steps = REPAIR_STATUS_FLOW.map((s) => ({
    key: s, label: REPAIR_STATUS[s],
    done: repair.history.some((h) => h.status === s),
    at: (repair.history.find((h) => h.status === s) || {}).at || null
  }));
  return {
    code: repair.code,
    customer: repair.customer_name,
    phone: maskPhone(repair.customer_phone),
    device: deviceLabel(repair),
    device_type: repair.device_type,
    brand: repair.brand, model: repair.model,
    problem: repair.problem,
    status: repair.status,
    status_label: REPAIR_STATUS[repair.status],
    received_at: repair.received_at,
    due_at: repair.due_at,
    delivered_at: repair.delivered_at,
    total: repair.total, paid: repair.paid, remaining: repair.remaining,
    warranty_days: repair.warranty_days,
    steps,
    progress: Math.round((steps.filter((s) => s.done).length / steps.length) * 100),
    invoice: repair.invoice ? {
      no: repair.invoice.no, total: repair.invoice.total,
      paid: repair.invoice.paid, status: repair.invoice.status,
      items: getInvoice(repair.invoice.id).items
    } : null,
    history: repair.history.map((h) => ({ status: h.status, label: REPAIR_STATUS[h.status] || h.status, at: h.at, note: h.note })),
    shop: allSettings()
  };
}

/* ------------------------------------------------------------------ *
 *  ۱۸) داده‌های نمونه (فقط در اجرای نخست)
 * ------------------------------------------------------------------ */

function daysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  d.setHours(11, 0, 0, 0);
  return d.toISOString();
}

function seedIfEmpty() {
  const hasUsers = db.get('SELECT COUNT(*) n FROM users').n > 0;
  if (!hasUsers) {
    [['admin', 'admin', 'مدیر سیستم', 'admin'], ['hesabdari', 'hesabdari', 'واحد حسابداری', 'hesabdari'],
      ['anbar', 'anbar', 'انباردار', 'anbar'], ['paziresh', 'paziresh', 'مسئول پذیرش', 'paziresh']]
      .forEach(([u, p, name, role]) => {
        const salt = makeSalt();
        db.run(`INSERT INTO users (username, password_hash, salt, full_name, role, active, created_at)
                VALUES (?,?,?,?,?,1,?)`, [u, hashPassword(p, salt), salt, name, role, nowISO()]);
      });
  }

  const hasAccounts = db.get('SELECT COUNT(*) n FROM accounts').n > 0;
  if (!hasAccounts) {
    ACCOUNTS.forEach((a) => db.run('INSERT INTO accounts (code, name, type, side) VALUES (?,?,?,?)', a));
  }

  const hasPatterns = db.get('SELECT COUNT(*) n FROM sms_patterns').n > 0;
  if (!hasPatterns) {
    SMS_EVENTS.forEach(([event, title, template]) => {
      db.run(`INSERT INTO sms_patterns (event, title, code, enabled, template, updated_at) VALUES (?,?,?,?,?,?)`,
        [event, title, '', 0, template, nowISO()]);
    });
  }

  Object.keys(SETTINGS_DEFAULT).forEach((k) => {
    if (!db.get('SELECT key FROM settings WHERE key = ?', [k])) setSetting(k, SETTINGS_DEFAULT[k]);
  });

  const hasData = db.get('SELECT COUNT(*) n FROM repairs').n > 0;
  if (hasData) return;

  /* --- سرمایه اولیه --- */
  postEntry({
    date: daysAgo(200), description: 'سرمایه اولیه صاحب مجموعه',
    lines: [
      { account_code: ACC.CASH, debit: 150000000, description: 'موجودی نقد صندوق' },
      { account_code: ACC.BANK, debit: 400000000, description: 'موجودی حساب بانکی' },
      { account_code: ACC.CAPITAL, credit: 550000000, description: 'سرمایه اولیه' }
    ],
    by: 'system'
  });

  /* --- مشتریان --- */
  const customers = [
    ['رضا محمدی', '09121234567', 'تهران، خیابان شریعتی'],
    ['سالن زیبایی ونوس', '09351112233', 'تهران، سعادت‌آباد'],
    ['مجید کاظمی', '09193334455', 'کرج، گوهردشت'],
    ['تالار قصر آینه', '02144556677', 'تهران، بزرگراه فتح'],
    ['گروه موسیقی آوا', '09127778899', 'تهران، ولنجک'],
    ['حسین رضایی', '09301239876', 'تهران، نارمک'],
    ['باشگاه ورزشی پرشین', '02133445566', 'تهران، پونک'],
    ['ستایش نور (نورپردازی)', '09121110000', 'تهران، میدان ولیعصر']
  ].map(([n, p, a]) => saveCustomer({ full_name: n, phone: p, address: a }));

  /* --- تأمین‌کنندگان --- */
  const suppliers = [
    { name: 'پخش قطعات صوتی آرتا', phone: '02155667788', address: 'تهران، بازار عباس‌آباد' },
    { name: 'بازرگانی نورآوران', phone: '02177889900', address: 'تهران، جمهوری' },
    { name: 'واردات تجهیزات استیج', phone: '02166554433', address: 'تهران، میرداماد' }
  ].map(saveSupplier);

  /* --- قطعات --- */
  const partsDef = [
    ['خازن ۱۰۰۰۰ میکروفاراد ۸۰ ولت', 'قطعات الکترونیک', 145000, 260000, 40, 10, 0],
    ['ترانزیستور 2SC5200', 'قطعات الکترونیک', 95000, 180000, 60, 15, 0],
    ['آی‌سی TDA7294', 'قطعات الکترونیک', 320000, 520000, 14, 6, 0],
    ['فن ۱۲ سانتی‌متر ۲۲۰ ولت', 'خنک‌کننده', 180000, 320000, 22, 8, 1],
    ['لنز پروژکتور ۵۲ میلی‌متر', 'قطعات نورپردازی', 1250000, 1950000, 5, 3, 1],
    ['موتور پن مووینگ هد', 'قطعات نورپردازی', 2400000, 3400000, 4, 2, 1],
    ['برد کنترل میکسر X32', 'برد و ماژول', 4800000, 6500000, 2, 2, 2],
    ['پاور سوئیچینگ ۱۲ ولت ۱۰ آمپر', 'تغذیه', 850000, 1400000, 9, 4, 0],
    ['کابل اپتیک ۱۰ متری', 'کابل و اتصالات', 220000, 380000, 30, 10, 2],
    ['پتانسیومتر میکسر', 'قطعات میکسر', 85000, 165000, 120, 40, 0],
    ['کلاویه ارگ (اکتاو کامل)', 'قطعات ارگ', 1650000, 2500000, 3, 2, 2],
    ['ترانس ۵۰۰ وات آمپلیفایر', 'تغذیه', 3100000, 4500000, 3, 2, 1],
    ['اسپیکر ۱۸ اینچ اکتیو', 'بلندگو', 12500000, 15500000, 2, 1, 1],
    ['خازن استارت لامپ تخلیه', 'قطعات نورپردازی', 260000, 420000, 18, 6, 1]
  ];
  const parts = partsDef.map(([name, group, purchase, sale, stock, min, supIdx]) => {
    const p = savePart({
      name, group_name: group, purchase_price: purchase, sale_price: sale,
      min_stock: min, supplier_id: suppliers[supIdx].id, unit: 'عدد',
      location: 'قفسه ' + (1 + Math.floor(Math.random() * 6))
    });
    addStockMove(p.id, 'opening', stock, { note: 'موجودی ابتدای دوره', date: daysAgo(200) });
    return db.get('SELECT * FROM parts WHERE id = ?', [p.id]);
  });

  /* --- خریدها --- */
  createPurchase({
    supplier_id: suppliers[0].id, date: daysAgo(120),
    items: [
      { part_id: parts[0].id, qty: 20, unit_cost: 150000 },
      { part_id: parts[1].id, qty: 30, unit_cost: 100000 },
      { part_id: parts[9].id, qty: 60, unit_cost: 90000 }
    ],
    discount: 0, tax: 0, method: 'cash'
  }, { username: 'system' });

  createPurchase({
    supplier_id: suppliers[2].id, date: daysAgo(45),
    items: [
      { part_id: parts[6].id, qty: 2, unit_cost: 4900000 },
      { part_id: parts[5].id, qty: 2, unit_cost: 2450000 }
    ],
    discount: 200000, tax: 0, method: 'credit', paid: 4000000
  }, { username: 'system' });

  /* --- تعمیرات --- */
  const user = { username: 'seed', full_name: 'داده نمونه' };

  const devicePool = [
    ['باند اکتیو', 'JBL', 'EON615', 'صدای خش دارد و محافظ پاور قطع و وصل می‌شود'],
    ['باند اکتیو', 'RCF', 'ART 725', 'ولوم صدا قطع و وصل می‌شود و باند سمت راست صدا ندارد'],
    ['باند اکتیو', 'QSC', 'K12.2', 'پس از گرم شدن، صدا کاملاً قطع می‌شود'],
    ['میکسر دیجیتال', 'Behringer', 'X32', 'کانال ۵ تا ۸ فیدر ندارند و صفحه نمایش فلیکر می‌زند'],
    ['میکسر آنالوگ', 'Yamaha', 'MG16XU', 'نویز شدید روی خروجی اصلی و خش روی فیدرها'],
    ['نورپردازی', 'TPO', 'Moving Head 230W', 'چرخ رنگ گیر می‌کند و لامپ روشن نمی‌شود'],
    ['نورپردازی', 'Clay Paky', 'Sharpy', 'پن دستگاه نمی‌چرخد و خطای سنسور موقعیت دارد'],
    ['دی‌جی', 'Pioneer', 'CDJ-2000NXS2', 'بازو لیزر کار نمی‌کند و پلیت راست پاسخ نمی‌دهد'],
    ['ارگ', 'Yamaha', 'PSR-S775', 'چند کلاویه صدا نمی‌دهد و پدهای همراهی قطع است'],
    ['ارگ', 'Korg', 'PA700', 'سوییچ ولوم خراب شده و صدای خروجی چپ کم است'],
    ['آمپلیفایر', 'Sumo', 'MA-2400', 'یک کانال کاملاً قطع است و فن دائم کار می‌کند'],
    ['پروژکتور', 'TPO', 'Laser 3W', 'تصویر نصفه است و رنگ سبز پرش دارد'],
    ['ساب اکتیو', 'JBL', 'SRX828S', 'ووفر سوخته و کویل کنده شده است'],
    ['میکسر دیجیتال', 'Midas', 'M32R', 'برد USB صدا قطع و وصل می‌شود'],
    ['لاین اری', 'RCF', 'HDL20-A', 'درایور خراب و صدای سوت دارد']
  ];

  /** یک تاریخ تصادفی داخل ماه جلالی با فاصله‌ی مشخص انتخاب می‌کند */
  function dayInJalaliMonth(offset, spread = 1) {
    const r = J.currentJalaliMonthRange(offset);
    const start = r.start.getTime();
    const end = Math.min(r.end.getTime(), Date.now());
    const span = Math.max(86400000, (end - start) * spread);
    const t = start + Math.random() * Math.min(span, end - start);
    const d = new Date(t);
    d.setHours(11, 0, 0, 0);
    return d.toISOString();
  }

  function availableParts(n) {
    const rows = db.all('SELECT id, stock, purchase_price FROM parts WHERE stock >= 1 ORDER BY RANDOM() LIMIT ?', [n]);
    return rows;
  }

  function makeRepair(def, statuses) {
    const received = def.received_at;
    const repair = createRepair({
      customer_id: customers[def.customer].id,
      device_type: def.device_type, brand: def.brand, model: def.model,
      serial: 'SN' + Math.floor(100000 + Math.random() * 899999),
      accessories: 'کابل برق، کیف حمل',
      problem: def.problem,
      diagnosis: 'بررسی اولیه انجام شد؛ ایراد در بخش تغذیه/برد کنترل تشخیص داده شد.',
      priority: def.priority || 'normal',
      technician: def.tech,
      received_at: received,
      due_at: new Date(new Date(received).getTime() + 6 * 86400000).toISOString(),
      labor_fee: def.labor,
      warranty_days: 90,
      tax_rate: 9
    }, user);
    (def.parts || []).forEach(([partId, qty]) => {
      try { addRepairPart(repair.id, partId, qty); } catch (_) { /* موجودی کافی نیست */ }
    });
    statuses.forEach(([st, note]) => {
      try { setRepairStatus(repair.id, st, note, user, received); } catch (_) { /* ignore */ }
    });
    return repair;
  }

  /* ۱) تعمیرات تحویل‌شده در پنج ماه گذشته و ماه جاری */
  const monthOffsets = [-5, -4, -3, -2, -1, 0];
  const perMonth = [5, 6, 6, 7, 7, 7];
  let deviceCursor = 0;
  monthOffsets.forEach((off, mi) => {
    for (let i = 0; i < perMonth[mi]; i += 1) {
      const dev = devicePool[deviceCursor % devicePool.length];
      deviceCursor += 1;
      const received = dayInJalaliMonth(off, (i + 1) / (perMonth[mi] + 1));
      const labor = Math.round((6000000 + Math.random() * 10000000) / 100000) * 100000;
      const picks = availableParts(1 + Math.floor(Math.random() * 2))
        .map((p) => [p.id, 1 + Math.floor(Math.random() * 3)]);
      const customerIdx = (mi * 3 + i) % customers.length;
      const repair = makeRepair({
        customer: customerIdx, device_type: dev[0], brand: dev[1], model: dev[2],
        problem: dev[3], tech: i % 2 === 0 ? 'عرفان' : 'مهدی',
        labor, parts: picks, received_at: received,
        priority: i % 3 === 0 ? 'high' : 'normal'
      }, [
        ['diagnosing', 'عیب‌یابی انجام شد و قطعات معیوب مشخص شدند'],
        ['repairing', 'تعمیر آغاز شد'],
        ['ready', 'دستگاه تست شد و آماده تحویل است']
      ]);
      try {
        const res = deliverRepair(repair.id, { discount: i % 4 === 0 ? 200000 : 0, date: received }, user);
        const payRatio = [1, 1, 0.5, 1, 0.7][i % 5];
        receiveRepairPayment(repair.id, {
          amount: Math.round(res.invoice.total * payRatio),
          method: i % 3 === 0 ? 'bank' : 'cash',
          date: received
        }, user);
      } catch (err) { console.error('seed deliver:', err.message); }
    }
  });

  /* ۲) تعمیرات در جریان (وضعیت‌های فعال) */
  const activeDefs = [
    { customer: 0, device_type: 'باند اکتیو', brand: 'RCF', model: 'ART 725', problem: 'ولوم صدا قطع و وصل می‌شود', labor: 1200000, daysAgo: 1, tech: 'عرفان', status: 'accepted', parts: [] },
    { customer: 4, device_type: 'پروژکتور', brand: 'TPO', model: 'Laser 3W', problem: 'تصویر نصفه است', labor: 3400000, daysAgo: 2, tech: 'مهدی', status: 'accepted', parts: [] },
    { customer: 6, device_type: 'دی‌جی', brand: 'Pioneer', model: 'CDJ-2000', problem: 'بازو لیزر کار نمی‌کند', labor: 2800000, daysAgo: 4, tech: 'عرفان', status: 'diagnosing', parts: [] },
    { customer: 5, device_type: 'میکسر آنالوگ', brand: 'Yamaha', model: 'MG16XU', problem: 'نویز شدید روی خروجی اصلی', labor: 1500000, daysAgo: 8, tech: 'عرفان', status: 'repairing', parts: [[9, 4]] },
    { customer: 7, device_type: 'نورپردازی', brand: 'Clay Paky', model: 'Sharpy', problem: 'پن دستگاه نمی‌چرخد', labor: 3200000, daysAgo: 7, tech: 'مهدی', status: 'waiting_part', parts: [[5, 1]] },
    { customer: 2, device_type: 'آمپلیفایر', brand: 'Sumo', model: 'MA-2400', problem: 'یک کانال کاملاً قطع است', labor: 2200000, daysAgo: 12, tech: 'مهدی', status: 'ready', parts: [[1, 4], [11, 1]] }
  ];
  const statusSeq = {
    accepted: [], diagnosing: [['diagnosing', 'عیب‌یابی در حال انجام است']],
    repairing: [['diagnosing', 'عیب‌یابی انجام شد'], ['repairing', 'تعمیر آغاز شد']],
    waiting_part: [['diagnosing', 'عیب‌یابی انجام شد'], ['repairing', 'تلاش برای تعمیر'], ['waiting_part', 'در انتظار قطعه از تأمین‌کننده']],
    ready: [['diagnosing', 'عیب‌یابی انجام شد'], ['repairing', 'تعمیر انجام شد'], ['ready', 'آماده تحویل است']]
  };
  activeDefs.forEach((def) => {
    makeRepair(Object.assign({}, def, { received_at: daysAgo(def.daysAgo) }), statusSeq[def.status] || []);
  });

  /* --- خرید تأمین مجدد قطعات --- */
  const restockTargets = db.all('SELECT id, stock, min_stock, purchase_price FROM parts WHERE stock < min_stock + 4 ORDER BY stock ASC LIMIT 6');
  if (restockTargets.length) {
    createPurchase({
      supplier_id: suppliers[1].id, date: daysAgo(18),
      items: restockTargets.map((p) => ({ part_id: p.id, qty: 8, unit_cost: p.purchase_price })),
      discount: 0, tax: 0, method: 'bank'
    }, user);
  }
  createPurchase({
    supplier_id: suppliers[0].id, date: daysAgo(75),
    items: [
      { part_id: parts[0].id, qty: 25, unit_cost: 150000 },
      { part_id: parts[1].id, qty: 25, unit_cost: 100000 },
      { part_id: parts[9].id, qty: 40, unit_cost: 88000 }
    ],
    discount: 0, tax: 0, method: 'credit', paid: 5000000
  }, user);

  /* --- هزینه‌های جاری --- */
  createExpense({ date: daysAgo(90), title: 'اجاره کارگاه — فصل جاری', account_code: '5040', amount: 24000000, method: 'bank' }, user);
  createExpense({ date: daysAgo(60), title: 'قبض برق کارگاه', account_code: '5050', amount: 3200000, method: 'bank' }, user);
  createExpense({ date: daysAgo(30), title: 'خرید ابزار و ملزومات تعمیر', account_code: '5070', amount: 5400000, method: 'cash' }, user);
  createExpense({ date: daysAgo(12), title: 'تبلیغات اینستاگرام', account_code: '5080', amount: 4000000, method: 'bank' }, user);
  createExpense({ date: daysAgo(5), title: 'حمل دستگاه مشتری', account_code: '5060', amount: 900000, method: 'cash' }, user);

  /* --- پرسنل و حقوق --- */
  const personnel = [
    { full_name: 'عرفان صالحی', position: 'تکنسین ارشد', phone: '09120001122', base_salary: 18000000, insurance_rate: 0.07, hire_date: daysAgo(700) },
    { full_name: 'مهدی رحیمی', position: 'تکنسین نورپردازی', phone: '09120003344', base_salary: 14000000, insurance_rate: 0.07, hire_date: daysAgo(400) },
    { full_name: 'سارا کریمی', position: 'مسئول پذیرش و حسابداری', phone: '09120005566', base_salary: 11000000, insurance_rate: 0.07, hire_date: daysAgo(210) }
  ].map(savePersonnel);

  const prevMonth = J.currentJalaliMonthRange(-1);
  personnel.forEach((p) => {
    const slip = createPayslip({
      personnel_id: p.id, month: prevMonth.label, base: p.base_salary,
      benefits: 2500000, deductions: 500000, insurance_rate: p.insurance_rate,
      date: daysAgo(35)
    }, user);
    if (p.id !== personnel[2].id) payPayslip(slip.id, user);
  });

  /* --- درخواست‌های آنلاین --- */
  createRequest({ name: 'امیر رستمی', phone: '09123334455', device_type: 'باند اکتیو', problem: 'باند سمت راست صدا ندارد' });
  createRequest({ name: 'نگار حسینی', phone: '09125556677', device_type: 'میکسر دیجیتال', problem: 'صفحه نمایش میکسر روشن نمی‌شود' });
  createRequest({ name: 'سالن ماه', phone: '02166778899', device_type: 'نورپردازی', problem: 'درخواست سرویس دوره‌ای ۸ دستگاه' });

  setSetting('seeded_at', nowISO());
}

/* ------------------------------------------------------------------ */

function resetDatabase() {
  const tables = ['entry_lines', 'entries', 'invoice_items', 'invoices', 'payments', 'purchase_items',
    'purchases', 'stock_moves', 'repair_parts', 'repair_status_log', 'repairs', 'expenses',
    'payslips', 'personnel', 'parts', 'suppliers', 'customers', 'requests', 'sms_log',
    'sessions', 'users', 'sms_patterns', 'settings', 'accounts'];
  db.exec('PRAGMA foreign_keys = OFF');
  tables.forEach((t) => { try { db.run(`DELETE FROM ${t}`); } catch (_) { /* ignore */ } });
  db.exec('PRAGMA foreign_keys = ON');
  try { db.run("DELETE FROM sqlite_sequence"); } catch (_) { /* ignore */ }
  seedIfEmpty();
  return true;
}

module.exports = {
  db, DB_FILE, ACC, ACCOUNTS, REPAIR_STATUS, REPAIR_STATUS_FLOW, ROLE_LABEL, ROLE_PERMISSIONS,
  SMS_EVENTS, setting, setSetting, allSettings, postEntry, accountBalance,
  customerBalance, supplierBalance, listCustomers, getCustomer, saveCustomer,
  listSuppliers, saveSupplier, listParts, savePart, adjustStock, stockMovements, addStockMove,
  listRepairs, getRepair, getRepairByCode, createRepair, updateRepair, setRepairStatus,
  addRepairPart, removeRepairPart, deliverRepair, receiveRepairPayment, repairTotals, deviceLabel,
  getInvoice, listInvoices, createPayment, listPayments,
  createPurchase, getPurchase, listPurchases,
  createExpense, listExpenses,
  listPersonnel, savePersonnel, createPayslip, payPayslip, listPayslips,
  journal, trialBalance, incomeStatement, balanceSheet, ledger, inventoryReport, repairsReport,
  dashboard, verifyLogin, createSession, sessionUser, destroySession, listUsers, saveUser, can,
  smsPatterns, saveSmsPattern, sendEventSms, logSms, smsClient,
  createRequest, listRequests, updateRequest, publicTracking,
  seedIfEmpty, resetDatabase, randomCode, nextDocNo, nowISO, todayISO, hashPassword
};
