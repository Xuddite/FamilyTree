/* files.js — the parts of the Windows program (main.js) that work on files and don't need a window,
 * kept apart so they can be tested: reading a file's letters, safe writing, backups, and copying, showing and playing photos and other files.
 */
'use strict';
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { isUtf8 } = require('buffer');
const { Readable } = require('stream');
const { fileURLToPath } = require('url');
const { MediaFiles } = require('./js/model.js');

// ---------- reading text ----------
// Windows "ANSI" (Western European, code page 1252): the characters that differ from Latin-1
const ANSI = { 0x80: '€', 0x82: '‚', 0x83: 'ƒ', 0x84: '„', 0x85: '…', 0x86: '†', 0x87: '‡', 0x88: 'ˆ', 0x89: '‰', 0x8A: 'Š', 0x8B: '‹',
  0x8C: 'Œ', 0x8E: 'Ž', 0x91: '‘', 0x92: '’', 0x93: '“', 0x94: '”', 0x95: '•', 0x96: '–', 0x97: '—', 0x98: '˜', 0x99: '™',
  0x9A: 'š', 0x9B: '›', 0x9C: 'œ', 0x9E: 'ž', 0x9F: 'Ÿ' };
const ansiChar = (c) => ANSI[c.charCodeAt(0)] || c;

// ANSEL, the usual lettering of older GEDCOM files: an accent is written before its letter
const ANSEL = { 0xA1: 'Ł', 0xA2: 'Ø', 0xA3: 'Đ', 0xA4: 'Þ', 0xA5: 'Æ', 0xA6: 'Œ', 0xA7: 'ʹ', 0xA8: '·', 0xA9: '♭', 0xAA: '®', 0xAB: '±',
  0xAC: 'Ơ', 0xAD: 'Ư', 0xAE: 'ʼ', 0xB0: 'ʻ', 0xB1: 'ł', 0xB2: 'ø', 0xB3: 'đ', 0xB4: 'þ', 0xB5: 'æ', 0xB6: 'œ', 0xB7: 'ʺ', 0xB8: 'ı',
  0xB9: '£', 0xBA: 'ð', 0xBC: 'ơ', 0xBD: 'ư', 0xC0: '°', 0xC1: 'ℓ', 0xC2: '℗', 0xC3: '©', 0xC4: '♯', 0xC5: '¿', 0xC6: '¡', 0xC7: 'ß', 0xCF: 'ß' };
const ANSEL_MARKS = { 0xE0: 0x309, 0xE1: 0x300, 0xE2: 0x301, 0xE3: 0x302, 0xE4: 0x303, 0xE5: 0x304, 0xE6: 0x306, 0xE7: 0x307, 0xE8: 0x308,
  0xE9: 0x30C, 0xEA: 0x30A, 0xEB: 0xFE20, 0xEC: 0xFE21, 0xED: 0x315, 0xEE: 0x30B, 0xEF: 0x310, 0xF0: 0x327, 0xF1: 0x328, 0xF2: 0x323,
  0xF3: 0x324, 0xF4: 0x325, 0xF5: 0x333, 0xF6: 0x332, 0xF7: 0x326, 0xF8: 0x31C, 0xF9: 0x32E, 0xFA: 0xFE22, 0xFB: 0xFE23, 0xFE: 0x313 };
function anselText(latin1) {
  const letter = (c) => ANSEL[c.charCodeAt(0)] || c;
  return latin1.replace(/([\xE0-\xFE]+)([^\r\n]?)|[\xA1-\xDF]/g, (all, marks, base) => (marks
    ? letter(base || '') + Array.from(marks, m => String.fromCharCode(ANSEL_MARKS[m.charCodeAt(0)] || 0xFFFD)).join('')
    : letter(all))).normalize('NFC');
}

// The two others of that time: Macintosh, and MS-DOS (code page 850, which has the letters of 437 and those it lacks). From 0x80 on
const MAC = 'ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»…\xA0ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄€‹›ﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔ\uF8FFÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ';
const DOS = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´\xAD±‗¾¶§÷¸°¨·¹³²■\xA0';
const LETTERS = [[/^MAC/, MAC], [/^(IBM[ _-]?(PC|DOS)|MS-?DOS|(CP|IBM)[ _-]?(437|850))\b/, DOS]]; // ("IBM WINDOWS" is ANSI)

