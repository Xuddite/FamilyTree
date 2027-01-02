/* ui.js — small helpers for building the screens: elements, person links, menus, dialogs, toasts. */
(function (root) {
  'use strict';
  const FT = root.FT;
  const { fold, soundex } = FT;

  // ---------- names on the screen ----------
  /* How people's names are shown, as chosen in the settings: capitals, nicknames, and a number after them. Everything on the
   * screen uses these. tree.displayName gives the name as it is in the tree, for undo labels, searching and exports. */
  const shown = () => FT.Prefs.values;
  function nickOf(p, n) {
    const how = shown().nicknames, nick = how === 'none' ? '' : ((p.nicks || [])[0] || '').trim().replace(/^["'“”‘(]+|["'“”’)]+$/g, '');
    if (!nick || ` ${fold(n.given).replace(/[^\p{L}\p{N}]+/gu, ' ')} `.includes(` ${fold(nick)} `)) return ''; // already part of the given names
    return how === 'quotes' ? '“' + nick + '”' : '(' + nick + ')';
  }
  /** "Thomas (Tom) HARTLEY III" */
  function nameText(tree, p) {
    if (typeof p === 'string') p = tree.person(p);
    if (!p) return '';
    const n = tree.primaryName(p);
    return FT.formatName(n, { capitals: shown().capitals, nick: nickOf(p, n) }) || '(no name)';
  }
  /** For lists sorted by surname: "HARTLEY, Thomas (Tom) III" */
  function listName(tree, p) {
    const n = tree.primaryName(p);
    return [surnameText(n.surname), [n.given, nickOf(p, n), n.suffix].filter(Boolean).join(' ')].filter(Boolean).join(', ') || '(no name)';
  }
  function surnameText(surname) { return shown().capitals ? FT.capitals(surname || '') : surname || ''; }
  /** One of someone's other names */
  function otherName(n) { return FT.formatName(n, { capitals: shown().capitals }); }
  /** As tree.ownerName: a person, couple or source */
  function ownerText(tree, id) { return tree.ownerName(id, (x) => nameText(tree, x)); }
  /** The number shown after a name: " [I12]", or ''. hasId: the person's ID is already shown there */
  function numberText(p, hasId) {
    const key = shown().number;
    return p && key !== 'none' && p[key] && !(hasId && key === 'id') ? ' [' + p[key] + ']' : '';
  }
  function numberMark(p, hasId) { const n = numberText(p, hasId); return n ? h('span.num-after', n) : null; }

  // ---------- the X in a text box ----------
  /* Every box to type in has an X in its corner that deletes all its text, shown while the box has text and is pointed at or has the
   * cursor. It is drawn by app.css as part of the box itself, so a box needs nothing of its own for it. */
  const TEXT_BOX = 'input:not([type]), input[type=text], input[type=search], input[type=number], textarea', X_SIZE = 24;
  /** The box whose X is at the mouse, if any */
  function clearAt(e) {
    const box = e.target;
    if (!(box instanceof Element) || !box.matches(TEXT_BOX) || !box.matches(':read-write:not(:placeholder-shown)')) return null;
    const r = box.getBoundingClientRect(), right = r.left + box.clientLeft + box.clientWidth; // (left of a scroll bar)
    return e.clientX >= right - X_SIZE && e.clientX < right && (box.tagName !== 'TEXTAREA' || e.clientY < r.top + X_SIZE) ? box : null;
  }
  /** Delete the text as if it was done by hand: Ctrl+Z brings it back, and the box reports the change as usual */
  function clearBox(box) {
    box.focus();
    box.select();
    document.execCommand('delete');
  }
  document.addEventListener('mousemove', (e) => { if (e.target instanceof Element && e.target.matches(TEXT_BOX)) e.target.classList.toggle('on-x', !!clearAt(e)); });
  document.addEventListener('mousedown', (e) => { if (e.button === 0 && clearAt(e)) e.preventDefault(); });
  document.addEventListener('click', (e) => { const box = clearAt(e); if (box) { e.preventDefault(); clearBox(box); } });

  /** h('div.card.sex-M', {onclick}, child, 'text', [more]) */
  function h(sel, attrs, ...kids) {
    const m = /^([a-z0-9]+)?((?:[.#][\w-]+)*)$/i.exec(sel) || [];
    const el = document.createElement(m[1] || 'div');
    (m[2] || '').replace(/([.#])([\w-]+)/g, (_, t, v) => { if (t === '.') el.classList.add(v); else el.id = v; });
    if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) { kids.unshift(attrs); attrs = null; }
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else if (k === 'class') el.className += (el.className ? ' ' : '') + v;
        else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
        else if (k === 'html') el.innerHTML = v;
        else if (k in el && typeof v !== 'string') el[k] = v;
        else el.setAttribute(k, v === true ? '' : v);
      }
    }
    if (el.matches(TEXT_BOX) && !el.placeholder) el.placeholder = ' '; // so that app.css can tell when it is empty
    append(el, kids);
    // A button with only a symbol on it: its tooltip is what a screen reader says
    if (el.tagName === 'BUTTON' && el.title && !el.hasAttribute('aria-label') && !/[\p{L}\d]/u.test(el.textContent)) el.setAttribute('aria-label', el.title);
    return el;
  }
  function append(el, kids) {
    for (const k of kids.flat(Infinity)) {
      if (k == null || k === false) continue;
      el.appendChild(k instanceof Node ? k : document.createTextNode(String(k)));
    }
    return el;
  }
  function svg(tag, attrs, ...kids) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null) continue;
      if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v);
    }
    for (const k of kids.flat()) if (k != null) el.appendChild(k instanceof Node ? k : document.createTextNode(String(k)));
    return el;
  }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

  // ---------- text in a form ----------
  /** Text for a box of one line: line breaks (from another program) are shown as spaces */
  const oneLine = (s) => String(s == null ? '' : s).replace(/\s*[\r\n]+\s*/g, ' ');
  const started = new WeakMap(); // each box: { text: what it was given, shown: how it shows that }
  /** Remember what a box was given, for typed() */
  function given(box, text) { started.set(box, { text: text || '', shown: box.value }); return box; }
  /** A box of one line */
  function lineBox(value, attrs) { return given(h('input.f', Object.assign({ type: 'text', value: oneLine(value) }, attrs)), value); }
  /** What is in a box. If nobody changed it that is exactly the text it was given, with its line breaks and any space at the end */
  function typed(box) { const was = started.get(box); return was && box.value === was.shown ? was.text : box.value.trim(); }

  let boxes = 0;
  /** Connect a label with its box, so clicking the words goes to the box and a screen reader says them. Returns both */
  function labelled(label, box) {
    if (!box.id) box.id = 'box-' + (++boxes);
    label.htmlFor = box.id;
    return [label, box];
  }

  /** Attributes that make any element work like a button: with the mouse, and with Tab and Enter or Space. */
  function act(fn) {
    return { tabindex: '0', role: 'button', onclick: fn,
      onkeydown: (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); fn(e); } } };
  }

  const SEX_MARK = { M: '♂', F: '♀', U: '' };

  /** A clickable name: click goes to the person, right-click opens the person menu. */
  function personLink(app, p, opts) {
    opts = opts || {};
    if (typeof p === 'string') p = app.tree.person(p);
    if (!p) return h('span.muted', opts.blank || '—');
    const isHome = app.tree.meta.homePerson === p.id;
    const a = h('a.plink', {
      href: '#', 'data-drag': p.id, title: 'Go to ' + nameText(app.tree, p) + ' (right-click for more)',
      onclick: (e) => { e.preventDefault(); app.go(p.id, opts.view); },
      oncontextmenu: (e) => { e.preventDefault(); personMenu(app, p.id, e.clientX, e.clientY); },
    }, nameText(app.tree, p));
    const out = [a];
    if (opts.alert !== false) out.unshift(FT.Alerts.mark(app.tree, p));
    if (opts.sex !== false && SEX_MARK[p.sex]) out.unshift(h('span.sexmark.' + p.sex, SEX_MARK[p.sex] + ' '));
    out.push(numberMark(p));
    if (isHome && opts.star !== false) out.push(h('span.home-star', { title: 'Primary individual' }, ' ★'));
    if (opts.years !== false) { const y = app.tree.lifespan(p); if (y) out.push(' ', h('span.years', y)); }
    return h('span', out);
  }

  // ---------- popup menus ----------
  let openMenu = null;
  function closeMenu() { if (openMenu) { openMenu.remove(); openMenu = null; } }
  document.addEventListener('mousedown', (e) => { if (openMenu && !openMenu.contains(e.target)) closeMenu(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
  window.addEventListener('blur', closeMenu);

  /** items: [{label, sub, action, danger, disabled, items} | '-']. items: a second menu, which opens beside that one */
  function menu(items, x, y) {
    closeMenu();
    const opener = document.activeElement;
    let second = null; // { of: the item it belongs to, el }
    const shut = (back) => { if (!second) return; second.of.setAttribute('aria-expanded', 'false'); second.el.remove(); if (back) second.of.focus(); second = null; };
    const show = (of, list) => {
      if (second && second.of === of) return;
      shut();
      const r = of.getBoundingClientRect(), el = draw(list, of.firstChild.textContent);
      second = { of, el };
      of.setAttribute('aria-expanded', 'true');
      m.appendChild(el);
      const w = el.getBoundingClientRect();
      place(el, r.right + w.width + 2 > innerWidth ? Math.max(4, r.left - w.width - 2) : r.right + 2, r.top - 5);
    };
    const place = (el, left, top) => {
      const r = el.getBoundingClientRect();
      el.style.left = (left + r.width > innerWidth ? Math.max(4, innerWidth - r.width - 6) : left) + 'px';
      el.style.top = (top + r.height > innerHeight ? Math.max(4, innerHeight - r.height - 6) : top) + 'px';
    };
    const move = (e) => {
      const inside = second && second.el.contains(document.activeElement);
      const list = [...(inside ? second.el : m).children].filter(z => z.matches('.item:not([aria-disabled])')), i = list.indexOf(document.activeElement);
      const to = { ArrowDown: list[i + 1] || list[0], ArrowUp: list[i - 1] || list[list.length - 1], Home: list[0], End: list[list.length - 1] }[e.key];
      if (to) { e.preventDefault(); if (!inside) shut(); to.focus(); }
      else if (e.key === 'ArrowRight' && i >= 0 && list[i].hasAttribute('aria-haspopup')) { e.preventDefault(); list[i].click(); }
      else if (e.key === 'ArrowLeft' && inside) { e.preventDefault(); shut(true); }
      else if (e.key === 'Tab') { e.preventDefault(); closeMenu(); }
      else if (e.key === 'Escape' && opener && opener.isConnected) opener.focus();
    };
    const draw = (list, label) => {
      const el = h('div.dropdown.menu', { role: 'menu', tabindex: '-1', 'aria-label': label || null, style: { position: 'fixed', left: 0, top: 0, minWidth: label ? '160px' : '220px' } });
      for (const it of list) {
        if (it === '-') { el.appendChild(h('div.sep')); continue; }
        if (!it) continue;
        const open = it.items && ((e) => { show(item, it.items); if (e.detail === 0) second.el.querySelector('.item').focus(); }); // with the keyboard: go to the first one
        const item = h('div.item' + (it.danger ? '.danger' : ''), {
          style: it.disabled ? { opacity: .4, pointerEvents: 'none' } : null,
          ...(it.disabled ? { 'aria-disabled': 'true' } : act(open || (() => { closeMenu(); it.action(); }))),
          ...(it.items ? { 'aria-haspopup': 'menu', 'aria-expanded': 'false' } : {}),
          role: 'menuitem', tabindex: '-1',
        }, h('span', it.label), it.items ? h('span.more', { 'aria-hidden': 'true' }, '▸') : it.sub ? h('span.sub', it.sub) : null);
        if (!label) item.addEventListener('mouseenter', () => { if (it.items) show(item, it.items); else shut(); });
        el.appendChild(item);
      }
      return el;
    };
    const m = draw(items);
    m.addEventListener('keydown', move);
    document.body.appendChild(m);
    place(m, x, y);
    openMenu = m;
    m.focus({ preventScroll: true });
    return m;
  }

  /** first: more items for the top of the menu */
  function personMenu(app, pid, x, y, first) {
    const t = app.tree;
    const p = t.person(pid);
    if (!p) return;
    const bm = t.data.bookmarks.includes(pid);
    menu([
      ...(first || []),
      { label: 'Go to ' + nameText(t, p), action: () => app.go(pid) },
      { label: 'Edit…', sub: 'F2', action: () => app.editPerson(pid) },
      '-',
      { label: 'Show in', items: [
        { label: 'Pedigree', action: () => app.go(pid, 'pedigree') },
        { label: 'Family', action: () => app.go(pid, 'family') },
        { label: 'Tree', action: () => { app.go(pid, 'tree'); app.revealCurrent(); } },
        { label: 'Descendants', action: () => app.go(pid, 'descendants') },
        { label: 'Individual', action: () => app.go(pid, 'individual') },
        { label: 'Timeline', action: () => app.go(pid, 'timeline') },
        { label: 'Relationship', action: () => app.go(pid, 'relationship') },
        { label: 'Map', action: () => FT.Views.map.showLife(app, pid) },
      ] },
      { label: 'Reports…', action: () => app.command('report', { pid }) },
      '-',
      { label: 'Add spouse…', action: () => app.addSpouse(pid) },
      { label: 'Add child…', action: () => app.addChildTo(pid) },
      { label: 'Add parents…', action: () => app.addParents(pid) },
      '-',
      { label: t.meta.homePerson === pid ? '★ Primary individual' : 'Set as primary individual', disabled: t.meta.homePerson === pid, action: () => app.setHome(pid) },
      { label: bm ? 'Remove bookmark' : 'Bookmark', action: () => t.toggleBookmark(pid) },
      '-',
      { label: 'Merge with…', action: () => app.mergePerson(pid) },
      FT.Trees.list.length > 1 ? { label: 'Copy to another tree…', action: () => FT.Trees.copyWindow(pid) } : null,
      { label: 'Delete person…', danger: true, action: () => app.deletePerson(pid) },
    ], x, y);
  }

  // ---------- dialogs ----------
  /** Open a modal. Returns {el, body, close}. opts: {title, narrow, buttons:[{label, primary, danger, left, action(close)}], onClose} */
  function dialog(opts) {
    closeMenu();
    const opener = document.activeElement;
    const body = h('div.body');
    const footer = h('footer');
    let closed = false;
    const close = (result) => {
      if (closed) return;
      closed = true;
      ov.remove();
      if (message && message.err && message.over === ov) clearToast(); // what went wrong in it doesn't matter any more
      if (opener && opener.isConnected && (document.activeElement === document.body || !document.activeElement)) opener.focus({ preventScroll: true });
      document.removeEventListener('keydown', onKey, true);
      if (opts.onClose) opts.onClose(result);
    };
    for (const b of opts.buttons || []) {
      const btn = h('button.btn' + (b.primary ? '.primary' : '') + (b.danger ? '.danger' : '') + (b.left ? '.left' : ''), {
        onclick: () => b.action ? b.action(close) : close(),
      }, b.label);
      footer.appendChild(btn);
    }
    const dlg = h('div.dialog' + (opts.narrow ? '.narrow' : ''), { role: 'dialog', 'aria-modal': 'true', 'aria-label': opts.title || null, tabindex: '-1' },
      h('header', h('span', opts.title || ''), h('button.x', { title: 'Close', onclick: () => opts.cancel ? opts.cancel(close) : close() }, '×')),
      body, (opts.buttons && opts.buttons.length) ? footer : null);
    const ov = h('div.overlay', dlg);
    const onKey = (e) => {
      if ([...document.querySelectorAll('.overlay')].pop() !== ov) return; // only the dialog on top listens
      if (e.key === 'Escape') {
        e.stopPropagation(); opts.cancel ? opts.cancel(close) : close();
      }
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && opts.onEnter) { e.preventDefault(); opts.onEnter(close); }
      if (e.key === 'Tab') {
        const list = [...dlg.querySelectorAll('a[href], button, input, select, textarea, [tabindex="0"], [contenteditable="true"]')].filter(x => !x.disabled && x.getAttribute('tabindex') !== '-1' && x.offsetParent);
        const at = list.indexOf(document.activeElement), next = e.shiftKey ? at - 1 : at + 1;
        if (list.length && (at < 0 || next < 0 || next >= list.length)) { e.preventDefault(); list[e.shiftKey ? list.length - 1 : 0].focus(); }
      }
    };
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(ov);
    // Most dialogs then put the cursor in their own first box
    (footer.querySelector('.btn.primary') || dlg).focus({ preventScroll: true });
    return { el: dlg, body, footer, close };
  }

  /** Simple yes/no. Resolves true/false. */
  function confirm(title, message, okLabel, danger) {
    return new Promise((resolve) => {
      const d = dialog({
        title, narrow: true, onClose: (r) => resolve(!!r),
        buttons: [{ label: 'Cancel' }, { label: okLabel || 'OK', primary: !danger, danger: !!danger, action: (c) => c(true) }],
      });
      d.body.appendChild(h('p', { style: { margin: '4px 0', whiteSpace: 'pre-wrap' } }, message));
    });
  }

  /** Something to read, with only an OK button. Resolves when it is closed. */
  function notice(title, message) {
    return new Promise((resolve) => {
      const d = dialog({ title, narrow: true, onClose: () => resolve(), buttons: [{ label: 'OK', primary: true }] });
      d.body.appendChild(h('p', { style: { margin: '4px 0', whiteSpace: 'pre-wrap' } }, message));
    });
  }

  /** Three-way choice. Resolves the chosen key or null. choices: [{key,label,primary,danger,left}] */
  function choose(title, message, choices) {
    return new Promise((resolve) => {
      const d = dialog({
        title, narrow: true, onClose: (r) => resolve(r == null ? null : r),
        buttons: choices.map(c => ({ label: c.label, primary: c.primary, danger: c.danger, left: c.left, action: (close) => close(c.key) })),
      });
      d.body.appendChild(h('p', { style: { margin: '4px 0', whiteSpace: 'pre-wrap' } }, message));
    });
  }

  let message = null; // the one shown now: { el, err, over: the window it is about, timer }
  // A screen reader says what is put in one of these. They are there from the start, or it wouldn't notice
  const said = { status: h('div', { role: 'status' }), alert: h('div', { role: 'alert' }) };
  document.addEventListener('DOMContentLoaded', () => document.body.append(said.status, said.alert));

  /** A short message at the bottom: one at a time, and it can be closed. An error stays longer, but goes when its window closes or the change is saved */
  function toast(msg, isErr) {
    clearToast();
    const el = h('div.toast' + (isErr ? '.err' : ''), h('span', msg), h('button.toast-x', { type: 'button', title: 'Close', onclick: () => clearToast() }));
    said[isErr ? 'alert' : 'status'].appendChild(el);
    message = { el, err: !!isErr, over: [...document.querySelectorAll('.overlay')].pop() || null };
    message.timer = setTimeout(clearToast, isErr ? 10000 : 5000);
  }
  function clearToast() {
    if (!message) return;
    clearTimeout(message.timer);
    message.el.remove();
    message = null;
  }
  /** What went wrong has been put right */
  function clearError() { if (message && message.err) clearToast(); }

  // ---------- searching people ----------
  /** Search text for a person: all names, nicknames, ID. */
  function searchText(tree, p) {
    const parts = [p.id, ...(p.nicks || []), p.title];
    for (const n of p.names) parts.push(...nameParts(n));
    return fold(parts.filter(Boolean).join(' '));
  }

  /** People in order of surname, then given names, then birth. */
  function byName(tree, people) {
    return people.map(p => ({ p, n: tree.sortName(p) }))
      .sort((a, b) => !a.n.surname - !b.n.surname || collate(a.n.surname, b.n.surname) || collate(a.n.given, b.n.given) || byLife(tree, a.p, b.p)).map(x => x.p);
  }
  /** The order of people with the same name: by birth, then death (those without a date last), then ID. */
  function byLife(tree, a, b) {
    const { compare } = FT.Dates;
    return compare(FT.sortDate(tree.birth(a)), FT.sortDate(tree.birth(b))) || compare(FT.sortDate(tree.death(a)), FT.sortDate(tree.death(b))) || FT.idNum(a.id) - FT.idNum(b.id);
  }
  const collate = new Intl.Collator().compare;

  const nameParts = (n) => [n.prefix, n.given, n.surname, n.suffix, n.surnameFirst ? FT.formatName(n) : '']; // some are shown without a space between the two
  /** Does a word typed fit the person, apart from their other names, nicknames and title? */
  function fitsMain(tree, p, w) {
    const by = /^\d{3,4}$/.test(w) && tree.birth(p);
    return fold([p.id, ...nameParts(p.names[0] || {})].filter(Boolean).join(' ')).includes(w) || (!!by && String(FT.Dates.year(by.date) || '') === w);
  }
  const wordsOf = (query) => fold(query).split(/\s+/).filter(Boolean);

  /** Find people whose names contain every word typed. "smith 1850" also matches birth year.
   * Those whose main name fits come first, then those found by another name. */
  function findPeople(tree, query, limit) {
    const words = wordsOf(query);
    if (!words.length) return [];
    const main = [], other = [];
    for (const p of tree.people()) {
      const txt = searchText(tree, p);
      if (!words.every(w => txt.includes(w) || fitsMain(tree, p, w))) continue;
      (words.every(w => fitsMain(tree, p, w)) ? main : other).push(p);
    }
    const sorted = byName(tree, main).concat(byName(tree, other));
    return limit ? sorted.slice(0, limit) : sorted;
  }

  /** Why someone was found who doesn't have what was typed in their main name: " (Sandywell)", their other name. Only what differs from the main one is said. */
  function foundBy(tree, p, query) {
    const w = wordsOf(query).find(x => !fitsMain(tree, p, x));
    if (!w) return null;
    const first = p.names[0] || {}, n = p.names.slice(1).find(x => fold(nameParts(x).filter(Boolean).join(' ')).includes(w));
    const differs = (k) => !!n[k] && fold(n[k]) !== fold(first[k] || '');
    const text = !n ? (p.nicks || []).concat(p.title || []).find(x => fold(x).includes(w))
      : differs('surname') && !differs('given') ? n.surname : differs('given') && !differs('surname') ? n.given : FT.formatName(n);
    return text ? h('span.muted.found-by', ' (' + oneLine(text) + ')') : null;
  }

  /** Dialog to choose an existing person or make a new one. Resolves {id} | {create:true, name: what was typed} | null */
  function pickPerson(app, opts) {
    opts = opts || {};
    return new Promise((resolve) => {
      let active = 0, results = [];
      const d = dialog({
        title: opts.title || 'Choose a person', narrow: true, onClose: (r) => resolve(r || null),
        buttons: [
          opts.allowNew !== false ? { label: '+ New person', left: true, action: (c) => c({ create: true, name: typedName() }) } : null,
          opts.skipLabel ? { label: opts.skipLabel, action: (c) => c({ skip: true }) } : null,
          { label: 'Cancel' },
        ].filter(Boolean),
      });
      const input = h('input.f', { type: 'text', placeholder: 'Search by name, year or ID…', style: { width: '100%' } });
      const list = h('div.picker-list');
      const exclude = new Set(opts.exclude || []), many = app.tree.people().filter(p => !exclude.has(p.id)).length;
      const typedName = () => (/\d/.test(input.value) ? '' : input.value.trim()); // a year or an ID isn't a name
      const addNew = () => d.close({ create: true, name: typedName() });
      const render = () => {
        clear(list);
        results = findPeople(app.tree, input.value).filter(p => !exclude.has(p.id)).slice(0, 200);
        if (!input.value.trim()) { list.appendChild(h('div.item.muted.none', 'Start typing to search ' + many + (many === 1 ? ' person' : ' people'))); return; }
        if (!results.length) {
          list.appendChild(h('div.item.muted.none', 'No matches'));
          if (opts.allowNew !== false && typedName()) list.appendChild(h('div.item.add.active', { onclick: addNew }, `Add “${typedName()}” as a new person`));
        }
        results.forEach((p, i) => {
          list.appendChild(h('div.item' + (i === active ? '.active' : ''), { onclick: () => d.close({ id: p.id }) },
            h('span', h('span.sexmark.' + p.sex, SEX_MARK[p.sex] || '·'), ' ', nameText(app.tree, p), numberMark(p, true), foundBy(app.tree, p, input.value)),
            h('span.sub', [app.tree.lifespan(p), p.id].filter(Boolean).join(' · '))));
        });
        const now = list.querySelector('.active');
        if (now) now.scrollIntoView({ block: 'nearest' });
      };
      input.addEventListener('input', () => { active = 0; render(); });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') { active = Math.max(0, Math.min(active + 1, results.length - 1)); render(); e.preventDefault(); }
        if (e.key === 'ArrowUp') { active = Math.max(active - 1, 0); render(); e.preventDefault(); }
        if (e.key === 'Enter' && results[active]) { e.preventDefault(); d.close({ id: results[active].id }); } // or the same key press also clicks the button that opened this
        else if (e.key === 'Enter' && list.querySelector('.add')) { e.preventDefault(); addNew(); }
      });
      if (opts.hint) d.body.appendChild(h('p.muted', { style: { marginTop: 0 } }, opts.hint));
      d.body.append(input, list);
      if (opts.initial) input.value = opts.initial;
      render();
      setTimeout(() => input.focus(), 0);
    });
  }

  FT.UI = { labelled, foundBy, clearError, nameText, listName, surnameText, otherName, ownerText, numberText, numberMark, h, act, oneLine, given, lineBox, typed, svg, clear, append, personLink, menu, closeMenu, personMenu, dialog, confirm, notice, choose, toast, soundex, fold, byName, byLife, findPeople, pickPerson, SEX_MARK };
})(window);
