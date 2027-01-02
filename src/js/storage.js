/* storage.js — opening and saving files.
 * Trees are saved as GEDCOM 7 (.ged); older GEDCOM files can be opened too.
 * In the Windows program this goes through window.ftNative (see preload.js), which reads and
 * writes files directly and makes a backup copy on every save.
 * Opened as a plain web page (for testing) it falls back to the browser's file pickers/downloads.
 */
(function (root) {
  'use strict';
  const FT = root.FT;
  const native = root.ftNative || null;

  function pickFileBrowser(accept) {
    return new Promise((resolve) => {
      const inp = document.createElement('input');
      inp.type = 'file'; inp.accept = accept;
      inp.onchange = async () => {
        const f = inp.files[0];
        resolve(f ? { path: f.name, name: f.name, text: await f.text() } : null);
      };
      inp.click();
    });
  }

  function download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: type || 'application/octet-stream' }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  const handles = new Map(); // by file name: File System Access handles, when the browser supports it

  let treePath = null, treeCount = 0; // the open tree's file, and how many there have been (see photoUrl)

  let progress = null;
  if (native) native.onProgress((done, total) => { if (progress) progress(done, total); });

  const Storage = {
    isNative: !!native,

    baseName(path) { return (path || '').split(/[\\/]/).pop(); },

    async open() {
      if (native) return native.openDialog();
      if (root.showOpenFilePicker) {
        try {
          const [hdl] = await root.showOpenFilePicker({ types: [{ description: 'Family tree', accept: { 'text/plain': ['.ged', '.gedcom'] } }] });
          const f = await hdl.getFile();
          handles.set(f.name, hdl);
          return { path: f.name, name: f.name, text: await f.text() };
        } catch (e) { if (e.name === 'AbortError') return null; }
      }
      return pickFileBrowser('.ged,.gedcom');
    },

    async openPath(path) { return native ? native.openPath(path) : null; },

    /** Save to the current path (or ask for one). Returns {path, backup} or null if cancelled. */
    async save(path, text, suggestedName) {
      if (native) return path ? native.save(path, text) : native.saveAsDialog(suggestedName || 'Family Tree.ged', text);
      if (path && handles.has(path)) {
        const w = await handles.get(path).createWritable();
        await w.write(text); await w.close();
        return { path };
      }
      return Storage.saveAs(text, suggestedName || path);
    },

    async saveAs(text, suggestedName) {
      if (native) return native.saveAsDialog(suggestedName || 'Family Tree.ged', text);
      if (root.showSaveFilePicker) {
        try {
          const hdl = await root.showSaveFilePicker({ suggestedName: suggestedName || 'Family Tree.ged', types: [{ description: 'GEDCOM 7 family tree', accept: { 'text/plain': ['.ged'] } }] });
          handles.set(hdl.name, hdl);
          const w = await hdl.createWritable();
          await w.write(text); await w.close();
          return { path: hdl.name };
        } catch (e) { if (e.name === 'AbortError') return null; throw e; }
      }
      download(suggestedName || 'Family Tree.ged', text, 'text/plain');
      return { path: suggestedName || 'Family Tree.ged' };
    },

    async exportText(suggestedName, text, kind) {
      if (native) return native.exportDialog(suggestedName, text, kind || 'ged');
      download(suggestedName, text, 'text/plain');
      return { path: suggestedName };
    },

    // ---------- a tree with its files in one (see gedzip.js): only in the Windows program ----------
    /** What would go with this tree: { count, bytes, missing } */
    async bundleInfo(text) { return native ? native.bundleInfo(text) : null; },
    /** Asks where. kind: 'backup' or 'export'. Without files, it saves only the tree. Returns { path, files, bytes }, or null if cancelled */
    async saveBundle(name, text, kind, withFiles) {
      if (native) return native.saveBundle(name, text, kind, !!withFiles);
      download(name + '.ged', text, 'text/plain');
      return { path: name + '.ged', files: 0, bytes: 0 };
    },
    /** Asks for the backup if there is no file, and where to put it. Returns what open() does, with { missing: [name] } */
    async restoreBundle(file) { return native ? native.restoreBundle(file) : null; },
    /** cb(bytes done, bytes in all) while one of these is at work, or null for nobody */
    onProgress(cb) { progress = cb; },
    cancelWork() { if (native) native.cancelWork(); },

    // ---------- photos and other files ----------
    /** Tell the program which tree file is open (photo paths are relative to its folder).
     * origin: for a tree that isn't saved yet, the older file it came from, which has its photos beside it. */
    setTreePath(p, origin) {
      const now = p || origin || null;
      if (now !== treePath) { treePath = now; treeCount++; }
      if (native) native.setTreePath(p || null, origin || null);
    },
    /** A file could be opened: it goes in the list of recent files */
    opened(path) { if (native && path) native.opened(path); },
    /** Let the person pick photos or other files; they're copied beside the tree. Resolves { files:[{file,form,title}] }, { error } or null. */
    async addPhotos(treePath, many) {
      if (native) return native.addPhotos(treePath, many !== false);
      // Plain web page (testing only): the picture is kept inside the tree as data
      const f = await new Promise((resolve) => {
        const inp = document.createElement('input');
        inp.type = 'file'; inp.accept = Object.keys(FT.MediaFiles.MIME).map(x => '.' + x).join();
        inp.onchange = () => resolve(inp.files[0] || null);
        inp.click();
      });
      if (!f) return null;
      const url = await new Promise((resolve) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.readAsDataURL(f); });
      return { files: [{ file: url, form: FT.MediaFiles.formFor(f.name), title: f.name.replace(/\.[^.]+$/, '') }] };
    },
    /** An address the page can show or play a file from (null if it can't be shown here). It is different for each tree opened:
     * the page keeps pictures by their address, and would show the last tree's picture for a file of the same name. */
    photoUrl(file) {
      if (/^(data|blob):/i.test(file || '')) return file;
      return native && file ? 'ftmedia://photo/' + encodeURIComponent(file) + '?t=' + treeCount : null;
    },
    /** Which trees are open, in the order of their tabs, and which is shown: they are opened again at the next start */
    setOpenTrees(paths, active) { if (native) native.setOpenTrees(paths, active); },
    /** Copy files of one tree beside another. Returns { files: [[path in the first, path in the other]], missing }, or null if it was cancelled */
    async copyMediaTo(from, to, files) { return native ? native.copyMediaTo(from, to, files) : { files: [], missing: 0 }; },
    async openPhoto(treePath, file) { if (native) return native.openPhoto(treePath, file); return null; },

    /** { files: [as open() gives], active }. restored: there is a tree open already, from restoring unsaved changes */
    async startup(restored) { return native ? native.getStartup(!!restored) : { files: [], active: null }; },
    async recent() { return native ? native.recent() : []; },
    onMenu(cb) { if (native) native.onMenu(cb); },
    onCloseRequest(cb) { if (native) native.onCloseRequest(cb); },
    closeNow() { if (native) native.closeNow(); },
    setTitle(t) { document.title = t; if (native) native.setTitle(t); },
    setHasPeople(has) { if (native) native.setHasPeople(has); },
    setDirty(d) { if (native) native.setDirty(d); },
    async printToPDF(name) { if (native) return native.printToPDF(name); root.print(); return null; },
    printPage() { if (native) native.printPage(); else root.print(); },
    /** Save a report (see js/reports/writers.js for the kinds). data: text, or bytes; for a PDF, the page to make it from.
     * Returns { path, problem }, or null if cancelled */
    async saveReport(name, kind, data, openIt) {
      if (native) return native.saveReport(name, kind, data, !!openIt);
      const ext = kind === 'pdf' ? 'html' : kind; // a browser can't make the PDF
      download(name + '.' + ext, data);
      return { path: name + '.' + ext };
    },
    /** Asks which printer to use. page: { paper: 'A4', landscape } */
    async printReport(html, page) { if (native) await native.printReport(html, page); },

    /** The full path of a file dragged onto the window (null outside the Windows program). */
    pathForFile(file) { return native ? native.pathForFile(file) : null; },
    logError(msg) { if (native) native.logError(msg); },

    // ---------- settings (see settings.js and prefs.js) ----------
    /** { values, folders, windowsDates, problem } */
    async settings() {
      if (native) return native.getSettings();
      try { return { values: JSON.parse(localStorage.getItem('ft.prefs') || '{}') }; } catch (e) { return { values: {} }; }
    },
    /** Returns what went wrong, or '' */
    async setSetting(key, value) {
      if (native) return native.setSetting(key, value);
      const { values } = await Storage.settings();
      localStorage.setItem('ft.prefs', JSON.stringify(Object.assign({}, values, { [key]: value })));
      return '';
    },
    // Folders are chosen by the Windows program, which hands back { problem, folders }, or null if none was chosen
    async chooseFolder(kind) { return native ? native.chooseFolder(kind) : null; },
    async clearFolder(kind) { return native ? native.clearFolder(kind) : null; },
    // The open tree's own colour: '#rrggbb', or '' for none. Kept on this computer, by where the tree file is
    async treeColor(path) {
      if (native) return native.getTreeColor();
      try { return JSON.parse(localStorage.getItem('ft.treeColors') || '{}')[path] || ''; } catch (e) { return ''; }
    },
    /** Returns what went wrong, or '' */
    async setTreeColor(path, color) {
      if (native) return native.setTreeColor(color);
      localStorage.setItem('ft.treeColors', JSON.stringify({ [path]: color })); // (testing only: one tree is enough)
      return '';
    },
    async openFolder(kind) { return native ? native.openFolder(kind) : ''; },

    // ---------- places and the map (see places.js and mapfile.js): only in the Windows program ----------
    /** Where places are, in the same order: { sure, at, others, part } for each, as described at find in places.js */
    async findPlaces(names) { return native ? native.findPlaces(names) : names.map(() => null); },
    /** The largest settlements in part of the map: [name, lat, lon]. codes: the countries it shows, or none for only the larger towns */
    async placesInside(box, codes, most) { return native ? native.placesInside(box, codes, most) : []; },
    /** How a tree writes places, for the next two. list: [[place, how often it is used]] */
    async placeStyle(list) { return native ? native.placeStyle(list) : null; },
    /** Suggestions for what is typed so far: [{ text, note }] */
    async suggestPlaces(typed, style, most) { return native ? native.suggestPlaces(typed, style, most) : []; },
    /** The county check, for [[place, year or 0]]: what it says about each, or null */
    async checkPlaces(list, style) { return native ? native.checkPlaces(list, style) : list.map(() => null); },
    /** The outline map, as bytes for FT.MapFile.read, or null */
    async mapData() { return native ? native.mapData() : null; },
    /** Blocks of the detailed map, by number, each as bytes for FT.MapFile.block, or null where there is only sea */
    async mapBlocks(ids) { return native ? native.mapBlocks(ids) : ids.map(() => null); },

    // ---------- recovery of unsaved changes (see main.js) ----------
    // slot: 1 to 4, a number each open tree has for this
    /** Returns what went wrong, or '' */
    async saveRecovery(slot, text, info) { return native ? native.saveRecovery(slot, text, info) : ''; },
    clearRecovery(slot) { if (native) native.clearRecovery(slot); },
    async recovery() { return native ? native.getRecovery() : []; },
    async restoreRecovery(slot) { return native ? native.restoreRecovery(slot) : null; },
    recoveryRestored(slot) { if (native) native.recoveryRestored(slot); },
    async version() { return native ? native.version() : ''; },
  };

  // Anything that goes wrong in the window is also written to the log file (Help > Show log file)
  if (native) {
    const describe = (x) => (x && x.stack) || (x && typeof x === 'object' ? (() => { try { return JSON.stringify(x); } catch (e) { return String(x); } })() : String(x));
    const origError = console.error.bind(console);
    console.error = (...args) => { origError(...args); native.logError(args.map(describe).join(' ')); };
    root.addEventListener('error', (e) => native.logError(describe(e.error || e.message)));
    root.addEventListener('unhandledrejection', (e) => native.logError('Unhandled: ' + describe(e.reason)));
  }

  FT.Storage = Storage;
})(window);
