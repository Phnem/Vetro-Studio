/* Vetro Modules page: five showcase stages for the recipes.
   Spring numbers are the module's own (animation/SKILL.md, section 2): a spring is (ζ damping ratio, T period), mass 1,
   stiffness = (2π / T)², and UI code only ever picks a token by name. Glass numbers are frostedglass/GUIDE.txt.
   Glass is never faded: it changes size, only its content fades. Every stage runs only while on screen, stops when the
   tab is hidden, and under prefers-reduced-motion every spring is critically damped (ζ = 1) and the backdrop stands. */
(() => {
  'use strict';

  const section = document.querySelector('.sc-sec');
  if (!section) return;

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const T = (key, fallback) => (window.VetroI18n ? window.VetroI18n.t(key, fallback) : fallback);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const px = (v) => `${v.toFixed(2)}px`;

  /* ---------- the token table: [ζ, T in seconds] ---------- */
  const TOKENS = {
    springPressIn: [1.0, 0.08],
    springSnappy: [0.86, 0.2],
    springSurface: [0.88, 0.24],
    springExit: [1.0, 0.16],
    largeSurfaceEnter: [0.92, 0.46],
    largeSurfaceExit: [1.0, 0.3],
    menuPop: [0.72, 0.28],
    sheetDismissForced: [1.0, (2 * Math.PI) / Math.sqrt(700)],   // the table gives stiffness 700, not a period
    notificationArrive: [0.8, 0.38],
    notificationRebound: [0.78, 0.3],
    notificationFling: [1.0, 0.22],
    notificationReflow: [0.72, 0.34],                           // + 8 % of period for every slot further back
  };

  class Spring {
    constructor(x = 0, eps = 0.05) { this.x = x; this.to = x; this.v = 0; this.eps = eps; this.k = 1; this.c = 1; this.dirty = false; }
    go(to, token, v = this.v, periodScale = 1) {
      const [zeta, period] = TOKENS[token];
      const w = (2 * Math.PI) / (period * periodScale);        // stiffness k = w², damping c = 2ζw
      this.k = w * w; this.c = 2 * (reduce ? 1 : zeta) * w;
      this.to = to; this.v = v; this.dirty = true;
    }
    snap(x) { this.x = x; this.to = x; this.v = 0; this.dirty = true; }
    step(dt) {
      const n = Math.max(1, Math.ceil(dt / 0.004)); const h = dt / n;   // small sub-steps keep stiff springs stable
      for (let i = 0; i < n; i += 1) {
        this.v += (-this.k * (this.x - this.to) - this.c * this.v) * h;
        this.x += this.v * h;
      }
      if (this.rest) { this.x = this.to; this.v = 0; }
    }
    get rest() { return Math.abs(this.x - this.to) < this.eps && Math.abs(this.v) < this.eps * 20; }
  }

  /* ---------- the shared clock: slow motion stretches springs, CSS curves and demo delays alike ---------- */
  let speed = 1;
  const later = (fn, ms) => setTimeout(fn, ms / speed);

  const onScreen = (el, cb) => {
    if (!('IntersectionObserver' in window)) { cb(true); return; }
    new IntersectionObserver((es) => es.forEach((e) => cb(e.isIntersecting)), { threshold: 0.1 }).observe(el);
  };

  // one frame loop per stage: runs while the stage is on screen and the tab is visible, sleeps when nothing moves
  function makeLoop(card, tick) {
    let raf = 0; let last = 0; let vis = true;
    const frame = (now) => {
      raf = 0;
      const dt = Math.min(0.05, Math.max(0, now - last) / 1000); last = now;
      if (tick(dt * speed) && vis && !document.hidden) raf = requestAnimationFrame(frame);
    };
    const kick = () => { if (raf || !vis || document.hidden) return; last = performance.now(); raf = requestAnimationFrame(frame); };
    onScreen(card, (v) => { vis = v; card.dataset.vis = v ? '1' : '0'; if (v) kick(); });
    document.addEventListener('visibilitychange', kick);
    return kick;
  }

  // [spring, painter] pairs: step the ones that move, paint the ones that changed
  function stepAll(springs, dt) {
    let busy = false;
    springs.forEach(([s, paint]) => {
      if (!s.dirty && s.rest) return;
      s.step(dt); paint(s.x); s.dirty = !s.rest; busy = busy || s.dirty;
    });
    return busy;
  }

  /* a press squeezes any button-like surface with the module's two press tokens */
  function pressable(el, face, springs, kick) {
    const s = new Spring(1, 0.0005);
    springs.push([s, (v) => { face.style.transform = `scale(${v.toFixed(4)})`; }]);
    el.addEventListener('pointerdown', () => { s.go(0.88, 'springPressIn'); kick(); });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => el.addEventListener(ev, () => { if (s.to !== 1) { s.go(1, 'springSnappy'); kick(); } }));
  }

  /* ==========================================================================
     01. Frosted glass: sliders over the material, eight layers that switch off
     ========================================================================== */
  function glassDemo(card) {
    const canvas = $('.sc-canvas', card); const plate = $('.gx-plate', card);
    const inputs = $$('input[data-k]', card); const chips = $$('.gx-layers button', card);
    const themes = $$('[data-theme-set]', card); const code = $('pre code', card);
    // the notification material of the module, per theme
    const MATERIAL = {
      dark: { blur: 24, sat: 118, tint: 62, con: '1.05', grain: '0.022', rim: '0.16', hi: '0.5', shr: 28, sh: '0.22', hex: '0xFF121212', fallback: 'Color(0xFF1C1C1E)' },
      light: { blur: 24, sat: 116, tint: 66, con: '1.04', grain: '0.016', rim: '0.85', hi: '0.7', shr: 26, sh: '0.12', hex: '0xFFFFFFFF', fallback: 'Color.White' },
    };
    const value = (k) => Number(inputs.find((i) => i.dataset.k === k).value);

    function paint() {
      const m = MATERIAL[canvas.dataset.theme];
      const blur = value('blur'); const sat = value('sat'); const tint = value('tint');
      plate.style.setProperty('--b', `${blur}px`);
      plate.style.setProperty('--sat', String(sat / 100));
      plate.style.setProperty('--ta', String(tint / 100));
      const set = (k, text) => { $(`[data-out="${k}"]`, card).textContent = text; };
      set('blur', `${blur} dp`); set('sat', (sat / 100).toFixed(2)); set('tint', `${tint}%`);
      $('[data-m="blur"]', card).textContent = `${blur} dp`;
      $('[data-m="tint"]', card).textContent = `${tint}%`;
      $('[data-m="grain"]', card).textContent = `${(Number(m.grain) * 100).toFixed(1)}%`;
      code.textContent = [
        'FrostedMaterial(',
        `    blur = ${blur}.dp,`,
        `    saturation = ${(sat / 100).toFixed(2)}f, contrast = ${m.con}f,`,
        `    tint = Color(${m.hex}).copy(alpha = ${(tint / 100).toFixed(2)}f),`,
        `    noiseAlpha = ${m.grain}f,`,
        `    rim = Color.White.copy(alpha = ${m.rim}f),`,
        `    highlight = Highlight(width = 0.75.dp, alpha = ${m.hi}f),`,
        `    shadow = Shadow(radius = ${m.shr}.dp,`,
        `                    color = Color.Black.copy(alpha = ${m.sh}f)),`,
        `    fallbackFill = ${m.fallback},`,
        ')',
      ].join('\n');
    }
    function setTheme(theme) {
      canvas.dataset.theme = theme;
      themes.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.themeSet === theme)));
      inputs.forEach((i) => { i.value = MATERIAL[theme][i.dataset.k]; });
      paint();
    }
    const setLayer = (b, i, on) => { b.setAttribute('aria-pressed', String(on)); canvas.style.setProperty(`--l${i + 1}`, on ? '1' : '0'); };

    inputs.forEach((i) => i.addEventListener('input', paint));
    themes.forEach((b) => b.addEventListener('click', () => setTheme(b.dataset.themeSet)));
    chips.forEach((b, i) => b.addEventListener('click', () => setLayer(b, i, b.getAttribute('aria-pressed') !== 'true')));
    return { tick: () => false, reset() { chips.forEach((b, i) => setLayer(b, i, true)); setTheme('dark'); } };
  }

  /* ==========================================================================
     02. The popover: the glass changes SIZE on menuPop, the rows fade inside it
     ========================================================================== */
  function popDemo(card, ctx) {
    const btn = $('.px-trigger', card); const plus = $('.px-plus', card);
    const menu = $('.px-menu', card); const inner = $('.px-in', card); const hover = $('.px-hover', card);
    const items = $$('[role="menuitem"]', card); const toast = $('.px-toast', card);
    const P = new Spring(0, 0.0004); const Y = new Spring(6); const R = new Spring(0); const S = new Spring(0, 0.0004);
    let open = false; let timer = 0; let toastTimer = 0; let picked = null;
    const springs = [
      [P, (v) => {                                             // overshoots a few percent on open: ζ = 0.72
        const p = Math.max(0, v);
        menu.style.width = px(inner.offsetWidth * p); menu.style.height = px(inner.offsetHeight * p);
        if (!open && p < 0.001) { menu.style.visibility = 'hidden'; menu.classList.remove('is-in'); }
      }],
      [Y, (v) => { hover.style.transform = `translateY(${px(v)})`; }],
      [R, (v) => { plus.style.transform = `rotate(${v.toFixed(2)}deg)`; }],
      [S, (v) => { toast.style.transform = `scale(${Math.max(0, v).toFixed(4)})`; if (S.to === 0 && v < 0.02) toast.style.visibility = 'hidden'; }],
    ];
    pressable(btn, btn, springs, () => ctx.kick());

    function toggle(force, focus) {
      const next = force === undefined ? !open : force;
      if (next === open) return;
      open = next; clearTimeout(timer);
      btn.setAttribute('aria-expanded', String(open));
      items.forEach((i) => { i.tabIndex = open ? 0 : -1; });
      if (open) {
        menu.style.visibility = 'visible';
        ctx.note('menuPop'); P.go(1, 'menuPop'); R.go(45, 'springSnappy');
        timer = later(() => { menu.classList.add('is-in'); if (focus) items[0].focus({ preventScroll: true }); }, 60);
      } else {
        ctx.note('sheetDismissForced'); P.go(0, 'sheetDismissForced'); R.go(0, 'springSnappy');
        menu.classList.remove('is-in'); hover.style.opacity = '0';
      }
      ctx.kick();
    }
    const label = () => { if (picked) $('span', toast).textContent = T('sc.picked', 'Selected: {x}').replace('{x}', $('span', picked).textContent); };
    function highlight(item) {
      if (!open) return;
      if (hover.style.opacity !== '1') Y.snap(item.offsetTop);
      hover.style.opacity = '1'; hover.classList.toggle('is-danger', item.classList.contains('is-danger'));
      Y.go(item.offsetTop, 'springSnappy'); ctx.kick();
    }

    btn.addEventListener('click', (e) => toggle(undefined, e.detail === 0));
    items.forEach((item) => {
      item.addEventListener('pointerenter', () => highlight(item));
      item.addEventListener('focus', () => highlight(item));
      item.addEventListener('click', () => {
        picked = item; label(); toggle(false); btn.focus({ preventScroll: true });
        toast.style.visibility = 'visible'; S.go(1, 'springSurface'); ctx.kick();
        clearTimeout(toastTimer); toastTimer = later(() => { S.go(0, 'springExit'); ctx.kick(); }, 2100);
      });
    });
    menu.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const i = items.indexOf(document.activeElement);
      items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus();
    });
    menu.addEventListener('pointerleave', () => { hover.style.opacity = '0'; });
    document.addEventListener('click', (e) => { if (open && !e.target.closest('.px-anchor')) toggle(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) { toggle(false); btn.focus({ preventScroll: true }); } });
    document.addEventListener('langchange', label);

    return {
      tick: (dt) => stepAll(springs, dt),
      reset() {
        toggle(false); clearTimeout(toastTimer); picked = null;
        P.snap(0); R.snap(0); S.snap(0);
        menu.style.visibility = 'hidden'; toast.style.visibility = 'hidden';
      },
    };
  }

  /* ==========================================================================
     03. The notification stack: arrive, fling, reflow as a wave, expand
     ========================================================================== */
  function stackDemo(card, ctx) {
    const box = $('.st-box', card); const restore = $('.st-restore', card);
    const addBtn = $('.st-add', card); const collapseBtn = $('.st-collapse', card);
    const status = $('.st-status', card); const hint = $('.st-hint', card);
    const H = 76; const GAP = 10; const MAX = 4;
    const MSG = [
      ['mod.demo.n1', 'Download finished', 'mod.demo.n1d', 'The chunk queue verified the file.', 'Vetro Collection', '#ff6b35'],
      ['mod.demo.n2', 'New episode', 'mod.demo.n2d', 'Episode 12 is out.', 'Vetro Collection', '#ff9a73'],
      ['mod.demo.n3', 'Sync complete', 'mod.demo.n3d', '12 titles updated.', 'Vetro Collection', '#34d399'],
      ['mod.demo.n4', 'Bedtime', 'mod.demo.n4d', 'The sleep timer ends this chapter.', 'Vetro Collection', '#fbbf24'],
      ['mod.demo.n5', 'Update ready', 'mod.demo.n5d', 'A new version is waiting.', 'VAP', '#ff6b35'],
    ];
    const plates = []; const leaving = [];
    let seq = 0; let drag = null; let expanded = false;

    const fill = (p) => {
      p.b.textContent = T(p.m[0], p.m[1]); p.s.textContent = T(p.m[2], p.m[3]);
      p.close.setAttribute('aria-label', T('sc.st.close', 'Dismiss'));
    };
    function make(m) {
      const el = document.createElement('div'); el.className = 'st-plate fg is-note';
      el.innerHTML = '<span class="st-ico"><i></i></span><span class="st-text"><small></small><b></b><span></span></span><button class="st-x" type="button">×</button>';
      el.style.setProperty('--c', m[5]);
      $('small', el).textContent = m[4];
      const p = { el, m, b: $('b', el), s: $('.st-text > span', el), text: $('.st-text', el), close: $('.st-x', el), y: new Spring(0), x: new Spring(0), d: new Spring(0, 0.003) };
      p.close.addEventListener('click', () => dismiss(p, 0));
      fill(p); box.append(el); return p;
    }
    function render(p) {
      const d = Math.max(0, p.d.x);
      p.el.style.transform = `translate(${px(p.x.x)}, ${px(p.y.x)}) scale(${(1 - 0.045 * d).toFixed(4)})`;
      p.el.style.visibility = d > 2.6 ? 'hidden' : '';
      const o = String(clamp(1 - 1.4 * d, 0, 1));            // text of plates behind fades; the glass never does
      p.text.style.opacity = o; p.close.style.opacity = o;
    }
    const groupHeight = () => {
      const n = Math.max(1, plates.length);
      return expanded ? n * H + (n - 1) * GAP : H + 12 * Math.min(n - 1, 2);
    };
    const targetY = (i) => (box.clientHeight - groupHeight()) / 2 + (expanded ? i * (H + GAP) : 12 * Math.min(i, 3));

    function texts() {
      const n = plates.length;
      status.textContent = n ? T(expanded ? 'sc.st.open' : 'sc.st.pile', expanded ? 'Expanded · {n}' : 'Stack · {n}').replace('{n}', n) : T('sc.st.empty', 'Empty');
      hint.textContent = !n ? T('sc.st.h3', 'All notifications are cleared') : expanded ? T('sc.st.h2', 'Swipe a plate away or press ×') : T('sc.st.h1', 'Tap the stack to expand it');
    }
    // from: the slot that left; every plate further back gets a longer period, so the wave needs no timers
    function layout(from = 0, snap = false) {
      if (plates.length < 2) expanded = false;
      box.classList.toggle('is-open', expanded);
      collapseBtn.hidden = !expanded; restore.hidden = plates.length > 0;
      plates.forEach((p, i) => {
        const scale = 1 + 0.08 * clamp(i - from, 0, 6);
        p.el.style.zIndex = String(50 - i);
        p.close.tabIndex = expanded ? 0 : -1;
        if (snap) { p.y.snap(targetY(i)); p.d.snap(expanded ? 0 : i); p.x.snap(0); } else {
          p.y.go(targetY(i), 'notificationReflow', p.y.v, scale);
          p.d.go(expanded ? 0 : i, 'notificationReflow', p.d.v, scale);
        }
        render(p);
      });
      texts(); ctx.kick();
    }
    function setExpanded(on) { expanded = on; ctx.note('notificationReflow'); layout(); }
    function add() {
      const p = make(MSG[(seq + 3) % MSG.length]); seq += 1;
      plates.unshift(p);
      while (plates.length > MAX) plates.pop().el.remove();
      layout();
      p.d.snap(0); p.y.snap(targetY(0) - 160); p.y.go(targetY(0), 'notificationArrive', 0); ctx.note('notificationArrive');
      render(p); ctx.kick();
    }
    function dismiss(p, v) {
      const i = plates.indexOf(p);
      if (i < 0) return;
      const dir = (p.x.x || v) < 0 ? -1 : 1;
      plates.splice(i, 1); leaving.push(p);
      p.el.style.pointerEvents = 'none';
      p.x.go(dir * (box.clientWidth + 80), 'notificationFling', v || dir * 1500); ctx.note('notificationFling');   // the finger velocity is the initial condition
      layout(i);
    }
    function seed() {
      plates.concat(leaving).forEach((p) => p.el.remove());
      plates.length = 0; leaving.length = 0; expanded = false; drag = null; seq = 0;
      MSG.slice(0, 3).forEach((m) => plates.push(make(m)));
      layout(0, true);
    }

    addBtn.addEventListener('click', add);
    collapseBtn.addEventListener('click', () => setExpanded(false));
    restore.addEventListener('click', seed);
    // keyboard: the stack itself expands on Enter
    box.tabIndex = 0;
    box.addEventListener('keydown', (e) => { if (e.target === box && (e.key === 'Enter' || e.key === ' ') && plates.length > 1) { e.preventDefault(); setExpanded(!expanded); } });

    box.addEventListener('pointerdown', (e) => {
      const el = e.target.closest('.st-plate');
      if (!el || drag || e.target.closest('.st-x')) return;
      const p = expanded ? plates.find((q) => q.el === el) : plates[0];
      if (!p) return;
      drag = { p, id: e.pointerId, start: e.clientX, x0: e.clientX - p.x.x, lx: e.clientX, lt: performance.now(), v: 0, moved: false };
      box.setPointerCapture(e.pointerId); p.el.classList.add('is-drag'); ctx.kick();
    });
    box.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const now = performance.now(); const dt = Math.max(1, now - drag.lt);
      drag.v = 0.8 * drag.v + 0.2 * (((e.clientX - drag.lx) / dt) * 1000);   // px/s, smoothed
      drag.lx = e.clientX; drag.lt = now;
      if (Math.abs(e.clientX - drag.start) > 5) drag.moved = true;
      drag.p.x.snap(e.clientX - drag.x0); render(drag.p);
    });
    const release = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const { p, v, moved } = drag; drag = null; p.el.classList.remove('is-drag');
      if (moved && (Math.abs(p.x.x) > 0.32 * p.el.offsetWidth || Math.abs(v) > 1000)) dismiss(p, v);   // the two thresholds of the spec
      else {
        p.x.go(0, 'notificationRebound', moved ? v : 0);
        if (moved) ctx.note('notificationRebound');
        else if (!expanded && plates.length > 1 && e.type === 'pointerup') setExpanded(true);
      }
      ctx.kick();
    };
    box.addEventListener('pointerup', release); box.addEventListener('pointercancel', release);

    document.addEventListener('langchange', () => { plates.concat(leaving).forEach(fill); texts(); });
    let size = '';
    if ('ResizeObserver' in window) {
      new ResizeObserver(() => { const next = `${box.clientWidth}x${box.clientHeight}`; if (next !== size) { size = next; layout(0, true); } }).observe(box);
    }

    return {
      tick(dt) {
        let busy = !!drag;
        plates.forEach((p) => {
          if (!(drag && drag.p === p)) p.x.step(dt);
          p.y.step(dt); p.d.step(dt);
          busy = busy || !(p.x.rest && p.y.rest && p.d.rest);
          render(p);
        });
        leaving.slice().forEach((p) => {
          p.x.step(dt); render(p);
          if (Math.abs(p.x.x) >= box.clientWidth + 40 || p.x.rest) { p.el.remove(); leaving.splice(leaving.indexOf(p), 1); } else busy = true;
        });
        return busy;
      },
      reset: seed,
    };
  }

  /* ==========================================================================
     04. A window out of a dock icon (container transform), draggable by its title
     ========================================================================== */
  function dockDemo(card, ctx) {
    const canvas = $('.sc-canvas', card); const win = $('.dx-win', card); const inner = $('.dx-in', card);
    const dock = $('.dx-dock', card); const icons = $$('.dx-icon', card); const bar = $('.dx-bar', card);
    const title = $('.dx-bar b', card); const pages = $$('.dx-page', card);
    const S = { l: new Spring(0), t: new Spring(0), w: new Spring(0), h: new Spring(0), r: new Spring(14) };
    const springs = [];
    let open = false; let showing = false; let maxed = false; let icon = null; let place = null; let drag = null; let timer = 0;

    const rect = (el) => {
      const a = canvas.getBoundingClientRect(); const b = $('.dx-face', el).getBoundingClientRect();
      return { l: b.left - a.left, t: b.top - a.top, w: b.width, h: b.height };
    };
    const floor = () => canvas.clientHeight - dock.offsetHeight - 30;           // the window stays above the dock
    function target() {
      const cw = canvas.clientWidth;
      if (maxed) return { l: 12, t: 12, w: cw - 24, h: floor() - 12 };
      const w = Math.min(336, cw - 24); const h = Math.min(196, floor() - 56);
      const at = place || { l: (cw - w) / 2, t: Math.max(56, (floor() - h) / 2 + 12) };
      return { w, h, l: clamp(at.l, 8, Math.max(8, cw - w - 8)), t: clamp(at.t, 8, Math.max(8, floor() - h)) };
    }
    function paint() {
      win.style.left = px(S.l.x); win.style.top = px(S.t.x);
      win.style.width = px(Math.max(0, S.w.x)); win.style.height = px(Math.max(0, S.h.x));
      win.style.borderRadius = px(Math.max(0, S.r.x));
    }
    function goTo(rc, r, token) { S.l.go(rc.l, token); S.t.go(rc.t, token); S.w.go(rc.w, token); S.h.go(rc.h, token); S.r.go(r, token); }
    function fit(rc) { inner.style.width = px(rc.w); inner.style.height = px(rc.h); }  // content keeps its final size: only the shell changes

    function show(next) {
      const same = icon === next;
      icon = next;
      title.textContent = next.getAttribute('aria-label');
      pages.forEach((p) => { p.hidden = p.dataset.page !== next.dataset.app; });
      next.classList.add('is-running');
      if (open) {                                              // another app: the shell stays, the content comes in again
        if (!same) { win.classList.remove('is-in'); clearTimeout(timer); timer = later(() => win.classList.add('is-in'), 90); }
        return;
      }
      if (!showing) {                                          // start exactly on the icon; a window still closing keeps its velocity
        const from = rect(next);
        S.l.snap(from.l); S.t.snap(from.t); S.w.snap(from.w); S.h.snap(from.h); S.r.snap(14);
        showing = true; paint(); win.classList.add('is-vis');
      }
      open = true; const rc = target(); fit(rc);
      ctx.note('largeSurfaceEnter'); goTo(rc, 22, 'largeSurfaceEnter');
      clearTimeout(timer); timer = later(() => win.classList.add('is-in'), 200);   // content after the shell gained area
      ctx.kick();
    }
    function close(quit) {
      if (!open) return;
      open = false; clearTimeout(timer); win.classList.remove('is-in');   // on exit the content fades first
      if (quit) { icon.classList.remove('is-running'); place = null; maxed = false; }
      ctx.note('largeSurfaceExit'); goTo(rect(icon), 14, 'largeSurfaceExit'); ctx.kick();
    }

    icons.forEach((i) => { pressable(i, $('.dx-face', i), springs, () => ctx.kick()); i.addEventListener('click', () => show(i)); });
    $$('[data-w]', card).forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.w !== 'max') { close(b.dataset.w === 'close'); icon.focus({ preventScroll: true }); return; }
      maxed = !maxed; const rc = target(); fit(rc);
      ctx.note('largeSurfaceEnter'); goTo(rc, 22, 'largeSurfaceEnter'); ctx.kick();
    }));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) close(true); });

    bar.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button') || !open || maxed) return;
      drag = { id: e.pointerId, dx: e.clientX - S.l.x, dy: e.clientY - S.t.x, x: e.clientX, y: e.clientY, at: performance.now(), vx: 0, vy: 0 };
      bar.setPointerCapture(e.pointerId);
    });
    bar.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const now = performance.now(); const dt = Math.max(1, now - drag.at);
      drag.vx = 0.8 * drag.vx + 0.2 * (((e.clientX - drag.x) / dt) * 1000);
      drag.vy = 0.8 * drag.vy + 0.2 * (((e.clientY - drag.y) / dt) * 1000);
      drag.x = e.clientX; drag.y = e.clientY; drag.at = now;
      S.l.snap(e.clientX - drag.dx); S.t.snap(e.clientY - drag.dy); paint();
    });
    const release = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const { vx, vy } = drag; drag = null;
      if (!open) return;
      place = { l: S.l.x, t: S.t.x }; const rc = target(); place = { l: rc.l, t: rc.t };   // pulled back inside the stage
      S.l.go(rc.l, 'notificationRebound', vx); S.t.go(rc.t, 'notificationRebound', vy); ctx.kick();
    };
    bar.addEventListener('pointerup', release); bar.addEventListener('pointercancel', release);

    if ('ResizeObserver' in window) {
      new ResizeObserver(() => { if (!open) return; const rc = target(); fit(rc); S.l.snap(rc.l); S.t.snap(rc.t); S.w.snap(rc.w); S.h.snap(rc.h); paint(); }).observe(canvas);
    }

    return {
      tick(dt) {
        let busy = stepAll(springs, dt);
        if (showing) {
          Object.values(S).forEach((s) => { s.step(dt); busy = busy || !s.rest; });
          paint();
          if (!open && S.w.rest && S.h.rest) { showing = false; win.classList.remove('is-vis', 'is-in'); }
        }
        return busy;
      },
      reset() {
        clearTimeout(timer); open = false; showing = false; maxed = false; place = null; icon = null;
        win.classList.remove('is-vis', 'is-in'); icons.forEach((i) => i.classList.remove('is-running'));
      },
    };
  }

  /* ==========================================================================
     05. Chunked download: a simulation of the module's queue (no network)
     39 chunks (38.4 MB), 6 connections at about the measured median speed.
     ========================================================================== */
  function queueDemo(card, ctx) {
    const grid = $('.dl-chunks', card); const list = $('.dl-conns', card); const log = $('.dl-log', card);
    const mb = $('.dl-mb', card); const file = $('.dl-file', card);
    const runBtn = $('.dl-run', card); const slowBtn = $('.dl-slow', card);
    const TOTAL = 38.4; const COUNT = 39; const CONNS = 6; const RATE = 0.64;   // MB/s per connection
    const SLOW_AFTER = 3;                                                    // the module waits 15 s; shortened here
    const size = (i) => (i === COUNT - 1 ? TOTAL - (COUNT - 1) : 1);
    const cells = Array.from({ length: COUNT }, () => grid.appendChild(document.createElement('i')));
    const rows = Array.from({ length: CONNS }, (_, i) => {
      const li = list.appendChild(document.createElement('li'));
      li.innerHTML = `<span>#${i + 1}</span><b>—</b>`;
      return li;
    });
    let state = 'idle'; let have = []; let done = []; let conns = []; let note = ['sc.dl.idle', '39 chunks of 1 MB wait in one shared queue.', ''];

    const say = (key, fallback, n = '') => { note = [key, fallback, n]; log.textContent = T(key, fallback).replace('{n}', n); };
    const speedOf = (c, i) => RATE * (0.86 + ((i * 7) % 5) * 0.07) * (c.slow ? 0.06 : 1);
    function paint() {
      cells.forEach((cell, i) => {
        cell.style.setProperty('--p', `${Math.round((have[i] / size(i)) * 100)}%`);
        cell.classList.toggle('is-done', done[i]);
        cell.classList.toggle('is-slow', conns.some((c) => c.slow && c.chunk === i));
      });
      conns.forEach((c, i) => {
        rows[i].classList.toggle('is-slow', c.slow);
        rows[i].lastChild.textContent = c.chunk < 0 || state !== 'run' ? '—' : `${c.chunk + 1}/${COUNT}`;
      });
      const total = have.reduce((a, b) => a + b, 0);
      mb.textContent = `${total.toFixed(1)} / ${TOTAL} ${T('unit.mb', 'MB')}`;
      file.textContent = state === 'done' ? 'release.apk' : 'release.apk.part';
    }
    function buttons() {
      const label = { idle: ['sc.dl.start', 'Download'], run: ['sc.dl.stop', 'Interrupt'], stopped: ['sc.dl.resume', 'Resume'], done: ['sc.dl.again', 'Start over'] }[state];
      runBtn.textContent = T(label[0], label[1]);
      slowBtn.disabled = state !== 'run';
    }
    const idle = () => ({ chunk: -1, slow: false, since: 0 });
    function reset() {
      state = 'idle'; have = Array(COUNT).fill(0); done = Array(COUNT).fill(false); conns = Array.from({ length: CONNS }, idle);
      say('sc.dl.idle', '39 chunks of 1 MB wait in one shared queue.'); buttons(); paint();
    }
    function start() {
      if (state === 'done') reset();
      const resumed = state === 'stopped';
      state = 'run'; buttons();
      if (resumed) say('sc.dl.resumed', 'Resumed from chunk {n}.', done.indexOf(false) + 1);
      else say('sc.dl.run', 'A free connection takes the next chunk.');
      ctx.kick();
    }
    function stop() {
      state = 'stopped';
      have = have.map((h, i) => (done[i] ? h : 0));            // a half-written chunk restarts from its beginning
      conns = Array.from({ length: CONNS }, idle);
      say('sc.dl.stopped', 'Interrupted. Finished chunks stay, half-written ones start over.');
      buttons(); paint();
    }

    runBtn.addEventListener('click', () => { if (state === 'run') stop(); else start(); });
    slowBtn.addEventListener('click', () => {
      const i = conns.findIndex((c) => !c.slow && c.chunk >= 0);
      if (state !== 'run' || i < 0) return;
      conns[i].slow = true; conns[i].since = 0; say('sc.dl.slowed', 'Connection {n} became slow.', i + 1); paint();
    });
    document.addEventListener('langchange', () => { say(...note); buttons(); paint(); });

    return {
      tick(dt) {
        if (state !== 'run') return false;
        conns.forEach((c, i) => {
          if (c.chunk < 0) {
            const next = done.findIndex((d, k) => !d && !conns.some((o) => o.chunk === k));
            if (next < 0) return;
            c.chunk = next;
          }
          const k = c.chunk;
          have[k] = Math.min(size(k), have[k] + speedOf(c, i) * dt);
          if (c.slow) {
            c.since += dt;
            if (c.since > SLOW_AFTER) { c.slow = false; say('sc.dl.swapped', 'Connection {n} was replaced, the chunk goes on from the same byte.', i + 1); }
          }
          if (have[k] >= size(k)) { done[k] = true; c.chunk = -1; c.slow = false; }
        });
        if (done.every(Boolean)) {
          state = 'done'; conns = Array.from({ length: CONNS }, idle);
          say('sc.dl.done', 'Size and SHA-256 match: the file gets its final name.'); buttons();
        }
        paint();
        return state === 'run';
      },
      reset,
      autostart() { if (state === 'idle' && !reduce) start(); },
    };
  }

  /* ---------- the stage window: its loop, its token line and the code drawer ---------- */
  const DEMOS = { glass: glassDemo, pop: popDemo, stack: stackDemo, dock: dockDemo, queue: queueDemo };
  const stages = $$('.sc-card', section).map((card) => {
    const token = $('.sc-token', card); const drawer = $('.sc-drawer', card);
    const btn = $('.sc-code-btn', card); const closeBtn = $('.sc-drawer-close', card); const copy = $('.sc-copy', card);
    const ctx = {
      kick: () => {},
      note(name) {
        if (!TOKENS[name]) { token.textContent = ''; return; }
        const [z, t] = TOKENS[name];
        token.textContent = `${name} · ζ ${z.toFixed(2)} · T ${t.toFixed(3)} s`;
      },
    };
    const demo = DEMOS[card.dataset.demo](card, ctx);

    // the drawer is glass too: it grows out of the corner of its button instead of fading in
    const P = new Spring(0, 0.0004);
    let open = false;
    const springs = [[P, (v) => {
      const cut = `${(clamp(1 - v, 0, 1) * 100).toFixed(2)}%`;
      drawer.style.clipPath = `inset(0 0 ${cut} ${cut} round 24px)`;
      if (!open && v < 0.002) drawer.style.visibility = 'hidden';
    }]];
    const toggle = (next) => {
      open = next; btn.setAttribute('aria-expanded', String(open));
      if (open) drawer.style.visibility = 'visible';
      P.go(open ? 1 : 0, open ? 'largeSurfaceEnter' : 'largeSurfaceExit'); ctx.kick();
      if (open) closeBtn.focus({ preventScroll: true });
    };
    const dismiss = () => { toggle(false); btn.focus({ preventScroll: true }); };
    btn.addEventListener('click', () => toggle(!open));
    closeBtn.addEventListener('click', dismiss);
    drawer.addEventListener('keydown', (e) => { if (e.key === 'Escape') dismiss(); });
    copy.addEventListener('click', () => {
      const flash = (key, fallback) => {
        copy.textContent = T(key, fallback); copy.classList.add('is-active');
        setTimeout(() => { copy.textContent = T('sc.copy', 'Copy'); copy.classList.remove('is-active'); }, 1600);
      };
      const failed = () => flash('sc.copyfail', 'Select and copy');
      if (!navigator.clipboard) { failed(); return; }
      navigator.clipboard.writeText($('pre code', drawer).textContent).then(() => flash('sc.copied', 'Copied ✓'), failed);
    });

    ctx.kick = makeLoop(card, (dt) => {
      const busy = demo.tick(dt);
      return stepAll(springs, dt) || busy;
    });
    demo.reset(); ctx.kick();
    if (demo.autostart) onScreen($('.dl-grid', card), (v) => { if (v) demo.autostart(); });

    return { reset() { if (open) toggle(false); demo.reset(); ctx.note(''); ctx.kick(); } };
  });

  /* ---------- global controls ---------- */
  const slowBtn = $('.sc-slow', section); const flag = $('.sc-slowflag', section);
  const setSlow = (on) => {
    speed = on ? 0.35 : 1;
    section.classList.toggle('is-slow', on);
    slowBtn.setAttribute('aria-checked', String(on)); flag.hidden = !on;
  };
  slowBtn.addEventListener('click', () => setSlow(slowBtn.getAttribute('aria-checked') !== 'true'));
  $('.sc-reset', section).addEventListener('click', () => { setSlow(false); stages.forEach((s) => s.reset()); });

  // the rim of the glass is exactly one PHYSICAL pixel
  section.style.setProperty('--hair', `${(1 / Math.max(1, window.devicePixelRatio || 1)).toFixed(3)}px`);
})();
