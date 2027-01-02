/* main.js — the Windows program around the screens in src/.
 * Handles the window, the menus, and reading/writing files on disk.
 * Trees are saved as GEDCOM 7 (.ged). Other GEDCOM files can be opened too.
 * Every save first copies the previous version into a "FamilyTree backups" folder beside the file,
 * then writes to a temporary file and swaps it in, so a crash can't leave a half-written tree.
 * Photos, documents, sound and video added to a tree are copied into a "media" folder beside the tree file. They are shown
 * and played through the ftmedia: address, which can only read pictures, sound and video (never anything else on the computer).
 * A tree can be saved with its files in one .gdz file (Back up, and Export), and unpacked again (see gedzip.js).
 * Unsaved changes are copied to a recovery file every minute, so they can be restored after a crash or power cut.
 * Reports are made by the window; a PDF is printed from a page of its own, in a hidden window that can't run scripts.
 * Problems are written to a log file (Help > Show log file).
 * Spelling is checked by Windows' own spell checker, with the languages installed there.
 * The program never connects to the internet.
 */
'use strict';
const { app, BrowserWindow, Menu, dialog, ipcMain, shell, session, protocol, net, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { decodeText, writeDurably, writeChosen, addCopy, dropCopies, keepCopy, filesBeside, folderGone, backupFolderFor, stamp, photoPath, copyMedia, bringMedia, fileResponse, windowPlace, readSettings, mergeSettings, FILE_KINDS } = require('./src/files.js');
const crypto = require('crypto');
const Gedzip = require('./src/gedzip.js');
const Settings = require('./src/js/settings.js');
const { MediaFiles } = require('./src/js/model.js');
const { spellLanguages, textMenu } = require('./src/spelling.js');
const { Worker } = require('worker_threads');

// ---------- photos and other files ----------
let treeFile = null; // the tree being looked at: photo paths like "media/x.jpg" are relative to its folder
let originFile = null; // if it isn't saved yet: the older file it came from, which its photos are beside
const photosBeside = () => treeFile || originFile;
let openTrees = []; // the files of all the trees that are open, in the order of their tabs
protocol.registerSchemesAsPrivileged([{ scheme: 'ftmedia', privileges: { standard: true, secure: true, stream: true } }]);

let win = null;
let dirty = false;
let allowClose = false;
let pendingOpen = null; // file passed on the command line (a double-clicked .ged)

// ---------- settings ----------
// Kept in one file: recent files and the window's place, what was chosen in File > Settings (`prefs`, see src/js/settings.js),
// the folders chosen there (`folders`, and `backupDir` for the second backup folder), each tree's colour by its path (`treeColors`),
// and the trees that were open (`openFiles`; `lastFile` is the one that was looked at)
const settingsPath = () => path.join(app.getPath('userData'), 'settings.json');
/** Returns what went wrong, or ''. That matters for something that was chosen; for recent files it can be ignored. */
function saveSettings() {
  try {
    if (settingsUnread) { // never written over before it has been read
      const r = readSettings(settingsPath(), 1);
      if (r.unread) throw new Error('The settings file is in use by another program.');
      settings = mergeSettings(r.settings, settings);
      settingsUnread = false;
    }
    fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
    writeDurably(settingsPath(), JSON.stringify(settings, null, 2));
    return '';
  } catch (e) {
    logError('settings', e.message);
    return 'Couldn\'t save your settings. Changes will be lost when you close FamilyTree. ' + e.message;
  }
}
let settings = { recent: [], prefs: {}, folders: {}, treeColors: {} };
let settingsProblem = ''; // told once, when the window asks for the settings
let settingsUnread = false; // the file is there but couldn't be read at start-up
const prefs = () => Settings.tidy(settings.prefs);
function rememberFile(file) {
  settings.recent = [file].concat((settings.recent || []).filter(f => f.toLowerCase() !== file.toLowerCase())).slice(0, 10);
  settings.lastFile = file;
  saveSettings();
  buildMenu();
}

// ---------- folders chosen in the settings ----------
const isDir = (dir) => { try { return fs.statSync(dir).isDirectory(); } catch (e) { return false; } };
const folderOf = (kind) => (kind === 'backup' ? settings.backupDir : settings.folders[kind]) || null;
function setFolder(kind, dir) {
  if (kind === 'backup') { if (dir) settings.backupDir = dir; else delete settings.backupDir; }
  else if (dir) settings.folders[kind] = dir;
  else delete settings.folders[kind];
  return saveSettings();
}
const folderList = () => Object.fromEntries(Settings.FOLDERS.filter(folderOf).map(k => [k, { path: folderOf(k), found: isDir(folderOf(k)) }]));
const toldMissing = new Set();
/** Where a file window starts: the chosen folder, or the usual place if none is chosen or it has gone (said once) */
async function startIn(kind, usual) {
  const dir = folderOf(kind);
  if (!dir) return usual;
  if (isDir(dir)) { toldMissing.delete(kind); return dir; }
  if (!toldMissing.has(kind)) {
    toldMissing.add(kind);
    await dialog.showMessageBox(win, { title: 'Folder not found', type: 'info', message: 'Folder not found:\n' + dir,
      detail: 'It may be on a drive that isn\'t connected. The default location will be used instead. You can change the folder in File > Settings.', buttons: ['OK'] });
  }
  return usual;
}

// ---------- text size ----------
/** Makes everything larger or smaller. View > Zoom and the setting are the same thing. */
function setTextSize(size) {
  settings.prefs.textSize = size;
  if (win) win.webContents.setZoomFactor(size / 100);
  return saveSettings();
}
/** From the View menu: the next size up (1) or down (-1), or the usual one (0) */
function stepTextSize(by) {
  const sizes = Settings.LIST.textSize.values, now = prefs().textSize;
  const size = by > 0 ? sizes.find(x => x > now) : by < 0 ? sizes.filter(x => x < now).pop() : 100;
  if (!size) return;
  setTextSize(size);
  send('textSize', size);
}

/** Which way round Windows writes dates here, from its regional format */
function windowsDates() {
  try {
    const parts = new Intl.DateTimeFormat(app.getSystemLocale()).formatToParts(new Date()).map(p => p.type);
    return parts.indexOf('month') < parts.indexOf('day') ? 'mdy' : 'dmy';
  } catch (e) { return 'dmy'; }
}

ipcMain.handle('getSettings', () => {
  const problem = settingsProblem;
  settingsProblem = '';
  return { values: prefs(), folders: folderList(), windowsDates: windowsDates(), spellLanguages: session.defaultSession.availableSpellCheckerLanguages, problem };
});
ipcMain.handle('setSetting', (e, key, value) => {
  if (!Settings.valid(key, value)) return 'Invalid value for this setting.';
  if (key === 'textSize') return setTextSize(value);
  settings.prefs[key] = value;
  const problem = saveSettings();
  return key === 'spellCheck' ? problem || checkSpelling() : problem;
});
// The window only says which of the folders it means: the folder itself is always chosen here
ipcMain.handle('chooseFolder', async (e, kind) => {
  if (!Settings.FOLDERS.includes(kind)) return null;
  const now = folderOf(kind);
  const r = await dialog.showOpenDialog(win, { title: 'Choose a folder', defaultPath: now && isDir(now) ? now : kind === 'pictures' ? app.getPath('pictures') : defaultDir(), properties: ['openDirectory', 'createDirectory'] });
  return r.canceled || !r.filePaths.length ? null : { problem: setFolder(kind, r.filePaths[0]), folders: folderList() };
});
ipcMain.handle('clearFolder', (e, kind) => (Settings.FOLDERS.includes(kind) ? { problem: setFolder(kind, null), folders: folderList() } : null));
ipcMain.handle('openFolder', async (e, kind) => {
  const dir = Settings.FOLDERS.includes(kind) && folderOf(kind);
  if (!dir || !isDir(dir)) return 'Folder not found. It may be on a drive that isn\'t connected.';
  return shell.openPath(dir);
});

// ---------- spelling ----------
// Windows' own spell checker is used. A language Windows doesn't have would be downloaded, so the address for that leads nowhere.
const spellReady = new Map(); // language: whether it can be used
/** At start-up, before the window is made */
function startSpelling() {
  const ses = session.defaultSession;
  ses.setSpellCheckerDictionaryDownloadURL('http://127.0.0.1:9/');
  ses.on('spellcheck-dictionary-initialized', (e, lang) => spellReady.set(lang, true));
  ses.on('spellcheck-dictionary-download-failure', (e, lang) => spellReady.set(lang, false));
  checkSpelling();
}
/** Check spelling as chosen in the settings. Resolves with what went wrong, or '' */
async function checkSpelling() {
  const ses = session.defaultSession, want = prefs().spellCheck;
  const list = spellLanguages(want, app.getPreferredSystemLanguages(), ses.availableSpellCheckerLanguages);
  for (const lang of list) if (!spellReady.get(lang)) spellReady.delete(lang); // it may have been installed since
  ses.setSpellCheckerEnabled(list.length > 0);
  ses.setSpellCheckerLanguages(list);
  if (want === 'off' || want === 'windows') return '';
  for (let i = 0; i < 50 && list.length && !spellReady.has(list[0]); i++) await new Promise(r => setTimeout(r, 100));
  return spellReady.get(list[0]) === false || !list.length
    ? 'This language isn\'t installed in Windows. Add it in Windows Settings > Time & language > Language & region, then restart FamilyTree.' : '';
}

// ---------- places and the map ----------
// Looked up in the lists that come with the program (src/data), in threads of their own: one finds places (placeworker.js), and one
// reads the map (mapworker.js), so that the map never waits for a place to be found
function thread(file) {
  let worker = null, end = null, asked = 0;
  const waiting = new Map(); // number of the question: { resolve, reject }
  return (what, ...args) => {
    if (!worker) {
      const w = worker = new Worker(path.join(__dirname, 'src', file));
      const over = (why) => {
        if (worker !== w) return;
        worker = null;
        for (const x of waiting.values()) x.reject(new Error(why));
        waiting.clear();
      };
      w.on('message', ({ id, result, error }) => {
        const x = waiting.get(id);
        waiting.delete(id);
        if (x) { if (error) x.reject(new Error(error)); else x.resolve(result); }
        clearTimeout(end); // not used for five minutes: give the memory back
        end = setTimeout(() => { if (!waiting.size && worker === w) { worker = null; w.terminate(); } }, 5 * 60000);
      });
      w.on('error', (e) => { logError('places', e.stack || e.message); over(e.message); });
      w.on('exit', () => over('The place finder stopped'));
    }
    return new Promise((resolve, reject) => { const id = ++asked; waiting.set(id, { resolve, reject }); worker.postMessage({ id, what, args }); });
  };
}
const askPlaces = thread('placeworker.js'), askMap = thread('mapworker.js');
ipcMain.handle('findPlaces', (e, names) => askPlaces('find', names.map(n => String(n).slice(0, 1000))));
ipcMain.handle('placesInside', (e, box, codes, most) => askPlaces('inside', box.map(Number), codes.map(String), Number(most)));
ipcMain.handle('placeStyle', (e, list) => askPlaces('style', list));
ipcMain.handle('suggestPlaces', (e, typed, style, most) => askPlaces('suggest', String(typed).slice(0, 300), style, Number(most)));
ipcMain.handle('checkPlaces', (e, list, style) => askPlaces('check', list, style));
ipcMain.handle('mapData', () => askMap('map'));
ipcMain.handle('mapBlocks', (e, ids) => askMap('blocks', ids.map(Number)));

// ---------- the colour of the open tree ----------
const treeColor = (file) => { const c = file && (settings.treeColors[fileKey(file)] || settings.treeColors[path.resolve(file).toLowerCase()]); return Settings.isColor(c) ? c : ''; };
function setTreeColor(file, color) {
  const all = settings.treeColors, key = fileKey(file);
  delete all[key];
  if (color) all[key] = color; // the last one set goes last
  for (const old of Object.keys(all).slice(0, -200)) delete all[old];
  return saveSettings();
}
ipcMain.handle('getTreeColor', () => treeColor(treeFile));
ipcMain.handle('setTreeColor', (e, color) => {
  if (!treeFile) return 'Save the tree first.';
  if (color !== '' && !Settings.isColor(color)) return 'Invalid value for this setting.';
  return setTreeColor(treeFile, color);
});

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
  else dialog.showMessageBox(win, { title: 'Log file', message: 'The log is empty.', detail: 'Errors are logged to:\n' + f });
}

