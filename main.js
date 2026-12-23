/* main.js — the Windows program around the screens in src/.
 * Handles the window, the menus, and reading/writing files on disk.
 * Trees are saved as GEDCOM 7 (.ged). Other GEDCOM files can be opened too.
 * Every save first copies the previous version into a "FamilyTree backups" folder beside the file,
 * then writes to a temporary file and swaps it in, so a crash can't leave a half-written tree.
 * Photos added to a tree are copied into a "media" folder beside the tree file, and shown through the
 * ftmedia: address, which can only read picture files (never anything else on the computer).
 * Unsaved changes are copied to a recovery file every minute, so they can be restored after a crash or power cut.
 * Problems are written to a log file (Help > Show log file).
 * The program never connects to the internet.
 */
'use strict';
const { app, BrowserWindow, Menu, dialog, ipcMain, shell, session, protocol, net, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { decodeText, writeDurably, keepCopy, stamp, photoPath, windowPlace, PICTURES } = require('./src/files.js');

// ---------- photos ----------
const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp',
  avif: 'image/avif', tif: 'image/tiff', tiff: 'image/tiff', heic: 'image/heic' };
let treeFile = null; // the tree being edited: photo paths like "media/x.jpg" are relative to its folder
protocol.registerSchemesAsPrivileged([{ scheme: 'ftmedia', privileges: { standard: true, secure: true, stream: true } }]);

/** Copy picture files into the tree's media folder; returns their GEDCOM file paths. Reuses an identical copy. */
function copyPhotos(files, base) {
  const dir = path.join(path.dirname(base), 'media');
  fs.mkdirSync(dir, { recursive: true });
  return files.map((src) => {
    const ext = path.extname(src).toLowerCase();
    const stem = path.basename(src, path.extname(src)).replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^-+|-+$/g, '') || 'photo';
    const data = fs.readFileSync(src);
    let name = stem + ext, n = 1;
    while (fs.existsSync(path.join(dir, name))) {
      if (fs.readFileSync(path.join(dir, name)).equals(data)) break; // the same picture is already there
      name = `${stem}-${++n}${ext}`;
    }
    if (!fs.existsSync(path.join(dir, name))) fs.writeFileSync(path.join(dir, name), data);
    return { file: 'media/' + encodeURIComponent(name), form: MIME[ext.slice(1)] || '', title: path.basename(src, path.extname(src)) };
  });
}

const KEEP_BACKUPS = 100; // per tree file
let win = null;
let dirty = false;
let allowClose = false;
let pendingOpen = null; // file passed on the command line (a double-clicked .ged)

// ---------- settings (recent files, window size) ----------
const settingsPath = () => path.join(app.getPath('userData'), 'settings.json');
function loadSettings() {
  try { return JSON.parse(fs.readFileSync(settingsPath(), 'utf8')); } catch (e) { return { recent: [] }; }
}
function saveSettings(s) {
  try { fs.mkdirSync(path.dirname(settingsPath()), { recursive: true }); writeDurably(settingsPath(), JSON.stringify(s, null, 2)); } catch (e) { /* not critical */ }
}
let settings = { recent: [] };
function rememberFile(file) {
  settings.recent = [file].concat((settings.recent || []).filter(f => f.toLowerCase() !== file.toLowerCase())).slice(0, 10);
  settings.lastFile = file;
  saveSettings(settings);
  buildMenu();
}

// ---------- error log ----------
const logPath = () => path.join(app.getPath('userData'), 'logs', 'familytree.log');
function logError(where, msg) {
  try {
    const f = logPath();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    if (fs.existsSync(f) && fs.statSync(f).size > 1e6) fs.renameSync(f, f.replace(/\.log$/, '.old.log')); // keep it small
    fs.appendFileSync(f, `${new Date().toISOString()} [${where}] ${String(msg).slice(0, 4000)}\n`);
  } catch (e) { /* nowhere left to report it */ }
}
process.on('uncaughtException', (e) => logError('main', (e && e.stack) || e));
process.on('unhandledRejection', (e) => logError('main', (e && e.stack) || e));
ipcMain.on('logError', (e, msg) => logError('window', msg));
function showLog() {
  const f = logPath();
  if (fs.existsSync(f)) shell.showItemInFolder(f);
  else dialog.showMessageBox(win, { title: 'Log file', message: 'No problems have been recorded.', detail: 'If something goes wrong, the details are written to:\n' + f });
}

