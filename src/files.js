/* files.js — the parts of the Windows program (main.js) that work on files and don't need a window,
 * kept apart so they can be tested: reading a file's letters, safe writing, backups, and copying, showing and playing photos and other files.
 */
'use strict';
const path = require('path');
const fs = require('fs');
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

/** The text of a GEDCOM file, whatever lettering it was written in.
 * Returns { text, note }: note is set when the letters had to be worked out, so accents are worth checking. */
function decodeText(buf) {
  if (buf.length > 1 && buf[0] === 0xFF && buf[1] === 0xFE) return { text: buf.toString('utf16le'), note: '' };
  if (buf.length > 1 && buf[0] === 0xFE && buf[1] === 0xFF) return { text: Buffer.from(buf.subarray(0, buf.length & ~1)).swap16().toString('utf16le'), note: '' };
  if (buf.length > 1 && buf[0] === 0x30 && buf[1] === 0) return { text: buf.toString('utf16le'), note: '' }; // "0" as UTF-16, unmarked
  if (buf.length > 1 && buf[0] === 0 && buf[1] === 0x30) return { text: Buffer.from(buf.subarray(0, buf.length & ~1)).swap16().toString('utf16le'), note: '' };
  if (isUtf8(buf)) return { text: buf.toString('utf8'), note: '' };
  const raw = buf.toString('latin1');
  const m = /[\r\n]1 CHAR +([^\r\n]+)/.exec(raw.slice(0, 20000));
  const says = m ? m[1].trim().toUpperCase() : '';
  if (says === 'ANSEL') return { text: anselText(raw), note: 'This file uses an older text encoding (ANSEL). Please check that accented names are correct.' };
  if (says && !/^(UTF-?8|UNICODE|ASCII)$/.test(says)) {
    return { text: raw.replace(/[\x80-\x9F]/g, ansiChar), note: `This file uses an older text encoding (${says.slice(0, 20)}). Please check that accented names are correct.` };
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
  const fd = fs.openSync(tmp, 'w');
  try { fs.writeFileSync(fd, data); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file);
}

function stamp() {
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** Copy file into dir as "<name> <date time>.ged", keeping only the newest `keep` copies of that same file
 * ("Smith" and "Smith family" in one folder each keep their own). Returns the copy's path. */
function keepCopy(file, dir, keep) {
  fs.mkdirSync(dir, { recursive: true });
  const ext = path.extname(file), base = path.basename(file, ext);
  const copy = path.join(dir, `${base} ${stamp()}${ext}`);
  fs.copyFileSync(file, copy);
  const isMine = (f) => f.length === base.length + 18 + ext.length && f.toLowerCase().startsWith(base.toLowerCase() + ' ')
    && f.toLowerCase().endsWith(ext.toLowerCase()) && /^\d{4}-\d\d-\d\d \d{6}$/.test(f.slice(base.length + 1, base.length + 18));
  const mine = fs.readdirSync(dir).filter(isMine).sort((a, b) => { const x = a.slice(base.length), y = b.slice(base.length); return x < y ? -1 : x > y ? 1 : 0; });
  for (const old of mine.slice(0, Math.max(0, mine.length - keep))) {
    try { fs.unlinkSync(path.join(dir, old)); } catch (e) { /* ignore */ }
  }
  return copy;
}

// ---------- settings ----------
/** Read settings.json: { settings, problem }. A file that is damaged is put aside rather than written over, and `problem` says so. */
function readSettings(file) {
  const fresh = { recent: [], prefs: {}, folders: {}, treeColors: {} };
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) {
    return { settings: fresh, problem: e.code === 'ENOENT' ? '' : 'Couldn\'t read your settings. Defaults will be used for now. ' + e.message };
  }
  const isObject = (x) => !!x && typeof x === 'object' && !Array.isArray(x), isText = (x) => typeof x === 'string' && x !== '';
  try {
    const s = JSON.parse(text);
    if (!isObject(s)) throw new Error('not a list of settings');
    s.recent = (Array.isArray(s.recent) ? s.recent : []).filter(isText);
    for (const k of ['prefs', 'folders', 'treeColors']) if (!isObject(s[k])) s[k] = {};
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

/** Copy files into the media folder beside the tree file `base`; returns [{ file (its GEDCOM file path), form, title }]. Reuses an identical copy. */
async function copyMedia(files, base) {
  const dir = path.join(path.dirname(base), 'media'), out = [];
  fs.mkdirSync(dir, { recursive: true });
  for (const src of files) {
    const ext = path.extname(src).toLowerCase(), form = MediaFiles.formFor(src);
    if (!form) throw new Error(path.basename(src) + ' is not a type of file that can be added.');
    const stem = path.basename(src, path.extname(src)).replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^-+|-+$/g, '') || 'photo';
    let name = stem + ext, n = 1;
    while (fs.existsSync(path.join(dir, name)) && !(await sameFile(src, path.join(dir, name)))) name = `${stem}-${++n}${ext}`;
    const to = path.join(dir, name);
    if (!fs.existsSync(to)) {
      try { await fs.promises.copyFile(src, to + '.saving'); fs.renameSync(to + '.saving', to); } catch (e) { // e.g. the disk is full
        try { fs.unlinkSync(to + '.saving'); } catch (x) { /* not there */ }
        throw e;
      }
    }
    out.push({ file: 'media/' + encodeURIComponent(name), form, title: path.basename(src, path.extname(src)) });
  }
  return out;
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

module.exports = { readSettings, windowPlace, decodeText, writeDurably, stamp, keepCopy, photoPath, copyMedia, fileResponse, FILE_KINDS };