// ---------- which files the window may save to ----------
// Only files that were opened, or chosen in a Save dialog, by this program: the window can't name any other file.
const allowed = new Set();
/** The same for one file however it is reached: through a linked folder, or a drive letter for a folder on a network */
function fileKey(f) {
  const full = path.resolve(f), real = (p) => { try { return fs.realpathSync.native(p); } catch (e) { return null; } };
  const folder = () => real(path.dirname(full));
  return (real(full) || (folder() ? path.join(folder(), path.basename(full)) : full)).toLowerCase();
}
function allow(f) { if (f) allowed.add(fileKey(f)); }
const isAllowed = (f) => !!f && allowed.has(fileKey(f));
/** Is this the file of a tree that is open, in any tab? */
const isOpen = (f) => [treeFile, ...openTrees].some(x => x && fileKey(x) === fileKey(f));
const TREE_EXT = /\.(ged|gedcom)$/i, BUNDLE_EXT = /\.gdz$/i;
const BACKUP_FOLDER = 'FamilyTree backups'; // made beside the tree file

function fileArg(argv) {
  return argv.slice(1).find(a => (TREE_EXT.test(a) || BUNDLE_EXT.test(a)) && fs.existsSync(a)) || null;
}

// ---------- files ----------
// What was in each file when it was opened or last saved here, to notice when another program changes it
const prints = new Map();
const printOf = (data) => crypto.createHash('sha256').update(data).digest('hex');
/** Was it changed by something else since? */
function changedElsewhere(file) {
  const was = prints.get(fileKey(file));
  try { return !!was && printOf(fs.readFileSync(file)) !== was; } catch (e) { return false; } // it's gone, or can't be read: saving says so
}

