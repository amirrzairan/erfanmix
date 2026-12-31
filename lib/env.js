'use strict';
/**
 * lib/env.js — خواندن فایل .env بدون هیچ وابستگی خارجی
 * متغیرهایی که از قبل در محیط تعریف شده باشند بازنویسی نمی‌شوند.
 */
const fs = require('fs');
const path = require('path');

const file = path.join(__dirname, '..', '.env');

if (fs.existsSync(file)) {
  const content = fs.readFileSync(file, 'utf8');
  content.split(/\r?\n/).forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    const idx = trimmed.indexOf('=');
    if (idx === -1) return;
    const key = trimmed.slice(0, idx).trim();
    let value = trimmed.slice(idx + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) return;
    if (process.env[key] === undefined) process.env[key] = value;
  });
}

module.exports = { loaded: fs.existsSync(file) };
