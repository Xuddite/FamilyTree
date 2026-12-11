/* storage.js — opening and saving files.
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

  let browserHandle = null; // File System Access handle when the browser supports it

  const Storage = {
    isNative: !!native,

    baseName(path) { return (path || '').split(/[\\/]/).pop(); },

    async open() {
      if (native) return native.openDialog();
      if (root.showOpenFilePicker) {
        try {
          const [hdl] = await root.showOpenFilePicker({ types: [{ description: 'Family tree', accept: { 'application/json': ['.ftree'] } }] });
          browserHandle = hdl;
          const f = await hdl.getFile();
          return { path: f.name, name: f.name, text: await f.text() };
        } catch (e) { if (e.name === 'AbortError') return null; }
      }
      return pickFileBrowser('.ftree,.json');
    },

    async openPath(path) { return native ? native.openPath(path) : null; },

    /** Save to the current path (or ask for one). Returns {path, backup} or null if cancelled. */
    async save(path, text, suggestedName) {
      if (native) return path ? native.save(path, text) : native.saveAsDialog(suggestedName || 'Family Tree.ftree', text);
      if (browserHandle && path) {
        const w = await browserHandle.createWritable();
        await w.write(text); await w.close();
        return { path };
      }
      return Storage.saveAs(text, suggestedName || path);
    },

    async saveAs(text, suggestedName) {
      if (native) return native.saveAsDialog(suggestedName || 'Family Tree.ftree', text);
      if (root.showSaveFilePicker) {
        try {
          const hdl = await root.showSaveFilePicker({ suggestedName: suggestedName || 'Family Tree.ftree', types: [{ description: 'Family tree', accept: { 'application/json': ['.ftree'] } }] });
          browserHandle = hdl;
          const w = await hdl.createWritable();
          await w.write(text); await w.close();
          return { path: hdl.name };
        } catch (e) { if (e.name === 'AbortError') return null; throw e; }
      }
      download(suggestedName || 'Family Tree.ftree', text, 'application/json');
      return { path: suggestedName || 'Family Tree.ftree' };
    },

    async importGedcomFile() {
      if (native) return native.importDialog();
      return pickFileBrowser('.ged,.gedcom');
    },

    async exportText(suggestedName, text, kind) {
      if (native) return native.exportDialog(suggestedName, text, kind || 'ged');
      download(suggestedName, text, 'text/plain');
      return { path: suggestedName };
    },

    async startup() { return native ? native.getStartup() : null; },
    async recent() { return native ? native.recent() : []; },
    onMenu(cb) { if (native) native.onMenu(cb); },
    onCloseRequest(cb) { if (native) native.onCloseRequest(cb); },
    closeNow() { if (native) native.closeNow(); },
    setTitle(t) { document.title = t; if (native) native.setTitle(t); },
    setDirty(d) { if (native) native.setDirty(d); },
    async printToPDF(name) { if (native) return native.printToPDF(name); root.print(); return null; },
  };

  FT.Storage = Storage;
})(window);
