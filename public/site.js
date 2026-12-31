/* ==========================================================================
   site.js — تعاملات وب‌سایت عمومی عرفان فیکس
   ========================================================================== */
(function () {
  'use strict';

  /* ---------- ابزارها ---------- */
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const faNum = (v) => String(v === null || v === undefined ? '' : v).replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[+d]);
  const money = (v) => faNum(Math.round(Number(v) || 0).toLocaleString('en-US')) + ' تومان';
  const fmtDate = (iso) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    try {
      return new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium' }).format(d);
    } catch (e) { return d.toLocaleDateString('fa-IR'); }
  };
  const api = async (path, options) => {
    const res = await fetch(path, Object.assign({ headers: { 'Content-Type': 'application/json' } }, options));
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) throw new Error(data.error || 'خطا در ارتباط با سرور');
    return data;
  };
  const escapeHtml = (s) => String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  /* ---------- تم شب و روز ---------- */
  const THEME_KEY = 'erfanfix-theme';
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem(THEME_KEY, theme); } catch (e) { /* ignore */ }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#0a0a0b' : '#f6f5f3');
  }
  (function initTheme() {
    let saved = null;
    try { saved = localStorage.getItem(THEME_KEY); } catch (e) { /* ignore */ }
    const prefersLight = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches;
    applyTheme(saved || (prefersLight ? 'light' : 'dark'));
  })();
  const themeToggle = $('#themeToggle');
  if (themeToggle) {
    themeToggle.addEventListener('click', () => {
      const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      applyTheme(next);
    });
  }

  /* ---------- صفحه لودینگ ---------- */
  window.addEventListener('load', () => {
    setTimeout(() => { const l = $('#loader'); if (l) l.classList.add('done'); }, 750);
  });
  setTimeout(() => { const l = $('#loader'); if (l && !l.classList.contains('done')) l.classList.add('done'); }, 4200);

  /* ---------- هدر و منو ---------- */
  const header = $('#header');
  const onScroll = () => {
    if (header) header.classList.toggle('scrolled', window.scrollY > 24);
    const sections = ['home', 'services', 'works', 'compare', 'tracking', 'request', 'contact'];
    let current = 'home';
    sections.forEach((id) => {
      const el = document.getElementById(id);
      if (el && el.getBoundingClientRect().top <= 140) current = id;
    });
    $$('.nav a').forEach((a) => {
      const href = a.getAttribute('href') || '';
      a.classList.toggle('active', href === '#' + current);
    });
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  const nav = $('#nav');
  const navToggle = $('#navToggle');
  if (navToggle) navToggle.addEventListener('click', () => nav.classList.toggle('open'));
  $$('.nav a').forEach((a) => a.addEventListener('click', () => nav && nav.classList.remove('open')));

  /* ---------- واژه چرخان ---------- */
  const words = ['نورپردازی', 'باند اکتیو', 'میکسر دیجیتال', 'دی‌جی و ارگ', 'لاین اری', 'ساب اکتیو'];
  let wordIndex = 0;
  const rotator = $('#rotator');
  if (rotator) {
    setInterval(() => {
      wordIndex = (wordIndex + 1) % words.length;
      rotator.style.opacity = '0';
      rotator.style.transform = 'translateY(8px)';
      setTimeout(() => {
        rotator.textContent = words[wordIndex];
        rotator.style.opacity = '1';
        rotator.style.transform = 'none';
      }, 220);
    }, 2600);
    rotator.style.transition = 'opacity .22s ease, transform .22s ease';
  }

  /* ---------- شمارنده ---------- */
  const counters = $$('[data-count]');
  const countObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      const el = entry.target;
      const target = Number(el.dataset.count) || 0;
      const suffix = el.dataset.suffix || '';
      let value = 0;
      const step = Math.max(1, Math.round(target / 55));
      const timer = setInterval(() => {
        value += step;
        if (value >= target) { value = target; clearInterval(timer); }
        el.textContent = faNum(value.toLocaleString('en-US')) + suffix;
      }, 22);
      countObserver.unobserve(el);
    });
  }, { threshold: .4 });
  counters.forEach((c) => countObserver.observe(c));

  /* ---------- نوار متحرک ---------- */
  const marquee = $('#marquee');
  if (marquee) {
    const items = ['تعمیر مووینگ هد و رقص نور', 'باند اکتیو و ساب', 'میکسر دیجیتال X32 · M32',
      'دی‌جی و ارگ', 'لاین اری', 'آمپلیفایر و پاور', 'پروژکتور و لیزر', 'ضمانت کتبی ۹۰ روزه',
      'رهگیری آنلاین دستگاه'];
    marquee.innerHTML = items.concat(items).map((t) => '<span>' + t + '</span>').join('');
  }

  /* ---------- خدمات ---------- */
  const ICONS = {
    light: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M9 18h6M10 21h4"/><path d="M12 3v2M5 6l1.5 1.5M19 6l-1.5 1.5M4 13h2M18 13h2"/><path d="M12 6a5 5 0 0 0-3 9h6a5 5 0 0 0-3-9Z"/></svg>',
    speaker: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="5" y="2" width="14" height="20" rx="2"/><circle cx="12" cy="15" r="3.2"/><circle cx="12" cy="7" r="1.6"/></svg>',
    mixer: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 8v8M12 6v12M17 9v7"/><circle cx="7" cy="11" r="1.6"/><circle cx="12" cy="9" r="1.6"/><circle cx="17" cy="13" r="1.6"/></svg>',
    dj: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.4"/><path d="M12 3v4M12 17v4M3 12h4M17 12h4"/></svg>',
    line: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 20 20 4"/><path d="M14 4h6v6"/><path d="M4 14v6h6"/><circle cx="7.5" cy="16.5" r="1.4"/></svg>',
    amp: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2" y="7" width="20" height="10" rx="2"/><path d="M6 12h3M15 12h3"/><circle cx="10.5" cy="12" r="1.2"/><circle cx="13.5" cy="12" r="1.2"/></svg>'
  };

  const SERVICES = [
    { icon: ICONS.light, title: 'تعمیرات تخصصی نورپردازی و رقص نور',
      text: 'مووینگ هد، پار و اسکنر، لامپ تخلیه و LED، کنترلر و دیمر رقص نور — تعمیر برد، مکانیک و کالیبراسیون.', tags: ['مووینگ هد', 'کنترلر DMX'] },
    { icon: ICONS.speaker, title: 'تعمیرات باند اکتیو و میکسر',
      text: 'باندهای اکتیو و پسیو، ساب‌ووفر، آمپلیفایر داخلی و میکسرهای آنالوگ با تست زیر بار واقعی.', tags: ['JBL', 'RCF', 'QSC'] },
    { icon: ICONS.mixer, title: 'تعمیرات تخصصی میکسر دیجیتال',
      text: 'Behringer X32، Midas M32، Yamaha TF و Allen & Heath — تعمیر برد صدا، فیدر، نمایشگر و برد USB.', tags: ['X32', 'M32'] },
    { icon: ICONS.dj, title: 'تعمیرات تخصصی دی‌جی و ارگ',
      text: 'CDJ و کنترلرهای دی‌جی، ارگ‌های یاماها و کورگ، تعویض کلاویه و بازگردانی تنظیمات صدا.', tags: ['Pioneer', 'Yamaha'] },
    { icon: ICONS.line, title: 'تعمیرات تخصصی لاین اری',
      text: 'ماژول آمپلیفایر، درایور، پاور و DSP لاین اری‌ها؛ تعمیر و تنظیم دقیق پاسخ فرکانسی.', tags: ['RCF HDL', 'dB'] },
    { icon: ICONS.amp, title: 'تعمیرات انواع باند و ساب‌های اکتیو',
      text: 'تعویض ووفر و کویل، تعمیر پاور سوئیچینگ، رفع نویز و محافظت حرارتی در باند و ساب اکتیو.', tags: ['پاور', 'ووفر'] }
  ];

  const servicesGrid = $('#servicesGrid');
  if (servicesGrid) {
    servicesGrid.innerHTML = SERVICES.map((s) => `
      <article class="service-card reveal">
        <div class="service-icon">${s.icon}</div>
        <h3>${s.title}</h3>
        <p>${s.text}</p>
        <div class="nums">${s.tags.map((t) => `<span class="badge brand">${t}</span>`).join('')}</div>
      </article>`).join('');
  }

  /* ---------- نمونه‌کارها ---------- */
  const WORKS = [
    { src: 'uploads/work-01.jpg', cat: 'light', title: 'تعمیر چرخ رنگ مووینگ هد' },
    { src: 'uploads/work-02.jpg', cat: 'light', title: 'بازسازی مکانیک هد لایت' },
    { src: 'uploads/work-03.jpg', cat: 'light', title: 'تعمیر دستگاه لیزر و پروژکتور' },
    { src: 'uploads/work-04.jpg', cat: 'light', title: 'تعویض لنز و تنظیم فوکوس' },
    { src: 'uploads/work-05.jpg', cat: 'light', title: 'سرویس کامل دستگاه نوری' },
    { src: 'uploads/work-06.jpg', cat: 'light', title: 'تعمیر برد دستگاه نورپردازی' },
    { src: 'uploads/work-07.jpg', cat: 'amp', title: 'تعویض خازن‌های آمپلیفایر E45' },
    { src: 'uploads/work-08.jpg', cat: 'amp', title: 'تعمیر پنل پاور آمپلیفایر' },
    { src: 'uploads/work-09.jpg', cat: 'mixer', title: 'سرویس میکسر یاماها MG16XU' },
    { src: 'uploads/work-10.jpg', cat: 'amp', title: 'تعمیر پاور آمپلیفایر استیج' },
    { src: 'uploads/work-11.jpg', cat: 'mixer', title: 'تعمیر میکسر دیجیتال X32' },
    { src: 'uploads/work-12.jpg', cat: 'dj', title: 'تعمیر ارگ یاماها PSR' }
  ];

  const grid = $('#portfolioGrid');
  let visibleWorks = WORKS.slice();
  function renderWorks() {
    if (!grid) return;
    grid.innerHTML = visibleWorks.map((w, i) => `
      <figure class="work" data-index="${i}">
        <img src="${w.src}" alt="${w.title}" loading="lazy">
        <figcaption>${w.title}</figcaption>
      </figure>`).join('');
    $$('.work', grid).forEach((el) => {
      el.addEventListener('click', () => openLightbox(Number(el.dataset.index)));
    });
  }
  renderWorks();

  $$('#workFilters .chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      $$('#workFilters .chip').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      const filter = chip.dataset.filter;
      visibleWorks = filter === 'all' ? WORKS.slice() : WORKS.filter((w) => w.cat === filter);
      renderWorks();
    });
  });

  let lightboxIndex = 0;
  function openLightbox(index) {
    lightboxIndex = index;
    const item = visibleWorks[index];
    if (!item) return;
    const box = document.createElement('div');
    box.className = 'lightbox';
    box.innerHTML = `
      <button class="lb-close" aria-label="بستن">✕</button>
      <button class="nav-btn prev" aria-label="قبلی">›</button>
      <button class="nav-btn next" aria-label="بعدی">‹</button>
      <div>
        <img src="${item.src}" alt="${item.title}">
        <div class="lb-cap">${item.title} — ${faNum(index + 1)} از ${faNum(visibleWorks.length)}</div>
      </div>`;
    document.body.appendChild(box);
    document.body.style.overflow = 'hidden';
    const close = () => { box.remove(); document.body.style.overflow = ''; document.removeEventListener('keydown', onKey); };
    const move = (delta) => {
      lightboxIndex = (lightboxIndex + delta + visibleWorks.length) % visibleWorks.length;
      const next = visibleWorks[lightboxIndex];
      box.querySelector('img').src = next.src;
      box.querySelector('.lb-cap').textContent = `${next.title} — ${faNum(lightboxIndex + 1)} از ${faNum(visibleWorks.length)}`;
    };
    const onKey = (e) => {
      if (e.key === 'Escape') close();
      if (e.key === 'ArrowLeft') move(1);
      if (e.key === 'ArrowRight') move(-1);
    };
    box.querySelector('.lb-close').onclick = close;
    box.querySelector('.prev').onclick = (e) => { e.stopPropagation(); move(-1); };
    box.querySelector('.next').onclick = (e) => { e.stopPropagation(); move(1); };
    box.addEventListener('click', (e) => { if (e.target === box) close(); });
    document.addEventListener('keydown', onKey);
  }

  /* ---------- اسلایدر قبل / بعد ---------- */
  const compare = $('#compare');
  if (compare) {
    const setPos = (clientX) => {
      const rect = compare.getBoundingClientRect();
      let pct = ((clientX - rect.left) / rect.width) * 100;
      pct = Math.max(2, Math.min(98, pct));
      compare.style.setProperty('--pos', pct + '%');
    };
    let dragging = false;
    compare.addEventListener('pointerdown', (e) => { dragging = true; setPos(e.clientX); compare.setPointerCapture(e.pointerId); });
    compare.addEventListener('pointermove', (e) => { if (dragging) setPos(e.clientX); });
    compare.addEventListener('pointerup', () => { dragging = false; });
    compare.addEventListener('pointercancel', () => { dragging = false; });
    compare.style.setProperty('--pos', '50%');
  }

  /* ---------- رهگیری ---------- */
  const trackForm = $('#trackForm');
  const trackResult = $('#trackResult');
  const trackInput = $('#trackInput');
  const STATUS_TONE = { accepted: 'info', diagnosing: 'info', repairing: 'warn', waiting_part: 'warn', ready: 'ok', delivered: 'ok', canceled: 'danger' };

  function renderTracking(t) {
    const steps = t.steps.map((s, i) => {
      const isCurrent = s.key === t.status;
      return `<div class="step ${s.done ? 'done' : ''} ${isCurrent ? 'current' : ''}">
        <div class="dot">${s.done ? '✓' : faNum(i + 1)}</div>
        <span>${s.label}</span>
      </div>`;
    }).join('');

    const history = t.history.length
      ? `<div class="timeline">${t.history.slice().reverse().map((h) => `
          <div class="tl"><b>${h.label}</b><small>${fmtDate(h.at)} ${h.note ? '— ' + escapeHtml(h.note) : ''}</small></div>`).join('')}</div>`
      : '';

    const invoice = t.invoice ? `
      <div class="card glass" style="margin-top:1.2rem">
        <div class="row between" style="margin-bottom:.6rem">
          <b>فاکتور ${escapeHtml(t.invoice.no)}</b>
          <span class="badge ${t.invoice.status === 'paid' ? 'ok' : 'warn'}">${t.invoice.status === 'paid' ? 'تسویه شده' : 'بدهکار'}</span>
        </div>
        <div class="table-wrap" style="border:none">
          <table class="data" style="min-width:auto">
            <thead><tr><th>شرح</th><th class="num">تعداد</th><th class="num">مبلغ</th></tr></thead>
            <tbody>${t.invoice.items.map((it) => `<tr><td>${escapeHtml(it.description)}</td><td class="num">${faNum(it.qty)}</td><td class="num">${money(it.total)}</td></tr>`).join('')}</tbody>
          </table>
        </div>
        <div class="row between" style="margin-top:.8rem">
          <span class="muted small">پرداخت‌شده: ${money(t.invoice.paid)}</span>
          <b>مانده: ${money(t.invoice.total - t.invoice.paid)}</b>
        </div>
        <button class="btn btn-outline btn-sm no-print" style="margin-top:.9rem" onclick="window.print()">چاپ رسید</button>
      </div>` : '';

    trackResult.innerHTML = `
      <div class="card glass">
        <div class="row between" style="margin-bottom:.8rem">
          <div>
            <div class="tiny faint">کد رهگیری</div>
            <b style="font-family:monospace;letter-spacing:1.5px;font-size:1.05rem">${escapeHtml(t.code)}</b>
          </div>
          <span class="badge ${STATUS_TONE[t.status] || 'info'}">${t.status_label}</span>
        </div>
        <div class="progress"><i style="width:${t.progress}%"></i></div>
        <div class="tiny faint">پیشرفت فرآیند: ${faNum(t.progress)}٪</div>
        <div class="steps">${steps}</div>
        <div class="track-meta">
          <div><small>مشتری</small><b>${escapeHtml(t.customer)}</b></div>
          <div><small>دستگاه</small><b>${escapeHtml(t.device)}</b></div>
          <div><small>تاریخ پذیرش</small><b>${fmtDate(t.received_at)}</b></div>
          <div><small>تحویل مقرر</small><b>${fmtDate(t.due_at)}</b></div>
          <div><small>مبلغ کل</small><b>${money(t.total)}</b></div>
          <div><small>مانده</small><b>${money(t.remaining)}</b></div>
        </div>
        ${t.problem ? `<p class="small muted" style="margin-top:1rem">شرح ایراد: ${escapeHtml(t.problem)}</p>` : ''}
        ${history}
        ${invoice}
      </div>`;
  }

  if (trackForm) {
    trackForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const code = (trackInput.value || '').trim().toUpperCase();
      if (!code) return;
      trackResult.innerHTML = '<div class="skeleton" style="height:110px"></div>';
      try {
        const data = await api('/api/public/tracking/' + encodeURIComponent(code));
        renderTracking(data.tracking);
      } catch (err) {
        trackResult.innerHTML = `<div class="form-result err show">${escapeHtml(err.message)}</div>`;
      }
    });
  }

  /* ---------- فرم درخواست ---------- */
  const requestForm = $('#requestForm');
  if (requestForm) {
    requestForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const result = $('#rqResult');
      const btn = $('#rqSubmit');
      const payload = {
        name: $('#rqName').value.trim(),
        phone: $('#rqPhone').value.trim(),
        device_type: $('#rqDevice').value,
        problem: $('#rqProblem').value.trim()
      };
      if (!payload.name || payload.name.length < 3) return showResult(result, 'نام و نام خانوادگی را کامل وارد کنید', false);
      if (!/^0?9\d{9}$/.test(payload.phone.replace(/[^\d]/g, ''))) return showResult(result, 'شماره موبایل معتبر نیست (مثال: 09121234567)', false);
      if (!payload.device_type) return showResult(result, 'نوع دستگاه را انتخاب کنید', false);
      if (payload.problem.length < 5) return showResult(result, 'شرح مشکل را کامل‌تر بنویسید', false);

      btn.disabled = true;
      btn.textContent = 'در حال ارسال…';
      try {
        const data = await api('/api/public/requests', { method: 'POST', body: JSON.stringify(payload) });
        result.className = 'form-result ok show';
        result.innerHTML = `
          <b>✅ درخواست شما ثبت شد</b>
          <p class="small" style="margin:.4rem 0 0">کد پیگیری درخواست شما:</p>
          <div class="token-box"><span>${escapeHtml(data.request.code)}</span>
            <button type="button" class="btn btn-xs btn-outline" id="copyCode">کپی</button></div>
          <p class="tiny faint" style="margin:.6rem 0 0">کارشناسان ما در اولین فرصت کاری با شما تماس می‌گیرند. این کد را نگه دارید.</p>`;
        const copyBtn = $('#copyCode');
        if (copyBtn) copyBtn.onclick = () => { navigator.clipboard.writeText(data.request.code); copyBtn.textContent = 'کپی شد'; };
        requestForm.reset();
      } catch (err) {
        showResult(result, err.message, false);
      } finally {
        btn.disabled = false;
        btn.innerHTML = 'ارسال درخواست <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="m22 2-7 20-4-9-9-4Z"/></svg>';
      }
    });
  }
  function showResult(el, message, success) {
    el.className = 'form-result ' + (success ? 'ok' : 'err') + ' show';
    el.textContent = message;
  }

  /* ---------- تنظیمات سایت ---------- */
  async function loadSite() {
    try {
      const { settings, stats } = await api('/api/public/site');
      const setText = (sel, value) => { const el = $(sel); if (el && value) el.textContent = value; };
      setText('#contactPhone', settings.phone + (settings.phone2 ? ' — ' + settings.phone2 : ''));
      setText('#contactHours', settings.work_hours);
      setText('#contactAddress', settings.address);
      setText('#footerPhone', 'تلفن: ' + settings.phone);
      setText('#footerAddress', settings.address);
      setText('#footerHours', settings.work_hours);
      setText('#mapAddress', settings.address);
      setText('#mapTitle', settings.shop_name);
      const tel = $('#telLink');
      if (tel && settings.phone) tel.href = 'tel:' + String(settings.phone).replace(/\s/g, '');
      const ig = $('#igLink');
      if (ig && settings.instagram) ig.href = 'https://instagram.com/' + settings.instagram.replace('@', '');

      const list = $('#contactList');
      if (list) {
        list.innerHTML = `
          <div class="info-item"><span class="ico">📞</span><div><b>تلفن</b><span>${escapeHtml(settings.phone)}</span></div></div>
          <div class="info-item"><span class="ico">☎️</span><div><b>تلفن ثابت</b><span>${escapeHtml(settings.phone2 || '—')}</span></div></div>
          <div class="info-item"><span class="ico">📍</span><div><b>آدرس</b><span>${escapeHtml(settings.address)}</span></div></div>
          <div class="info-item"><span class="ico">🕘</span><div><b>ساعات کاری</b><span>${escapeHtml(settings.work_hours)}</span></div></div>
          <div class="info-item"><span class="ico">📷</span><div><b>اینستاگرام</b><span>@${escapeHtml(settings.instagram || '')}</span></div></div>`;
      }
      const countersEls = $$('[data-count]');
      if (countersEls.length && stats) {
        countersEls[0].dataset.count = String(Math.max(1200, stats.delivered * 30 + 900));
      }
      const year = $('#year');
      if (year) {
        try {
          year.textContent = new Intl.DateTimeFormat('fa-IR', { year: 'numeric' }).format(new Date());
        } catch (e) { /* ignore */ }
      }
    } catch (err) {
      console.warn('تنظیمات سایت دریافت نشد:', err.message);
    }
  }
  loadSite();

  /* ---------- تیزر بلاگ ---------- */
  function renderTeaser() {
    const box = $('#blogTeaser');
    const posts = (window.BLOG_POSTS || []).slice(0, 3);
    if (!box || !posts.length) { if (box) box.innerHTML = ''; return; }
    box.innerHTML = posts.map((p) => `
      <a class="post-card" href="blog#${p.slug}">
        <span class="badge brand" style="align-self:flex-start">${p.category}</span>
        <h4>${p.title}</h4>
        <p>${p.excerpt}</p>
        <div class="meta"><span>${p.date}</span><span>·</span><span>${p.readTime} مطالعه</span></div>
      </a>`).join('');
  }

  /* ---------- نمایش تدریجی ---------- */
  const revealObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add('in');
        revealObserver.unobserve(entry.target);
      }
    });
  }, { threshold: .12 });
  const observeReveals = () => $$('.reveal').forEach((el) => revealObserver.observe(el));

  /* اجرای اولیه پس از بارگذاری داده‌های بلاگ */
  const boot = () => { renderTeaser(); observeReveals(); onScroll(); };
  if (window.BLOG_POSTS) boot();
  else window.addEventListener('load', boot);
})();
