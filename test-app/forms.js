/* For steps.js: fills in the boxes of the person and family forms one at a time, saves, opens the saved file again and compares.
 * inPage runs in the program's window. It finds the boxes by itself, so one that is added to a form is checked too.
 * The trees here are only in memory: nothing is written to a file, and the open tree isn't touched. */
'use strict';

function inPage() {
  const { FT } = window, wrong = [];
  let saves = 0, words = 0;
  const reopen = (tree) => new FT.Tree(FT.Gedcom7.readTreeFile(FT.Gedcom7.exportGedcom7(tree)).data);
  /** The program with another tree, which goes to nobody */
  const appOf = (tree) => Object.create(FT.app, Object.fromEntries(Object.entries({ tree, forms: [], syncDirty() {}, go(id) { this.went = id; } }).map(([k, value]) => [k, { value, writable: true }])));
  const top = () => [...document.querySelectorAll('.dialog')].pop();
  const press = (el, label) => { const b = [...el.querySelectorAll('button')].find(x => x.textContent.trim() === label); if (!b) throw new Error('No button: ' + label); b.click(); };

  // ---------- the boxes of a form ----------
  const TYPED = 'input:not([type=checkbox], [type=radio]), textarea', ALL = `${TYPED}, input, select, [contenteditable=true], button.flip`;
  const seen = (x) => x.getClientRects().length > 0;
  /** Every box, by what it is for: "event 2: Date". Those that nobody can use now have shown: false */
  function boxes(form) {
    const out = new Map(), rows = [...form.querySelectorAll('tr.ev-row')], names = [...form.querySelectorAll('table.names tr')], notes = [...form.querySelectorAll('.note-area')].filter(x => !x.closest('tr'));
    for (const el of form.querySelectorAll(ALL)) {
      let row = el.closest('tr');
      while (row && row.matches('.note-row')) row = row.previousElementSibling;
      const label = el.matches('.flip') ? 'Order' : el.getAttribute('aria-label') || (el.labels && el.labels[0] && el.labels[0].textContent.trim());
      if (!label) throw new Error('A box without a label: ' + el.outerHTML);
      const at = rows.includes(row) ? `event ${rows.indexOf(row) + 1}: ` : names.includes(row) ? `name ${names.indexOf(row) + 1}: ` : notes.includes(el) ? `note ${notes.indexOf(el) + 1}: ` : '';
      let key = at + label;
      if (out.has(key)) throw new Error('Two boxes are called ' + key);
      out.set(key, { key, label, el, shown: seen(el) && !el.disabled });
    }
    return out;
  }
  const valueOf = (el) => (el.matches('.flip') ? el.title : el.isContentEditable ? el.innerText.trim() : /^(checkbox|radio)$/.test(el.type) ? el.checked : el.value);
  const state = (form) => Object.fromEntries([...boxes(form)].map(([k, b]) => [k, valueOf(b.el)]));
  const isDate = (b) => /^(Date|Sort as)$/.test(b.label);
  /** Something a box can hold, unlike what is in any other: with an accent, and what has a meaning in the file */
  const fresh = (b) => { const n = ++words; return isDate(b) ? `${n % 28 + 1} Jun ${1700 + n % 200}` : b.el.isContentEditable || b.el.tagName === 'TEXTAREA' ? `@Wörd ${n} & <i>\nline "two"` : `@Wörd ${n} "é" & <i>`; };
  function put(b, value) {
    const { el } = b, say = (...types) => { for (const x of types) el.dispatchEvent(new Event(x, { bubbles: true })); };
    if (el.matches('.flip') || /^(checkbox|radio)$/.test(el.type)) { el.click(); return; }
    if (el.isContentEditable) { el.textContent = ''; if (value) for (const line of value.split('\n')) { const d = document.createElement('div'); d.textContent = line; el.append(d); } say('input'); return; }
    el.value = value;
    if (el.tagName === 'SELECT') say('change'); else { say('input', 'change'); el.dispatchEvent(new Event('blur')); }
  }
  /** What can be put in it: each other choice, or something new and (if it has something now) nothing */
  function options(b) {
    const { el } = b;
    if (el.tagName === 'SELECT') return [...el.options].filter(o => !o.disabled && o.value !== el.value).map(o => o.value);
    if (el.matches('.flip') || el.type === 'checkbox') return [!el.checked];
    if (el.type === 'radio') return el.checked ? [] : [true];
    return valueOf(el) ? [fresh(b), ''] : [fresh(b)];
  }

  // ---------- opening, saving and opening again ----------
  const person = (id) => (app) => app.editPerson(id), family = (id) => (app) => app.editFamily(id), nobody = (app) => app.addPerson();
  /** Notes, and "Sort as" and Private, are behind buttons */
  const unfold = (form) => { for (const x of form.querySelectorAll('button[title="Add a note"], button[title="More options"]')) x.click(); };
  /** Open a form, change something in it and save. Returns the program it was done in, and what the form showed when it was saved */
  async function save(tree, open, change) {
    const app = appOf(tree), done = open(app), form = top();
    unfold(form);
    change(form);
    const before = state(form);
    form.querySelector('footer .primary').click();
    if (document.contains(form)) throw new Error('The form could not be saved: ' + [...document.querySelectorAll('.overlay header, .toast')].map(x => x.textContent).join(' / '));
    await done;
    saves++;
    return { app, before };
  }
  /** Open a form, look at it and close it again. prepare(form): something to do first */
  async function look(tree, open, fn, prepare) {
    const done = open(appOf(tree)), form = top();
    if (prepare) { prepare(form); unfold(form); }
    const found = fn(form);
    press(form, 'Cancel');
    await new Promise(r => setTimeout(r)); // it closes, or asks, a moment later
    if (document.contains(form)) press(top(), 'Discard');
    await done;
    return found;
  }
  const read = (tree, open) => look(tree, open, state);
  const differ = (a, b, but) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => a[k] !== b[k] && !but(k)).map(k => `${k}: ${JSON.stringify(a[k])} became ${JSON.stringify(b[k])}`);
  /** What a form shows when it is opened again. Notes with nothing in them aren't kept, nor are the empty birth and death that the form for a new person starts with */
  function withoutEmpty(form, isNew) {
    const rows = new Map();
    for (const [k, v] of Object.entries(form)) { const m = /^event (\d+): (.*)$/.exec(k); if (m) { if (!rows.has(m[1])) rows.set(m[1], {}); rows.get(m[1])[m[2]] = v; } }
    const notes = Object.entries(form).filter(([k]) => /^note /.test(k)), written = notes.filter(([, v]) => v);
    const used = [...rows.values()].filter(r => !isNew || Object.entries(r).some(([k, v]) => k !== 'Event' && v));
    return Object.assign(Object.fromEntries(Object.entries(form).filter(([k]) => !/^(event|note) /.test(k))), ...written.map(([, v], i) => ({ [`note ${i + 1}: Note`]: v })), ...used.map((r, i) => Object.fromEntries(Object.entries(r).map(([k, v]) => [`event ${i + 1}: ${k}`, v]))));
  }
  const derived = (k) => k === 'Yes' || k === 'No'; // Living follows from the dates

  /** Change one box, save, open the file again: that box has what was put in it, and the others have what they had.
   * also(key, value): another box that may change with it. Returns the tree from the file */
  async function one(what, tree, open, key, value, prepare, also) {
    const was = await save(tree, open, (form) => { if (prepare) prepare(form); const b = boxes(form).get(key); if (!b) throw new Error(what + ' has no ' + key); put(b, value); });
    const id = was.app.went, next = reopen(was.app.tree), now = await read(next, id ? person(id) : open);
    for (const x of differ(withoutEmpty(was.before, !!id), now, (k) => k !== key && (derived(k) || (also && also(k, value))))) wrong.push(`${what}, ${key} = ${JSON.stringify(value)}: ${x}`);
    return next;
  }

  /** The differences between two records, as the names of what is different: "events.2.date" */
  function paths(a, b, at, out) {
    if (JSON.stringify(a) === JSON.stringify(b)) return out;
    if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) paths(a[k], b[k], at ? at + '.' + k : k, out);
    else out.push(at);
    return out;
  }

  return { FT, wrong, reopen, appOf, top, press, boxes, options, put, fresh, save, read, one, unfold, person, family, nobody, look, differ, derived, paths, isDate, count: () => saves };
}

module.exports = { inPage };
