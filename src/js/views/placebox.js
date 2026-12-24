/* views/placebox.js — what goes with a box to type a place in: suggestions from this tree and from the place list, and the county check
 * (a setting). Both are worked out in src/placetext.js. Whatever is typed can always be kept: these only suggest. */
(function (root) {
  'use strict';
  const FT = root.FT;
  const { h, clear, fold } = FT.UI;
  const { Storage, Prefs, Dates } = FT;

  let known = null; // how the open tree writes places, for as long as it doesn't change
  function style(app) {
    const t = app.tree;
    if (!known || known.tree !== t || known.edits !== t.edits) {
      const usage = t.placeUsage(), k = known = { tree: t, edits: t.edits, usage };
      k.style = Storage.placeStyle([...usage]).catch(e => { if (known === k) known = null; throw e; });
    }
    return known;
  }
  const plain = (s) => s.split(',').map(x => fold(x.trim())).join(',');

  /** The places in this tree that fit, the best first: those that begin with it, then those with a part that does, then the rest */
  function fromTree(usage, typed) {
    const f = fold(typed.trim());
    if (!f) return [...usage].sort((a, b) => b[1] - a[1]).map(x => x[0]);
    const rank = (p) => { const x = fold(p); return x.startsWith(f) ? 0 : x.split(/,\s*/).some(s => s.startsWith(f)) ? 1 : x.includes(f) ? 2 : 3; };
    return [...usage].map(([p, n]) => [rank(p), n, p]).filter(x => x[0] < 3).sort((a, b) => a[0] - b[0] || b[1] - a[1] || a[2].localeCompare(b[2])).map(x => x[2]);
  }

  // ---------- suggestions ----------
  let shown = null, count = 0; // the list that is open: there is never more than one
  function close() {
    if (!shown) return;
    const { input, el, onKey, onMove } = shown;
    shown = null;
    el.remove();
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    root.removeEventListener('keydown', onKey, true);
    root.removeEventListener('scroll', onMove, true);
    root.removeEventListener('resize', onMove);
  }

  /** Suggest places while typing in this box */
  function suggest(input, app) {
    const id = 'place-list-' + (++count);
    let asked = 0, timer = 0;
    for (const [k, v] of Object.entries({ role: 'combobox', 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': id, autocomplete: 'off' })) input.setAttribute(k, v);

    const choose = (text) => {
      close();
      asked++;
      clearTimeout(timer);
      input.value = text;
      input.dataset.chosen = text;
      for (const ev of ['input', 'change']) input.dispatchEvent(new Event(ev, { bubbles: true }));
      input.focus();
    };
    const show = (own, world) => {
      const at = shown && shown.input === input && shown.on ? shown.on.dataset.text : null;
      close();
      if ((!own.length && !world.length) || document.activeElement !== input) return;
      const el = h('div.dropdown.place-pop', { role: 'listbox', id, 'aria-label': 'Places', onmousedown: (e) => e.preventDefault() }), items = [];
      const add = (heading, list) => {
        if (!list.length) return;
        el.append(h('div.place-head', { role: 'presentation' }, heading));
        for (const x of list) {
          const item = h('div.item', { role: 'option', id: id + '-' + items.length, 'aria-selected': 'false', 'data-text': x.text, onclick: () => choose(x.text) }, h('span', x.text), x.note ? h('span.sub', x.note) : null);
          items.push(item); el.append(item);
        }
      };
      add('In this tree', own.map(text => ({ text })));
      add('Place list', world);
      const mark = (item) => {
        for (const x of items) { x.classList.toggle('active', x === item); x.setAttribute('aria-selected', String(x === item)); }
        shown.on = item || null;
        if (item) { input.setAttribute('aria-activedescendant', item.id); item.scrollIntoView({ block: 'nearest' }); } else input.removeAttribute('aria-activedescendant');
      };
      // Before the dialog around it: Escape closes only this, and Enter chooses
      const onKey = (e) => {
        if (e.target !== input || e.ctrlKey || e.altKey || e.metaKey) return;
        const i = items.indexOf(shown.on);
        if (e.key === 'ArrowDown') mark(items[(i + 1) % items.length]);
        else if (e.key === 'ArrowUp') mark(items[i < 0 ? items.length - 1 : (i + items.length - 1) % items.length]);
        else if (e.key === 'Enter' && shown.on) choose(shown.on.dataset.text);
        else if (e.key === 'Escape') { asked++; close(); }
        else return;
        e.preventDefault(); e.stopPropagation();
      };
      const onMove = (e) => { if (!el.contains(e.target)) close(); };
      shown = { input, el, on: null, onKey, onMove };
      document.body.append(el);
      const r = input.getBoundingClientRect(), under = innerHeight - r.bottom - 8, over = r.top - 8, below = under >= Math.min(el.scrollHeight, 220) || under >= over;
      const width = Math.min(Math.max(r.width, 420), innerWidth - 12);
      Object.assign(el.style, { position: 'fixed', width: width + 'px', left: Math.max(6, Math.min(r.left, innerWidth - width - 6)) + 'px', maxHeight: Math.min(330, below ? under : over) + 'px' },
        below ? { top: r.bottom + 2 + 'px' } : { bottom: innerHeight - r.top + 2 + 'px' });
      input.setAttribute('aria-expanded', 'true');
      root.addEventListener('keydown', onKey, true);
      root.addEventListener('scroll', onMove, true);
      root.addEventListener('resize', onMove);
      const again = at && items.find(x => x.dataset.text === at);
      if (again) mark(again);
    };
    const look = (all) => {
      const typed = input.value, mine = ++asked, k = style(app);
      clearTimeout(timer);
      if (!typed.trim() && !all) { close(); return; }
      const own = fromTree(k.usage, typed).filter(p => p !== typed.trim()).slice(0, typed.trim() ? 5 : 12);
      show(own, []);
      if (typed.trim().length < 3) return;
      timer = setTimeout(async () => {
        try {
          const st = await k.style, found = await Storage.suggestPlaces(typed, st, 8);
          if (mine !== asked || input.value !== typed || !input.isConnected) return;
          const have = new Set([...own, typed].map(plain));
          show(own, found.filter(x => !have.has(plain(x.text))));
        } catch (e) { console.error(e); } // typing goes on without suggestions
      }, 120);
    };
    input.addEventListener('input', () => { if (input.dataset.chosen === input.value) { delete input.dataset.chosen; return; } look(); });
    input.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown' && !shown && !e.ctrlKey && !e.altKey) { e.preventDefault(); look(true); } });
    input.addEventListener('focus', () => { style(app).style.catch(e => console.error(e)); }); // so that the lists are open by the time they are needed
    input.addEventListener('blur', () => { asked++; clearTimeout(timer); if (shown && shown.input === input) close(); });
  }

  // ---------- the county check ----------
  /** What the check found, in words */
  function words(x) {
    return x.why === 'new' ? `${x.part} was created in ${x.year}.`
      : x.why === 'far' ? `${x.name} was not found in ${x.part}.`
        : x.why === 'unknown' ? `${x.part} was not recognised.` + (x.now ? ` ${x.name} is in ${x.now}.` : '')
          : `${x.name} is listed in ${x.now || 'another county'}, not ${x.part}. Borders may have changed.`;
  }
  /** Check places: [[place, year of the event or 0]]. Returns a list in the same order, with null for those with nothing to say (see check in placetext.js) */
  async function check(app, list) { return Prefs.values.countyCheck && list.length ? Storage.checkPlaces(list, await style(app).style) : list.map(() => null); }

  // While a mouse button is down nothing may move, or the click that left the box would miss the button it was meant for
  let released = null, release = null;
  root.addEventListener('pointerdown', () => { if (!released) released = new Promise(r => { release = r; }); }, true);
  for (const ev of ['pointerup', 'pointercancel', 'blur']) root.addEventListener(ev, (e) => { if (release && (ev !== 'blur' || e.target === root)) { setTimeout(release, 0); released = release = null; } }, true);

  /** A line under the box with what the check says. date(): of the event. Returns { el, update } */
  function checker(input, app, date) {
    const el = h('div.hint.place-hint', { 'aria-live': 'polite' });
    let asked = 0;
    const update = async () => {
      const place = input.value.trim(), mine = ++asked, d = Dates.parse(date() || ''), year = d.kind === 'simple' ? Dates.year(date()) || 0 : 0;
      if (!Prefs.values.countyCheck || !place.includes(',')) { clear(el); return; }
      let x = null;
      try { [x] = await check(app, [[place, year]]); } catch (e) { console.error(e); }
      if (released) await released;
      if (mine !== asked || input.value.trim() !== place) return;
      clear(el);
      if (x) el.append(words(x), ...(x.use.length ? [' Did you mean:', h('div', x.use.map(text => h('button.btn.small', { type: 'button', onclick: () => { input.value = input.dataset.chosen = text; for (const ev of ['input', 'change']) input.dispatchEvent(new Event(ev, { bubbles: true })); input.focus(); } }, text)))] : []));
    };
    input.addEventListener('change', update);
    input.addEventListener('input', () => { asked++; clear(el); });
    return { el, update };
  }

  FT.PlaceBox = { suggest, checker, check, words, close };
})(window);
