/* views/problems.js — the list of possible problems, choosing what to look for, and the marks beside people who have one.
 * What counts as a problem is worked out in js/problems.js. */
(function (root) {
  'use strict';
  const FT = root.FT;
  const { h, clear, dialog, toast, confirm, personLink } = FT.UI;
  const { Problems, Prefs, Settings } = FT;

  // ---------------- problems that were ignored ----------------
  /* Remembered on this computer, by the people's unique IDs. They aren't put in the tree: GEDCOM has no standard place for it. */
  const KEY = 'ft.ignoredProblems';
  let ignored = null;
  function isIgnored(key) {
    if (!ignored) try { const x = JSON.parse(localStorage.getItem(KEY) || '[]'); ignored = new Set(Array.isArray(x) ? x : []); } catch (e) { ignored = new Set(); }
    return ignored.has(key);
  }
  function setIgnored(key, on) {
    isIgnored(key);
    if (on) ignored.add(key); else ignored.delete(key);
    Prefs.edits++; // the marks have to be drawn again
    try { localStorage.setItem(KEY, JSON.stringify([...ignored].slice(-20000))); } catch (e) { toast('This could not be saved on your computer', true); }
  }

  // ---------------- marks beside people ----------------
  const Alerts = {
    /** Someone's problems, apart from ignored ones; none if alerts are off in the settings */
    of(t, pid) {
      if (!Prefs.values.problemAlerts) return [];
      const c = this.cache;
      if (!c || c.tree !== t || c.edits !== t.edits || c.prefs !== Prefs.edits) this.cache = { tree: t, edits: t.edits, prefs: Prefs.edits, finder: Problems.finder(t, Prefs.values), known: new Map() };
      const { finder, known } = this.cache;
      if (!known.has(pid)) known.set(pid, finder.person(pid).filter(x => !isIgnored(x.key)));
      return known.get(pid);
    },
    /** A quiet sign to go before a name, or null */
    mark(t, p) {
      const list = this.of(t, p.id);
      if (!list.length) return null;
      const text = 'Possible problem' + (list.length > 1 ? 's' : '') + ':\n' + list.map(x => x.text).join('\n');
      return h('span.alert-mark', { role: 'img', 'aria-label': text, title: text }, '⚠\uFE0E ');
    },
  };

  // ---------------- the list ----------------
  let view = {}; // the kind shown and how far down, to come back to after looking at someone

  function open(app) {
    const t = app.tree, area = h('div'), kind = h('select.f', { 'aria-label': 'Show' });
    if (view.tree !== t) view = { tree: t, check: '', top: 0 };
    let showAll = false;

    const draw = (at) => { // at: which row the keyboard was on
      const all = Problems.finder(t, Prefs.values).all(), shut = all.filter(x => isIgnored(x.key)).length, listed = showAll ? all : all.filter(x => !isIgnored(x.key));
      const counts = new Map();
      for (const x of listed) counts.set(x.check, (counts.get(x.check) || 0) + 1);
      if (!counts.has(view.check)) view.check = '';
      clear(kind).append(...[['', `All problems (${listed.length})`], ...Problems.CHECKS.filter(c => counts.has(c.key)).map(c => [c.key, `${c.label} (${counts.get(c.key)})`])]
        .map(([value, label]) => h('option', { value, selected: value === view.check }, label)));
      const shown = listed.filter(x => !view.check || x.check === view.check), top = d.body.scrollTop;
      const link = (id, opts) => { const a = personLink(app, id, Object.assign({ view: 'individual', alert: false }, opts)); a.addEventListener('click', (e) => { if (e.target.closest('a')) d.close(); }, true); return a; };
      const row = (x, i) => {
        const off = isIgnored(x.key), edit = async (fn) => { await fn(); draw(i); };
        return h('div.dup' + (off ? '.off' : ''), { 'data-problem': x.key },
          h('div.dup-who', h('div', h('b', link(x.id)), h('span.muted', ' · ' + x.id)), h('div', x.text), x.about.length ? h('div.muted', x.about.map((o, n) => [n ? ' · ' : '', o.label + ': ', link(o.id, { sex: false })])) : null),
          h('div.dup-do', h('button.btn.small', { type: 'button', onclick: () => edit(() => app.editPerson(x.id)) }, 'Edit…'),
            x.fam ? h('button.btn.small', { type: 'button', onclick: () => edit(() => app.editFamily(x.fam)) }, 'Edit family…') : null,
            h('button.btn.small', { type: 'button', 'data-do': 'ignore', title: off ? 'Show this problem again' : 'Don\'t show this problem again', onclick: () => { setIgnored(x.key, !off); draw(i); app.render(); } }, off ? 'Restore' : 'Ignore')));
      };
      clear(area).append(...[
        shown.length ? null : h('p.muted', Problems.CHECKS.some(c => Prefs.values[c.key]) ? 'No problems found.' : 'All checks are turned off. Choose Options… to turn them on.'),
        ...shown.slice(0, 200).map(row),
        shown.length > 200 ? h('p.muted', `Showing the first 200 of ${shown.length}.`) : null,
        shut || showAll ? h('label', h('input', { type: 'checkbox', checked: showAll, onchange: (e) => { showAll = e.target.checked; draw(); } }), ` Show ${shut} ignored`) : null].filter(Boolean));
      d.body.scrollTop = top;
      if (at === undefined) return;
      const rows = area.querySelectorAll('[data-problem]'), next = rows[Math.min(at, rows.length - 1)];
      (next ? next.querySelector('[data-do=ignore]') : d.el).focus({ preventScroll: true });
    };
    kind.addEventListener('change', () => { view.check = kind.value; draw(); d.body.scrollTop = 0; });

    const d = dialog({ title: 'Possible problems', onClose: () => { view.top = top(); },
      buttons: [{ label: 'Options…', left: true, action: () => options(app, () => draw()) }, { label: 'Close', primary: true }] });
    let scrolled = 0;
    const top = () => scrolled; // (the window is already gone when it is asked for)
    d.body.addEventListener('scroll', () => { scrolled = d.body.scrollTop; });
    d.el.classList.add('prob-dialog');
    d.body.append(h('div.prob-top', kind, h('span.muted', 'Click a name to go to that person.')), area);
    draw();
    d.body.scrollTop = scrolled = view.top;
  }

  // ---------------- what to look for ----------------
  /** done(): after closing */
  function options(app, done) {
    const area = h('div');
    const again = () => { if (app.tree) app.render(); };
    const set = async (values) => {
      let problem = '';
      for (const [key, value] of Object.entries(values)) if (Prefs.values[key] !== value) problem = (await Prefs.set(key, value)) || problem;
      again();
      if (problem) toast(problem, true);
    };
    const setAll = async (on) => { await set(Object.fromEntries(Problems.CHECKS.map(c => [c.key, on]))); draw(); };
    const limit = (c, key) => {
      const { min, max } = Settings.LIST[key];
      const words = /Min$/.test(key) ? 'minimum' : /Max$/.test(key) ? 'maximum' : 'limit';
      const box = h('input.f', { type: 'number', min: String(min), max: String(max), step: '1', 'data-key': key, 'aria-label': `${c.label}: ${words}`, onchange: () => {
        const v = box.value.trim() === '' ? NaN : Number(box.value), other = (a, b) => (key.endsWith(a) ? Prefs.values[key.slice(0, -3) + b] : null);
        const problem = !Settings.valid(key, v) ? `Enter a whole number from ${min} to ${max}` : other('Min', 'Max') !== null && v > other('Min', 'Max') ? 'The minimum can\'t be higher than the maximum'
          : other('Max', 'Min') !== null && v < other('Max', 'Min') ? 'The maximum can\'t be lower than the minimum' : '';
        if (problem) { toast(problem, true); box.value = Prefs.values[key]; } else set({ [key]: v });
      } });
      box.value = Prefs.values[key];
      return box;
    };
    const draw = () => {
      clear(area).append(...Problems.CHECKS.map(c => h('div.prob-opt',
        h('label', h('input', { type: 'checkbox', 'data-key': c.key, checked: Prefs.values[c.key], onchange: (e) => set({ [c.key]: e.target.checked }) }), ' ', c.label),
        c.limits ? h('span.prob-limits', c.limits.map(x => (Settings.LIST[x] ? limit(c, x) : h('span', x)))) : null)));
    };
    const d = dialog({ title: 'Problem options', narrow: true, onClose: () => { if (done) done(); }, buttons: [
      { label: 'Restore defaults…', left: true, action: async () => {
        if (!(await confirm('Restore defaults?', 'All problem checks and limits will be reset to their defaults. Ignored problems stay ignored.', 'Restore defaults'))) return;
        await set(Object.fromEntries(Problems.CHECKS.flatMap(c => [c.key, ...(c.limits || [])]).filter(k => Settings.LIST[k]).map(k => [k, Settings.LIST[k].std])));
        draw();
      } }, { label: 'Done', primary: true }] });
    d.el.classList.add('prob-options');
    d.body.append(h('div.prob-top', h('button.btn.small', { type: 'button', onclick: () => setAll(true) }, 'Select all'), h('button.btn.small', { type: 'button', onclick: () => setAll(false) }, 'Clear all')), area,
      h('p.set-note', 'Approximate dates are only reported if no possible date fits. Birth checks don\'t apply to step, adoptive or foster parents.'));
    draw();
  }

  FT.Alerts = Alerts;
  FT.ProblemList = { open, options };
})(window);
