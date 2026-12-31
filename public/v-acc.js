/* ==========================================================================
   v-acc.js — داشبورد، حسابداری، گزارش‌ها، هزینه‌ها، حقوق و دستمزد،
   کاربران و تنظیمات
   ========================================================================== */
(function () {
  'use strict';

  const {
    $, $$, esc, faNum, money, moneyT, num, jdate, jdatetime, todayJalali,
    toast, modal, confirm: confirmDialog, table, apiGet, apiPost, apiPut,
    formModal, readForm, statusBadge, payBadge, go
  } = App;

  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

  /* ================================================================ *
   *  ۱) داشبورد
   * ================================================================ */
  async function dashboardView(host) {
    const data = await apiGet('/api/reports/dashboard');
    const d = data.dashboard;
    const months = d.months || [];
    const maxVal = Math.max(1, ...months.map((m) => Math.max(m.revenue, m.expense, Math.abs(m.profit))));

    const chart = months.map((m) => `
      <div class="col" title="${esc(m.label)} — درآمد ${money(m.revenue)} / هزینه ${money(m.expense)} / سود ${money(m.profit)}">
        <div class="bars">
          <div class="bar rev" style="height:${(m.revenue / maxVal) * 100}%"></div>
          <div class="bar exp" style="height:${(m.expense / maxVal) * 100}%"></div>
          <div class="bar prf" style="height:${(Math.abs(m.profit) / maxVal) * 100}%"></div>
        </div>
        <span class="lbl">${esc(m.label)}</span>
      </div>`).join('');

    const statusEntries = Object.entries(d.status_counts || {}).filter(([, v]) => v > 0);
    const totalRepairs = statusEntries.reduce((s, [, v]) => s + v, 0) || 1;
    const COLORS = ['#e77201', '#ff9a2e', '#42a5f5', '#2ecc71', '#ffb020', '#ff5c5c', '#9c6ade'];
    let offset = 0;
    const rings = statusEntries.map(([k, v], i) => {
      const pct = (v / totalRepairs) * 100;
      const circle = `<circle cx="66" cy="66" r="52" fill="none" stroke="${COLORS[i % COLORS.length]}"
        stroke-width="14" stroke-dasharray="${(pct * 3.267).toFixed(1)} 400"
        stroke-dashoffset="${(-offset * 3.267).toFixed(1)}" stroke-linecap="butt"></circle>`;
      offset += pct;
      return circle;
    }).join('');

    host.innerHTML = `
      <div class="stat-grid">
        <div class="stat brand">
          <div class="lbl">درآمد ${esc(d.month_label)}</div>
          <div class="val" style="font-size:1.25rem">${moneyT(d.revenue_month)}</div>
          <div class="sub">سود ماه: ${moneyT(d.profit_month)}</div>
        </div>
        <div class="stat ${d.profit_month >= 0 ? 'ok' : 'danger'}">
          <div class="lbl">سود / زیان ماه</div>
          <div class="val" style="font-size:1.25rem">${moneyT(d.profit_month)}</div>
          <div class="sub">هزینه ماه: ${moneyT(d.expense_month)}</div>
        </div>
        <div class="stat">
          <div class="lbl">تعمیرات در جریان</div>
          <div class="val">${faNum(d.repairs_in_progress)}</div>
          <div class="sub">${faNum(d.repairs_delivered_month)} تحویل در این ماه</div>
        </div>
        <div class="stat ${d.late_repairs ? 'warn' : 'ok'}">
          <div class="lbl">تعمیرات تأخیری</div>
          <div class="val">${faNum(d.late_repairs)}</div>
          <div class="sub">از تاریخ تحویل مقرر گذشته</div>
        </div>
        <div class="stat ${d.receivables ? 'warn' : ''}">
          <div class="lbl">مطالبات از مشتریان</div>
          <div class="val" style="font-size:1.2rem">${moneyT(d.receivables)}</div>
        </div>
        <div class="stat ${d.payables ? 'danger' : ''}">
          <div class="lbl">بدهی به تأمین‌کنندگان</div>
          <div class="val" style="font-size:1.2rem">${moneyT(d.payables)}</div>
        </div>
        <div class="stat ok">
          <div class="lbl">موجودی صندوق و بانک</div>
          <div class="val" style="font-size:1.2rem">${moneyT(d.cash)}</div>
        </div>
        <div class="stat ${d.low_stock_count ? 'warn' : ''}">
          <div class="lbl">اقلام رو به اتمام</div>
          <div class="val">${faNum(d.low_stock_count)}</div>
          <div class="sub">${faNum(d.requests_new || 0)} درخواست آنلاین جدید</div>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:1.4fr 1fr;gap:1rem" class="dash-grid">
        <div class="card">
          <div class="card-title">روند درآمد، هزینه و سود (۶ ماه اخیر)
            <span class="grow"></span>
            <span class="legend">
              <span><i style="background:var(--brand)"></i>درآمد</span>
              <span><i style="background:#7a7a80"></i>هزینه</span>
              <span><i style="background:var(--ok)"></i>سود</span>
            </span>
          </div>
          <div class="chart">${chart}</div>
        </div>

        <div class="card">
          <div class="card-title">وضعیت تعمیرات</div>
          <div class="donut">
            <svg viewBox="0 0 132 132">
              <circle class="ring-bg" cx="66" cy="66" r="52" fill="none" stroke-width="14"></circle>
              ${rings}
            </svg>
            <div class="donut-legend">
              ${statusEntries.map(([k, v], i) => `<span><i style="background:${COLORS[i % COLORS.length]}"></i>
                ${esc((d.status_labels || {})[k] || k)}: <b>${faNum(v)}</b></span>`).join('') || '<span class="faint">—</span>'}
            </div>
          </div>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:1rem;margin-top:1rem" class="dash-grid-3">
        <div class="card">
          <div class="card-title">آخرین تعمیرات</div>
          <div class="mini-list">
            ${(d.recent_repairs || []).map((r) => `
              <div class="mini-item">
                <div class="grow">
                  <b>${esc(r.customer_name)}</b>
                  <small>${esc([r.device_type, r.brand].filter(Boolean).join(' '))} · ${esc(r.code)}</small>
                </div>
                ${statusBadge(r.status)}
              </div>`).join('') || '<span class="small faint">—</span>'}
          </div>
        </div>

        <div class="card">
          <div class="card-title">پرمصرف‌ترین قطعات</div>
          <div class="mini-list">
            ${(d.top_parts || []).map((p) => `
              <div class="mini-item">
                <div class="grow"><b>${esc(p.name)}</b><small>${faNum(p.qty)} عدد مصرف‌شده</small></div>
                <span class="badge">${money(p.amount)}</span>
              </div>`).join('') || '<span class="small faint">—</span>'}
          </div>
        </div>

        <div class="card">
          <div class="card-title">اقلام رو به اتمام</div>
          <div class="mini-list">
            ${(d.low_stock || []).map((p) => `
              <div class="mini-item">
                <div class="grow"><b>${esc(p.name)}</b><small>حد سفارش: ${faNum(p.min_stock)}</small></div>
                <span class="badge ${p.stock <= 0 ? 'danger' : 'warn'}">${faNum(p.stock)}</span>
              </div>`).join('') || '<span class="small faint">موجودی همه اقلام مناسب است</span>'}
          </div>
        </div>
      </div>

      <div class="card" style="margin-top:1rem">
        <div class="card-title">دسترسی سریع</div>
        <div class="row">
          <button class="btn btn-primary btn-sm" data-go="repairs">پذیرش دستگاه جدید</button>
          <button class="btn btn-outline btn-sm" data-go="parts">انبار قطعات</button>
          <button class="btn btn-outline btn-sm" data-go="sales">فاکتورها</button>
          <button class="btn btn-outline btn-sm" data-go="reports">گزارش‌های مالی</button>
          <button class="btn btn-outline btn-sm" data-go="sms">پنل پیامک</button>
        </div>
      </div>

      <style>
        @media (max-width: 1100px) { .dash-grid, .dash-grid-3 { grid-template-columns: 1fr !important; } }
      </style>`;

    $$('[data-go]').forEach((b) => b.onclick = () => go(b.dataset.go));
    $$('.mini-item').forEach((mi) => { mi.style.cursor = 'default'; });
  }

  /* ================================================================ *
   *  ۲) حسابداری
   * ================================================================ */
  async function accountingView(host) {
    host.innerHTML = `
      <div class="tabs">
        <button class="tab active" data-tab="accounts">کدینگ حساب‌ها</button>
        <button class="tab" data-tab="journal">دفتر روزنامه</button>
        <button class="tab" data-tab="ledger">دفتر معین</button>
      </div>
      <div class="toolbar" id="accToolbar"></div>
      <div id="accBody"><div class="loading"><div class="spinner"></div>بارگذاری…</div></div>`;

    let currentTab = 'accounts';
    let selectedLedger = null;
    let initialLedger = null;
    const tabs = $$('.tab', host);
    tabs.forEach((t) => t.onclick = () => {
      tabs.forEach((x) => x.classList.remove('active'));
      t.classList.add('active');
      currentTab = t.dataset.tab;
      render();
    });

    async function render() {
      const bar = $('#accToolbar');
      const body = $('#accBody');
      body.innerHTML = '<div class="loading"><div class="spinner"></div>بارگذاری…</div>';
      if (currentTab === 'accounts') {
        bar.innerHTML = `<span class="grow"></span><span class="badge brand">کدینگ استاندارد دوطرفه</span>`;
        const data = await apiGet('/api/accounts');
        const TYPE = { asset: 'دارایی', liability: 'بدهی', equity: 'سرمایه', revenue: 'درآمد', expense: 'هزینه' };
        const groups = {};
        (data.accounts || []).forEach((a) => { (groups[a.type] = groups[a.type] || []).push(a); });
        body.innerHTML = Object.entries(groups).map(([type, accs]) => `
          <div class="card" style="margin-bottom:1rem">
            <div class="card-title">${TYPE[type] || type}
              <span class="grow"></span>
              <span class="badge">جمع: ${moneyT(accs.reduce((s, a) => s + Math.abs(a.balance || 0), 0))}</span>
            </div>
            ${table({
              cols: [
                { t: 'کد', render: (a) => `<b style="font-family:monospace">${esc(a.code)}</b>` },
                { t: 'نام حساب', k: 'name' },
                { t: 'ماهیت', render: (a) => `<span class="badge ${a.side === 'debit' ? 'info' : 'warn'}">${a.side === 'debit' ? 'بدهکار' : 'بستانکار'}</span>` },
                { t: 'مانده', cls: 'num', render: (a) => (a.balance ? money(a.balance) : '—') },
                { t: '', render: (a) => `<button class="btn btn-xs btn-ghost" data-ledger="${esc(a.code)}">دفتر معین</button>` }
              ],
              rows: accs
            })}
          </div>`).join('');
        $$('[data-ledger]').forEach((b) => b.onclick = () => {
          tabs.forEach((x) => x.classList.remove('active'));
          tabs[2].classList.add('active');
          currentTab = 'ledger';
          selectedLedger = b.dataset.ledger;
          initialLedger = b.dataset.ledger;
          render();
        });
      } else if (currentTab === 'journal') {
        bar.innerHTML = `<button class="btn btn-primary btn-sm" id="newEntry">+ سند دستی</button>
          <span class="grow"></span>
          <input class="input" id="jFrom" placeholder="از تاریخ"><input class="input" id="jTo" placeholder="تا تاریخ">
          <button class="btn btn-ghost btn-sm" id="jFilter">فیلتر</button>`;
        const data = await apiGet('/api/journal?limit=80');
        const entries = data.entries || [];
        body.innerHTML = `<div class="card"><div class="card-title">دفتر روزنامه
            <span class="grow"></span><span class="badge">${faNum(entries.length)} سند اخیر</span></div>
          <div class="mini-list">
            ${entries.map((e) => `
              <div class="mini-item" style="flex-direction:column;align-items:stretch">
                <div class="row between">
                  <b>${esc(e.no)} — ${esc(e.description || '')}</b>
                  <span class="badge">${jdate(e.date)}</span>
                </div>
                <table class="items-table" style="margin-top:.4rem">
                  <thead><tr><th>حساب</th><th>بدهکار</th><th>بستانکار</th><th>شرح</th></tr></thead>
                  <tbody>${(e.lines || []).map((l) => `<tr>
                    <td><small>${esc(l.account_code)} — ${esc(l.account_name || '')}</small></td>
                    <td class="num">${l.debit ? money(l.debit) : '—'}</td>
                    <td class="num">${l.credit ? money(l.credit) : '—'}</td>
                    <td><small class="faint">${esc(l.description || '')}</small></td>
                  </tr>`).join('')}</tbody>
                </table>
              </div>`).join('') || '<div class="empty">سندی ثبت نشده</div>'}
          </div></div>`;
        $('#newEntry').onclick = () => newEntryForm(render);
        $('#jFilter').onclick = async () => {
          const from = $('#jFrom').value.trim();
          const to = $('#jTo').value.trim();
          const q = [];
          if (from) q.push('from=' + encodeURIComponent(from));
          if (to) q.push('to=' + encodeURIComponent(to));
          const filtered = await apiGet('/api/journal?limit=200&' + q.join('&'));
          body.querySelector('.badge').textContent = faNum((filtered.entries || []).length) + ' سند';
          body.innerHTML = `<div class="card"><div class="card-title">دفتر روزنامه فیلترشده</div>
            <div class="mini-list">${(filtered.entries || []).map((e) => `
              <div class="mini-item" style="flex-direction:column;align-items:stretch">
                <div class="row between"><b>${esc(e.no)} — ${esc(e.description || '')}</b><span class="badge">${jdate(e.date)}</span></div>
                <table class="items-table"><tbody>${(e.lines || []).map((l) => `<tr>
                  <td><small>${esc(l.account_code)} ${esc(l.account_name || '')}</small></td>
                  <td class="num">${l.debit ? money(l.debit) : ''}</td>
                  <td class="num">${l.credit ? money(l.credit) : ''}</td></tr>`).join('')}</tbody></table>
              </div>`).join('') || '<div class="empty">سندی در این بازه نیست</div>'}</div></div>`;
        };
      } else {
        bar.innerHTML = `<select class="select" id="ledgerAcc" style="min-width:260px"></select>
          <input class="input" id="lFrom" placeholder="از تاریخ"><input class="input" id="lTo" placeholder="تا تاریخ">
          <button class="btn btn-ghost btn-sm" id="lFilter">اعمال</button><span class="grow"></span>
          <span class="badge brand" id="ledgerBal">—</span>`;
        if (!selectedLedger) selectedLedger = initialLedger;
        const accs = await apiGet('/api/accounts');
        $('#ledgerAcc').innerHTML = (accs.accounts || []).map((a) =>
          `<option value="${esc(a.code)}" ${selectedLedger === a.code ? 'selected' : ''}>${esc(a.code)} — ${esc(a.name)}</option>`).join('');
        const load = async () => {
          const code = $('#ledgerAcc').value;
          selectedLedger = code;
          const q = [];
          if ($('#lFrom').value.trim()) q.push('from=' + encodeURIComponent($('#lFrom').value.trim()));
          if ($('#lTo').value.trim()) q.push('to=' + encodeURIComponent($('#lTo').value.trim()));
          const data = await apiGet(`/api/reports/ledger?account_code=${encodeURIComponent(code)}&${q.join('&')}`);
          $('#ledgerBal').textContent = 'مانده: ' + moneyT(data.balance);
          body.innerHTML = `<div class="card"><div class="card-title">${esc(data.account.code)} — ${esc(data.account.name)}</div>
            ${table({
              cols: [
                { t: 'تاریخ', render: (l) => jdate(l.date) },
                { t: 'سند', render: (l) => esc(l.no) },
                { t: 'شرح', render: (l) => `<small>${esc(l.description || l.entry_desc || '')}</small>` },
                { t: 'بدهکار', cls: 'num', render: (l) => (l.debit ? money(l.debit) : '—') },
                { t: 'بستانکار', cls: 'num', render: (l) => (l.credit ? money(l.credit) : '—') },
                { t: 'مانده', cls: 'num', render: (l) => money(l.running) }
              ],
              rows: data.lines, empty: 'گردشی برای این حساب نیست'
            })}</div>`;
        };
        selectedLedger = $('#ledgerAcc').value || selectedLedger;
        $('#ledgerAcc').onchange = load;
        $('#lFilter').onclick = load;
        await load();
      }
    }

    await render();
  }

  function newEntryForm(onDone) {
    (async () => {
      const accs = (await apiGet('/api/accounts')).accounts || [];
      const row = (i) => `<tr>
        <td><select class="select" data-a="${i}">${accs.map((a) => `<option value="${a.code}">${esc(a.code)} — ${esc(a.name)}</option>`).join('')}</select></td>
        <td><input class="input" data-d="${i}" value="0" style="width:110px"></td>
        <td><input class="input" data-cr="${i}" value="0" style="width:110px"></td>
        <td><button class="del" data-del="${i}">×</button></td>
      </tr>`;
      modal({
        title: 'ثبت سند دستی', wide: true,
        body: `<form id="entryForm">
          <div class="form-grid">
            <div class="field"><label>تاریخ</label><input class="input" data-k="date" value="${todayJalali()}"></div>
            <div class="field span-2"><label>شرح سند</label><input class="input" data-k="description" placeholder="مثلاً: خرید ملزومات"></div>
          </div>
          <table class="items-table">
            <thead><tr><th>حساب</th><th>بدهکار</th><th>بستانکار</th><th></th></tr></thead>
            <tbody id="entryRows">${[0, 1].map(row).join('')}</tbody>
          </table>
          <button type="button" class="btn btn-sm btn-ghost" id="addEntryRow">+ ردیف</button>
          <div class="row between" style="margin-top:.6rem">
            <span class="small muted">جمع بدهکار: <b id="sumDr">0</b></span>
            <span class="small muted">جمع بستانکار: <b id="sumCr">0</b></span>
            <span id="balanceTag" class="badge">—</span>
          </div>
        </form>`,
        foot: `<button class="btn btn-primary" data-save>ثبت سند</button>
               <button class="btn btn-ghost" data-close2>انصراف</button>`,
        onMount: (el, close) => {
          let count = 2;
          const recalc = () => {
            let dr = 0; let cr = 0;
            $$('[data-d]', el).forEach((inp) => { dr += num(inp.value); });
            $$('[data-cr]', el).forEach((inp) => { cr += num(inp.value); });
            $('#sumDr', el).textContent = money(dr);
            $('#sumCr', el).textContent = money(cr);
            const tag = $('#balanceTag', el);
            const balanced = Math.abs(dr - cr) < 1 && dr > 0;
            tag.className = 'badge ' + (balanced ? 'ok' : 'danger');
            tag.textContent = balanced ? 'تراز است' : 'تراز نیست';
          };
          el.addEventListener('input', recalc);
          el.addEventListener('click', (e) => { if (e.target.dataset.del !== undefined) { e.target.closest('tr').remove(); recalc(); } });
          $('#addEntryRow', el).onclick = () => {
            $('#entryRows', el).insertAdjacentHTML('beforeend', row(count));
            count += 1; recalc();
          };
          el.querySelector('[data-close2]').onclick = close;
          el.querySelector('[data-save]').onclick = async () => {
            const data = readForm($('#entryForm', el));
            const lines = [];
            $$('[data-a]', el).forEach((sel) => {
              const i = sel.dataset.a;
              const debit = num(el.querySelector(`[data-d="${i}"]`).value);
              const credit = num(el.querySelector(`[data-cr="${i}"]`).value);
              if (debit || credit) lines.push({ account_code: sel.value, debit, credit });
            });
            if (lines.length < 2) return toast('حداقل دو آرتیکل لازم است', 'err');
            try {
              await apiPost('/api/journal', { date: data.date, description: data.description, lines });
              toast('سند ثبت شد', 'ok');
              close(); if (onDone) onDone();
            } catch (err) { toast(err.message, 'err'); }
          };
          recalc();
        }
      });
    })();
  }

  /* ================================================================ *
   *  ۳) گزارش‌ها
   * ================================================================ */
  async function reportsView(host) {
    host.innerHTML = `
      <div class="tabs" id="repTabs">
        <button class="tab active" data-r="trial">تراز آزمایشی</button>
        <button class="tab" data-r="income">سود و زیان</button>
        <button class="tab" data-r="balance">ترازنامه</button>
        <button class="tab" data-r="inventory">انبار</button>
        <button class="tab" data-r="repairs">تعمیرات</button>
        <button class="tab" data-r="customers">مانده مشتریان</button>
        <button class="tab" data-r="suppliers">مانده تأمین‌کنندگان</button>
        <button class="tab" data-r="moves">گردش انبار</button>
      </div>
      <div class="toolbar">
        <input class="input" id="repFrom" placeholder="از تاریخ 1405/01/01" style="width:150px">
        <input class="input" id="repTo" placeholder="تا تاریخ 1405/12/29" style="width:150px">
        <button class="btn btn-ghost btn-sm" id="repApply">اعمال بازه</button>
        <span class="grow"></span>
        <button class="btn btn-outline btn-sm" id="repPrint">چاپ گزارش</button>
      </div>
      <div id="repBody"><div class="loading"><div class="spinner"></div>بارگذاری…</div></div>`;

    let current = 'trial';
    $$('.tab', host).forEach((t) => t.onclick = () => {
      $$('.tab', host).forEach((x) => x.classList.remove('active'));
      t.classList.add('active');
      current = t.dataset.r;
      render();
    });
    const range = () => {
      const q = [];
      if ($('#repFrom').value.trim()) q.push('from=' + encodeURIComponent($('#repFrom').value.trim()));
      if ($('#repTo').value.trim()) q.push('to=' + encodeURIComponent($('#repTo').value.trim()));
      return q.join('&');
    };

    async function render() {
      const body = $('#repBody');
      body.innerHTML = '<div class="loading"><div class="spinner"></div>بارگذاری…</div>';
      const q = range();
      if (current === 'trial') {
        const d = await apiGet('/api/reports/trial-balance?' + q);
        body.innerHTML = `<div class="card">
          <div class="row between" style="margin-bottom:.8rem">
            <div class="card-title" style="margin:0">تراز آزمایشی</div>
            <span class="badge ${d.balanced ? 'ok' : 'danger'}">${d.balanced ? 'تراز است' : 'تراز نیست'}</span>
          </div>
          ${table({
            cols: [
              { t: 'کد', render: (r) => `<b style="font-family:monospace">${esc(r.code)}</b>` },
              { t: 'حساب', k: 'name' },
              { t: 'بدهکار', cls: 'num', render: (r) => (r.debit ? money(r.debit) : '—') },
              { t: 'بستانکار', cls: 'num', render: (r) => (r.credit ? money(r.credit) : '—') },
              { t: 'مانده', cls: 'num', render: (r) => `${money(r.balance)} <small class="faint">${r.balance_side === 'debit' ? 'بد' : 'بس'}</small>` }
            ],
            rows: d.lines,
            footer: `<tr><td colspan="2">جمع کل</td><td class="num">${money(d.totals.debit)}</td>
              <td class="num">${money(d.totals.credit)}</td><td></td></tr>`
          })}</div>`;
        App.lastReport = { title: 'تراز آزمایشی', html: body.innerHTML };
      } else if (current === 'income') {
        const d = await apiGet('/api/reports/income-statement?' + q);
        body.innerHTML = `<div class="stat-grid" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr))">
            <div class="stat ok"><div class="lbl">جمع درآمد</div><div class="val" style="font-size:1.1rem">${moneyT(d.totalRevenue)}</div></div>
            <div class="stat danger"><div class="lbl">جمع هزینه</div><div class="val" style="font-size:1.1rem">${moneyT(d.totalExpense)}</div></div>
            <div class="stat ${d.netProfit >= 0 ? 'ok' : 'danger'}"><div class="lbl">سود / زیان خالص</div><div class="val" style="font-size:1.1rem">${moneyT(d.netProfit)}</div></div>
            <div class="stat brand"><div class="lbl">حاشیه سود</div><div class="val">${faNum(d.margin)}٪</div></div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:1rem" class="dash-grid">
            <div class="card"><div class="card-title">درآمدها</div>
              ${table({ cols: [{ t: 'حساب', k: 'name' }, { t: 'مبلغ', cls: 'num', render: (r) => money(r.amount) }], rows: d.revenue })}
            </div>
            <div class="card"><div class="card-title">هزینه‌ها</div>
              ${table({ cols: [{ t: 'حساب', k: 'name' }, { t: 'مبلغ', cls: 'num', render: (r) => money(r.amount) }], rows: d.expense })}
            </div>
          </div>`;
      } else if (current === 'balance') {
        const d = await apiGet('/api/reports/balance-sheet?' + q);
        body.innerHTML = `<div class="card" style="margin-bottom:1rem">
            <span class="badge ${d.balanced ? 'ok' : 'danger'}">${d.balanced ? 'ترازنامه متوازن است' : 'اختلاف: ' + money(d.diff)}</span>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:1rem" class="dash-grid">
            <div class="card"><div class="card-title">دارایی‌ها <span class="grow"></span><span class="badge brand">${moneyT(d.totalAssets)}</span></div>
              ${table({ cols: [{ t: 'حساب', k: 'name' }, { t: 'مبلغ', cls: 'num', render: (r) => money(r.amount) }], rows: d.assets })}
            </div>
            <div>
              <div class="card" style="margin-bottom:1rem"><div class="card-title">بدهی‌ها <span class="grow"></span><span class="badge warn">${moneyT(d.totalLiabilities)}</span></div>
                ${table({ cols: [{ t: 'حساب', k: 'name' }, { t: 'مبلغ', cls: 'num', render: (r) => money(r.amount) }], rows: d.liabilities })}
              </div>
              <div class="card"><div class="card-title">حقوق صاحبان سرمایه <span class="grow"></span><span class="badge ok">${moneyT(d.totalEquity)}</span></div>
                ${table({ cols: [{ t: 'حساب', k: 'name' }, { t: 'مبلغ', cls: 'num', render: (r) => money(r.amount) }], rows: d.equity })}
              </div>
            </div>
          </div>`;
      } else if (current === 'inventory') {
        const d = await apiGet('/api/reports/inventory');
        body.innerHTML = `<div class="stat-grid" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr))">
            <div class="stat"><div class="lbl">اقلام</div><div class="val">${faNum(d.count)}</div></div>
            <div class="stat brand"><div class="lbl">ارزش به بهای خرید</div><div class="val" style="font-size:1.1rem">${moneyT(d.totalCost)}</div></div>
            <div class="stat ok"><div class="lbl">ارزش به قیمت فروش</div><div class="val" style="font-size:1.1rem">${moneyT(d.totalSale)}</div></div>
          </div>
          <div class="card">${table({
            cols: [
              { t: 'کالا', k: 'name' },
              { t: 'گروه', k: 'group_name' },
              { t: 'موجودی', cls: 'num', render: (p) => faNum(p.stock) },
              { t: 'بهای خرید', cls: 'num', render: (p) => money(p.purchase_price) },
              { t: 'قیمت فروش', cls: 'num', render: (p) => money(p.sale_price) },
              { t: 'ارزش موجودی', cls: 'num', render: (p) => money(p.stock_value_cost) }
            ],
            rows: d.parts
          })}</div>`;
      } else if (current === 'repairs') {
        const d = await apiGet('/api/reports/repairs?' + q);
        body.innerHTML = `<div class="stat-grid" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr))">
            <div class="stat"><div class="lbl">کل تعمیرات</div><div class="val">${faNum(d.count)}</div></div>
            <div class="stat ok"><div class="lbl">تحویل‌شده</div><div class="val">${faNum(d.delivered)}</div></div>
            <div class="stat warn"><div class="lbl">در جریان</div><div class="val">${faNum(d.inProgress)}</div></div>
            <div class="stat brand"><div class="lbl">درآمد تحویل‌شده</div><div class="val" style="font-size:1.1rem">${moneyT(d.revenue)}</div></div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:1rem" class="dash-grid">
            <div class="card"><div class="card-title">بر اساس وضعیت</div>
              ${table({ cols: [{ t: 'وضعیت', render: (r) => statusBadge(r.k) }, { t: 'تعداد', cls: 'num', render: (r) => faNum(r.v) }],
                rows: Object.entries(d.byStatus).map(([k, v]) => ({ k, v })) })}
            </div>
            <div class="card"><div class="card-title">بر اساس نوع دستگاه</div>
              ${table({ cols: [{ t: 'نوع دستگاه', k: 'k' }, { t: 'تعداد', cls: 'num', render: (r) => faNum(r.v) }],
                rows: Object.entries(d.byType).map(([k, v]) => ({ k, v })) })}
            </div>
          </div>
          <div class="card" style="margin-top:1rem"><div class="card-title">عملکرد تکنسین‌ها</div>
            ${table({
              cols: [
                { t: 'تکنسین', k: 'k' },
                { t: 'کل پرونده', cls: 'num', render: (r) => faNum(r.v.count) },
                { t: 'تحویل‌شده', cls: 'num', render: (r) => faNum(r.v.delivered) },
                { t: 'درآمد', cls: 'num', render: (r) => money(r.v.revenue) }
              ],
              rows: Object.entries(d.byTech).map(([k, v]) => ({ k, v }))
            })}
          </div>`;
      } else if (current === 'customers') {
        const d = await apiGet('/api/reports/customers-balance');
        body.innerHTML = `<div class="card">${table({
          cols: [
            { t: 'مشتری', k: 'full_name' },
            { t: 'تلفن', k: 'phone' },
            { t: 'تعمیرات', cls: 'num', render: (c) => faNum(c.repairs_count || 0) },
            { t: 'گردش مالی', cls: 'num', render: (c) => money(c.total_business) },
            { t: 'مانده بدهی', cls: 'num', render: (c) => (c.balance > 0 ? `<b style="color:var(--danger)">${money(c.balance)}</b>` : '<span class="badge ok">تسویه</span>') }
          ],
          rows: d.customers,
          footer: `<tr><td colspan="4">جمع مطالبات</td><td class="num">${money(d.customers.reduce((s, c) => s + Math.max(0, c.balance), 0))}</td></tr>`
        })}</div>`;
      } else if (current === 'suppliers') {
        const d = await apiGet('/api/reports/suppliers-balance');
        body.innerHTML = `<div class="card">${table({
          cols: [
            { t: 'تأمین‌کننده', k: 'name' },
            { t: 'تلفن', k: 'phone' },
            { t: 'اقلام', cls: 'num', render: (s) => faNum(s.parts_count || 0) },
            { t: 'مانده بدهی', cls: 'num', render: (s) => (s.balance > 0 ? `<b style="color:var(--danger)">${money(s.balance)}</b>` : '<span class="badge ok">تسویه</span>') }
          ],
          rows: d.suppliers,
          footer: `<tr><td colspan="3">جمع بدهی</td><td class="num">${money(d.suppliers.reduce((s, x) => s + Math.max(0, x.balance), 0))}</td></tr>`
        })}</div>`;
      } else {
        const d = await apiGet('/api/reports/stock-movements?' + q);
        const TYPE = { in: 'ورود', out: 'خروج', adjust: 'اصلاح', opening: 'ابتدای دوره' };
        body.innerHTML = `<div class="card">${table({
          cols: [
            { t: 'تاریخ', render: (m) => jdate(m.date) },
            { t: 'کالا', render: (m) => esc(m.part_name) },
            { t: 'نوع', render: (m) => `<span class="badge ${m.type === 'out' ? 'warn' : 'ok'}">${TYPE[m.type] || m.type}</span>` },
            { t: 'تعداد', cls: 'num', render: (m) => faNum(m.qty) },
            { t: 'مانده', cls: 'num', render: (m) => faNum(m.balance) },
            { t: 'مرجع', render: (m) => `<small class="faint">${esc(m.note || m.ref_type || '—')}</small>` }
          ],
          rows: d.moves
        })}</div>`;
      }
    }

    $('#repApply').onclick = render;
    $('#repPrint').onclick = () => {
      const title = $('.tab.active', host).textContent;
      const content = $('#repBody').innerHTML;
      App.printHtml(`<h3>${title} — عرفان فیکس</h3><div class="muted">تاریخ چاپ: ${todayJalali()}</div>
        <style>table{width:100%;border-collapse:collapse}th,td{border:1px solid #ccc;padding:4px 6px;font-size:11px}
        th{background:#f4f2ef}.stat{display:none}</style>${content.replace(/class="badge[^"]*"/g, 'class="badge"')}`);
    };
    await render();
  }

  /* ================================================================ *
   *  ۴) هزینه‌ها
   * ================================================================ */
  async function expensesView(host) {
    host.innerHTML = `<div class="toolbar"><span class="grow"></span>
        <button class="btn btn-primary" id="btnNewExpense">+ ثبت هزینه</button></div>
      <div id="expensesBody"><div class="loading"><div class="spinner"></div>بارگذاری…</div></div>`;
    const load = async () => {
      const data = await apiGet('/api/expenses');
      const rows = data.expenses || [];
      const total = rows.reduce((s, e) => s + e.amount, 0);
      $('#expensesBody').innerHTML = `
        <div class="stat-grid" style="grid-template-columns:repeat(auto-fit,minmax(180px,1fr))">
          <div class="stat danger"><div class="lbl">جمع هزینه‌های ثبت‌شده</div><div class="val" style="font-size:1.15rem">${moneyT(total)}</div></div>
          <div class="stat"><div class="lbl">تعداد اسناد</div><div class="val">${faNum(rows.length)}</div></div>
        </div>
        <div class="card">${table({
          cols: [
            { t: 'تاریخ', render: (e) => jdate(e.date) },
            { t: 'عنوان', k: 'title' },
            { t: 'حساب', render: (e) => `<small>${esc(e.account_name || e.account_code)}</small>` },
            { t: 'روش', render: (e) => (e.method === 'bank' ? 'بانکی' : 'نقدی') },
            { t: 'مبلغ', cls: 'num', render: (e) => money(e.amount) },
            { t: 'توضیح', render: (e) => `<small class="faint">${esc(e.note || '—')}</small>` }
          ],
          rows, empty: 'هزینه‌ای ثبت نشده'
        })}</div>`;
      $('#btnNewExpense').onclick = () => formModal({
        title: 'ثبت هزینه جدید',
        values: { date: todayJalali(), method: 'cash' },
        fields: [
          { k: 'title', label: 'عنوان هزینه', required: true, span: true },
          { k: 'account_code', label: 'حساب هزینه', type: 'select', options: (data.accounts || []).map((a) => ({ value: a.code, label: a.code + ' — ' + a.name })) },
          { k: 'amount', label: 'مبلغ (تومان)', required: true },
          { k: 'date', label: 'تاریخ', value: todayJalali() },
          { k: 'method', label: 'روش پرداخت', type: 'select', options: [{ value: 'cash', label: 'نقدی' }, { value: 'bank', label: 'بانکی' }] },
          { k: 'note', label: 'توضیح', span: true }
        ],
        onSubmit: async (d, close) => {
          await apiPost('/api/expenses', Object.assign({}, d, { amount: num(d.amount) }));
          toast('هزینه ثبت و سند حسابداری صادر شد', 'ok');
          close(); load();
        }
      });
    };
    await load();
  }

  /* ================================================================ *
   *  ۵) حقوق و دستمزد
   * ================================================================ */
  async function payrollView(host) {
    host.innerHTML = `
      <div class="tabs">
        <button class="tab active" data-tab="slips">فیش‌های حقوقی</button>
        <button class="tab" data-tab="people">پرسنل</button>
      </div>
      <div class="toolbar" id="payToolbar"></div>
      <div id="payrollBody"><div class="loading"><div class="spinner"></div>بارگذاری…</div></div>`;

    let tab = 'slips';
    $$('.tab', host).forEach((t) => t.onclick = () => {
      $$('.tab', host).forEach((x) => x.classList.remove('active'));
      t.classList.add('active');
      tab = t.dataset.tab;
      render();
    });

    async function render() {
      const body = $('#payrollBody');
      const bar = $('#payToolbar');
      body.innerHTML = '<div class="loading"><div class="spinner"></div>بارگذاری…</div>';
      if (tab === 'people') {
        bar.innerHTML = `<span class="grow"></span><button class="btn btn-primary btn-sm" id="addPerson">+ پرسنل جدید</button>`;
        const data = await apiGet('/api/payroll/personnel');
        body.innerHTML = `<div class="card">${table({
          cols: [
            { t: 'نام', render: (p) => `<b>${esc(p.full_name)}</b><br><small class="faint">${esc(p.position || '')}</small>` },
            { t: 'تلفن', k: 'phone' },
            { t: 'حقوق پایه', cls: 'num', render: (p) => money(p.base_salary) },
            { t: 'نرخ بیمه', cls: 'num', render: (p) => faNum(Math.round(p.insurance_rate * 100)) + '٪' },
            { t: 'وضعیت', render: (p) => (p.active ? '<span class="badge ok">فعال</span>' : '<span class="badge">غیرفعال</span>') },
            { t: '', render: (p) => `<button class="btn btn-xs btn-outline" data-edit="${p.id}">ویرایش</button>` }
          ],
          rows: data.personnel || [], empty: 'پرسنلی ثبت نشده'
        })}</div>`;
        const openPerson = (person) => formModal({
          title: person ? 'ویرایش پرسنل' : 'پرسنل جدید',
          values: person || { insurance_rate: 7 },
          fields: [
            { k: 'full_name', label: 'نام و نام خانوادگی', required: true, span: true },
            { k: 'position', label: 'سمت' },
            { k: 'phone', label: 'تلفن' },
            { k: 'base_salary', label: 'حقوق پایه (تومان)', type: 'number' },
            { k: 'insurance_rate', label: 'نرخ بیمه (٪)', type: 'number', hint: 'مثلاً ۷ برای ۷ درصد' }
          ],
          onSubmit: async (d, close) => {
            const payload = Object.assign({}, d, {
              base_salary: num(d.base_salary),
              insurance_rate: num(d.insurance_rate) / 100,
              active: true
            });
            if (person) await apiPut('/api/payroll/personnel/' + person.id, payload);
            else await apiPost('/api/payroll/personnel', payload);
            toast('ذخیره شد', 'ok'); close(); render();
          }
        });
        $('#addPerson').onclick = () => openPerson(null);
        $$('[data-edit]').forEach((b) => b.onclick = () => openPerson((data.personnel || []).find((p) => p.id === Number(b.dataset.edit))));
      } else {
        const data = await apiGet('/api/payroll/payslips');
        bar.innerHTML = `<span class="grow"></span><button class="btn btn-primary btn-sm" id="addSlip">+ صدور فیش حقوقی</button>`;
        const totalNet = (data.payslips || []).reduce((s, p) => s + p.net, 0);
        const unpaid = (data.payslips || []).filter((p) => !p.paid).reduce((s, p) => s + p.net, 0);
        body.innerHTML = `
          <div class="stat-grid" style="grid-template-columns:repeat(auto-fit,minmax(180px,1fr))">
            <div class="stat brand"><div class="lbl">جمع خالص فیش‌ها</div><div class="val" style="font-size:1.1rem">${moneyT(totalNet)}</div></div>
            <div class="stat danger"><div class="lbl">پرداخت‌نشده</div><div class="val" style="font-size:1.1rem">${moneyT(unpaid)}</div></div>
          </div>
          <div class="card">${table({
            cols: [
              { t: 'پرسنل', render: (p) => `<b>${esc(p.full_name)}</b><br><small class="faint">${esc(p.position || '')}</small>` },
              { t: 'ماه', k: 'month' },
              { t: 'پایه', cls: 'num', render: (p) => money(p.base) },
              { t: 'مزایا', cls: 'num', render: (p) => money(p.benefits) },
              { t: 'بیمه', cls: 'num', render: (p) => money(p.insurance) },
              { t: 'کسور', cls: 'num', render: (p) => money(p.deductions) },
              { t: 'خالص', cls: 'num', render: (p) => `<b>${money(p.net)}</b>` },
              { t: 'وضعیت', render: (p) => (p.paid ? '<span class="badge ok">پرداخت شد</span>' : '<span class="badge warn">پرداخت‌نشده</span>') },
              { t: '', render: (p) => (p.paid ? '' : `<button class="btn btn-xs btn-ok" data-pay="${p.id}">پرداخت</button>`) }
            ],
            rows: data.payslips || [], empty: 'فیشی صادر نشده'
          })}</div>`;
        $('#addSlip').onclick = () => formModal({
          title: 'صدور فیش حقوقی',
          values: { month: data.payslips && data.payslips[0] ? data.payslips[0].month : todayJalali() },
          fields: [
            { k: 'personnel_id', label: 'پرسنل', type: 'select', options: (data.personnel || []).map((p) => ({ value: p.id, label: p.full_name })) },
            { k: 'month', label: 'ماه (مثلاً آذر ۱۴۰۵)' },
            { k: 'base', label: 'حقوق پایه (خالی = حقوق پرونده)', type: 'number' },
            { k: 'benefits', label: 'مزایا (تومان)', type: 'number' },
            { k: 'deductions', label: 'کسورات (تومان)', type: 'number' },
            { k: 'note', label: 'توضیح', span: true }
          ],
          onSubmit: async (d, close) => {
            await apiPost('/api/payroll/payslips', {
              personnel_id: Number(d.personnel_id), month: d.month,
              base: d.base === '' ? undefined : num(d.base),
              benefits: num(d.benefits), deductions: num(d.deductions), note: d.note
            });
            toast('فیش صادر و سند حسابداری ثبت شد', 'ok');
            close(); render();
          }
        });
        $$('[data-pay]').forEach((b) => b.onclick = async () => {
          if (!(await confirmDialog('پرداخت این فیش ثبت شود؟ سند حسابداری صادر می‌شود.'))) return;
          try {
            await apiPost('/api/payroll/payslips/' + b.dataset.pay + '/pay', {});
            toast('پرداخت ثبت شد', 'ok'); render();
          } catch (err) { toast(err.message, 'err'); }
        });
      }
    }
    await render();
  }

  /* ================================================================ *
   *  ۶) کاربران
   * ================================================================ */
  async function usersView(host) {
    host.innerHTML = `<div class="toolbar"><span class="grow"></span>
        <button class="btn btn-primary" id="btnNewUser">+ کاربر جدید</button></div>
      <div id="usersBody"><div class="loading"><div class="spinner"></div>بارگذاری…</div></div>`;
    const load = async () => {
      const data = await apiGet('/api/users');
      const roles = data.roles || {};
      $('#usersBody').innerHTML = `<div class="card">${table({
        cols: [
          { t: 'نام کاربری', render: (u) => `<b style="font-family:monospace">${esc(u.username)}</b>` },
          { t: 'نام', k: 'full_name' },
          { t: 'نقش', render: (u) => `<span class="badge brand">${esc(roles[u.role] || u.role)}</span>` },
          { t: 'تلفن', render: (u) => esc(u.phone || '—') },
          { t: 'وضعیت', render: (u) => (u.active ? '<span class="badge ok">فعال</span>' : '<span class="badge danger">غیرفعال</span>') },
          { t: '', render: (u) => `<button class="btn btn-xs btn-outline" data-edit="${u.id}">ویرایش</button>` }
        ],
        rows: data.users || []
      })}</div>
      <div class="card" style="margin-top:1rem"><div class="card-title">نقش‌ها و دسترسی‌ها</div>
        <ul class="small muted">
          <li><b>مدیر سیستم:</b> دسترسی کامل به همه‌ی بخش‌ها</li>
          <li><b>حسابدار:</b> حسابداری، گزارش‌ها، فروش، خرید (مشاهده)، هزینه‌ها، حقوق</li>
          <li><b>انباردار:</b> انبار، خرید، تأمین‌کنندگان، گزارش انبار</li>
          <li><b>مسئول پذیرش:</b> تعمیرات، مشتریان، دریافت وجه، پیامک، درخواست‌ها</li>
          <li><b>تکنسین:</b> مشاهده‌ی تعمیرات، تغییر وضعیت و مشاهده‌ی انبار</li>
        </ul></div>`;
      const openUser = (user) => formModal({
        title: user ? 'ویرایش کاربر' : 'کاربر جدید',
        values: user || { role: 'paziresh', active: 1 },
        fields: [
          { k: 'username', label: 'نام کاربری', required: !user, hint: user ? 'قابل تغییر نیست' : '' },
          { k: 'full_name', label: 'نام و نام خانوادگی' },
          { k: 'role', label: 'نقش', type: 'select', options: Object.entries(roles).map(([v, l]) => ({ value: v, label: l })) },
          { k: 'phone', label: 'تلفن' },
          { k: 'password', label: user ? 'رمز جدید (خالی = بدون تغییر)' : 'رمز عبور', required: !user },
          { k: 'active', label: 'فعال باشد', type: 'check' }
        ],
        onSubmit: async (d, close) => {
          const payload = { full_name: d.full_name, role: d.role, phone: d.phone, active: d.active ? 1 : 0 };
          if (d.password) payload.password = d.password;
          if (user) await apiPut('/api/users/' + user.id, payload);
          else {
            payload.username = d.username; payload.password = d.password;
            if (!payload.username) return toast('نام کاربری لازم است', 'err');
            if (!payload.password) return toast('رمز عبور لازم است', 'err');
            await apiPost('/api/users', payload);
          }
          toast('کاربر ذخیره شد', 'ok'); close(); load();
        }
      });
      $('#btnNewUser').onclick = () => openUser(null);
      $$('[data-edit]').forEach((b) => b.onclick = () => openUser((data.users || []).find((u) => u.id === Number(b.dataset.edit))));
    };
    await load();
  }

  /* ================================================================ *
   *  ۷) تنظیمات
   * ================================================================ */
  async function settingsView(host) {
    const data = await apiGet('/api/settings');
    const s = data.settings || {};
    host.innerHTML = `
      <div class="card">
        <div class="card-title">اطلاعات مجموعه (در وب‌سایت و فاکتورها نمایش داده می‌شود)</div>
        <form id="settingsForm">
          <div class="form-grid">
            <div class="field"><label>نام مجموعه</label><input class="input" data-k="shop_name" value="${esc(s.shop_name || '')}"></div>
            <div class="field"><label>نام لاتین</label><input class="input" data-k="shop_name_en" value="${esc(s.shop_name_en || '')}"></div>
            <div class="field span-2"><label>شعار / معرفی کوتاه</label><input class="input" data-k="tagline" value="${esc(s.tagline || '')}"></div>
            <div class="field"><label>موبایل</label><input class="input" data-k="phone" value="${esc(s.phone || '')}"></div>
            <div class="field"><label>تلفن ثابت</label><input class="input" data-k="phone2" value="${esc(s.phone2 || '')}"></div>
            <div class="field span-2"><label>آدرس</label><input class="input" data-k="address" value="${esc(s.address || '')}"></div>
            <div class="field"><label>اینستاگرام</label><input class="input" data-k="instagram" value="${esc(s.instagram || '')}"></div>
            <div class="field"><label>ایمیل</label><input class="input" data-k="email" value="${esc(s.email || '')}"></div>
            <div class="field span-2"><label>ساعات کاری</label><input class="input" data-k="work_hours" value="${esc(s.work_hours || '')}"></div>
            <div class="field"><label>نرخ پیش‌فرض مالیات (٪)</label><input class="input" data-k="tax_rate" value="${esc(s.tax_rate || '')}"></div>
            <div class="field"><label>پیش‌شماره فاکتور</label><input class="input" data-k="invoice_prefix" value="${esc(s.invoice_prefix || '')}"></div>
            <div class="field span-2"><label>درباره مجموعه</label><textarea class="textarea" data-k="about">${esc(s.about || '')}</textarea></div>
          </div>
          <button class="btn btn-primary" type="submit">ذخیره تنظیمات</button>
        </form>
      </div>

      <div class="card" style="margin-top:1rem">
        <div class="card-title">وضعیت سیستم</div>
        <div class="kv" id="sysInfo"><div class="skeleton" style="height:60px"></div></div>
      </div>

      <div class="card" style="margin-top:1rem">
        <div class="card-title">بازنشانی پایگاه داده</div>
        <p class="small muted">با این کار تمام داده‌های فعلی حذف و داده‌های نمونه بارگذاری می‌شود. پیش از اجرا، نسخه‌ی پشتیبان تهیه کنید.</p>
        <button class="btn btn-danger btn-sm" id="reseedBtn">بازنشانی و بارگذاری داده‌های نمونه</button>
      </div>`;

    $('#settingsForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const payload = readForm($('#settingsForm'));
      try {
        await apiPost('/api/settings', payload);
        App.state.settings = Object.assign(App.state.settings, payload);
        toast('تنظیمات ذخیره شد', 'ok');
      } catch (err) { toast(err.message, 'err'); }
    });

    $('#reseedBtn').onclick = async () => {
      if (!(await confirmDialog('تمام داده‌ها حذف و داده‌های نمونه جایگزین می‌شود. مطمئن هستید؟', { danger: true, okText: 'بله، بازنشانی کن' }))) return;
      try {
        await apiPost('/api/admin/reseed', {});
        toast('پایگاه داده بازنشانی شد', 'ok');
        setTimeout(() => location.reload(), 900);
      } catch (err) { toast(err.message, 'err'); }
    };

    try {
      const health = await apiGet('/api/health');
      const sms = await apiGet('/api/sms/status').catch(() => null);
      $('#sysInfo').innerHTML = `
        <div><small>وضعیت سرور</small><b>${esc(health.status)}</b></div>
        <div><small>درایور دیتابیس</small><b>${esc(health.driver)}</b></div>
        <div><small>تاریخ امروز</small><b>${todayJalali()}</b></div>
        <div><small>نسخه</small><b>${esc(health.version)}</b></div>
        <div><small>پنل پیامک</small><b>${sms && sms.status.configured ? 'متصل' : 'کلید تنظیم نشده'}</b></div>`;
    } catch (e) { /* ignore */ }
  }

  /* ثبت ویوها */
  App.Views.dashboard = Object.assign(dashboardView, { perm: 'dashboard' });
  App.Views.accounting = Object.assign(accountingView, { perm: 'accounting' });
  App.Views.reports = Object.assign(reportsView, { perm: 'reports' });
  App.Views.expenses = Object.assign(expensesView, { perm: 'expenses' });
  App.Views.payroll = Object.assign(payrollView, { perm: 'payroll' });
  App.Views.users = Object.assign(usersView, { perm: 'users' });
  App.Views.settings = Object.assign(settingsView, { perm: 'settings' });
})();
