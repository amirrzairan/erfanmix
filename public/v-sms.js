/* ==========================================================================
   v-sms.js — پنل پیامک: وضعیت اتصال، الگوها، ارسال دستی، لاگ و کنسول آزمون API
   ========================================================================== */
(function () {
  'use strict';

  const {
    $, $$, esc, faNum, jdatetime, toast, table, card, apiGet, apiPost, confirm: confirmDialog
  } = App;

  async function smsView(host) {
    host.innerHTML = `<div class="loading"><div class="spinner"></div>بارگذاری پنل پیامک…</div>`;
    const [statusData, patternsData, logData] = await Promise.all([
      apiGet('/api/sms/status'),
      apiGet('/api/sms/patterns'),
      apiGet('/api/sms/log?limit=60')
    ]);
    const st = statusData.status || {};
    const stats = statusData.stats || {};
    const patterns = patternsData.patterns || [];

    host.innerHTML = `
      <div class="stat-grid" style="grid-template-columns:repeat(auto-fit,minmax(180px,1fr))">
        <div class="stat ${st.configured ? 'ok' : 'warn'}">
          <div class="lbl">وضعیت اتصال</div>
          <div class="val" style="font-size:1rem">${st.configured ? 'متصل به IPPanel' : 'کلید تنظیم نشده'}</div>
          <div class="sub">${esc(st.base_url || '')}</div>
        </div>
        <div class="stat"><div class="lbl">خط ارسال</div><div class="val" style="font-size:1rem">${esc(st.from_number || '—')}</div></div>
        <div class="stat ok"><div class="lbl">ارسال موفق</div><div class="val">${faNum(stats.sent || 0)}</div></div>
        <div class="stat danger"><div class="lbl">ناموفق</div><div class="val">${faNum(stats.failed || 0)}</div></div>
        <div class="stat"><div class="lbl">رد‌شده (بدون الگو)</div><div class="val">${faNum(stats.skipped || 0)}</div></div>
      </div>

      ${!st.configured ? `<div class="card" style="border-color:rgba(255,176,32,.4);background:rgba(255,176,32,.06)">
        <div class="card-title">⚠️ پنل پیامک هنوز تنظیم نشده است</div>
        <p class="small muted" style="margin-bottom:.4rem">برای ارسال واقعی پیامک، این متغیرها را در فایل <code>.env</code> تنظیم کنید و سرور را دوباره اجرا کنید:</p>
        <pre class="console-out" style="max-height:none">IPPANEL_API_KEY=کلید-دسترسی-شما
IPPANEL_FROM_NUMBER=+983000505</pre>
        <p class="tiny faint" style="margin-top:.5rem">تا زمانی که کلید تنظیم نشده باشد، تمام تلاش‌های ارسال با دلیل «کلید تنظیم نشده» در لاگ ثبت می‌شوند و عملیات اصلی (تغییر وضعیت تعمیر، تحویل و…) مختل نمی‌شود.</p>
      </div>` : ''}

      <div class="tabs" style="margin-top:1rem">
        <button class="tab active" data-tab="patterns">الگوهای پیامک</button>
        <button class="tab" data-tab="send">ارسال دستی</button>
        <button class="tab" data-tab="log">لاگ ارسال‌ها</button>
        <button class="tab" data-tab="console">کنسول آزمون API</button>
      </div>
      <div id="smsTab"></div>`;

    const tabHost = $('#smsTab');
    const tabs = $$('.tab', host);
    tabs.forEach((t) => t.onclick = () => {
      tabs.forEach((x) => x.classList.remove('active'));
      t.classList.add('active');
      render(t.dataset.tab);
    });

    function render(tab) {
      if (tab === 'patterns') {
        tabHost.innerHTML = `<div class="card">
          <div class="card-title">الگوها به‌ازای هر رویداد
            <span class="grow"></span>
            <span class="badge">کد پترن را از پنل IPPanel بگیرید</span>
          </div>
          <div class="table-wrap"><table class="data">
            <thead><tr><th>رویداد</th><th>کد پترن</th><th>فعال</th><th>متن الگو (پیش‌فرض سامانه)</th><th></th></tr></thead>
            <tbody>
              ${patterns.map((p) => `<tr data-ev="${esc(p.event)}">
                <td><b>${esc(p.title)}</b><br><small class="faint">${esc(p.event)}</small></td>
                <td><input class="input" style="width:130px" data-code value="${esc(p.code || '')}" placeholder="مثلاً 4xK..."></td>
                <td><label class="check"><input type="checkbox" data-enabled ${p.enabled ? 'checked' : ''}></label></td>
                <td><small class="muted">${esc(p.template || '')}</small></td>
                <td><button class="btn btn-xs btn-primary" data-save>ذخیره</button></td>
              </tr>`).join('')}
            </tbody>
          </table></div>
          <p class="tiny faint" style="margin-top:.7rem">
            متغیرهای قابل استفاده در پترن IPPanel:
            <code>{name}</code> نام مشتری، <code>{device}</code> دستگاه، <code>{code}</code> کد رهگیری،
            <code>{amount}</code> مبلغ، <code>{warranty}</code> روز ضمانت، <code>{shop}</code> نام مجموعه.
          </p>
        </div>`;
        $$('[data-save]', tabHost).forEach((btn) => btn.onclick = async () => {
          const tr = btn.closest('tr');
          try {
            await apiPost('/api/sms/patterns', {
              event: tr.dataset.ev,
              code: tr.querySelector('[data-code]').value.trim(),
              enabled: tr.querySelector('[data-enabled]').checked,
              template: patterns.find((p) => p.event === tr.dataset.ev).template
            });
            toast('الگو ذخیره شد', 'ok');
          } catch (err) { toast(err.message, 'err'); }
        });
      } else if (tab === 'send') {
        tabHost.innerHTML = `<div class="card" style="max-width:640px">
          <div class="card-title">ارسال دستی پیامک</div>
          <form id="sendForm">
            <div class="form-grid">
              <div class="field"><label>حالت ارسال</label>
                <select class="select" data-k="mode" id="smsMode">
                  <option value="event">ارسال با رویداد (پترن ذخیره‌شده)</option>
                  <option value="pattern">ارسال با کد پترن دلخواه</option>
                  <option value="text">متن آزاد (webservice)</option>
                </select>
              </div>
              <div class="field"><label>شماره موبایل</label><input class="input" data-k="phone" placeholder="09121234567" required></div>
              <div class="field" id="modeEvent"><label>رویداد</label>
                <select class="select" data-k="event">${patterns.map((p) => `<option value="${esc(p.event)}">${esc(p.title)}</option>`).join('')}</select>
              </div>
              <div class="field hidden" id="modePattern"><label>کد پترن</label><input class="input" data-k="pattern_code" placeholder="کد پترن IPPanel"></div>
              <div class="field span-2 hidden" id="modeText"><label>متن پیامک</label>
                <textarea class="textarea" data-k="text" placeholder="متن پیام…"></textarea></div>
              <div class="field"><label>نام مشتری (متغیر)</label><input class="input" data-k="v_name"></div>
              <div class="field"><label>دستگاه (متغیر)</label><input class="input" data-k="v_device"></div>
              <div class="field"><label>کد رهگیری (متغیر)</label><input class="input" data-k="v_code"></div>
              <div class="field"><label>مبلغ (متغیر)</label><input class="input" data-k="v_amount"></div>
            </div>
            <button class="btn btn-primary" type="submit">ارسال پیامک</button>
          </form>
          <div id="sendResult" style="margin-top:1rem"></div>
        </div>`;
        const modeSel = $('#smsMode');
        const sync = () => {
          const v = modeSel.value;
          $('#modeEvent').classList.toggle('hidden', v !== 'event');
          $('#modePattern').classList.toggle('hidden', v !== 'pattern');
          $('#modeText').classList.toggle('hidden', v !== 'text');
        };
        modeSel.onchange = sync;
        sync();
        $('#sendForm').onsubmit = async (e) => {
          e.preventDefault();
          const data = App.readForm($('#sendForm'));
          const values = {
            name: data.v_name || 'مشتری', device: data.v_device || 'دستگاه',
            code: data.v_code || '', amount: data.v_amount || '',
            shop: (App.state.settings || {}).shop_name || 'عرفان فیکس'
          };
          try {
            const res = await apiPost('/api/sms/send', {
              mode: data.mode, event: data.event, pattern_code: data.pattern_code,
              phone: data.phone, text: data.text, values, name: data.v_name
            });
            $('#sendResult').innerHTML = `<div class="form-result ${res.result && res.result.ok ? 'ok' : 'err'} show">
              ${esc(JSON.stringify(res.result))}</div>`;
            toast('درخواست ارسال انجام شد', res.result && res.result.ok ? 'ok' : 'warn');
          } catch (err) {
            $('#sendResult').innerHTML = `<div class="form-result err show">${esc(err.message)}</div>`;
            toast(err.message, 'err');
          }
        };
      } else if (tab === 'log') {
        const logs = logData.log || [];
        const TONE = { sent: 'ok', failed: 'danger', skipped: 'warn' };
        tabHost.innerHTML = `<div class="card">
          <div class="card-title">لاگ ارسال‌ها <span class="grow"></span>
            <button class="btn btn-xs btn-ghost" id="reloadLog">به‌روزرسانی</button></div>
          ${table({
            cols: [
              { t: 'زمان', render: (l) => jdatetime(l.created_at) },
              { t: 'رویداد', render: (l) => esc(l.event || '—') },
              { t: 'شماره', render: (l) => esc(l.phone || '—') },
              { t: 'کد پترن', render: (l) => `<small>${esc(l.pattern_code || '—')}</small>` },
              { t: 'وضعیت', render: (l) => `<span class="badge ${TONE[l.status] || 'info'}">${l.status === 'sent' ? 'موفق' : l.status === 'failed' ? 'ناموفق' : 'رد شد'}</span>` },
              { t: 'دلیل / پاسخ', render: (l) => `<small class="faint">${esc((l.reason || '').slice(0, 60))}</small>` }
            ],
            rows: logs, empty: 'لاگی ثبت نشده است'
          })}</div>`;
        $('#reloadLog').onclick = async () => {
          const fresh = await apiGet('/api/sms/log?limit=60');
          logData.log = fresh.log;
          render('log');
        };
      } else {
        tabHost.innerHTML = `<div class="card">
          <div class="card-title">کنسول آزمون API پنل پیامک</div>
          <p class="small muted">هر endpoint را به‌صورت دستی صدا بزنید و پاسخ و زمان پاسخ را ببینید. این درخواست‌ها مستقیماً به IPPanel ارسال می‌شوند.</p>
          <div class="api-row" style="margin-bottom:.8rem">
            <select class="select" id="apiMethod"><option>GET</option><option>POST</option></select>
            <select class="select" id="apiEndpoint">
              <option value="/credit">/credit — اعتبار حساب</option>
              <option value="/patterns">/patterns — فهرست پترن‌ها</option>
              <option value="/messages">/messages — ارسال متن آزاد</option>
              <option value="/messages/pattern">/messages/pattern — ارسال با پترن</option>
            </select>
            <button class="btn btn-primary btn-sm" id="apiSend">ارسال درخواست</button>
          </div>
          <div class="field"><label>بدنه‌ی درخواست (JSON)</label>
            <textarea class="textarea" id="apiBody" style="font-family:monospace;direction:ltr;text-align:left" placeholder='{"pattern_code":"...","recipient":"98912...","values":{"name":"..."}}'></textarea>
          </div>
          <div class="console-out" id="apiOut">—</div>
        </div>`;
        $('#apiSend').onclick = async () => {
          const method = $('#apiMethod').value;
          const endpoint = $('#apiEndpoint').value;
          let body = null;
          const raw = $('#apiBody').value.trim();
          if (raw) {
            try { body = JSON.parse(raw); } catch (err) { return toast('بدنه‌ی JSON معتبر نیست', 'err'); }
          }
          $('#apiOut').textContent = 'در حال ارسال…';
          try {
            const res = await apiPost('/api/sms/console', { method, endpoint, body });
            $('#apiOut').textContent = `HTTP ${res.status} — ${res.took_ms}ms\n\n` + JSON.stringify(res.response, null, 2);
          } catch (err) {
            $('#apiOut').textContent = 'خطا: ' + err.message;
          }
        };
      }
    }
    render('patterns');
  }

  App.Views.sms = Object.assign(smsView, { perm: 'sms' });
})();
