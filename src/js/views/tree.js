/* views/tree.js — the whole tree on one chart, to move around and zoom. The chart is centred on one person (the primary individual to
 * start with): their father's family on the left, their mother's on the right, and brothers, sisters and descendants in the middle.
 * Clicking someone selects them without moving anything; treelayout.js works out where everyone goes.
 *
 * It is drawn on a canvas, which is quick enough for thousands of people. The page elements are made once for each open tree
 * and put back each time the view is shown, so the place and zoom are kept. */
(function (root) {
  'use strict';
  const FT = root.FT;
  const { h, clear, nameText, numberText, SEX_MARK } = FT.UI;
  const { layout, connected, path, trunk, TEXT, ROW, LEFT, RIGHT, MIDDLE } = FT.TreeLayout;
  const { yearText, year } = FT.Dates;

  const FONT = '"Segoe UI", system-ui, sans-serif';
  const HEAD = 42;       // the strip with the generations
  const READ = 0.42;     // names are shown from this zoom; below it, only the main surnames
  const MOST = 3;
  const SHOW = { all: 'Everyone', relatives: 'Blood relatives and spouses', direct: 'Ancestors and descendants' };

  let S = null; // the chart of the open tree
  const charts = new WeakMap(); // and of the others that are open, so each looks the same when coming back to it

  // ---------- words ----------
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  /** The first of someone's given names, for headings */
  function shortName(t, id) { const p = t.person(id); return (t.primaryName(p).given || '').trim().split(/\s+/)[0] || nameText(t, p); }
  const KIND = { parent: ['father', 'mother', 'parent'], sibling: ['brother', 'sister', 'sibling'], child: ['son', 'daughter', 'child'], spouse: ['husband', 'wife', 'spouse'] };
  /** "Thomas’s great-aunt", or for someone further away "Father of Ann Example (Thomas’s aunt)" */
  function relation(id) {
    const { t, lay } = S;
    if (id === lay.root) return '';
    const own = shortName(t, lay.root) + '’s ', words = [];
    for (let p = id; ; ) {
      const r = p === lay.root ? null : t.relationship(lay.root, p), s = lay.step(p);
      if ((r && r.term) || !s) {
        if (!words.length) return r && r.term ? own + r.term : '';
        return cap(words.join(' of the ')) + ' of ' + nameText(t, p) + (r && r.term ? ' (' + own + r.term + ')' : '');
      }
      const sex = t.person(p).sex;
      words.push(s.kind === 'spouse' && t.family(s.fam).notMarried ? 'partner' : KIND[s.kind][sex === 'M' ? 0 : sex === 'F' ? 1 : 2]);
      p = s.prev;
    }
  }
  function generation(zone, gen) {
    if (gen === 0) {
      const own = shortName(S.t, S.lay.root);
      if (zone !== MIDDLE) return own + '’s generation';
      return own + (S.siblings ? ' and ' + (S.siblings > 1 ? 'siblings' : 'sibling') : '');
    }
    const n = Math.abs(gen), who = gen > 0 ? 'parents' : 'children';
    const words = cap(n === 1 ? who : (n > 3 ? n - 2 + '× great-' : n === 3 ? 'great-' : '') + 'grand' + who);
    return zone === MIDDLE && gen > 0 ? words + '’ generation' : zone === MIDDLE ? words : gen < 0 ? words + (who === 'children' ? '’s generation' : '’ generation') : words;
  }

  // ---------- colours ----------
  const hex = (rgb) => '#' + rgb.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
  const parts = (c) => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
  const mix = (a, b, much) => { const x = parts(a), y = parts(b); return hex(x.map((v, i) => v + (y[i] - v) * much)); };
  function contrast(a, b) { const [x, y] = [FT.Look.lightness(a), FT.Look.lightness(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); }
  /** A colour that stands out from the background: moved towards the colour of the text until it does */
  function standsOut(color, bg, ink, least) { let c = color; for (let i = 1; contrast(c, bg) < least && i <= 10; i++) c = mix(color, ink, i / 10); return c; }

  /** The theme's colours, as #rrggbb. On paper the background is white. */
  function colors() {
    const page = document.documentElement, own = page.style.getPropertyValue('--chart').trim(), key = [page.dataset.theme, page.dataset.contrast, own, S.paper].join('|');
    if (S.colors && S.colors.key === key) return S.colors;
    const x = h('i'), c = { key };
    document.body.append(x);
    for (const n of ['bg', 'panel', 'ink', 'muted', 'line', 'link-line', 'male', 'female', 'accent', 'warn', 'star']) {
      x.style.color = 'var(--' + n + ')';
      c[n] = hex(getComputedStyle(x).color.match(/[\d.]+/g).slice(0, 3).map(Number));
    }
    x.remove();
    c.headInk = c.ink; c.headSoft = c.muted;
    if (S.paper) c.bg = c.panel = '#ffffff';
    else if (own) { c.bg = own; c.ink = c.muted = c.accent = c.warn = c.star = FT.Look.inkOn(own); }
    const side = (v) => standsOut(v, c.bg, c.ink, 3);
    c.dot = { [LEFT]: side(c.male), [RIGHT]: side(c.female), [MIDDLE]: c.ink };
    c.thin = Object.fromEntries(Object.entries(c.dot).map(([k, v]) => [k, mix(v, c.bg, k === MIDDLE ? 0.5 : 0.35)]));
    c.other = own && !S.paper ? mix(c.ink, c.bg, 0.5) : c['link-line'];
    c.lit = c.accent;
    return S.colors = c;
  }

  // ---------- the page ----------
  function build(app) {
    const el = (S = { app, t: app.tree, k: 1, ox: 0, oy: 0, w: 0, h: 0, centre: null, hover: null, colors: null });
    const zoomer = (text, title, fn) => h('button.btn', { title, 'aria-label': title, onclick: () => { fn(); el.canvas.focus({ preventScroll: true }); } }, text);
    el.canvas = h('canvas', { tabindex: '0', role: 'application', 'aria-label': 'Family tree chart. Use the arrow keys to move between people, Enter to select, and plus, minus and 0 to zoom.' });
    el.pen = el.canvas.getContext('2d');
    el.tip = h('div.tree-tip');
    el.who = h('div.tree-who');
    el.said = h('div.sr-only', { 'aria-live': 'polite' });
    el.area = h('div.tree-area', el.canvas, el.who, el.tip, el.said);
    el.head = h('div.view-head.tree-head');
    el.legend = h('div.tree-signs.tree-pop.key');
    // The zoom buttons are under the chart, where they don't cover anyone
    el.host = h('div.tree', el.head, el.area, h('div.tree-key.tree-foot', el.legend,
      h('div.tree-zoom', zoomer('+', 'Zoom in (+)', () => zoom(1.4)), zoomer('−', 'Zoom out (−)', () => zoom(1 / 1.4)),
        zoomer('⛶', 'Fit to window (0)', fit), zoomer('◎', 'Go to selected person', () => goTo(S.app.current)))));
    el.folds = FT.V.folds(el.host);
    listen(el.canvas);
    charts.set(el.t, el);
    new ResizeObserver(() => { if (S === el && measure()) draw(); }).observe(el.area);
  }

  /** The size of the chart now. The middle stays in the middle. Returns whether it changed. */
  function measure() {
    const w = S.area.clientWidth, ht = S.area.clientHeight;
    if (!w || !ht || (w === S.w && ht === S.h)) return false; // (not shown now)
    if (S.w) { S.ox += (w - S.w) / 2; S.oy += (ht - S.h) / 2; }
    S.w = w; S.h = ht;
    return true;
  }

  /** Who the chart is centred on: whoever was chosen, or the primary individual, as long as the current person is linked to them */
  function rootFor(app) {
    const t = app.tree, now = app.current;
    for (const id of [S.centre, t.meta.homePerson]) {
      if (!id || !t.person(id)) continue;
      if (!S.linked || S.linked.edits !== t.edits || !S.linked.has(id)) { S.linked = connected(t, id); S.linked.edits = t.edits; }
      if (S.linked.has(now)) return id;
    }
    S.linked = connected(t, now); S.linked.edits = t.edits;
    return now;
  }

  function render(app, el) {
    const t = app.tree, st = app.viewState.tree || (app.viewState.tree = {});
    if (S && S.t !== t) { stop(); S = charts.get(t) || null; }
    const fresh = !S;
    if (!Object.hasOwn(SHOW, st.show)) st.show = 'all';
    if (fresh) build(app);
    const wasRoot = S.lay && S.lay.root, wasOn = S.on;
    S.on = app.current;
    const rootId = rootFor(app), key = [t.edits, FT.Prefs.edits, rootId, st.show].join('|');
    if (S.key !== key) {
      const old = S.lay;
      S.key = key;
      S.lay = layout(t, rootId, st.show);
      S.labels = new Map(); S.surnames = null; S.hover = S.close = null; clearTimeout(S.soon);
      tip(null);
      const zero = [...S.lay.nodes.values()].filter(n => n.zone === MIDDLE && n.gen === 0 && (n.tier === 'root' || n.tier === 'blood'));
      const fam = t.primaryParents(rootId);
      S.siblings = zero.filter(n => n.id !== rootId && fam && fam.family.children.includes(n.id)).length;
      S.births = births(t);
      // After a change, whoever was being looked at stays in the same place on the screen
      const stay = old && [app.current, rootId].find(id => old.nodes.has(id) && S.lay.nodes.has(id));
      if (stay) { const a = old.nodes.get(stay), b = S.lay.nodes.get(stay); S.ox += S.k * (a.x - b.x); S.oy += S.k * (a.y - b.y); }
    }
    S.lit = path(t, S.lay, app.current);
    drawHead(st);
    drawWho();
    drawKey();
    el.appendChild(S.host);
    measure();
    if (fresh || !S.placed) { S.placed = !!S.w; start(); }
    else if (wasRoot !== rootId) goTo(rootId);
    else if (wasOn !== app.current && !S.inside) goTo(app.current);
    draw();
  }

  /** The first and last birth years in each generation, and the one in the middle */
  function births(t) {
    const out = new Map();
    for (const n of S.lay.nodes.values()) {
      const b = t.birth(t.person(n.id)), y = b && year(b.date);
      if (y) { if (!out.has(n.gen)) out.set(n.gen, []); out.get(n.gen).push(y); }
    }
    for (const [g, ys] of out) { ys.sort((a, b) => a - b); out.set(g, { lo: ys[0], hi: ys[ys.length - 1], mid: ys[ys.length >> 1] }); }
    return out;
  }

  /** Do something that draws the page again, and keep the keyboard where it was */
  function keeping(fn) {
    const was = document.activeElement;
    S.inside = true;
    try { fn(); } finally { S.inside = false; }
    if (S.host.isConnected) (was && was !== document.body && was.isConnected ? was : S.canvas).focus({ preventScroll: true });
  }
  function select(id) { if (id !== S.app.current) keeping(() => S.app.go(id)); }
  function centreOn(id) { S.centre = id === S.t.meta.homePerson ? null : id; if (id !== S.app.current) keeping(() => S.app.go(id)); else keeping(() => S.app.render()); }
  function setShow(show) { S.app.viewState.tree.show = show; S.app.saveViewState(); keeping(() => S.app.render()); }

  function drawHead(st) {
    const { t, lay, app } = S, home = t.meta.homePerson, gens = new Set([...lay.nodes.values()].map(n => n.gen)).size, n = lay.nodes.size;
    clear(S.head).append(
      h('h1', { title: 'Tree of ' + nameText(t, lay.root) }, 'Tree of ', nameText(t, lay.root), lay.root === home ? h('span.home-star', { title: 'Primary individual' }, ' ★') : null),
      h('span.muted', `${n} ${n === 1 ? 'person' : 'people'} · ${gens} ${gens === 1 ? 'generation' : 'generations'}`),
      h('div.tree-folds', S.folds('options', 'Show', st.show !== 'all'), S.folds('key', 'Key')),
      h('div.tools.tree-pop.options',
        home && t.person(home) && lay.root !== home ? h('button.btn.small', { title: 'Centre the tree on the primary individual', onclick: () => centreOn(home) }, 'Back to ★ ' + nameText(t, home)) : '',
        h('span.muted', 'Show'),
        Object.entries(SHOW).map(([k, label]) => h('button.btn.small' + (st.show === k ? '.primary' : ''), { 'aria-pressed': String(st.show === k), onclick: () => setShow(k) }, label))));
    S.app = app;
  }

  /** The selected person, how they are related to the one in the middle, and what can be done */
  function drawWho() {
    const { t, lay, app } = S, p = t.person(app.current), here = lay.nodes.has(p.id), centre = h('button.btn.small', { onclick: () => centreOn(p.id) }, 'Centre on this person');
    const rel = here ? relation(p.id) : 'Not shown, because only ' + SHOW[lay.show].toLowerCase() + ' are shown';
    clear(S.who).append(h('div', h('b', SEX_MARK[p.sex] ? h('span.sexmark.' + p.sex, SEX_MARK[p.sex] + ' ') : null, nameText(t, p), FT.UI.numberMark(p)), ' ', h('span.years', t.lifespan(p))),
      rel ? h('div.muted', rel) : '');
    if (p.id !== lay.root) S.who.append(h('div.tree-do', centre, here ? null : h('button.btn.small', { onclick: () => setShow('all') }, 'Show everyone')));
  }

  function drawKey() {
    const { t, lay } = S, nodes = [...lay.nodes.values()], fams = lay.families;
    const svg = (html) => h('span.tree-sign', { 'aria-hidden': 'true', html: `<svg width="28" height="12">${html}</svg>` });
    const dot = (x, r, color) => `<circle cx="${x}" cy="6" r="${r}" style="fill:${color}"/>`, c = colors();
    const parent = (zone) => { const n = nodes.find(x => x.zone === zone && x.tier === 'direct' && x.gen === 1); return n && t.person(n.id); };
    const dad = parent(LEFT), mum = parent(RIGHT), alike = dad && mum && dad.sex === mum.sex;
    const side = (p) => (p ? (alike ? shortName(t, p.id) : t.parentLabel(p)) + '’s side' : '');
    S.sides = { [LEFT]: side(dad), [RIGHT]: side(mum) };
    const item = (sign, text) => h('span', svg(sign), text);
    clear(S.legend).append(...[
      dad && item(dot(8, 5, c.dot[LEFT]) + dot(21, 3.5, c.dot[LEFT]), S.sides[LEFT]),
      mum && item(dot(8, 5, c.dot[RIGHT]) + dot(21, 3.5, c.dot[RIGHT]), S.sides[RIGHT]),
      (dad || mum) && h('span', 'Large dot: direct ancestor'),
      nodes.some(n => n.tier === 'other') && item(`<circle cx="14" cy="6" r="3.5" style="fill:none;stroke:currentColor;stroke-width:1.5"/>`, 'Related by marriage'),
      fams.some(f => f.notBirth.size) && item(`<path d="M1 6H27" style="stroke:currentColor;stroke-width:1.5;stroke-dasharray:5 3"/>`, 'Adopted, foster or step'),
      fams.some(f => f.loose.size) && item(`<path d="M1 10H14V2H27" style="fill:none;stroke:currentColor;stroke-width:1.5"/>`, 'Link to another part of the tree'),
    ].filter(Boolean));
  }

  // ---------- moving and zooming ----------
  const still = () => document.hidden || root.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function fitZoom() { const b = S.lay.box; return Math.min(1.5, (S.w - 32) / (b.x2 - b.x1), (S.h - HEAD - 32) / (b.y2 - b.y1)); }
  function fit() { moveTo(fitZoom(), S.lay.box); }
  /** Glide until the middle of this part of the chart is in the middle of the window */
  function moveTo(k, b, now) {
    stop();
    const to = [k, S.w / 2 - k * (b.x1 + b.x2) / 2, HEAD + (S.h - HEAD) / 2 - k * (b.y1 + b.y2) / 2], from = [S.k, S.ox, S.oy], set = (e) => { [S.k, S.ox, S.oy] = from.map((v, i) => v + (to[i] - v) * e); };
    if (now || still()) { set(1); draw(); return; }
    const me = S, t0 = performance.now(), step = (time) => {
      if (S !== me) return;
      const u = Math.min(1, Math.max(0, (time - t0) / 400));
      set(1 - Math.pow(1 - u, 3));
      draw();
      me.gliding = u < 1 ? requestAnimationFrame(step) : 0;
    };
    me.gliding = requestAnimationFrame(step);
  }
  function stop() { if (S.gliding) cancelAnimationFrame(S.gliding); S.gliding = 0; }
  const boxOf = (n) => ({ x1: Math.min(n.x, n.x + n.dir * TEXT), x2: Math.max(n.x, n.x + n.dir * TEXT), y1: n.y, y2: n.y });
  function goTo(id, now) { const n = S.lay.nodes.get(id); if (n && S.w) moveTo(Math.max(S.k, 1), boxOf(n), now); }
  /** At first: all of it if the names can be read, or else the current person */
  function start() { if (!S.w) return; const k = fitZoom(); if (k >= 0.7 || !S.lay.nodes.has(S.app.current)) moveTo(k, S.lay.box, true); else { S.k = 1; goTo(S.app.current, true); } }
  function zoom(by, x = S.w / 2, y = HEAD + (S.h - HEAD) / 2) {
    stop();
    const k = Math.max(Math.min(fitZoom(), READ) * 0.8, Math.min(MOST, S.k * by));
    S.ox = x - (x - S.ox) * k / S.k; S.oy = y - (y - S.oy) * k / S.k; S.k = k;
    draw();
  }
  /** Move just enough for someone to be seen */
  function reveal(n) {
    const b = boxOf(n), pad = 24, x1 = S.ox + S.k * b.x1, x2 = S.ox + S.k * b.x2, y = S.oy + S.k * n.y;
    stop();
    S.ox += x1 < pad ? pad - x1 : x2 > S.w - pad ? S.w - pad - x2 : 0;
    S.oy += y < HEAD + pad ? HEAD + pad - y : y > S.h - pad ? S.h - pad - y : 0;
  }

  // ---------- names ----------
  const fontOf = (n) => (n.tier === 'root' || n.tier === 'direct' ? '600 ' : '') + '12px ' + FONT;
  /** What is written beside a dot: the name, and the dates with the person's number under it. A long name is shortened to fit: middle names
   * become initials, then nicknames and initials are left out, and last of all the end */
  function label(n) {
    let l = S.labels.get(n.id);
    if (l) return l;
    const { t, pen } = S, p = t.person(n.id), full = nameText(t, p), alert = FT.Alerts.of(t, p.id).length > 0;
    const after = (t.meta.homePerson === p.id ? ' ★' : '') + (alert ? ' ⚠\uFE0E' : '');
    pen.font = fontOf(n);
    const room = TEXT - 16 - pen.measureText(after).width, fits = (s) => pen.measureText(s).width <= room;
    let text = full;
    if (!fits(text)) {
      const words = full.split(' ');
      for (let i = words.length - 2; i > 0 && !fits(words.join(' ')); i--) if (/^\p{Lu}[\p{L}’'-]{2,}$/u.test(words[i]) && !FT.isCjk(words[i])) words[i] = words[i][0] + '.';
      text = words.join(' ');
      for (let i = words.length - 2; i > 0 && !fits(text); i--) if (/^[“"(‘'].*[”")’']$/u.test(words[i]) || (i > 1 && /^\p{Lu}\.$/u.test(words[i]))) { words.splice(i, 1); text = words.join(' '); }
      if (!fits(text)) { const letters = Array.from(text); while (letters.length > 1 && !fits(letters.join('') + '…')) letters.pop(); text = letters.join('').trim() + '…'; }
    }
    l = { text: text + after, years: t.lifespan(p), under: (t.lifespan(p) + numberText(p)).trim(), full, short: text !== full, alert };
    l.width = Math.max(pen.measureText(l.text).width, 1);
    pen.font = '10px ' + FONT;
    l.width = Math.max(l.width, pen.measureText(l.under).width);
    S.labels.set(n.id, l);
    return l;
  }

  // ---------- drawing ----------
  function draw() {
    if (!S || !S.w || !S.lay || !S.host.isConnected) return;
    const { canvas, pen, lay, t, k, ox, oy, w } = S, c = colors(), ht = S.h, dpr = (root.devicePixelRatio || 1) * (S.paper ? 2 : 1);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(ht * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(ht * dpr); }
    pen.setTransform(dpr, 0, 0, dpr, 0, 0);
    pen.direction = 'ltr';
    pen.fillStyle = c.bg;
    pen.fillRect(0, 0, w, ht);
    pen.setTransform(dpr * k, 0, 0, dpr * k, dpr * ox, dpr * oy);
    const names = k >= READ, y0 = (HEAD - oy) / k - ROW, y1 = (ht - oy) / k + ROW, x0 = -ox / k - TEXT, x1 = (w - ox) / k + TEXT, lit = S.lit;

    pen.lineJoin = 'round';
    for (const direct of [false, true]) for (const f of lay.families) {
      if ((f.tier === 'direct') !== direct) continue;
      const seen = Math.max(f.hi, f.join ? f.join.hi : f.hi) >= y0 && Math.min(f.lo, f.join ? f.join.lo : f.lo) <= y1;
      if (!seen && !f.loose.size) continue;
      // Only the line of direct ancestors is bold, not their brothers and sisters
      const all = [...f.parents, ...f.children], main = direct ? all.filter(x => ['root', 'direct'].includes(lay.nodes.get(x).tier)) : [];
      family(f, all.filter(x => !main.includes(x)), 1.3, f.tier === 'other' ? c.other : c.thin[f.side], names, seen);
      if (main.length) family(f, main, 2.2, c.dot[f.side], names, seen);
    }
    for (const [fid, who] of lit) { const f = lay.families.find(x => x.id === fid); if (f) family(f, [...f.parents, ...f.children].filter(x => who.has(x)), 3.4, c.lit, names, true, true); }

    pen.textBaseline = 'alphabetic';
    const now = S.app.current;
    const person = (n) => {
      if (n.y < y0 || n.y > y1 || n.x < x0 || n.x > x1) return;
      const big = n.tier === 'root' ? 7.5 : n.tier === 'direct' ? 5 : n.tier === 'blood' ? 3.8 : 3.4;
      const r = Math.max(big, (n.tier === 'root' ? 6 : n.tier === 'direct' ? 2.6 : 1.7) / k), chosen = n.id === now;
      if (chosen && names) { // a box around the selected person
        const l = label(n), wide = Math.max(l.width, 40) + 22;
        pen.fillStyle = c.panel; pen.strokeStyle = c.lit; pen.lineWidth = Math.max(1.6, 1.2 / k);
        pen.beginPath(); pen.roundRect(n.dir > 0 ? n.x - 11 : n.x + 11 - wide - 8, n.y - ROW / 2 + 1, wide + 8, ROW - 2, 6); pen.fill(); pen.stroke();
      }
      pen.beginPath(); pen.arc(n.x, n.y, r, 0, 7);
      if (n.tier === 'other') { pen.fillStyle = chosen && names ? c.panel : c.bg; pen.fill(); pen.lineWidth = Math.max(1.4, 0.8 / k); pen.strokeStyle = chosen && names ? c.headSoft : c.muted; pen.stroke(); }
      else { pen.fillStyle = c.dot[n.side] === c.ink && chosen && names ? c.headInk : c.dot[n.side]; pen.fill(); }
      if (n.id === S.hover || (chosen && !names)) { pen.beginPath(); pen.arc(n.x, n.y, r + 3 / Math.min(1, k), 0, 7); pen.lineWidth = Math.max(1.6, 1.6 / k); pen.strokeStyle = chosen ? c.lit : c.ink; pen.stroke(); }
      if (!names) return;
      const l = label(n), x = n.x + n.dir * 11, own = chosen ? [c.headInk, c.headSoft] : [c.ink, c.muted];
      pen.textAlign = n.dir > 0 ? 'left' : 'right';
      const write = (text, y, font, color) => { pen.font = font; if (!chosen) { pen.strokeStyle = c.bg; pen.lineWidth = 3; pen.strokeText(text, x, y); } pen.fillStyle = color; pen.fillText(text, x, y); };
      write(l.text, n.y + (l.under ? -1 : 4), fontOf(n), n.tier === 'other' ? own[1] : own[0]);
      if (l.under) write(l.under, n.y + 10.5, '10px ' + FONT, own[1]);
    };
    for (const n of lay.nodes.values()) person(n);
    pen.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!names) surnames(c);
    if (S.close && !S.paper) { // everything else fades, and the close family is drawn again on top
      pen.globalAlpha = 0.75; pen.fillStyle = c.bg; pen.fillRect(0, 0, w, ht); pen.globalAlpha = 1;
      pen.setTransform(dpr * k, 0, 0, dpr * k, dpr * ox, dpr * oy);
      for (const [f, who] of S.close.families) family(f, who, 2.2, f.tier === 'other' ? c.muted : c.dot[f.side], names, true);
      pen.textBaseline = 'alphabetic';
      for (const id of S.close.people) person(lay.nodes.get(id));
      pen.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    heads(c);
    S.drawn = { k, ox, oy, names };
  }

  /** Someone's parents, partners and children, and the lines to them: { people: Set, families: [[family, the people in it]] } */
  function closeTo(id) {
    const people = new Set([id]), families = [];
    for (const f of S.lay.families) {
      const parent = f.parents.includes(id);
      if (!parent && !f.children.includes(id)) continue;
      const who = parent ? [...f.parents, ...f.children] : [...f.parents, id];
      for (const x of who) people.add(x);
      if (who.length > 1) families.push([f, who]);
    }
    return { people, families };
  }
  /** Bring out the close family of whoever is pointed at (or null), after a moment, so that the chart doesn't flash as the mouse passes over it */
  function bringOut(id, now) {
    const me = S;
    clearTimeout(me.soon);
    if (me.close && me.close.id === id) return;
    if (!id) { if (me.close) { me.close = null; draw(); } return; }
    const show = () => { if (S !== me || !me.lay.nodes.has(id)) return; me.close = Object.assign(closeTo(id), { id }); draw(); };
    if (now || me.close) show(); else me.soon = setTimeout(show, 250);
  }

  /** The lines of a family, or of some people in it. Where one crosses another family's upright line it has a gap, so that they don't seem to join. lit: the way from the selected person to the middle */
  function family(f, people, width, color, names, seen, lit) {
    const { pen, lay, k } = S;
    pen.strokeStyle = color;
    pen.lineWidth = Math.max(width, (width > 2 ? 1.6 : 0.7) / k);
    pen.lineJoin = 'miter';
    /** A level line from a to x, with a gap at each of these places */
    const level = (a, x, y, gaps) => {
      const s = Math.sign(x - a) || 1, cut = names ? gaps.filter(g => (g - a) * s > 4 && (x - g) * s > 4) : [];
      pen.moveTo(a, y);
      for (const g of s > 0 ? cut : cut.slice().reverse()) { pen.lineTo(g - s * 4, y); pen.moveTo(g + s * 4, y); }
      pen.lineTo(x, y);
    };
    const lines = (ids, dash) => {
      if (!ids.length) return;
      pen.setLineDash(dash);
      pen.beginPath();
      for (const id of ids) {
        const n = lay.nodes.get(id), outer = (trunk(f, n) - n.x) * n.dir > 0; // on the side of the name, or of the dot
        const a = outer ? n.x + n.dir * (names ? Math.min(label(n).width + 17, TEXT + 4) : 0) : n.x - n.dir * 7, y = n.y + (f.ports.get(id) || 0), x = trunk(f, n);
        level(a, x, y, f.gaps.get(id) || []);
        const link = f.links.get(id);
        if (link) { pen.lineTo(x, link.level); level(x, link.to.x, link.level, link.gaps); }
        pen.lineTo(link ? link.to.x : x, f.hub);
      }
      pen.stroke();
    };
    const ids = seen ? people : people.filter(x => f.loose.has(x));
    const apart = f.home && !lit ? [LEFT, RIGHT] : [], other = ids.filter(x => !f.parents.includes(x) || !apart.includes(lay.nodes.get(x).zone));
    lines(other.filter(x => !f.notBirth.has(x)), []);
    lines(other.filter(x => f.notBirth.has(x)), [5, 4]);
    for (const side of apart) { pen.strokeStyle = S.colors.dot[side]; lines(f.parents.filter(x => ids.includes(x) && lay.nodes.get(x).zone === side), []); } // the line between the parents has the colours of both
    pen.setLineDash([]);
    // The level line of a family on two sides of the chart
    if (f.join && seen && people.some(x => lay.nodes.get(x).zone === MIDDLE) && people.some(x => lay.nodes.get(x).zone !== MIDDLE)) {
      const [a, b] = [f.x, f.join.x].sort((p, q) => p - q);
      pen.beginPath(); level(a, b, f.hub, f.join.gaps); pen.stroke();
    }
    // A small knot where a parent joins, so that lines that only cross aren't taken for joins
    if (names && seen) { pen.fillStyle = pen.strokeStyle; pen.beginPath(); for (const id of f.parents) if (people.includes(id) ) { const link = f.links.get(id), y = link ? link.level : lay.nodes.get(id).y + (f.ports.get(id) || 0), x = link ? link.to.x : trunk(f, lay.nodes.get(id)); pen.moveTo(x + 2.4, y); pen.arc(x, y, 2.4, 0, 7); } pen.fill(); }
    pen.lineJoin = 'round'; // for the names
  }

  /** Zoomed out, the names of the main families instead of everyone's */
  function surnames(c) {
    const { pen, lay, t, k, ox, oy, w } = S, used = [], halfway = (n) => n.x + n.dir * TEXT / 2;
    if (!S.surnames) {
      const groups = new Map();
      for (const n of lay.nodes.values()) {
        const s = n.tier !== 'other' && t.primaryName(t.person(n.id)).surname;
        if (s) { const key = s + '|' + n.side; if (!groups.has(key)) groups.set(key, { text: FT.UI.surnameText(s), all: [] }); groups.get(key).all.push(n); }
      }
      S.surnames = [...groups.values()].filter(g => g.all.length > 1).map(({ text, all }) => {
        const mx = all.reduce((s, n) => s + halfway(n), 0) / all.length, my = all.reduce((s, n) => s + n.y, 0) / all.length, far = (n) => Math.hypot(halfway(n) - mx, (n.y - my) * 2);
        return { text, n: all.length, at: all.reduce((b, n) => (far(n) < far(b) ? n : b)), direct: all.some(n => n.tier === 'direct' || n.tier === 'root') };
      }).sort((a, b) => b.direct - a.direct || b.n - a.n);
    }
    pen.textAlign = 'center'; pen.textBaseline = 'middle'; pen.lineJoin = 'round';
    const put = (text, x, y, size, weight) => {
      pen.font = weight + ' ' + size + 'px ' + FONT;
      const half = pen.measureText(text).width / 2 + 5;
      for (const dy of [0, -size * 1.3, size * 1.3, -size * 2.5, size * 2.5]) {
        const b = [x - half, y + dy - size * 0.75, x + half, y + dy + size * 0.75];
        if (b[1] < HEAD + 2 || b[0] < 0 || b[2] > w || b[3] > S.h || used.some(u => b[0] < u[2] && b[2] > u[0] && b[1] < u[3] && b[3] > u[1])) continue;
        used.push(b);
        pen.strokeStyle = c.bg; pen.lineWidth = 5; pen.strokeText(text, x, y + dy);
        pen.fillStyle = c.ink; pen.fillText(text, x, y + dy);
        return;
      }
    };
    const main = [...new Set([S.app.current, lay.root])].map(id => lay.nodes.get(id)).filter(Boolean);
    for (const n of main) { const x = ox + k * n.x, y = oy + k * n.y; used.push([x - 11, y - 8, x + 11, y + 11]); } // keep their dots in sight
    for (const { id } of main) { const n = lay.nodes.get(id); put(id === lay.root ? shortName(t, id) : nameText(t, id), ox + k * n.x, oy + k * n.y - 19, 14, 700); }
    for (const s of S.surnames) put(s.text, ox + k * halfway(s.at), oy + k * s.at.y, Math.min(17, 11.5 + s.n / 8), s.n > 9 ? 600 : 400);
  }

  /** The strip along the top that says which generation each column is */
  function heads(c) {
    const { pen, lay, k, ox, w } = S;
    pen.fillStyle = c.panel; pen.fillRect(0, 0, w, HEAD);
    pen.fillStyle = c.line; pen.fillRect(0, HEAD - 1, w, 1);
    pen.textAlign = 'center'; pen.textBaseline = 'alphabetic';
    const wide = k * (TEXT + 30);
    let last = -Infinity;
    for (const col of lay.columns.slice().sort((a, b) => a.x + a.dir * TEXT / 2 - b.x - b.dir * TEXT / 2)) {
      const x = ox + k * (col.x + col.dir * TEXT / 2), b = S.births.get(col.gen);
      if (x < -wide || x > w + wide) continue;
      if (wide >= 120) {
        pen.font = '600 13px ' + FONT; pen.fillStyle = c.headInk;
        let text = generation(col.zone, col.gen);
        if (pen.measureText(text).width > wide - 8) { const l = Array.from(text); while (l.length > 1 && pen.measureText(l.join('') + '…').width > wide - 8) l.pop(); text = l.join('') + '…'; }
        pen.fillText(text, x, 18);
        pen.font = '12px ' + FONT; pen.fillStyle = c.headSoft;
        const [from, to] = b ? [yearText(b.lo), yearText(b.hi)] : [];
        text = !b ? 'no birth dates' : from === to ? 'born ' + from : 'born ' + from + '–' + to;
        pen.fillText(text, x, 34);
      } else if (b) {
        pen.font = '12px ' + FONT; pen.fillStyle = c.headSoft;
        const text = 'c. ' + yearText(b.mid), half = pen.measureText(text).width / 2 + 5;
        if (x - half > last) { pen.fillText(text, x, 34); last = x + half; }
      }
    }
    if (wide < 120) {
      pen.font = '600 13px ' + FONT;
      const at = [];
      for (const zone of [MIDDLE, LEFT, RIGHT]) {
        const cols = lay.columns.filter(x => x.zone === zone);
        if (!cols.length) continue;
        const first = lay.nodes.get(lay.root);
        const text = zone === MIDDLE ? shortName(S.t, lay.root) : S.sides[zone];
        const half = pen.measureText(text).width / 2 + 8, mid = zone === MIDDLE ? first.x + TEXT / 2 : cols.reduce((s, x) => s + x.x + x.dir * TEXT / 2, 0) / cols.length;
        const x = Math.max(half, Math.min(w - half, ox + k * mid));
        if (!text || at.some(([a, b]) => x - half < b && x + half > a)) continue;
        at.push([x - half, x + half]);
        pen.fillStyle = c.headInk; pen.fillText(text, x, 17);
      }
    }
  }

  // ---------- pointing, dragging and keys ----------
  /** Whoever is at this place on the chart */
  function at(x, y, rough) {
    const { lay, k, ox, oy } = S;
    if (y <= HEAD) return null;
    let best = null, near = rough ? 24 : 12;
    for (const n of lay.nodes.values()) {
      const sx = ox + k * n.x, sy = oy + k * n.y;
      if (Math.abs(sy - y) > Math.max(near, k * ROW)) continue;
      let d = Math.hypot(sx - x, sy - y);
      if (k >= READ) { const e = sx + n.dir * k * (label(n).width + 14); if (x >= Math.min(sx, e) - 4 && x <= Math.max(sx, e) + 4 && Math.abs(sy - y) <= k * ROW / 2) d = Math.min(d, Math.abs(sy - y) / 4); }
      if (d < near) { near = d; best = n; }
    }
    return best;
  }

  function tip(n, x, y) {
    if (!n) { S.tip.style.display = 'none'; return; }
    const { t } = S, l = label(n), rel = relation(n.id), probs = FT.Alerts.of(t, n.id);
    clear(S.tip).append(h('b', l.full + numberText(t.person(n.id))), ...[l.years, rel, ...probs.map(p => '⚠\uFE0E ' + p.text)].filter(Boolean).map(s => h('div', s)));
    S.tip.style.display = 'block';
    // Beside the mouse, where it covers the fewest of their close family
    const { offsetWidth: tw, offsetHeight: th } = S.tip, { k, ox, oy } = S;
    if (!S.around || S.around.id !== n.id || S.around.lay !== S.lay) S.around = { id: n.id, lay: S.lay, people: [...closeTo(n.id).people].map(id => S.lay.nodes.get(id)) };
    const boxes = S.around.people.map(m => { const e = m.x + m.dir * (label(m).width + 14); return [ox + k * Math.min(m.x, e), oy + k * (m.y - ROW / 2), ox + k * Math.max(m.x, e), oy + k * (m.y + ROW / 2)]; });
    let best = null, least = Infinity;
    const row = oy + k * n.y, apart = k * ROW / 2 + 5; // not over their own name either
    for (const top of [Math.max(y + 18, row + apart), Math.min(y - 10, row - apart) - th]) for (const left of [x + 14, x - tw - 14]) {
      const l0 = Math.max(4, Math.min(left, S.w - tw - 6)), t0 = Math.max(4, Math.min(top, S.h - th - 4));
      const over = x >= l0 && x <= l0 + tw && y >= t0 && y <= t0 + th; // never under the mouse
      const hides = boxes.filter(o => o[0] < l0 + tw && o[2] > l0 && o[1] < t0 + th && o[3] > t0).length + (over ? 1000 : 0);
      if (hides < least) { least = hides; best = [l0, t0]; }
    }
    S.tip.style.left = best[0] + 'px';
    S.tip.style.top = best[1] + 'px';
  }

  function listen(cv) {
    const pointers = new Map();
    let moved = 0, pinch = 0, last = { id: null, time: 0 };
    const over = (n) => { const id = n ? n.id : null; if (id !== S.hover) { S.hover = id; cv.classList.toggle('over', !!n); draw(); } };
    cv.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      stop();
      cv.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, [e.offsetX, e.offsetY]);
      // With another tree open, a name can be dragged to it with the mouse (see opentrees.js). Anywhere else moves the chart
      const n = e.pointerType === 'mouse' && FT.Trees.list.length > 1 && at(e.offsetX, e.offsetY);
      if (n) cv.dataset.drag = n.id; else delete cv.dataset.drag;
      if (pointers.size === 1) moved = 0;
      pinch = 0;
    });
    cv.addEventListener('pointermove', (e) => {
      const was = pointers.get(e.pointerId), x = e.offsetX, y = e.offsetY;
      if (!was) { const n = at(x, y); over(n); bringOut(n && n.id); tip(n, x, y); return; }
      if (pointers.size === 1) {
        if (moved <= 4) moved += Math.hypot(x - was[0], y - was[1]);
        if (moved > 4 && cv.dataset.drag) tip(null);
        else if (moved > 4) { S.ox += x - was[0]; S.oy += y - was[1]; cv.classList.add('drag'); tip(null); bringOut(null); draw(); }
        pointers.set(e.pointerId, [x, y]);
        return;
      }
      pointers.set(e.pointerId, [x, y]);
      moved = 99;
      const [a, b] = [...pointers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch) zoom(d / pinch, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      pinch = d;
    });
    const up = (e) => { pointers.delete(e.pointerId); pinch = 0; cv.classList.remove('drag'); };
    cv.addEventListener('pointerup', (e) => {
      const had = pointers.has(e.pointerId);
      up(e);
      if (!had || moved > 4) return;
      const n = at(e.offsetX, e.offsetY, e.pointerType !== 'mouse'), time = performance.now();
      tip(null);
      if (n && last.id === n.id && time - last.time < 450) { last = { id: null, time: 0 }; centreOn(n.id); return; } // twice: centre on them
      last = { id: n ? n.id : null, time };
      if (n) select(n.id);
    });
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('pointerleave', () => { if (!pointers.size) { over(null); bringOut(null); tip(null); } });
    cv.addEventListener('blur', () => bringOut(null));
    cv.addEventListener('wheel', (e) => {
      e.preventDefault();
      tip(null);
      zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016) * (e.deltaMode ? 16 : 1)), e.offsetX, e.offsetY);
    }, { passive: false });
    cv.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      tip(null);
      const byKey = e.button !== 2, n = byKey ? S.lay.nodes.get(S.hover || S.app.current) : at(e.offsetX, e.offsetY);
      if (!n) return;
      const r = cv.getBoundingClientRect();
      const first = n.id === S.lay.root ? [] : [{ label: 'Centre tree on this person', action: () => centreOn(n.id) }, '-'];
      FT.UI.personMenu(S.app, n.id, byKey ? r.left + S.ox + S.k * n.x : e.clientX, byKey ? r.top + S.oy + S.k * n.y : e.clientY, first);
    });
    cv.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      const now = S.lay.nodes.get(S.hover) || S.lay.nodes.get(S.app.current) || S.lay.nodes.get(S.lay.root);
      const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (arrow) {
        const n = next(now, arrow) || now;
        reveal(n); tip(null);
        S.hover = n.id;
        bringOut(n.id, true);
        S.said.textContent = [label(n).full, label(n).years, relation(n.id)].filter(Boolean).join(', ');
        draw();
      } else if (e.key === 'Enter' || e.key === ' ') { bringOut(null); select(now.id); }
      else if (e.key === '+' || e.key === '=') zoom(1.4);
      else if (e.key === '-') zoom(1 / 1.4);
      else if (e.key === '0') fit();
      else return;
      e.preventDefault();
    });
  }
  /** The nearest person in a direction, preferring those straight ahead */
  function next(from, [dx, dy]) {
    let best = null, least = Infinity;
    const mid = (n) => n.x + n.dir * TEXT / 2;
    for (const n of S.lay.nodes.values()) {
      const x = mid(n) - mid(from), y = n.y - from.y, ahead = x * dx + y * dy, aside = Math.abs(dx ? y : x);
      if (n === from || ahead < 1) continue;
      const d = ahead + aside * (dx ? 1.5 : 4);
      if (d < least) { least = d; best = n; }
    }
    return best;
  }

  // On paper: what is on the screen, with a white background, and finer
  for (const [event, paper] of [['beforeprint', true], ['afterprint', false]]) root.addEventListener(event, () => { if (S && S.host.isConnected) { S.paper = paper; draw(); } });

  FT.Views.tree = { label: 'Tree', icon: '⛶', render,
    /** Show the current person, even if they were selected already */
    reveal() { if (S && S.host.isConnected) goTo(S.app.current); },
    /** For the tests: where someone is in the window, and the chart as it is now */
    look: (id) => { const n = S.lay.nodes.get(id), r = S.canvas.getBoundingClientRect(); return { x: n && r.left + S.ox + S.k * n.x, y: n && r.top + S.oy + S.k * n.y, zoom: S.k, root: S.lay.root, people: S.lay.nodes.size, hover: S.hover, close: S.close ? [...S.close.people] : null }; } };
})(window);