// ---------- which files the window may save to ----------
// Only files that were opened, or chosen in a Save dialog, by this program: the window can't name any other file.
const allowed = new Set();
const fileKey = (f) => path.resolve(f).toLowerCase();
function allow(f) { if (f) allowed.add(fileKey(f)); }
const isAllowed = (f) => !!f && allowed.has(fileKey(f));
const TREE_EXT = /\.(ged|gedcom)$/i;
const BACKUP_FOLDER = 'FamilyTree backups'; // made beside the tree file

function fileArg(argv) {
  return argv.slice(1).find(a => TREE_EXT.test(a) && fs.existsSync(a)) || null;
}

// ---------- files ----------
function readTree(file) {
  if (!file || !TREE_EXT.test(file)) return { error: 'Not a family tree file: ' + file };
  try {
    const { text, note } = decodeText(fs.readFileSync(file));
    allow(file);
    rememberFile(file);
    return { path: file, text, note };
  } catch (e) {
    return { error: 'Could not open ' + file + ': ' + e.message };
  }
}

/** Save: back up the previous version beside the file, write the new one safely, then (if chosen)
 * put a copy in the second backup folder, e.g. on OneDrive or a USB drive. */
function writeWithBackup(file, text) {
  const backup = fs.existsSync(file) ? keepCopy(file, path.join(path.dirname(file), BACKUP_FOLDER), KEEP_BACKUPS) : null;
  writeDurably(file, text);
  let backupWarning = null;
  if (settings.backupDir) {
    try { keepCopy(file, settings.backupDir, KEEP_BACKUPS); } catch (e) {
      logError('backup', e.message);
      backupWarning = 'Saved, but the copy to your second backup folder failed: ' + e.message;
    }
  }
  return { backup, backupWarning };
}

function showBackups() {
  const dir = treeFile && path.join(path.dirname(treeFile), BACKUP_FOLDER);
  if (dir && fs.existsSync(dir)) { shell.openPath(dir); return; }
  dialog.showMessageBox(win, { title: 'Backups', message: 'There are no backups of this tree yet.',
    detail: treeFile ? 'Each time you save, the version before is kept in:\n' + dir : 'Save the tree first. After that, each save keeps the version before.' });
}

async function chooseBackupDir() {
  const now = settings.backupDir;
  const r = await dialog.showMessageBox(win, { title: 'Second backup folder', type: 'question',
    message: now ? 'Every save is also copied to:\n' + now : 'Every save can also be copied to a second folder.',
    detail: 'Choose a folder on another drive, a USB stick or a cloud folder such as OneDrive, so your tree survives if this computer\'s disk fails.',
    buttons: now ? ['Choose another folder…', 'Turn off', 'Cancel'] : ['Choose folder…', 'Cancel'], cancelId: now ? 2 : 1, defaultId: 0 });
  if (r.response === 0) {
    const d = await dialog.showOpenDialog(win, { title: 'Second backup folder', defaultPath: now || app.getPath('documents'), properties: ['openDirectory', 'createDirectory'] });
    if (d.canceled || !d.filePaths.length) return;
    settings.backupDir = d.filePaths[0];
  } else if (now && r.response === 1) delete settings.backupDir;
  else return;
  saveSettings(settings);
  buildMenu();
}

// ---------- recovery of unsaved changes ----------
const recoveryDir = () => path.join(app.getPath('userData'), 'recovery');
const recoveryFiles = () => ({ tree: path.join(recoveryDir(), 'unsaved.ged'), info: path.join(recoveryDir(), 'unsaved.json') });
// True while a copy from last time is waiting for an answer to "Restore unsaved changes?" (or couldn't be read):
// closing the program must not delete it then.
let recoveryUndecided = false;
function clearRecovery() {
  recoveryUndecided = false;
  for (const f of Object.values(recoveryFiles())) try { fs.unlinkSync(f); } catch (e) { /* not there */ }
}
function readRecoveryInfo() {
  const r = recoveryFiles();
  try { return fs.existsSync(r.tree) ? JSON.parse(fs.readFileSync(r.info, 'utf8')) : null; } catch (e) { return null; }
}

const OPEN_FILTER = [{ name: 'Family tree (GEDCOM)', extensions: ['ged', 'gedcom'] }, { name: 'All files', extensions: ['*'] }];
const TREE_FILTER = [{ name: 'GEDCOM 7 family tree', extensions: ['ged'] }];
const GED_FILTER = [{ name: 'GEDCOM', extensions: ['ged', 'gedcom'] }];

/** Never write something that isn't a whole GEDCOM file. */
function checkTree(text) {
  if (!/^\uFEFF?0 HEAD\r?\n/.test(text) || !/\n0 TRLR\r?\n?$/.test(text)) throw new Error('The tree could not be written (it was not a complete GEDCOM file).');
}

