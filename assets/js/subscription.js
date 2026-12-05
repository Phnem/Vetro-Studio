/* Vetro app subscription (Pro / Ultra) on the site. The buyer opens this page from the app (Settings → Vetro subscription).
   - Token: the app opens subscription.html#token=va_…; it is read at once, then removed from the address bar and the history.
     It lives only in the `token` variable of this closure: no storage, no cookie, no log, no query parameter.
   - Selling: only when the billing Worker's /health lists a payment method under `appMethods` (assets/js/billing.js decides when the
     page may sell at all). Prices are shown from the table below; the server computes the real ones and checks them (price_mismatch).
   - After a payment the provider sends the buyer to subscription.html?app_order=aso_…: the page polls the order and tells the outcome.
   Contract: docs/billing-front.md, section "Подписка приложения". Everything the server returns is written with textContent. */
(() => {
  'use strict';

  // 1. the token first of all, before anything else can touch the address
  let token = null;
  try {
    if (/(^|[#&])token=/.test(location.hash)) {
      const raw = new URLSearchParams(location.hash.replace(/^#/, '')).get('token');
      if (raw && /^va_[A-Za-z0-9_.-]{8,}$/.test(raw)) token = raw;
      history.replaceState(null, '', location.pathname + location.search);
    }
  } catch (e) { token = null; }

  const root = document.getElementById('sub');
  if (!root) return;
  const $ = (s, r = root) => r.querySelector(s);
  const $$ = (s, r = root) => Array.from(r.querySelectorAll(s));
  const T = (key, fallback) => (window.VetroI18n ? window.VetroI18n.t(key, fallback) : fallback);
  const lang = () => (window.VetroI18n && window.VetroI18n.lang) || 'en';
  const VB = window.VetroBilling || { BASE: 'https://billing.vetrostudio.bid/v1/billing', open: false, health: () => Promise.resolve(null) };
  const STATUS_URL = 'https://api.vetrostudio.bid/v1/subs/status';

  // dollars: `month` is the Polar card subscription, `pack` the prepaid packages (lava.top, crypto) by length in days
  const PRICE = { pro: { month: 5, pack: { 30: 5, 90: 14, 180: 26, 365: 49 } }, ultra: { month: 10, pack: { 30: 10, 90: 28, 180: 53, 365: 98 } } };
  const QUESTIONS = { pro: 150, ultra: 500 };
  const NAMES = { pro: 'Pro', ultra: 'Ultra' };
  const isPack = (m) => m === 'lava' || m === 'usdt';
  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  // sale: 'check' (asking), 'soon' (not open yet or no method on), 'off' (the Worker did not answer), 'live'
  const st = { plan: 'pro', method: null, days: 30, sale: VB.open ? 'check' : 'soon', app: { card: false, lava: false, usdt: false }, sub: null, lock: null, sending: false };

  const el = {
    seg: $('#subSeg'), segBtns: $$('#subSeg button'), name: $('#sName'), price: $('#sPrice'), per: $('#sPer'), bill: $('#sBill'), q: $('#sQ'), hint: $('#subPlanHint'),
    opts: $$('.pay-opt'), term: $('#subTerm'), termBtns: $$('#subTerm button'), emailWrap: $('#subEmailWrap'), email: $('#subEmail'),
    agree: $('#subAgree'), go: $('#subGo'), goText: $('#subGoText'), msg: $('#subMsg'), status: $('#subStatus'), shop: $('#subShop'), res: $('#subResult'),
  };

  const canPay = (m) => st.sale === 'live' && st.app[m] === true && !!token;
  const lockPlan = () => (st.sub && st.sub.entitled && st.sub.plan) || st.lock || null;
  const dateText = (v) => {
    if (v == null) return '';
    const d = new Date(typeof v === 'number' && v < 1e12 ? v * 1000 : v);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(lang() === 'ru' ? 'ru-RU' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  };
  const show = (text, bad) => { el.msg.textContent = text; el.msg.classList.toggle('is-bad', !!bad); el.msg.hidden = false; };
  const say = (key, fb, bad) => show(T(key, fb), bad);

  // the standing note under the pay button: why nothing can be bought right now
  function note() {
    if (st.sale === 'check') say('buy.pay.wait2', 'Checking which payment methods are available…');
    else if (st.sale === 'off') say('sub.off', 'Payment is temporarily unavailable. Try again later or write to support@vetrostudio.bid.', true);
    else if (st.sale === 'soon') say('sub.soon', 'The subscription is launching soon. This page will start taking payments by itself.');
    else if (!token) say('sub.notoken', 'Open the payment from the app: Settings → Vetro subscription. Without it the subscription cannot be tied to your app.');
    else el.msg.hidden = true;
  }

  function render() {
    const lp = lockPlan(); if (lp && PRICE[lp]) st.plan = lp;
    el.segBtns.forEach((b) => { b.setAttribute('aria-checked', String(b.dataset.plan === st.plan)); b.disabled = !!lp && b.dataset.plan !== lp; });
    el.hint.hidden = !lp;
    if (lp) el.hint.textContent = T('sub.lock', 'Your {p} is active. Another plan is sold only after it ends: you can extend the same plan.').replace('{p}', NAMES[lp] || '');
    el.name.textContent = NAMES[st.plan];
    el.q.textContent = String(QUESTIONS[st.plan]);
    const pack = isPack(st.method);
    el.price.textContent = String(pack ? PRICE[st.plan].pack[st.days] : PRICE[st.plan].month);
    el.per.textContent = pack ? T('sub.perdays', 'for {d} days').replace('{d}', st.days) : T('buy.permo', 'per month');
    el.bill.textContent = pack ? T('buy.sum.pack', 'prepaid, no auto-renewal') : st.method === 'card' ? T('buy.sum.sub', 'monthly subscription, cancel any time') : T('sub.bill', 'Choose how to pay below: a monthly card subscription or a prepaid package.');

    el.opts.forEach((b) => {
      const m = b.dataset.method; const ok = canPay(m);
      b.disabled = !ok; b.setAttribute('aria-pressed', String(m === st.method));
      const tag = $('.tag', b); tag.hidden = ok;
      if (st.sale === 'live') tag.textContent = st.app[m] ? T('sub.fromapp', 'from the app') : T('buy.na', 'unavailable');
      else tag.textContent = st.sale === 'off' ? T('buy.na', 'unavailable') : T('buy.soon', 'soon');
    });
    el.term.hidden = !pack;
    el.termBtns.forEach((b) => { const d = Number(b.dataset.days); b.setAttribute('aria-checked', String(d === st.days)); $('small', b).textContent = `$${PRICE[st.plan].pack[d]}`; });
    el.emailWrap.hidden = st.method !== 'lava';
    el.agree.disabled = !canPay(st.method);
    let label = T('buy.go.pick', 'Choose a payment method');
    if (pack) label = T('buy.go.pack', 'Pay ${p} for {d} days').replace('{p}', PRICE[st.plan].pack[st.days]).replace('{d}', st.days);
    else if (st.method === 'card') label = T('buy.go.sub', 'Subscribe for ${p} per month').replace('{p}', PRICE[st.plan].month);
    el.goText.textContent = label;
    el.go.disabled = st.sending || !(canPay(st.method) && el.agree.checked);

    // what the buyer already has
    const s = st.sub;
    if (s && s.entitled) {
      const bits = [T('sub.active', 'Active: {p} until {d}').replace('{p}', NAMES[s.plan] || String(s.plan)).replace('{d}', dateText(s.expires_at))];
      if (Number.isFinite(s.used) && Number.isFinite(s.limit)) bits.push(T('sub.used', '{u} of {l} questions used').replace('{u}', s.used).replace('{l}', s.limit));
      el.status.textContent = bits.join(' · '); el.status.hidden = false;
    } else el.status.hidden = true;
  }

  // plan switch, methods, lengths
  el.segBtns.forEach((b) => b.addEventListener('click', () => { if (b.disabled) return; st.plan = b.dataset.plan; render(); }));
  el.seg.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const on = el.segBtns.filter((b) => !b.disabled); const i = on.findIndex((b) => b.dataset.plan === st.plan);
    const next = on[Math.max(0, Math.min(on.length - 1, i + (e.key === 'ArrowRight' ? 1 : -1)))];
    if (next) { e.preventDefault(); st.plan = next.dataset.plan; render(); next.focus(); }
  });
  el.opts.forEach((b) => b.addEventListener('click', () => { if (!canPay(b.dataset.method)) return; st.method = b.dataset.method; render(); }));
  el.termBtns.forEach((b) => b.addEventListener('click', () => { st.days = Number(b.dataset.days); render(); }));
  el.agree.addEventListener('change', render);
  const emailErr = (key, fb) => { $('.err', el.emailWrap).textContent = key ? T(key, fb) : ''; el.email.setAttribute('aria-invalid', key ? 'true' : 'false'); };
  el.email.addEventListener('input', () => emailErr(''));

  /* ---------- order ---------- */
  const ERR = {
    bad_method: ['sub.e.method', 'This length is not sold by this method. Pick another method or another length.'],
    price_mismatch: ['buy.err.price', 'The price has changed. Check the amount on the button and try again.'],
    subscription_active: ['sub.e.active', 'A monthly subscription is already running, so a second order is not needed. To cancel it, use the link in the Polar receipt e-mail.'],
    rate_limited: ['sub.e.rate', 'Too many orders in a short time. Try again later.'],
    provider_error: ['buy.err.provider', 'The payment provider did not create the payment. Try another method or try again later.'],
    method_unavailable: ['buy.err.unavail', 'This method is not available right now. Pick another one.'],
  };
  function fail(code, data) {
    st.sending = false;
    if (code === 'unauthorized') { token = null; st.sub = null; st.method = null; render(); note(); return; }       // the token is gone: ask to reopen from the app
    if (code === 'method_unavailable') { st.app[st.method] = false; st.method = null; }
    if (code === 'plan_conflict') {
      if (data && PRICE[data.current]) st.lock = data.current;
      render();
      show(T('sub.e.conflict', 'Your {p} is still running. Another plan is sold only after it ends. Extend the same plan instead.').replace('{p}', NAMES[st.lock] || ''), true);
      return;
    }
    if (code === 'bad_field' && data && data.field === 'email') { render(); emailErr('buy.e.email', 'Enter a valid e-mail.'); el.email.focus(); return; }
    render();
    const e = ERR[code]; if (e) say(e[0], e[1], true); else say('buy.pay.fail', 'The order could not be created. Try again in a moment.', true);
  }
  async function checkout() {
    if (st.sending || !canPay(st.method) || !el.agree.checked) return;
    const lava = st.method === 'lava'; const pack = isPack(st.method);
    let email = '';
    if (lava) { email = el.email.value.trim(); if (!EMAIL.test(email)) { emailErr('buy.e.email', 'Enter a valid e-mail.'); el.email.focus(); return; } emailErr(''); }
    st.sending = true; render(); say('buy.pay.wait', 'Creating the order…');
    const body = { plan: st.plan, method: st.method, lang: lang() };
    if (pack) { body.days = st.days; body.expectedAmountUsd = PRICE[st.plan].pack[st.days]; }
    if (lava) body.email = email;
    let r; let data = null;
    try {
      r = await fetch(`${VB.BASE}/app/checkout`, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    } catch (e) { fail(null); return; }
    try { data = await r.json(); } catch (e) { /* no body */ }
    if (r.ok && data && typeof data.url === 'string' && /^https:\/\//i.test(data.url)) { say('buy.pay.go', 'Taking you to the payment page…'); location.assign(data.url); return; }
    fail(r.status === 401 ? 'unauthorized' : data && data.error, data);
  }
  el.go.addEventListener('click', checkout);
  window.addEventListener('pageshow', (e) => { if (e.persisted && st.sending) { st.sending = false; render(); note(); } });

  /* ---------- what the buyer already has ---------- */
  async function loadStatus() {
    if (!token || st.sale !== 'live') return;
    try {
      const r = await fetch(STATUS_URL, { credentials: 'omit', headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
      if (r.status === 401) { token = null; return; }
      if (!r.ok) return;
      const d = await r.json();
      if (d && d.enabled === false) { st.sale = 'soon'; return; }            // the app's back end is not switched on yet
      st.sub = d && d.entitled ? d : null;
    } catch (e) { /* the status is a nicety: the shop works without it */ }
  }

  /* ---------- the result: ?app_order=aso_… ---------- */
  // The provider sends the buyer back here whatever happened, so the page asks for the outcome itself. Cards confirm in seconds,
  // lava.top and crypto can take minutes: poll for 15 minutes, then say it is still being processed (a late payment still counts).
  function showResult(id) {
    el.shop.hidden = true; el.res.hidden = false; el.status.hidden = true;
    const title = $('#resT'); const text = $('#resD'); const again = $('#resAgain'); const started = Date.now();
    const set = (tk, tf, dk, df, plan, days) => {
      const fill = (s) => s.replace('{p}', plan ? NAMES[plan] || String(plan) : '').replace('{n}', days || '');
      title.textContent = fill(T(tk, tf)); text.textContent = fill(T(dk, df));
    };
    const settled = () => { try { const u = new URL(location.href); u.searchParams.delete('app_order'); history.replaceState(null, '', u); } catch (e) { /* ignore */ } };
    set('sub.res.wait', 'Waiting for the payment…', 'sub.res.waitd', 'Cards confirm in seconds; local methods and crypto can take a few minutes. You can leave this page open.');
    const poll = async () => {
      try {
        const r = await fetch(`${VB.BASE}/app/order/${encodeURIComponent(id)}`, { credentials: 'omit', cache: 'no-store' });
        if (r.status === 404) { set('sub.res.nf', 'Order not found', 'sub.res.nfd', 'This order number is not valid. Write to support@vetrostudio.bid if you paid.'); settled(); return; }
        const d = r.ok ? await r.json() : null;       // 429 and 5xx fall through: ask again a little later
        if (d && d.paid === true) {
          if (d.method === 'card') {
            const cancelled = d.status === 'canceled';
            set('sub.res.card', 'Subscription {p} is set up', cancelled ? 'sub.res.cardc' : 'sub.res.cardd', cancelled ? 'The subscription is cancelled: access stays until the end of the paid period.' : 'Open the app: the subscription appears by itself.', d.plan);
          } else set('sub.res.pack', 'Done: {p} for {n} days', 'sub.res.packd', 'Open the app: the subscription appears by itself.', d.plan, d.days);
          again.hidden = false; settled(); return;
        }
        if (d && d.status === 'refunded') { set('sub.res.ref', 'The payment was refunded', 'sub.res.refd', 'The money is returning to you. To buy again, open this page from the app: Settings → Vetro subscription.'); again.hidden = false; settled(); return; }
        if (d && (d.status === 'failed' || d.status === 'expired')) { set('sub.res.fail', 'The payment did not go through', 'sub.res.faild', 'No money was taken for this order. To try again, open this page from the app: Settings → Vetro subscription.'); again.hidden = false; settled(); return; }
      } catch (e) { /* network: try again */ }
      const waited = Date.now() - started;
      if (waited < 15 * 60 * 1000) setTimeout(poll, waited < 2 * 60 * 1000 ? 3000 : 6000);
      else set('sub.res.late', 'Still processing', 'sub.res.lated', 'The payment is still being processed. When it goes through, the subscription appears in the app by itself.');
    };
    poll();
  }

  /* ---------- start ---------- */
  const app = new URLSearchParams(location.search).get('app_order');
  const resultMode = !!(app && /^aso_[0-9a-f]{32}$/.test(app));
  document.addEventListener('langchange', () => { render(); if (!resultMode) note(); });
  render();
  if (resultMode) { showResult(app); return; }
  note();

  if (!VB.open) return;                                         // no go-ahead yet: the shop window stays shut
  VB.health().then(async (h) => {
    if (!h) st.sale = 'off';
    else {
      const m = h.appMethods || {};
      ['card', 'lava', 'usdt'].forEach((k) => { st.app[k] = m[k] === true; });
      st.sale = Object.values(st.app).some(Boolean) ? 'live' : 'soon';   // no appMethods, or all false: the back end is not up yet
    }
    await loadStatus();
    render(); note();
  });
})();
