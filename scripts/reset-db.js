'use strict';
/**
 * scripts/reset-db.js — بازنشانی کامل پایگاه داده و بارگذاری داده‌های نمونه
 * استفاده: npm run reset
 */
require('../lib/env');
const fs = require('fs');
const path = require('path');
const file = path.resolve(process.env.DB_FILE || path.join(__dirname, '..', 'data', 'erfanfix.db'));

['', '-shm', '-wal'].forEach((suffix) => {
  const f = file + suffix;
  if (fs.existsSync(f)) fs.unlinkSync(f);
});
console.log('🗑  پایگاه داده قبلی حذف شد:', file);

const store = require('../db');
store.seedIfEmpty();

const counts = {
  users: store.db.get('SELECT COUNT(*) n FROM users').n,
  customers: store.db.get('SELECT COUNT(*) n FROM customers').n,
  parts: store.db.get('SELECT COUNT(*) n FROM parts').n,
  repairs: store.db.get('SELECT COUNT(*) n FROM repairs').n,
  invoices: store.db.get('SELECT COUNT(*) n FROM invoices').n,
  entries: store.db.get('SELECT COUNT(*) n FROM entries').n
};
console.log('✅ داده‌های نمونه بارگذاری شد:', counts);
console.log('   کاربران پیش‌فرض: admin/admin · hesabdari/hesabdari · anbar/anbar · paziresh/paziresh');
const tb = store.trialBalance();
console.log('   تراز آزمایشی:', tb.balanced ? 'تراز است ✔' : 'تراز نیست ✘');
store.db.close();
