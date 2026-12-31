'use strict';
/**
 * lib/sms.js — کلاینت IPPanel «Edge API»
 * https://docs.ippanel.com  (پیامک پترن، متن آزاد و اعتبارسنجی شماره)
 *
 * متغیرهای محیطی:
 *   IPPANEL_API_KEY        کلید دسترسی (اجباری برای ارسال واقعی)
 *   IPPANEL_FROM_NUMBER    خط ارسال‌کننده مجاز، مثل +983000505
 *   IPPANEL_BASE_URL       پیش‌فرض https://edge.ippanel.com/v1
 *   IPPANEL_TIMEOUT_MS     پیش‌فرض 15000
 */

const BASE_URL = (process.env.IPPANEL_BASE_URL || 'https://edge.ippanel.com/v1').replace(/\/+$/, '');
const API_KEY = (process.env.IPPANEL_API_KEY || '').trim();
const FROM_NUMBER = (process.env.IPPANEL_FROM_NUMBER || '').trim();
const TIMEOUT = Number(process.env.IPPANEL_TIMEOUT_MS || 15000);

/** شماره ایرانی را به قالب بین‌المللی بدون + تبدیل می‌کند: 98912xxxxxxx */
function normalizePhone(input) {
  if (!input) return null;
  let p = String(input)
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06F0))
    .replace(/[^\d+]/g, '');
  if (p.startsWith('+98')) p = p.slice(3);
  else if (p.startsWith('0098')) p = p.slice(4);
  else if (p.startsWith('98') && p.length === 12) p = p.slice(2);
  else if (p.startsWith('0')) p = p.slice(1);
  if (!/^9\d{9}$/.test(p)) return null;
  return '98' + p;
}

/** اعتبارسنجی و برگرداندن شماره‌ی نمایشی (0912xxxxxxx) */
function prettyPhone(input) {
  const n = normalizePhone(input);
  if (!n) return null;
  return '0' + n.slice(2);
}

function isConfigured() { return !!API_KEY; }

function status() {
  return {
    configured: isConfigured(),
    api_key_set: isConfigured(),
    from_number: FROM_NUMBER || null,
    base_url: BASE_URL,
    timeout_ms: TIMEOUT,
    provider: 'IPPanel Edge API',
    readme: 'برای ارسال واقعی، IPPANEL_API_KEY و IPPANEL_FROM_NUMBER را در فایل .env تنظیم کنید.'
  };
}

async function request(path, options = {}) {
  if (!isConfigured()) {
    const err = new Error('کلید تنظیم نشده');
    err.code = 'NOT_CONFIGURED';
    throw err;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT);
  const started = Date.now();
  try {
    const res = await fetch(BASE_URL + path, {
      method: options.method || 'POST',
      headers: Object.assign({
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: API_KEY
      }, options.headers || {}),
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: controller.signal
    });
    const raw = await res.text();
    let data = null;
    try { data = raw ? JSON.parse(raw) : null; } catch (_) { data = { raw }; }
    return { ok: res.ok, status: res.status, data, took_ms: Date.now() - started };
  } catch (error) {
    const message = error.name === 'AbortError'
      ? `مهلت پاسخ پنل پیامک (${TIMEOUT} میلی‌ثانیه) تمام شد`
      : (error.message || 'خطای شبکه در تماس با پنل پیامک');
    return { ok: false, status: 0, data: { error: message }, took_ms: Date.now() - started };
  } finally {
    clearTimeout(timer);
  }
}

/** ارسال با پترن (کد الگو + متغیرها) */
async function sendPattern({ pattern_code, recipient, values = {} }) {
  const phone = normalizePhone(recipient);
  if (!phone) return { ok: false, status: 0, data: { error: 'شماره موبایل نامعتبر است' }, took_ms: 0 };
  if (!pattern_code) return { ok: false, status: 0, data: { error: 'کد پترن خالی است' }, took_ms: 0 };
  const body = {
    pattern_code: String(pattern_code).trim(),
    recipient: phone,
    values
  };
  if (FROM_NUMBER) body.originator = FROM_NUMBER;
  return request('/messages/pattern', { body });
}

/** ارسال متن آزاد (webservice) */
async function sendText({ recipient, message }) {
  const phone = normalizePhone(recipient);
  if (!phone) return { ok: false, status: 0, data: { error: 'شماره موبایل نامعتبر است' }, took_ms: 0 };
  if (!message || !String(message).trim()) return { ok: false, status: 0, data: { error: 'متن پیامک خالی است' }, took_ms: 0 };
  const body = { recipient: phone, message: String(message).slice(0, 900) };
  if (FROM_NUMBER) body.sender = FROM_NUMBER;
  return request('/messages', { body });
}

/** نمایش اعتبار حساب */
async function getCredit() {
  return request('/credit', { method: 'GET' });
}

/** فهرست پترن‌های ثبت‌شده در پنل (در صورت پشتیبانی) */
async function listPatterns() {
  return request('/patterns', { method: 'GET' });
}

module.exports = {
  normalizePhone, prettyPhone, isConfigured, status,
  sendPattern, sendText, getCredit, listPatterns,
  BASE_URL, FROM_NUMBER
};
