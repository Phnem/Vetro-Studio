/* Vetro API: buying a key on the site. Four steps (plan, project, terms + signature, payment) and a result view.
   - Plan switch: rebuilt in plain JS from designbookmark.com/motion#db-plan-switch. The springs are the numbers of its
     shared/tokens.css (--spring-lead 620 36, --spring-trail 190 19, --spring-pop 520 16, --spring-fade 420 32): the edge
     of the highlight that leads is stiff, the one that trails is soft; the price rolls on digit drums.
   - Signature pad: rebuilt in plain JS from Kokonut UI's "signature-pad" (https://kokonutui.com, MIT, @dorianbaffier):
     the pen tip trails the pointer on a spring, the line width follows speed, strokes taper, clearing lifts the ink off.
   - Payment: card (Polar.sh), local methods (lava.top) and crypto (NOWPayments) call the billing Worker (assets/js/billing.js).
     A method is offered only when GET /health says it is on, and only after the owner's go-ahead (VetroBilling.open).
     The contract of the routes is in docs/billing-front.md.
   Everything the user types or the server returns is written with textContent, never innerHTML. */
(() => {
  'use strict';

  const buy = document.getElementById('buy');
  if (!buy) return;
  const $ = (s, r = buy) => r.querySelector(s);
  const $$ = (s, r = buy) => Array.from(r.querySelectorAll(s));
  const T = (key, fallback) => (window.VetroI18n ? window.VetroI18n.t(key, fallback) : fallback);
  const lang = () => (window.VetroI18n && window.VetroI18n.lang) || 'en';
  const fmtN = (n) => Number(n).toLocaleString(lang() === 'ru' ? 'ru-RU' : 'en-US');
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  const VB = window.VetroBilling || { BASE: 'https://billing.vetrostudio.bid/v1/billing', open: false, health: () => Promise.resolve(null) };
  // sale: what we know about selling right now. `state` is 'soon' (no go-ahead yet), 'check', 'off' (the Worker did not answer) or 'live'
  const BILLING = { state: VB.open ? 'check' : 'soon', methods: { card: false, lava: false, usdt: false } };
  const canPay = (m) => BILLING.state === 'live' && BILLING.methods[m] === true;

  const PLANS = {
    basic: { usd: 3, sec: 2, min: 30, day: 2000, max: '20 / 10', covers: false, index: false },
    pro: { usd: 7, sec: 5, min: 120, day: 20000, max: '50 / 40', covers: true, index: false },
    ultra: { usd: 12, sec: 20, min: 600, day: 200000, max: '50 / 40', covers: true, index: true },
  };
  // prepaid packages (lava.top, USDT): price in US dollars by plan and length in days. Polar.sh sells the monthly subscription (PLANS[..].usd)
  const PACK = { basic: { 30: 3, 90: 9, 180: 15, 365: 29 }, pro: { 30: 7, 90: 20, 180: 40, 365: 75 }, ultra: { 30: 12, 90: 35, 180: 69, 365: 129 } };
  const DAYS = [30, 90, 180, 365];
  const isPack = (m) => m === 'lava' || m === 'usdt';
  const ORDER = ['basic', 'pro', 'ultra'];
  const NAMES = { basic: 'Basic', pro: 'Pro', ultra: 'Ultra' };
  const state = { plan: 'pro', name: '', type: 'site', desc: '', domains: [], email: '', signer: '', signature: null, signedAt: null, termsVersion: '', method: null, days: 30 };

  /* ==========================================================================
     A tiny spring engine (the shape of shared/motion.js of the reference)
     ========================================================================== */
  const S = (x, k = 400, c = 30) => ({ x, v: 0, t: x, k, c });
  const tune = (s, [k, c]) => { s.k = k; s.c = reduce ? 2 * Math.sqrt(k) : c; };
  const step = (s, dt) => { s.v += (-s.k * (s.x - s.t) - s.c * s.v) * dt; s.x += s.v * dt; };
  const resting = (s) => Math.abs(s.x - s.t) < 0.002 && Math.abs(s.v) < 0.02;
  const SPR = { lead: [620, 36], trail: [190, 19], pop: [520, 16], fade: [420, 32], soft: [260, 24] };

  const comps = []; let raf = 0; let last = 0;
  function loop(now) {
    raf = 0;
    const dt = Math.min((now - last) / 1000, 1 / 30); last = now;
    let busy = false;
    comps.forEach((c) => { for (let k = 0; k < 4; k += 1) c.frame(dt / 4); c.render(); busy = busy || c.busy(); });
    if (busy && !document.hidden) raf = requestAnimationFrame(loop);
  }
  const kick = () => { if (!raf && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(loop); } };
  document.addEventListener('visibilitychange', kick);

  // a line of text that rolls: the old one leaves upwards, the new one comes from below
  function line(node, h = 20) {
    let items = []; let cur = null;
    return {
      set(key, text, snap) {
        if (key === cur) return;
        if (snap) { items.forEach((o) => o.el.remove()); items = []; cur = null; }     // a language change swaps the text at once
        items.forEach((o) => { o.y.t = -h; o.o.t = 0; o.dead = true; });
        const sp = document.createElement('span'); sp.textContent = text; node.appendChild(sp);
        const o = { el: sp, y: S(cur == null ? 0 : h), o: S(cur == null ? 1 : 0) };
        tune(o.y, SPR.fade); tune(o.o, SPR.fade); o.y.t = 0; o.o.t = 1; items.push(o); cur = key; kick();
      },
      frame(dt) { items.forEach((o) => { step(o.y, dt); step(o.o, dt); }); items = items.filter((o) => { if (o.dead && o.o.x < 0.02) { o.el.remove(); return false; } return true; }); },
      render() { items.forEach((o) => { o.el.style.transform = `translateY(${o.y.x.toFixed(2)}px)`; o.el.style.opacity = clamp(o.o.x, 0, 1).toFixed(3); }); },
      busy() { return items.some((o) => !resting(o.y) || !resting(o.o)); },
    };
  }

  // digit drums: every column rolls to its digit, one after another; a leading zero closes its column
  const DIG = 0.6;                                                   // width of one digit column, in em (tabular Literata digits); .rc in site.css has the same number
  function roller(node, n, px) {
    const cols = [];
    for (let i = 0; i < n; i += 1) {
      const c = el('span', 'rc'); const s = el('span', 'rs');
      [...'0123456789'].forEach((d) => s.appendChild(el('i', null, d)));
      c.appendChild(s); node.appendChild(c);
      const y = S(0); y.k = 260; y.c = reduce ? 2 * Math.sqrt(260) : 22 + i * 2;
      const w = S(DIG); tune(w, SPR.soft);
      cols.push({ c, s, y, w });
    }
    let first = true;
    return {
      set(v) {
        const str = String(v).padStart(n, '0');
        cols.forEach((col, i) => {
          const go = () => { col.y.t = Number(str[i]); kick(); };
          col.w.t = (i === 0 && n > 1 && str[0] === '0') ? 0 : DIG;
          if (first) { col.y.x = col.y.t = Number(str[i]); col.w.x = col.w.t; } else setTimeout(go, i * 45);
        });
        first = false; kick();
      },
      frame(dt) { cols.forEach((c) => { step(c.y, dt); step(c.w, dt); }); },
      render() { cols.forEach((c) => { c.s.style.transform = `translateY(${(-c.y.x * px).toFixed(2)}px)`; const w = Math.max(0, c.w.x); c.c.style.width = `${w.toFixed(3)}em`; c.c.style.opacity = clamp(w / DIG, 0, 1).toFixed(3); }); },
      busy() { return cols.some((c) => !resting(c.y) || !resting(c.w)); },
    };
  }

  /* ==========================================================================
     Step 1: the plan switch
     ========================================================================== */
  const seg = $('.seg'); const hl = $('#hl'); const btns = $$('.seg button');
  const price = roller($('#price'), 2, 64);
  const pname = line($('#pname'), 26); const pcta = line($('#pctaIn'), 48);
  const featLines = {}; $$('#pfeats [data-f]').forEach((n) => { featLines[n.dataset.f] = line(n, 22); });
  const cta = $('#pcta');
  const L = S(0); const R = S(0); const CP = S(1); tune(CP, SPR.pop);
  let plan = null;

  const yesNo = (v) => (v ? T('api.pl.yes', 'yes') : T('api.pl.no', 'no'));
  function featureText(key, p) {
    const d = PLANS[p];
    if (key === 'covers' || key === 'index') return yesNo(d[key]);
    if (key === 'max') return d.max;
    return fmtN(d[key]);
  }
  function paint(p, snap) {
    pname.set(`${p}${lang()}`, NAMES[p], snap);
    Object.keys(featLines).forEach((k) => featLines[k].set(`${k}${p}${lang()}`, featureText(k, p), snap));
    pcta.set(`cta${lang()}`, T('buy.cta', 'Continue'), snap);
    kick();
  }
  function place(first) {
    const b = btns.find((x) => x.dataset.plan === plan); if (!b) return;
    L.t = b.offsetLeft; R.t = b.offsetLeft + b.offsetWidth;
    if (first) { L.x = L.t; R.x = R.t; L.v = 0; R.v = 0; }
    kick();
  }
  function pick(p, first) {
    if (p === plan && !first) return;
    const prev = plan; plan = p; state.plan = p;
    btns.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.plan === p)));
    const right = prev && ORDER.indexOf(p) > ORDER.indexOf(prev);        // moving right: the right edge leads
    tune(L, right ? SPR.trail : SPR.lead); tune(R, right ? SPR.lead : SPR.trail);
    place(first);
    price.set(PLANS[p].usd);
    paint(p);
  }
  btns.forEach((b) => b.addEventListener('click', () => pick(b.dataset.plan)));
  seg.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    const i = clamp(ORDER.indexOf(plan) + (e.key === 'ArrowRight' ? 1 : -1), 0, 2);
    pick(ORDER[i]); btns[i].focus();
  });
  cta.addEventListener('pointerdown', () => { CP.x = 0.94; CP.t = 1; kick(); });
  cta.addEventListener('click', () => go(2));
  if ('ResizeObserver' in window) new ResizeObserver(() => place(true)).observe(seg);

  comps.push({
    frame(dt) { [L, R, CP].forEach((s) => step(s, dt)); price.frame(dt); pname.frame(dt); pcta.frame(dt); Object.values(featLines).forEach((f) => f.frame(dt)); },
    render() {
      hl.style.transform = `translateX(${L.x.toFixed(2)}px)`;
      hl.style.width = `${Math.max(36, R.x - L.x).toFixed(2)}px`;
      price.render(); pname.render(); pcta.render(); Object.values(featLines).forEach((f) => f.render());
      cta.style.transform = `scale(${CP.x.toFixed(4)})`;
    },
    busy() {
      return [L, R, CP].some((s) => !resting(s)) || price.busy() || pname.busy() || pcta.busy() || Object.values(featLines).some((f) => f.busy());
    },
  });

  /* ==========================================================================
     Steps and navigation
     ========================================================================== */
  const panes = $$('.buy-pane'); const stepLis = $$('#buySteps li');
  let current = 1;
  function go(n, scroll = true) {
    current = n;
    panes.forEach((p) => { p.hidden = Number(p.dataset.pane) !== n; });
    stepLis.forEach((li) => { const s = Number(li.dataset.s); li.classList.toggle('is-on', s === n); li.classList.toggle('is-done', s < n); });
    $('#buySteps').hidden = n === 5;
    if (n === 1) { place(true); paint(plan); }
    if (n === 3) ensureDocs();
    if (n === 4) renderSummary();
    if (scroll) buy.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
  }
  $$('[data-back]').forEach((b) => b.addEventListener('click', () => go(Math.max(1, current - 1))));

  /* ---------- step 2: the project ---------- */
  const f = { name: $('#fName'), type: $('#fType'), desc: $('#fDesc'), domains: $('#fDomains'), domainsWrap: $('#fDomainsWrap'), email: $('#fEmail') };
  const showErr = (input, msgKey, fb) => { const e = input.closest('.fld').querySelector('.err'); e.textContent = msgKey ? T(msgKey, fb) : ''; input.setAttribute('aria-invalid', msgKey ? 'true' : 'false'); return !msgKey; };
  const HOST = /^(?=.{1,253}$)([a-z0-9-]{1,63}\.)+[a-z]{2,63}$/;
  const parseDomains = (raw) => [...new Set(raw.split(/[\s,;]+/).map((s) => s.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/:\d+$/, '')).filter(Boolean))];
  const syncType = () => { f.domainsWrap.hidden = f.type.value !== 'site'; };
  f.type.addEventListener('change', syncType); syncType();

  function validateProject() {
    let ok = true;
    ok = showErr(f.name, f.name.value.trim().length < 2 ? 'buy.e.name' : '', 'Give the project a name.') && ok;
    ok = showErr(f.desc, f.desc.value.trim().length < 10 ? 'buy.e.desc' : '', 'Say in a sentence what it does.') && ok;
    ok = showErr(f.email, /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email.value.trim()) ? '' : 'buy.e.email', 'Enter a valid e-mail.') && ok;
    if (f.type.value === 'site') {
      const list = parseDomains(f.domains.value);
      ok = showErr(f.domains, list.length && list.every((d) => HOST.test(d)) ? '' : 'buy.e.domains', 'Enter at least one domain, such as example.com.') && ok;
    }
    return ok;
  }
  $('#fProject').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!validateProject()) { const bad = $('[aria-invalid="true"]', $('#fProject')); if (bad) bad.focus(); return; }
    state.name = f.name.value.trim(); state.type = f.type.value; state.desc = f.desc.value.trim(); state.email = f.email.value.trim();
    state.domains = state.type === 'site' ? parseDomains(f.domains.value) : [];
    go(3);
  });

  /* ---------- step 3: three documents, each with its own tick, and the signature ---------- */
  const DOCS = ['terms', 'refund', 'privacy'];
  const docItems = {}; DOCS.forEach((d) => { docItems[d] = $(`.doc-item[data-doc="${d}"]`); });
  state.docVersions = {};
  let docsPromise = null;
  async function sha256(text) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  // fetches the three pages, fills the read-here boxes and works out each document's version
  function ensureDocs() {
    if (docsPromise) return docsPromise;
    docsPromise = Promise.all(DOCS.map(async (d) => {
      const item = docItems[d]; const box = $('.terms-box', item);
      try {
        const r = await fetch(`${d}.html`, { credentials: 'omit' });
        if (!r.ok) throw new Error(r.status);
        const doc = new DOMParser().parseFromString(await r.text(), 'text/html');
        const src = doc.getElementById('legalBody'); if (!src) throw new Error('no body');
        const copy = document.importNode(src, true);
        ['.eyebrow', 'h1', '.legal-links'].forEach((s) => { const n = copy.querySelector(s); if (n) n.remove(); });
        copy.removeAttribute('id');
        // the version is the hash of the English text of the page, so it does not depend on the page language
        state.docVersions[d] = (await sha256(copy.textContent.replace(/\s+/g, ' ').trim())).slice(0, 12);
        $('.doc-ver', item).textContent = state.docVersions[d];
        box.textContent = ''; box.appendChild(copy);
      } catch (e) { box.textContent = T('buy.terms.fail', 'The document could not be loaded here. Open it in a new tab, read it, then come back.'); }
    })).then(() => { state.termsVersion = state.docVersions.terms || ''; refreshNext3(); });
    return docsPromise;
  }
  DOCS.forEach((d) => {
    const item = docItems[d]; const box = $('.terms-box', item); const read = $('.doc-read', item);
    read.addEventListener('click', () => { const open = box.hidden; box.hidden = !open; read.setAttribute('aria-expanded', String(open)); });
    $('input[type="checkbox"]', item).addEventListener('change', () => refreshNext3());
  });

  // ---- the signature pad (Kokonut UI, MIT; the numbers are the original's) ----
  function signaturePad(root, onChange) {
    const STEP = 1 / 240; const TIP_K = 2600; const TIP_C = 78; const MAX_W = 3.6; const MIN_W = 1.1; const SPEED_MIN = 1800; const W_EASE = 0.08;
    const MIN_GAP = 0.6; const TAPER = 7; const CLEAR_MS = 420; const INK = '#1e3a8a';
    root.textContent = '';
    const area = el('div', 'sig-area'); const rule = el('div', 'sig-rule'); rule.setAttribute('aria-hidden', 'true');
    const x = el('span', 'sig-x', '×'); const hint = el('span', 'sig-hint', T('buy.sign.here', 'Sign here')); hint.dataset.i18n = 'buy.sign.here'; rule.append(x, hint);
    const canvas = document.createElement('canvas'); canvas.className = 'sig-canvas'; canvas.tabIndex = 0; canvas.setAttribute('role', 'img');
    area.append(rule, canvas);
    const foot = el('div', 'sig-foot'); const status = el('p', 'sig-status'); status.setAttribute('aria-live', 'polite');
    const tools = el('div', 'sig-tools'); const undoB = el('button', 'sig-b', T('buy.undo', 'Undo')); const clearB = el('button', 'sig-b', T('buy.clear', 'Clear'));
    undoB.type = 'button'; clearB.type = 'button'; undoB.dataset.i18n = 'buy.undo'; clearB.dataset.i18n = 'buy.clear'; tools.append(undoB, clearB); foot.append(status, tools);
    root.append(area, foot);

    const s = { strokes: [], painted: 0, held: false, pressure: 0.5, usesPressure: false, tx: 0, ty: 0, x: 0, y: 0, vx: 0, vy: 0, width: MAX_W, raf: 0, last: 0, carry: 0, clearing: false, w: 0, h: 0 };
    const ctx = () => { const c = canvas.getContext('2d'); if (c) c.fillStyle = INK; return c; };
    const tapered = (st, i, open) => { const n = st.length; const a = Math.min(1, (i + 1) / TAPER); const b = open ? 1 : Math.min(1, (n - i) / TAPER); return st[i].w * (0.35 + 0.65 * Math.min(a, b)); };
    function quad(c, pts) {
      let area2 = 0;
      for (let k = 0; k < 8; k += 2) { const j = (k + 2) % 8; area2 += pts[k] * pts[j + 1] - pts[j] * pts[k + 1]; }
      const o = area2 >= 0 ? [0, 2, 4, 6] : [6, 4, 2, 0];
      c.moveTo(pts[o[0]], pts[o[0] + 1]);
      for (let k = 1; k < 4; k += 1) c.lineTo(pts[o[k]], pts[o[k] + 1]);
      c.closePath();
    }
    function paintStroke(c, st, from, to, open) {
      c.beginPath();
      for (let i = Math.max(from, 0); i < to; i += 1) {
        const p = st[i]; const w = st.length === 1 && !open ? p.w * 0.8 : tapered(st, i, open);
        if (i > 0) {
          const q = st[i - 1]; const qw = tapered(st, i - 1, open); const dx = p.x - q.x; const dy = p.y - q.y; const len = Math.hypot(dx, dy) || 1; const nx = -dy / len; const ny = dx / len;
          quad(c, [q.x + (nx * qw) / 2, q.y + (ny * qw) / 2, p.x + (nx * w) / 2, p.y + (ny * w) / 2, p.x - (nx * w) / 2, p.y - (ny * w) / 2, q.x - (nx * qw) / 2, q.y - (ny * qw) / 2]);
        }
        c.moveTo(p.x + w / 2, p.y); c.arc(p.x, p.y, w / 2, 0, Math.PI * 2);
      }
      c.fill();
    }
    function toSvg() {
      const paths = s.strokes.map((st) => {
        if (st.length === 1) return `<circle cx="${st[0].x.toFixed(1)}" cy="${st[0].y.toFixed(1)}" r="${(st[0].w * 0.4).toFixed(2)}"/>`;
        const left = []; const right = [];
        for (let i = 0; i < st.length; i += 1) {
          const p = st[i]; const q = st[Math.max(i - 1, 0)]; const r = st[Math.min(i + 1, st.length - 1)];
          const dx = r.x - q.x; const dy = r.y - q.y; const len = Math.hypot(dx, dy) || 1; const w = tapered(st, i, false) / 2;
          left.push(`${(p.x - (dy / len) * w).toFixed(1)} ${(p.y + (dx / len) * w).toFixed(1)}`);
          right.push(`${(p.x + (dy / len) * w).toFixed(1)} ${(p.y - (dx / len) * w).toFixed(1)}`);
        }
        return `<path d="M${left.join('L')}L${right.reverse().join('L')}Z"/>`;
      }).join('');
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Math.round(s.w)} ${Math.round(s.h)}" fill="${INK}">${paths}</svg>`;
    }
    function redraw(fraction = 1) {
      const c = ctx(); if (!c) return;
      c.clearRect(0, 0, s.w, s.h);
      const total = s.strokes.reduce((sum, st) => sum + st.length, 0); let budget = Math.round(total * fraction);
      for (let k = 0; k < s.strokes.length && budget > 0; k += 1) { const st = s.strokes[k]; paintStroke(c, st, 0, Math.min(st.length, budget), s.held && k === s.strokes.length - 1); budget -= st.length; }
    }
    function emit() {
      const n = s.strokes.length;
      hint.style.opacity = n || s.held ? '0' : '1';
      status.textContent = n ? T('buy.signed', 'Signed') : T('buy.draw', 'Draw your signature');
      canvas.setAttribute('aria-label', `${T('buy.sig.label', 'Signature')}${n ? `, ${n}` : `, ${T('buy.empty', 'empty')}`}`);
      undoB.disabled = !n || s.clearing; clearB.disabled = !n || s.clearing;
      onChange(n ? toSvg() : null);
    }
    function fit() {
      const rect = area.getBoundingClientRect(); const dpr = Math.min(window.devicePixelRatio || 1, 3);
      if (!rect.width) return;                                          // the pane is hidden: fit again when it shows
      s.w = rect.width; s.h = rect.height; canvas.width = Math.round(rect.width * dpr); canvas.height = Math.round(rect.height * dpr);
      const c = canvas.getContext('2d'); if (c) c.setTransform(dpr, 0, 0, dpr, 0, 0); redraw();
    }
    function stepPen() {
      const ax = (s.tx - s.x) * TIP_K - s.vx * TIP_C; const ay = (s.ty - s.y) * TIP_K - s.vy * TIP_C;
      s.vx += ax * STEP; s.vy += ay * STEP; s.x += s.vx * STEP; s.y += s.vy * STEP;
      const speed = Math.hypot(s.vx, s.vy); const pressure = s.usesPressure ? 0.45 + s.pressure * 0.9 : 1;
      const goal = (MAX_W - (MAX_W - MIN_W) * clamp(speed / SPEED_MIN, 0, 1)) * pressure; s.width += (goal - s.width) * W_EASE;
      const st = s.strokes[s.strokes.length - 1]; const prev = st && st[st.length - 1];
      if (st && prev && Math.hypot(s.x - prev.x, s.y - prev.y) >= MIN_GAP) st.push({ x: s.x, y: s.y, w: s.width });
      return speed;
    }
    function stopSettling() { if (!s.raf) return false; cancelAnimationFrame(s.raf); s.raf = 0; s.last = 0; s.carry = 0; return true; }
    function tick(now) {
      s.raf = 0;
      const elapsed = s.last ? Math.min((now - s.last) / 1000, 0.05) : STEP; s.last = now; s.carry += elapsed;
      let speed = 0;
      while (s.carry >= STEP) { speed = stepPen(); s.carry -= STEP; }
      const c = ctx(); const st = s.strokes[s.strokes.length - 1];
      if (c && st) { paintStroke(c, st, s.painted - 1, st.length, true); s.painted = st.length; }
      const caughtUp = Math.hypot(s.tx - s.x, s.ty - s.y) < 0.3 && speed < 5;
      if (s.held || !caughtUp) { s.raf = requestAnimationFrame(tick); return; }
      s.last = 0; redraw(); emit();
    }
    const local = (e) => { const r = area.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    canvas.addEventListener('pointerdown', (e) => {
      if (s.clearing || (e.pointerType === 'mouse' && e.button !== 0)) return;
      e.preventDefault(); canvas.setPointerCapture(e.pointerId);
      if (stopSettling()) emit();
      const p = local(e); s.held = true; s.usesPressure = e.pointerType === 'pen'; s.pressure = e.pressure || 0.5;
      s.x = p.x; s.y = p.y; s.tx = p.x; s.ty = p.y; s.vx = 0; s.vy = 0; s.width = MAX_W;
      s.strokes.push([{ x: p.x, y: p.y, w: MAX_W }]); s.painted = 0; redraw(); hint.style.opacity = '0';
      s.raf = requestAnimationFrame(tick);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!s.held) return;
      const p = local(e); s.tx = p.x; s.ty = p.y; if (s.usesPressure) s.pressure = e.pressure;
      if (reduce) { s.x = p.x; s.y = p.y; s.vx = 0; s.vy = 0; }       // no trailing tip: the ink goes where the pointer is
    });
    const up = () => { if (!s.held) return; s.held = false; if (!s.raf) s.raf = requestAnimationFrame(tick); };
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((ev) => canvas.addEventListener(ev, up));
    function undo() { if (s.held || s.clearing || !s.strokes.length) return; stopSettling(); s.strokes.pop(); redraw(); emit(); }
    function clear() {
      if (s.held || s.clearing || !s.strokes.length) return;
      stopSettling();
      const done = () => { s.strokes = []; s.clearing = false; redraw(); emit(); };
      if (reduce) { done(); return; }
      s.clearing = true; undoB.disabled = true; clearB.disabled = true;
      const start = performance.now();
      const frame = (now) => {
        const t = clamp((now - start) / CLEAR_MS, 0, 1); const eased = t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2;
        redraw(1 - eased);
        if (t < 1) s.raf = requestAnimationFrame(frame); else { s.raf = 0; done(); }
      };
      s.raf = requestAnimationFrame(frame);
    }
    undoB.addEventListener('click', undo); clearB.addEventListener('click', clear);
    root.addEventListener('keydown', (e) => {
      if (e.key === 'z' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); undo(); }
      else if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); clear(); }
    });
    if ('ResizeObserver' in window) new ResizeObserver(fit).observe(area); else fit();
    emit();
    return { refresh: emit };
  }

  const signer = $('#fSigner'); const next3 = $('#next3');
  const pad = signaturePad($('#sigPad'), (svg) => { state.signature = svg; refreshNext3(); });
  // no way past this step until each document is ticked, the name is typed and the signature is drawn
  function refreshNext3() { next3.disabled = !(DOCS.every((d) => $('input[type="checkbox"]', docItems[d]).checked && state.docVersions[d]) && signer.value.trim().length >= 2 && state.signature); }
  signer.addEventListener('input', refreshNext3);
  next3.addEventListener('click', () => { state.signer = signer.value.trim(); state.signedAt = new Date().toISOString(); go(4); });

  /* ---------- step 4: payment ---------- */
  // the payment step starts with the policies unchecked, and no way to pay is active until they are accepted
  const payAgree = $('#fPayAgree'); const payGo = $('#payGo'); const term = $('#payTerm'); const termBtns = $$('#payTerm button');
  const amount = () => (isPack(state.method) ? PACK[state.plan][state.days] : PLANS[state.plan].usd);
  function planText() {
    const n = NAMES[state.plan];
    if (isPack(state.method)) return `${n} · ${state.days} ${T('buy.days', 'days')} · $${amount()} (${T('buy.sum.pack', 'prepaid, no auto-renewal')})`;
    if (state.method === 'card') return `${n} · $${amount()} ${T('buy.permo', 'per month')} (${T('buy.sum.sub', 'monthly subscription, cancel any time')})`;
    return `${n} · $${PLANS[state.plan].usd} ${T('buy.permo', 'per month')}`;
  }
  function buildSummary() {
    const sum = $('#buySum'); sum.textContent = '';
    const row = (k, v) => { const wrap = el('div'); wrap.append(el('dt', null, k), el('dd', null, v)); sum.append(wrap); };
    row(T('buy.sum.plan', 'Plan'), planText());
    row(T('buy.name', 'Project name'), state.name);
    if (state.domains.length) row(T('buy.sum.dom', 'Domains'), state.domains.join(', '));
    row(T('buy.email.s', 'E-mail'), state.email);
    row(T('buy.sum.sign', 'Signed by'), `${state.signer} · ${new Date(state.signedAt).toLocaleString(lang() === 'ru' ? 'ru-RU' : 'en-GB')}`);
  }
  // keeps the method buttons, the package lengths, the price on the pay button and the summary in step with the choice
  // lava.top has no 30-day Basic offer (its lowest price is above $3): that one combination is not sold there
  const noLava30 = () => state.method === 'lava' && state.plan === 'basic';
  function syncPay() {
    if (state.method && !canPay(state.method) && BILLING.state === 'live') state.method = null;
    if (noLava30() && state.days === 30) state.days = 90;
    $$('.pay-opt').forEach((b) => {
      const m = b.dataset.method; const ok = canPay(m);
      b.setAttribute('aria-pressed', String(m === state.method));
      b.disabled = !ok;
      const tag = $('.tag', b); tag.hidden = ok; tag.textContent = T(BILLING.state === 'soon' || BILLING.state === 'check' ? 'buy.soon' : 'buy.na', BILLING.state === 'soon' || BILLING.state === 'check' ? 'soon' : 'unavailable');
    });
    term.hidden = !isPack(state.method);
    termBtns.forEach((b) => {
      const d = Number(b.dataset.days); const blocked = d === 30 && noLava30();
      b.setAttribute('aria-checked', String(d === state.days)); b.disabled = blocked; $('small', b).textContent = blocked ? '—' : `$${PACK[state.plan][d]}`;
    });
    $('#payHint').hidden = !noLava30();
    let label = T('buy.go.pick', 'Choose a payment method');
    if (isPack(state.method)) label = T('buy.go.pack', 'Pay ${p} for {d} days').replace('{p}', amount()).replace('{d}', state.days);
    else if (state.method === 'card') label = T('buy.go.sub', 'Subscribe for ${p} per month').replace('{p}', amount());
    $('#payGoText').textContent = label;
    payGo.disabled = !(canPay(state.method) && payAgree.checked);
    buildSummary();
  }
  payAgree.addEventListener('change', syncPay);
  $$('.pay-opt').forEach((b) => b.addEventListener('click', () => { if (!canPay(b.dataset.method)) return; state.method = b.dataset.method; syncPay(); }));
  termBtns.forEach((b) => b.addEventListener('click', () => { if (b.disabled) return; state.days = Number(b.dataset.days); syncPay(); }));
  // what the sale looks like: the message under the pay button follows the health check
  function saleNote() {
    if (BILLING.state === 'live') { if (!Object.values(BILLING.methods).some(Boolean)) msg('buy.pay.none', 'No payment method is available right now. Try again later or write to support@vetrostudio.bid.', true); else $('#payMsg').hidden = true; }
    else if (BILLING.state === 'off') msg('buy.pay.off', 'Payment is temporarily unavailable. Try again later or write to support@vetrostudio.bid. You can keep a copy of what you signed.', true);
    else if (BILLING.state === 'soon') msg('buy.pay.soon', 'Payment on the site is not open yet: card and crypto will open here soon. Meanwhile you can keep a copy of what you signed.');
    else msg('buy.pay.wait2', 'Checking which payment methods are available…');
  }
  function renderSummary() {
    payAgree.checked = false; syncPay();
    $('#payExtra').hidden = false;
    saleNote();
  }
  // asks the billing Worker which methods are on; nothing is offered if it does not answer
  function checkSale() {
    if (!VB.open) { BILLING.state = 'soon'; return Promise.resolve(); }
    BILLING.state = 'check';
    return VB.health().then((h) => {
      if (!h || !h.methods) { BILLING.state = 'off'; return; }
      BILLING.state = 'live';
      ['card', 'lava', 'usdt'].forEach((m) => { BILLING.methods[m] = h.methods[m] === true; });
    }).then(() => { if (current === 4) { syncPay(); saleNote(); } });
  }
  const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function agreementFile() {
    const how = isPack(state.method) ? `${state.days}-day prepaid package, $${amount()}, no auto-renewal` : state.method === 'card' ? `monthly subscription, $${amount()} per month, cancel any time` : `$${PLANS[state.plan].usd} per month`;
    const rows = [['Service', 'Vetro API'], ['Plan', `${NAMES[state.plan]}: ${how}`], ['Project', state.name], ['Type', state.type], ['Description', state.desc], ['Domains', state.domains.join(', ') || '-'], ['E-mail', state.email], ['Signed by', state.signer], ['Signed at (UTC)', state.signedAt], ['Terms of Service (version)', state.docVersions.terms], ['Refund Policy (version)', state.docVersions.refund], ['Privacy Policy (version)', state.docVersions.privacy], ['Accepted', 'Terms of Service, Refund Policy and Privacy Policy, each ticked separately (versions are hashes of the English text of the pages)'], ['Language', lang()]];
    const html = `<!doctype html><meta charset="utf-8"><title>Vetro API: agreement</title><body style="font:16px/1.5 system-ui;max-width:640px;margin:40px auto;padding:0 16px"><h1>Vetro API: accepted terms of use</h1><table cellpadding="6">${rows.map(([k, v]) => `<tr><th align="left">${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</table><h2>Signature</h2><div style="border:1px solid #999;padding:8px;max-width:420px">${state.signature || ''}</div><p style="color:#666">This file is your own copy. It is not stored on the site unless an order was created.</p></body>`;
    return new Blob([html], { type: 'text/html' });
  }
  $('#dlCopy').addEventListener('click', () => {
    const a = el('a'); a.href = URL.createObjectURL(agreementFile()); a.download = `vetro-api-agreement-${state.signedAt.slice(0, 10)}.html`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  });
  const msg = (key, fb, bad) => { const m = $('#payMsg'); m.textContent = T(key, fb); m.classList.toggle('is-bad', !!bad); m.hidden = false; };
  // what to tell the buyer for each error code of POST /checkout (docs/billing-front.md, "Errors")
  const ERR = {
    bad_method: ['buy.err.method', 'This payment method is not sold for this plan and length. Pick another method or another length.'],
    bad_signature: ['buy.err.sig', 'The signature was not accepted. Go back one step and draw it again.'],
    price_mismatch: ['buy.err.price', 'The price has changed. Check the amount on the button and try again.'],
    forbidden: ['buy.err.forbidden', 'We cannot create this order. Write to support@vetrostudio.bid.'],
    key_limit: ['buy.err.keylimit', 'You already have the maximum number of active keys for this plan (Basic 1, Pro 2, Ultra 5). To extend one, buy the same plan with exactly the same project name, or write to support@vetrostudio.bid.'],
    subscription_active: ['buy.err.subactive', 'This project is already paid by a subscription, so a second order is not needed.'],
    too_large: ['buy.err.large', 'The request is too large, usually because of the signature. Clear it and draw a simpler one.'],
    rate_limited: ['buy.err.rate', 'Too many orders in a short time. Wait a few minutes and try again.'],
    provider_error: ['buy.err.provider', 'The payment provider did not create the payment. Try another method or try again later.'],
    method_unavailable: ['buy.err.unavail', 'This method is not available right now. Pick another one.'],
  };
  // a field the server did not accept: back to the step where it lives, with the field marked
  const FIELD = { name: [2, f.name], description: [2, f.desc], domains: [2, f.domains], email: [2, f.email], type: [2, f.type], project: [2, f.name], signer: [3, signer], termsVersion: [3, null], documents: [3, null], contract: [3, null] };
  function rejectField(field) {
    const hit = FIELD[field];
    if (!hit) { msg('buy.err.field', 'The order was not accepted. Reload the page and try again.', true); return; }
    go(hit[0]);
    const input = hit[1];
    if (!input) { docsPromise = null; ensureDocs(); return; }          // a document version the server does not know: fetch the texts again
    const holder = input.closest('.fld');
    if (holder && holder.querySelector('.err')) showErr(input, 'buy.err.bad', 'The server did not accept this value.');
    input.focus();
  }
  let sending = false;
  async function checkout() {
    if (sending || !canPay(state.method) || !payAgree.checked) return;
    sending = true; payGo.disabled = true;
    msg('buy.pay.wait', 'Creating the order…');
    const method = state.method; const pack = isPack(method);
    const fail = (code, field) => {
      sending = false; syncPay();
      if (code === 'bad_field') { rejectField(field); return; }
      if (code === 'method_unavailable') { BILLING.methods[method] = false; if (state.method === method) state.method = null; syncPay(); }
      const e = ERR[code]; if (e) msg(e[0], e[1], true); else msg('buy.pay.fail', 'The order could not be created. Try again in a moment.', true);
    };
    let r; let data = null;
    try {
      r = await fetch(`${VB.BASE}/checkout`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'omit',
        // billing: Polar.sh is a monthly subscription (30 days), lava.top and crypto are one-time prepaid packages of `days` days
        body: JSON.stringify({ plan: state.plan, method, billing: pack ? 'one_time' : 'subscription', days: pack ? state.days : 30, expectedAmountUsd: amount(), lang: lang(), policiesAccepted: true, email: state.email, project: { name: state.name, type: state.type, description: state.desc, domains: state.domains }, contract: { signer: state.signer, signedAt: state.signedAt, termsVersion: state.termsVersion, documents: state.docVersions, signatureSvg: state.signature } }),
      });
    } catch (e) { fail(null); return; }
    try { data = await r.json(); } catch (e) { /* no body */ }
    if (r.ok && data && typeof data.url === 'string' && /^https:\/\//i.test(data.url)) {
      msg('buy.pay.go', 'Taking you to the payment page…');
      location.assign(data.url); return;
    }
    fail(data && data.error, data && data.field);
  }
  payGo.addEventListener('click', checkout);
  // coming back with the browser's back button must not leave the pay button stuck
  window.addEventListener('pageshow', (e) => { if (e.persisted && sending) { sending = false; syncPay(); saleNote(); } });

  /* ---------- the result: ?order=<id> after a payment ---------- */
  // The provider sends the buyer back to one address whatever happened, so this page works out the outcome itself.
  // The key is released by the provider's event, not by the browser's return: "pending" right after paying is normal.
  // Cards confirm in seconds, local methods and crypto can take minutes: poll for 15 minutes, then say so softly.
  function showOrder(id) {
    go(5, false);
    const title = $('#ordT'); const text = $('#ordD'); const keyBox = $('#keyBox'); const again = $('#ordAgain'); const started = Date.now();
    const set = (tk, tf, dk, df) => { title.textContent = T(tk, tf); text.textContent = T(dk, df); };
    // the order number works as a key to the one-time view of the key, so it leaves the address once there is an outcome
    const settled = () => { try { const u = new URL(location.href); u.searchParams.delete('order'); history.replaceState(null, '', u); } catch (e) { /* ignore */ } };
    set('buy.ord.wait', 'Waiting for the payment…', 'buy.ord.waitd', 'The key appears here as soon as the payment is confirmed: seconds for a card, a few minutes for local methods and crypto. You can leave this page open.');
    const poll = async () => {
      try {
        const r = await fetch(`${VB.BASE}/order/${encodeURIComponent(id)}`, { credentials: 'omit', cache: 'no-store' });
        if (r.status === 404) { set('buy.ord.nf', 'Order not found', 'buy.ord.nfd', 'This order number is not valid. Open the link from your payment page again, or write to support@vetrostudio.bid.'); again.hidden = false; settled(); return; }
        const data = r.ok ? await r.json() : null;      // 429 and 5xx fall through: ask again a little later
        if (data && data.status === 'paid') {
          if (typeof data.key === 'string') {
            set('buy.ord.paid', 'Your key', 'buy.ord.paidd', 'Copy it now: it is shown once, and the service stores only its hash. It is also sent to your e-mail. Send it in an Authorization header.');
            $('#keyVal').textContent = data.key; keyBox.hidden = false;
          } else if (data.renewed === true) set('buy.ord.renew', 'Access extended', 'buy.ord.renewd', 'This was a renewal: no new key was issued, the term of your existing key was extended.');
          else set('buy.ord.sent', 'Paid', 'buy.ord.sentd', 'The key was already shown or sent: look in your e-mail. If it is not there, write to support@vetrostudio.bid.');
          settled(); return;
        }
        if (data && data.status === 'failed') { set('buy.ord.fail', 'The payment did not go through', 'buy.ord.faild', 'The order was cancelled, failed, expired or refunded. You can start again.'); again.hidden = false; settled(); return; }
      } catch (e) { /* network: try again */ }
      const waited = Date.now() - started;
      if (waited < 15 * 60 * 1000) setTimeout(poll, waited < 2 * 60 * 1000 ? 3000 : 6000);
      else set('buy.ord.late', 'Still processing', 'buy.ord.lated', 'The payment is still being processed. When it goes through, the key will be sent to your e-mail. Nothing more is needed from you.');
    };
    poll();
  }
  $('#keyCopy').addEventListener('click', async () => { try { await navigator.clipboard.writeText($('#keyVal').textContent); $('#keyCopy').textContent = T('buy.copied', 'Copied'); } catch (e) { /* ignore */ } });

  document.addEventListener('langchange', () => { if (plan) paint(plan, true); if (current === 4) { syncPay(); saleNote(); } pad.refresh(); });

  const params = new URLSearchParams(location.search);
  pick(PLANS[params.get('plan')] ? params.get('plan') : 'pro', true);
  const order = params.get('order');
  checkSale();
  if (order && /^[\w-]{6,64}$/.test(order)) { showOrder(order); buy.scrollIntoView({ block: 'start' }); }
})();
