/* views/namelist.js — everyone in a table. Click any column heading to sort by it
 * (dates sort in true date order); shift-click adds a second sort. Filters by name,
 * soundex, years, place and sex. */
(function (root) {
  'use strict';
  const FT = root.FT;
  const { h, fold, soundex } = FT.UI;
  const Dates = FT.Dates;

  // Each column: label, kind (text|date|num), get(row) -> value shown, sortable
  function ev(t, p, type) { return t.event(p, type); }
  function firstMarriage(t, p) {
    const ms = [];
    for (const sf of t.spouseFamilies(p.id)) { const m = t.event(sf.family, 'MARR'); if (m) ms.push({ m, sf }); }
    ms.sort((a, b) => Dates.compare(a.m.date, b.m.date));
    return ms[0] || null;
  }
  // A parent of unknown sex counts by the slot they are in (first slot = father)
  function parentsNamed(t, p, which) {
    const pf = t.primaryParents(p.id);
    if (!pf) return '';
    const pick = [[pf.father, 'M'], [pf.mother, 'F']].filter(([x, slotSex]) => x && (x.sex === 'U' ? slotSex : x.sex) === (which === 'father' ? 'M' : 'F'));
    return pick.map(([x]) => t.displayName(x)).join('; ');
  }

  const COLS = {
    name: { label: 'Name', kind: 'name' },
    surname: { label: 'Surname', kind: 'text', get: (t, p) => t.primaryName(p).surname },
    given: { label: 'Given names', kind: 'text', get: (t, p) => t.primaryName(p).given },
    sex: { label: 'Sex', kind: 'text', get: (t, p) => p.sex === 'U' ? '' : p.sex },
    birthDate: { label: 'Birth date', kind: 'date', get: (t, p) => (ev(t, p, 'BIRT') || {}).date },
    birthPlace: { label: 'Birth place', kind: 'text', get: (t, p) => (ev(t, p, 'BIRT') || {}).place },
    chrDate: { label: 'Christening date', kind: 'date', get: (t, p) => (ev(t, p, 'CHR') || {}).date },
    chrPlace: { label: 'Christening place', kind: 'text', get: (t, p) => (ev(t, p, 'CHR') || {}).place },
    deathDate: { label: 'Death date', kind: 'date', get: (t, p) => (ev(t, p, 'DEAT') || {}).date },
    deathPlace: { label: 'Death place', kind: 'text', get: (t, p) => (ev(t, p, 'DEAT') || {}).place },
    burialDate: { label: 'Burial date', kind: 'date', get: (t, p) => (ev(t, p, 'BURI') || {}).date },
    burialPlace: { label: 'Burial place', kind: 'text', get: (t, p) => (ev(t, p, 'BURI') || {}).place },
    marrDate: { label: 'Marriage date', kind: 'date', get: (t, p) => { const m = firstMarriage(t, p); return m ? m.m.date : ''; } },
    marrPlace: { label: 'Marriage place', kind: 'text', get: (t, p) => { const m = firstMarriage(t, p); return m ? m.m.place : ''; } },
    spouse: { label: 'Spouse(s)', kind: 'text', get: (t, p) => t.spouseFamilies(p.id).map(sf => sf.spouse ? t.displayName(sf.spouse) : '').filter(Boolean).join('; ') },
    // By the parent's sex, not their slot, so two mothers both appear under Mother
    father: { label: 'Father', kind: 'text', get: (t, p) => parentsNamed(t, p, 'father') },
    mother: { label: 'Mother', kind: 'text', get: (t, p) => parentsNamed(t, p, 'mother') },
    age: { label: 'Age at death', kind: 'num', get: (t, p) => { const b = t.birth(p), d = t.death(p); const a = b && d ? Dates.ageBetween(b.date, d.date) : null; return a && a.years >= 0 ? a.years : ''; } },
    kids: { label: 'Children', kind: 'num', get: (t, p) => t.allChildren(p.id).length || '' },
    nick: { label: 'Nickname', kind: 'text', get: (t, p) => p.nick },
    id: { label: 'ID', kind: 'id', get: (t, p) => p.id },
    changed: { label: 'Last changed', kind: 'text', get: (t, p) => (p.changed || '').slice(0, 10) },
  };
  const DEFAULT_COLS = ['name', 'sex', 'birthDate', 'birthPlace', 'deathDate', 'deathPlace', 'id'];

  function state(app) {
    const st = app.viewState.namelist || (app.viewState.namelist = {});
    if (!st.cols) st.cols = DEFAULT_COLS.slice();
    st.cols = st.cols.filter(c => COLS[c]);
    if (!st.sort) st.sort = [{ col: 'name', dir: 1 }];
    if (!st.f) st.f = { text: '', soundex: false, from: '', to: '', yearOf: 'birth', place: '', sex: '', letter: '' };
    return st;
  }

  function render(app, el) {
    const t = app.tree;
    const st = state(app);
    const f = st.f;
    const save = () => { app.saveViewState(); app.render(); };

    // ---- rows with values for every column
    const rows = t.people().map(p => {
      const sn = t.sortName(p);
      const r = { p, name: sn.surname.toUpperCase() + ', ' + sn.given, nameKey: fold(sn.surname) + '\u0000' + fold(sn.given) };
      for (const c of Object.keys(COLS)) if (COLS[c].get) r[c] = COLS[c].get(t, p) || '';
      return r;
    });

    // ---- filters
    const words = fold(f.text).split(/\s+/).filter(Boolean);
    const sx = f.soundex && words.length ? words.map(soundex) : null;
    const from = parseInt(f.from, 10), to = parseInt(f.to, 10);
    const placeQ = fold(f.place);
    const shown = rows.filter(r => {
      const p = r.p;
      if (f.sex && p.sex !== f.sex) return false;
      if (f.letter && fold(t.primaryName(p).surname).charAt(0).toUpperCase() !== f.letter) return false;
      if (words.length) {
        if (sx) {
          const codes = p.names.flatMap(n => [n.surname, ...(n.given || '').split(/\s+/)]).map(soundex);
          if (!sx.every(c => codes.includes(c))) return false;
        } else {
          const txt = FT.UI.fold([p.id, p.nick, ...p.names.flatMap(n => [n.prefix, n.given, n.surname, n.suffix])].filter(Boolean).join(' '));
          if (!words.every(w => txt.includes(w))) return false;
        }
      }
      if (!isNaN(from) || !isNaN(to)) {
        const evs = f.yearOf === 'death' ? [t.death(p)] : f.yearOf === 'any' ? p.events : [t.birth(p)];
        const ys = evs.filter(Boolean).map(e => Dates.year(e.date)).filter(Boolean);
        if (!ys.some(y => (isNaN(from) || y >= from) && (isNaN(to) || y <= to))) return false;
      }
      if (placeQ) {
        const pl = p.events.map(e => e.place).concat(t.spouseFamilies(p.id).flatMap(sf => sf.family.events.map(e => e.place)));
        if (!pl.some(x => fold(x).includes(placeQ))) return false;
      }
      return true;
    });

    // ---- sort
    const cmp = (col, a, b) => {
      const c = COLS[col];
      if (c.kind === 'name') return a.nameKey < b.nameKey ? -1 : a.nameKey > b.nameKey ? 1 : 0;
      if (c.kind === 'id') return FT.idNum(a.p.id) - FT.idNum(b.p.id);
      const va = a[col], vb = b[col];
      const ea = va === '' || va == null, eb = vb === '' || vb == null;
      if (ea || eb) return ea && eb ? 0 : ea ? 2 : -2; // blanks always last (marked with ±2)
      if (c.kind === 'date') {
        const ka = Dates.sortKey(va), kb = Dates.sortKey(vb);
        if (ka == null || kb == null) return ka == null && kb == null ? fold(va).localeCompare(fold(vb)) : ka == null ? 2 : -2;
        return ka - kb;
      }
      if (c.kind === 'num') return va - vb;
      return fold(va).localeCompare(fold(vb));
    };
    shown.sort((a, b) => {
      for (const s of st.sort.concat([{ col: 'name', dir: 1 }, { col: 'id', dir: 1 }])) {
        const c = cmp(s.col, a, b);
        if (c === 2 || c === -2) return c; // blanks last regardless of direction
        if (c) return c * s.dir;
      }
      return 0;
    });

    // ---- header and filters
    const letters = new Set(rows.map(r => fold(t.primaryName(r.p).surname).charAt(0).toUpperCase()).filter(Boolean));
    const textIn = h('input', { type: 'text', placeholder: 'Name contains…', value: f.text, style: { width: '200px' } });
    textIn.addEventListener('input', debounce(() => { f.text = textIn.value; save(); restoreFocus(el, 'nl-text'); }, 250));
    textIn.dataset.focusKey = 'nl-text';
    const placeIn = h('input', { type: 'text', placeholder: 'Place contains…', value: f.place, style: { width: '170px' } });
    placeIn.addEventListener('input', debounce(() => { f.place = placeIn.value; save(); restoreFocus(el, 'nl-place'); }, 300));
    placeIn.dataset.focusKey = 'nl-place';
    const yr = (key, ph) => {
      const i = h('input.yr', { type: 'number', placeholder: ph, value: f[key] });
      i.dataset.focusKey = 'nl-' + key;
      i.addEventListener('input', debounce(() => { f[key] = i.value; save(); restoreFocus(el, 'nl-' + key); }, 400));
      return i;
    };

    el.appendChild(h('div.view-head', h('h1', 'Name List ', h('span.muted', { style: { fontSize: '.7em' } }, shown.length === rows.length ? rows.length + ' people' : shown.length + ' of ' + rows.length + ' people')),
      h('div.tools',
        h('button.btn.small', { onclick: (e) => columnPicker(app, e.currentTarget, st) }, 'Columns…'),
        h('button.btn.small', { onclick: () => exportCsv(app, st, shown) }, 'Export list (CSV)…'))));

    el.appendChild(h('div.letters',
      h('button', { onclick: () => { f.letter = ''; save(); }, style: f.letter ? null : { background: 'var(--accent)', color: '#fff' } }, 'All'),
      'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(L => h('button', {
        disabled: !letters.has(L), onclick: () => { f.letter = f.letter === L ? '' : L; save(); },
        style: f.letter === L ? { background: 'var(--accent)', color: '#fff' } : null,
      }, L))));

    el.appendChild(h('div.nl-filters',
      textIn,
      h('label', { title: 'Match names that sound alike (Smith/Smyth)' }, h('input', { type: 'checkbox', checked: f.soundex, onchange: (e) => { f.soundex = e.target.checked; save(); } }), ' Sounds like'),
      h('span.muted', '·'),
      h('select', { onchange: (e) => { f.yearOf = e.target.value; save(); } },
        [['birth', 'Born'], ['death', 'Died'], ['any', 'Any event']].map(([v, l]) => h('option', { value: v, selected: f.yearOf === v }, l))),
      yr('from', 'from'), h('span.muted', '–'), yr('to', 'to'),
      h('span.muted', '·'),
      placeIn,
      h('select', { onchange: (e) => { f.sex = e.target.value; save(); } },
        [['', 'Both sexes'], ['M', 'Male'], ['F', 'Female'], ['U', 'Unknown']].map(([v, l]) => h('option', { value: v, selected: f.sex === v }, l))),
      (f.text || f.from || f.to || f.place || f.sex || f.letter) ? h('button.btn.small', { onclick: () => { st.f = null; state(app); save(); } }, 'Clear filters') : null));

    // ---- table
    const sortIdx = (col) => st.sort.findIndex(s => s.col === col);
    const head = h('tr', st.cols.map(col => {
      const i = sortIdx(col);
      return h('th', {
        title: 'Click to sort by ' + COLS[col].label.toLowerCase() + '. Shift-click to add as a second sort.',
        onclick: (e) => {
          const cur = st.sort.find(s => s.col === col);
          if (e.shiftKey) {
            if (cur) cur.dir = -cur.dir;
            else st.sort.push({ col, dir: 1 });
            st.sort = st.sort.slice(-3);
          } else {
            st.sort = [{ col, dir: cur && st.sort[0].col === col ? -cur.dir : 1 }];
          }
          save();
        },
      }, COLS[col].label, i >= 0 ? h('span.arrow', st.sort[i].dir > 0 ? '▲' : '▼', st.sort.length > 1 ? h('sub', String(i + 1)) : null) : null);
    }));

    const body = h('tbody');
    const frag = document.createDocumentFragment();
    for (const r of shown) {
      const tr = h('tr' + (r.p.id === app.current ? '.sel' : ''), {
        onclick: () => app.go(r.p.id),
        ondblclick: () => app.go(r.p.id, 'family'),
        oncontextmenu: (e) => { e.preventDefault(); FT.UI.personMenu(app, r.p.id, e.clientX, e.clientY); },
        title: 'Click to select · double-click to open their family · right-click for more',
      });
      for (const col of st.cols) {
        let v;
        if (col === 'name') v = h('span', h('span.sexmark.' + r.p.sex, FT.UI.SEX_MARK[r.p.sex] || ' '), ' ', r.name, t.meta.homePerson === r.p.id ? h('span.home-star', ' ★') : null);
        else if (COLS[col].kind === 'date') v = Dates.display(r[col]);
        else v = String(r[col]);
        tr.appendChild(h('td', { title: typeof v === 'string' ? v : null }, v));
      }
      frag.appendChild(tr);
    }
    body.appendChild(frag);
    const wrap = h('div.nl-wrap', h('table.grid', h('thead', head), body));
    wrap.addEventListener('scroll', () => { app._nlScroll = wrap.scrollTop; });
    el.appendChild(wrap);
    if (app._nlScroll) wrap.scrollTop = app._nlScroll;
    if (!shown.length) el.appendChild(h('div.empty-state', 'Nobody matches these filters.'));
  }

  function columnPicker(app, btn, st) {
    const r = btn.getBoundingClientRect();
    FT.UI.closeMenu();
    const box = h('div.dropdown', { style: { position: 'fixed', left: Math.min(r.left, innerWidth - 420) + 'px', top: r.bottom + 4 + 'px', width: '400px' } });
    const list = h('div.colpick', Object.entries(COLS).map(([k, c]) => h('label', h('input', {
      type: 'checkbox', checked: st.cols.includes(k), disabled: k === 'name',
      onchange: (e) => {
        if (e.target.checked) { const order = Object.keys(COLS); st.cols.push(k); st.cols.sort((a, b) => order.indexOf(a) - order.indexOf(b)); }
        else st.cols = st.cols.filter(x => x !== k);
        app.saveViewState(); app.render();
      },
    }), ' ', c.label)));
    box.append(list, h('div', { style: { padding: '4px 10px 8px' } }, h('button.btn.small', { onclick: () => { st.cols = DEFAULT_COLS.slice(); app.saveViewState(); app.render(); box.remove(); } }, 'Reset to default')));
    document.body.appendChild(box);
    const off = (e) => { if (!box.contains(e.target) && e.target !== btn) { box.remove(); document.removeEventListener('mousedown', off); } };
    setTimeout(() => document.addEventListener('mousedown', off), 0);
  }

  function exportCsv(app, st, shown) {
    const t = app.tree;
    const esc = (v) => /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    const lines = [st.cols.map(c => COLS[c].label).join(',')];
    for (const r of shown) lines.push(st.cols.map(c => esc(c === 'name' ? t.displayName(r.p) : COLS[c].kind === 'date' ? Dates.display(r[c]) : String(r[c]))).join(','));
    FT.Storage.exportText('Name list.csv', '﻿' + lines.join('\r\n') + '\r\n', 'csv');
  }

  function debounce(fn, ms) { let tm; return () => { clearTimeout(tm); tm = setTimeout(fn, ms); }; }
  function restoreFocus(el, key) {
    const i = el.querySelector('[data-focus-key="' + key + '"]');
    if (i) { i.focus(); const v = i.value; if (i.type === 'text') i.setSelectionRange(v.length, v.length); }
  }

  FT.Views.namelist = { label: 'Name List', icon: '☰', render };
})(window);