function defaultDir() {
  return settings.lastFile ? path.dirname(settings.lastFile) : app.getPath('documents');
}

ipcMain.handle('openDialog', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Open family tree', defaultPath: defaultDir(), filters: OPEN_FILTER, properties: ['openFile'] });
  return r.canceled ? null : readTree(r.filePaths[0]);
});
ipcMain.handle('openPath', (e, file) => readTree(file));
ipcMain.handle('save', (e, file, text) => {
  if (!isAllowed(file)) throw new Error('This file was not opened here. Use "Save as…" to choose where to save it.');
  checkTree(text);
  const r = writeWithBackup(file, text);
  rememberFile(file);
  return { path: file, ...r };
});
ipcMain.handle('saveAsDialog', async (e, name, text) => {
  const r = await dialog.showSaveDialog(win, { title: 'Save family tree', defaultPath: path.join(defaultDir(), name), filters: TREE_FILTER });
  if (r.canceled) return null;
  checkTree(text);
  const saved = writeWithBackup(r.filePath, text);
  allow(r.filePath);
  // Saved into another folder: bring the photos along, so "media/..." still finds them
  try {
    const from = treeFile && path.join(path.dirname(treeFile), 'media'), to = path.join(path.dirname(r.filePath), 'media');
    if (from && from.toLowerCase() !== to.toLowerCase() && fs.existsSync(from)) {
      fs.mkdirSync(to, { recursive: true });
      for (const f of fs.readdirSync(from)) if (!fs.existsSync(path.join(to, f))) fs.copyFileSync(path.join(from, f), path.join(to, f));
    }
  } catch (err) { /* the tree is saved; photos can be found again with "Find file…" */ }
  treeFile = r.filePath;
  rememberFile(r.filePath);
  return { path: r.filePath, ...saved };
});
ipcMain.handle('exportDialog', async (e, name, text, kind) => {
  const filters = kind === 'csv' ? [{ name: 'Spreadsheet (CSV)', extensions: ['csv'] }] : GED_FILTER;
  for (;;) {
    const r = await dialog.showSaveDialog(win, { title: 'Export', defaultPath: path.join(defaultDir(), name), filters });
    if (r.canceled) return null;
    // An export can leave people and details out, so it must never replace the tree itself
    if (treeFile && fileKey(r.filePath) === fileKey(treeFile)) {
      await dialog.showMessageBox(win, { title: 'Choose another name', type: 'warning', message: 'That is the family tree you have open.',
        detail: 'An export can leave out people and details, so it can\'t replace your tree. Please give the export a different name.', buttons: ['OK'] });
      continue;
    }
    if (TREE_EXT.test(r.filePath) && fs.existsSync(r.filePath)) keepCopy(r.filePath, path.join(path.dirname(r.filePath), BACKUP_FOLDER), KEEP_BACKUPS);
    writeDurably(r.filePath, text);
    return { path: r.filePath };
  }
});
ipcMain.handle('getStartup', () => {
  const f = pendingOpen || (settings.lastFile && fs.existsSync(settings.lastFile) ? settings.lastFile : null);
  pendingOpen = null;
  return f ? readTree(f) : null;
});
ipcMain.handle('recent', () => (settings.recent || []).filter(f => fs.existsSync(f)));
ipcMain.handle('printToPDF', async (e, name) => {
  const r = await dialog.showSaveDialog(win, { title: 'Save as PDF', defaultPath: path.join(defaultDir(), (name || 'Family tree') + '.pdf'), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (r.canceled) return null;
  const pdf = await win.webContents.printToPDF({ printBackground: true, pageSize: 'A4', margins: { marginType: 'default' } });
  fs.writeFileSync(r.filePath, pdf);
  shell.openPath(r.filePath);
  return { path: r.filePath };
});
ipcMain.on('setTreePath', (e, p) => { treeFile = isAllowed(p) ? p : null; });
ipcMain.handle('addPhotos', async (e, base, many) => {
  if (!base) return { error: 'Save the tree first.' };
  if (!isAllowed(base)) return { error: 'Save the tree first (use "Save as…").' };
  const r = await dialog.showOpenDialog(win, { title: many ? 'Add photos' : 'Choose the photo file', defaultPath: app.getPath('pictures'),
    filters: [{ name: 'Pictures', extensions: PICTURES }], properties: many ? ['openFile', 'multiSelections'] : ['openFile'] });
  if (r.canceled || !r.filePaths.length) return null;
  try { return { files: copyPhotos(r.filePaths, base) }; } catch (err) { return { error: err.message }; }
});
ipcMain.handle('openPhoto', (e, base, fp) => {
  const p = photoPath(fp, base);
  if (!p && /^file:\/\/(\/\/)?[^/]/i.test(fp || '')) return 'This photo is kept on another computer, so FamilyTree does not open it. Use "Use a different file…" to choose a copy on this one.';
  if (!p || !fs.existsSync(p)) return 'The photo file was not found' + (p ? ': ' + p : '.');
  return shell.openPath(p);
});
ipcMain.on('saveRecovery', (e, text, info) => {
  try {
    checkTree(text);
    const r = recoveryFiles();
    fs.mkdirSync(recoveryDir(), { recursive: true });
    // A copy from last time that couldn't be restored is put aside, not overwritten
    if (recoveryUndecided && fs.existsSync(r.tree)) fs.renameSync(r.tree, path.join(recoveryDir(), `unsaved (kept ${stamp()}).ged`));
    recoveryUndecided = false;
    writeDurably(r.tree, text);
    writeDurably(r.info, JSON.stringify({ path: treeFile, title: (info && info.title) || '', newName: (info && info.newName) || null, time: Date.now() }));
  } catch (err) { logError('recovery', err.message); }
});
ipcMain.on('clearRecovery', () => clearRecovery());
ipcMain.handle('getRecovery', () => { const info = readRecoveryInfo(); recoveryUndecided = !!info; return info; });
ipcMain.on('recoveryRestored', () => { recoveryUndecided = false; });
ipcMain.handle('version', () => app.getVersion());
ipcMain.handle('restoreRecovery', () => {
  const info = readRecoveryInfo();
  if (!info) return null;
  try {
    const text = fs.readFileSync(recoveryFiles().tree, 'utf8');
    const p = info.path && fs.existsSync(path.dirname(info.path)) ? info.path : null;
    allow(p);
    return { text, path: p, newName: info.newName };
  } catch (err) { logError('recovery', err.message); return { error: 'The unsaved changes could not be read: ' + err.message }; }
});
ipcMain.on('setTitle', (e, t) => { if (win) win.setTitle(t); });
ipcMain.on('setDirty', (e, d) => { dirty = !!d; if (win) win.setDocumentEdited(dirty); });
ipcMain.on('closeNow', () => { allowClose = true; if (!recoveryUndecided) clearRecovery(); if (win) win.close(); });

// ---------- menus ----------
function send(cmd, arg) { if (win) win.webContents.send('menu', cmd, arg); }

function buildMenu() {
  const recent = (settings.recent || []).filter(f => fs.existsSync(f));
  const template = [
    { label: '&File', submenu: [
      { label: 'New tree…', click: () => send('new') },
      { label: 'Open…', accelerator: 'CmdOrCtrl+O', click: () => send('open') },
      { label: 'Open recent', enabled: recent.length > 0, submenu: recent.map(f => ({ label: f, click: () => send('openPath', f) })) },
      { type: 'separator' },
      { label: 'Save', accelerator: 'CmdOrCtrl+S', click: () => send('save') },
      { label: 'Save as…', accelerator: 'CmdOrCtrl+Shift+S', click: () => send('saveAs') },
      { label: 'Show backups folder', click: () => showBackups() },
      { label: settings.backupDir ? 'Second backup folder (on)…' : 'Second backup folder…', click: () => chooseBackupDir() },
      { type: 'separator' },
      { label: 'Export (choose GEDCOM version)…', click: () => send('exportGedcom') },
      { type: 'separator' },
      { label: 'Print…', accelerator: 'CmdOrCtrl+P', click: () => win && win.webContents.print({ printBackground: true }) },
      { label: 'Save page as PDF…', click: () => send('print') },
      { type: 'separator' },
      { label: 'Tree title…', click: () => send('rename') },
      { type: 'separator' },
      { label: 'Exit', click: () => win && win.close() },
    ] },
    { label: '&Edit', submenu: [
      { label: 'Undo', accelerator: 'CmdOrCtrl+Z', click: () => send('undo') },
      { label: 'Redo', accelerator: 'CmdOrCtrl+Y', click: () => send('redo') },
      { type: 'separator' },
      { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' },
      { type: 'separator' },
      { label: 'Edit selected person…', accelerator: 'F2', click: () => send('editPerson') },
      { label: 'Add person…', click: () => send('addPerson') },
      { label: 'Add spouse…', click: () => send('addSpouse') },
      { label: 'Add child…', click: () => send('addChild') },
      { label: 'Add parents…', click: () => send('addParents') },
      { type: 'separator' },
      { label: 'Set selected person as primary individual', click: () => send('setHome') },
      { label: 'Merge selected person with…', click: () => send('mergePerson') },
      { label: 'Delete selected person…', click: () => send('deletePerson') },
    ] },
    { label: '&View', submenu: [
      { label: 'Pedigree', accelerator: 'CmdOrCtrl+1', click: () => send('view', 'pedigree') },
      { label: 'Family', accelerator: 'CmdOrCtrl+2', click: () => send('view', 'family') },
      { label: 'Name List', accelerator: 'CmdOrCtrl+3', click: () => send('view', 'namelist') },
      { label: 'Descendants', accelerator: 'CmdOrCtrl+4', click: () => send('view', 'descendants') },
      { label: 'Individual', accelerator: 'CmdOrCtrl+5', click: () => send('view', 'individual') },
      { label: 'Timeline', accelerator: 'CmdOrCtrl+6', click: () => send('view', 'timeline') },
      { label: 'Relationship', accelerator: 'CmdOrCtrl+7', click: () => send('view', 'relationship') },
      { label: 'Sources', accelerator: 'CmdOrCtrl+8', click: () => send('view', 'sources') },
      { type: 'separator' },
      { label: 'List of names at the side', accelerator: 'CmdOrCtrl+B', click: () => send('names') },
      { type: 'separator' },
      { label: 'Primary individual', accelerator: 'CmdOrCtrl+H', click: () => send('home') },
      { label: 'Back', accelerator: 'Alt+Left', click: () => send('back') },
      { label: 'Forward', accelerator: 'Alt+Right', click: () => send('forward') },
      { type: 'separator' },
      { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' },
      { type: 'separator' },
      { role: 'togglefullscreen' },
      ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' }, { role: 'reload' }]),
    ] },
    { label: '&Tools', submenu: [
      { label: 'Find everywhere…', accelerator: 'CmdOrCtrl+Shift+F', click: () => send('findEverywhere') },
      { label: 'Advanced search…', click: () => send('advancedSearch') },
      { type: 'separator' },
      { label: 'Find duplicate people…', click: () => send('duplicates') },
      { label: 'Places…', click: () => send('places') },
    ] },
    { label: '&Help', submenu: [{ label: 'Show log file', click: () => showLog() }, { type: 'separator' }, { label: 'About FamilyTree', click: () => send('about') }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------- window ----------
function createWindow() {
  const b = windowPlace(settings.bounds, [screen.getPrimaryDisplay(), ...screen.getAllDisplays()].map(d => d.workArea));
  win = new BrowserWindow({
    width: b.width, height: b.height, x: b.x, y: b.y, minWidth: 900, minHeight: 600,
    title: 'FamilyTree', icon: path.join(__dirname, 'assets', 'icon.ico'), backgroundColor: '#f6efe2', show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true },
  });
  if (settings.maximized) win.maximize();
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  win.once('ready-to-show', () => win.show());

  // Stay offline and inside the program: no navigation or pop-up windows
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('render-process-gone', (e, d) => {
    logError('window', 'The window stopped: ' + d.reason + ' (exit code ' + d.exitCode + ')');
    // It can't answer "save first?" any more: let it be closed, and keep the recovery copy for next time
    dirty = false; recoveryUndecided = true;
  });
  win.webContents.on('unresponsive', () => logError('window', 'The window stopped responding'));

  win.on('close', (e) => {
    settings.maximized = win.isMaximized();
    settings.bounds = win.getNormalBounds(); // its place when not maximized or minimized
    saveSettings(settings);
    if (dirty && !allowClose) {
      e.preventDefault();
      win.webContents.send('close-request');
    } else if (!recoveryUndecided) clearRecovery(); // closing with nothing unsaved
  });
  win.on('closed', () => { win = null; });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (e, argv) => {
    const f = fileArg(argv);
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
      if (f) send('openPath', f);
    }
  });
  app.whenReady().then(() => {
    // Block every network request: the program works entirely offline
    session.defaultSession.webRequest.onBeforeRequest((details, cb) => {
      cb({ cancel: !/^(file|devtools|chrome-extension|data|blob|ftmedia):/i.test(details.url) });
    });
    // Photos: ftmedia://photo/<GEDCOM file path>, read only if it is a picture file
    protocol.handle('ftmedia', (req) => {
      const fp = decodeURIComponent(new URL(req.url).pathname.slice(1));
      const p = photoPath(fp, treeFile);
      if (!p || !fs.existsSync(p)) return new Response('not found', { status: 404 });
      return net.fetch(pathToFileURL(p).toString());
    });
    settings = loadSettings();
    pendingOpen = fileArg(process.argv);
    buildMenu();
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
