/* views/search.js — the two search windows: Search tree (words in names, places, notes, sources and the rest) and
 * Advanced search (people who fit several conditions at once). What is looked for is worked out in js/search.js. */
(function (root) {
  'use strict';
  const FT = root.FT;
  const { h, clear, dialog, act, nameText, ownerText, listName, numberMark, SEX_MARK } = FT.UI;
  const { Search, Dates } = FT;
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's');
  function debounce(fn, ms) { let tm; return () => { clearTimeout(tm); tm = setTimeout(fn, ms); }; }

  // ---------------- find everywhere ----------------
  const GROUPS = [['people', 'People'], ['places', 'Places'], ['notes', 'Notes'], ['sources', 'Sources'], ['details', 'Other details'], ['photos', 'Photos and files']];
  const FEW = 6, MOST = 300; // how many of each kind to show at first, and after "Show all"

  /** After going somewhere, bring what was found into view and flash it */
  function pointOut(app, text) {
    const plain = (s) => s.replace(/\s+/g, ' ').trim(), want = plain(text);
    const at = [...app.el.main.querySelectorAll('.notes-text, .src-use, td, .rel')].filter(x => plain(x.dataset.text || x.textContent).includes(want))
      .sort((a, b) => a.textContent.length - b.textContent.length)[0];
    if (at) flash(at);
  }
  function flash(at) { at.scrollIntoView({ block: 'center' }); at.classList.add('found-here'); }

  /** Go to where something was found (the search window is closed by then) */
  function goTo(app, x) {
    const t = app.tree, f = t.family(x.owner);
    if (x.group === 'people') { app.jumpTo(x.person); return; }
    if (x.group === 'places') { FT.Tidy.placesDialog(app, x.place); return; }
    if (x.source && !x.owner) { app.sourceFind = ''; FT.Sources.open(app, x.source); flashRow(app, x.source); return; }
    if (x.media && t.source(x.owner)) { app.sourceFind = ''; FT.Sources.open(app, x.owner); flashRow(app, x.owner); app.viewPhoto(x.owner, x.media); return; }
    const pid = f ? f.husband || f.wife || f.children[0] : x.owner;
    if (!pid) return;
    // Notes on a family are shown in the Family view; its events are on the page of either partner
    if (f && !x.event && !x.ref) { if (f.husband || f.wife) app.famChoice[pid] = f.id; app.go(pid, 'family'); } else app.go(pid, 'individual');
    if (x.ref) {
      const at = app.el.main.querySelector('[data-ref="' + [x.ref.owner, x.ref.part, x.ref.index].join(':') + '"]');
      if (at) flash(at);
    } else if (x.media) { if (t.photos(x.owner).some(ph => ph.id === x.media)) app.viewPhoto(x.owner, x.media); }
    else pointOut(app, x.group === 'notes' ? x.text : x.text.split(' · ')[0].replace(/^Cause: /, ''));
  }
  function flashRow(app, sid) { const row = app.el.main.querySelector('tr[data-id="' + sid + '"]'); if (row) row.scrollIntoView({ block: 'nearest' }); }

  function everywhereDialog(app) {
    const t = app.tree, list = Search.index(t), open = new Set();
    const find = h('input.f', { type: 'search', placeholder: 'Search names, places, notes, sources…', value: app.findText || '', 'aria-label': 'Search tree' });
    const out = h('div.find-out');

    /** Whose it is, for the first line */
    const owner = (x) => {
      if (x.group === 'places' || (x.source && !x.owner)) return '';
      return t.person(x.owner) ? [nameText(t, x.owner), t.lifespan(x.owner)].filter(Boolean).join(' ') : t.source(x.owner) ? t.sourceTitle(x.owner) : ownerText(t, x.owner);
    };
    const about = (x) => (x.group === 'places' ? 'Used for ' + plural(x.uses, 'event') : x.source && !x.owner ? '' : [x.label, x.source && t.sourceTitle(x.source)].filter(Boolean).join(' · '));
    const row = (x, q) => {
      const go = () => { app.findText = find.value; d.close(); goTo(app, x); };
      if (x.group === 'people') {
        const p = t.person(x.person);
        return h('div.item', act(go), h('span', h('span.sexmark.' + p.sex, SEX_MARK[p.sex] || '·'), ' ', nameText(t, p), numberMark(p, true), FT.UI.foundBy(t, p, q)), h('span.sub', [t.lifespan(p), p.id].filter(Boolean).join(' · ')));
      }
      const line = about(x), name = owner(x);
      return h('div.item.find-item', act(go), name ? h('div.find-who', name) : null, h('div', Search.excerpt(x.text, q).map(s => (s.hit ? h('mark', s.text) : s.text))), line ? h('div.muted', line) : null);
    };
    const draw = () => {
      const q = find.value.trim();
      app.findText = q;
      clear(out);
      if (!q) { out.append(h('p.muted', 'Enter one or more words. Results contain all of them in the same name, note, source or other detail. Capitals and accents are ignored.')); return; }
      const found = FT.UI.findPeople(t, q).map(p => ({ group: 'people', person: p.id })).concat(Search.everywhere(list, q));
      if (!found.length) { out.append(h('p.muted', 'No results.' + (/\s/.test(q) ? ' Try fewer words.' : ''))); return; }
      for (const [group, label] of GROUPS) {
        const some = found.filter(x => x.group === group), n = open.has(group) ? MOST : FEW;
        if (!some.length) continue;
        out.append(h('section', { 'data-group': group }, h('h4.tidy-head', label + ' (' + some.length + ')'),
          h('div.find-list', some.slice(0, n).map(x => row(x, q))),
          some.length > n ? (n === FEW ? h('button.btn.small', { type: 'button', onclick: () => {
            open.add(group); draw();
            const next = out.querySelectorAll('[data-group="' + group + '"] .item')[FEW]; // go on from the first new one
            if (next) next.focus({ preventScroll: true });
          } }, 'Show all ' + some.length) : h('p.muted', `Showing the first ${MOST}. Add another word to narrow the results.`)) : null));
      }
    };
    const d = dialog({ title: 'Search tree', buttons: [
      { label: 'Advanced search…', left: true, action: (close) => { close(); advancedDialog(app); } }, { label: 'Close' }] });
    d.el.classList.add('find-dialog');
    d.body.append(find, out);
    const soon = debounce(() => { if (find.isConnected) { open.clear(); draw(); d.body.scrollTop = 0; } }, 120);
    find.addEventListener('input', soon);
    d.body.addEventListener('keydown', (e) => {
      const items = [...out.querySelectorAll('.item')], i = items.indexOf(e.target);
      if (e.target === find && e.key === 'Enter' && !e.ctrlKey) { e.preventDefault(); if (app.findText !== find.value.trim()) draw(); const x = out.querySelector('.item'); if (x) x.click(); return; }
      if (e.target !== find && i < 0) return;
      const to = e.key === 'ArrowDown' ? items[i + 1] : e.key === 'ArrowUp' ? (i > 0 ? items[i - 1] : i === 0 ? find : null) : null;
      if (to) { e.preventDefault(); to.focus(); }
    });
    draw();
    setTimeout(() => { find.focus(); find.select(); }, 0);
  }

  // ---------------- advanced search ----------------
  const NEW = () => ({ field: 'name', op: 'contains', a: '', b: '' });
  const blankSearch = () => ({ all: true, maybe: false, conds: [NEW()] });
  /** A search kept from last time, with anything this version doesn't know taken out */
  function tidySearch(q) {
    const known = (o, k) => Object.prototype.hasOwnProperty.call(o, k), text = (s) => (typeof s === 'string' ? s : '');
    const conds = (q && Array.isArray(q.conds) ? q.conds : []).filter(c => c && known(Search.FIELDS, c.field) && known(Search.OPS[Search.FIELDS[c.field].kind], c.op)).map(c => ({ field: c.field, op: c.op, a: text(c.a), b: text(c.b) }));
    return conds.length ? { all: q.all !== false, maybe: !!q.maybe, conds } : blankSearch();
  }

  /** start: a search to begin with; otherwise the last one */
  function advancedDialog(app, start) {
    const t = app.tree;
    let q = tidySearch(start || app.viewState.search), found = [];
    const rows = h('div.adv-conds'), result = h('div.adv-result');
    const keep = () => { app.viewState.search = q; app.saveViewState(); };
    const select = (value, options, label, change) => { const s = h('select.f', { 'aria-label': label, onchange: () => change(s.value) }, options); s.value = value; return s; };

    const drawRow = (c, i) => {
      const { FIELDS, OPS } = Search, f = FIELDS[c.field], groups = [...new Set(Object.values(FIELDS).map(x => x.group))];
      const field = select(c.field, groups.map(g => h('optgroup', { label: g }, Object.entries(FIELDS).filter(([, x]) => x.group === g).map(([k, x]) => h('option', { value: k }, x.label)))), 'Field', (v) => {
        const was = f.kind, now = FIELDS[v], alike = was === now.kind || (['name', 'text'].includes(was) && ['name', 'text'].includes(now.kind));
        c.field = v;
        if (!Object.keys(OPS[now.kind]).includes(c.op)) c.op = Object.keys(OPS[now.kind])[0];
        if (!alike || now.choices) { c.a = now.choices ? now.choices[0][0] : ''; c.b = ''; }
        drawRows(i, 0);
      });
      const op = select(c.op, Object.entries(OPS[f.kind]).map(([k, l]) => h('option', { value: k }, l)), 'Condition', (v) => { c.op = v; drawRows(i, 1); });
      const box = (key, label) => (f.choices ? select(c[key], f.choices.map(([k, l]) => h('option', { value: k }, l)), label, (v) => { c[key] = v; search(); })
        : h('input.f', { type: f.kind === 'num' || f.kind === 'count' ? 'number' : 'text', value: c[key], 'aria-label': label, placeholder: f.kind === 'date' ? 'e.g. 1850' : null, oninput: (e) => { c[key] = e.target.value; soon(); } }));
      const n = Search.boxes(c.op);
      return h('div.adv-row', field, op, h('div.adv-what', n > 0 ? box('a', 'Value') : null, n > 1 ? [h('span.muted', 'and'), box('b', 'Second value')] : null),
        h('button.iconbtn.del', { type: 'button', title: 'Remove this condition', onclick: () => { q.conds.splice(i, 1); if (!q.conds.length) q.conds.push(NEW()); drawRows(Math.min(i, q.conds.length - 1), 0); } }, '✕'),
        h('div.adv-problem', { role: 'alert' }));
    };
    /** Draw the conditions again, with the cursor in one of the boxes of a row */
    const drawRows = (at, box) => {
      clear(rows).append(...q.conds.map(drawRow));
      if (at != null) { const list = rows.children[at].querySelectorAll('select, input'); (list[box] || list[0]).focus(); }
      search();
    };

    const year = (e) => { const y = e && Dates.year(e.date); return y ? Dates.yearText(y) : ''; };
    const search = () => {
      if (!rows.isConnected) return;
      keep();
      const ready = Search.prepare(t, q);
      ready.problems.forEach((why, i) => { rows.children[i].querySelector('.adv-problem').textContent = why; for (const x of rows.children[i].querySelectorAll('input')) x.classList.toggle('bad', !!why); });
      found = FT.UI.byName(t, t.people().filter(ready.test));
      const stuck = ready.problems.some(Boolean);
      show.disabled = !found.length;
      clear(result).append(h('h4.tidy-head', { role: 'status' }, stuck ? 'Check the date or number highlighted above' : !ready.used ? 'Enter a condition to search' : found.length ? plural(found.length, 'person', 'people') + ' found' : 'No matches'));
      if (!found.length) return;
      result.append(h('div.nl-wrap', h('table.grid', h('thead', h('tr', ['Name', 'Born', 'Died', 'ID'].map(x => h('th', x)))),
        h('tbody', found.slice(0, 500).map(p => {
          return h('tr', { ...act(() => { d.close(); app.jumpTo(p.id); }), role: 'row', 'data-pid': p.id, title: 'Go to ' + nameText(t, p) },
            h('td', h('span.sexmark.' + p.sex, SEX_MARK[p.sex] || ' '), ' ', listName(t, p), numberMark(p, true)), h('td', year(t.birth(p))), h('td', year(t.death(p))), h('td.muted', p.id));
        })))));
      if (found.length > 500) result.append(h('p.muted', 'Showing the first 500. Use "Show in Name List" to see all results.'));
    };
    const soon = debounce(search, 200);

    const d = dialog({ title: 'Advanced search', buttons: [
      { label: 'Clear all', left: true, action: () => { q = blankSearch(); drawTop(); drawRows(0, 2); } },
      { label: 'Show in Name List', action: (close) => { search(); if (found.length) { close(); FT.Views.namelist.showSearch(app, tidySearch(q)); } } },
      { label: 'Close' }] });
    d.el.classList.add('adv-dialog');
    const show = [...d.footer.querySelectorAll('button')].find(b => b.textContent === 'Show in Name List');
    show.title = 'Open the results in the Name List to sort, choose columns or export';
    const top = h('div.adv-top'), below = h('div.adv-below');
    const drawTop = () => {
      clear(top).append('Match ', select(q.all ? 'all' : 'any', [h('option', { value: 'all' }, 'all'), h('option', { value: 'any' }, 'any')], 'Match all or any conditions', (v) => { q.all = v === 'all'; search(); }), ' of these conditions:');
      clear(below).append(h('button.btn.small', { type: 'button', onclick: () => { q.conds.push(NEW()); drawRows(q.conds.length - 1, 0); } }, '+ Add condition'),
        h('label', { title: 'For example, "bet 1845 and 1855" when searching for before 1850. "About" dates match within five years either way.' },
          h('input', { type: 'checkbox', checked: q.maybe, onchange: (e) => { q.maybe = e.target.checked; search(); } }), ' Include possible matches for uncertain dates'));
    };
    d.body.append(top, rows, below, result);
    drawTop();
    drawRows();
    setTimeout(() => { const x = rows.querySelector('input') || rows.querySelector('select'); if (x) { x.focus(); if (x.select) x.select(); } }, 0);
  }

  FT.Find = { everywhereDialog, advancedDialog, tidySearch };
})(window);
