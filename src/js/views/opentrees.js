/* views/opentrees.js — the trees that are open, up to four, with a tab for each above the top bar, and the window for copying people
 * from one to another (see transfer.js). A tab only shows once there are two.
 * Everything else in the program is about one tree: the one whose tab is chosen, which is in `app` (app.tree, app.path, app.current...).
 * When another is chosen, what `app` has about the first is put away here, and what it had about the other is put back. */
(function (root) {
  'use strict';
  const FT = root.FT;
  const { h, clear, dialog, toast, nameText, numberMark } = FT.UI;
  const { Storage, Transfer } = FT;

  const MOST = 4;
  const people = (n) => n.toLocaleString() + (n === 1 ? ' person' : ' people');
  /** What `app` has about a tree, as it is before one is opened. `view` is kept too, but a new tab starts with the view that is on the screen */
  const fresh = () => ({ tree: null, path: null, origin: null, newName: null, current: null, history: [], histPos: -1, famChoice: {}, parentChoice: {}, highlight: null,
    lastCitation: null, lastPictures: [], sourceFind: '', sourceShown: null, recentPeople: [], treeColor: '', findText: '', _descCollapsed: null, _nlScroll: 0, _nlScrollX: 0 });
  // The choices in app.viewState that are about people of one tree
  const CHOICES = [['relationship', 'other'], ['pedigree', 'alt'], ['namelist', 'f'], ['map', 'filter']];

  const Trees = {
    MOST,
    /** [{ slot, kept, choices, seq, recovered, hasRecovery, unsub }], in the order of the tabs.
     * slot: 1 to 4, for its recovery copy; seq goes up with every change; recovered: the seq of the last copy */
    list: [],
    active: null,
    starting: false, // while the trees from last time are being opened
    badSlots: new Set(), // recovery copies that couldn't be read, and stay where they are

    init(app) {
      this.app = app;
      this.el = document.getElementById('trees');
      this.atStart = { file: app.viewState.treeFile, choices: this.choices() }; // for the same tree, when it is opened again
      this.bindDrag();
    },

    /** Where what is known about an open tree is: { tree, path, current... } */
    of(doc) { return doc === this.active ? this.app : doc.kept; },
    /** The one with this file, if it is open */
    withPath(path) { return (path && this.list.find(d => (this.of(d).path || '').toLowerCase() === path.toLowerCase())) || null; },
    anyDirty() { return this.list.some(d => { const t = this.of(d).tree; return !!t && t.dirty; }); },
    title(doc) { const t = this.of(doc).tree; return (t && t.meta.title) || 'Family Tree'; },
    /** Its title. If another has the same title, its file name instead (at the end of a long title it would be cut off), with the folder if that is the same too */
    name(doc) {
      const title = this.title(doc), same = this.list.filter(d => d !== doc && this.title(d) === title), file = (d) => Storage.baseName(this.of(d).path || '').replace(/\.[^.]+$/, '');
      if (!same.length) return title;
      if (!file(doc)) return title + ' (not saved yet)';
      const folder = this.of(doc).path.split(/[\\/]/).slice(-2, -1)[0];
      return file(doc) + (folder && same.some(d => file(d).toLowerCase() === file(doc).toLowerCase()) ? ` (${folder})` : '');
    },
    /** Can another be opened? If not, says so */
    room() {
      if (this.list.length < MOST) return true;
      toast(`You can have up to ${MOST} trees open at once. Close one first.`, true);
      return false;
    },

    choices() { const vs = this.app.viewState; return Object.fromEntries(CHOICES.map(([view, key]) => [view, vs[view] && vs[view][key]])); },
    setChoices(from) {
      const vs = this.app.viewState;
      for (const [view, key] of CHOICES) {
        if (from && from[view]) (vs[view] = vs[view] || {})[key] = from[view];
        else if (vs[view]) delete vs[view][key];
      }
    },

    /** Put away what `app` has about the tree that is shown */
    keep() {
      const doc = this.active, app = this.app;
      if (!doc) return;
      doc.kept = Object.fromEntries([...Object.keys(fresh()), 'view'].map(k => [k, app[k]]));
      doc.choices = this.choices();
      doc.search = FT.Sidebar.search.value;
      doc.scroll = app.el.main.scrollTop;
    },
    /** A new tab, with nothing in it yet: app.setTree comes next */
    add() {
      this.keep();
      const free = Array.from({ length: MOST }, (_, i) => i + 1).filter(n => !this.list.some(d => d.slot === n)), slot = free.find(n => !this.badSlots.has(n)) || free[0];
      this.list.push(this.active = { slot, kept: null, seq: 0, recovered: null, hasRecovery: false, unsub: null });
      Object.assign(this.app, fresh());
      FT.Sidebar.search.value = '';
      return this.active;
    },
    /** Show an open tree. Nothing may be being filled in: see go */
    show(doc) {
      if (doc === this.active) return;
      const app = this.app;
      this.keep();
      this.active = doc;
      Object.assign(app, fresh(), doc.kept);
      this.setChoices(doc.choices);
      app.noteViewTree();
      localStorage.setItem('ft.view', app.view);
      FT.Sidebar.search.value = doc.search || '';
      if (!app.current || !app.tree.person(app.current)) app.current = app.tree.meta.homePerson || app.tree.personIds()[0] || null; // changed while another was shown
      Storage.setTreePath(app.path, app.origin);
      FT.Look.tree(app.treeColor);
      app.showTreeColor();
      this.note();
      app.render();
      app.el.main.scrollTop = doc.scroll || 0;
    },
    /** The same, once any form is finished with. Resolves false if it isn't */
    async go(doc) {
      if (doc === this.active) return true;
      if (!(await this.app.finishForms()) || !this.list.includes(doc)) return false;
      this.show(doc);
      return true;
    },
    step(by) {
      const n = this.list.length;
      if (n > 1) this.go(this.list[(this.list.indexOf(this.active) + by + n) % n]);
    },
    /** Close a tree, after asking about unsaved changes */
    async close(doc) {
      if (!doc || this.closing) return;
      this.closing = true;
      const was = this.active;
      try {
        // Another one with nothing to save closes where it is, and what is being done in this one goes on
        if (doc !== was && !this.of(doc).tree.dirty) { this.drop(doc); this.changed(); this.note(); return; }
        if (!(await this.go(doc)) || !(await this.app.confirmDiscard()) || this.active !== doc) return;
        this.remove(doc, was);
      } finally { this.closing = false; }
    },
    drop(doc) {
      if (doc.unsub) doc.unsub();
      if (doc.hasRecovery) Storage.clearRecovery(doc.slot);
      this.list.splice(this.list.indexOf(doc), 1);
    },
    /** Close the one that is shown. then: the one to show next, if it is still open */
    remove(doc, then) {
      const app = this.app, at = this.list.indexOf(doc);
      this.drop(doc);
      this.active = null;
      Object.assign(app, fresh());
      app.syncDirty();
      const next = (this.list.includes(then) && then) || this.list[at] || this.list[at - 1];
      if (next) { this.show(next); return; }
      Storage.setTreePath(null);
      FT.Look.tree('');
      FT.Sidebar.search.value = '';
      this.note();
      app.render();
    },

    /** Tell the program which are open, to open them again next time */
    note() { if (!this.starting) Storage.setOpenTrees(this.list.map(d => this.of(d).path).filter(Boolean), this.app.path); },
    /** One that isn't shown was changed */
    changed() { this.app.syncDirty(); this.draw(); },

    // ---------- the tabs ----------
    draw() {
      const el = this.el, had = el.contains(document.activeElement);
      clear(el);
      el.hidden = this.list.length < 2;
      if (el.hidden) return;
      el.append(h('div.tree-tabs', { role: 'tablist', 'aria-label': 'Open trees' }, this.list.map((doc) => {
        const x = this.of(doc), on = doc === this.active, name = this.name(doc), dirty = !!x.tree && x.tree.dirty;
        const tab = h('div.tree-tab' + (on ? '.active' : ''), { onauxclick: (e) => { if (e.button === 1) { e.preventDefault(); this.close(doc); } } },
          h('button.tree-name', { role: 'tab', 'aria-selected': String(on), tabindex: on ? '0' : '-1', title: (x.path || 'Not saved yet') + (dirty ? '\nUnsaved changes' : ''), onclick: () => this.go(doc),
            onkeydown: (e) => {
              const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key], all = [...el.querySelectorAll('.tree-name')], to = by && all[(all.indexOf(e.currentTarget) + by + all.length) % all.length];
              if (to && !e.altKey) { e.preventDefault(); to.focus(); }
            } },
          x.treeColor ? h('span.tree-dot', { style: { background: x.treeColor } }) : null, dirty ? h('span.dirty', '● ') : null, h('span.tree-title', name)),
          h('button.tree-x', { title: 'Close tree' + (on ? ' (Ctrl+W)' : ''), 'aria-label': 'Close ' + name, onclick: () => this.close(doc) }, '×'));
        if (!on) this.takeDrop(tab, doc);
        return tab;
      })), h('button.tree-add', { title: 'Open another tree (Ctrl+O)', 'aria-label': 'Open another tree', onclick: () => this.app.command('open') }, '＋'));
      if (had) el.querySelector('.active .tree-name').focus();
    },

    // ---------- dragging someone to another tree ----------
    bindDrag() {
      // Only what is pressed is made draggable, and only while there is another tree to drag it to
      document.addEventListener('mousedown', (e) => {
        if (this.pressed) { this.pressed.host.removeAttribute('draggable'); this.pressed = null; }
        const on = e.button === 0 && this.list.length > 1 && e.target.closest && e.target.closest('[data-drag], [data-pid]');
        if (!on || on.closest('.overlay') || e.target.closest('button, input, textarea, select')) return;
        const host = on.ownerSVGElement ? on.ownerSVGElement.parentElement : on; // (part of a drawing can't be dragged, only what it is in)
        host.draggable = true;
        this.pressed = { host, pid: on.dataset.drag || on.dataset.pid };
      }, true);
      document.addEventListener('dragstart', (e) => {
        const { pressed } = this, t = this.app.tree, p = pressed && this.list.length > 1 && pressed.host.contains(e.target) && t.person(pressed.pid);
        if (!p) return;
        this.dragged = { pid: p.id, tree: t };
        e.dataTransfer.clearData(); // (a link would also bring its address)
        e.dataTransfer.setData('application/x-familytree-person', p.id);
        e.dataTransfer.effectAllowed = 'copy';
        // Their name goes with the mouse, not a picture of the whole chart
        if (this.chip) this.chip.remove();
        const chip = this.chip = h('div.drag-name', nameText(t, p));
        document.body.append(chip);
        e.dataTransfer.setDragImage(chip, -12, -8);
        setTimeout(() => chip.remove());
        this.el.classList.add('taking');
      });
      document.addEventListener('dragend', () => { if (this.chip) this.chip.remove(); this.dragged = null; this.el.classList.remove('taking'); });
    },
    takeDrop(tab, doc) {
      tab.addEventListener('dragover', (e) => { if (!this.dragged) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; tab.classList.add('over'); });
      tab.addEventListener('dragleave', (e) => { if (!tab.contains(e.relatedTarget)) tab.classList.remove('over'); });
      tab.addEventListener('drop', (e) => {
        tab.classList.remove('over');
        const d = this.dragged;
        if (!d || d.tree !== this.app.tree) return;
        e.preventDefault(); e.stopPropagation();
        this.dragged = null;
        this.el.classList.remove('taking');
        this.copyWindow(d.pid, doc);
      });
    },

    // ---------- copying ----------
    /** doc: the tree to copy to, if it was chosen already */
    async copyWindow(pid, doc) {
      const app = this.app, t = app.tree;
      if (this.list.length < 2) { toast('Open another tree first (File > Open)', true); return; }
      if (!(await app.finishForms()) || app.tree !== t || !t.person(pid)) return;
      const others = this.list.filter(d => d !== this.active), p = t.person(pid), without = (app.viewState.copy || {}).without || [];
      const to = h('select.f', { id: 'copy-to' }, others.map((d, i) => h('option', { value: String(i) }, this.name(d))));
      if (doc) to.value = String(others.indexOf(doc));
      const who = h('select.f', { id: 'copy-who' }, Transfer.WHO.map(x => h('option', { value: x.key }, x.label)));
      const count = h('p.muted.exp-hint', { role: 'status' }), hint = h('p.muted.exp-hint.exp-under');
      const ticks = Object.fromEntries(Transfer.PARTS.map(x => { const box = h('input', { type: 'checkbox', checked: !without.includes(x.key), 'data-part': x.key }); return [x.key, { box, row: h('label.rep-tick', box, ' ', x.label) }]; }));
      const alike = h('div.copy-alike', { hidden: true }), finders = new Map(), found = new Map(), chosen = new Map(); // chosen: by tree, who was said to be who there
      let ids = null, closed = false, busy = false;
      const target = () => others[+to.value];
      const draw = () => {
        const there = this.of(target()), name = this.name(target());
        ids = Transfer.peopleFor(t, who.value, pid);
        const known = Transfer.alreadyThere(t, there.tree, ids), old = known.size;
        if (!finders.has(there.tree)) { finders.set(there.tree, FT.Match.between(t, there.tree)); chosen.set(there.tree, new Map()); }
        const different = FT.Tidy.different(), same = chosen.get(there.tree), look = to.value + who.value;
        if (!found.has(look)) found.set(look, finders.get(there.tree)(ids, known).filter(x => !different.has(x.key))); // (slow in a very large tree, and drawn again with every tick)
        const pairs = found.get(look);
        for (const [id, x] of same) if (!pairs.some(q => q.id === id && q.there === x)) same.delete(id);
        const n = ids.size - old - same.size;
        count.textContent = !n ? (ids.size === 1 ? 'This person is' : 'All of these people are') + ` already in "${name}".`
          : `${people(n)} will be copied.` + (old + same.size ? ` ${(old + same.size).toLocaleString()} already in "${name}" won't be copied again, but new relatives will be linked to them.` : '');
        d.footer.querySelector('.primary').disabled = !n;
        // Those who look like someone there: copied as well, unless they are said to be the same person
        const about = (tree, id) => { const q = tree.person(id), years = tree.lifespan(q); return nameText(tree, q) + (years ? ` (${years})` : ''); };
        const set = (x, on) => { if (on) same.set(x.id, x.there); else same.delete(x.id); };
        const shown = pairs.slice(0, 200), top = alike.scrollTop, focus = alike.contains(document.activeElement) && document.activeElement.dataset.same;
        alike.hidden = !pairs.length;
        clear(alike).append(...!pairs.length ? [] : [h('p', h('b', pairs.length === 1 ? 'Possible duplicate' : `${pairs.length.toLocaleString()} possible duplicates`), `. Tick anyone who is the same person as in "${name}", so they aren't copied again.`),
          ...[shown.length > 1 ? h('label.rep-tick', h('input', { type: 'checkbox', 'data-same': 'all', checked: shown.every(x => same.has(x.id)), onchange: (e) => { for (const x of shown) set(x, e.target.checked); draw(); } }), ' Select all') : null].filter(Boolean),
          ...shown.map(x => h('label.rep-tick', h('input', { type: 'checkbox', 'data-same': x.id, checked: same.has(x.id), onchange: (e) => { set(x, e.target.checked); draw(); } }), ' ',
            h('span', about(t, x.id), ' = ', about(there.tree, x.there), h('span.muted', ` ${x.level}: ${x.reasons.join(', ')}`)))),
          ...pairs.length > shown.length ? [h('p.muted', `Showing the first ${shown.length} of ${pairs.length.toLocaleString()}.`)] : []]);
        alike.scrollTop = top;
        if (focus) alike.querySelector(`[data-same="${focus}"]`).focus();
        // They go in the media folder beside the other tree's file, so it needs to have one
        const noFile = Storage.isNative && !there.path;
        ticks.media.box.disabled = noFile;
        hint.textContent = noFile ? `To include photos and files, save "${name}" first.` : '';
      };
      const copy = async (close) => {
        if (busy) return;
        busy = true;
        const dest = target(), there = this.of(dest), { tree, path } = there, name = this.name(dest);
        const parts = Object.fromEntries(Object.entries(ticks).map(([k, x]) => [k, x.box.checked && !x.box.disabled]));
        app.viewState.copy = { without: Object.keys(ticks).filter(k => !ticks[k].box.checked) };
        app.saveViewState();
        d.footer.querySelector('.primary').disabled = true;
        const same = new Map(chosen.get(tree));
        try {
          let files = new Map(), missing = 0;
          const list = parts.media ? Transfer.filesFor(t, tree, ids, parts, same) : [];
          if (list.length) {
            count.textContent = 'Copying files…';
            const r = await Storage.copyMediaTo(app.path || app.origin, path, list);
            if (closed || !r) return; // cancelled meanwhile
            files = new Map(r.files); missing = r.missing;
          }
          const r = Transfer.copyPeople(t, tree, ids, { parts, files, same });
          close();
          toast(`Copied ${people(r.added.length)} to "${name}"` + (missing ? `. ${missing === 1 ? '1 file' : missing.toLocaleString() + ' files'} could not be found.` : ''), !!missing);
        } catch (e) {
          if (closed) return;
          close();
          if (!e.forUser) console.error('Could not copy:', e);
          toast('Could not copy: ' + e.message.replace(/^Error invoking remote method '\w+': (Error: )?/, ''), true);
        }
      };
      const d = dialog({ title: 'Copy to another tree', narrow: true, onClose: () => { closed = true; if (busy) Storage.cancelWork(); }, buttons: [{ label: 'Cancel' }, { label: 'Copy', primary: true, action: copy }] });
      d.el.classList.add('exp-dialog');
      const row = (label, box, ...more) => [h('label.rep-label', { for: box.id }, label), h('div', box, more)];
      d.body.append(h('div.exp-grid', h('div.rep-label', 'Person'), h('div.rep-person', h('span', h('b', nameText(t, p)), numberMark(p), ' ', h('span.years', t.lifespan(p)))),
        row('Copy to', to), row('People', who, count),
        h('div.rep-label', 'Include'), h('div.exp-parts', { role: 'group', 'aria-label': 'Include' }, Object.values(ticks).map(x => x.row), hint)), alike);
      to.addEventListener('change', draw);
      who.addEventListener('change', draw);
      draw();
      who.focus();
    },
  };

  FT.Trees = Trees;
})(window);