/** The text of a GEDCOM file, whatever lettering it was written in.
 * Returns { text, note }: note is set when the letters had to be worked out, so accents are worth checking. */
function decodeText(buf) {
  if (buf.length > 1 && buf[0] === 0xFF && buf[1] === 0xFE) return { text: buf.toString('utf16le'), note: '' };
  if (buf.length > 1 && buf[0] === 0xFE && buf[1] === 0xFF) return { text: Buffer.from(buf.subarray(0, buf.length & ~1)).swap16().toString('utf16le'), note: '' };
  const starts = (c) => c === 0x30 || c === 0x0D || c === 0x0A; // "0", or a blank line before it
  if (buf.length > 1 && starts(buf[0]) && buf[1] === 0) return { text: buf.toString('utf16le'), note: '' }; // UTF-16, unmarked
  if (buf.length > 1 && buf[0] === 0 && starts(buf[1])) return { text: Buffer.from(buf.subarray(0, buf.length & ~1)).swap16().toString('utf16le'), note: '' };
  if (isUtf8(buf)) return { text: buf.toString('utf8'), note: '' };
  const raw = buf.toString('latin1');
  const m = /[\r\n]1 CHAR +([^\r\n]+)/.exec(raw.slice(0, 20000));
  const says = m ? m[1].trim().toUpperCase() : '';
  if (says === 'ANSEL') return { text: anselText(raw), note: 'This file uses an older text encoding (ANSEL). Please check that accented names are correct.' };
  if (says && !/^(UTF-?8|UNICODE|ASCII)$/.test(says)) {
    const [, table] = LETTERS.find(([name]) => name.test(says)) || [];
    return { text: table ? raw.replace(/[\x80-\xFF]/g, c => table[c.charCodeAt(0) - 0x80]) : raw.replace(/[\x80-\x9F]/g, ansiChar), note: `This file uses an older text encoding (${says.slice(0, 20)}). Please check that accented names are correct.` };
  }
  // Mostly UTF-8 with a few stray letters, or it doesn't say: keep what is good UTF-8 and read the rest as Windows letters
  const text = raw.replace(/[\xC2-\xDF][\x80-\xBF]|[\xE0-\xEF][\x80-\xBF]{2}|[\xF0-\xF4][\x80-\xBF]{3}|[\x80-\xFF]/g, (s) => {
    if (s.length === 1) return ansiChar(s);
    const b = Buffer.from(s, 'latin1');
    return isUtf8(b) ? b.toString('utf8') : s.replace(/[\x80-\x9F]/g, ansiChar);
  });
  return { text, note: 'Some characters in this file were not encoded correctly. Please check that accented names are correct.' };
}

// ---------- writing ----------
/** Write a file so a power cut can't leave it empty or half-written: write a temporary copy,
 * make Windows put it physically on the disk, then swap it in. */
function writeDurably(file, data) {
  const tmp = file + '.saving';
  try {
    const fd = fs.openSync(tmp, 'w');
    try { fs.writeFileSync(fd, data); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, file);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch (x) { /* not there */ }
    throw e;
  }
}

