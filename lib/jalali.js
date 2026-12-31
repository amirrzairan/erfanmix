'use strict';
/**
 * lib/jalali.js — تبدیل تاریخ میلادی ⇄ جلالی و قالب‌بندی فارسی
 * الگوریتم بر پایه‌ی پیاده‌سازی مرجع jalaali-js (MIT)
 */

const breaks = [
  -61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210,
  1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178
];

function div(a, b) { return ~~(a / b); }
function mod(a, b) { return a - ~~(a / b) * b; }

function jalCal(jy, withoutLeap) {
  const bl = breaks.length;
  const gy = jy + 621;
  let leapJ = -14;
  let jp = breaks[0];
  if (jy < jp || jy >= breaks[bl - 1]) throw new Error('Invalid Jalaali year ' + jy);
  let jump = 0;
  for (let i = 1; i < bl; i += 1) {
    const jm = breaks[i];
    jump = jm - jp;
    if (jy < jm) break;
    leapJ = leapJ + div(jump, 33) * 8 + div(mod(jump, 33), 4);
    jp = jm;
  }
  let n = jy - jp;
  leapJ = leapJ + div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
  if (mod(jump, 33) === 4 && jump - n === 4) leapJ += 1;
  const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
  const march = 20 + leapJ - leapG;
  if (withoutLeap) return { gy, march };
  if (jump - n < 6) n = n - jump + div(jump + 4, 33) * 33;
  let leap = mod(mod(n + 1, 33) - 1, 4);
  if (leap === -1) leap = 4;
  return { leap, gy, march };
}

function j2d(jy, jm, jd) {
  const r = jalCal(jy, true);
  return g2d(r.gy, 3, r.march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1;
}

function d2j(jdn) {
  const gy = d2g(jdn).gy;
  let jy = gy - 621;
  const r = jalCal(jy, false);
  const jdn1f = g2d(gy, 3, r.march);
  let k = jdn - jdn1f;
  if (k >= 0) {
    if (k <= 185) return { jy, jm: 1 + div(k, 31), jd: mod(k, 31) + 1 };
    k -= 186;
  } else {
    jy -= 1;
    k += 179;
    if (r.leap === 1) k += 1;
  }
  return { jy, jm: 7 + div(k, 30), jd: mod(k, 30) + 1 };
}

function g2d(gy, gm, gd) {
  let d = div((gy + div(gm - 8, 6) + 100100) * 1461, 4) +
    div(153 * mod(gm + 9, 12) + 2, 5) + gd - 34840408;
  d = d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752;
  return d;
}

function d2g(jdn) {
  let j = 4 * jdn + 139361631;
  j = j + div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
  const i = div(mod(j, 1461), 4) * 5 + 308;
  const gd = div(mod(i, 153), 5) + 1;
  const gm = mod(div(i, 153), 12) + 1;
  const gy = div(j, 1461) - 100100 + div(8 - gm, 6);
  return { gy, gm, gd };
}

function toJalaali(gy, gm, gd) {
  if (gy instanceof Date) {
    const d = gy;
    return d2j(g2d(d.getFullYear(), d.getMonth() + 1, d.getDate()));
  }
  return d2j(g2d(gy, gm, gd));
}

function toGregorian(jy, jm, jd) {
  return d2g(j2d(jy, jm, jd));
}

function isLeapJalaaliYear(jy) { return jalCal(jy, false).leap === 0; }

function jalaaliMonthLength(jy, jm) {
  if (jm <= 6) return 31;
  if (jm <= 11) return 30;
  return isLeapJalaaliYear(jy) ? 30 : 29;
}

function isValidJalaaliDate(jy, jm, jd) {
  return jy >= -61 && jy <= 3177 &&
    jm >= 1 && jm <= 12 &&
    jd >= 1 && jd <= jalaaliMonthLength(jy, jm);
}

const MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
  'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
const WEEKDAYS = ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه'];

const FA_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

/** تبدیل ارقام لاتین به فارسی */
function faNum(input) {
  if (input === null || input === undefined) return '';
  return String(input).replace(/[0-9]/g, (d) => FA_DIGITS[d]);
}

/** تبدیل ارقام فارسی/عربی به لاتین */
function enNum(input) {
  if (input === null || input === undefined) return '';
  return String(input)
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06F0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

function pad(n) { return n < 10 ? '0' + n : String(n); }

/** "1405/09/10" از یک Date یا رشته/تاریخ میلادی */
function formatJalali(value, sep = '/') {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(value);
  if (isNaN(d.getTime())) return String(value);
  const j = toJalaali(d.getFullYear(), d.getMonth() + 1, d.getDate());
  return `${j.jy}${sep}${pad(j.jm)}${sep}${pad(j.jd)}`;
}

/** "۱۰ آذر ۱۴۰۵" */
function formatJalaliLong(value, withWeekday = false) {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(value);
  if (isNaN(d.getTime())) return String(value);
  const j = toJalaali(d.getFullYear(), d.getMonth() + 1, d.getDate());
  const base = `${faNum(j.jd)} ${MONTHS[j.jm - 1]} ${faNum(j.jy)}`;
  return withWeekday ? `${WEEKDAYS[d.getDay()]}، ${base}` : base;
}

/** "۱۴۰۵/۰۹/۱۰ - ۱۴:۳۰" */
function formatJalaliDateTime(value) {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(value);
  if (isNaN(d.getTime())) return String(value);
  return faNum(`${formatJalali(d)} - ${pad(d.getHours())}:${pad(d.getMinutes())}`);
}

/** تبدیل "1405/09/10" (یا با ارقام فارسی) به Date میلادی */
function parseJalali(str) {
  if (!str) return null;
  if (str instanceof Date) return str;
  const clean = enNum(String(str)).trim().replace(/[-.]/g, '/');
  const m = clean.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})/);
  if (!m) {
    const d = new Date(str);
    return isNaN(d.getTime()) ? null : d;
  }
  const jy = +m[1], jm = +m[2], jd = +m[3];
  if (!isValidJalaaliDate(jy, jm, jd)) return null;
  const g = toGregorian(jy, jm, jd);
  return new Date(g.gy, g.gm - 1, g.gd, 12, 0, 0);
}

