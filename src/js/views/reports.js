/* views/reports.js — the Reports window (Reports menu): choose a report, who it is about and its options, see it as it will be
 * printed, then print it or save it as a file. The reports themselves are made in js/reports/. */
(function (root) {
  'use strict';
  const FT = root.FT;
  const { h, clear, dialog, toast, pickPerson, nameText, numberMark } = FT.UI;
  const { Storage, Prefs, Doc, Reports, ReportKinds, Writers } = FT;

  let showing = null; // { print(), save(format) } while the window is open
  const PX = 96 / 25.4;

  /** kind: a key from kinds.js, or nothing for the one used last. pid: who it is about */
  function open(app, kind, pid) {
    if (showing || !app.tree || !app.tree.count) return;
    const t = app.tree, kept = app.viewState.reports = Object.assign({ options: {}, format: 'pdf', open: true }, app.viewState.reports);
    const st = { kind: ReportKinds.kindOf(kind || kept.kind), pid: t.person(pid) ? pid : app.selected, options: {}, doc: null, html: '' };
    const now = new Date(), copies = new Map();
    /** The tree without what is to be left out: made once for each combination */
    const shared = (tree, o) => {
      const key = `${!!o.hideLiving} ${!!o.excludePrivate}`;
      if (!copies.has(key)) copies.set(key, Doc.treeFor(tree, o));
      return copies.get(key);
    };
    const how = () => ({ name: nameText, units: Prefs.values.units, shared, title: app.treeTitle() });
    const remember = () => {
      kept.kind = st.kind.key;
      // The family and the year belong to this time only, and what is private is left out again next time, to be safe
      kept.options[st.kind.key] = Object.fromEntries(Object.entries(st.options).filter(([k]) => k !== 'family' && k !== 'year' && k !== 'excludePrivate'));
      app.saveViewState();
    };

    const list = h('select.f', { id: 'rep-kind', onchange: () => choose(ReportKinds.KINDS[list.selectedIndex].key) }, ReportKinds.KINDS.map(k => h('option', { value: k.key }, k.label)));
    const who = h('div.rep-who'), options = h('div.rep-options');
    const frame = h('iframe.rep-page', { title: 'Preview', sandbox: 'allow-same-origin', tabindex: '0' }), problem = h('div.rep-problem', { role: 'status' });
    const zoom = h('select.f', { 'aria-label': 'Zoom', onchange: () => fit() }, [['fit', 'Fit width'], ...[25, 50, 75, 100, 150, 200].map(n => [String(n), n + '%'])].map(([v, l]) => h('option', { value: v }, l)));
    const info = h('span.muted'), format = h('select.f', { 'aria-label': 'File format', onchange: () => { kept.format = format.value; app.saveViewState(); drawInfo(); } });
    const openIt = h('input', { type: 'checkbox', checked: kept.open !== false, onchange: () => { kept.open = openIt.checked; app.saveViewState(); } });

    // ---------- the options ----------
    const drawWho = () => {
      const p = t.person(st.pid), needed = !st.kind.anyone || !st.kind.anyone(st.options);
      clear(who).append(...(needed ? [h('div.rep-label', 'Person'), h('div.rep-person', h('span', h('b', nameText(t, p)), numberMark(p), ' ', h('span.years', t.lifespan(p))),
        h('button.btn.small', { type: 'button', onclick: async () => {
          const r = await pickPerson(app, { title: 'Choose a person', allowNew: false });
          if (r && r.id) { st.pid = r.id; st.options.family = ''; drawWho(); drawOptions(); make(); }
          const b = who.querySelector('button');
          if (b) b.focus();
        } }, 'Change…'))] : []));
    };
    const drawOptions = () => {
      const set = (key, value) => { st.options[key] = value; remember(); drawWho(); drawOptions(); const box = options.querySelector(`[data-key="${key}"]`); if (box) box.focus({ preventScroll: true }); make(); };
      const ticks = [], rows = [];
      for (const x of ReportKinds.optionsOf(st.kind)) {
        if (x.when && !x.when(st.options)) continue;
        const v = st.options[x.key], id = 'rep-' + x.key;
        if (!x.values && !x.number && !x.family) { ticks.push(h('label.rep-tick', h('input', { type: 'checkbox', 'data-key': x.key, checked: v, onchange: (e) => set(x.key, e.target.checked) }), ' ', x.label)); continue; }
        let box;
        if (x.number) {
          box = h('input.f', { id, type: 'number', 'data-key': x.key, min: String(x.number[0]), max: String(x.number[1]), value: String(v), onchange: () => {
            const n = Math.round(Number(box.value));
            set(x.key, box.value.trim() && Number.isFinite(n) ? Math.min(x.number[1], Math.max(x.number[0], n)) : v);
          } });
        } else {
          const values = x.family ? families() : x.values;
          if (x.family && values.length < 2) continue;
          box = h('select.f', { id, 'data-key': x.key, onchange: () => set(x.key, values[box.selectedIndex][0]) }, values.map(([a, label]) => h('option', { selected: a === v }, label)));
        }
        rows.push(h('label.rep-label' + (x.family ? '.wide' : ''), { for: id }, x.label), box);
        if (x.family) box.classList.add('wide');
      }
      clear(options).append(h('div.rep-grid', rows), h('div.rep-ticks', ticks));
    };
    const families = () => {
      const tree = shared(t, st.options);
      return tree.person(st.pid) ? Reports.familiesOf(new Doc.Report(tree, { name: nameText }), st.pid).map(x => [x.fam, x.label]) : [];
    };
    const drawFormats = () => {
      const all = Writers.FORMATS.filter(f => f.drawings || st.kind.key !== 'wall');
      clear(format).append(...all.map(f => h('option', { value: f.key, selected: f.key === kept.format }, f.label)));
    };
    const choose = (key) => {
      st.kind = ReportKinds.kindOf(key);
      list.selectedIndex = ReportKinds.KINDS.indexOf(st.kind);
      st.options = ReportKinds.tidy(st.kind, kept.options[st.kind.key], now);
      remember(); drawWho(); drawOptions(); drawFormats(); make();
    };

    // ---------- the preview ----------
    let waiting = 0, keep = null;
    /** Make the report again, once the options have stopped changing */
    const make = () => { clearTimeout(waiting); d.el.setAttribute('aria-busy', 'true'); waiting = setTimeout(draw, 60); };
    const drawInfo = () => {
      const f = Writers.FORMATS.find(x => x.key === format.value), charts = st.doc && !f.charts ? st.doc.blocks.filter(b => b.k === 'chart') : [];
      const without = !charts.length ? '' : charts.some(b => b.alt) ? `. Saved as a table in ${f.label}` : `. The chart isn't included in ${f.label}`;
      info.textContent = st.doc ? (st.doc.info || '') + without : '';
      info.classList.toggle('rep-warn', !!(st.doc && st.doc.warn));
    };
    const draw = () => {
      waiting = 0;
      let wrong = '';
      try {
        st.doc = ReportKinds.build(t, st.kind.key, st.pid, st.options, how());
        st.html = Writers.toHtml(st.doc, st.doc.footer);
      } catch (e) {
        st.doc = null;
        wrong = e.forUser ? e.message : 'This report could not be created: ' + e.message;
        if (!e.forUser) console.error('Could not make the report:', e);
      }
      const at = frame.contentWindow, same = st.kind.key + ' ' + st.pid;
      keep = keep && keep.same === same && at ? { same, y: at.scrollY } : { same, y: 0 };
      problem.textContent = wrong;
      problem.style.display = wrong ? '' : 'none';
      frame.style.visibility = wrong ? 'hidden' : '';
      if (st.doc) frame.srcdoc = st.html;
      drawInfo();
      saveBtn.disabled = !st.doc;
      printBtn.disabled = !st.doc || !Storage.isNative || Array.isArray(st.doc.page.paper); // no printer takes a page of any size
      printBtn.title = st.doc && Array.isArray(st.doc.page.paper) ? 'Save as PDF to have it printed, or choose Multiple sheets' : '';
      d.el.removeAttribute('aria-busy');
    };
    const fit = () => {
      const doc = frame.contentDocument;
      if (!doc || !doc.documentElement || !st.doc) return;
      const room = frame.clientWidth - 18, sheet = (Doc.pageSize(st.doc.page).w + 12) * PX;
      doc.documentElement.style.zoom = zoom.value === 'fit' ? Math.min(1, room / sheet) : Number(zoom.value) / 100;
    };
    frame.addEventListener('load', () => {
      fit();
      const w = frame.contentWindow;
      if (keep && keep.y) w.scrollTo(0, keep.y);
      w.addEventListener('keydown', (e) => { if (e.key === 'Escape') d.close(); }); // the page has the keyboard to itself
      // A link leads to another part of the report. Left to itself it would open the program in here.
      w.addEventListener('click', (e) => {
        const a = e.target.closest && e.target.closest('a[href]'), to = a && w.document.getElementById(a.getAttribute('href').slice(1));
        if (a) e.preventDefault();
        if (to) to.scrollIntoView({ block: 'start' });
      });
    });

    // ---------- print and save ----------
    let busy = false;
    const during = async (what, fn) => {
      if (busy) return;
      if (waiting) { clearTimeout(waiting); draw(); }
      if (!st.doc) return;
      busy = true;
      d.el.setAttribute('aria-busy', 'true');
      try { await fn(st.doc, st.html); } catch (e) { console.error(what, e); toast(what + e.message.replace(/^Error invoking remote method '\w+': (Error: )?/, ''), true); }
      busy = false;
      d.el.removeAttribute('aria-busy');
    };
    const print = () => during('Could not print: ', async (doc, html) => { if (!printBtn.disabled) await Storage.printReport(html, doc.page); });
    const save = (as) => during('Could not save: ', async (doc, html) => {
      const f = Writers.FORMATS.find(x => x.key === (as || format.value));
      const data = f.key === 'pdf' || f.key === 'html' ? html : await f.write(doc, doc.footer);
      const r = await Storage.saveReport(doc.name.replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120), f.key, data, openIt.checked);
      if (r) toast('Saved ' + Storage.baseName(r.path) + (r.problem ? '. ' + r.problem : ''), !!r.problem);
    });

    const d = dialog({ title: 'Reports', onClose: () => { clearTimeout(waiting); watch.disconnect(); showing = null; },
      buttons: [{ label: 'Close' }, { label: 'Print…', action: print }, { label: 'Save…', primary: true, action: () => save() }] });
    d.el.classList.add('rep-dialog');
    const [closeBtn, printBtn, saveBtn] = d.footer.children;
    closeBtn.classList.add('rep-close');
    d.footer.insertBefore(info, closeBtn);
    info.classList.add('left');
    d.footer.insertBefore(h('label.rep-format', 'Save as ', format), saveBtn);
    d.footer.insertBefore(Storage.isNative ? h('label', openIt, ' Open after saving') : h('span'), saveBtn);
    d.body.append(h('div.rep-side', h('label.rep-label', { for: 'rep-kind' }, 'Report'), list, who, options),
      h('div.rep-view', h('div.rep-tools', h('span', 'Preview'), h('span.spacer'), h('label', 'Zoom ', zoom)), h('div.rep-paper', frame, problem)));
    const watch = new ResizeObserver(() => fit());
    watch.observe(frame);
    showing = { print, save };
    choose(st.kind.key);
    list.focus();
  }

  FT.ReportsWindow = { open, get showing() { return showing; } };
})(window);
