/* app.js — the main window: top bar, side bar, the six views, and every command
 * (open/save, navigation, adding relatives, undo...). */
(function (root) {
  'use strict';
  const FT = root.FT;
  const { h, clear, personLink, toast, confirm, choose, pickPerson } = FT.UI;
  const Storage = FT.Storage;
  const Dates = FT.Dates;

  const VIEW_ORDER = ['family', 'pedigree', 'descendants', 'individual', 'timeline', 'namelist'];

  const app = {
    tree: null,
    path: null,
    current: null,
    view: 'family',
    history: [],
    histPos: -1,
    famChoice: {}, // which spouse family to show per person in the Family view
    viewState: {}, // per-view settings (e.g. Name List sort)

    // ---------- start-up ----------
    async init() {
      this.buildChrome();
      this.bindKeys();
      Storage.onMenu((cmd, arg) => this.command(cmd, arg));
      Storage.onCloseRequest(() => this.requestClose());
      root.addEventListener('beforeunload', (e) => { if (!Storage.isNative && this.tree && this.tree.dirty) { e.preventDefault(); e.returnValue = ''; } });
      this.bindDrop();
      let rz;
      root.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (this.tree && ['pedigree', 'timeline'].includes(this.view) && !document.querySelector('.overlay')) this.render(); }, 200); });
      try { this.viewState = JSON.parse(localStorage.getItem('ft.viewState') || '{}'); } catch (e) { this.viewState = {}; }
      const lastView = localStorage.getItem('ft.view');
      if (VIEW_ORDER.includes(lastView)) this.view = lastView;
      let opened = false;
      try {
        const s = await Storage.startup();
        if (s && s.text) { this.load(s.text, s.path); opened = true; }
        else if (s && s.error) toast(s.error, true);
      } catch (e) { toast('Could not reopen the last file: ' + e.message, true); }
      if (!opened) this.render();
    },

    buildChrome() {
      const top = document.getElementById('topbar');
      const tb = (ico, label, title, cmd, id) => h('button.tb', { id, title, onclick: () => this.command(cmd) }, h('span.ico', ico), label);
      this.el = {};
      this.el.title = h('span.title', 'FamilyTree');
      this.el.back = tb('◀', '', 'Back (Alt+Left)', 'back');
      this.el.fwd = tb('▶', '', 'Forward (Alt+Right)', 'forward');
      this.el.home = tb('⌂', 'Home', 'Go to the primary individual (Ctrl+H)', 'home');
      this.el.find = h('input#quickfind', { type: 'search', placeholder: 'Find a person…  (Ctrl+F)', autocomplete: 'off' });
      this.el.findWrap = h('div#quickfind-wrap', this.el.find);
      this.el.undo = tb('↶', 'Undo', 'Undo (Ctrl+Z)', 'undo');
      this.el.redo = tb('↷', 'Redo', 'Redo (Ctrl+Y)', 'redo');
      this.el.add = tb('＋', 'Add person', 'Add a person who is not yet linked to anyone', 'addPerson');
      this.el.save = tb('💾', 'Save', 'Save (Ctrl+S)', 'save');
      const fileBtn = h('button.tb', { title: 'File', onclick: (e) => this.fileMenu(e.currentTarget) }, h('span.ico', '☰'), 'File');
      top.append(this.el.title, this.el.back, this.el.fwd, this.el.home, this.el.findWrap, h('span.spacer'),
        this.el.add, this.el.undo, this.el.redo, this.el.save);
      if (!Storage.isNative) top.append(fileBtn);
      this.bindQuickFind();

      const side = document.getElementById('side');
      this.el.nav = {};
      VIEW_ORDER.forEach((v, i) => {
        const V = FT.Views[v];
        const b = h('button.navbtn', { onclick: () => this.setView(v), title: V.label + ' (Ctrl+' + (i + 1) + ')' },
          h('span.ico', V.icon), V.label, h('span.key', String(i + 1)));
        this.el.nav[v] = b;
        side.appendChild(b);
      });
      side.appendChild(h('h4', 'Bookmarks'));
      this.el.bookmarks = h('div#bookmarks');
      side.appendChild(this.el.bookmarks);
      side.appendChild(h('h4', 'Recent'));
      this.el.recentPeople = h('div#bookmarks');
      side.appendChild(this.el.recentPeople);

      this.el.status = document.getElementById('status');
      this.el.main = document.getElementById('main');
    },

    fileMenu(btn) {
      const r = btn.getBoundingClientRect();
      FT.UI.menu([
        { label: 'New tree…', action: () => this.command('new') },
        { label: 'Open…', sub: 'Ctrl+O', action: () => this.command('open') },
        { label: 'Save', sub: 'Ctrl+S', action: () => this.command('save') },
        { label: 'Save as…', action: () => this.command('saveAs') },
        '-',
        { label: 'Import GEDCOM…', action: () => this.command('importGedcom') },
        { label: 'Export GEDCOM…', action: () => this.command('exportGedcom') },
        '-',
        { label: 'Tree title…', action: () => this.command('rename') },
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
        if (!results.length) dd.appendChild(h('div.item.muted', 'No one matches'));
        results.forEach((p, i) => dd.appendChild(h('div.item' + (i === active ? '.active' : ''), {
          onmousedown: (e) => { e.preventDefault(); pick(p.id); },
        }, h('span', h('span.sexmark.' + p.sex, FT.UI.SEX_MARK[p.sex] || '·'), ' ', this.tree.displayName(p)),
        h('span.sub', [this.tree.lifespan(p), p.id].filter(Boolean).join(' · ')))));
        this.el.findWrap.appendChild(dd);
      };
      const pick = (id) => { inp.value = ''; close(); inp.blur(); this.go(id); };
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
        const inField = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
        const modal = document.querySelector('.overlay');
        const ctrl = e.ctrlKey || e.metaKey;
        if (ctrl && e.key.toLowerCase() === 's') { e.preventDefault(); if (!modal) this.command(e.shiftKey ? 'saveAs' : 'save'); return; }
        if (modal) return;
        if (ctrl && e.key.toLowerCase() === 'o') { e.preventDefault(); this.command('open'); }
        else if (ctrl && e.key.toLowerCase() === 'f') { e.preventDefault(); this.el.find.focus(); }
        else if (ctrl && e.key.toLowerCase() === 'h') { e.preventDefault(); this.command('home'); }
        else if (ctrl && !inField && e.key.toLowerCase() === 'z') { e.preventDefault(); this.command(e.shiftKey ? 'redo' : 'undo'); }
        else if (ctrl && !inField && e.key.toLowerCase() === 'y') { e.preventDefault(); this.command('redo'); }
        else if (ctrl && /^[1-6]$/.test(e.key)) { e.preventDefault(); this.setView(VIEW_ORDER[+e.key - 1]); }
        else if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); this.command('back'); }
        else if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); this.command('forward'); }
        else if (e.key === 'F2' && this.current) { e.preventDefault(); this.editPerson(this.current); }
      });
    },

    bindDrop() {
      document.addEventListener('dragover', (e) => e.preventDefault());
      document.addEventListener('drop', async (e) => {
        e.preventDefault();
        const f = e.dataTransfer.files[0];
        if (!f) return;
        const text = await f.text();
        if (!(await this.confirmDiscard())) return;
        if (/\.ged(com)?$/i.test(f.name)) this.importGedcomText(text, f.name);
        else this.load(text, f.path || f.name);
      });
    },

    // ---------- loading & saving ----------
    load(text, path) {
      let tree;
      try { tree = FT.Tree.parse(text); }
      catch (e) { toast(e.message, true); return false; }
      this.setTree(tree, path);
      return true;
    },

    setTree(tree, path) {
      if (this.unsub) this.unsub();
      this.tree = tree;
      this.path = path || null;
      this.unsub = tree.onChange((kind) => this.onTreeChange(kind));
      this.history = []; this.histPos = -1; this.famChoice = {};
      // The program always starts on the primary individual
      const start = tree.meta.homePerson && tree.person(tree.meta.homePerson) ? tree.meta.homePerson : tree.personIds()[0];
      this.current = null;
      if (start) this.go(start); else this.render();
    },

    onTreeChange() {
      if (this.current && !this.tree.person(this.current)) this.current = this.tree.meta.homePerson || this.tree.personIds()[0] || null;
      Storage.setDirty(this.tree.dirty);
      this.render();
    },

    suggestedName() {
      if (this.path) return Storage.baseName(this.path);
      return (this.tree.meta.title || 'Family Tree').replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, '_') + '.ftree';
    },

    async save(asNew) {
      if (!this.tree) return false;
      const errs = this.tree.checkLinks();
      if (errs.length) console.warn('Link problems before save:', errs);
      try {
        const text = this.tree.serialize();
        const r = asNew ? await Storage.saveAs(text, this.suggestedName()) : await Storage.save(this.path, text, this.suggestedName());
        if (!r) return false;
        this.path = r.path;
        this.tree.markSaved();
        Storage.setDirty(false);
        toast('Saved' + (r.backup ? ' (previous version kept in ftree-backups)' : ''));
        this.render();
        return true;
      } catch (e) {
        toast('Could not save: ' + e.message, true);
        return false;
      }
    },

    /** If there are unsaved changes, ask what to do. Returns true if it's OK to continue. */
    async confirmDiscard() {
      if (!this.tree || !this.tree.dirty) return true;
      const r = await choose('Unsaved changes', 'Save the changes to "' + (this.tree.meta.title || 'this tree') + '" first?', [
        { key: 'cancel', label: 'Cancel' }, { key: 'discard', label: "Don't save", danger: true }, { key: 'save', label: 'Save', primary: true },
      ]);
      if (r === 'save') return this.save();
      return r === 'discard';
    },

    async requestClose() {
      if (await this.confirmDiscard()) Storage.closeNow();
    },

    importGedcomText(text, name) {
      try {
        const title = (name || 'Family Tree').replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ');
        const { data, report } = FT.Gedcom.importGedcom(text, { title });
        const tree = new FT.Tree(data);
        tree.dirty = true;
        this.setTree(tree, null);
        Storage.setDirty(true);
        const skipped = Object.entries(report.skipped).map(([k, v]) => `${v} ${k}`).join(', ');
        const msg = `Imported ${report.people} people and ${report.families} families from ${report.source || 'the GEDCOM file'}.` +
          (skipped ? `\nNot imported: ${skipped}.` : '') +
          (report.warnings.length ? `\n${report.warnings.length} link problem(s) were repaired.` : '') +
          '\n\nUse Save to create your .ftree file.';
        FT.UI.confirm('Import finished', msg, 'OK');
      } catch (e) { toast('Could not import: ' + e.message, true); }
    },

    // ---------- navigation ----------
    go(pid, view) {
      if (!this.tree || !this.tree.person(pid)) return;
      if (view) this.view = view;
      if (pid !== this.current) {
        this.history = this.history.slice(0, this.histPos + 1);
        this.history.push(pid);
        if (this.history.length > 300) this.history.shift();
        this.histPos = this.history.length - 1;
        this.current = pid;
      }
      this.render();
      this.el.main.scrollTop = 0;
    },

    setView(v) {
      this.view = v;
      localStorage.setItem('ft.view', v);
      this.render();
    },

    saveViewState() { localStorage.setItem('ft.viewState', JSON.stringify(this.viewState)); },

    // ---------- commands (toolbar, keys and the Windows menu all come here) ----------
    async command(cmd, arg) {
      const t = this.tree;
      // From the Windows menu, Undo/Redo in a text box should undo typing, not tree changes
      const ae = document.activeElement;
      if ((cmd === 'undo' || cmd === 'redo') && ae && /^(INPUT|TEXTAREA)$/.test(ae.tagName)) { document.execCommand(cmd); return; }
      // While a dialog is open, ignore menu commands that would change the tree underneath it
      if (document.querySelector('.overlay') && !['about', 'print'].includes(cmd)) return;
      switch (cmd) {
        case 'new': {
          if (!(await this.confirmDiscard())) return;
          const tree = new FT.Tree(FT.Tree.emptyData('Family Tree'));
          this.setTree(tree, null);
          this.addPerson(true);
          break;
        }
        case 'open': {
          if (!(await this.confirmDiscard())) return;
          const f = await Storage.open();
          if (f) this.load(f.text, f.path);
          break;
        }
        case 'openPath': {
          if (!(await this.confirmDiscard())) return;
          const f = await Storage.openPath(arg);
          if (f && f.text) this.load(f.text, f.path); else if (f && f.error) toast(f.error, true);
          break;
        }
        case 'save': return this.save(false);
        case 'saveAs': return this.save(true);
        case 'importGedcom': {
          if (!(await this.confirmDiscard())) return;
          const f = await Storage.importGedcomFile();
          if (f) this.importGedcomText(f.text, Storage.baseName(f.path));
          break;
        }
        case 'exportGedcom': {
          if (!t) return;
          const r = await FT.UI.choose('Export GEDCOM', 'GEDCOM files can be opened by Ancestral Quest, FamilySearch, Ancestry and most other family tree programs.\n\nPeople marked private are left out if you choose "Without private people".', [
            { key: null, label: 'Cancel' }, { key: 'priv', label: 'Without private people' }, { key: 'all', label: 'Everyone', primary: true },
          ]);
          if (!r) return;
          const name = this.suggestedName().replace(/\.ftree$/i, '') + '.ged';
          const text = FT.Gedcom.exportGedcom(t, { excludePrivate: r === 'priv', filename: name });
          const res = await Storage.exportText(name, text, 'ged');
          if (res) toast('Exported ' + Storage.baseName(res.path));
          break;
        }
        case 'rename': {
          if (!t) return;
          const v = await promptText('Tree title', 'Title of this family tree:', t.meta.title);
          if (v != null && v.trim()) t.change('Rename tree', () => { t.data.meta.title = v.trim(); });
          break;
        }
        case 'undo': if (t && t.canUndo()) { const l = t.undoLabel(); t.undo(); toast('Undone: ' + l); } break;
        case 'redo': if (t && t.canRedo()) { const l = t.redoLabel(); t.redo(); toast('Redone: ' + l); } break;
        case 'home': if (t && t.meta.homePerson) this.go(t.meta.homePerson); break;
        case 'back': if (this.histPos > 0) { this.histPos--; this.current = this.history[this.histPos]; this.render(); } break;
        case 'forward': if (this.histPos < this.history.length - 1) { this.histPos++; this.current = this.history[this.histPos]; this.render(); } break;
        case 'addPerson': this.addPerson(); break;
        case 'editPerson': if (this.current) this.editPerson(this.current); break;
        case 'setHome': if (this.current) this.setHome(this.current); break;
        case 'addSpouse': if (this.current) this.addSpouse(this.current); break;
        case 'addChild': if (this.current) this.addChildTo(this.current); break;
        case 'addParents': if (this.current) this.addParents(this.current); break;
        case 'deletePerson': if (this.current) this.deletePerson(this.current); break;
        case 'view': this.setView(arg); break;
        case 'print': this.el.main.classList.add('printing'); await Storage.printToPDF((t && t.meta.title) || 'Family Tree'); this.el.main.classList.remove('printing'); break;
        case 'about': FT.UI.confirm('About FamilyTree', 'FamilyTree 1.0\nA family tree editor that keeps your tree in a readable .ftree file.\nEverything stays on this computer.', 'OK'); break;
      }
    },

    // ---------- people & relatives ----------
    async editPerson(pid) {
      const fields = await FT.PersonEditor.open(this, pid);
      if (fields) this.tree.updatePerson(pid, fields);
    },

    async addPerson(first) {
      if (!this.tree) return;
      const fields = await FT.PersonEditor.open(this, null, { title: first ? 'Add the first person' : 'Add a person' });
      if (!fields) return;
      const id = this.tree.addPerson(fields);
      this.go(id);
    },

    setHome(pid) {
      this.tree.setHome(pid);
      toast(this.tree.displayName(pid) + ' is now the primary individual. The program will open on them.');
    },

    /** Ask for an existing person or create one. Returns {id} (existing), {fields} (new) or null. */
    async getPerson(title, defaults, exclude, hint, skipLabel) {
      const r = await pickPerson(this, { title, exclude, hint, skipLabel });
      if (!r) return null;
      if (r.skip) return { skip: true };
      if (r.id) return { id: r.id };
      const fields = await FT.PersonEditor.open(this, null, { title, defaults });
      return fields ? { fields } : null;
    },

    async addSpouse(pid) {
      const t = this.tree, p = t.person(pid);
      const sex = p.sex === 'M' ? 'F' : p.sex === 'F' ? 'M' : 'U';
      const r = await this.getPerson('Add a spouse for ' + t.displayName(p), { sex }, [pid], 'Choose someone already in the tree, or add a new person.');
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
            'With ', sf.spouse ? t.displayName(sf.spouse) : 'unknown spouse', ' ', h('span.years', t.lifespan(sf.spouse) || ''))));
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
      const r = await this.getPerson('Add a child', { names: [{ type: 'birth', given: '', surname, prefix: '', suffix: '' }] }, exclude, 'Choose someone already in the tree, or add a new person.');
      if (!r) return;
      const cid = t.change('Add child', () => {
        const id = r.id || t.addPerson(r.fields);
        let famId = fid;
        if (!famId) {
          const par = t.person(parentId);
          famId = par.sex === 'F' ? t.addFamily(null, parentId) : t.addFamily(parentId, null);
        }
        t.addChild(famId, id);
        return id;
      });
      if (fid || parentId) this.render();
      return cid;
    },

    /** Add a parent into one of the two parent slots. role: 'husband' | 'wife' (the slot, not the sex) */
    async addParent(pid, role) {
      const t = this.tree, p = t.person(pid);
      const pf = t.primaryParents(pid);
      const sex = t.emptySlotSex(pf && pf.family, role);
      const surname = sex === 'M' ? t.primaryName(p).surname : '';
      const label = t.parentLabel({ sex }).toLowerCase();
      const r = await this.getPerson(`Add ${label} of ${t.displayName(p)}`,
        { sex, names: [{ type: 'birth', given: '', surname, prefix: '', suffix: '' }] }, [pid]);
      if (!r || r.skip) return;
      t.change('Add ' + label, () => {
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
        const ok = await confirm('Add parents', t.displayName(pid) + ' already has both parents. Add another set (for example adoptive parents)?', 'Add another set');
        if (!ok) return;
      }
      const p = t.person(pid);
      const fr = await this.getPerson('Father (or first parent) of ' + t.displayName(p), { sex: 'M', names: [{ type: 'birth', given: '', surname: t.primaryName(p).surname }] }, [pid], null, 'Skip (unknown)');
      if (!fr) return;
      const mr = await this.getPerson('Mother (or second parent) of ' + t.displayName(p), { sex: 'F' }, [pid], null, 'Skip (unknown)');
      if (!mr) return;
      if (fr.skip && mr.skip) return;
      t.change('Add parents', () => {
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
      const ok = await confirm('Delete person', `Delete ${t.displayName(p)} ${t.lifespan(p) ? '(' + t.lifespan(p) + ')' : ''} from the tree?` +
        (links ? `\n\nThey will be unlinked from ${links} family group(s). Their relatives are not deleted.` : '') +
        '\n\nYou can undo this with Ctrl+Z.', 'Delete', true);
      if (!ok) return;
      t.deletePerson(pid);
      toast('Deleted ' + t.displayName(p) + ' — Ctrl+Z to undo');
    },

    async editFamily(fid) {
      const fields = await FT.FamilyEditor.open(this, fid);
      if (!fields) return;
      const t = this.tree;
      t.change('Edit family', () => {
        t.updateFamily(fid, fields);
        const f = t.family(fid);
        if (f.husband !== fields.husband) t.setSpouse(fid, 'husband', fields.husband);
        if (f.wife !== fields.wife) t.setSpouse(fid, 'wife', fields.wife);
        const keep = new Set(fields.children.map(k => k.id));
        for (const c of f.children.slice()) if (!keep.has(c)) t._unlinkChild(fid, c, true);
        for (const k of fields.children) t.addChild(fid, k.id, k.pedi);
        t.family(fid).children = fields.children.map(k => k.id);
      });
    },

    // ---------- drawing ----------
    render() {
      const t = this.tree;
      const title = t ? (t.meta.title || 'Family Tree') : 'FamilyTree';
      clear(this.el.title).append(t && t.dirty ? h('span.dirty', { title: 'Unsaved changes' }, '● ') : '', title);
      Storage.setTitle((t && t.dirty ? '• ' : '') + title + ' — FamilyTree');
      this.el.back.disabled = this.histPos <= 0;
      this.el.fwd.disabled = this.histPos >= this.history.length - 1;
      for (const b of [this.el.home, this.el.add, this.el.save]) b.disabled = !t;
      this.el.undo.disabled = !t || !t.canUndo();
      this.el.redo.disabled = !t || !t.canRedo();
      this.el.undo.title = t && t.canUndo() ? 'Undo ' + t.undoLabel() + ' (Ctrl+Z)' : 'Undo (Ctrl+Z)';
      this.el.redo.title = t && t.canRedo() ? 'Redo ' + t.redoLabel() + ' (Ctrl+Y)' : 'Redo (Ctrl+Y)';
      this.el.find.disabled = !t;
      for (const [v, b] of Object.entries(this.el.nav)) { b.classList.toggle('active', v === this.view); b.disabled = !t; }

      clear(this.el.bookmarks);
      clear(this.el.recentPeople);
      if (t) {
        if (!t.data.bookmarks.length) this.el.bookmarks.appendChild(h('div.empty', 'Right-click a name and choose Bookmark.'));
        for (const id of t.data.bookmarks) if (t.person(id)) this.el.bookmarks.appendChild(h('span.bm', { onclick: () => this.go(id), title: t.displayName(id) + ' ' + t.lifespan(id) }, t.displayName(id)));
        const seen = [];
        for (let i = this.history.length - 1; i >= 0 && seen.length < 8; i--) {
          const id = this.history[i];
          if (id !== this.current && !seen.includes(id) && t.person(id)) seen.push(id);
        }
        for (const id of seen) this.el.recentPeople.appendChild(h('span.bm', { onclick: () => this.go(id), title: t.lifespan(id) }, t.displayName(id)));
      }

      clear(this.el.status);
      if (t) {
        const fams = Object.keys(t.data.families).length;
        this.el.status.append(
          h('span', `${t.count} people · ${fams} families`),
          h('span', this.current ? 'Selected: ' + t.displayName(this.current) + ' (' + this.current + ')' : ''),
          h('span.grow'),
          h('span', this.path ? Storage.baseName(this.path) : 'Not saved yet'),
          h('span', t.dirty ? 'Unsaved changes' : 'All changes saved'));
      }

      const main = clear(this.el.main);
      if (!t) return this.renderWelcome(main);
      if (!this.current) {
        main.appendChild(h('div.empty-state', h('div.big', 'This tree is empty'), h('button.btn.primary', { onclick: () => this.addPerson(true) }, 'Add the first person')));
        return;
      }
      try { FT.Views[this.view].render(this, main); }
      catch (e) { console.error(e); main.appendChild(h('div.warnlist', 'Something went wrong drawing this view: ' + e.message)); }
    },

    async renderWelcome(main) {
      const recent = await Storage.recent();
      main.appendChild(h('div.empty-state',
        h('div.big', 'Welcome to FamilyTree'),
        h('p', 'Open your .ftree family tree file, or import a GEDCOM file exported from another program.'),
        h('p', h('button.btn.primary', { onclick: () => this.command('open') }, 'Open a tree…'), ' ',
          h('button.btn', { onclick: () => this.command('importGedcom') }, 'Import GEDCOM…'), ' ',
          h('button.btn', { onclick: () => this.command('new') }, 'Start a new tree')),
        recent && recent.length ? h('div', { style: { marginTop: '24px' } }, h('div.muted', 'Recent files'),
          recent.map(p => h('div', h('a', { href: '#', onclick: (e) => { e.preventDefault(); this.command('openPath', p); } }, p)))) : null,
        Storage.isNative ? null : h('p.muted', { style: { marginTop: '30px' } }, 'Tip: you can also drag a .ftree or .ged file onto this window.')));
    },
  };

  function promptText(title, label, value) {
    return new Promise((resolve) => {
      const inp = h('input.f', { type: 'text', value: value || '', style: { width: '100%' } });
      const d = FT.UI.dialog({ title, narrow: true, onClose: (r) => resolve(r === undefined ? null : r),
        buttons: [{ label: 'Cancel', action: (c) => c(null) }, { label: 'OK', primary: true, action: (c) => c(inp.value) }] });
      d.body.append(h('div.muted', { style: { marginBottom: '6px' } }, label), inp);
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') d.close(inp.value); });
      setTimeout(() => { inp.focus(); inp.select(); }, 0);
    });
  }

  FT.app = app;
  FT.promptText = promptText;
  root.addEventListener('DOMContentLoaded', () => app.init());
})(window);
