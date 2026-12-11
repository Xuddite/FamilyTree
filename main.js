/* main.js — the Windows program around the screens in src/.
 * Handles the window, the menus, and reading/writing files on disk.
 * Every save first copies the previous version into an "ftree-backups" folder beside the file,
 * then writes to a temporary file and swaps it in, so a crash can't leave a half-written tree.
 * The program never connects to the internet.
 */
'use strict';
const { app, BrowserWindow, Menu, dialog, ipcMain, shell, session } = require('electron');
const path = require('path');
const fs = require('fs');

const KEEP_BACKUPS = 100; // per tree file
let win = null;
let dirty = false;
let allowClose = false;
let pendingOpen = null; // file passed on the command line (double-clicked .ftree)

// ---------- settings (recent files, window size) ----------
const settingsPath = () => path.join(app.getPath('userData'), 'settings.json');
function loadSettings() {
  try { return JSON.parse(fs.readFileSync(settingsPath(), 'utf8')); } catch (e) { return { recent: [] }; }
}
function saveSettings(s) {
  try { fs.mkdirSync(path.dirname(settingsPath()), { recursive: true }); fs.writeFileSync(settingsPath(), JSON.stringify(s, null, 2)); } catch (e) { /* not critical */ }
}
let settings = { recent: [] };
function rememberFile(file) {
  settings.recent = [file].concat((settings.recent || []).filter(f => f.toLowerCase() !== file.toLowerCase())).slice(0, 10);
  settings.lastFile = file;
  saveSettings(settings);
  buildMenu();
}

function fileArg(argv) {
  return argv.slice(1).find(a => /\.ftree$/i.test(a) && fs.existsSync(a)) || null;
}

// ---------- files ----------
function readTree(file) {
  try {
    const text = fs.readFileSync(file, 'utf8');
    rememberFile(file);
    return { path: file, text };
  } catch (e) {
    return { error: 'Could not open ' + file + ': ' + e.message };
  }
}

