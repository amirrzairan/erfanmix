/* ==========================================================================
   v-ops.js — بخش عملیاتی پنل: تعمیرات، مشتریان، انبار، خرید، فروش،
   صندوق و بانک، تأمین‌کنندگان و درخواست‌های آنلاین
   ========================================================================== */
(function () {
  'use strict';

  const {
    $, $$, esc, faNum, money, moneyT, num, jdate, jdateLong, jdatetime, todayJalali,
    toast, modal, confirm: confirmDialog, table, card, apiGet, apiPost, apiPut, apiDel,
    formModal, readForm, statusBadge, payBadge, methodLabel, go
  } = App;

  const settings = () => App.state.settings || {};
  const statuses = () => App.state.meta.statuses || {};

  /* ---------------------------------------------------------------- *
   *  چاپ از طریق iframe (بدون پنجره‌ی بازشو)
   * ---------------------------------------------------------------- */
  function printHtml(html) {
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;inset:0;width:0;height:0;border:0;opacity:0';
    document.body.appendChild(frame);
    const doc = frame.contentWindow.document;
    doc.open();
    doc.write(`<!DOCTYPE html><html lang="fa" dir="rtl"><head><meta charset="utf-8">
      <title>چاپ</title>
      <style>
        @page { size: A4; margin: 12mm; }
        body { font-family: Tahoma, 'Vazirmatn', sans-serif; direction: rtl; color: #111; font-size: 12px; line-height: 1.9; }
        .invoice-sheet { padding: 0; }
        .head { display: flex; justify-content: space-between; gap: 16px; border-bottom: 2px solid #e77201; padding-bottom: 10px; margin-bottom: 14px; }
        .head img { height: 58px; }
        h3 { margin: 0; font-size: 16px; }
        table { width: 100%; border-collapse: collapse; margin: 10px 0; }
        th, td { border: 1px solid #ccc; padding: 5px 7px; font-size: 11px; }
        th { background: #f4f2ef; }
        .totals { max-width: 280px; margin-inline-start: auto; }
        .totals div { display: flex; justify-content: space-between; padding: 4px 6px; }
        .totals .grand { background: #fdf1e5; font-weight: 700; border-radius: 6px; }
        .sign { display: flex; justify-content: space-between; margin-top: 26px; font-size: 11px; color: #555; }
        .stamp { border: 2px dashed #e77201; color: #e77201; border-radius: 50%; width: 84px; height: 84px;
                 display: flex; align-items: center; justify-content: center; font-size: 9px; font-weight: 700;
                 text-align: center; transform: rotate(-12deg); }
        .muted { color: #666; }
        .badge { display:inline-block; border:1px solid #ddd; border-radius: 10px; padding: 1px 7px; font-size: 10px; }
      </style></head><body>${html}</body></html>`);
    doc.close();
    setTimeout(() => {
      try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch (e) { toast('چاپ ممکن نشد', 'err'); }
      setTimeout(() => frame.remove(), 1500);
    }, 320);
  }
  App.printHtml = printHtml;

  function invoiceSheet(inv, extra = {}) {
    const s = settings();
    const items = (inv.items || []).map((it, i) => `<tr>
        <td>${faNum(i + 1)}</td>
        <td>${esc(it.description)}</td>
        <td>${it.kind === 'service' ? 'خدمات' : 'قطعه'}</td>
        <td>${faNum(it.qty)}</td>
        <td>${money(it.unit_price)}</td>
        <td>${money(it.total)}</td>
      </tr>`).join('');
    return `
      <div class="invoice-sheet">
        <div class="head">
          <div style="display:flex;gap:10px;align-items:center">
            <img src="/assets/logo.png" alt="عرفان فیکس">
            <div>
              <h3>${esc(s.shop_name || 'عرفان فیکس')}</h3>
              <div class="muted" style="font-size:11px">${esc(s.tagline || '')}</div>
              <div class="muted" style="font-size:11px">${esc(s.phone || '')} · ${esc(s.address || '')}</div>
            </div>
          </div>
          <div style="text-align:left">
            <h3>فاکتور فروش</h3>
            <div>شماره: <b>${esc(inv.no)}</b></div>
            <div>تاریخ: <b>${jdate(inv.date)}</b></div>
            ${inv.repair_code ? `<div>کد رهگیری: <b>${esc(inv.repair_code)}</b></div>` : ''}
          </div>
        </div>
        <div style="display:flex;justify-content:space-between;gap:14px;margin-bottom:8px">
          <div><b>خریدار:</b> ${esc(inv.customer_name || '—')}</div>
          <div><b>تلفن:</b> ${esc(inv.customer_phone || '—')}</div>
          <div><b>وضعیت:</b> <span class="badge">${inv.status === 'paid' ? 'تسویه شده' : inv.status === 'partial' ? 'پرداخت جزئی' : 'تسویه نشده'}</span></div>
        </div>
        <table>
          <thead><tr><th>#</th><th>شرح</th><th>نوع</th><th>تعداد</th><th>مبلغ واحد</th><th>جمع</th></tr></thead>
          <tbody>${items || '<tr><td colspan="6" style="text-align:center">—</td></tr>'}</tbody>
        </table>
        <div class="totals">
          <div><span>جمع کل</span><b>${moneyT(inv.subtotal)}</b></div>
          ${inv.discount ? `<div><span>تخفیف</span><b>${moneyT(inv.discount)}</b></div>` : ''}
          ${inv.tax ? `<div><span>مالیات بر ارزش افزوده</span><b>${moneyT(inv.tax)}</b></div>` : ''}
          <div class="grand"><span>مبلغ قابل پرداخت</span><b>${moneyT(inv.total)}</b></div>
          <div><span>پرداخت‌شده</span><b>${moneyT(inv.paid)}</b></div>
          <div><span>مانده</span><b>${moneyT(inv.total - inv.paid)}</b></div>
        </div>
        ${extra.note ? `<p class="muted">${esc(extra.note)}</p>` : ''}
        <div class="sign">
          <span>مهر و امضای فروشنده</span>
          <div class="stamp">${esc(s.shop_name || 'عرفان فیکس')}<br>${esc(s.phone || '')}</div>
          <span>امضای خریدار</span>
        </div>
      </div>`;
  }
  App.invoiceSheet = invoiceSheet;

  /* ================================================================ *
   *  ۱) تعمیرات
   * ================================================================ */

  async function repairsView(host) {
    const meta = App.state.meta;
    host.innerHTML = `
      <div class="toolbar">
        <input class="input search" id="rq" placeholder="جستجو: کد رهگیری، نام مشتری، مدل، سریال…">
        <select class="select" id="rStatus">
          <option value="">همه وضعیت‌ها</option>
          ${Object.entries(meta.statuses || statuses()).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}
        </select>
        <select class="select" id="rTech">
          <option value="">همه تکنسین‌ها</option>
          ${(meta.technicians || []).map((t) => `<option>${esc(t)}</option>`).join('')}
        </select>
        <label class="check"><input type="checkbox" id="rLate"> فقط تأخیری</label>
        <span class="grow"></span>
        <button class="btn btn-primary" id="btnNewRepair">+ پذیرش دستگاه</button>
      </div>
      <div id="repairsBody"><div class="loading"><div class="spinner"></div>بارگذاری…</div></div>`;

    const load = async () => {
      const params = new URLSearchParams();
      const q = $('#rq').value.trim();
      if (q) params.set('q', q);
      if ($('#rStatus').value) params.set('status', $('#rStatus').value);
      if ($('#rTech').value) params.set('technician', $('#rTech').value);
      if ($('#rLate').checked) params.set('late', '1');
      const data = await apiGet('/api/repairs?' + params.toString());
      const rows = data.repairs || [];
      const counts = {};
      rows.forEach((r) => { counts[r.status] = (counts[r.status] || 0) + 1; });
      $('#repairsBody').innerHTML = `
        <div class="row" style="margin-bottom:.8rem;gap:.4rem">
          ${Object.entries(meta.statuses || {}).map(([k, v]) =>
            `<span class="badge ${k === 'delivered' ? 'ok' : k === 'ready' ? 'brand' : 'info'}">${esc(v)}: ${faNum(counts[k] || 0)}</span>`).join('')}
        </div>
        ${table({
          cols: [
            { t: 'کد رهگیری', render: (r) => `<b style="font-family:monospace">${esc(r.code)}</b>` },
            { t: 'مشتری', render: (r) => `${esc(r.customer_name)}<br><small class="faint">${esc(r.customer_phone || '')}</small>` },
            { t: 'دستگاه', render: (r) => `${esc([r.device_type, r.brand, r.model].filter(Boolean).join(' '))}<br><small class="faint">${esc(r.problem || '').slice(0, 42)}</small>` },
            { t: 'وضعیت', render: (r) => statusBadge(r.status) },
            { t: 'تکنسین', k: 'technician' },
            { t: 'پذیرش', render: (r) => jdate(r.received_at) },
            { t: 'مبلغ', cls: 'num', render: (r) => money(r.total) },
            { t: 'مانده', cls: 'num', render: (r) => (r.remaining > 0 ? `<b style="color:var(--danger)">${money(r.remaining)}</b>` : '<span class="badge ok">تسویه</span>') },
            { t: '', render: (r) => `<button class="btn btn-xs btn-outline" data-open="${r.id}">جزئیات</button>` }
          ],
          rows,
          rowAttrs: (r) => {
            const late = r.due_at && r.status !== 'delivered' && r.status !== 'canceled' && new Date(r.due_at) < new Date();
            return `class="${late ? 'late-row' : ''}"`;
          },
          empty: 'تعمیری با این فیلترها یافت نشد'
        })}`;
      $$('[data-open]').forEach((b) => b.addEventListener('click', () => openRepair(Number(b.dataset.open))));
      $$('tbody tr').forEach((tr, i) => {
        tr.style.cursor = 'pointer';
        tr.addEventListener('click', (e) => {
          if (e.target.closest('button')) return;
          if (rows[i]) openRepair(rows[i].id);
        });
      });
    };

    $('#btnNewRepair').addEventListener('click', () => newRepairForm(load));
    ['#rq', '#rStatus', '#rTech', '#rLate'].forEach((sel) => {
      const el = $(sel);
      el.addEventListener(el.tagName === 'INPUT' && el.type === 'text' ? 'input' : 'change', debounce(load, 260));
    });
    if (!Object.keys(meta.statuses || {}).length) {
      const m = await apiGet('/api/repairs/meta');
      App.state.meta = Object.assign(App.state.meta, m);
    }
    await load();
  }

  function debounce(fn, ms) {
    let t;
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  }

  /* ---------------- پذیرش جدید ---------------- */
  App.Views.newRepairForm = newRepairForm;
  async function newRepairForm(onDone) {
    const [cust, meta] = await Promise.all([
      apiGet('/api/customers').catch(() => ({ customers: [] })),
      apiGet('/api/repairs/meta').catch(() => ({ statuses: {} }))
    ]);
    const customers = cust.customers || [];
    const body = `
      <form id="newRepairForm">
        <div class="form-section">
          <h4>مشتری</h4>
          <div class="form-grid">
            <div class="field span-2">
              <label>مشتری موجود</label>
              <select class="select" data-k="customer_id" id="nrCustomer">
                <option value="">— مشتری جدید —</option>
                ${customers.map((c) => `<option value="${c.id}">${esc(c.full_name)} — ${esc(c.phone || '')}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="form-grid" id="newCustomerFields">
            <div class="field"><label>نام مشتری جدید *</label><input class="input" data-k="new_name" placeholder="نام و نام خانوادگی"></div>
            <div class="field"><label>موبایل مشتری جدید</label><input class="input" data-k="new_phone" placeholder="09121234567"></div>
          </div>
        </div>
        <div class="form-section">
          <h4>دستگاه</h4>
          <div class="form-grid">
            <div class="field"><label>نوع دستگاه *</label>
              <input class="input" data-k="device_type" list="deviceTypes" placeholder="باند اکتیو">
              <datalist id="deviceTypes">${(meta.device_types || []).map((d) => `<option>${esc(d)}</option>`).join('')}
                <option>باند اکتیو</option><option>میکسر دیجیتال</option><option>نورپردازی</option><option>ارگ</option><option>دی‌جی</option><option>آمپلیفایر</option><option>لاین اری</option>
              </datalist>
            </div>
            <div class="field"><label>برند</label><input class="input" data-k="brand" placeholder="JBL"></div>
            <div class="field"><label>مدل</label><input class="input" data-k="model" placeholder="EON615"></div>
            <div class="field"><label>شماره سریال</label><input class="input" data-k="serial"></div>
            <div class="field span-2"><label>متعلقات همراه دستگاه</label><input class="input" data-k="accessories" placeholder="کابل برق، کیف حمل…"></div>
            <div class="field span-2"><label>شرح مشکل *</label><textarea class="textarea" data-k="problem" placeholder="مشکل اعلامی مشتری…"></textarea></div>
          </div>
        </div>
        <div class="form-section">
          <h4>اطلاعات پذیرش</h4>
          <div class="form-grid">
            <div class="field"><label>تکنسین مسئول</label>
              <input class="input" data-k="technician" list="techList" placeholder="عرفان">
              <datalist id="techList">${(meta.technicians || []).map((t) => `<option>${esc(t)}</option>`).join('')}</datalist>
            </div>
            <div class="field"><label>فوریت</label>
              <select class="select" data-k="priority">
                <option value="normal">عادی</option><option value="low">کم</option>
                <option value="high">بالا</option><option value="urgent">فوری</option>
              </select>
            </div>
            <div class="field"><label>تاریخ پذیرش</label><input class="input" data-k="received_at" value="${todayJalali()}" placeholder="1405/10/10"></div>
            <div class="field"><label>تاریخ تحویل مقرر</label><input class="input" data-k="due_at" placeholder="1405/10/17"></div>
            <div class="field"><label>دستمزد توافقی (تومان)</label><input class="input" data-k="labor_fee" placeholder="مثلاً 1500000"></div>
            <div class="field"><label>ضمانت (روز)</label><input class="input" data-k="warranty_days" value="90"></div>
            <div class="field"><label>نرخ مالیات (٪)</label><input class="input" data-k="tax_rate" value="${esc(settings().tax_rate || 9)}"></div>
            <div class="field"><label>یادداشت</label><input class="input" data-k="note"></div>
          </div>
        </div>
      </form>`;
    modal({
      title: 'پذیرش دستگاه جدید', body, wide: true,
      foot: `<button class="btn btn-primary" data-save>ثبت پذیرش</button>
             <button class="btn btn-ghost" data-close2>انصراف</button>`,
      onMount: (el, close) => {
        const form = $('#newRepairForm', el);
        el.querySelector('[data-close2]').onclick = close;
        el.querySelector('[data-save]').onclick = async () => {
          const data = readForm(form);
          if (!data.customer_id && !data.new_name) return toast('مشتری را انتخاب یا نام او را وارد کنید', 'err');
          if (!data.device_type) return toast('نوع دستگاه را وارد کنید', 'err');
          if (!data.problem) return toast('شرح مشکل را وارد کنید', 'err');
          const payload = {
            customer_id: data.customer_id ? Number(data.customer_id) : null,
            device_type: data.device_type, brand: data.brand, model: data.model, serial: data.serial,
            accessories: data.accessories, problem: data.problem, priority: data.priority,
            technician: data.technician, received_at: data.received_at, due_at: data.due_at || null,
            labor_fee: num(data.labor_fee), warranty_days: num(data.warranty_days),
            tax_rate: num(data.tax_rate), note: data.note
          };
          if (!payload.customer_id) payload.customer = { full_name: data.new_name, phone: data.new_phone };
          const btn = el.querySelector('[data-save]');
          btn.disabled = true;
          try {
            const res = await apiPost('/api/repairs', payload);
            toast('پذیرش با کد ' + res.repair.code + ' ثبت شد', 'ok');
            close();
            if (onDone) onDone();
            App.refreshCounts();
            openRepair(res.repair.id);
          } catch (err) { toast(err.message, 'err'); }
          finally { btn.disabled = false; }
        };
      }
    });
  }

  /* ---------------- جزئیات تعمیر ---------------- */
  async function openRepair(id) {
    const data = await apiGet('/api/repairs/' + id);
    const repair = data.repair;
    const st = statuses();
    const flow = data.flow || [];
    const statusButtons = flow.map((k) => `
      <button data-status="${k}" class="${repair.status === k ? 'on' : ''}">${esc(st[k] || k)}</button>`).join('');

    const partsRows = repair.parts.map((p) => `<tr>
        <td>${esc(p.part_name)}</td>
        <td>${faNum(p.qty)} ${esc(p.unit || '')}</td>
        <td class="num">${money(p.unit_price)}</td>
        <td class="num">${money(p.total)}</td>
        <td>${repair.status === 'delivered' ? '' : `<button class="btn btn-xs btn-danger" data-delpart="${p.id}">حذف</button>`}</td>
      </tr>`).join('');

    const histRows = (repair.history || []).map((h) => `
      <div class="h"><i></i><div><b>${esc(st[h.status] || h.status)}</b>
        <div class="tiny faint">${jdatetime(h.at)} ${h.note ? '— ' + esc(h.note) : ''} · ${esc(h.user || '')}</div></div></div>`).join('');

    const body = `
      <div class="row between" style="margin-bottom:.8rem">
        <div>
          <div class="tiny faint">کد رهگیری</div>
          <b style="font-family:monospace;font-size:1.1rem">${esc(repair.code)}</b>
        </div>
        <div class="row">${statusBadge(repair.status)}<span class="badge">${esc(repair.customer_name)}</span></div>
      </div>

      <div class="status-flow">${statusButtons}</div>

      <div class="detail-grid">
        <div>
          <div class="kv" style="margin-bottom:1rem">
            <div><small>دستگاه</small><b>${esc([repair.device_type, repair.brand, repair.model].filter(Boolean).join(' '))}</b></div>
            <div><small>سریال</small><b>${esc(repair.serial || '—')}</b></div>
            <div><small>مشتری</small><b>${esc(repair.customer_name)}</b></div>
            <div><small>موبایل</small><b>${esc(repair.customer_phone || '—')}</b></div>
            <div><small>تکنسین</small><b>${esc(repair.technician || '—')}</b></div>
            <div><small>پذیرش</small><b>${jdate(repair.received_at)}</b></div>
            <div><small>تحویل مقرر</small><b>${jdate(repair.due_at)}</b></div>
            <div><small>ضمانت</small><b>${faNum(repair.warranty_days)} روز</b></div>
          </div>
          <div class="card" style="background:var(--surface);margin-bottom:1rem">
            <div class="card-title">شرح ایراد و تشخیص</div>
            <p class="small" style="margin-bottom:.5rem"><b>ایراد:</b> ${esc(repair.problem || '—')}</p>
            <p class="small" style="margin-bottom:0"><b>تشخیص:</b> ${esc(repair.diagnosis || '—')}</p>
            ${repair.accessories ? `<p class="small" style="margin:.5rem 0 0"><b>متعلقات:</b> ${esc(repair.accessories)}</p>` : ''}
          </div>

          <div class="card" style="background:var(--surface)">
            <div class="card-title">قطعات مصرفی
              ${repair.status !== 'delivered' ? '<span class="grow"></span><button class="btn btn-xs btn-outline" id="addPart">+ افزودن قطعه</button>' : ''}
            </div>
            ${repair.parts.length ? `<table class="items-table"><thead><tr><th>قطعه</th><th>تعداد</th><th>مبلغ واحد</th><th>جمع</th><th></th></tr></thead><tbody>${partsRows}</tbody></table>`
              : '<p class="small faint" style="margin:0">قطعه‌ای ثبت نشده است.</p>'}
            <div id="addPartBox" class="hidden" style="margin-top:.8rem">
              <div class="row">
                <select class="select" id="partSelect" style="flex:1 1 220px"></select>
                <input class="input" id="partQty" value="1" style="width:90px" placeholder="تعداد">
                <button class="btn btn-primary btn-sm" id="partSave">ثبت</button>
              </div>
            </div>
          </div>

          <div class="card" style="background:var(--surface);margin-top:1rem">
            <div class="card-title">سابقه وضعیت‌ها</div>
            <div class="hist">${histRows || '<span class="small faint">—</span>'}</div>
          </div>
        </div>

        <div>
          <div class="card" style="background:var(--surface)">
            <div class="card-title">صورتحساب</div>
            <div class="kv" style="grid-template-columns:1fr">
              <div><small>دستمزد</small><b>${moneyT(repair.labor_fee)}</b></div>
              <div><small>قطعات</small><b>${moneyT(repair.parts_total)}</b></div>
              <div><small>جمع</small><b>${moneyT(repair.subtotal)}</b></div>
              <div><small>تخفیف</small><b>${moneyT(repair.discount)}</b></div>
              <div><small>مالیات (${faNum(repair.tax_rate)}٪)</small><b>${moneyT(repair.tax)}</b></div>
              <div><small>مبلغ نهایی</small><b style="color:var(--brand)">${moneyT(repair.total)}</b></div>
              <div><small>پرداخت‌شده</small><b>${moneyT(repair.paid)}</b></div>
              <div><small>مانده</small><b style="color:${repair.remaining > 0 ? 'var(--danger)' : 'var(--ok)'}">${moneyT(repair.remaining)}</b></div>
            </div>
            ${repair.invoice ? `<div class="row" style="margin-top:.8rem">
                <span class="badge ${repair.invoice.status === 'paid' ? 'ok' : 'warn'}">فاکتور ${esc(repair.invoice.no)}</span>
              </div>` : ''}
          </div>

          <div class="card" style="background:var(--surface);margin-top:1rem">
            <div class="card-title">اقدامات</div>
            <div style="display:grid;gap:.5rem">
              ${repair.status === 'delivered'
                ? '<span class="badge ok">دستگاه تحویل شده است</span>'
                : `<button class="btn btn-primary btn-sm" id="btnDeliver">تحویل و صدور فاکتور</button>`}
              ${repair.invoice && repair.remaining > 0
                ? `<button class="btn btn-outline btn-sm" id="btnPay">دریافت وجه (${moneyT(repair.remaining)})</button>` : ''}
              ${repair.invoice ? `<button class="btn btn-ghost btn-sm" id="btnPrint">چاپ فاکتور</button>` : ''}
              <button class="btn btn-ghost btn-sm" id="btnEdit">ویرایش اطلاعات</button>
              <button class="btn btn-ghost btn-sm" id="btnCopy">کپی کد رهگیری</button>
            </div>
          </div>
        </div>
      </div>`;

    const m = modal({ title: 'پرونده تعمیر ' + repair.code, body, wide: true, onMount: (el, close) => {
      el.querySelectorAll('[data-status]').forEach((btn) => {
        btn.onclick = async () => {
          const target = btn.dataset.status;
          if (target === repair.status) return;
          if (target === 'delivered') return toast('برای تحویل، از دکمه‌ی «تحویل و صدور فاکتور» استفاده کنید', 'warn');
          try {
            await apiPost(`/api/repairs/${repair.id}/status`, { status: target, note: 'تغییر وضعیت از پنل' });
            toast('وضعیت به «' + (st[target] || target) + '» تغییر کرد', 'ok');
            close(); openRepair(repair.id); refreshRepairs();
          } catch (err) { toast(err.message, 'err'); }
        };
      });

      const addPartBtn = el.querySelector('#addPart');
      if (addPartBtn) {
        addPartBtn.onclick = async () => {
          const box = el.querySelector('#addPartBox');
          box.classList.toggle('hidden');
          if (box.classList.contains('hidden')) return;
          const parts = await apiGet('/api/parts');
          el.querySelector('#partSelect').innerHTML = (parts.parts || []).map((p) =>
            `<option value="${p.id}">${esc(p.name)} — موجودی ${faNum(p.stock)} — ${money(p.sale_price)}</option>`).join('');
        };
      }
      const partSave = el.querySelector('#partSave');
      if (partSave) partSave.onclick = async () => {
        try {
          await apiPost(`/api/repairs/${repair.id}/parts`, {
            part_id: Number(el.querySelector('#partSelect').value),
            qty: num(el.querySelector('#partQty').value) || 1
          });
          toast('قطعه ثبت و از انبار کسر شد', 'ok');
          close(); openRepair(repair.id); refreshRepairs();
        } catch (err) { toast(err.message, 'err'); }
      };
      el.querySelectorAll('[data-delpart]').forEach((b) => {
        b.onclick = async () => {
          if (!(await confirmDialog('این قطعه حذف و به انبار برگردد؟'))) return;
          try {
            await apiDel('/api/repairs/parts/' + b.dataset.delpart);
            toast('قطعه حذف شد', 'ok');
            close(); openRepair(repair.id);
          } catch (err) { toast(err.message, 'err'); }
        };
      });

      const deliver = el.querySelector('#btnDeliver');
      if (deliver) deliver.onclick = () => deliverForm(repair, () => { close(); openRepair(repair.id); refreshRepairs(); });

      const pay = el.querySelector('#btnPay');
      if (pay) pay.onclick = () => payRepairForm(repair, () => { close(); openRepair(repair.id); refreshRepairs(); });

      const pr = el.querySelector('#btnPrint');
      if (pr) pr.onclick = async () => {
        const inv = await apiGet('/api/invoices/' + repair.invoice_id);
        printHtml(invoiceSheet(Object.assign({}, inv.invoice, { repair_code: repair.code, customer_phone: repair.customer_phone })));
      };

      el.querySelector('#btnEdit').onclick = () => editRepairForm(repair, () => { close(); openRepair(repair.id); });
      el.querySelector('#btnCopy').onclick = () => {
        navigator.clipboard.writeText(repair.code);
        toast('کد رهگیری کپی شد: ' + repair.code, 'ok');
      };
    } });
    return m;
  }
  App.Views.openRepair = openRepair;
  App.openRepair = openRepair;

  function refreshRepairs() {
    if (App.state.route === 'repairs') App.navigate('repairs');
    App.refreshCounts();
  }

  function deliverForm(repair, onDone) {
    modal({
      title: 'تحویل دستگاه و صدور فاکتور', narrow: true,
      body: `<form id="deliverForm">
        <p class="small muted">با تأیید، فاکتور فروش صادر و اسناد حسابداری ثبت می‌شود.</p>
        <div class="field"><label>تخفیف (تومان)</label><input class="input" data-k="discount" value="${repair.discount || 0}"></div>
        <div class="field"><label>نرخ مالیات (٪)</label><input class="input" data-k="tax_rate" value="${repair.tax_rate || 0}"></div>
        <div class="field"><label>ضمانت (روز)</label><input class="input" data-k="warranty_days" value="${repair.warranty_days || 0}"></div>
        <div class="field"><label>یادداشت فاکتور</label><input class="input" data-k="note"></div>
        <div class="kv">
          <div><small>دستمزد</small><b>${moneyT(repair.labor_fee)}</b></div>
          <div><small>قطعات</small><b>${moneyT(repair.parts_total)}</b></div>
        </div>
      </form>`,
      foot: `<button class="btn btn-primary" data-ok>تأیید و صدور فاکتور</button>
             <button class="btn btn-ghost" data-cancel>انصراف</button>`,
      onMount: (el, close) => {
        el.querySelector('[data-cancel]').onclick = close;
        el.querySelector('[data-ok]').onclick = async (e) => {
          e.target.disabled = true;
          const data = readForm($('#deliverForm', el));
          try {
            const res = await apiPost(`/api/repairs/${repair.id}/deliver`, {
              discount: num(data.discount), tax_rate: num(data.tax_rate),
              warranty_days: num(data.warranty_days), note: data.note
            });
            toast('فاکتور ' + res.invoice.no + ' صادر شد', 'ok');
            close();
            if (onDone) onDone();
          } catch (err) { toast(err.message, 'err'); e.target.disabled = false; }
        };
      }
    });
  }

  function payRepairForm(repair, onDone) {
    modal({
      title: 'دریافت وجه از مشتری', narrow: true,
      body: `<form id="payForm">
        <p class="small muted">مانده فاکتور: <b>${moneyT(repair.remaining)}</b></p>
        <div class="field"><label>مبلغ (تومان)</label><input class="input" data-k="amount" value="${repair.remaining}"></div>
        <div class="field"><label>روش پرداخت</label><select class="select" data-k="method">
          <option value="cash">نقدی</option><option value="bank">واریز بانکی</option><option value="cheque">چک / سفته</option>
        </select></div>
        <div class="field"><label>بانک</label><input class="input" data-k="bank"></div>
        <div class="field"><label>شماره چک</label><input class="input" data-k="cheque_no"></div>
        <div class="field"><label>سررسید چک</label><input class="input" data-k="due_date" placeholder="1405/11/05"></div>
        <div class="field"><label>توضیح</label><input class="input" data-k="note"></div>
      </form>`,
      foot: `<button class="btn btn-primary" data-ok>ثبت دریافت</button>
             <button class="btn btn-ghost" data-cancel>انصراف</button>`,
      onMount: (el, close) => {
        el.querySelector('[data-cancel]').onclick = close;
        el.querySelector('[data-ok]').onclick = async (e) => {
          e.target.disabled = true;
          const data = readForm($('#payForm', el));
          try {
            await apiPost(`/api/repairs/${repair.id}/payment`, {
              amount: num(data.amount), method: data.method, bank: data.bank,
              cheque_no: data.cheque_no, due_date: data.due_date || null, note: data.note
            });
            toast('دریافت وجه ثبت شد', 'ok');
            close();
            if (onDone) onDone();
          } catch (err) { toast(err.message, 'err'); e.target.disabled = false; }
        };
      }
    });
  }

  function editRepairForm(repair, onDone) {
    formModal({
      title: 'ویرایش پرونده تعمیر',
      values: Object.assign({}, repair, { received_at: jdate(repair.received_at), due_at: repair.due_at ? jdate(repair.due_at) : '' }),
      fields: [
        { k: 'device_type', label: 'نوع دستگاه' },
        { k: 'brand', label: 'برند' },
        { k: 'model', label: 'مدل' },
        { k: 'serial', label: 'شماره سریال' },
        { k: 'technician', label: 'تکنسین' },
        { k: 'priority', label: 'فوریت', type: 'select', options: [{ value: 'low', label: 'کم' }, { value: 'normal', label: 'عادی' }, { value: 'high', label: 'بالا' }, { value: 'urgent', label: 'فوری' }] },
        { k: 'received_at', label: 'تاریخ پذیرش' },
        { k: 'due_at', label: 'تاریخ تحویل مقرر' },
        { k: 'labor_fee', label: 'دستمزد (تومان)', type: 'number' },
        { k: 'discount', label: 'تخفیف (تومان)', type: 'number' },
        { k: 'tax_rate', label: 'نرخ مالیات (٪)', type: 'number' },
        { k: 'warranty_days', label: 'ضمانت (روز)', type: 'number' },
        { k: 'problem', label: 'شرح ایراد', type: 'textarea', span: true },
        { k: 'diagnosis', label: 'تشخیص تکنسین', type: 'textarea', span: true },
        { k: 'note', label: 'یادداشت', span: true }
      ],
      onSubmit: async (data, close) => {
        await apiPut('/api/repairs/' + repair.id, data);
        toast('پرونده به‌روزرسانی شد', 'ok');
        close();
        if (onDone) onDone();
      }
    });
  }

  /* ================================================================ *
   *  ۲) مشتریان
   * ================================================================ */
  async function customersView(host) {
    host.innerHTML = `
      <div class="toolbar">
        <input class="input search" id="cq" placeholder="جستجوی نام، تلفن یا کد مشتری…">
        <span class="grow"></span>
        <button class="btn btn-primary" id="btnNewCustomer">+ مشتری جدید</button>
      </div>
      <div id="customersBody"><div class="loading"><div class="spinner"></div>بارگذاری…</div></div>`;

    const load = async () => {
      const q = $('#cq').value.trim();
      const data = await apiGet('/api/customers?q=' + encodeURIComponent(q));
      const rows = data.customers || [];
      $('#customersBody').innerHTML = table({
        cols: [
          { t: 'مشتری', render: (c) => `<b>${esc(c.full_name)}</b><br><small class="faint">${esc(c.phone || '')}</small>` },
          { t: 'کد', k: 'code' },
          { t: 'تعمیرات', render: (c) => `${faNum(c.repairs_count || 0)} <small class="faint">(${faNum(c.active_repairs || 0)} فعال)</small>` },
          { t: 'گردش مالی', cls: 'num', render: (c) => money(c.total_business) },
          { t: 'مانده حساب', cls: 'num', render: (c) => c.balance > 0 ? `<b style="color:var(--danger)">${money(c.balance)}</b>` : '<span class="badge ok">تسویه</span>' },
          { t: 'آدرس', render: (c) => `<small class="faint">${esc((c.address || '—')).slice(0, 46)}</small>` },
          { t: '', render: (c) => `<button class="btn btn-xs btn-outline" data-open="${c.id}">پرونده</button>` }
        ],
        rows, empty: 'مشتری‌ای یافت نشد'
      });
      $$('[data-open]').forEach((b) => b.addEventListener('click', () => openCustomer(Number(b.dataset.open), load)));
    };
    $('#cq').addEventListener('input', debounce(load, 260));
    $('#btnNewCustomer').addEventListener('click', () => customerForm(null, load));
    await load();
  }

  function customerForm(customer, onDone) {
    formModal({
      title: customer ? 'ویرایش مشتری' : 'مشتری جدید',
      values: customer || {},
      fields: [
        { k: 'full_name', label: 'نام و نام خانوادگی', required: true },
        { k: 'phone', label: 'موبایل', placeholder: '09121234567' },
        { k: 'phone2', label: 'تلفن دوم' },
        { k: 'national_id', label: 'کد ملی' },
        { k: 'address', label: 'آدرس', span: true },
        { k: 'note', label: 'یادداشت', type: 'textarea', span: true }
      ],
      onSubmit: async (data, close) => {
        if (customer) await apiPut('/api/customers/' + customer.id, data);
        else await apiPost('/api/customers', data);
        toast('اطلاعات مشتری ذخیره شد', 'ok');
        close();
        if (onDone) onDone();
      }
    });
  }

  async function openCustomer(id, onDone) {
    const data = await apiGet('/api/customers/' + id);
    const c = data.customer;
    const body = `
      <div class="row between" style="margin-bottom:.8rem">
        <div><b style="font-size:1.05rem">${esc(c.full_name)}</b>
          <div class="tiny faint">${esc(c.phone || '')} · ${esc(c.address || '')}</div></div>
        <div class="row">
          <span class="badge ${c.balance > 0 ? 'danger' : 'ok'}">مانده: ${moneyT(c.balance)}</span>
        </div>
      </div>
      <div class="tabs">
        <button class="tab active" data-tab="repairs">تعمیرات (${faNum(c.repairs.length)})</button>
        <button class="tab" data-tab="invoices">فاکتورها (${faNum(c.invoices.length)})</button>
        <button class="tab" data-tab="payments">پرداخت‌ها (${faNum(c.payments.length)})</button>
      </div>
      <div id="custTab"></div>`;
    modal({
      title: 'پرونده مشتری', body, wide: true,
      onMount: (el, close) => {
        const render = (tab) => {
          const host2 = $('#custTab', el);
          if (tab === 'repairs') {
            host2.innerHTML = table({
              cols: [
                { t: 'کد', render: (r) => `<span style="font-family:monospace">${esc(r.code)}</span>` },
                { t: 'دستگاه', render: (r) => esc([r.device_type, r.brand, r.model].filter(Boolean).join(' ')) },
                { t: 'وضعیت', render: (r) => statusBadge(r.status) },
                { t: 'پذیرش', render: (r) => jdate(r.received_at) },
                { t: 'مبلغ', cls: 'num', render: (r) => money(r.total) }
              ],
              rows: c.repairs, empty: 'تعمیری ندارد'
            });
          } else if (tab === 'invoices') {
            host2.innerHTML = table({
              cols: [
                { t: 'شماره', k: 'no' },
                { t: 'تاریخ', render: (r) => jdate(r.date) },
                { t: 'کل', cls: 'num', render: (r) => money(r.total) },
                { t: 'پرداخت', cls: 'num', render: (r) => money(r.paid) },
                { t: 'وضعیت', render: (r) => payBadge(r.status) }
              ],
              rows: c.invoices, empty: 'فاکتوری ندارد'
            });
          } else {
            host2.innerHTML = table({
              cols: [
                { t: 'شماره', k: 'no' },
                { t: 'تاریخ', render: (r) => jdate(r.date) },
                { t: 'روش', render: (r) => methodLabel(r.method) },
                { t: 'مبلغ', cls: 'num', render: (r) => money(r.amount) }
              ],
              rows: c.payments, empty: 'پرداختی ثبت نشده'
            });
          }
        };
        el.querySelectorAll('.tab').forEach((t) => {
          t.onclick = () => {
            el.querySelectorAll('.tab').forEach((x) => x.classList.remove('active'));
            t.classList.add('active');
            render(t.dataset.tab);
          };
        });
        render('repairs');
        el.querySelector('.modal-foot') && null;
      },
      foot: `<button class="btn btn-outline" data-edit>ویرایش اطلاعات</button>
             <button class="btn btn-primary" data-new>پذیرش دستگاه جدید</button>
             <button class="btn btn-ghost" data-close2>بستن</button>`
    });
    const boxes = $$('.modal-backdrop');
    const last = boxes[boxes.length - 1];
    last.querySelector('[data-close2]').onclick = () => last.remove();
    last.querySelector('[data-edit]').onclick = () => { last.remove(); customerForm(c, onDone); };
    last.querySelector('[data-new]').onclick = () => { last.remove(); App.Views.newRepairForm(onDone); };
  }

  /* ================================================================ *
   *  ۳) انبار قطعات
   * ================================================================ */
  async function partsView(host) {
    host.innerHTML = `
      <div class="toolbar">
        <input class="input search" id="pq" placeholder="جستجوی نام، کد، بارکد یا گروه کالا…">
        <label class="check"><input type="checkbox" id="pLow"> فقط رو به اتمام</label>
        <span class="grow"></span>
        <button class="btn btn-ghost" id="btnMoves">گردش انبار</button>
        <button class="btn btn-primary" id="btnNewPart">+ کالای جدید</button>
      </div>
      <div id="partsBody"><div class="loading"><div class="spinner"></div>بارگذاری…</div></div>`;

    const load = async () => {
      const params = new URLSearchParams();
      if ($('#pq').value.trim()) params.set('q', $('#pq').value.trim());
      if ($('#pLow').checked) params.set('low', '1');
      const data = await apiGet('/api/parts?' + params.toString());
      const parts = data.parts || [];
      const totalCost = parts.reduce((s, p) => s + (p.stock_value_cost || 0), 0);
      const totalSale = parts.reduce((s, p) => s + (p.stock_value_sale || 0), 0);
      $('#partsBody').innerHTML = `
        <div class="stat-grid" style="grid-template-columns:repeat(auto-fit,minmax(160px,1fr))">
          <div class="stat"><div class="lbl">تعداد اقلام</div><div class="val">${faNum(parts.length)}</div></div>
          <div class="stat brand"><div class="lbl">ارزش موجودی (خرید)</div><div class="val" style="font-size:1.1rem">${moneyT(totalCost)}</div></div>
          <div class="stat ok"><div class="lbl">ارزش موجودی (فروش)</div><div class="val" style="font-size:1.1rem">${moneyT(totalSale)}</div></div>
          <div class="stat ${parts.filter((p) => p.low).length ? 'warn' : ''}"><div class="lbl">رو به اتمام</div><div class="val">${faNum(parts.filter((p) => p.low).length)}</div></div>
        </div>
        ${table({
          cols: [
            { t: 'کالا', render: (p) => `<b>${esc(p.name)}</b><br><small class="faint">${esc(p.code || '')} · ${esc(p.group_name || '')}</small>` },
            { t: 'موجودی', cls: 'num', render: (p) => `<b style="color:${p.low ? 'var(--danger)' : 'inherit'}">${faNum(p.stock)}</b> <small class="faint">${esc(p.unit || '')}</small>` },
            { t: 'حد سفارش', cls: 'num', render: (p) => faNum(p.min_stock) },
            { t: 'خرید', cls: 'num', render: (p) => money(p.purchase_price) },
            { t: 'فروش', cls: 'num', render: (p) => money(p.sale_price) },
            { t: 'ارزش', cls: 'num', render: (p) => money(p.stock_value_cost) },
            { t: 'محل', k: 'location' },
            { t: '', render: (p) => `<button class="btn btn-xs btn-outline" data-edit="${p.id}">ویرایش</button>
                <button class="btn btn-xs btn-ghost" data-adj="${p.id}">اصلاح</button>` }
          ],
          rows: parts, empty: 'کالایی یافت نشد'
        })}`;
      $$('[data-edit]').forEach((b) => b.onclick = () => partForm(parts.find((p) => p.id === Number(b.dataset.edit)), load));
      $$('[data-adj]').forEach((b) => b.onclick = () => adjustForm(parts.find((p) => p.id === Number(b.dataset.adj)), load));
    };

    $('#pq').addEventListener('input', debounce(load, 260));
    $('#pLow').addEventListener('change', load);
    $('#btnNewPart').addEventListener('click', () => partForm(null, load));
    $('#btnMoves').addEventListener('click', showMovements);
    await load();
  }

  async function partForm(part, onDone) {
    let suppliers = [];
    try { suppliers = (await apiGet('/api/suppliers')).suppliers || []; } catch (e) { /* ignore */ }
    formModal({
      title: part ? 'ویرایش کالا' : 'کالای جدید',
      values: part || {},
      fields: [
        { k: 'name', label: 'نام کالا', required: true, span: true },
        { k: 'group_name', label: 'گروه کالا' },
        { k: 'unit', label: 'واحد', value: 'عدد' },
        { k: 'barcode', label: 'بارکد' },
        { k: 'location', label: 'محل نگهداری' },
        { k: 'supplier_id', label: 'تأمین‌کننده', type: 'select', options: [{ value: '', label: '—' }].concat(suppliers.map((s) => ({ value: s.id, label: s.name }))) },
        { k: 'purchase_price', label: 'بهای خرید (تومان)', type: 'number' },
        { k: 'sale_price', label: 'قیمت فروش (تومان)', type: 'number' },
        { k: 'min_stock', label: 'حد سفارش', type: 'number' },
        { k: 'stock', label: part ? 'اصلاح موجودی به' : 'موجودی اولیه', type: 'number', hint: part ? 'در صورت تغییر، سند اصلاح انبار ثبت می‌شود' : '' }
      ],
      onSubmit: async (data, close) => {
        data.purchase_price = num(data.purchase_price);
        data.sale_price = num(data.sale_price);
        data.min_stock = num(data.min_stock);
        if (part) await apiPut('/api/parts/' + part.id, data);
        else await apiPost('/api/parts', data);
        toast('کالا ذخیره شد', 'ok');
        close();
        if (onDone) onDone();
      }
    });
  }

  function adjustForm(part, onDone) {
    formModal({
      title: 'اصلاح موجودی — ' + part.name,
      values: { qty: 0, note: 'شمارش فیزیکی' },
      fields: [
        { k: 'qty', label: 'تعداد اصلاح (مثبت یا منفی)', type: 'number', hint: 'موجودی فعلی: ' + faNum(part.stock) },
        { k: 'note', label: 'علت اصلاح', span: true }
      ],
      onSubmit: async (data, close) => {
        await apiPost('/api/parts/' + part.id + '/adjust', { qty: num(data.qty), note: data.note });
        toast('موجودی اصلاح شد', 'ok');
        close();
        if (onDone) onDone();
      }
    });
  }

  async function showMovements(partId) {
    const data = await apiGet('/api/parts/movements' + (partId ? '?part_id=' + partId : ''));
    const TYPE = { in: 'ورود', out: 'خروج', adjust: 'اصلاح', opening: 'ابتدای دوره' };
    modal({
      title: 'گردش انبار', wide: true,
      body: table({
        cols: [
          { t: 'تاریخ', render: (m) => jdate(m.date) },
          { t: 'کالا', render: (m) => `${esc(m.part_name)} <small class="faint">${esc(m.part_code || '')}</small>` },
          { t: 'نوع', render: (m) => `<span class="badge ${m.type === 'in' || m.type === 'opening' ? 'ok' : m.type === 'out' ? 'warn' : 'info'}">${TYPE[m.type] || m.type}</span>` },
          { t: 'تعداد', cls: 'num', render: (m) => faNum(m.qty) },
          { t: 'مانده', cls: 'num', render: (m) => faNum(m.balance) },
          { t: 'مرجع', render: (m) => `${esc(m.ref_type || '—')} ${m.ref_id ? '#' + faNum(m.ref_id) : ''}<br><small class="faint">${esc(m.note || '')}</small>` }
        ],
        rows: data.moves || [], empty: 'گردشی ثبت نشده'
      })
    });
  }

  /* ================================================================ *
   *  ۴) خرید
   * ================================================================ */
  async function purchasesView(host) {
    host.innerHTML = `<div class="toolbar">
        <span class="grow"></span>
        <button class="btn btn-primary" id="btnNewPurchase">+ فاکتور خرید</button>
      </div><div id="purchasesBody"><div class="loading"><div class="spinner"></div>بارگذاری…</div></div>`;
    const load = async () => {
      const data = await apiGet('/api/purchases');
      $('#purchasesBody').innerHTML = table({
        cols: [
          { t: 'شماره', k: 'no' },
          { t: 'تأمین‌کننده', render: (p) => esc(p.supplier_name || '—') },
          { t: 'تاریخ', render: (p) => jdate(p.date) },
          { t: 'مبلغ کل', cls: 'num', render: (p) => money(p.total) },
          { t: 'پرداخت', cls: 'num', render: (p) => money(p.paid) },
          { t: 'مانده', cls: 'num', render: (p) => p.remaining > 0 ? `<b style="color:var(--danger)">${money(p.remaining)}</b>` : '<span class="badge ok">تسویه</span>' },
          { t: '', render: (p) => `<button class="btn btn-xs btn-outline" data-open="${p.id}">اقلام</button>` }
        ],
        rows: data.purchases || [], empty: 'فاکتور خریدی ثبت نشده'
      });
      $$('[data-open]').forEach((b) => b.onclick = async () => {
        const one = await apiGet('/api/purchases/' + b.dataset.open);
        const p = one.purchase;
        modal({
          title: 'فاکتور خرید ' + p.no, wide: true,
          body: `<div class="kv" style="margin-bottom:1rem">
              <div><small>تأمین‌کننده</small><b>${esc(p.supplier_name || '—')}</b></div>
              <div><small>تاریخ</small><b>${jdate(p.date)}</b></div>
              <div><small>روش</small><b>${methodLabel(p.method)}</b></div>
              <div><small>جمع</small><b>${moneyT(p.total)}</b></div>
              <div><small>پرداخت‌شده</small><b>${moneyT(p.paid)}</b></div>
              <div><small>مانده</small><b>${moneyT(p.remaining)}</b></div>
            </div>
            ${table({
              cols: [
                { t: 'کالا', render: (it) => esc(it.part_name) },
                { t: 'تعداد', cls: 'num', render: (it) => faNum(it.qty) },
                { t: 'بهای واحد', cls: 'num', render: (it) => money(it.unit_cost) },
                { t: 'جمع', cls: 'num', render: (it) => money(it.total) }
              ],
              rows: p.items
            })}`
        });
      });
    };
    $('#btnNewPurchase').addEventListener('click', () => purchaseForm(load));
    await load();
  }

  async function purchaseForm(onDone) {
    const [sup, partsData] = await Promise.all([apiGet('/api/suppliers'), apiGet('/api/parts')]);
    const suppliers = sup.suppliers || [];
    const parts = partsData.parts || [];
    const rowHtml = (i) => `
      <tr>
        <td><select class="select" data-p="${i}">
          <option value="">انتخاب کالا…</option>
          ${parts.map((p) => `<option value="${p.id}" data-cost="${p.purchase_price}">${esc(p.name)}</option>`).join('')}
        </select></td>
        <td><input class="input" data-q="${i}" value="1" style="width:80px"></td>
        <td><input class="input" data-c="${i}" value="0" style="width:120px"></td>
        <td class="num" data-total="${i}">0</td>
        <td><button class="del" data-del="${i}">×</button></td>
      </tr>`;

    modal({
      title: 'فاکتور خرید جدید', wide: true,
      body: `<form id="purchaseForm">
        <div class="form-grid">
          <div class="field"><label>تأمین‌کننده</label><select class="select" data-k="supplier_id">
            ${suppliers.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></div>
          <div class="field"><label>تاریخ</label><input class="input" data-k="date" value="${todayJalali()}"></div>
          <div class="field"><label>روش پرداخت</label><select class="select" data-k="method">
            <option value="credit">نسیه</option><option value="cash">نقدی</option><option value="bank">بانکی</option>
          </select></div>
          <div class="field"><label>مبلغ پرداخت‌شده</label><input class="input" data-k="paid" value="0"></div>
          <div class="field"><label>تخفیف</label><input class="input" data-k="discount" value="0"></div>
          <div class="field"><label>مالیات</label><input class="input" data-k="tax" value="0"></div>
          <div class="field span-2"><label>توضیح</label><input class="input" data-k="note"></div>
        </div>
        <table class="items-table" style="margin-top:1rem">
          <thead><tr><th>کالا</th><th>تعداد</th><th>بهای واحد</th><th>جمع</th><th></th></tr></thead>
          <tbody id="purchaseRows">${[0, 1, 2].map(rowHtml).join('')}</tbody>
        </table>
        <button type="button" class="btn btn-sm btn-ghost" id="addRow">+ ردیف بیشتر</button>
        <div class="row between" style="margin-top:.8rem">
          <span class="muted small">جمع اقلام: <b id="purchaseTotal">0</b> تومان</span>
        </div>
      </form>`,
      foot: `<button class="btn btn-primary" data-save>ثبت فاکتور خرید</button>
             <button class="btn btn-ghost" data-close2>انصراف</button>`,
      onMount: (el, close) => {
        let rowCount = 3;
        const recalc = () => {
          let total = 0;
          $$('[data-p]', el).forEach((sel) => {
            const i = sel.dataset.p;
            const qty = num(el.querySelector(`[data-q="${i}"]`).value);
            const cost = num(el.querySelector(`[data-c="${i}"]`).value);
            const line = qty * cost;
            total += line;
            el.querySelector(`[data-total="${i}"]`).textContent = money(line);
          });
          $('#purchaseTotal', el).textContent = money(total);
        };
        el.addEventListener('input', recalc);
        el.addEventListener('change', (e) => {
          if (e.target.dataset.p !== undefined) {
            const sel = e.target;
            const opt = sel.selectedOptions[0];
            const cost = opt ? opt.dataset.cost : 0;
            el.querySelector(`[data-c="${sel.dataset.p}"]`).value = cost || 0;
            recalc();
          }
        });
        el.addEventListener('click', (e) => {
          if (e.target.dataset.del !== undefined) {
            e.target.closest('tr').remove();
            recalc();
          }
        });
        $('#addRow', el).onclick = () => {
          const tb = $('#purchaseRows', el);
          tb.insertAdjacentHTML('beforeend', rowHtml(rowCount));
          rowCount += 1;
          recalc();
        };
        el.querySelector('[data-close2]').onclick = close;
        el.querySelector('[data-save]').onclick = async () => {
          const data = readForm($('#purchaseForm', el));
          const items = [];
          $$('[data-p]', el).forEach((sel) => {
            const i = sel.dataset.p;
            if (!sel.value) return;
            items.push({
              part_id: Number(sel.value),
              qty: num(el.querySelector(`[data-q="${i}"]`).value),
              unit_cost: num(el.querySelector(`[data-c="${i}"]`).value)
            });
          });
          if (!items.length) return toast('حداقل یک کالا انتخاب کنید', 'err');
          try {
            await apiPost('/api/purchases', {
              supplier_id: Number(data.supplier_id), date: data.date, items,
              discount: num(data.discount), tax: num(data.tax), method: data.method, paid: num(data.paid), note: data.note
            });
            toast('فاکتور خرید ثبت و موجودی به‌روزرسانی شد', 'ok');
            close();
            if (onDone) onDone();
          } catch (err) { toast(err.message, 'err'); }
        };
      }
    });
  }

  /* ================================================================ *
   *  ۵) فروش و فاکتور
   * ================================================================ */
  async function salesView(host) {
    host.innerHTML = `
      <div class="toolbar">
        <input class="input search" id="sq" placeholder="جستجوی شماره فاکتور یا نام مشتری…">
        <select class="select" id="sStatus">
          <option value="">همه</option><option value="paid">تسویه شده</option>
          <option value="partial">پرداخت جزئی</option><option value="unpaid">تسویه نشده</option>
        </select>
        <span class="grow"></span>
        <span class="badge brand" id="salesSum">—</span>
      </div>
      <div id="salesBody"><div class="loading"><div class="spinner"></div>بارگذاری…</div></div>`;
    const load = async () => {
      const params = new URLSearchParams();
      if ($('#sq').value.trim()) params.set('q', $('#sq').value.trim());
      if ($('#sStatus').value) params.set('status', $('#sStatus').value);
      const data = await apiGet('/api/invoices?' + params.toString());
      const rows = data.invoices || [];
      const sum = rows.reduce((s, r) => s + r.total, 0);
      const unpaid = rows.reduce((s, r) => s + r.remaining, 0);
      $('#salesSum').textContent = 'جمع: ' + moneyT(sum) + ' — مانده: ' + moneyT(unpaid);
      $('#salesBody').innerHTML = table({
        cols: [
          { t: 'شماره', render: (r) => `<b>${esc(r.no)}</b>${r.repair_code ? `<br><small class="faint" style="font-family:monospace">${esc(r.repair_code)}</small>` : ''}` },
          { t: 'مشتری', k: 'customer_name' },
          { t: 'تاریخ', render: (r) => jdate(r.date) },
          { t: 'مبلغ', cls: 'num', render: (r) => money(r.total) },
          { t: 'پرداخت', cls: 'num', render: (r) => money(r.paid) },
          { t: 'مانده', cls: 'num', render: (r) => r.remaining > 0 ? `<b style="color:var(--danger)">${money(r.remaining)}</b>` : '—' },
          { t: 'وضعیت', render: (r) => payBadge(r.status) },
          { t: '', render: (r) => `<button class="btn btn-xs btn-outline" data-open="${r.id}">مشاهده</button>` }
        ],
        rows, empty: 'فاکتوری یافت نشد'
      });
      $$('[data-open]').forEach((b) => b.onclick = () => openInvoice(Number(b.dataset.open), load));
    };
    $('#sq').addEventListener('input', debounce(load, 260));
    $('#sStatus').addEventListener('change', load);
    await load();
  }

  async function openInvoice(id, onDone) {
    const data = await apiGet('/api/invoices/' + id);
    const inv = data.invoice;
    modal({
      title: 'فاکتور ' + inv.no, wide: true,
      body: `<div class="no-print" style="margin-bottom:.8rem">
          <button class="btn btn-primary btn-sm" id="printBtn">چاپ فاکتور</button>
          ${inv.repair_id ? `<button class="btn btn-outline btn-sm" id="openRepair">پرونده تعمیر</button>` : ''}
          ${inv.total - inv.paid > 0 ? `<button class="btn btn-outline btn-sm" id="payBtn">ثبت دریافت (${moneyT(inv.total - inv.paid)})</button>` : ''}
        </div>
        <div style="background:#fff;border-radius:14px;padding:.5rem">${invoiceSheet(Object.assign({}, inv, { customer_phone: inv.customer_phone, repair_code: inv.repair ? inv.repair.code : '' }))}</div>`,
      onMount: (el, close) => {
        $('#printBtn', el).onclick = () => printHtml(el.querySelector('.invoice-sheet').outerHTML);
        const ob = $('#openRepair', el);
        if (ob) ob.onclick = () => { close(); openRepair(inv.repair_id); };
        const pb = $('#payBtn', el);
        if (pb) pb.onclick = () => {
          if (!inv.repair_id) return toast('این فاکتور به پرونده تعمیر متصل نیست', 'warn');
          close();
          apiGet('/api/repairs/' + inv.repair_id).then((d) => payRepairForm(d.repair, onDone));
        };
      }
    });
  }

  /* ================================================================ *
   *  ۶) صندوق و بانک
   * ================================================================ */
  async function paymentsView(host) {
    host.innerHTML = `
      <div class="toolbar">
        <select class="select" id="payKind">
          <option value="">همه اسناد</option><option value="receipt">دریافتی</option><option value="payment">پرداختی</option>
        </select>
        <input class="input" id="payFrom" placeholder="از تاریخ 1405/09/01" style="width:150px">
        <input class="input" id="payTo" placeholder="تا تاریخ 1405/10/10" style="width:150px">
        <button class="btn btn-ghost btn-sm" id="payFilter">اعمال</button>
        <span class="grow"></span>
        <button class="btn btn-primary" id="btnNewReceipt">+ دریافتی</button>
        <button class="btn btn-outline" id="btnNewPayment">+ پرداختی</button>
      </div>
      <div id="paymentsBody"><div class="loading"><div class="spinner"></div>بارگذاری…</div></div>`;
    const load = async () => {
      const params = new URLSearchParams();
      if ($('#payKind').value) params.set('kind', $('#payKind').value);
      const from = $('#payFrom').value.trim();
      const to = $('#payTo').value.trim();
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      const data = await apiGet('/api/payments?' + params.toString());
      const rows = data.payments || [];
      const inSum = rows.filter((p) => p.kind === 'receipt').reduce((s, p) => s + p.amount, 0);
      const outSum = rows.filter((p) => p.kind === 'payment').reduce((s, p) => s + p.amount, 0);
      $('#paymentsBody').innerHTML = `
        <div class="stat-grid" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr))">
          <div class="stat ok"><div class="lbl">جمع دریافتی</div><div class="val" style="font-size:1.15rem">${moneyT(inSum)}</div></div>
          <div class="stat danger"><div class="lbl">جمع پرداختی</div><div class="val" style="font-size:1.15rem">${moneyT(outSum)}</div></div>
          <div class="stat brand"><div class="lbl">خالص</div><div class="val" style="font-size:1.15rem">${moneyT(inSum - outSum)}</div></div>
        </div>
        ${table({
          cols: [
            { t: 'شماره', k: 'no' },
            { t: 'نوع', render: (p) => `<span class="badge ${p.kind === 'receipt' ? 'ok' : 'danger'}">${p.kind === 'receipt' ? 'دریافتی' : 'پرداختی'}</span>` },
            { t: 'طرف حساب', render: (p) => esc(p.party_name) },
            { t: 'روش', render: (p) => methodLabel(p.method) },
            { t: 'تاریخ', render: (p) => jdate(p.date) },
            { t: 'مبلغ', cls: 'num', render: (p) => money(p.amount) },
            { t: 'جزئیات', render: (p) => `<small class="faint">${[p.bank, p.cheque_no && 'چک ' + p.cheque_no, p.due_date && 'سررسید ' + jdate(p.due_date)].filter(Boolean).map(esc).join(' · ') || '—'}</small>` }
          ],
          rows, empty: 'سندی ثبت نشده'
        })}`;
    };
    const openForm = (kind) => {
      formModal({
        title: kind === 'receipt' ? 'ثبت دریافتی جدید' : 'ثبت پرداختی جدید',
        values: { date: todayJalali(), method: 'cash' },
        fields: [
          { k: 'method', label: 'روش', type: 'select', options: [{ value: 'cash', label: 'نقدی' }, { value: 'bank', label: 'بانکی' }, { value: 'cheque', label: 'چک' }] },
          { k: 'party_type', label: 'طرف حساب', type: 'select', options: [{ value: 'customer', label: 'مشتری' }, { value: 'supplier', label: 'تأمین‌کننده' }, { value: 'other', label: 'سایر' }] },
          { k: 'party_id', label: 'شناسه طرف حساب', hint: 'برای مشتری/تأمین‌کننده، شناسه را وارد کنید' },
          { k: 'amount', label: 'مبلغ (تومان)', required: true },
          { k: 'date', label: 'تاریخ', value: todayJalali() },
          { k: 'bank', label: 'بانک' },
          { k: 'cheque_no', label: 'شماره چک' },
          { k: 'due_date', label: 'سررسید چک', placeholder: '1405/11/02' },
          { k: 'note', label: 'توضیح', span: true }
        ],
        onSubmit: async (data, close) => {
          await apiPost('/api/payments', {
            kind, method: data.method, party_type: data.party_type,
            party_id: data.party_id ? Number(data.party_id) : null, amount: num(data.amount),
            date: data.date, bank: data.bank, cheque_no: data.cheque_no,
            due_date: data.due_date || null, note: data.note
          });
          toast('سند ثبت شد', 'ok');
          close(); load();
        }
      });
    };
    $('#btnNewReceipt').onclick = () => openForm('receipt');
    $('#btnNewPayment').onclick = () => openForm('payment');
    $('#payKind').onchange = load;
    $('#payFilter').onclick = load;
    await load();
  }

  /* ================================================================ *
   *  ۷) تأمین‌کنندگان
   * ================================================================ */
  async function suppliersView(host) {
    host.innerHTML = `<div class="toolbar"><span class="grow"></span>
        <button class="btn btn-primary" id="btnNewSupplier">+ تأمین‌کننده جدید</button></div>
      <div id="suppliersBody"><div class="loading"><div class="spinner"></div>بارگذاری…</div></div>`;
    const load = async () => {
      const data = await apiGet('/api/suppliers');
      $('#suppliersBody').innerHTML = table({
        cols: [
          { t: 'نام', render: (s) => `<b>${esc(s.name)}</b>` },
          { t: 'تلفن', k: 'phone' },
          { t: 'آدرس', render: (s) => `<small class="faint">${esc(s.address || '—')}</small>` },
          { t: 'اقلام', cls: 'num', render: (s) => faNum(s.parts_count || 0) },
          { t: 'بدهی', cls: 'num', render: (s) => s.balance > 0 ? `<b style="color:var(--danger)">${money(s.balance)}</b>` : '<span class="badge ok">تسویه</span>' },
          { t: '', render: (s) => `<button class="btn btn-xs btn-outline" data-edit="${s.id}">ویرایش</button>` }
        ],
        rows: data.suppliers || [], empty: 'تأمین‌کننده‌ای ثبت نشده'
      });
      $$('[data-edit]').forEach((b) => b.onclick = () => supplierForm((data.suppliers || []).find((s) => s.id === Number(b.dataset.edit)), load));
    };
    $('#btnNewSupplier').onclick = () => supplierForm(null, load);
    await load();
  }

  function supplierForm(supplier, onDone) {
    formModal({
      title: supplier ? 'ویرایش تأمین‌کننده' : 'تأمین‌کننده جدید',
      values: supplier || {},
      fields: [
        { k: 'name', label: 'نام', required: true, span: true },
        { k: 'phone', label: 'تلفن' },
        { k: 'address', label: 'آدرس', span: true },
        { k: 'note', label: 'یادداشت', type: 'textarea', span: true }
      ],
      onSubmit: async (data, close) => {
        if (supplier) await apiPut('/api/suppliers/' + supplier.id, data);
        else await apiPost('/api/suppliers', data);
        toast('ذخیره شد', 'ok');
        close(); if (onDone) onDone();
      }
    });
  }

  /* ================================================================ *
   *  ۸) درخواست‌های آنلاین
   * ================================================================ */
  async function requestsView(host) {
    host.innerHTML = `<div class="toolbar">
        <select class="select" id="reqStatus">
          <option value="">همه</option><option value="new">جدید</option><option value="contacted">تماس گرفته شد</option>
          <option value="accepted">پذیرش شد</option><option value="rejected">رد شد</option>
        </select>
        <span class="grow"></span>
        <span class="badge brand" id="reqCount">—</span>
      </div><div id="requestsBody"><div class="loading"><div class="spinner"></div>بارگذاری…</div></div>`;
    const STATUS = { new: 'جدید', contacted: 'تماس گرفته شد', accepted: 'پذیرش شد', rejected: 'رد شد' };
    const load = async () => {
      const data = await apiGet('/api/requests?' + (($('#reqStatus').value) ? 'status=' + $('#reqStatus').value : ''));
      const rows = data.requests || [];
      $('#reqCount').textContent = 'درخواست‌های جدید: ' + faNum(rows.filter((r) => r.status === 'new').length);
      $('#requestsBody').innerHTML = table({
        cols: [
          { t: 'کد', render: (r) => `<b style="font-family:monospace">${esc(r.code)}</b>` },
          { t: 'متقاضی', render: (r) => `${esc(r.name)}<br><small class="faint">${esc(r.phone)}</small>` },
          { t: 'دستگاه', k: 'device_type' },
          { t: 'شرح مشکل', render: (r) => `<small>${esc((r.problem || '').slice(0, 70))}</small>` },
          { t: 'ثبت', render: (r) => jdatetime(r.created_at) },
          { t: 'وضعیت', render: (r) => `<span class="badge ${r.status === 'new' ? 'brand' : r.status === 'rejected' ? 'danger' : 'ok'}">${STATUS[r.status] || r.status}</span>` },
          { t: '', render: (r) => `<select class="select" style="width:130px;padding:.25rem .4rem;font-size:.75rem" data-st="${r.id}">
              ${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${r.status === k ? 'selected' : ''}>${v}</option>`).join('')}
            </select>` }
        ],
        rows, empty: 'درخواستی ثبت نشده'
      });
      $$('[data-st]').forEach((sel) => sel.onchange = async () => {
        try {
          await apiPatch('/api/requests/' + sel.dataset.st, { status: sel.value });
          toast('وضعیت درخواست به‌روزرسانی شد', 'ok');
          load(); App.refreshCounts();
        } catch (err) { toast(err.message, 'err'); }
      });
    };
    $('#reqStatus').onchange = load;
    await load();
  }

  /* ثبت ویوها */
  App.Views.repairs = Object.assign(repairsView, { perm: 'repairs' });
  App.Views.customers = Object.assign(customersView, { perm: 'customers' });
  App.Views.parts = Object.assign(partsView, { perm: 'parts' });
  App.Views.purchases = Object.assign(purchasesView, { perm: 'purchases' });
  App.Views.sales = Object.assign(salesView, { perm: 'sales' });
  App.Views.payments = Object.assign(paymentsView, { perm: 'sales' });
  App.Views.suppliers = Object.assign(suppliersView, { perm: 'suppliers' });
  App.Views.requests = Object.assign(requestsView, { perm: 'repairs' });
})();