const notFound = (file) => ({ error: `File not found: ${file}. It may have been moved, or be on a drive that isn't connected.` });
function readTree(file) {
  if (file && BUNDLE_EXT.test(file)) return fs.existsSync(file) ? { bundle: file } : notFound(file); // the window asks for it to be unpacked
  if (!file || !TREE_EXT.test(file)) return { error: 'Not a family tree file: ' + file };
  try {
    // One that is open already has the name it was opened by, so the window finds it
    file = [treeFile, ...openTrees].find(x => x && fileKey(x) === fileKey(file)) || file;
    const data = fs.readFileSync(file), { text, note } = decodeText(data);
    allow(file);
    if (!isOpen(file)) prints.set(fileKey(file), printOf(data));
    return { path: file, text, note }; // (it is remembered once the window could open it: see 'opened')
  } catch (e) {
    return e.code === 'ENOENT' ? notFound(file) : { error: 'Could not open ' + file + ': ' + e.message };
  }
}

/** Save: back up the previous version beside the file, write the new one safely, then (if chosen)
 * put a copy in the second backup folder, e.g. on OneDrive or a USB drive. Older copies only go once the new version is there. */
function writeWithBackup(file, text) {
  if (!fs.existsSync(path.dirname(file))) throw folderGone(file);
  const own = path.join(path.dirname(file), BACKUP_FOLDER), keep = prefs().keepBackups, data = Buffer.from(text);
  const same = () => { try { return fs.statSync(file).size === data.length && fs.readFileSync(file).equals(data); } catch (e) { return false; } };
  const backup = fs.existsSync(file) && !same() ? addCopy(file, own, true) : null;
  writeChosen(file, data);
  prints.set(fileKey(file), printOf(data));
  if (backup) dropCopies(file, own, keep);
  let backupWarning = null;
  if (settings.backupDir && fileKey(settings.backupDir) === fileKey(own)) {
    // A second copy beside the first is no use if that folder is lost
    backupWarning = 'Saved, but without a second backup: that folder is already used for your main backups. Choose a different one in File > Settings.';
  } else if (settings.backupDir) {
    try { keepCopy(file, path.join(settings.backupDir, backupFolderFor(file)), keep); } catch (e) {
      logError('backup', e.message);
      backupWarning = 'Saved, but the backup to your second backup folder failed: ' + e.message;
    }
  }
  return { backup, backupWarning };
}

function showBackups() {
  const dir = treeFile && path.join(path.dirname(treeFile), BACKUP_FOLDER);
  if (dir && fs.existsSync(dir)) { shell.openPath(dir); return; }
  dialog.showMessageBox(win, { title: 'Backups', message: 'There are no backups of this tree yet.',
    detail: treeFile ? 'Each time you save, the previous version is backed up to:\n' + dir : 'Save the tree first. After that, a backup is created each time you save.' });
}

// ---------- recovery of unsaved changes ----------
const recoveryDir = () => path.join(app.getPath('userData'), 'recovery');
const SLOTS = [1, 2, 3, 4]; // one for each tree that can be open (see opentrees.js)
const recoveryFiles = (slot) => { const name = slot === 1 ? 'unsaved' : 'unsaved ' + slot; return { tree: path.join(recoveryDir(), name + '.ged'), info: path.join(recoveryDir(), name + '.json') }; };
// Those whose copy from last time is waiting for an answer to "Restore unsaved changes?" (or couldn't be read):
// closing the program must not delete them then.
const recoveryUndecided = new Set();
function clearRecovery(slot) {
  recoveryUndecided.delete(slot);
  for (const f of Object.values(recoveryFiles(slot))) try { fs.unlinkSync(f); } catch (e) { /* not there */ }
}
/** When the program closes */
function clearDecided() { for (const slot of SLOTS) if (!recoveryUndecided.has(slot)) clearRecovery(slot); }
function readRecoveryInfo(slot) {
  const r = recoveryFiles(slot);
  if (!fs.existsSync(r.tree)) return null;
  try {
    const info = JSON.parse(fs.readFileSync(r.info, 'utf8'));
    if (info && typeof info === 'object') return info;
  } catch (e) { /* damaged */ }
  // The tree itself is there, so it can still be offered, without where it was saved
  try { return { path: null, title: '', newName: null, time: fs.statSync(r.tree).mtimeMs }; } catch (e) { return null; }
}

const OPEN_FILTER = [{ name: 'Family tree (GEDCOM)', extensions: ['ged', 'gedcom', 'gdz'] }, { name: 'All files', extensions: ['*'] }];
const TREE_FILTER = [{ name: 'GEDCOM 7 family tree', extensions: ['ged'] }];
const GED_FILTER = [{ name: 'GEDCOM', extensions: ['ged', 'gedcom'] }];

/** Never write something that isn't a whole GEDCOM file. */
function checkTree(text) {
  if (!/^\uFEFF?0 HEAD\r?\n/.test(text) || !/\n0 TRLR\r?\n?$/.test(text)) throw new Error('The tree could not be saved because the file data was incomplete.');
}

/** Ask where to save. The name always gets the right ending: with another one, the file couldn't be opened again,
 * or it might be a file of another kind, such as the tree. Returns the path, or null if cancelled. */
async function askSaveName(title, defaultPath, filters, right) {
  const r = await dialog.showSaveDialog(win, { title, defaultPath, filters });
  if (r.canceled) return null;
  if (right.test(r.filePath)) return r.filePath;
  const file = r.filePath + '.' + filters[0].extensions[0];
  if (!fs.existsSync(file)) return file;
  const again = await dialog.showMessageBox(win, { title, type: 'warning', message: path.basename(file) + ' already exists.', detail: 'Do you want to replace it?', buttons: ['Replace', 'Cancel'], defaultId: 1, cancelId: 1 });
  return again.response === 0 ? file : askSaveName(title, defaultPath, filters, right);
}