function stamp() {
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function writeWithBackup(file, text) {
  let backup = null;
  if (fs.existsSync(file)) {
    const dir = path.join(path.dirname(file), 'ftree-backups');
    fs.mkdirSync(dir, { recursive: true });
    const base = path.basename(file, path.extname(file));
    backup = path.join(dir, `${base} ${stamp()}${path.extname(file)}`);
    fs.copyFileSync(file, backup);
    // keep the newest backups only
    const mine = fs.readdirSync(dir).filter(f => f.startsWith(base + ' ') && f.endsWith(path.extname(file))).sort();
    for (const old of mine.slice(0, Math.max(0, mine.length - KEEP_BACKUPS))) {
      try { fs.unlinkSync(path.join(dir, old)); } catch (e) { /* ignore */ }
    }
  }
  const tmp = file + '.saving';
  fs.writeFileSync(tmp, text, 'utf8');
  fs.renameSync(tmp, file);
  return backup;
}

const TREE_FILTER = [{ name: 'Family tree', extensions: ['ftree'] }];
const GED_FILTER = [{ name: 'GEDCOM', extensions: ['ged', 'gedcom'] }];

function defaultDir() {
  return settings.lastFile ? path.dirname(settings.lastFile) : app.getPath('documents');
}

ipcMain.handle('openDialog', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Open family tree', defaultPath: defaultDir(), filters: TREE_FILTER, properties: ['openFile'] });
  return r.canceled ? null : readTree(r.filePaths[0]);
});
ipcMain.handle('openPath', (e, file) => readTree(file));
ipcMain.handle('save', (e, file, text) => {
  JSON.parse(text); // never write something that isn't a valid tree
  const backup = writeWithBackup(file, text);
  rememberFile(file);
  return { path: file, backup };
});
ipcMain.handle('saveAsDialog', async (e, name, text) => {
  const r = await dialog.showSaveDialog(win, { title: 'Save family tree', defaultPath: path.join(defaultDir(), name), filters: TREE_FILTER });
  if (r.canceled) return null;
  JSON.parse(text);
  const backup = writeWithBackup(r.filePath, text);
  rememberFile(r.filePath);
  return { path: r.filePath, backup };
});
ipcMain.handle('importDialog', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Import GEDCOM', defaultPath: defaultDir(), filters: GED_FILTER, properties: ['openFile'] });
  if (r.canceled) return null;
  return { path: r.filePaths[0], text: fs.readFileSync(r.filePaths[0], 'utf8') };
});
ipcMain.handle('exportDialog', async (e, name, text, kind) => {
  const filters = kind === 'csv' ? [{ name: 'Spreadsheet (CSV)', extensions: ['csv'] }] : kind === 'html' ? [{ name: 'Web page', extensions: ['html'] }] : GED_FILTER;
  const r = await dialog.showSaveDialog(win, { title: 'Export', defaultPath: path.join(defaultDir(), name), filters });
  if (r.canceled) return null;
  fs.writeFileSync(r.filePath, text, 'utf8');
  return { path: r.filePath };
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
ipcMain.on('setTitle', (e, t) => { if (win) win.setTitle(t); });
ipcMain.on('setDirty', (e, d) => { dirty = !!d; if (win) win.setDocumentEdited(dirty); });
ipcMain.on('closeNow', () => { allowClose = true; if (win) win.close(); });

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
      { label: 'Show backups folder', click: () => { if (settings.lastFile) shell.openPath(path.join(path.dirname(settings.lastFile), 'ftree-backups')); } },
      { type: 'separator' },
      { label: 'Import GEDCOM…', click: () => send('importGedcom') },
      { label: 'Export GEDCOM…', click: () => send('exportGedcom') },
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
      { label: 'Delete selected person…', click: () => send('deletePerson') },
    ] },
    { label: '&View', submenu: [
      { label: 'Family', accelerator: 'CmdOrCtrl+1', click: () => send('view', 'family') },
      { label: 'Pedigree', accelerator: 'CmdOrCtrl+2', click: () => send('view', 'pedigree') },
      { label: 'Descendants', accelerator: 'CmdOrCtrl+3', click: () => send('view', 'descendants') },
      { label: 'Individual', accelerator: 'CmdOrCtrl+4', click: () => send('view', 'individual') },
      { label: 'Timeline', accelerator: 'CmdOrCtrl+5', click: () => send('view', 'timeline') },
      { label: 'Name List', accelerator: 'CmdOrCtrl+6', click: () => send('view', 'namelist') },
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
    { label: '&Help', submenu: [{ label: 'About FamilyTree', click: () => send('about') }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------- window ----------
function createWindow() {
  const b = settings.bounds || { width: 1360, height: 880 };
  win = new BrowserWindow({
    width: b.width, height: b.height, x: b.x, y: b.y, minWidth: 900, minHeight: 600,
    title: 'FamilyTree', icon: path.join(__dirname, 'assets', 'icon.ico'), backgroundColor: '#f4f2ee', show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true },
  });
  if (settings.maximized) win.maximize();
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  win.once('ready-to-show', () => win.show());
  // Self-test: FT_SMOKE_SHOT=<png path> saves a picture of the window after start-up and exits
  if (process.env.FT_SMOKE_SHOT) {
    win.webContents.once('did-finish-load', () => setTimeout(async () => {
      if (process.env.FT_SMOKE_JS) await win.webContents.executeJavaScript(process.env.FT_SMOKE_JS).catch(e => console.error(e));
      await new Promise(r => setTimeout(r, 500));
      const img = await win.webContents.capturePage();
      fs.writeFileSync(process.env.FT_SMOKE_SHOT, img.toPNG());
      allowClose = true; app.quit();
    }, 1500));
  }

  // Stay offline and inside the program: no navigation or pop-up windows
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  win.on('close', (e) => {
    settings.maximized = win.isMaximized();
    if (!win.isMaximized()) settings.bounds = win.getBounds();
    saveSettings(settings);
    if (dirty && !allowClose) {
      e.preventDefault();
      win.webContents.send('close-request');
    }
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
      cb({ cancel: !/^(file|devtools|chrome-extension|data|blob):/i.test(details.url) });
    });
    settings = loadSettings();
    pendingOpen = fileArg(process.argv);
    buildMenu();
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
