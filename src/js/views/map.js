/* views/map.js — the Map view: where everyone was, or one person's life in order, with a list of who was at each place.
 * The map itself is in placemap.js, and who was where in whereabouts.js. Looking at it never changes the tree. */
(function (root) {
  'use strict';
  const FT = root.FT;
  const { h, clear, act, nameText, personLink } = FT.UI;
  const { Whereabouts, PlaceMap, Dates } = FT;
  const plural = (n, one, many) => n.toLocaleString() + ' ' + (n === 1 ? one : many || one + 's');
  const people = (n) => plural(n, 'person', 'people');

  let S = null; // the view of the open tree
  const maps = new WeakMap(); // and of the others that are open: kept, so that each looks the same when coming back to it

  function build(app) {
    const el = (S = { t: app.tree, app, key: '', place: null, group: null, spots: [], missing: [], shown: [], fitted: '' });
    maps.set(el.t, el);
    el.map = PlaceMap.create({
      label: 'Map. Use the arrow keys to move, plus and minus to zoom, and 0 to show everything. The places are also in the list beside it.',
      over: paint, onFit: fit, boxes: () => group().map(g => [g.x - g.r, g.y - g.r, g.x + g.r, g.y + g.r]),
      onClick: (x, y) => { const g = at(x, y); if (g) open(g); },
      onHover: (x, y) => { const g = x === null ? null : at(x, y); el.map.el.classList.toggle('over', !!g); tip(g); },
    });
    el.tip = h('div.tree-tip');
    el.map.el.append(el.tip);
    el.head = h('div.view-head.tree-head');
    el.side = h('div.map-side');
    el.legend = h('div.tree-key.tree-pop.key');
    // The filters stay as they are while the rest is drawn again, so that typing isn't interrupted
    let typing = 0;
    const change = (values) => { if (S !== el) return; Object.assign(el.st.filter, values); app.saveViewState(); update(); };
    const year = (name, label) => h('input.yr', { type: 'number', placeholder: name, 'aria-label': label, oninput: () => { clearTimeout(typing); typing = setTimeout(() => change({ from: el.from.value, to: el.to.value }), 400); } });
    el.type = h('select', { 'aria-label': 'Event type', onchange: (e) => change({ type: e.target.value }) });
    el.from = year('from', 'From year');
    el.to = year('to', 'To year');
    el.clear = h('button.btn.small', { onclick: () => { clearTimeout(typing); el.st.filter = {}; app.saveViewState(); update(); el.type.focus(); } }, 'Clear filters');
    el.filters = h('div.nl-filters.map-filters', el.type, h('span.muted', 'Years'), el.from, h('span.muted', '–'), el.to, el.clear);
    el.says = h('div.map-says');
    el.unsure = h('input', { type: 'checkbox', onchange: (e) => set('unsure', e.target.checked) });
    const unsure = h('label.map-unsure', { title: 'Positions that need checking, or where only the town or area was found' }, el.unsure, ' Show uncertain positions');
    el.host = h('div.tree', el.head, h('div.map-options.tree-pop.options', el.filters, unsure), h('div.map-cols', h('div.tree-area', el.map.el, el.says), el.side), el.legend);
    el.folds = FT.V.folds(el.host);
    el.map.ready.then((map) => { if (!map) el.says.textContent = 'The map is not available here.'; }, (e) => { console.error(e); el.says.textContent = 'The map could not be opened.'; });
  }

  function render(app, el) {
    const t = app.tree, st = app.viewState.map || (app.viewState.map = {});
    if (st.show !== 'one') st.show = 'all';
    if (typeof st.unsure !== 'boolean') st.unsure = true;
    if (!st.filter) st.filter = {};
    if (S && S.t !== t) S = maps.get(t) || null;
    if (!S) build(app);
    S.st = st;
    el.appendChild(S.host);
    update();
  }

  /** Work out who was where again if the tree, the person or the filters changed, and show it */
  function update() {
    const { app, t, st } = S;
    const who = st.show + '|' + (st.show === 'one' ? app.current : ''), f = st.filter, key = [who, t.edits, FT.Prefs.edits, f.type, f.from, f.to].join('|');
    if (S.key !== key) {
      if (S.who !== who) { S.place = S.group = S.before = null; S.fitted = ''; }
      else if (!S.map.touched()) S.fitted = ''; // after a change to the tree too
      S.key = key; S.who = who;
      S.saved = t.placePositions();
      const all = Whereabouts.everyone(t), shown = Whereabouts.only(st.show === 'one' ? Whereabouts.life(t, app.current) : all, f);
      S.all = Whereabouts.only(all, f).visits;
      S.visits = shown.visits; S.undated = shown.undated;
      S.types = [...new Set(all.map(v => FT.eventLabel(v.event)))];
      if (S.place && !S.all.some(v => v.place === S.place)) S.place = null;
    }
    drawFilters();
    refresh();
    lookUp();
  }

  /** Ask the place list about the places without a saved position. What is found is shown as it comes. */
  async function lookUp() {
    const mine = S, todo = () => [...new Set(mine.visits.filter(v => !v.own).map(v => v.place))].filter(p => !mine.saved.get(p).at.length && PlaceMap.found(p) === undefined);
    if (mine.looking || !todo().length) return;
    mine.looking = true;
    let ended = false;
    try {
      while (!ended && todo().length) await PlaceMap.lookUp(todo(), () => { ended = S !== mine || !mine.host.isConnected; if (!ended) refresh(); return !ended; });
    } catch (e) { console.error(e); mine.says.textContent = 'The place list could not be opened.'; } finally { mine.looking = false; }
    if (!ended) refresh();
  }

  /** Work out the spots again, and draw everything */
  function refresh() {
    const { st } = S, r = Whereabouts.spots(S.visits, S.saved, PlaceMap.found, st.unsure);
    S.spots = r.spots; S.missing = r.missing;
    S.waiting = new Set(r.missing.filter(v => PlaceMap.found(v.place) === undefined && !S.saved.get(v.place).at.length).map(v => v.place)).size;
    if (S.group) { S.group = S.group.filter(k => S.spots.some(s => s.key === k)); if (!S.group.length) S.group = null; }
    if (S.fitted !== S.who && S.spots.length && !S.map.touched()) fit(); // until it is moved, everything found so far stays in view
    if (!S.waiting && S.spots.length) S.fitted = S.who;
    drawHead(); drawSide(); drawKey();
    S.map.draw();
  }

  // ---------- on the map ----------
  function fit() {
    const sure = S.spots.filter(s => s.certain);
    S.map.look(sure.length && S.st.show === 'all' ? sure : S.spots, 60); // of everyone, those that may be wrong don't make it smaller
  }
  /** What is written in a circle: which events of one life, or how many people */
  const numbersOf = (g) => g.spots.flatMap(s => s.visits.map(v => v.n));
  const textOf = (g) => (S.st.show === 'one' ? Whereabouts.numbers(numbersOf(g), 3) : g.people.size > 1 ? String(g.people.size) : '');
  const radius = (g) => (S.st.show === 'one' ? Math.max(11, 4 + 2.1 * textOf(g).length) : 6 + Math.min(16, 2.4 * Math.log2(g.people.size || 1)));
  const spotsOf = (place) => S.spots.filter(s => s.places.has(place));

  const group = () => S.shown = Whereabouts.groups(S.spots, S.map.at, radius);

  function paint(pen, c) {
    const one = S.st.show === 'one';
    group();
    const chosen = new Set(S.place ? spotsOf(S.place) : []);
    if (one) { // from each place to the next
      const way = S.visits.map(v => S.spots.find(s => s.visits.includes(v))).filter((s, i, a) => s && s !== a[i - 1]);
      pen.strokeStyle = pen.fillStyle = c.accent; pen.lineWidth = 1.6;
      const world = S.map.at({ lat: 0, lon: 180 })[0] - S.map.at({ lat: 0, lon: -180 })[0], lines = [];
      for (const { from: a, to: b, back } of Whereabouts.trips(way.map(s => S.shown.find(g => g.spots.includes(s))))) {
        const by = Whereabouts.overEdge(a.spots[0].lon, b.spots[0].lon) ? -Math.sign(b.x - a.x) * world : 0;
        lines.push([a, { ...b, x: b.x + by }, back], ...(by ? [[{ ...a, x: a.x - by }, b, back]] : []));
      }
      for (const [a, b, back] of lines) {
        const d = Math.hypot(b.x - a.x, b.y - a.y);
        if (d < a.r + b.r + 1) continue;
        // Straight, or bent to one side if there is a trip the other way, which bends to the other side. (cx, cy): what it bends towards
        const bend = back ? Math.max(24, Math.min(110, d * 0.2)) / d : 0, cx = (a.x + b.x) / 2 - (b.y - a.y) * bend, cy = (a.y + b.y) / 2 + (b.x - a.x) * bend;
        const edge = (g, r) => { const l = Math.hypot(cx - g.x, cy - g.y); return [g.x + (cx - g.x) / l * r, g.y + (cy - g.y) / l * r]; };
        const [sx, sy] = edge(a, a.r), [ex, ey] = edge(b, b.r + 2), l = Math.hypot(b.x - cx, b.y - cy), ux = (b.x - cx) / l, uy = (b.y - cy) / l;
        pen.beginPath(); pen.moveTo(sx, sy); pen.quadraticCurveTo(cx, cy, ex, ey); pen.stroke();
        pen.beginPath(); pen.moveTo(ex, ey); pen.lineTo(ex - ux * 9 - uy * 4, ey - uy * 9 + ux * 4); pen.lineTo(ex - ux * 9 + uy * 4, ey - uy * 9 - ux * 4); pen.closePath(); pen.fill();
      }
    }
    pen.textAlign = 'center'; pen.textBaseline = 'middle';
    for (const g of S.shown.slice().reverse()) {
      const sure = g.spots.some(s => s.certain), on = g.spots.some(s => chosen.has(s)), dark = on || sure;
      pen.beginPath(); pen.arc(g.x, g.y, g.r, 0, 2 * Math.PI);
      pen.fillStyle = on ? c.warn : sure ? c.accent : c.panel;
      pen.fill();
      pen.lineWidth = 2; pen.strokeStyle = dark ? c.panel : c.accent;
      pen.setLineDash(dark ? [] : [3, 2]); pen.stroke(); pen.setLineDash([]);
      const text = textOf(g);
      if (!text) continue;
      pen.font = `600 ${text.length > 3 ? 10 : 11}px "Segoe UI", sans-serif`;
      pen.fillStyle = dark ? c.panel : c.ink;
      pen.fillText(text, g.x, g.y + 0.5);
    }
  }
  const at = (x, y) => S.shown.slice().reverse().find(g => Math.hypot(g.x - x, g.y - y) <= g.r + 3) || null;

  function tip(g) {
    S.tip.style.display = g ? 'block' : 'none';
    if (!g) return;
    const names = [...new Set(g.spots.flatMap(s => [...s.places]))];
    clear(S.tip).append(...names.slice(0, 5).map(n => h('p', n)), names.length > 5 ? h('p', `and ${names.length - 5} more`) : '', h('div', S.st.show === 'one' ? 'In order: ' + Whereabouts.numbers(numbersOf(g)) : people(g.people.size)));
    const box = S.map.el, x = g.x + g.r + 8, y = g.y - 10;
    S.tip.style.left = Math.max(4, x + S.tip.offsetWidth > box.clientWidth ? g.x - g.r - 8 - S.tip.offsetWidth : x) + 'px';
    S.tip.style.top = Math.max(4, Math.min(y, box.clientHeight - S.tip.offsetHeight - 4)) + 'px';
  }

  /** A click on a circle: who was there, or closer if it is several places */
  function open(g) {
    const places = [...new Set(g.spots.flatMap(s => [...s.places]))];
    tip(null);
    S.before = null;
    S.group = places.length > 1 ? g.spots.map(s => s.key) : null;
    S.place = places.length > 1 ? null : places[0];
    if (g.spots.length > 1) S.map.look(g.spots, 5);
    drawSide(); S.map.draw();
    S.side.scrollTop = 0;
  }
  function choose(place) {
    S.place = place;
    const spots = spotsOf(place), f = PlaceMap.found(place), town = S.saved.get(place).at.length || (f && !['area', 'near'].includes(f.sure));
    if (spots.length) {
      const from = S.map.view();
      S.map.reveal(spots, town ? 150 : 800); // km across: closer would seem too exact for the middle of an area
      S.before = { from, to: S.map.view() };
    }
    drawSide(); S.map.draw();
    S.side.scrollTop = 0;
    const back = S.side.querySelector('button');
    if (back) back.focus({ preventScroll: true });
  }

  /** Back from a place to the list, and to what the map showed before, unless it was moved since */
  function leave() {
    const { before, map } = S, now = map.view();
    S.place = S.before = null;
    if (before && ['x', 'y', 'k'].every(n => now[n] === before.to[n])) map.go(before.from);
  }

  // ---------- around it ----------
  function set(name, value) { S.st[name] = value; S.app.saveViewState(); S.app.render(); }

  function drawHead() {
    const { app, t, st } = S, me = app.current, one = st.show === 'one';
    const on = new Set(S.visits.map(v => v.place)).size - new Set(S.missing.map(v => v.place)).size;
    const title = one ? ['Life of ', nameText(t, me)] : ['Map of everyone'];
    const button = (key, label, title) => h('button.btn.small' + (st.show === key ? '.primary' : ''), { 'data-key': 'show-' + key, 'aria-pressed': String(st.show === key), title, onclick: () => set('show', key) }, label);
    keeping(S.head, () => clear(S.head).append(
      h('h1', { title: title.join('') }, title),
      h('span.muted', S.waiting ? `Looking up places… ${S.waiting} left` : `${plural(on, 'place')} on the map`),
      h('div.tools',
        S.folds('options', 'Filters', filtered() || !st.unsure), S.folds('key', 'Key'),
        h('span.muted.tree-word', 'Show'), button('all', 'Everyone'), button('one', nameText(t, me), 'The life of the selected person'))));
  }

  const filtered = () => { const f = S.st.filter; return !!(f.type || f.from || f.to); };
  function drawFilters() {
    const f = S.st.filter, types = [...new Set([...S.types, ...(f.type ? [f.type] : [])])].sort((a, b) => a.localeCompare(b));
    clear(S.type).append(h('option', { value: '' }, 'All events'), ...types.map(x => h('option', { value: x }, x)));
    S.type.value = f.type || '';
    for (const name of ['from', 'to']) if (S[name].value !== (f[name] || '')) S[name].value = f[name] || '';
    S.clear.hidden = !filtered();
    S.unsure.checked = S.st.unsure;
  }

  /** Draw a part again, and keep the keyboard where it was */
  function keeping(el, fn) {
    const was = document.activeElement, key = el.contains(was) && was.dataset.key, top = el.scrollTop;
    fn();
    el.scrollTop = top;
    const again = key && [...el.querySelectorAll('[data-key]')].find(x => x.dataset.key === key);
    if (again) again.focus({ preventScroll: true });
  }

  const statusOf = (place) => { const s = PlaceMap.status(place, S.saved.get(place)); return s.done || s.text === 'Partly saved' || s.text === 'Exact match' ? '' : s.text; };
  const row = (key, attrs, ...inside) => h('div.item', { 'data-key': key, ...attrs, ...act(() => choose(key.slice(key.indexOf(':') + 1))) }, inside);

  function drawSide() {
    const { st, app, t } = S, one = st.show === 'one';
    const link = (id) => personLink(app, id, { years: false });
    /** Places with how many people were there, the most first */
    const list = (visits) => {
      const by = new Map();
      for (const v of visits) { if (!by.has(v.place)) by.set(v.place, new Set()); for (const id of v.ids) by.get(v.place).add(id); }
      return [...by].sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0]))
        .map(([p, ids]) => row('place:' + p, {}, h('span', p, statusOf(p) ? h('span.tagpill', statusOf(p)) : null), h('span.sub', people(ids.size))));
    };
    const back = (label, fn) => h('button.btn.small', { 'data-key': 'back', onclick: () => { fn(); drawSide(); S.map.draw(); } }, '‹ ' + label);
    const gone = S.missing.filter(v => !S.waiting || PlaceMap.found(v.place) !== undefined), places = new Set(gone.map(v => v.place)).size;
    const fix = h('button.btn.small', { 'data-key': 'places', onclick: () => FT.Tidy.placesDialog(app) }, 'Places…');
    let out;
    if (S.place) {
      const there = S.all.filter(v => v.place === S.place).sort((a, b) => Dates.compare(FT.sortDate(a.event), FT.sortDate(b.event))), who = Whereabouts.byPerson(there), ids = new Set(there.flatMap(v => v.ids));
      const f = PlaceMap.found(S.place), saved = S.saved.get(S.place).at.length, sure = !saved && f && ['exact', 'check'].includes(f.sure);
      const save = () => { const n = t.setPlacePositions([[S.place, { lat: f.at.lat, lon: f.at.lon }]]); FT.UI.toast(`Position saved for ${plural(n, 'event')} — Ctrl+Z to undo`); };
      out = [back(S.group ? 'Places here' : one ? 'Life of ' + nameText(t, app.current) : 'All places', leave),
        h('h3', S.place),
        h('div.muted', saved > 1 ? 'Events here have different saved positions.' : saved ? 'Position saved in your tree' : !f ? 'Not on the map' : f.sure === 'none' ? 'Not found in the place list'
          : { exact: 'Exact match in the place list, not saved yet', choose: 'Several places have this name', check: 'This position needs checking', in: 'Only the town was found: ', near: 'Only the area was found: ', area: 'The centre of the area' }[f.sure] + (['in', 'near'].includes(f.sure) ? f.at.name : '')),
        h('div.map-do', sure ? h('button.btn.small.primary', { 'data-key': 'save', title: 'If this is the right place, save its position in your tree', onclick: save }, 'Save position') : null,
          h('button.btn.small', { 'data-key': 'edit', onclick: () => FT.Tidy.placesDialog(app, S.place) }, saved || sure ? 'Edit position…' : 'Set position…')),
        h('h4', `Who was here (${people(ids.size)})`),
        h('div.map-who', who.map(({ id, visits }) => h('div.rel' + (one && id === app.current ? '.me' : ''), id ? link(id) : 'Unknown couple', visits.map(v => {
          const d = FT.V.dateText(v.event), other = id && v.ids.find(x => x !== id);
          return h('div.muted', FT.eventLabel(v.event), other ? [' with ', link(other)] : '', d ? ', ' + d : '');
        }))))];
    } else if (S.group) {
      const inside = S.spots.filter(s => S.group.includes(s.key)), visits = inside.flatMap(s => s.visits);
      out = [back(one ? 'Life of ' + nameText(t, app.current) : 'All places', () => { S.group = null; }), h('h4', `Places here (${new Set(visits.map(v => v.place)).size})`), h('div.find-list', list(visits))];
    } else if (one) {
      const off = new Set(S.missing);
      out = [h('h4', 'Places in order'), S.visits.length ? h('div.find-list', S.visits.map(v => {
        const d = FT.V.dateText(v.event), other = v.ids.find(id => id !== app.current);
        return row(v.n + ':' + v.place, { title: 'Who was here' }, h('span.map-n' + (off.has(v) ? '.off' : statusOf(v.place) ? '.unsure' : ''), String(v.n)), h('span.map-ev', h('b', FT.eventLabel(v.event)), other ? ' with ' + nameText(t, other) : '', d ? h('span.muted', ' · ' + d) : null,
          h('div', v.place, statusOf(v.place) ? h('span.tagpill', statusOf(v.place)) : null)));
      })) : h('p.muted', filtered() ? 'No matches.' : `No places are recorded for ${nameText(t, app.current)}.`),
      places && S.visits.length ? h('p.muted', 'Grey numbers are not on the map. ', fix) : null];
    } else {
      const on = S.spots.flatMap(s => s.visits);
      out = [h('h4', 'Places'), on.length ? h('div.find-list', list(on)) : h('p.muted', S.waiting ? 'Looking up places…' : S.visits.length ? 'None of the places are on the map.' : filtered() ? 'No matches.' : 'No places in this tree yet.'),
        places ? [h('h4', `Not on the map (${places})`), h('p.muted', 'Set where they are in ', fix), h('div.find-list', list(gone))] : null];
    }
    if (S.undated && !S.place && !S.group) out.push(h('p.muted', plural(S.undated, 'event') + ' without a date not shown.'));
    keeping(S.side, () => clear(S.side).append(...out.flat().filter(Boolean)));
  }

  function drawKey() {
    const one = S.st.show === 'one', sign = (cls, text) => h('span.map-sign' + cls, { 'aria-hidden': 'true' }, text);
    clear(S.legend).append(...[
      h('span', sign('', one ? '1' : ''), 'Saved position or exact match'),
      S.st.unsure ? h('span', sign('.unsure', one ? '1' : ''), 'Uncertain: check it, or only the town or area was found') : null,
      h('span', one ? 'The numbers are the order of events' : 'The number is how many people were there'),
      h('span', 'Place names: GeoNames'),
    ].filter(Boolean));
  }

  /** The map of one person's life, from their menu */
  function showLife(app, pid) {
    Object.assign(app.viewState.map || (app.viewState.map = {}), { show: 'one', filter: {} }); // the whole life
    app.saveViewState();
    if (S) S.who = S.key = ''; // from the beginning, also if it was left at one of the places
    app.go(pid, 'map');
  }

  FT.Views.map = { label: 'Map', icon: '⌖', render, showLife };
})(window);
