/* app.js — the main window: top bar, tabs, the views, and every command
 * (open/save, navigation, adding relatives, undo...).
 * With several trees open, all of this is about the one whose tab is chosen: see views/opentrees.js. */
(function (root) {
  'use strict';
  const FT = root.FT;
  const { h, clear, personLink, toast, confirm, choose, pickPerson, nameText, ownerText, numberMark } = FT.UI;
  const { Storage, Trees } = FT;
  const Dates = FT.Dates;

  /** What went wrong, without what Electron puts in front of an error from main.js */
  const reason = (e) => e.message.replace(/^Error invoking remote method '\w+': (Error: )?/, '');

  const VIEW_ORDER = ['pedigree', 'family', 'tree', 'namelist', 'descendants', 'individual', 'timeline', 'relationship', 'sources', 'map'];

  const app = {
    tree: null,
    path: null,
    current: null,
    view: 'family',
    history: [],
    histPos: -1,
    famChoice: {}, // which spouse family to show per person in the Family view
    parentChoice: {}, // and which set of parents
    highlight: null, // the person highlighted in the Family view, if not the one it is about: { on: that one, id }
    viewState: {}, // per-view settings (e.g. Name List sort)
    forms: [], // edit forms open now (see "forms being filled in")

    // ---------- start-up ----------
    async init() {
      let problem = ''; // first, because everything below depends on the settings
      try { problem = await FT.Prefs.load(); } catch (e) { console.error('Could not read the settings:', e); }
      this.buildChrome();
      this.bindKeys();
      Storage.onMenu((cmd, arg) => this.command(cmd, arg));
      Storage.onCloseRequest(() => this.requestClose());
      root.addEventListener('beforeunload', (e) => { if (!Storage.isNative && (Trees.anyDirty() || this.forms.some(f => f.changed()))) { e.preventDefault(); e.returnValue = ''; } });
      this.bindDrop();
      let rz;
      root.addEventListener('focus', () => FT.Sidebar.drawDay()); // it may be another day by now
      root.addEventListener('resize', () => { FT.Sidebar.resized(); clearTimeout(rz); rz = setTimeout(() => this.relayout(), 200); });
      try { this.viewState = JSON.parse(localStorage.getItem('ft.viewState') || '{}'); } catch (e) { this.viewState = {}; }
      const { startView } = FT.Prefs.values, first = startView === 'last' ? localStorage.getItem('ft.view') : startView;
      if (VIEW_ORDER.includes(first)) this.view = first;
      Trees.init(this);
      Trees.starting = true;
      const restored = await this.offerRecovery();
      setInterval(() => this.writeRecovery(), 60000);
      FT.program.version = await Storage.version().catch(() => '');
      try {
        const s = await Storage.startup(!!restored), view = this.view;
        for (const f of s.files) {
          if (f.path && Trees.withPath(f.path)) continue; // restored
          this.view = view;
          this.loadFile(f);
        }
        const first = (s.asked || !restored) && Trees.withPath(s.active) || restored || Trees.active;
        if (first) Trees.show(first);
      } catch (e) { toast('Could not reopen the last file: ' + e.message, true); }
      Trees.starting = false;
      Trees.note();
      if (!this.tree) this.render();
      FT.PlaceMap.prepare();
      if (problem) FT.UI.notice('Your settings', problem);
    },

    /** The room for the view has changed: draw again the ones that are made to fit it. */
    relayout() {
      if (!this.tree || !['pedigree', 'timeline', 'namelist'].includes(this.view)) return;
      if (!document.querySelector('.overlay')) { this.render(); return; }
      if (this._relayoutLater) return;
      // Not under an open window: once the last one has closed
      this._relayoutLater = new MutationObserver(() => {
        if (document.querySelector('.overlay')) return;
        this._relayoutLater.disconnect();
        this._relayoutLater = null;
        this.relayout();
      });
      this._relayoutLater.observe(document.body, { childList: true });
    },

    // ---------- recovery of unsaved changes ----------
    /** Every minute while there are unsaved changes, keep a copy the program can restore after a crash or power cut. */
    writeRecovery() {
      if (!Storage.isNative) return;
      for (const doc of Trees.list) {
        const { tree: t, path, newName, origin } = Trees.of(doc);
        if (t && t.dirty) {
          if (doc.recovered === doc.seq) continue; // nothing new since the last copy
          const seq = doc.seq;
          doc.hasRecovery = true;
          doc.recovered = seq; // (so the next minute doesn't start another if this one isn't finished)
          const failed = (why) => { // tried again in a minute
            if (doc.recovered === seq) doc.recovered = null;
            doc.failures = (doc.failures || 0) + 1;
            if (doc.failures === 2) toast(`Your unsaved changes to "${this.treeTitle(Trees.of(doc))}" can't be autosaved: ${why}. Save your tree to keep them.`, true);
          };
          let text;
          try { text = FT.Gedcom7.exportGedcom7(t); } catch (e) { console.error('Could not keep a recovery copy:', e); failed(reason(e)); continue; }
          Storage.saveRecovery(doc.slot, text, { title: this.treeTitle(Trees.of(doc)), newName, path, origin }).then((why) => { if (why) failed(why); else doc.failures = 0; }, (e) => failed(reason(e)));
        } else if (doc.hasRecovery) {
          Storage.clearRecovery(doc.slot);
          doc.hasRecovery = false;
          doc.recovered = null;
        }
      }
    },

    /** At start-up: if the program closed without saving last time, offer to bring those changes back, for each tree that had some.
     * Returns the first that was restored, or null. */
    async offerRecovery() {
      const list = await Storage.recovery();
      for (const x of list) Trees.badSlots.add(x.slot); // until they are dealt with, no other tree uses their place
      let first = null;
      for (const x of list) { const doc = await this.offerOne(x); first = first || doc; }
      return first;
    },
    async offerOne(info) {
      const { slot } = info;
      const when = new Date(info.time).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
      let r = null;
      while (!r) r = await choose('Restore unsaved changes?', // Escape isn't an answer: ask until one is chosen
        `FamilyTree closed before your latest changes to "${info.title || 'your tree'}" were saved. Do you want to restore them?\n\nLast autosaved: ${when}`,
        [{ key: 'discard', label: 'Discard', danger: true }, { key: 'restore', label: 'Restore', primary: true }]);
      if (r === 'discard') { Storage.clearRecovery(slot); Trees.badSlots.delete(slot); return null; }
      const rec = await Storage.restoreRecovery(slot);
      if (!rec || rec.error || !rec.text || !this.load(rec.text, rec.path)) {
        toast((rec && rec.error) || 'The unsaved changes could not be restored. A copy is still in the recovery folder.', true);
        return null;
      }
      this.newName = rec.path ? null : (rec.newName || null);
      if (!rec.path && !/^1 _TITLE /m.test(rec.text)) this.tree.data.meta.title = ''; // a new tree that hasn't been named
      if (rec.origin) { this.origin = rec.origin; Storage.setTreePath(null, rec.origin); }
      this.tree.dirty = true;
      // What is unsaved is what differs from the file. With no file (or one that can't be read), that is everything
      let saved = FT.Tree.emptyData();
      saved.meta.title = this.tree.meta.title;
      try { if (rec.saved) saved = FT.Gedcom7.readTreeFile(rec.saved, { title: Storage.baseName(rec.path).replace(/\.[^.]+$/, '').replace(/_+/g, ' ') }).data; } catch (e) { console.error('Could not compare with the saved tree:', e); }
      this.tree.setSaved(JSON.stringify(new FT.Tree(saved).data));
      this.syncDirty();
      Storage.recoveryRestored(slot);
      Trees.badSlots.delete(slot);
      const doc = Trees.active; // its copy is still the one in that place
      Object.assign(doc, { slot, hasRecovery: true, recovered: doc.seq });
      this.render();
      toast('Unsaved changes restored. Save the tree to keep them.');
      return doc;
    },

    // ---------- forms being filled in ----------
    /* Every edit form registers here while it is open, so nothing that would throw away what's typed in it
     * (closing the window, opening another tree, going to another view) can happen without asking.
     * A form is { what, changed(), save(), discard(), inline, pid, el }: `inline` for the one on the Individual page. */
    addForm(form) { this.forms.push(form); this.syncDirty(); return form; },
    removeForm(form) { this.forms = this.forms.filter(f => f !== form); this.syncDirty(); FT.UI.clearError(); },
    inlineForm() { return this.forms.find(f => f.inline) || null; },

    /** Tell the program whether it has to ask before the window closes. */
    syncDirty() { Storage.setDirty(Trees.anyDirty() || this.forms.length > 0); },

    /** Ask what to do with a form's typing, if there is any. Resolves true once the form is closed. */
    async finishForm(form) {
      if (!form.changed()) { form.discard(); return true; }
      const r = await choose('Save changes?', `You have unsaved changes to ${form.what}.`, [
        { key: 'back', label: 'Keep editing' }, { key: 'discard', label: 'Discard', danger: true }, { key: 'save', label: 'Save changes', primary: true }]);
      if (r === 'discard') { form.discard(); return true; }
      if (r !== 'save') return false;
      const before = new Set(document.querySelectorAll('.overlay'));
      form.save();
      await new Promise(done => setTimeout(done, 0)); // the tree is changed just after the form closes
      if (this.forms.includes(form)) return false; // it couldn't be saved, and says why
      if ([...document.querySelectorAll('.overlay')].some(o => !before.has(o))) { toast('Finish the open window first', true); return false; }
      return true;
    },
    async finishForms() {
      while (this.forms.length) if (!(await this.finishForm(this.forms[this.forms.length - 1]))) return false;
      return true;
    },

    /** For anything that leaves the form on the Individual page. Returns false if there is nothing to lose;
     * otherwise returns true, asks, and runs `then` if it's all right to go on. */
    leavingForm(then) {
      const form = this.inlineForm();
      if (!form) return false;
      if (!form.changed()) { this.removeForm(form); return false; }
      if (!this._asking) {
        this._asking = true;
        this.finishForm(form).then((ok) => { this._asking = false; if (ok) then(); }, (e) => { this._asking = false; console.error(e); });
      }
      return true;
    },

    buildChrome() {
      const top = document.getElementById('topbar');
      const tb = (ico, label, title, cmd, id) => h('button.tb', { id, title, onclick: () => this.command(cmd) }, h('span.ico', ico), label);
      this.el = {};
      this.el.title = h('span.title', 'FamilyTree');
      this.el.back = tb('◀', '', 'Back (Alt+Left or mouse back button)', 'back');
      this.el.fwd = tb('▶', '', 'Forward (Alt+Right or mouse forward button)', 'forward');
      this.el.home = tb('⌂', 'Primary individual', 'Go to the primary individual (Ctrl+H)', 'home');
      this.el.find = h('input#quickfind', { type: 'search', placeholder: 'Find a person…  (Ctrl+F)', autocomplete: 'off' });
      this.el.findWrap = h('div#quickfind-wrap', this.el.find);
      this.el.undo = tb('↶', 'Undo', 'Undo (Ctrl+Z)', 'undo');
      this.el.redo = tb('↷', 'Redo', 'Redo (Ctrl+Y)', 'redo');
      this.el.add = tb('＋', 'Add person', 'Add person with no family links yet', 'addPerson');
      this.el.save = tb('💾', 'Save', 'Save (Ctrl+S)', 'save');
      const fileBtn = h('button.tb', { title: 'File', onclick: (e) => this.fileMenu(e.currentTarget) }, h('span.ico', '☰'), 'File');
      this.el.search = tb('⌕', 'Search', 'Search names, places, notes, sources and more (Ctrl+Shift+F)', 'findEverywhere');
      top.append(this.el.title, this.el.back, this.el.fwd, this.el.home, this.el.findWrap, this.el.search, h('span.spacer'),
        this.el.add, this.el.undo, this.el.redo, this.el.save);
      if (!Storage.isNative) top.append(fileBtn);
      this.bindQuickFind();

      const tabs = document.getElementById('tabs'), row = h('div.tab-row');
      row.addEventListener('wheel', (e) => { if (e.deltaY && row.scrollWidth > row.clientWidth) { e.preventDefault(); row.scrollLeft += e.deltaY; } }, { passive: false });
      this.el.nav = {};
      VIEW_ORDER.forEach((v, i) => {
        const V = FT.Views[v];
        const b = h('button.tab', { onclick: () => this.setView(v), title: V.label + (i < 9 ? ' (Ctrl+' + (i + 1) + ')' : '') },
          h('span.ico', V.icon), V.label);
        this.el.nav[v] = b;
        row.appendChild(b);
      });
      this.el.names = h('button.tb.names', { title: 'Show or hide the names sidebar (Ctrl+B)', onclick: () => FT.Sidebar.toggle() }, h('span.ico', '◨'), 'Names');
      tabs.append(row, this.el.names);
      FT.Sidebar.build(this);

      this.el.status = document.getElementById('status');
      this.el.main = document.getElementById('main');
    },

    fileMenu(btn) {
      const r = btn.getBoundingClientRect();
      FT.UI.menu([
        { label: 'New tree…', action: () => this.command('new') },
        { label: 'Open…', sub: 'Ctrl+O', action: () => this.command('open') },
        { label: 'Close tree', disabled: !this.tree, action: () => this.command('closeTree') },
        { label: 'Save', sub: 'Ctrl+S', action: () => this.command('save') },
        { label: 'Review changes…', action: () => this.command('changes') },
        { label: 'Save as…', action: () => this.command('saveAs') },
        '-',
        { label: 'Back up…', action: () => this.command('backup') },
        { label: 'Restore from backup…', action: () => this.command('restore') },
        '-',
        { label: 'Export…', action: () => this.command('exportGedcom') },
        { label: 'Reports…', action: () => this.command('report') },
        '-',
        { label: 'Search tree…', sub: 'Ctrl+Shift+F', action: () => this.command('findEverywhere') },
        { label: 'Advanced search…', action: () => this.command('advancedSearch') },
        '-',
        { label: 'Find duplicate people…', action: () => this.command('duplicates') },
        { label: 'Places…', action: () => this.command('places') },
        { label: 'Find problems…', action: () => this.command('problems') },
        '-',
        { label: 'Rename tree…', action: () => this.command('rename') },
        { label: 'Settings…', sub: 'Ctrl+,', action: () => this.command('settings') },
      ], r.left, r.bottom + 4);
    },

    bindQuickFind() {
      const inp = this.el.find;
      let dd = null, results = [], active = 0;
      const close = () => { if (dd) { dd.remove(); dd = null; } };
      const show = () => {
        close();
        if (!this.tree || !inp.value.trim()) return;
        results = FT.UI.findPeople(this.tree, inp.value, 25);
        dd = h('div.dropdown', { style: { top: '36px', left: 0, minWidth: '380px' } });
        if (!results.length) dd.appendChild(h('div.item.muted', 'No matches'));
        results.forEach((p, i) => dd.appendChild(h('div.item' + (i === active ? '.active' : ''), {
          onmousedown: (e) => { e.preventDefault(); pick(p.id); },
        }, h('span', h('span.sexmark.' + p.sex, FT.UI.SEX_MARK[p.sex] || '·'), ' ', nameText(this.tree, p), numberMark(p, true), FT.UI.foundBy(this.tree, p, inp.value)),
        h('span.sub', [this.tree.lifespan(p), p.id].filter(Boolean).join(' · ')))));
        this.el.findWrap.appendChild(dd);
      };
      const pick = (id) => { inp.value = ''; close(); inp.blur(); this.jumpTo(id); };
      inp.addEventListener('input', () => { active = 0; show(); });
      inp.addEventListener('blur', () => setTimeout(close, 100));
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') { active = Math.min(active + 1, results.length - 1); show(); e.preventDefault(); }
        else if (e.key === 'ArrowUp') { active = Math.max(active - 1, 0); show(); e.preventDefault(); }
        else if (e.key === 'Enter' && results[active]) pick(results[active].id);
        else if (e.key === 'Escape') { inp.value = ''; close(); inp.blur(); }
      });
    },

    bindKeys() {
      document.addEventListener('keydown', (e) => {
        const inField = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
        const modal = document.querySelector('.overlay');
        const ctrl = e.ctrlKey || e.metaKey;
        if (ctrl && e.key.toLowerCase() === 's') { e.preventDefault(); this.command(e.shiftKey ? 'saveAs' : 'save'); return; }
        if (modal) return;
        if (ctrl && e.key === ',') { e.preventDefault(); this.command('settings'); }
        else if (ctrl && e.key.toLowerCase() === 'o') { e.preventDefault(); this.command('open'); }
        else if (ctrl && e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); this.command('findEverywhere'); }
        else if (ctrl && e.key.toLowerCase() === 'f') { e.preventDefault(); (FT.Sidebar.shown() ? FT.Sidebar.search : this.el.find).focus(); }
        else if (ctrl && !inField && e.key.toLowerCase() === 'b') { e.preventDefault(); this.command('names'); }
        else if (ctrl && e.key.toLowerCase() === 'h') { e.preventDefault(); this.command('home'); }
        else if (ctrl && !inField && e.key.toLowerCase() === 'z') { e.preventDefault(); this.command(e.shiftKey ? 'redo' : 'undo'); }
        else if (ctrl && !inField && e.key.toLowerCase() === 'y') { e.preventDefault(); this.command('redo'); }
        else if (ctrl && e.key === 'Tab') { e.preventDefault(); this.command(e.shiftKey ? 'previousTree' : 'nextTree'); }
        else if (ctrl && /^[1-9]$/.test(e.key)) { e.preventDefault(); this.setView(VIEW_ORDER[+e.key - 1]); }
        else if (e.key === 'BrowserBack' || e.key === 'BrowserForward') { e.preventDefault(); this.command(e.key === 'BrowserBack' ? 'back' : 'forward'); }
        else if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); this.command('back'); }
        else if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); this.command('forward'); }
        else if (e.key === 'F1') { e.preventDefault(); this.command('shortcuts'); }
        else if (e.key === 'F2' && this.current) { e.preventDefault(); this.editPerson(this.selected); }
      });
      // The back and forward buttons on the side of a mouse
      document.addEventListener('mouseup', (e) => {
        if (e.button !== 3 && e.button !== 4) return;
        e.preventDefault();
        this.command(e.button === 3 ? 'back' : 'forward');
      });
    },

    bindDrop() {
      // Text can be dragged into a box to type in. Anything else is stopped, so the window never goes to a file or link dropped on it
      const forBox = (e) => !e.dataTransfer.types.includes('Files') && !!e.target.closest
        && (e.target.isContentEditable || !!e.target.closest('textarea, input:not([type=checkbox], [type=radio], [type=button], [type=color], [type=range])'));
      document.addEventListener('dragover', (e) => { if (!forBox(e)) e.preventDefault(); });
      document.addEventListener('drop', async (e) => {
        if (forBox(e)) return;
        e.preventDefault();
        const f = e.dataTransfer.files[0];
        if (!f) return;
        if (document.querySelector('.overlay')) { toast('Close the open window first, then drop the file again', true); return; }
        if (!(await this.finishForms())) return;
        // In the Windows program, open it from disk so Save writes back to that file
        const full = Storage.pathForFile(f);
        if (full) {
          const r = await Storage.openPath(full);
          this.loadFile(r);
          return;
        }
        this.load(await f.text(), Storage.isNative ? null : f.name);
      });
    },

    // ---------- loading & saving ----------
    /** Open what Storage handed back: { path, text, note }, { bundle } or { error } (or null if cancelled). */
    loadFile(f) {
      if (!f) return false;
      if (f.bundle) { if (Trees.room()) FT.Backup.restore(this, f.bundle); return false; } // a .gdz file is unpacked first
      if (f.error || f.text == null) { toast(f.error || 'That file could not be opened.', true); return false; }
      return this.load(f.text, f.path, f.note);
    },

    /**
     * Open any family tree file. A GEDCOM 7 file (this program's own format) is edited in place.
     * An older GEDCOM (5.5.1, say) is opened as a new,
     * unsaved tree: Save then writes a GEDCOM 7 copy and the original file is left as it was.
     * note: something to tell the person about how the file was read (see decodeText in files.js).
     * It gets a tab of its own. One that is open already is shown as it is.
     */
    load(text, path, note) {
      const open = Trees.withPath(path);
      if (open) { Trees.show(open); return true; }
      if (!Trees.room()) { Trees.note(); return false; }
      const base = Storage.baseName(path || '').replace(/\.[^.]+$/, '');
      let r;
      try { r = FT.Gedcom7.readTreeFile(text, { title: base.replace(/_+/g, ' ') || 'Family Tree' }); }
      catch (e) { console.error('Could not open ' + (path || '') + ':', e); toast('Could not open: ' + e.message, true); return false; }
      const tree = new FT.Tree(r.data);
      const damaged = r.report.damaged ? `${r.report.damaged} damaged line${r.report.damaged === 1 ? '' : 's'} could not be read. ${r.report.damaged === 1 ? 'Its' : 'Their'} text was saved in notes.` : '';
      Trees.add();
      if (r.kind === 'ged7') {
        this.setTree(tree, path);
        Storage.opened(path);
        this.newName = null;
        const lost = [...r.report.lost, ...FT.Gedcom.linksText(r.report)].join('\n');
        if (note || damaged || lost) FT.UI.notice('Problems found in this file', [damaged, note, lost].filter(Boolean).join('\n\n'));
        return true;
      }
      tree.dirty = true;
      this.setTree(tree, null, path); // its photos are still where that file is
      Storage.opened(path);
      this.newName = (base || 'Family Tree') + (r.kind === 'gedcom' ? ' (GEDCOM 7)' : '') + '.ged';
      this.syncDirty();
      const rep = r.report;
      const skipped = Object.entries(rep.skipped).filter(([k]) => !k.endsWith('(kept)')).map(([k, v]) => `${v} ${k}`).join(', ');
      const what = `a GEDCOM ${rep.version} file${rep.source ? ' from ' + rep.source : ''}`;
      FT.UI.notice('File converted to GEDCOM 7',
        `Opened ${what} with ${tree.count} ${tree.count === 1 ? 'person' : 'people'}.` +
        (skipped ? `\nNot imported: ${skipped}.` : '') +
        FT.Gedcom.linksText(rep).map(x => '\n' + x).join('') +
        (damaged ? '\n' + damaged : '') + (rep.lost && rep.lost.length ? '\n' + rep.lost.join('\n') : '') + (note ? '\n' + note : '') +
        `\n\nSaving will create a new file, "${this.newName}". The original file won't be changed.`);
      return true;
    },

    /** Put a tree in the tab that is shown, instead of what is there. (For a new tab, Trees.add comes first.) */
    setTree(tree, path, origin) {
      const doc = Trees.active || Trees.add();
      if (doc.unsub) doc.unsub();
      this.forms = [];
      const first = !this.tree, vs = this.viewState, was = vs.treeFile;
      this.tree = tree;
      this.path = path || null;
      this.origin = (!path && origin) || null; // the older file a tree that isn't saved yet came from
      this.lastCitation = null; this.lastPictures = []; this.sourceFind = ''; this.sourceShown = null;
      // People and families chosen in a view are only for the tree they were chosen in
      this.noteViewTree();
      if ((!vs.treeFile || vs.treeFile !== was) && !(first && was === undefined)) { // (not known which tree: from an older version)
        if (vs.relationship) delete vs.relationship.other;
        if (vs.pedigree) delete vs.pedigree.alt;
        if (vs.namelist) vs.namelist.f = null; // the filters
        if (vs.map) delete vs.map.filter;
        if (vs.treeFile && Trees.atStart.file === vs.treeFile) Trees.setChoices(Trees.atStart.choices); // several are opened at the start
        this.saveViewState();
      }
      Trees.atStart.file = Trees.starting ? Trees.atStart.file : null;
      this.syncDirty();
      Storage.setTreePath(this.path, this.origin);
      this.showTreeColor();
      doc.unsub = tree.onChange(() => { doc.seq++; if (doc === Trees.active) this.onTreeChange(); else Trees.changed(); });
      doc.seq++;
      Trees.note();
      this.history = []; this.histPos = -1; this.famChoice = {}; this.parentChoice = {}; this.highlight = null;
      this.recentPeople = this.loadRecentPeople();
      // A tree opens on the primary individual, or on whoever was looked at last (as chosen in the settings)
      const last = this.path && FT.Prefs.values.startWith === 'last' && this.recentPeople.find(id => tree.person(id));
      const start = last || (tree.meta.homePerson && tree.person(tree.meta.homePerson) ? tree.meta.homePerson : tree.personIds()[0]);
      this.current = null;
      if (start) this.go(start); else this.render();
      if (!Trees.starting) FT.PlaceMap.prepare(); // at the start, once they are all open
    },

    /** The strip in the open tree's own colour (File > Settings > Display) */
    async showTreeColor() {
      const path = this.path, color = path ? await Storage.treeColor(path) : '';
      if (path !== this.path) return; // another tree was opened meanwhile
      this.treeColor = color;
      FT.Look.tree(color);
      Trees.draw();
    },

    onTreeChange() {
      if (!this.current || !this.tree.person(this.current)) this.current = this.tree.meta.homePerson || this.tree.personIds()[0] || null;
      const form = this.inlineForm();
      if (form && !this.tree.person(form.pid)) this.removeForm(form);
      this.syncDirty();
      this.render();
    },

    /** The title of a tree. One without a title goes by the name of its file. of: what is known about an open tree (see Trees.of) */
    treeTitle(of) {
      const { tree, path } = of || this;
      return (tree && tree.meta.title) || Storage.baseName(path || '').replace(/\.[^.]+$/, '').replace(/_+/g, ' ').trim() || 'Family Tree';
    },

    suggestedName() {
      if (this.path) return Storage.baseName(this.path);
      if (this.newName) return this.newName;
      return (this.tree.meta.title || 'Family Tree').replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, '_') + '.ged';
    },

    async save(asNew) {
      const tree = this.tree, doc = Trees.active;
      if (!tree) return false;
      const errs = tree.checkLinks();
      if (errs.length) { console.warn('Link problems before save:', errs); Storage.logError('Link problems before save: ' + errs.slice(0, 20).join('; ')); }
      try {
        const step = () => tree._topStep();
        const text = FT.Gedcom7.exportGedcom7(tree), saved = step(), json = JSON.stringify(tree.data);
        const r = asNew ? await Storage.saveAs(text, this.suggestedName()) : await Storage.save(this.path, text, this.suggestedName());
        if (!r) return false;
        const own = Trees.of(doc); // another tab may have been chosen meanwhile
        if (own.tree !== tree) { Storage.setTreePath(this.path, this.origin); return true; } // or another tree put in this one
        own.path = r.path;
        own.newName = null;
        own.origin = null;
        Storage.setTreePath(this.path, this.origin);
        Trees.note();
        if (doc === Trees.active) {
          this.noteViewTree();
          this.showTreeColor(); // saved under another name, it may have changed
        }
        tree.markSaved();
        if (step() !== saved) tree.setSaved(json, saved); // changed while it was being saved: the file has the tree as it was then
        this.syncDirty();
        this.writeRecovery(); // nothing unsaved now: the recovery copy is no longer needed
        if (r.backupWarning) toast(r.backupWarning, true);
        else toast('Saved' + (r.backup ? ' (previous version backed up)' : ''));
        this.render();
        return true;
      } catch (e) {
        console.error('Could not save:', e);
        toast('Could not save: ' + reason(e), true);
        return false;
      }
    },

    /** If there are unsaved changes, ask what to do. Returns true if it's OK to continue. */
    async confirmDiscard() {
      if (!(await this.finishForms())) return false;
      if (!this.tree || !this.tree.dirty) return true;
      let r;
      do {
        if (r) await FT.ChangeList.open(this, true); // then asks again
        r = await choose('Unsaved changes', 'Do you want to save changes to "' + (Trees.active ? Trees.name(Trees.active) : this.treeTitle()) + '"?', [
          { key: 'review', label: 'Review changes…', left: true }, { key: 'cancel', label: 'Cancel' }, { key: 'discard', label: "Don't save", danger: true }, { key: 'save', label: 'Save', primary: true },
        ]);
      } while (r === 'review');
      if (r === 'save') return (await this.save()) && this.confirmDiscard(); // asks again about anything changed while it was being saved
      return r === 'discard';
    },

    async requestClose() {
      if (this._closing) return; // already asking
      this._closing = true;
      try {
        for (const doc of [Trees.active, ...Trees.list.filter(d => d !== Trees.active)]) {
          if (doc && doc !== Trees.active) { if (!Trees.of(doc).tree.dirty) continue; Trees.show(doc); } // so it can be seen which one it is about
          if (!(await this.confirmDiscard())) return;
        }
        Storage.closeNow();
      } finally { this._closing = false; }
    },

    // ---------- photos and other files ----------
    /** Choose photos, documents, sound or video. They go in a "media" folder beside the tree file, so the tree must be saved somewhere first.
     * Returns [{ file, form, title }], or null if none were chosen. */
    async pickPictures() {
      if (Storage.isNative && !this.path) {
        const ok = await confirm('Save the tree first', 'Photos and files are stored in a "media" folder next to your tree file, so you need to save the tree before adding any.\n\nSave it now?', 'Save…');
        if (!ok || !(await this.save(false))) return null;
      }
      const r = await FT.Backup.working('Copying files…', () => Storage.addPhotos(this.path), 400);
      if (!r) return null;
      if (r.error) { toast('Could not add the file: ' + r.error, true); return null; }
      return r.files;
    },
    async addPhotos(pid) {
      const t = this.tree, files = await this.pickPictures();
      if (!files || !t.owner(pid)) return; // (another tree may be shown by now, or whoever it was for deleted)
      const hadMain = !!t.mainPhoto(pid), photos = files.filter(f => FT.MediaFiles.kind(f) === 'photo').length;
      t.addPhotos(pid, files);
      if (files.length === 1) toast(!photos ? 'File added' : 'Photo added' + (hadMain || !t.person(pid) ? '' : ' as the main photo'));
      else toast(files.length + (photos === files.length ? ' photos added' : ' files added'));
    },

    /** A photo, large, or something to play or open, with its caption and what can be done with it. pid: whose it is, as for tree.owner(). */
    viewPhoto(pid, mid) {
      const t = this.tree;
      const ph = t.photos(pid).find(x => x.id === mid);
      if (!ph) return;
      const rec = ph.rec, isPhoto = FT.MediaFiles.kind(rec) === 'photo', word = isPhoto ? 'photo' : 'file';
      const oneUse = !!pid.ref, isMain = isPhoto && !oneUse && t.mainPhoto(pid).id === mid; // the pictures of one use of a source have no main one
      const users = Object.values(t.data.people).filter(p => (p.media || []).some(l => l.id === mid) && p.id !== pid);
      const caption = h('input.f', { type: 'text', value: rec.title || '', 'aria-label': 'Caption', placeholder: isPhoto ? 'Caption, e.g. "Wedding day, 1985"' : 'Caption, e.g. "Interview, 1985"', style: { width: '100%' } });
      const shown = caption.value, changed = () => caption.value !== shown && caption.value.trim() !== (rec.title || ''); // (the box shows a line break or a space at the end differently)
      const form = this.addForm({ what: `this ${word}'s caption`, changed, save: () => d.close(), discard: () => { caption.value = shown; d.close(); } });
      const d = FT.UI.dialog({
        title: rec.title || FT.MediaFiles.name(rec.file) || (isPhoto ? 'Photo' : 'File'),
        onClose: () => { this.removeForm(form); if (changed()) t.updatePhoto(mid, { title: caption.value.trim() }); },
        buttons: [
          { label: 'Remove from ' + ownerText(t, pid), danger: true, action: async (close) => {
            if (await confirm(`Remove ${word}?`, `Remove this ${word} from ` + ownerText(t, pid) + '?' + (users.length ? '' : '\n\nThe file will stay in the media folder.'), 'Remove', true)) { close(); t.removePhoto(pid, mid); }
          } },
          !isPhoto || isMain || oneUse ? null : { label: 'Set as main photo', action: (close) => { close(); t.setMainPhoto(pid, mid); toast('Main photo changed'); } },
          Storage.isNative ? { label: 'Open in default app', action: async () => { const err = await Storage.openPhoto(this.path || this.origin, rec.file); if (err) toast(err, true); } } : null,
          Storage.isNative ? { label: 'Replace file…', action: async (close) => {
            // e.g. a photo whose file was on another computer: point it at a copy (it's copied into the media folder)
            if (!this.path) { toast('Save the tree first', true); return; }
            const r = await FT.Backup.working('Copying files…', () => Storage.addPhotos(this.path, false), 400);
            if (!r) return;
            if (r.error) { toast('Could not use that file: ' + r.error, true); return; }
            close(); t.updatePhoto(mid, { file: r.files[0].file, form: r.files[0].form }); toast('File replaced');
          } } : null,
          { label: 'Done', primary: true, action: (close) => close() },
        ].filter(Boolean),
      });
      d.body.append(
        isPhoto ? FT.V.photoImg(this, rec, 'photo-large') : FT.V.player(this, rec),
        h('div', { style: { marginTop: '10px' } }, caption),
        h('div.muted', { style: { marginTop: '6px', fontSize: '.85em', wordBreak: 'break-all' } },
          isMain ? 'Main photo · ' : '', /^data:/.test(rec.file) ? 'Stored in the tree file' : FT.MediaFiles.toPath(rec.file, (this.path || this.origin || '').replace(/[\\/]?[^\\/]*$/, '')),
          users.length ? h('div', 'Also on: ', users.map((u, i) => [i ? ', ' : '', personLink(this, u, { years: false })])) : null));
    },

    // ---------- navigation ----------
    /** The person that commands (Edit, Add spouse, Delete...) are about: the current one, or whoever is highlighted in the Family view. */
    get selected() {
      const x = this.highlight;
      return this.view === 'family' && x && x.on === this.current && this.tree && this.tree.person(x.id) ? x.id : this.current;
    },

    go(pid, view) {
      if (!this.tree || !this.tree.person(pid)) return;
      const form = this.inlineForm();
      if (form && (pid !== form.pid || (view || this.view) !== 'individual') && this.leavingForm(() => this.go(pid, view))) return;
      if (view) { this.view = view; localStorage.setItem('ft.view', view); }
      // (someone who became the current person because of a change, such as Undo, may not be in the history yet)
      if (pid !== this.current || pid !== this.history[this.histPos]) {
        this.history = this.history.slice(0, this.histPos + 1);
        this.history.push(pid);
        if (this.history.length > 300) this.history.shift();
        this.histPos = this.history.length - 1;
        this.current = pid;
        this.noteRecent(pid);
      }
      this.render();
      this.el.main.scrollTop = 0;
    },

    /** Go to someone chosen from outside the view (search, side bar, Home) and make sure they can be seen. */
    jumpTo(pid) {
      const form = this.inlineForm();
      if (form && pid !== form.pid && this.leavingForm(() => this.jumpTo(pid))) return;
      this.go(pid, this.view === 'sources' ? 'individual' : undefined); // the list of sources isn't about a person
      this.revealCurrent();
    },

    /** Most views are drawn around the current person; the Name List and the Tree have to be moved to them. */
    revealCurrent() { if (this.view === 'namelist' || this.view === 'tree') FT.Views[this.view].reveal(this); },

    /** The next place back (-1) or forward (1) in the history with someone else who is still in the tree, or -1.
     * People who were deleted stay in the history, because Undo can bring them back. */
    stepTo(by) {
      let at = this.histPos + by;
      while (this.history[at] && (this.history[at] === this.current || !this.tree.person(this.history[at]))) at += by;
      return this.history[at] ? at : -1;
    },
    /** Back (-1) or forward (1) through the people visited. */
    step(by) {
      const at = this.stepTo(by), pid = this.history[at];
      if (!pid || this.leavingForm(() => this.step(by))) return;
      this.histPos = at;
      this.current = pid;
      this.noteRecent(pid);
      this.render();
      this.revealCurrent();
    },

    // ---------- recently viewed people (remembered per tree file between sessions) ----------
    recentKey() { return this.path || this.newName || (this.tree && this.tree.meta.title) || ''; },
    loadRecentPeople() {
      try {
        const all = JSON.parse(localStorage.getItem('ft.recentPeople') || '{}');
        const list = all[this.recentKey()];
        return Array.isArray(list) ? list.slice(0, 20) : [];
      } catch (e) { return []; }
    },
    noteRecent(pid) {
      if (!pid) return;
      this.recentPeople = [pid].concat((this.recentPeople || []).filter(x => x !== pid)).slice(0, 20);
      const key = this.recentKey();
      if (!key) return;
      try {
        const all = JSON.parse(localStorage.getItem('ft.recentPeople') || '{}');
        delete all[key];
        all[key] = this.recentPeople;
        const keys = Object.keys(all);
        for (const k of keys.slice(0, Math.max(0, keys.length - 20))) delete all[k]; // keep the 20 most recent trees
        localStorage.setItem('ft.recentPeople', JSON.stringify(all));
      } catch (e) { /* storage full or unavailable: the list just won't be remembered */ }
    },

    setView(v) {
      if (v !== 'individual' && this.leavingForm(() => this.setView(v))) return;
      const who = v === 'sources' ? this.current : this.selected; // someone highlighted in the Family view is who the next view is about
      this.view = v;
      localStorage.setItem('ft.view', v);
      if (who !== this.current) { this.go(who); this.revealCurrent(); } else this.render();
    },

    /** Remember which tree file the choices in viewState are about ('' if it isn't saved yet) */
    noteViewTree() { this.viewState.treeFile = (this.path || '').toLowerCase(); this.saveViewState(); },
    saveViewState() { localStorage.setItem('ft.viewState', JSON.stringify(this.viewState)); },

    // ---------- commands (toolbar, keys and the Windows menu all come here) ----------
    async command(cmd, arg) {
      const t = this.tree;
      // From the Windows menu, Undo/Redo in a text box should undo typing, not tree changes
      const ae = document.activeElement;
      if ((cmd === 'undo' || cmd === 'redo') && ae && (/^(INPUT|TEXTAREA)$/.test(ae.tagName) || ae.isContentEditable)) { document.execCommand(cmd); return; }
      // While a dialog is open, ignore menu commands that would change the tree underneath it
      if (cmd === 'textSize') { FT.Prefs.values.textSize = arg; FT.SettingsWindow.refresh(); return; } // zoomed with the View menu
      const report = FT.ReportsWindow.showing; // with the Reports window open, printing is about the report
      if (report && (cmd === 'print' || cmd === 'printPage')) return cmd === 'print' ? report.save('pdf') : report.print();
      if (document.querySelector('.overlay') && !['about', 'print', 'printPage'].includes(cmd)) {
        if (cmd === 'save' || cmd === 'saveAs') toast('The tree wasn\'t saved. Close the open window first, then save.', true);
        if (cmd === 'openPath') toast('Close the open window first, then open the file again', true); // e.g. double-clicked in Windows
        return;
      }
      switch (cmd) {
        case 'new': {
          if (!(await this.finishForms()) || !Trees.room()) return;
          const tree = new FT.Tree(FT.Tree.emptyData());
          tree.data.meta.title = ''; // until it is renamed, it is called what its file is called
          Trees.add();
          this.setTree(tree, null);
          this.newName = null;
          this.addPerson(true);
          break;
        }
        case 'open': {
          if (!(await this.finishForms()) || !Trees.room()) return;
          const f = await Storage.open();
          this.loadFile(f);
          break;
        }
        case 'openPath': {
          if (!(await this.finishForms())) return;
          const f = await Storage.openPath(arg);
          this.loadFile(f);
          break;
        }
        case 'save': case 'saveAs': {
          // Typing in the form on the Individual page is part of what's being saved
          const form = this.inlineForm();
          if (form && form.changed()) { form.save(); if (this.forms.includes(form)) return false; } // it says why it can't be
          return this.save(cmd === 'saveAs');
        }
        case 'importGedcom': return this.command('open');
        case 'changes': if (t && (await this.finishForms())) FT.ChangeList.open(this); break;
        case 'exportGedcom': {
          if (!t || !(await this.finishForms())) return; // so the export has what's been typed
          FT.Backup.exportWindow(this);
          break;
        }
        case 'backup': if (t && (await this.finishForms())) FT.Backup.backup(this); break;
        case 'restore': if (await this.finishForms() && Trees.room()) await FT.Backup.restore(this); break;
        case 'closeTree': await Trees.close(Trees.active); break;
        case 'nextTree': Trees.step(1); break;
        case 'previousTree': Trees.step(-1); break;
        case 'copyPerson': if (this.current) await Trees.copyWindow(this.selected); break;
        case 'rename': {
          if (!t) return;
          const v = await promptText('Rename tree', 'Tree title:', this.treeTitle());
          if (v != null && v.trim()) t.change('Rename tree', () => { t.data.meta.title = v.trim(); });
          break;
        }
        case 'undo': case 'redo':
          if (this.leavingForm(() => this.command(cmd))) return;
          if (cmd === 'redo') { if (t && t.canRedo()) { const l = t.redoLabel(); t.redo(); toast('Redone: ' + l); } break; }
          if (t && t.canUndo()) { const l = t.undoLabel(); t.undo(); toast('Undone: ' + l); } break;
        case 'settings': FT.SettingsWindow.open(this); break;
        case 'names': FT.Sidebar.toggle(); break;
        case 'home': if (t && t.meta.homePerson) this.jumpTo(t.meta.homePerson); break;
        case 'back': this.step(-1); break;
        case 'forward': this.step(1); break;
        case 'addPerson': this.addPerson(); break;
        case 'editPerson': if (this.current) this.editPerson(this.selected); break;
        case 'setHome': if (this.current) this.setHome(this.selected); break;
        case 'addSpouse': if (this.current) this.addSpouse(this.selected); break;
        case 'addChild': if (this.current) this.addChildTo(this.selected); break;
        case 'addParents': if (this.current) this.addParents(this.selected); break;
        case 'mergePerson': if (this.current) this.mergePerson(this.selected); break;
        case 'findEverywhere': if (t && (await this.finishForms())) FT.Find.everywhereDialog(this); break;
        case 'advancedSearch': if (t && (await this.finishForms())) FT.Find.advancedDialog(this); break;
        case 'duplicates': if (t && (await this.finishForms())) FT.Tidy.duplicatesDialog(this); break;
        case 'places': if (t && (await this.finishForms())) FT.Tidy.placesDialog(this); break;
        case 'problems': if (t && (await this.finishForms())) FT.ProblemList.open(this); break;
        case 'report': if (t && (await this.finishForms())) FT.ReportsWindow.open(this, arg && arg.kind, arg && arg.pid); break;
        case 'deletePerson': if (this.current) this.deletePerson(this.selected); break;
        case 'view': this.setView(arg); break;
        case 'print':
          this.el.main.classList.add('printing');
          try { await Storage.printToPDF(t ? this.treeTitle() : 'Family Tree'); }
          catch (e) { console.error('Could not save the page:', e); toast('Could not save: ' + reason(e), true); }
          finally { this.el.main.classList.remove('printing'); }
          break;
        case 'printPage': Storage.printPage(); break;
        case 'shortcuts': shortcutsWindow(); break;
        case 'about': FT.UI.notice('About FamilyTree', 'FamilyTree ' + (await Storage.version()) + '\nA family tree editor that keeps your tree in a standard GEDCOM 7 (.ged) file, readable by other family tree programs.\nEverything stays on this computer.\n\nPlace names: GeoNames (geonames.org), CC BY 4.0. Map: Natural Earth, and © OpenStreetMap contributors (openstreetmap.org/copyright), Open Database Licence.'); break;
      }
    },

    // ---------- people & relatives ----------
    async editPerson(pid) {
      const open = this.inlineForm();
      if (open && open.pid === pid) { open.focus(); return; } // already being edited on the page
      const fields = await FT.PersonEditor.open(this, pid);
      if (fields) this.tree.updatePerson(pid, fields);
    },

    async addPerson(first) {
      if (!this.tree) return;
      const fields = await FT.PersonEditor.open(this, null, { title: first ? 'Add the first person' : 'Add person' });
      if (!fields) return;
      this.go(fields.existing || this.tree.addPerson(fields));
    },

    setHome(pid) {
      this.tree.setHome(pid);
      toast(nameText(this.tree, pid) + ' is now the primary individual.' + (FT.Prefs.values.startWith === 'home' ? ' FamilyTree will open to this person.' : ''));
    },

    /** Ask for an existing person or create one. Returns {id} (existing), {fields} (new) or null.
     * family: { parents, spouses, children }, the IDs of those they will be linked to. */
    async getPerson(title, defaults, exclude, family, { hint, skipLabel, button } = {}) {
      const t = this.tree, others = t.people().some(p => !exclude.includes(p.id));
      const r = others ? await pickPerson(this, { title, exclude, hint, skipLabel }) : { create: true }; // with nobody to choose, straight to the form
      if (!r) return null;
      if (r.skip) return { skip: true };
      if (r.id) return { id: r.id };
      if (r.name) defaults = { ...defaults, names: [typedName(r.name, defaults.names && defaults.names[0])] };
      // Possible duplicates who have that place in the family already are shown, but can't be chosen
      const linked = exclude.concat((family.spouses || []).flatMap(id => t.spouseFamilies(id).map(sf => sf.spouse && sf.spouse.id)),
        (family.children || []).flatMap(id => t.parentFamilies(id).flatMap(pf => [pf.family.husband, pf.family.wife])));
      const fields = await FT.PersonEditor.open(this, null, { title, defaults, family, linked, button, skipLabel: others ? null : skipLabel });
      if (fields && fields.skip) return fields;
      return fields && (fields.existing ? { id: fields.existing } : { fields });
    },

    /** Make a change; if the tree won't allow it, say why instead (nothing is changed then). */
    tryChange(label, fn) {
      try { return this.tree.change(label, fn); } catch (e) {
        if (!e.forUser) throw e;
        toast(e.message, true);
        return null;
      }
    },

    async addSpouse(pid) {
      const t = this.tree, p = t.person(pid);
      const sex = p.sex === 'M' ? 'F' : p.sex === 'F' ? 'M' : 'U';
      const r = await this.getPerson('Add spouse of ' + nameText(t, p), { sex }, [pid], { spouses: [pid] }, { hint: 'Choose an existing person or add a new one.', button: 'Add spouse' });
      if (!r) return;
      const fid = t.change('Add spouse', () => {
        const sid = r.id || t.addPerson(r.fields);
        const s = t.person(sid);
        const pIsHusband = p.sex === 'M' || (p.sex !== 'F' && s.sex === 'F');
        return t.addFamily(pIsHusband ? pid : sid, pIsHusband ? sid : pid);
      });
      this.famChoice[pid] = fid;
      this.render();
    },

    async chooseFamilyFor(pid, purpose) {
      const t = this.tree;
      const fams = t.spouseFamilies(pid);
      if (fams.length <= 1) return fams[0] ? fams[0].fam : 'new';
      return new Promise((resolve) => {
        const d = FT.UI.dialog({ title: purpose, narrow: true, onClose: (r) => resolve(r || null), buttons: [{ label: 'Cancel' }] });
        for (const sf of fams) {
          d.body.appendChild(h('div', { style: { margin: '6px 0' } }, h('button.btn', { style: { width: '100%', textAlign: 'left' }, onclick: () => d.close(sf.fam) },
            'With ', sf.spouse ? nameText(t, sf.spouse) : 'unknown spouse', ' ', h('span.years', t.lifespan(sf.spouse) || ''))));
        }
        d.body.appendChild(h('div', { style: { margin: '6px 0' } }, h('button.btn', { style: { width: '100%', textAlign: 'left' }, onclick: () => d.close('new') }, 'With another (unknown) parent')));
      });
    },

    async addChildTo(pid) {
      const t = this.tree, p = t.person(pid);
      const fam = await this.chooseFamilyFor(pid, 'Whose child is this?');
      if (!fam) return;
      return this.addChildToFamily(fam === 'new' ? null : fam, pid);
    },

    async addChildToFamily(fid, parentId) {
      const t = this.tree;
      const f = fid ? t.family(fid) : null;
      const father = f ? ([t.person(f.husband), t.person(f.wife)].find(x => x && x.sex === 'M') || t.person(f.husband) || t.person(f.wife))
        : (t.person(parentId) && t.person(parentId).sex !== 'F' ? t.person(parentId) : null);
      const surname = father ? t.primaryName(father).surname : (parentId ? t.primaryName(t.person(parentId)).surname : '');
      const exclude = f ? [f.husband, f.wife, ...f.children].filter(Boolean) : [parentId];
      const r = await this.getPerson('Add child of ' + (f && !parentId ? [f.husband, f.wife].filter(Boolean) : [parentId]).map(id => nameText(t, id)).join(' and '), { names: [{ type: 'birth', given: '', surname, prefix: '', suffix: '' }] }, exclude, { parents: f ? [f.husband, f.wife].filter(Boolean) : [parentId] }, { hint: 'Choose an existing person or add a new one.', button: 'Add child' });
      if (!r) return;
      const cid = this.tryChange('Add child', () => {
        const id = r.id || t.addPerson(r.fields);
        let famId = fid;
        if (!famId) {
          const par = t.person(parentId);
          famId = par.sex === 'F' ? t.addFamily(null, parentId) : t.addFamily(parentId, null);
        }
        t.addChild(famId, id);
        return id;
      });
      if (cid) this.render();
      return cid;
    },

    /** Add a parent into one of the two parent slots. role: 'husband' | 'wife' (the slot, not the sex).
     * fid: which of the person's sets of parents, if not the main one. */
    async addParent(pid, role, fid) {
      const t = this.tree, p = t.person(pid);
      const pf = t.parentFamilies(pid).find(x => x.fam === fid) || t.primaryParents(pid);
      const sex = t.emptySlotSex(pf && pf.family, role);
      const surname = sex === 'M' ? t.primaryName(p).surname : '';
      const label = t.parentLabel({ sex }).toLowerCase();
      const partner = pf && pf.family[role === 'husband' ? 'wife' : 'husband'];
      const r = await this.getPerson(`Add ${label} of ${nameText(t, p)}`,
        { sex, names: [{ type: 'birth', given: '', surname, prefix: '', suffix: '' }] }, [pid, ...(pf ? [pf.family.husband, pf.family.wife] : [])].filter(Boolean), { children: [pid], spouses: partner ? [partner] : [] }, { button: 'Add ' + label });
      if (!r || r.skip) return;
      this.tryChange('Add ' + label, () => {
        const id = r.id || t.addPerson(r.fields);
        if (pf && !pf.family[role]) t.setSpouse(pf.fam, role, id);
        else {
          // The chosen parent may already have a family with the other parent: reuse it
          const otherRole = role === 'husband' ? 'wife' : 'husband';
          const other = pf ? pf.family[otherRole] : null;
          let fam = null;
          if (other) fam = t.spouseFamilies(id).find(sf => sf.spouse && sf.spouse.id === other);
          const famId = fam ? fam.fam : t.addFamily(role === 'husband' ? id : null, role === 'wife' ? id : null);
          t.addChild(famId, pid);
        }
      });
    },

    async addParents(pid) {
      const t = this.tree;
      const pf = t.primaryParents(pid);
      if (pf && pf.family.husband && pf.family.wife) {
        const ok = await confirm('Add parents', nameText(t, pid) + ' already has both parents. Add another set (for example adoptive parents)?', 'Add another set');
        if (!ok) return;
      }
      const p = t.person(pid), there = pf ? [pf.family.husband, pf.family.wife].filter(Boolean) : []; // those are a parent already
      const fr = await this.getPerson('Father (or first parent) of ' + nameText(t, p), { sex: 'M', names: [{ type: 'birth', given: '', surname: t.primaryName(p).surname, suffix: '' }] }, [pid, ...there], { children: [pid] }, { skipLabel: 'Skip (unknown)', button: 'Add father' });
      if (!fr) return;
      const mr = await this.getPerson('Mother (or second parent) of ' + nameText(t, p), { sex: 'F' }, [pid, fr.id, ...there].filter(Boolean), { children: [pid], spouses: fr.id ? [fr.id] : [] }, { skipLabel: 'Skip (unknown)', button: 'Add mother' });
      if (!mr) return;
      if (fr.skip && mr.skip) return;
      this.tryChange('Add parents', () => {
        const fid = fr.skip ? null : (fr.id || t.addPerson(fr.fields));
        const mid = mr.skip ? null : (mr.id || t.addPerson(mr.fields));
        const full = pf && pf.family.husband && pf.family.wife;
        if (pf && !full) {
          // fill the gaps in the existing parent family instead of making a second one
          // (whichever slot is free: the parents may be two men or two women)
          for (const id of [fid, mid]) {
            const fam = t.family(pf.fam);
            if (id && fam.husband !== id && fam.wife !== id && (!fam.husband || !fam.wife)) t.setSpouse(pf.fam, t.slotFor(fam, t.person(id)), id);
          }
          return;
        }
        let fam = null;
        if (fid && mid) fam = t.spouseFamilies(fid).find(sf => sf.spouse && sf.spouse.id === mid);
        const famId = fam ? fam.fam : t.addFamily(fid, mid);
        t.addChild(famId, pid, full ? 'adopted' : undefined);
      });
    },

    async deletePerson(pid) {
      const t = this.tree, p = t.person(pid);
      const links = t.spouseFamilies(pid).length + t.parentFamilies(pid).length;
      const ok = await confirm('Delete person', `Delete ${nameText(t, p)} ${t.lifespan(p) ? '(' + t.lifespan(p) + ')' : ''} from the tree?` +
        (links ? `\n\nThey will be removed from ${links} ${links === 1 ? 'family' : 'families'}. Their relatives won't be deleted.` : '') +
        '\n\nYou can undo this with Ctrl+Z.', 'Delete', true);
      if (!ok) return;
      t.deletePerson(pid);
      toast('Deleted ' + nameText(t, p) + ' — Ctrl+Z to undo');
    },

    /** Choose someone who is the same person as this one, compare the two, and make them one. */
    async mergePerson(pid) {
      if (await this.finishForms()) FT.Tidy.mergeForm(this, pid, null);
    },
    mergePeople(keep, drop, choices) {
      const was = this.current;
      // Wherever the other one was being looked at, it is now the first
      const now = (id) => (id === drop ? keep : id);
      this.current = now(this.current);
      try { FT.Merge.people(this.tree, keep, drop, choices); } catch (e) { this.current = was; throw e; }
      const at = this.history.slice(0, this.histPos + 1).map(now), after = this.history.slice(this.histPos + 1).map(now);
      const tidy = (list) => list.filter((id, i) => i === 0 || id !== list[i - 1]);
      this.histPos = tidy(at).length - 1;
      this.history = tidy(at.concat(after));
      this.recentPeople = [...new Set((this.recentPeople || []).map(now))];
      const rel = this.viewState.relationship;
      if (rel && rel.other === drop) rel.other = keep;
      this.render();
    },

    async editFamily(fid) {
      const fields = await FT.FamilyEditor.open(this, fid);
      if (!fields) return;
      this.tree.saveFamily(fid, fields);
    },

    // ---------- drawing ----------
    /** Where the keyboard is in the view, as a function that finds the same place once the view has been drawn again. */
    keyboardAt() {
      const main = this.el.main, was = document.activeElement;
      if (!was || was === main || !main.contains(was)) return () => null;
      const d = was.dataset, find = d.focusKey ? '[data-focus-key="' + d.focusKey + '"]' : d.slot ? '[data-slot="' + d.slot + '"]' : was.matches('tr.sel') ? 'tr.sel' : null;
      if (find) return () => main.querySelector(find);
      if (!was.matches('button, a')) return () => null;
      // A button: the one with the same words, and if there are several, the one in the same place among them
      const same = () => [...main.querySelectorAll(was.tagName)].filter(x => x.textContent === was.textContent && x.title === was.title), at = same().indexOf(was);
      return () => same()[at] || null;
    },

    render() {
      const t = this.tree;
      const title = t ? (Trees.active ? Trees.name(Trees.active) : this.treeTitle()) : 'FamilyTree';
      clear(this.el.title).append(t && t.dirty ? h('span.dirty', { title: 'Unsaved changes' }, '● ') : '', title);
      Storage.setTitle((t && t.dirty ? '• ' : '') + title + ' — FamilyTree');
      if (this._hasPeople !== !!(t && t.count)) Storage.setHasPeople(this._hasPeople = !!(t && t.count));
      this.el.back.disabled = this.stepTo(-1) < 0;
      this.el.fwd.disabled = this.stepTo(1) < 0;
      for (const b of [this.el.home, this.el.search, this.el.add, this.el.save]) b.disabled = !t;
      this.el.undo.disabled = !t || !t.canUndo();
      this.el.redo.disabled = !t || !t.canRedo();
      this.el.undo.title = t && t.canUndo() ? 'Undo ' + t.undoLabel() + ' (Ctrl+Z)' : 'Undo (Ctrl+Z)';
      this.el.redo.title = t && t.canRedo() ? 'Redo ' + t.redoLabel() + ' (Ctrl+Y)' : 'Redo (Ctrl+Y)';
      this.el.findWrap.hidden = !t;
      for (const [v, b] of Object.entries(this.el.nav)) { b.classList.toggle('active', v === this.view); b.disabled = !t; if (t && v === this.view) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
      this.el.names.classList.toggle('on', FT.Sidebar.shown());
      this.el.names.style.display = t && this.view !== 'namelist' ? '' : 'none';
      FT.Sidebar.render();
      this.el.nav[this.view].scrollIntoView({ block: 'nearest', inline: 'nearest' }); // the tabs may be scrolled in a narrow window
      this.renderStatus();
      Trees.draw();

      const form = this.inlineForm(), focused = form && form.el.contains(document.activeElement) ? document.activeElement : null, scroll = this.el.main.scrollTop;
      const shown = [Trees.active, this.view, this.current], again = !!this._shown && shown.every((x, i) => x === this._shown[i]);
      const keyboard = again ? this.keyboardAt() : () => null; // the same page again, such as after saving someone
      this._shown = shown;
      const main = clear(this.el.main);
      const showing = (...views) => !!t && !!this.current && views.includes(this.view);
      main.classList.toggle('fill', showing('namelist', 'sources')); // the list fills the window and scrolls by itself
      main.classList.toggle('snug', showing('pedigree'));
      main.classList.toggle('whole', showing('tree', 'map')); // the chart is moved about inside it
      main.classList.toggle('charted', showing('pedigree', 'family', 'tree') && !!FT.Prefs.values.chartColor);
      if (!t) return this.renderWelcome(main);
      if (!this.current) {
        main.appendChild(h('div.empty-state', h('div.big', 'This tree is empty'), h('button.btn.primary', { onclick: () => this.addPerson(true) }, 'Add the first person')));
        return;
      }
      try { FT.Views[this.view].render(this, main); }
      catch (e) { console.error(e); main.appendChild(h('div.warnlist', 'This view could not be displayed: ' + e.message)); }
      if (form && form.el.isConnected) { main.scrollTop = scroll; if (focused) focused.focus({ preventScroll: true }); }
      const at = document.activeElement === document.body && keyboard();
      if (at) at.focus({ preventScroll: true });
    },

    renderStatus() {
      const t = this.tree;
      clear(this.el.status);
      if (!t) return;
      const fams = Object.keys(t.data.families).length, sel = this.selected;
      this.el.status.append(
        h('span', `${t.count} ${t.count === 1 ? 'person' : 'people'} · ${fams} ${fams === 1 ? 'family' : 'families'}`),
        h('span', sel ? 'Selected: ' + nameText(t, sel) + ' (' + sel + ')' : ''),
        h('span.grow'),
        h('span', this.path ? Storage.baseName(this.path) : 'Not saved yet'),
        h('span', t.dirty ? h('a', { href: '#', title: 'Review changes before saving', onclick: (e) => { e.preventDefault(); this.command('changes'); } }, 'Unsaved changes') : this.path ? 'All changes saved' : ''));
    },

    async renderWelcome(main) {
      const recent = await Storage.recent();
      if (this.tree || main.firstChild) return; // a tree was opened, or this was drawn again, while waiting
      main.appendChild(h('div.empty-state',
        h('div.big', 'Welcome to FamilyTree'),
        h('p', 'Open your family tree: a GEDCOM file (.ged) from FamilyTree or another program.'),
        h('p', h('button.btn.primary', { onclick: () => this.command('open') }, 'Open a tree…'), ' ',
          h('button.btn', { onclick: () => this.command('new') }, 'Start a new tree')),
        Storage.isNative ? h('p', h('a', { href: '#', onclick: (e) => { e.preventDefault(); this.command('restore'); } }, 'Restore from backup…')) : null,
        recent && recent.length ? h('div', { style: { marginTop: '24px' } }, h('div.muted', 'Recent files'),
          recent.map(p => h('div', h('a', { href: '#', onclick: (e) => { e.preventDefault(); this.command('openPath', p); } }, p)))) : null,
        Storage.isNative ? null : h('p.muted', { style: { marginTop: '30px' } }, 'Tip: you can also drag a .ged file onto this window.')));
    },
  };

  const SHORTCUTS = [
    ['File', [['Ctrl+O', 'Open a tree'], ['Ctrl+S', 'Save'], ['Ctrl+Shift+S', 'Save as'], ['Ctrl+W', 'Close the tree'], ['Ctrl+P', 'Print the page'], ['Ctrl+,', 'Settings']]],
    ['Edit', [['F2', 'Edit the selected person'], ['Ctrl+Enter', 'Save the form you are filling in'], ['Esc', 'Close a window or menu'], ['Ctrl+Z', 'Undo'], ['Ctrl+Y', 'Redo']]],
    ['Find', [['Ctrl+F', 'Find a person'], ['Ctrl+Shift+F', 'Search tree'], ['Ctrl+H', 'Go to the primary individual'], ['Alt+Left', 'Back'], ['Alt+Right', 'Forward'], ['Up / Down', 'Move through a list'], ['Enter', 'Go to the person in the list']]],
    ['View', [...VIEW_ORDER.slice(0, 9).map((v, i) => ['Ctrl+' + (i + 1), () => FT.Views[v].label]), ['Ctrl+B', 'Show or hide the names sidebar'], ['Ctrl+Tab', 'Next tree'], ['Ctrl+Shift+Tab', 'Previous tree'],
      ['Ctrl++ / Ctrl+-', 'Zoom in or out'], ['Ctrl+0', 'Actual size'], ['F1', 'Keyboard shortcuts']]],
  ];
  function shortcutsWindow() {
    const d = FT.UI.dialog({ title: 'Keyboard shortcuts', buttons: [{ label: 'Close', primary: true }] });
    d.el.classList.add('keys-dialog');
    d.body.append(...SHORTCUTS.map(([name, keys]) => h('section', h('h4', name), h('table.facts', keys.map(([key, what]) => h('tr', h('th', h('kbd', key)), h('td', typeof what === 'function' ? what() : what)))))));
  }

  /** A name typed in one box, as a name with its parts: "Helen Oak", "Oak, Helen", "Anna van der Berg". usual: the name it would start with, which may have a surname */
  function typedName(text, usual) {
    const name = { type: 'birth', given: '', surname: '', prefix: '', suffix: '', ...usual }, comma = text.indexOf(',');
    if (comma > 0) return { ...name, given: text.slice(comma + 1).trim(), surname: text.slice(0, comma).trim() };
    const words = text.split(/\s+/);
    if (words.length === 1) return FT.UI.fold(text) === FT.UI.fold(name.surname) ? name : { ...name, given: text };
    let at = words.length - 1;
    while (at > 1 && /^(van|von|der|den|de|del|della|di|da|dos|du|la|le|ten|ter|af|av|mac|o)$/i.test(words[at - 1])) at--;
    return { ...name, given: words.slice(0, at).join(' '), surname: words.slice(at).join(' ') };
  }

  function promptText(title, label, value) {
    return new Promise((resolve) => {
      const inp = h('input.f', { type: 'text', value: value || '', style: { width: '100%' } });
      const d = FT.UI.dialog({ title, narrow: true, onClose: (r) => resolve(r === undefined ? null : r),
        buttons: [{ label: 'Cancel', action: (c) => c(null) }, { label: 'OK', primary: true, action: (c) => c(inp.value) }] });
      d.body.append(h('div.muted', { style: { marginBottom: '6px' } }, label), inp);
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); d.close(inp.value); } });
      setTimeout(() => { inp.focus(); inp.select(); }, 0);
    });
  }

  FT.app = app;
  FT.promptText = promptText;
  root.addEventListener('DOMContentLoaded', () => app.init());
})(window);