/** تاریخ امروز به شکل جلالی */
function todayJalali() { return formatJalali(new Date()); }

/** ابتدا و انتهای ماه جلالی جاری به صورت Date میلادی */
function currentJalaliMonthRange(offsetMonths = 0) {
  const now = new Date();
  const j = toJalaali(now.getFullYear(), now.getMonth() + 1, now.getDate());
  let jy = j.jy, jm = j.jm + offsetMonths;
  while (jm > 12) { jm -= 12; jy += 1; }
  while (jm < 1) { jm += 12; jy -= 1; }
  const start = parseJalali(`${jy}/${jm}/1`);
  const end = parseJalali(`${jy}/${jm}/${jalaaliMonthLength(jy, jm)}`);
  return { jy, jm, start, end, label: `${MONTHS[jm - 1]} ${faNum(jy)}` };
}

/** ۶ ماه اخیر جلالی برای نمودارها */
function lastJalaliMonths(count = 6) {
  const out = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const r = currentJalaliMonthRange(-i);
    out.push({ jy: r.jy, jm: r.jm, label: MONTHS[r.jm - 1], start: r.start, end: r.end });
  }
  return out;
}

/** قالب‌بندی مبلغ به تومان با جداکننده‌ی هزارگان */
function money(n, withUnit = false) {
  const v = Math.round(Number(n) || 0);
  const s = v.toLocaleString('en-US');
  return withUnit ? `${faNum(s)} تومان` : faNum(s);
}

/** تاریخ ISO ذخیره‌شده در دیتابیس → رشته‌ی جلالی */
function dbDateToJalali(v) { return v ? formatJalali(v) : ''; }

module.exports = {
  toJalaali, toGregorian, isLeapJalaaliYear, jalaaliMonthLength, isValidJalaaliDate,
  formatJalali, formatJalaliLong, formatJalaliDateTime, parseJalali, todayJalali,
  currentJalaliMonthRange, lastJalaliMonths, faNum, enNum, money, pad,
  MONTHS, WEEKDAYS, dbDateToJalali
};