function defaultDir() {
  return settings.lastFile ? path.dirname(settings.lastFile) : app.getPath('documents');
}

ipcMain.handle('openDialog', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Open family tree', defaultPath: await startIn('trees', defaultDir()), filters: OPEN_FILTER, properties: ['openFile'] });
  return r.canceled ? null : readTree(r.filePaths[0]);
});
ipcMain.handle('openPath', (e, file) => readTree(file));
ipcMain.on('opened', (e, file) => { if (isAllowed(file)) rememberFile(file); });
ipcMain.handle('save', async (e, file, text) => {
  if (!isAllowed(file)) throw new Error('Use "Save as…" to choose where to save this file.');
  checkTree(text);
  const saveAs = (why) => dialog.showMessageBox(win, { title: 'Save', type: 'warning', noLink: true, ...why });
  if (!fs.existsSync(path.dirname(file))) {
    const r = await saveAs({ message: 'The folder of this tree can\'t be found.', detail: path.dirname(file) + '\n\nIt may have been renamed or moved, or it may be on a drive that isn\'t connected.', buttons: ['Save as…', 'Cancel'], defaultId: 0, cancelId: 1 });
    return r.response === 0 ? saveTreeAs(path.basename(file), text) : null;
  }
  if (changedElsewhere(file)) {
    const r = await saveAs({ message: 'This file was changed by another program since you opened it.', detail: path.basename(file) + '\n\nIf you replace it, those changes won\'t be in your tree. That version will be kept in the backups folder.', buttons: ['Replace', 'Save as…', 'Cancel'], defaultId: 2, cancelId: 2 });
    if (r.response === 1) return saveTreeAs(path.basename(file), text);
    if (r.response !== 0) return null;
  }
  const r = writeWithBackup(file, text);
  rememberFile(file);
  return { path: file, ...r };
});
ipcMain.handle('saveAsDialog', (e, name, text) => saveTreeAs(name, text));
async function saveTreeAs(name, text) {
  const dir = await startIn('trees', defaultDir());
  let file;
  for (;;) {
    file = await askSaveName('Save family tree', path.join(dir, name), TREE_FILTER, TREE_EXT);
    if (!file) return null;
    if (!isOpen(file) || (treeFile && fileKey(file) === fileKey(treeFile))) break;
    await dialog.showMessageBox(win, { title: 'Choose another name', type: 'warning', message: 'That file is open in another tab.', detail: 'Please choose a different name, or close that tree first.', buttons: ['OK'] });
  }
  checkTree(text);
  const saved = writeWithBackup(file, text);
  allow(file);
  // Saved into another folder: bring the photos along, so "media/..." still finds them
  // (beside a file it was converted from, there can be photos of other trees, so only its own come along)
  const old = treeFile, from = photosBeside() && path.dirname(photosBeside()), to = path.dirname(file);
  if (from && fileKey(from) !== fileKey(to)) {
    const own = filesBeside(text), whole = !!old && fs.existsSync(path.join(from, 'media')), inMedia = (f) => /^media[\\/]/i.test(f);
    const more = own.filter(f => !(whole && inMedia(f)) && (fs.existsSync(path.join(from, f)) || !fs.existsSync(from))); // one that wasn't there before isn't left behind now
    const { failed, clash } = await doWork(0, async () => {
      const a = whole ? await bringMedia(path.join(from, 'media'), path.join(to, 'media')) : { failed: [], clash: [] }, b = await bringMedia(from, to, more);
      return { failed: [...a.failed, ...b.failed], clash: [...a.clash, ...b.clash] };
    }, 'Your files are still being copied.');
    const some = (list) => list.slice(0, 3).join(', ') + (list.length > 3 ? ` and ${list.length - 3} more` : '');
    if (failed.length) logError('media', 'Not copied to ' + to + ': ' + failed.join(', '));
    if (clash.length) logError('media', 'Another file with this name is in ' + to + ': ' + clash.join(', '));
    const parts = [failed.length ? `could not be copied to the new folder: ${some(failed)}` : '', clash.length ? `were not copied because the new ${clash.some(f => own.includes(f)) ? '' : 'media '}folder has different files with the same names: ${some(clash)}` : ''].filter(Boolean);
    if (parts.length) saved.backupWarning = [saved.backupWarning, 'Saved, but some photos and files ' + parts.join('. Others ') + '.'].filter(Boolean).join(' ');
  }
  if (!old || fileKey(old) !== fileKey(file)) setTreeColor(file, treeColor(old)); // a copy starts with the same colour
  treeFile = file;
  originFile = null;
  rememberFile(file);
  return { path: file, ...saved };
}
ipcMain.handle('exportDialog', async (e, name, text, kind) => {
  const filters = kind === 'csv' ? [{ name: 'Spreadsheet (CSV)', extensions: ['csv'] }] : GED_FILTER;
  const dir = await startIn('exports', defaultDir());
  for (;;) {
    const r = await dialog.showSaveDialog(win, { title: 'Export', defaultPath: path.join(dir, name), filters });
    if (r.canceled) return null;
    // An export can leave people and details out, so it must never replace the tree itself, or another that is open
    if (isOpen(r.filePath)) {
      await dialog.showMessageBox(win, { title: 'Choose another name', type: 'warning', message: 'That file is a tree you have open.',
        detail: 'Exports can leave out people and details, so they can\'t overwrite your tree. Please choose a different name.', buttons: ['OK'] });
      continue;
    }
    if (TREE_EXT.test(r.filePath) && fs.existsSync(r.filePath)) keepCopy(r.filePath, path.join(path.dirname(r.filePath), BACKUP_FOLDER), prefs().keepBackups, true);
    writeChosen(r.filePath, text);
    return { path: r.filePath };
  }
});

// ---------- a tree with its files in one file ----------
let work = null; // { cancelled, then, says } while one is being written or read, or files are being copied
ipcMain.on('cancelWork', () => { if (work) work.cancelled = true; });
/** Do something with files that can take a while. fn gets what gedzip.js calls "how". Returns null if it was cancelled.
 * says: what to tell someone who closes the program meanwhile */
