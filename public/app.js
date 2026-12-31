/* ==========================================================================
   app.js — هسته‌ی پنل مدیریت عرفان فیکس
   وضعیت، احراز هویت، API، منو، روتر، مودال، جدول و ابزارهای مشترک
   ========================================================================== */
(function () {
  'use strict';

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const TOKEN_KEY = 'erfanfix-token';
  const THEME_KEY = 'erfanfix-theme';

  /* ---------------------------------------------------------------- *
   *  ابزارهای قالب‌بندی
   * ---------------------------------------------------------------- */
  const FA = '۰۱۲۳۴۵۶۷۸۹';
  const faNum = (v) => String(v === null || v === undefined ? '' : v).replace(/[0-9]/g, (d) => FA[+d]);
  const faToEn = (v) => String(v === null || v === undefined ? '' : v)
    .replace(/[۰-۹]/g, (d) => String(FA.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
  const money = (v) => faNum(Math.round(Number(v) || 0).toLocaleString('en-US'));
  const moneyT = (v) => money(v) + ' تومان';
  const num = (v) => Number(faToEn(String(v || '')).replace(/[^\d.-]/g, '')) || 0;
  const esc = (s) => String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  const jdate = (iso) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    try {
      return faToEn(new Intl.DateTimeFormat('fa-IR', { dateStyle: 'short' }).format(d));
    } catch (e) { return '—'; }
  };
  const jdateLong = (iso) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    try {
      return new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium' }).format(d);
    } catch (e) { return '—'; }
  };
  const jdatetime = (iso) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    try {
      return new Intl.DateTimeFormat('fa-IR', { dateStyle: 'short', timeStyle: 'short' }).format(d);
    } catch (e) { return '—'; }
  };
  const todayJalali = () => jdate(new Date().toISOString());

  /* ---------------------------------------------------------------- *
   *  وضعیت برنامه
   * ---------------------------------------------------------------- */
  const App = {
    state: {
      token: null,
      user: null,
      permissions: [],
      settings: {},
      meta: { statuses: {}, technicians: [], device_types: [] },
      route: 'dashboard'
    },
    Views: {},
    faNum, faToEn, money, moneyT, num, esc, jdate, jdateLong, jdatetime, todayJalali, $, $$
  };
  window.App = App;

  /* ---------------------------------------------------------------- *
   *  تم
   * ---------------------------------------------------------------- */
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem(THEME_KEY, theme); } catch (e) { /* ignore */ }
  }
  (function initTheme() {
    let saved = null;
    try { saved = localStorage.getItem(THEME_KEY); } catch (e) { /* ignore */ }
    const prefersLight = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches;
    applyTheme(saved || (prefersLight ? 'light' : 'dark'));
  })();
  const themeToggle = $('#themeToggle');
  if (themeToggle) themeToggle.addEventListener('click', () => {
    applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
  });

  /* ---------------------------------------------------------------- *
   *  API
   * ---------------------------------------------------------------- */
  async function api(path, options = {}) {
    const opts = Object.assign({}, options);
    opts.headers = Object.assign({ 'Content-Type': 'application/json' }, options.headers || {});
    const hadToken = !!App.state.token;
    if (hadToken) opts.headers.Authorization = 'Bearer ' + App.state.token;

    let res;
    try {
      res = await fetch(path, opts);
    } catch (e) {
      // سرور خاموش است، اینترنت قطع است یا پیش‌نمایش قطع شده
      const err = new Error('ارتباط با سرور برقرار نشد. اتصال سرور/اینترنت را بررسی کنید و دوباره تلاش کنید.');
      err.network = true;
      throw err;
    }

    let data = {};
    try { data = await res.json(); } catch (e) { data = {}; }

    if (res.status === 401) {
      // اگر از قبل وارد شده بودیم ⇒ نشست منقضی شده؛ وگرنه ⇒ نام کاربری/رمز اشتباه
      if (hadToken) {
        logout(true);
        throw new Error('نشست شما منقضی شده است؛ دوباره وارد شوید');
      }
      throw new Error(data.error || 'نام کاربری یا رمز عبور اشتباه است');
    }
    if (!res.ok || data.ok === false) {
      const err = new Error(data.error || 'خطای سرور (' + res.status + ')');
      err.status = res.status;
      throw err;
    }
    return data;
  }
  const apiGet = (path) => api(path);
  const apiPost = (path, body) => api(path, { method: 'POST', body: JSON.stringify(body || {}) });
  const apiPut = (path, body) => api(path, { method: 'PUT', body: JSON.stringify(body || {}) });
  const apiPatch = (path, body) => api(path, { method: 'PATCH', body: JSON.stringify(body || {}) });
  const apiDel = (path) => api(path, { method: 'DELETE' });
  Object.assign(App, { api, apiGet, apiPost, apiPut, apiPatch, apiDel });

  /* ---------------------------------------------------------------- *
   *  اعلان‌ها
   * ---------------------------------------------------------------- */
  function toast(message, type = 'ok', ms = 4200) {
    const box = $('#toasts');
    if (!box) return;
    const el = document.createElement('div');
    el.className = 'toast ' + type;
    el.textContent = message;
    box.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transform = 'translateY(10px)'; setTimeout(() => el.remove(), 250); }, ms);
  }
  App.toast = toast;

  /* ---------------------------------------------------------------- *
   *  مودال
   * ---------------------------------------------------------------- */
  let modalStack = [];
  function modal({ title, body, foot, wide, narrow, onMount, closable = true }) {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal ${wide ? 'wide' : ''} ${narrow ? 'narrow' : ''}">
        <div class="modal-head">
          <h3>${title || ''}</h3>
          ${closable ? '<button class="btn btn-icon btn-ghost" data-close aria-label="بستن">✕</button>' : ''}
        </div>
        <div class="modal-body">${body || ''}</div>
        ${foot ? `<div class="modal-foot">${foot}</div>` : ''}
      </div>`;
    document.body.appendChild(backdrop);
    document.body.style.overflow = 'hidden';
    const close = () => {
      backdrop.remove();
      modalStack = modalStack.filter((m) => m !== backdrop);
      if (!modalStack.length) document.body.style.overflow = '';
    };
    if (closable) {
      backdrop.querySelector('[data-close]').onclick = close;
      backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
    }
    modalStack.push(backdrop);
    if (onMount) onMount(backdrop, close);
    return { el: backdrop, close, body: backdrop.querySelector('.modal-body') };
  }
  App.modal = modal;
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modalStack.length) {
      const top = modalStack[modalStack.length - 1];
      const btn = top.querySelector('[data-close]');
      if (btn) btn.click();
    }
  });

  function confirmDialog(message, { title = 'تأیید عملیات', okText = 'تأیید', danger = false } = {}) {
    return new Promise((resolve) => {
      const m = modal({
        title, narrow: true,
        body: `<p style="margin:0">${esc(message)}</p>`,
        foot: `<button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-ok>${esc(okText)}</button>
               <button class="btn btn-ghost" data-cancel>انصراف</button>`,
        onMount: (el, close) => {
          el.querySelector('[data-ok]').onclick = () => { close(); resolve(true); };
          el.querySelector('[data-cancel]').onclick = () => { close(); resolve(false); };
        }
      });
      return m;
    });
  }
  App.confirm = confirmDialog;

  /* ---------------------------------------------------------------- *
   *  جدول و کارت
   * ---------------------------------------------------------------- */
  function table({ cols, rows, empty = 'داده‌ای برای نمایش نیست', footer = '', rowAttrs }) {
    if (!rows || !rows.length) return `<div class="empty">${esc(empty)}</div>`;
    const head = cols.map((c) => `<th class="${c.cls || ''}">${c.t}</th>`).join('');
    const body = rows.map((row, i) => {
      const tds = cols.map((c) => {
        const value = c.render ? c.render(row, i) : esc(row[c.k]);
        return `<td class="${c.cls || ''}">${value === null || value === undefined ? '—' : value}</td>`;
      }).join('');
      const attrs = rowAttrs ? rowAttrs(row) : '';
      return `<tr ${attrs}>${tds}</tr>`;
    }).join('');
    return `<div class="table-wrap"><table class="data"><thead><tr>${head}</tr></thead>
      <tbody>${body}</tbody>${footer ? `<tfoot>${footer}</tfoot>` : ''}</table></div>`;
  }
  App.table = table;

  function card(title, content, extra = '') {
    return `<div class="card"><div class="card-title">${title}${extra ? `<span class="grow"></span>${extra}` : ''}</div>${content}</div>`;
  }
  App.card = card;

  /* ---------------------------------------------------------------- *
   *  برچسب‌ها
   * ---------------------------------------------------------------- */
  const STATUS_TONE = {
    accepted: 'info', diagnosing: 'info', repairing: 'warn', waiting_part: 'warn',
    ready: 'ok', delivered: 'ok', canceled: 'danger'
  };
  const METHOD_LABEL = { cash: 'نقدی', bank: 'بانکی', cheque: 'چک', credit: 'نسیه' };
  const PARTY_LABEL = { customer: 'مشتری', supplier: 'تأمین‌کننده', other: 'سایر' };
  App.statusBadge = (status) => {
    const label = (App.state.meta.statuses || {})[status] || status;
    return `<span class="badge ${STATUS_TONE[status] || 'info'}">${esc(label)}</span>`;
  };
  App.payBadge = (status) => {
    const map = { paid: ['ok', 'تسویه شده'], partial: ['warn', 'پرداخت جزئی'], unpaid: ['danger', 'تسویه نشده'] };
    const item = map[status] || ['info', status];
    return `<span class="badge ${item[0]}">${item[1]}</span>`;
  };
  App.methodLabel = (m) => METHOD_LABEL[m] || m || '—';
  App.partyLabel = (p) => PARTY_LABEL[p] || p || '—';

  /* ---------------------------------------------------------------- *
   *  فرم‌ساز ساده
   * ---------------------------------------------------------------- */
  function fieldHtml(f, value) {
    const val = value === undefined || value === null ? (f.value !== undefined ? f.value : '') : value;
    const req = f.required ? 'required' : '';
    const id = 'f_' + f.k;
    if (f.type === 'select') {
      const opts = (f.options || []).map((o) => {
        const v = typeof o === 'object' ? o.value : o;
        const t = typeof o === 'object' ? o.label : o;
        return `<option value="${esc(v)}" ${String(v) === String(val) ? 'selected' : ''}>${esc(t)}</option>`;
      }).join('');
      return `<div class="field ${f.span ? 'span-2' : ''}"><label for="${id}">${esc(f.label)}${f.required ? ' *' : ''}</label>
        <select class="select" id="${id}" data-k="${f.k}" ${req}>${opts}</select>
        ${f.hint ? `<span class="hint">${esc(f.hint)}</span>` : ''}</div>`;
    }
    if (f.type === 'textarea') {
      return `<div class="field ${f.span ? 'span-2' : ''}"><label for="${id}">${esc(f.label)}</label>
        <textarea class="textarea" id="${id}" data-k="${f.k}" ${req} placeholder="${esc(f.placeholder || '')}">${esc(val)}</textarea>
        ${f.hint ? `<span class="hint">${esc(f.hint)}</span>` : ''}</div>`;
    }
    if (f.type === 'check') {
      return `<div class="field"><label class="check"><input type="checkbox" data-k="${f.k}" ${val && val !== '0' ? 'checked' : ''}> ${esc(f.label)}</label></div>`;
    }
    const type = f.type === 'number' ? 'text' : (f.type || 'text');
    const inputMode = f.type === 'number' ? 'inputmode="numeric"' : '';
    return `<div class="field ${f.span ? 'span-2' : ''}"><label for="${id}">${esc(f.label)}${f.required ? ' *' : ''}</label>
      <input class="input" id="${id}" data-k="${f.k}" type="${type}" ${inputMode} value="${esc(val)}"
        placeholder="${esc(f.placeholder || '')}" ${req}>
      ${f.hint ? `<span class="hint">${esc(f.hint)}</span>` : ''}</div>`;
  }

  function readForm(root) {
    const out = {};
    $$('[data-k]', root).forEach((el) => {
      const k = el.dataset.k;
      if (el.type === 'checkbox') out[k] = el.checked ? 1 : 0;
      else if (el.type === 'number') out[k] = num(el.value);
      else out[k] = el.value.trim();
    });
    return out;
  }
  App.readForm = readForm;

  /**
   * فرم عمومی در مودال
   * onSubmit(data, close, formEl)
   */
  function formModal({ title, fields, values = {}, onSubmit, submitText = 'ذخیره', wide = true, note = '' }) {
    const body = `<form id="genericForm">
      ${note ? `<p class="small muted">${esc(note)}</p>` : ''}
      <div class="form-grid">${fields.map((f) => fieldHtml(f, values[f.k])).join('')}</div>
    </form>`;
    const foot = `<button class="btn btn-primary" data-submit>${esc(submitText)}</button>
      <button class="btn btn-ghost" data-close2>انصراف</button>`;
    return modal({
      title, body, foot, wide,
      onMount: (el, close) => {
        const form = $('#genericForm', el);
        const submit = async () => {
          const btn = el.querySelector('[data-submit]');
          const data = readForm(form);
          btn.disabled = true;
          btn.textContent = 'در حال ذخیره…';
          try {
            await onSubmit(data, close, form);
          } catch (err) {
            toast(err.message, 'err');
          } finally {
            btn.disabled = false;
            btn.textContent = submitText;
          }
        };
        el.querySelector('[data-submit]').onclick = (e) => { e.preventDefault(); submit(); };
        el.querySelector('[data-close2]').onclick = close;
        form.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
        const first = form.querySelector('input, select, textarea');
        if (first) first.focus();
      }
    });
  }
  App.formModal = formModal;

  /* ---------------------------------------------------------------- *
   *  منو و مجوزها
   * ---------------------------------------------------------------- */
  const MENU = [
    {
      group: 'عملیات', items: [
        { key: 'dashboard', label: 'داشبورد', perm: 'dashboard', icon: 'grid' },
        { key: 'repairs', label: 'پذیرش و تعمیرات', perm: 'repairs', icon: 'wrench' },
        { key: 'requests', label: 'درخواست‌های آنلاین', perm: 'repairs', icon: 'inbox' },
        { key: 'customers', label: 'مشتریان', perm: 'customers', icon: 'users' }
      ]
    },
    {
      group: 'انبار و خرید', items: [
        { key: 'parts', label: 'انبار قطعات', perm: 'parts', icon: 'box' },
        { key: 'purchases', label: 'خرید و تأمین', perm: 'purchases', icon: 'cart' },
        { key: 'suppliers', label: 'تأمین‌کنندگان', perm: 'suppliers', icon: 'truck' }
      ]
    },
    {
      group: 'مالی و فروش', items: [
        { key: 'sales', label: 'فروش و فاکتور', perm: 'sales', icon: 'receipt' },
        { key: 'payments', label: 'صندوق و بانک', perm: 'sales', icon: 'wallet' },
        { key: 'accounting', label: 'حسابداری', perm: 'accounting', icon: 'book' },
        { key: 'expenses', label: 'هزینه‌ها', perm: 'expenses', icon: 'minus' },
        { key: 'payroll', label: 'حقوق و دستمزد', perm: 'payroll', icon: 'badge' },
        { key: 'reports', label: 'گزارش‌ها', perm: 'reports', icon: 'chart' }
      ]
    },
    {
      group: 'ابزارها', items: [
        { key: 'sms', label: 'پنل پیامک', perm: 'sms', icon: 'message' },
        { key: 'users', label: 'کاربران و دسترسی', perm: 'users', icon: 'lock' },
        { key: 'settings', label: 'تنظیمات', perm: 'settings', icon: 'settings' }
      ]
    }
  ];

  const ICONS = {
    grid: '<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/>',
    wrench: '<path d="M14.7 6.3a4 4 0 0 0 5 5l-9 9a2.8 2.8 0 0 1-4-4Z"/><path d="M15 3.5a5 5 0 0 0 5.5 5.5"/>',
    inbox: '<path d="M4 13v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/><path d="M4 13 7 4h10l3 9"/><path d="M8 13h8"/>',
    users: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20a6 6 0 0 1 12 0"/><path d="M16 11a3 3 0 1 0 0-6"/><path d="M18 20a5.5 5.5 0 0 0-3-5"/>',
    box: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9Z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9"/>',
    cart: '<circle cx="9" cy="20" r="1.6"/><circle cx="18" cy="20" r="1.6"/><path d="M3 4h2l2.5 11h11L21 7H6"/>',
    truck: '<path d="M3 16V6h10v10"/><path d="M13 10h4l3 3v3h-7"/><circle cx="7" cy="18" r="1.8"/><circle cx="17" cy="18" r="1.8"/>',
    receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2Z"/><path d="M9 8h6M9 12h6"/>',
    wallet: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18"/><circle cx="16.5" cy="14.5" r="1.2"/>',
    book: '<path d="M4 5a2 2 0 0 1 2-2h12v18H6a2 2 0 0 1-2-2Z"/><path d="M8 3v18"/>',
    minus: '<circle cx="12" cy="12" r="9"/><path d="M8 12h8"/>',
    badge: '<rect x="3" y="6" width="18" height="13" rx="2"/><circle cx="9" cy="12" r="2"/><path d="M14 10h4M14 14h4"/>',
    chart: '<path d="M4 20V4"/><path d="M4 20h16"/><path d="M8 16v-4M12 16V8M16 16v-6"/>',
    message: '<path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.6 8.6 0 0 1-3.9-.9L3 21l2-5a8.4 8.4 0 1 1 16-4.5Z"/>',
    lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1 2 2 0 1 1-4 0 1.6 1.6 0 0 0-2.7-1.1l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.6 1.6 0 0 0 3.9 14a2 2 0 1 1 0-4 1.6 1.6 0 0 0 1.1-2.7l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.6 1.6 0 0 0 10.5 3a2 2 0 1 1 4 0 1.6 1.6 0 0 0 2.7 1.1l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1A1.6 1.6 0 0 0 20.1 10a2 2 0 1 1 0 4Z"/>'
  };

  function can(perm) {
    if (!perm) return true;
    const perms = App.state.permissions || [];
    if (perms.includes('*')) return true;
    if (perms.includes(perm)) return true;
    const [head, action] = String(perm).split(':');
    if (perms.includes(head)) return true;
    if (action === 'read' && perms.includes(head + ':read')) return true;
    return false;
  }
  App.can = can;

  function renderMenu() {
    const nav = $('#sideNav');
    if (!nav) return;
    nav.innerHTML = MENU.map((group) => {
      const items = group.items.filter((it) => can(it.perm));
      if (!items.length) return '';
      return `<div class="nav-group"><span>${group.group}</span>${items.map((it) => `
        <a class="nav-item ${App.state.route === it.key ? 'active' : ''}" href="#/${it.key}" data-key="${it.key}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">${ICONS[it.icon] || ''}</svg>
          <span>${it.label}</span>
          <span class="count hidden" data-count="${it.key}"></span>
        </a>`).join('')}</div>`;
    }).join('');
  }
  App.renderMenu = renderMenu;

  function setTitle(title, crumb) {
    const t = $('#pageTitle');
    const c = $('#crumb');
    if (t) t.textContent = title;
    if (c) c.textContent = crumb || 'پنل مدیریت';
  }
  App.setTitle = setTitle;

  /* ---------------------------------------------------------------- *
   *  روتر
   * ---------------------------------------------------------------- */
  const ROUTE_META = {
    dashboard: { title: 'داشبورد مدیریتی', crumb: 'نمای کلی مجموعه' },
    repairs: { title: 'پذیرش و تعمیرات', crumb: 'عملیات کارگاه' },
    requests: { title: 'درخواست‌های آنلاین', crumb: 'وب‌سایت' },
    customers: { title: 'مشتریان', crumb: 'پرونده و مانده حساب' },
    parts: { title: 'انبار قطعات', crumb: 'موجودی و گردش' },
    purchases: { title: 'خرید و تأمین', crumb: 'فاکتور خرید' },
    suppliers: { title: 'تأمین‌کنندگان', crumb: 'بدهی و تسویه' },
    sales: { title: 'فروش و فاکتور', crumb: 'فاکتورهای صادرشده' },
    payments: { title: 'صندوق و بانک', crumb: 'رسید و برگ' },
    accounting: { title: 'حسابداری', crumb: 'کدینگ، روزنامه و دفتر معین' },
    expenses: { title: 'هزینه‌های جاری', crumb: 'ثبت و گزارش' },
    payroll: { title: 'حقوق و دستمزد', crumb: 'پرسنل و فیش حقوقی' },
    reports: { title: 'گزارش‌ها', crumb: 'مالی و مدیریتی' },
    sms: { title: 'پنل پیامک', crumb: 'IPPanel' },
    users: { title: 'کاربران و دسترسی‌ها', crumb: 'امنیت' },
    settings: { title: 'تنظیمات سامانه', crumb: 'اطلاعات مجموعه' }
  };

  async function navigate(route, param) {
    const view = App.Views[route];
    if (!view) {
      App.state.route = 'dashboard';
      return navigate('dashboard');
    }
    App.state.route = route;
    const meta = ROUTE_META[route] || { title: route, crumb: '' };
    setTitle(meta.title, meta.crumb);
    renderMenu();
    const nav = $('#sideNav');
    if (nav) nav.classList.remove('open');
    const host = $('#view');
    host.innerHTML = '<div class="loading"><div class="spinner"></div>در حال بارگذاری…</div>';
    try {
      await view(host, param);
    } catch (err) {
      host.innerHTML = `<div class="card"><div class="card-title">خطا در بارگذاری</div>
        <p class="muted">${esc(err.message)}</p>
        <button class="btn btn-outline btn-sm" onclick="location.reload()">تلاش دوباره</button></div>`;
      toast(err.message, 'err');
    }
  }
  App.navigate = navigate;

  function routeFromHash() {
    const hash = (location.hash || '#/dashboard').replace(/^#\/?/, '');
    const [route, param] = hash.split('/');
    const view = App.Views[route];
    if (view && can(view.perm || route)) navigate(route, param);
    else if (!view && App.Views.dashboard) navigate('dashboard');
    else if (view) { toast('برای این بخش دسترسی ندارید', 'err'); navigate('dashboard'); }
  }
  window.addEventListener('hashchange', routeFromHash);
  App.go = (route, param) => { location.hash = '#/' + route + (param ? '/' + param : ''); };

  /* ---------------------------------------------------------------- *
   *  ورود و خروج
   * ---------------------------------------------------------------- */
  function showLogin() {
    $('#loginScreen').classList.remove('hidden');
    $('#appShell').classList.add('hidden');
    const u = $('#username');
    if (u) u.focus();
  }

  function showApp() {
    $('#loginScreen').classList.add('hidden');
    $('#appShell').classList.remove('hidden');
    const user = App.state.user || {};
    $('#userName').textContent = user.full_name || user.username || 'کاربر';
    $('#userRole').textContent = user.role_label || user.role || '';
    $('#userAvatar').textContent = (user.full_name || user.username || 'م').trim().charAt(0);
    renderMenu();
    routeFromHash();
  }

  function logout(silent) {
    const token = App.state.token;
    App.state.token = null;
    App.state.user = null;
    try { localStorage.removeItem(TOKEN_KEY); } catch (e) { /* ignore */ }
    if (token && !silent) apiPost('/api/auth/logout', {}).catch(() => {});
    showLogin();
    if (silent) toast('نشست شما به پایان رسید؛ دوباره وارد شوید', 'warn');
  }
  App.logout = logout;

  const loginForm = $('#loginForm');
  if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = $('#loginError');
      const btn = $('#loginBtn');
      errBox.classList.remove('show');
      btn.disabled = true;
      btn.textContent = 'در حال ورود…';
      try {
        const data = await apiPost('/api/auth/login', {
          username: $('#username').value.trim(),
          password: $('#password').value
        });
        App.state.token = data.token;
        App.state.user = data.user;
        App.state.permissions = data.permissions || [];
        try { localStorage.setItem(TOKEN_KEY, data.token); } catch (e2) { /* ignore */ }
        await bootApp();
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.add('show');
      } finally {
        btn.disabled = false;
        btn.textContent = 'ورود به پنل';
      }
    });
  }

  const logoutBtn = $('#logoutBtn');
  if (logoutBtn) logoutBtn.addEventListener('click', async () => {
    if (await confirmDialog('از حساب کاربری خارج می‌شوید؟')) logout();
  });

  const menuToggle = $('#menuToggle');
  if (menuToggle) menuToggle.addEventListener('click', () => $('#sidebar').classList.toggle('open'));

  const newRepairBtn = $('#newRepairBtn');
  if (newRepairBtn) newRepairBtn.addEventListener('click', () => {
    if (App.Views.newRepairForm) App.Views.newRepairForm();
    else toast('فرم پذیرش در دسترس نیست', 'err');
  });

  /* ---------------------------------------------------------------- *
   *  راه‌اندازی
   * ---------------------------------------------------------------- */
  async function bootApp() {
    try {
      const me = await apiGet('/api/auth/me');
      App.state.user = Object.assign({}, me.user, { role_label: me.role_label });
      App.state.permissions = me.permissions || [];
      const [settings, meta] = await Promise.all([
        apiGet('/api/settings').catch(() => ({ settings: {} })),
        apiGet('/api/repairs/meta').catch(() => ({ statuses: {} }))
      ]);
      App.state.settings = settings.settings || {};
      App.state.meta = Object.assign(App.state.meta, meta);
      showApp();
      refreshCounts();
    } catch (err) {
      if (err && err.network) {
        // اتصال قطع است: نشست را نگه می‌داریم تا با برگشت سرور دوباره تلاش شود
        showLogin();
        setServerStatus('err', 'اتصال به سرور برقرار نشد. سرور را بررسی کنید و دوباره تلاش کنید.');
        return;
      }
      App.state.token = null;
      try { localStorage.removeItem(TOKEN_KEY); } catch (e) { /* ignore */ }
      showLogin();
      toast(err.message, 'err');
    }
  }
  App.boot = bootApp;

  /* وضعیت اتصال روی صفحه‌ی ورود */
  function setServerStatus(kind, message) {
    const box = $('#serverStatus');
    if (!box) return;
    box.className = 'login-status ' + kind;
    if (kind === 'ok') {
      box.innerHTML = '<span class="dot"></span>' + esc(message || 'اتصال به سرور برقرار است');
    } else {
      box.innerHTML = '<span class="dot"></span>' + esc(message) +
        ' <button type="button" class="btn btn-xs btn-outline" id="retryBoot">تلاش دوباره</button>';
      const b = $('#retryBoot');
      if (b) b.onclick = () => location.reload();
    }
  }
  App.setServerStatus = setServerStatus;

  async function pingServer() {
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      if (!res.ok) throw new Error('bad');
      const data = await res.json();
      setServerStatus('ok', 'اتصال به سرور برقرار است — ' + (data.jalali || ''));
    } catch (e) {
      setServerStatus('err', 'سرور در دسترس نیست. چند لحظه صبر کنید و صفحه را دوباره بارگذاری کنید.');
    }
  }

  async function refreshCounts() {
    try {
      const data = await apiGet('/api/reports/dashboard');
      const d = data.dashboard;
      const set = (key, value) => {
        const el = document.querySelector(`[data-count="${key}"]`);
        if (el && value) { el.textContent = faNum(value); el.classList.remove('hidden'); }
        else if (el) el.classList.add('hidden');
      };
      set('repairs', d.repairs_in_progress);
      set('requests', d.requests_new);
      set('parts', d.low_stock_count);
      App.state.dashboard = d;
    } catch (e) { /* ignore */ }
  }
  App.refreshCounts = refreshCounts;

  document.addEventListener('DOMContentLoaded', () => {
    let token = null;
    try { token = localStorage.getItem(TOKEN_KEY); } catch (e) { /* ignore */ }
    if (token) {
      App.state.token = token;
      bootApp();
    } else {
      showLogin();
      pingServer();
    }
  });
})();