/** Do something with a file the user chose: if Windows won't let it be used, the error says so in plain words */
function withChosen(file, fn) {
  try { return fn(); } catch (e) {
    if (!['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) throw e;
    throw new Error(path.basename(file) + ' is open in another program or can\'t be changed. Close it and try again, or choose another name.', { cause: e });
  }
}
const writeChosen = (file, data) => withChosen(file, () => writeDurably(file, data));

function stamp() {
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** Copy file into dir as "<name> <date time>.ged". Returns the copy's path. If the newest copy is the same already, that is the one.
 * before: the copy is of the version about to be replaced. After two saves in one second the first copy is the older version, so it stays. */
function addCopy(file, dir, before) {
  if (before) withChosen(file, () => fs.closeSync(fs.openSync(file, 'r'))); // some programs don't even let it be read
  fs.mkdirSync(dir, { recursive: true });
  const ext = path.extname(file), copy = path.join(dir, `${path.basename(file, ext)} ${stamp()}${ext}`), newest = copiesOf(file, dir).pop();
  if (newest && sameText(file, path.join(dir, newest))) return path.join(dir, newest);
  if (!before || !fs.existsSync(copy)) fs.copyFileSync(file, copy);
  return copy;
}
const sameText = (a, b) => { try { return fs.statSync(a).size === fs.statSync(b).size && fs.readFileSync(a).equals(fs.readFileSync(b)); } catch (e) { return false; } };
/** The names of the copies in dir of that same file, oldest first ("Smith" and "Smith family" in one folder each have their own) */
function copiesOf(file, dir) {
  const ext = path.extname(file), base = path.basename(file, ext);
  const isMine = (f) => f.length === base.length + 18 + ext.length && f.toLowerCase().startsWith(base.toLowerCase() + ' ')
    && f.toLowerCase().endsWith(ext.toLowerCase()) && /^\d{4}-\d\d-\d\d \d{6}$/.test(f.slice(base.length + 1, base.length + 18));
  return fs.readdirSync(dir).filter(isMine).sort((a, b) => { const x = a.slice(base.length), y = b.slice(base.length); return x < y ? -1 : x > y ? 1 : 0; });
}
/** Keep only the newest `keep` copies of a file */
function dropCopies(file, dir, keep) {
  const mine = copiesOf(file, dir);
  for (const old of mine.slice(0, Math.max(0, mine.length - keep))) {
    try { fs.unlinkSync(path.join(dir, old)); } catch (e) { /* ignore */ }
  }
}
function keepCopy(file, dir, keep, before) {
  const copy = addCopy(file, dir, before);
  dropCopies(file, dir, keep);
  return copy;
}

/** The folder for one tree's copies in the second backup folder. Trees in different places can have the same file name,
 * so it is named after the tree, the folder it is in, and a short code made from its whole path. */
function backupFolderFor(file) {
  const full = path.resolve(file), name = path.basename(full, path.extname(full)), parent = path.basename(path.dirname(full));
  return `${name.slice(0, 60)}${parent ? ` (${parent.slice(0, 60)})` : ''} ${crypto.createHash('sha256').update(full.toLowerCase()).digest('hex').slice(0, 8)}`;
}

// ---------- settings ----------
/** Read settings.json: { settings, problem }. A file that is damaged is put aside rather than written over, and `problem` says so.
 * One that is there but can't be read, e.g. in use by a backup program, is tried a few times; `unread` is set if that didn't help. */
function readSettings(file, tries = 10) {
  const fresh = { recent: [], prefs: {}, folders: {}, treeColors: {} };
  let text;
  for (let n = 1; text === undefined; n++) {
    try { text = fs.readFileSync(file, 'utf8'); } catch (e) {
      if (e.code === 'ENOENT') return { settings: fresh, problem: '' };
      if (n >= tries) return { settings: fresh, problem: 'Couldn\'t read your settings. Defaults will be used for now. ' + e.message, unread: true };
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
  const isObject = (x) => !!x && typeof x === 'object' && !Array.isArray(x), isText = (x) => typeof x === 'string' && x !== '';
  try {
    const s = JSON.parse(text);
    if (!isObject(s)) throw new Error('not a list of settings');
    s.recent = (Array.isArray(s.recent) ? s.recent : []).filter(isText);
    for (const k of ['prefs', 'folders', 'treeColors']) if (!isObject(s[k])) s[k] = {};
    if (Array.isArray(s.openFiles)) s.openFiles = s.openFiles.filter(isText); else delete s.openFiles;
    for (const k of Object.keys(s.folders)) if (!isText(s.folders[k])) delete s.folders[k];
    for (const k of ['lastFile', 'backupDir']) if (!isText(s[k])) delete s[k];
    return { settings: s, problem: '' };
  } catch (e) {
    const aside = path.join(path.dirname(file), `settings (damaged ${stamp()}).json`);
    let kept = true;
    try { fs.renameSync(file, aside); } catch (err) { kept = false; }
    return { settings: fresh, problem: 'Your settings file was damaged and has been reset to defaults. Your trees are not affected.\n\nCheck File > Settings, especially your second backup folder.' + (kept ? '\n\nThe damaged file was saved as:\n' + aside : '') };
  }
}

/** The settings from a file that couldn't be read at first, with what was changed since then */
function mergeSettings(old, now) {
  const all = { ...old, ...now };
  for (const k of ['prefs', 'folders', 'treeColors']) all[k] = { ...old[k], ...now[k] };
  all.recent = now.recent.concat(old.recent.filter(f => !now.recent.some(x => x.toLowerCase() === f.toLowerCase()))).slice(0, 10);
  return all;
}

// ---------- photos and other files ----------
/** The file name endings of each kind: { photo: ['jpg', ...], document, sound, video } */
const FILE_KINDS = {};
for (const ext of Object.keys(MediaFiles.MIME)) { const kind = MediaFiles.kind({ file: 'x.' + ext }); (FILE_KINDS[kind] = FILE_KINDS[kind] || []).push(ext); }

/** Are these two files the same? Read a part at a time, because a video can be very large. */
async function sameFile(a, b) {
  const size = fs.statSync(a).size;
  if (size !== fs.statSync(b).size) return false;
  const x = await fs.promises.open(a), y = await fs.promises.open(b).catch(async (e) => { await x.close(); throw e; });
  try {
    const p = Buffer.alloc(1 << 20), q = Buffer.alloc(1 << 20);
    for (let at = 0; at < size;) {
      const [m, n] = (await Promise.all([x.read(p, 0, p.length, at), y.read(q, 0, q.length, at)])).map(r => r.bytesRead);
      if (!m || m !== n || !p.subarray(0, m).equals(q.subarray(0, n))) return false;
      at += m;
    }
    return true;
  } finally { await x.close(); await y.close(); }
}

/** Copy a file a piece at a time, so it can be stopped. how: { onBytes(how many more), cancelled() }. What it throws then has `cancelled` */
async function copyInPieces(src, to, how) {
  const a = await fs.promises.open(src), b = await fs.promises.open(to, 'w').catch(async (e) => { await a.close(); throw e; });
  try {
    for (const buf = Buffer.alloc(1 << 22); ;) {
      if (how.cancelled()) throw Object.assign(new Error('Cancelled'), { cancelled: true });
      const { bytesRead } = await a.read(buf, 0, buf.length);
      if (!bytesRead) return;
      await b.writeFile(buf.subarray(0, bytesRead));
      how.onBytes(bytesRead);
    }
  } finally { await a.close(); await b.close(); }
}

/** The folder a tree is in was renamed or moved while the tree is open: making it again would leave the tree in two places */
const folderGone = (base) => new Error(`The folder of this tree can't be found:\n${path.dirname(base)}\n\nIt may have been renamed or moved. To choose where the tree is now, use File > Save as.`);

/** Copy files into the media folder beside the tree file `base`; returns [{ file (its GEDCOM file path), form, title }]. Reuses an identical copy.
 * how: see copyInPieces */
async function copyMedia(files, base, how) {
  const dir = path.join(path.dirname(base), 'media'), out = [];
  if (!fs.existsSync(path.dirname(base))) throw folderGone(base);
  fs.mkdirSync(dir, { recursive: true });
  for (const src of files) {
    const ext = path.extname(src).toLowerCase(), form = MediaFiles.formFor(src);
    if (!form) throw new Error(path.basename(src) + ' is not a type of file that can be added.');
    const stem = path.basename(src, path.extname(src)).replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^-+|-+$/g, '') || 'photo';
    let name = stem + ext, n = 1;
    while (fs.existsSync(path.join(dir, name)) && !(await sameFile(src, path.join(dir, name)))) name = `${stem}-${++n}${ext}`;
    const to = path.join(dir, name);
    if (!fs.existsSync(to)) {
      try { await (how ? copyInPieces(src, to + '.saving', how) : fs.promises.copyFile(src, to + '.saving')); fs.renameSync(to + '.saving', to); } catch (e) { // e.g. the disk is full
        try { fs.unlinkSync(to + '.saving'); } catch (x) { /* not there */ }
        throw e;
      }
    }
    out.push({ file: 'media/' + encodeURIComponent(name), form, title: path.basename(src, path.extname(src)) });
  }
  return out;
}

/** Bring the files in one folder along to another: all of them, and those in folders inside it, or only those in `only` (paths in the folder). Nothing already there is replaced.
 * Returns the ones that can't be shown from there: { failed: not copied, clash: another file has that name }, as paths in the folder. */
async function bringMedia(from, to, only) {
  const all = [], failed = [], clash = [], usable = (f) => !!MediaFiles.formFor(f);
  // Listed before anything is copied, because the new folder can be inside the old one
  const list = (sub) => {
    let entries;
    try { entries = fs.readdirSync(path.join(from, sub), { withFileTypes: true }); } catch (e) { failed.push(sub || path.basename(from)); return; }
    for (const e of entries) if (e.isDirectory()) list(path.join(sub, e.name)); else all.push(path.join(sub, e.name));
  };
  if (only) all.push(...only); else list('');
  for (const f of all) {
    const src = path.join(from, f), dest = path.join(to, f);
    try {
      if (fs.existsSync(dest)) { if (usable(f) && !(await sameFile(src, dest))) clash.push(f); continue; }
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      try { fs.copyFileSync(src, dest + '.saving'); fs.renameSync(dest + '.saving', dest); } catch (e) {
        try { fs.unlinkSync(dest + '.saving'); } catch (x) { /* not there */ }
        throw e;
      }
    } catch (e) { if (usable(f)) failed.push(f); } // the others can still be copied
  }
  return { failed, clash };
}

/** A file as the answer to a request from the window. range: the part asked for ("bytes=0-99"), so sound and video can start anywhere. */
function fileResponse(p, range) {
  const { size } = fs.statSync(p), m = /^bytes=(\d*)-(\d*)$/.exec(range || ''), headers = { 'Content-Type': MediaFiles.formFor(p), 'Accept-Ranges': 'bytes' };
  let from = 0, to = size - 1;
  if (m && (m[1] || m[2])) {
    if (m[1]) { from = +m[1]; if (m[2]) to = Math.min(to, +m[2]); } else from = Math.max(0, size - +m[2]); // "-500": the last 500
    if (from > to) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
    headers['Content-Range'] = `bytes ${from}-${to}/${size}`;
  }
  headers['Content-Length'] = String(to - from + 1);
  return new Response(size ? Readable.toWeb(fs.createReadStream(p, { start: from, end: to })) : null, { status: headers['Content-Range'] ? 206 : 200, headers });
}

const networkHost = (p) => { const m = /^[\\/]{2}([^\\/]+)/.exec(p || ''); return m ? m[1].toLowerCase() : ''; };

/** A photo or other file's GEDCOM file path ("media/x.jpg" or "file:///C:/...") -> a path on disk, or null if not allowed.
 * A path on another computer ("file://server/share/x.jpg") is only allowed when the tree itself is kept there:
 * otherwise just opening someone else's file would make this program contact that computer. */
function photoPath(fp, base) {
  if (!fp) return null;
  let p;
  if (/^file:/i.test(fp)) { try { p = fileURLToPath(fp); } catch (e) { return null; } }
  else if (/^[a-z][a-z0-9+.-]*:/i.test(fp) || fp.startsWith('/') || fp.startsWith('\\')) return null;
  else {
    let rel = fp;
    try { rel = decodeURIComponent(fp); } catch (e) { /* a "%" that isn't an encoding: use the name as it is */ }
    if (rel.split(/[\\/]/).includes('..') || !base) return null;
    p = path.join(path.dirname(base), rel);
  }
  const host = networkHost(p);
  if (host && host !== networkHost(base)) return null;
  return MediaFiles.formFor(p) ? p : null;
}

// ---------- the window ----------
/** Where to put the window: where it was last time if its title bar can still be reached, otherwise in the middle of the
 * main screen (a second screen may have been unplugged). areas: the usable part of each screen, the main one first. */
function windowPlace(last, areas) {
  const { x, y, width, height } = last || {}, main = areas[0];
  const size = { width: Math.min(width || 1360, main.width), height: Math.min(height || 880, main.height) };
  if (![x, y, width, height].every(Number.isFinite)) return size;
  const reachable = areas.some(a => Math.min(x + width, a.x + a.width) - Math.max(x, a.x) >= 150 && y >= a.y - 10 && y <= a.y + a.height - 40);
  return reachable ? { x, y, width, height } : size;
}

/** The files of a tree that are kept beside it, as paths in its folder, from its FILE lines */
function filesBeside(text) {
  const out = new Set();
  for (const [, value] of text.matchAll(/^1 FILE (.+?)\r?$/gm)) {
    const fp = value.replace(/^@@/, '@');
    if (/^[a-z][a-z0-9+.-]*:/i.test(fp)) continue;
    const p = photoPath(fp, path.join('x', 'x.ged')); // (nothing above the folder, and only kinds of files that can be shown)
    if (p) out.add(path.relative('x', p));
  }
  return [...out];
}

module.exports = { addCopy, dropCopies, filesBeside, folderGone, readSettings, mergeSettings, windowPlace, decodeText, writeDurably, writeChosen, stamp, keepCopy, backupFolderFor, photoPath, copyMedia, bringMedia, fileResponse, FILE_KINDS };