async function doWork(total, fn, says) {
  if (work) throw new Error(work.says + ' Try again when it has finished.');
  const mine = work = { cancelled: false, then: null, says };
  let last = -1;
  const onBytes = (done) => { const part = Math.floor(done / (total || 1) * 100); if (part !== last && win) { last = part; win.webContents.send('progress', done, total); } };
  try { onBytes(0); return await fn({ onBytes, cancelled: () => mine.cancelled }); } catch (e) {
    if (e.cancelled) return null;
    logError('bundle', (e.cause || e).message);
    throw e;
  } finally { work = null; if (mine.then) mine.then(); }
}
ipcMain.handle('bundleInfo', (e, text) => { const p = Gedzip.plan(text, photosBeside()); return { count: p.files.length, bytes: p.bytes, missing: p.missing.length, outside: p.outside }; });
ipcMain.handle('saveBundle', async (e, name, text, kind, withFiles) => {
  checkTree(text);
  const isBackup = kind === 'backup', title = isBackup ? 'Back up tree' : 'Export', stem = path.basename(String(name)) + (isBackup ? ' backup ' + stamp() : ''); // (with another name than the automatic ones, or it would be deleted like one)
  const planned = withFiles ? Gedzip.plan(text, photosBeside()) : null;
  if (planned && planned.missing.length) {
    const n = planned.missing.length;
    const r = await dialog.showMessageBox(win, { title, type: 'warning', message: n === 1 ? '1 file can\'t be found.' : n + ' files can\'t be found.',
      detail: `${planned.missing.slice(0, 10).join('\n')}${n > 10 ? `\nand ${n - 10} more` : ''}\n\n${n === 1 ? 'It' : 'They'} may be on a drive that isn't connected. If you continue, ${n === 1 ? 'it' : 'they'} won't be included.`, buttons: ['Continue', 'Cancel'], defaultId: 1, cancelId: 1 });
    if (r.response !== 0) return null;
  }
  const dir = await startIn(isBackup ? 'backup' : 'exports', defaultDir());
  const filters = withFiles ? [{ name: 'Family tree with files (GEDZIP)', extensions: ['gdz'] }] : TREE_FILTER;
  for (;;) {
    const file = await askSaveName(title, path.join(dir, stem + (withFiles ? '.gdz' : '.ged')), filters, withFiles ? BUNDLE_EXT : TREE_EXT);
    if (!file) return null;
    if (isOpen(file)) {
      await dialog.showMessageBox(win, { title: 'Choose another name', type: 'warning', message: 'That file is a tree you have open.', detail: 'Please choose a different name.', buttons: ['OK'] });
      continue;
    }
    if (!withFiles) { writeChosen(file, text); return { path: file, files: 0, bytes: Buffer.byteLength(text) }; }
    return doWork(planned.bytes, async (how) => { await Gedzip.pack(file, planned, how); return { path: file, files: planned.files.length, bytes: fs.statSync(file).size }; }, isBackup ? 'A backup is still in progress.' : 'An export is still in progress.');
  }
});
/** "Smith backup 2026-12-30 101500.gdz" -> "Smith" */
const withoutDate = (file) => path.basename(file, path.extname(file)).replace(/(?: backup)? \d{4}-\d\d-\d\d \d{6}$/, '').trim() || 'Family Tree';
ipcMain.handle('restoreBundle', async (e, given) => {
  let file = given;
  if (!file) {
    const own = path.join(defaultDir(), BACKUP_FOLDER); // those made with each save, beside the tree
    const r = await dialog.showOpenDialog(win, { title: 'Restore from backup', defaultPath: isDir(own) ? own : await startIn('backup', defaultDir()), filters: [{ name: 'Backups', extensions: ['gdz', 'ged'] }], properties: ['openFile'] });
    if (r.canceled || !r.filePaths.length) return null;
    file = r.filePaths[0];
  }
  const name = withoutDate(file);
  if (BUNDLE_EXT.test(file)) {
    const r = await dialog.showOpenDialog(win, { title: 'Choose where to put the restored tree', message: 'A new folder will be created here.', buttonLabel: 'Restore here', defaultPath: await startIn('trees', defaultDir()), properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths.length) return null;
    let folder = path.join(r.filePaths[0], name);
    for (let n = 2; fs.existsSync(folder); n++) folder = path.join(r.filePaths[0], `${name} (${n})`);
    const done = await doWork(await Gedzip.unpackedSize(file), (how) => Gedzip.unpack(file, folder, name, how), 'A backup is still being restored.');
    return done && { ...readTree(done.path), missing: done.missing };
  }
  if (!TREE_EXT.test(file)) throw new Error('Not a backup of a family tree: ' + file);
  const { text } = decodeText(fs.readFileSync(file));
  if (!/^\uFEFF?\s*0 HEAD\b/.test(text)) throw new Error('This is not a GEDCOM file.');
  // A copy of the tree alone. Beside the tree it was made from, it finds the photos
  const from = path.dirname(file), beside = path.basename(from) === BACKUP_FOLDER ? path.dirname(from) : await startIn('trees', defaultDir());
  for (;;) {
    const to = await askSaveName('Save restored tree', path.join(beside, name + ' (restored).ged'), TREE_FILTER, TREE_EXT);
    if (!to) return null;
    if (fs.existsSync(to)) {
      await dialog.showMessageBox(win, { title: 'Choose another name', type: 'warning', message: path.basename(to) + ' already exists.', detail: 'A restored tree can\'t replace another file. Please choose a different name.', buttons: ['OK'] });
      continue;
    }
    fs.copyFileSync(file, to, fs.constants.COPYFILE_EXCL);
    // Those that were missing beside its own tree already aren't left behind now
    const before = path.basename(from) === BACKUP_FOLDER ? new Set(Gedzip.plan(text, path.join(beside, 'x.ged')).missing) : new Set();
    return { ...readTree(to), missing: Gedzip.plan(text, to).missing.filter(f => !before.has(f)), alone: true };
  }
});

/** What to open at the start: a file that was double-clicked, or the trees that were open last time.
 * restored: unsaved changes were restored, so there is a tree open already.
 * Returns { files: [what openPath gives], active: the path of the one to show, asked: it was double-clicked } */
ipcMain.handle('getStartup', (e, restored) => {
  const last = settings.lastFile, there = (f) => !!f && fs.existsSync(f);
  const were = !prefs().openLast ? [] : (settings.openFiles || []).filter(there).slice(0, SLOTS.length);
  if (!were.length && prefs().openLast && !restored && there(last)) were.push(last);
  const list = pendingOpen ? [pendingOpen] : were, active = pendingOpen || (list.includes(last) ? last : list[0]) || null, asked = !!pendingOpen;
  pendingOpen = null;
  return { files: list.map(readTree), active, asked };
});
/** Which trees are open, in order, and which is being looked at: opened again at the next start */
ipcMain.on('setOpenTrees', (e, list, active) => {
  openTrees = (Array.isArray(list) ? list : []).filter(isAllowed).slice(0, SLOTS.length);
  const last = isAllowed(active) ? active : settings.lastFile;
  if (JSON.stringify([settings.openFiles || [], settings.lastFile]) === JSON.stringify([openTrees, last])) return;
  settings.openFiles = openTrees;
  if (last) settings.lastFile = last;
  saveSettings();
});
ipcMain.handle('recent', () => (settings.recent || []).filter(f => fs.existsSync(f)));
ipcMain.handle('printToPDF', async (e, name) => {
  const r = await dialog.showSaveDialog(win, { title: 'Save as PDF', defaultPath: path.join(await startIn('reports', defaultDir()), (name || 'Family tree') + '.pdf'), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (r.canceled) return null;
  const pdf = await win.webContents.printToPDF({ printBackground: true, pageSize: 'A4', margins: { marginType: 'default' } });
  writeChosen(r.filePath, pdf);
  shell.openPath(r.filePath);
  return { path: r.filePath };
});
ipcMain.on('printPage', () => { if (win) win.webContents.print({ printBackground: true }); });

// ---------- reports ----------
const REPORTS = { pdf: ['PDF', 'pdf'], docx: ['Word document', 'docx'], xlsx: ['Excel workbook', 'xlsx'], html: ['Web page', 'html'], epub: ['E-book', 'epub'], md: ['Markdown', 'md'] };
/** Shows a report in a hidden window, with nothing in it but the page, and does something with that */
async function withReport(html, fn) {
  const file = path.join(app.getPath('userData'), `report-${process.pid}-${Date.now()}.html`);
  const page = new BrowserWindow({ show: false, parent: win, webPreferences: { javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false } });
  page.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  try {
    fs.writeFileSync(file, html);
    await page.loadFile(file);
    return await fn(page.webContents);
  } finally {
    if (!page.isDestroyed()) page.destroy();
    try { fs.unlinkSync(file); } catch (e) { /* it was never written */ }
  }
}
ipcMain.handle('saveReport', async (e, name, kind, data, openIt) => {
  if (!Object.prototype.hasOwnProperty.call(REPORTS, kind)) throw new Error('Unknown file format.');
  const [label, ext] = REPORTS[kind], dir = await startIn('reports', defaultDir());
  const file = await askSaveName('Save report', path.join(dir, path.basename(String(name)) + '.' + ext), [{ name: label, extensions: [ext] }], new RegExp('\\.' + ext + '$', 'i'));
  if (!file) return null;
  const bytes = kind === 'pdf' ? await withReport(data, (page) => page.printToPDF({ printBackground: true, preferCSSPageSize: true, generateTaggedPDF: true, generateDocumentOutline: true })) : typeof data === 'string' ? data : Buffer.from(data);
  try { writeChosen(file, bytes); } catch (err) { logError('report', (err.cause || err).message); throw err; }
  return { path: file, problem: openIt ? await shell.openPath(file) : '' };
});
ipcMain.handle('printReport', (e, html, page) => withReport(html, (contents) => new Promise((resolve, reject) => {
  const paper = ['A0', 'A1', 'A2', 'A3', 'A4', 'Letter', 'Legal', 'Tabloid'].includes(page.paper) ? page.paper : 'A4';
  contents.print({ printBackground: true, pageSize: paper, landscape: !!page.landscape }, (ok, why) => (ok || /cancel/i.test(why) ? resolve() : reject(new Error(why || 'the printer did not answer'))));
})));
ipcMain.on('setTreePath', (e, p, origin) => { treeFile = isAllowed(p) ? p : null; originFile = !treeFile && isAllowed(origin) ? origin : null; });
/** Copy files into a tree's media folder, in a way that can be cancelled. Returns null if it was */
const copyingMedia = (files, fn) => {
  const total = files.reduce((n, f) => { try { return n + fs.statSync(f).size; } catch (e) { return n; } }, 0);
  return doWork(total, ({ onBytes, cancelled }) => { let done = 0; return fn({ onBytes: (n) => onBytes(done += n), cancelled }); }, 'Your files are still being copied.');
};
ipcMain.handle('addPhotos', async (e, base, many) => {
  if (!base) return { error: 'Save the tree first.' };
  if (!isAllowed(base)) return { error: 'Save the tree first (use "Save as…").' };
  const r = await dialog.showOpenDialog(win, { title: many ? 'Add photos and files' : 'Choose a file', defaultPath: await startIn('pictures', app.getPath('pictures')),
    filters: [{ name: 'Photos and files', extensions: Object.values(FILE_KINDS).flat() }, ...[['photo', 'Pictures'], ['document', 'Documents'], ['sound', 'Sound'], ['video', 'Video']].map(([kind, name]) => ({ name, extensions: FILE_KINDS[kind] }))], properties: many ? ['openFile', 'multiSelections'] : ['openFile'] });
  if (r.canceled || !r.filePaths.length) return null;
  try { const files = await copyingMedia(r.filePaths, (how) => copyMedia(r.filePaths, base, how)); return files && { files }; } catch (err) { return { error: err.message }; }
});
/** Files of people copied from one open tree to another: copied into the other's media folder. list: their GEDCOM file paths in the first.
 * Returns { files: [[path in the first, path in the other]], missing: how many can't be found }, or null if it was cancelled. Those are still linked to where they should be. */
ipcMain.handle('copyMediaTo', async (e, from, to, list) => {
  if (!isAllowed(to)) throw new Error('Save the tree first.');
  const files = [], base = isAllowed(from) ? from : null, all = list.map(String).map(fp => [fp, base && photoPath(fp, base)]);
  let missing = 0;
  return copyingMedia(all.map(x => x[1]).filter(Boolean), async (how) => {
    for (const [fp, p] of all) {
      // The same from anywhere, or both trees use the same folder
      if (/^[a-z][a-z0-9+.-]*:/i.test(fp) || (base && fileKey(path.dirname(base)) === fileKey(path.dirname(to)))) files.push([fp, fp]);
      else if (p && fs.existsSync(p)) files.push([fp, (await copyMedia([p], to, how))[0].file]);
      else { missing++; if (p) files.push([fp, pathToFileURL(p).toString()]); }
    }
    return { files, missing };
  });
});
ipcMain.handle('openPhoto', (e, base, fp) => {
  const p = photoPath(fp, base);
  if (!p && /^file:\/\/(\/\/)?[^/]/i.test(fp || '')) return 'This file is on another computer, so FamilyTree can\'t open it. Use "Replace file…" to choose a copy on this computer.';
  if (!p || !fs.existsSync(p)) return 'File not found' + (p ? ': ' + p : '.');
  return shell.openPath(p);
});
/** Returns what went wrong, or '' */
ipcMain.handle('saveRecovery', (e, slot, text, info) => {
  if (!SLOTS.includes(slot)) return 'No such tree';
  try {
    checkTree(text);
    const r = recoveryFiles(slot), file = info && isAllowed(info.path) ? info.path : null, origin = info && isAllowed(info.origin) ? info.origin : null;
    fs.mkdirSync(recoveryDir(), { recursive: true });
    // A copy from last time that couldn't be restored is put aside, not overwritten
    if (recoveryUndecided.has(slot) && fs.existsSync(r.tree)) fs.renameSync(r.tree, path.join(recoveryDir(), `${path.basename(r.tree, '.ged')} (kept ${stamp()}).ged`));
    recoveryUndecided.delete(slot);
    writeDurably(r.tree, text);
    writeDurably(r.info, JSON.stringify({ path: file, origin, print: (file && prints.get(fileKey(file))) || undefined, title: (info && info.title) || '', newName: (info && info.newName) || null, time: Date.now() }));
    return '';
  } catch (err) { logError('recovery', err.message); return err.message || 'Unknown error'; }
});
ipcMain.on('clearRecovery', (e, slot) => { if (SLOTS.includes(slot)) clearRecovery(slot); });
/** The copies from last time: [{ slot, path, title, time }] */
ipcMain.handle('getRecovery', () => {
  recoveryUndecided.clear();
  const list = SLOTS.map(slot => ({ slot, info: readRecoveryInfo(slot) })).filter(x => x.info);
  for (const x of list) recoveryUndecided.add(x.slot);
  return list.map(x => ({ ...x.info, slot: x.slot }));
});
ipcMain.on('recoveryRestored', (e, slot) => { recoveryUndecided.delete(slot); });
ipcMain.handle('version', () => app.getVersion());
ipcMain.handle('restoreRecovery', (e, slot) => {
  const info = SLOTS.includes(slot) && readRecoveryInfo(slot);
  if (!info) return null;
  try {
    const text = fs.readFileSync(recoveryFiles(slot).tree, 'utf8');
    const p = info.path && fs.existsSync(path.dirname(info.path)) ? info.path : null;
    allow(p);
    if (!p) allow(info.origin);
    let saved = null; // the tree as it was last saved, to compare with
    try { if (p) { const data = fs.readFileSync(p); saved = decodeText(data).text; prints.set(fileKey(p), info.print || printOf(data)); } } catch (err) { /* the file has gone */ }
    return { text, saved, path: p, origin: p ? null : info.origin || null, newName: info.newName };
  } catch (err) { logError('recovery', err.message); return { error: 'The unsaved changes could not be read: ' + err.message }; }
});
ipcMain.on('setTitle', (e, t) => { if (win) win.setTitle(t); });
ipcMain.on('setDirty', (e, d) => { dirty = !!d; if (win) win.setDocumentEdited(dirty); });
ipcMain.on('closeNow', () => { allowClose = true; clearDecided(); if (win) win.close(); });

// ---------- menus ----------
function send(cmd, arg) { if (win) win.webContents.send('menu', cmd, arg); }

let hasPeople = false; // in the tree that is shown. Without any, there is nothing to report on
ipcMain.on('setHasPeople', (e, has) => {
  hasPeople = !!has;
  for (const i of Menu.getApplicationMenu().items.find(x => x.label === '&Reports').submenu.items) i.enabled = hasPeople;
});
function buildMenu() {
  const recent = (settings.recent || []).filter(f => fs.existsSync(f));
  const template = [
    { label: '&File', submenu: [
      { label: 'New tree…', click: () => send('new') },
      { label: 'Open…', accelerator: 'CmdOrCtrl+O', click: () => send('open') },
      { label: 'Open recent', enabled: recent.length > 0, submenu: recent.map(f => ({ label: f, click: () => send('openPath', f) })) },
      { label: 'Close tree', accelerator: 'CmdOrCtrl+W', click: () => send('closeTree') },
      { type: 'separator' },
      { label: 'Save', accelerator: 'CmdOrCtrl+S', click: () => send('save') },
      { label: 'Review changes…', click: () => send('changes') },
      { label: 'Save as…', accelerator: 'CmdOrCtrl+Shift+S', click: () => send('saveAs') },
      { type: 'separator' },
      { label: 'Back up…', click: () => send('backup') },
      { label: 'Restore from backup…', click: () => send('restore') },
      { label: 'Open backups folder', click: () => showBackups() },
      { type: 'separator' },
      { label: 'Export GEDCOM…', click: () => send('exportGedcom') },
      { type: 'separator' },
      { label: 'Print…', accelerator: 'CmdOrCtrl+P', click: () => send('printPage') },
      { label: 'Save page as PDF…', click: () => send('print') },
      { type: 'separator' },
      { label: 'Rename tree…', click: () => send('rename') },
      { label: 'Settings…', accelerator: 'CmdOrCtrl+,', click: () => send('settings') },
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
      { label: 'Copy selected person to another tree…', click: () => send('copyPerson') },
      { label: 'Delete selected person…', click: () => send('deletePerson') },
    ] },
    { label: '&View', submenu: [
      { label: 'Pedigree', accelerator: 'CmdOrCtrl+1', click: () => send('view', 'pedigree') },
      { label: 'Family', accelerator: 'CmdOrCtrl+2', click: () => send('view', 'family') },
      { label: 'Tree', accelerator: 'CmdOrCtrl+3', click: () => send('view', 'tree') },
      { label: 'Name List', accelerator: 'CmdOrCtrl+4', click: () => send('view', 'namelist') },
      { label: 'Descendants', accelerator: 'CmdOrCtrl+5', click: () => send('view', 'descendants') },
      { label: 'Individual', accelerator: 'CmdOrCtrl+6', click: () => send('view', 'individual') },
      { label: 'Timeline', accelerator: 'CmdOrCtrl+7', click: () => send('view', 'timeline') },
      { label: 'Relationship', accelerator: 'CmdOrCtrl+8', click: () => send('view', 'relationship') },
      { label: 'Sources', accelerator: 'CmdOrCtrl+9', click: () => send('view', 'sources') },
      { label: 'Map', click: () => send('view', 'map') },
      { type: 'separator' },
      { label: 'Names sidebar', accelerator: 'CmdOrCtrl+B', click: () => send('names') },
      { type: 'separator' },
      { label: 'Primary individual', accelerator: 'CmdOrCtrl+H', click: () => send('home') },
      { label: 'Back', accelerator: 'Alt+Left', click: () => send('back') },
      { label: 'Forward', accelerator: 'Alt+Right', click: () => send('forward') },
      { type: 'separator' },
      { label: 'Next tree', accelerator: 'Ctrl+Tab', click: () => send('nextTree') },
      { label: 'Previous tree', accelerator: 'Ctrl+Shift+Tab', click: () => send('previousTree') },
      { type: 'separator' },
      { label: 'Zoom in', accelerator: 'CmdOrCtrl+Plus', click: () => stepTextSize(1) },
      { label: 'Zoom out', accelerator: 'CmdOrCtrl+-', click: () => stepTextSize(-1) },
      { label: 'Actual size', accelerator: 'CmdOrCtrl+0', click: () => stepTextSize(0) },
      { type: 'separator' },
      { role: 'togglefullscreen' },
      ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' }, { role: 'reload' }]),
    ] },
    { label: '&Reports', submenu: [
      ...[['family', 'Family group sheet…'], ['pedigree', 'Pedigree chart…'], ['descendants', 'Descendant list…'], ['narrative', 'Narrative report…'], ['timeline', 'Timeline…'], ['calendar', 'Calendar…']].map(([kind, label]) => ({ label, enabled: hasPeople, click: () => send('report', { kind }) })),
      { type: 'separator' },
      { label: 'Box, fan and wall charts…', enabled: hasPeople, click: () => send('report', { kind: 'wall' }) },
    ] },
    { label: '&Tools', submenu: [
      { label: 'Search tree…', accelerator: 'CmdOrCtrl+Shift+F', click: () => send('findEverywhere') },
      { label: 'Advanced search…', click: () => send('advancedSearch') },
      { type: 'separator' },
      { label: 'Find duplicate people…', click: () => send('duplicates') },
      { label: 'Places…', click: () => send('places') },
      { label: 'Find problems…', click: () => send('problems') },
    ] },
    { label: '&Help', submenu: [{ label: 'Keyboard shortcuts', accelerator: 'F1', click: () => send('shortcuts') }, { type: 'separator' }, { label: 'Show log file', click: () => showLog() }, { type: 'separator' }, { label: 'About FamilyTree', click: () => send('about') }] },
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
  // The theme is in the page's address (see look.js), but not the standard one: a zoom chosen in an older version is remembered for the plain address
  const { theme, contrast } = prefs(), plain = theme === Settings.LIST.theme.std && contrast === Settings.LIST.contrast.std;
  win.loadFile(path.join(__dirname, 'src', 'index.html'), plain ? {} : { query: { theme, contrast } });
  win.once('ready-to-show', () => win.show());
  win.webContents.on('did-finish-load', () => {
    if (settings.prefs.textSize === undefined && !settingsUnread) { // zoomed with the View menu before there was a setting for it: keep that
      const now = Math.round(win.webContents.getZoomFactor() * 100);
      if (now === 100 || !Settings.valid('textSize', now)) return;
      settings.prefs.textSize = now;
      send('textSize', now);
    }
    win.webContents.setZoomFactor(prefs().textSize / 100);
  });

  // Right-clicking text (people's names have a menu of their own, made by the window)
  win.webContents.on('context-menu', (e, p) => {
    const items = textMenu(p, { replace: (word) => win.webContents.replaceMisspelling(word), learn: (word) => session.defaultSession.addWordToSpellCheckerDictionary(word) });
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
  });

  // Stay offline and inside the program: no navigation or pop-up windows
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp'); // calls between browsers don't go through the block on requests
  win.webContents.on('render-process-gone', (e, d) => {
    logError('window', 'The window stopped: ' + d.reason + ' (exit code ' + d.exitCode + ')');
    // It can't answer "save first?" any more: let it be closed, and keep the recovery copy for next time
    dirty = false; for (const slot of SLOTS) recoveryUndecided.add(slot);
    if (d.reason === 'clean-exit' || d.reason === 'killed') return;
    dialog.showMessageBox(win, { title: 'FamilyTree', type: 'error', noLink: true, message: 'FamilyTree stopped working.', detail: 'If you had unsaved changes, you can restore them from the last autosave when it starts again.', buttons: ['Restart', 'Close'], defaultId: 0, cancelId: 1 }).then((r) => {
      if (r.response === 0) app.relaunch({ args: process.argv.slice(1).filter(a => !TREE_EXT.test(a) && !BUNDLE_EXT.test(a)) }); // (without the file, which may be the reason)
      if (win) win.destroy();
    });
  });
  win.webContents.on('unresponsive', () => logError('window', 'The window stopped responding'));

  win.on('close', (e) => {
    settings.maximized = win.isMaximized();
    settings.bounds = win.getNormalBounds(); // its place when not maximized or minimized
    saveSettings();
    if (work) { // stopped first, so half a backup or video isn't left behind
      e.preventDefault();
      const mine = work;
      if (mine.asked) return;
      mine.asked = true;
      dialog.showMessageBox(win, { title: 'FamilyTree', type: 'warning', noLink: true, message: mine.says, detail: 'If you close FamilyTree now, it will be cancelled.', buttons: ['Keep open', 'Close anyway'], defaultId: 0, cancelId: 0 }).then((r) => {
        mine.asked = false;
        if (r.response !== 1 || !win) return;
        if (work !== mine) { win.close(); return; } // finished meanwhile
        mine.cancelled = true;
        mine.then = () => { if (win) win.close(); };
      });
      return;
    }
    if (dirty && !allowClose) {
      e.preventDefault();
      win.webContents.send('close-request');
    } else clearDecided(); // closing with nothing unsaved
  });
  win.on('closed', () => { win = null; for (const other of BrowserWindow.getAllWindows()) other.destroy(); }); // a report still being made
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
    // Photos, sound and video: ftmedia://photo/<GEDCOM file path>, read only if it is that kind of file
    protocol.handle('ftmedia', (req) => {
      const fp = decodeURIComponent(new URL(req.url).pathname.slice(1));
      const p = photoPath(fp, photosBeside()), kind = p && MediaFiles.kind({ file: p });
      if (!p || kind === 'document' || !fs.existsSync(p)) return new Response('not found', { status: 404 });
      if (kind !== 'photo') return fileResponse(p, req.headers.get('range'));
      return net.fetch(pathToFileURL(p).toString());
    });
    ({ settings, problem: settingsProblem, unread: settingsUnread = false } = readSettings(settingsPath()));
    if (settingsProblem) logError('settings', settingsProblem);
    pendingOpen = fileArg(process.argv);
    startSpelling();
    buildMenu();
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
