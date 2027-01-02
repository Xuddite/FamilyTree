/* gedzip.js — one file holding a tree with its photos and other files: GEDZIP (.gdz), the GEDCOM 7 standard for this.
 * It is an ordinary zip file: "gedcom.ged", and each file under the name its FILE line gives ("media/x.jpg").
 *
 * Files are read and written a piece at a time, so a long video doesn't have to fit in memory, and a zip file can be over 4 GB
 * (the "zip64" parts below). Used by main.js for Back up, Restore from backup and Export. No window is needed, so it can be tested.
 */
'use strict';
const path = require('path');
const fs = require('fs');
const zlib = require('zlib');
const { once } = require('events');
const { photoPath, decodeText } = require('./files.js');
const { MediaFiles } = require('./js/model.js');

const TREE = 'gedcom.ged';
const BIG = 0xFFFFFFFF; // sizes and positions from here on don't fit in the ordinary places
const PIECE = 1 << 20;
// These are compressed already, so doing it again only takes time
const PACKED = /\.(jpe?g|png|gif|webp|heic|avif|mp3|m4a|aac|ogg|oga|opus|flac|wma|mp4|m4v|mov|webm|mkv|avi|wmv|docx|xlsx|pptx|odt|ods|odp|epub|pdf)$/i;

/** Something to tell the person in these words */
const sorry = (text) => new Error(text);
const stopped = () => Object.assign(new Error('Cancelled'), { cancelled: true });

// ---------- the FILE lines ----------
/** The text with each file's path changed by change(path). The path is left as it is if that returns nothing. */
function changeFiles(text, change) {
  let media = false;
  return text.replace(/^(?:0 .*|1 FILE (.*))$/gm, (line, value) => {
    if (line[0] === '0') { media = /^0 @[^@ ]+@ OBJE\b/.test(line); return line; }
    if (!media) return line;
    const to = change(value.trim().replace(/^@@/, '@'));
    return to ? `1 FILE ${to.replace(/^@/, '@@')}` : line;
  });
}
const encode = (name) => name.split('/').map(encodeURIComponent).join('/');
const isLocal = (fp) => !!fp && (/^file:/i.test(fp) || !/^[a-z][a-z0-9+.-]+:/i.test(fp)); // not a web address, or a picture kept in the tree itself
const decoded = (fp) => { try { return decodeURIComponent(fp); } catch (e) { return fp; } };
/** A name that isn't taken: "media/x.jpg", then "media/x (2).jpg". taken: a Set of names in small letters, which it is added to */
function freeName(name, taken) {
  const ext = path.posix.extname(name), stem = name.slice(0, name.length - ext.length);
  let to = name;
  for (let n = 2; taken.has(to.toLowerCase()); n++) to = `${stem} (${n})${ext}`;
  taken.add(to.toLowerCase());
  return to;
}

/** What goes with a tree. base: the tree's own file, or null if it isn't saved yet.
 * Returns { text: the tree with its FILE lines as they have to be in the zip file, files: [{ from, name, size, time }], bytes, missing: [path],
 * outside: [path], those that aren't in the folder of the tree: a tree from someone else could point at any file on this computer } */
function plan(text, base) {
  const files = new Map(), missing = new Set(), taken = new Set([TREE]);
  const out = changeFiles(text, (fp) => {
    if (!isLocal(fp)) return null;
    const from = photoPath(fp, base);
    let stat = null;
    try { stat = from && fs.statSync(from); } catch (e) { /* not there */ }
    if (!stat || !stat.isFile()) { missing.add(MediaFiles.toPath(fp, '')); return null; }
    const key = path.resolve(from).toLowerCase();
    if (!files.has(key)) {
      // Kept under the name it has beside the tree. One from another folder goes with the rest
      let name = /^file:/i.test(fp) ? 'media/' + path.basename(from) : path.posix.normalize(decoded(fp).replace(/\\/g, '/'));
      if (/^(META-INF\/|MANIFEST\.MF$)/i.test(name)) name = 'media/' + name; // other kinds of zip file use these
      files.set(key, { from, name: freeName(name, taken), size: stat.size, time: stat.mtime });
    }
    return encode(files.get(key).name);
  });
  const list = [...files.values()], home = base && path.dirname(path.resolve(base));
  const within = (file) => { const way = home && path.relative(home, path.resolve(file)); return !!way && !path.isAbsolute(way) && !/^\.\.(?:[\\/]|$)/.test(way); };
  return { text: out, files: list, bytes: list.reduce((n, f) => n + f.size, 0), missing: [...missing], outside: list.map(f => f.from).filter(f => !within(f)) };
}

// ---------- writing ----------
/** Date and time the way zip files have them: from 1980, by this computer's clock, to two seconds */
function dosTime(d) {
  const y = d.getFullYear();
  if (!(y >= 1980 && y <= 2107)) return [0, 0x21];
  return [d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1, (y - 1980) << 9 | (d.getMonth() + 1) << 5 | d.getDate()];
}
/** A run of little-endian numbers: [[bytes, value], ...] */
function numbers(list) {
  const b = Buffer.alloc(list.reduce((n, [size]) => n + size, 0));
  let at = 0;
  for (const [size, v] of list) { if (size === 8) b.writeBigUInt64LE(BigInt(v), at); else b.writeUIntLE(v, at, size); at += size; }
  return b;
}
const inFull = (list) => numbers([[2, 1], [2, list.length * 8], ...list.map(v => [8, v])]); // the zip64 part of an entry

/** Write a zip file. entries: [{ name, time, data } or { name, time, from, size }]. how: { onBytes(so far), cancelled() } */
async function writeZip(file, entries, how = {}) {
  const tmp = file + '.saving', out = await fs.promises.open(tmp, 'w');
  let at = 0, done = 0;
  const put = async (b, where) => { for (let n = 0; n < b.length;) n += (await out.write(b, n, b.length - n, where === undefined ? at + n : where + n)).bytesWritten; if (where === undefined) at += b.length; };
  try {
    const index = [];
    for (const e of entries) {
      const name = Buffer.from(e.name, 'utf8'), method = PACKED.test(e.name) ? 0 : 8, [time, date] = dosTime(e.time), start = at;
      const large = (e.data ? e.data.length : e.size) > BIG - PIECE * 64;
      // Its checksum and sizes are only known at the end, and are then written here
      const head = (crc, packed, size) => Buffer.concat([numbers([[4, 0x04034B50], [2, large ? 45 : 20], [2, 0x0800], [2, method], [2, time], [2, date], [4, crc],
        [4, large ? BIG : packed], [4, large ? BIG : size], [2, name.length], [2, large ? 20 : 0]]), name, large ? inFull([size, packed]) : Buffer.alloc(0)]);
      await put(head(0, 0, 0));
      const from = at;
      let crc = 0, size = 0;
      const read = async function* () {
        for await (const piece of e.data ? [e.data] : fs.createReadStream(e.from, { highWaterMark: PIECE })) {
          if (how.cancelled && how.cancelled()) throw stopped();
          crc = zlib.crc32(piece, crc);
          size += piece.length;
          yield piece;
          if (!e.data) { done += piece.length; if (how.onBytes) how.onBytes(done); }
        }
      };
      if (method) {
        const squeeze = zlib.createDeflateRaw();
        let failed = null;
        const feed = (async () => {
          try { for await (const piece of read()) if (!squeeze.write(piece)) await once(squeeze, 'drain'); squeeze.end(); } catch (err) { failed = err; squeeze.destroy(err); }
        })();
        try { for await (const piece of squeeze) await put(piece); } catch (err) { squeeze.destroy(); throw failed || err; }
        await feed;
      } else for await (const piece of read()) await put(piece);
      const packed = at - from;
      if (!large && (size >= BIG || packed >= BIG)) throw sorry(path.basename(e.from) + ' changed while it was being read. Please try again.');
      await put(head(crc, packed, size), start);
      const full = [size >= BIG && size, packed >= BIG && packed, start >= BIG && start].filter(x => x !== false), extra = full.length ? inFull(full) : Buffer.alloc(0), cap = (n) => Math.min(n, BIG);
      index.push(numbers([[4, 0x02014B50], [2, 45], [2, large || full.length ? 45 : 20], [2, 0x0800], [2, method], [2, time], [2, date], [4, crc], [4, cap(packed)], [4, cap(size)],
        [2, name.length], [2, extra.length], [2, 0], [2, 0], [2, 0], [4, 0], [4, cap(start)]]), name, extra);
    }
    const start = at, n = entries.length;
    await put(Buffer.concat(index));
    const size = at - start, end = at;
    if (n >= 0xFFFF || start >= BIG || size >= BIG) {
      await put(numbers([[4, 0x06064B50], [8, 44], [2, 45], [2, 45], [4, 0], [4, 0], [8, n], [8, n], [8, size], [8, start]]));
      await put(numbers([[4, 0x07064B50], [4, 0], [8, end], [4, 1]]));
    }
    await put(numbers([[4, 0x06054B50], [2, 0], [2, 0], [2, Math.min(n, 0xFFFF)], [2, Math.min(n, 0xFFFF)], [4, Math.min(size, BIG)], [4, Math.min(start, BIG)], [2, 0]]));
    await out.sync();
    await out.close();
    fs.renameSync(tmp, file);
  } catch (e) {
    await out.close().catch(() => {});
    try { fs.unlinkSync(tmp); } catch (x) { /* not there */ }
    throw plainWords(e, file);
  }
}

/** What went wrong, in words that help. The disk can be full, or be one that can't hold a file this large */
function plainWords(e, file) {
  if (e.code === 'ENOSPC') return sorry('There isn\'t enough free space on that drive.');
  if (e.code === 'EFBIG' || e.code === 'EINVAL') return sorry('The file is too large for that drive. USB drives formatted as FAT32 can\'t hold files over 4 GB.');
  if (['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) return Object.assign(sorry(path.basename(e.path && e.path !== file + '.saving' ? e.path : file) + ' is open in another program or can\'t be changed. Close it and try again.'), { cause: e });
  return e;
}

/** Write a tree with its files. planned: from plan() */
async function pack(file, planned, how) {
  await writeZip(file, [{ name: TREE, time: new Date(), data: Buffer.from(planned.text, 'utf8') }, ...planned.files], how);
}

// ---------- reading ----------
const DAMAGED = 'This backup is damaged or incomplete, so it can\'t be read.';

/** Open a zip file: { entries: Map name -> entry, close() } */
async function openZip(file) {
  const h = await fs.promises.open(file, 'r');
  try {
    const { size } = await h.stat();
    const read = async (at, length) => {
      if (at < 0 || length < 0 || at + length > size) throw sorry(DAMAGED);
      const b = Buffer.alloc(length);
      for (let n = 0; n < length;) { const { bytesRead } = await h.read(b, n, length - n, at + n); if (!bytesRead) throw sorry(DAMAGED); n += bytesRead; }
      return b;
    };
    // The list of what is in it is at the end, before a comment of any length
    const tailAt = Math.max(0, size - 65557), tail = await read(tailAt, size - tailAt);
    let e = tail.length - 22;
    while (e >= 0 && !(tail.readUInt32LE(e) === 0x06054B50 && e + 22 + tail.readUInt16LE(e + 20) <= tail.length)) e--;
    if (e < 0) throw sorry(DAMAGED);
    let count = tail.readUInt16LE(e + 10), length = tail.readUInt32LE(e + 12), start = tail.readUInt32LE(e + 16);
    if ((count === 0xFFFF || length === BIG || start === BIG) && tailAt + e >= 20) {
      const pointer = await read(tailAt + e - 20, 20);
      if (pointer.readUInt32LE(0) === 0x07064B50) {
        const full = await read(Number(pointer.readBigUInt64LE(8)), 56);
        if (full.readUInt32LE(0) !== 0x06064B50) throw sorry(DAMAGED);
        [count, length, start] = [32, 40, 48].map(n => Number(full.readBigUInt64LE(n)));
      }
    }
    if (length > 1e9) throw sorry(DAMAGED);
    const list = await read(start, length), entries = new Map();
    for (let at = 0, n = 0; n < count; n++) {
      if (at + 46 > list.length || list.readUInt32LE(at) !== 0x02014B50) throw sorry(DAMAGED);
      const [nameLength, extraLength, commentLength] = [28, 30, 32].map(x => list.readUInt16LE(at + x)), after = at + 46 + nameLength, next = after + extraLength + commentLength;
      if (next > list.length) throw sorry(DAMAGED);
      const entry = { flags: list.readUInt16LE(at + 8), method: list.readUInt16LE(at + 10), time: list.readUInt16LE(at + 12), date: list.readUInt16LE(at + 14), crc: list.readUInt32LE(at + 16),
        packed: list.readUInt32LE(at + 20), size: list.readUInt32LE(at + 24), at: list.readUInt32LE(at + 42), name: list.toString('utf8', at + 46, after) };
      for (let x = after; x + 4 <= after + extraLength; x += 4 + list.readUInt16LE(x + 2)) {
        if (list.readUInt16LE(x) !== 1) continue;
        let y = x + 4;
        for (const k of ['size', 'packed', 'at']) if (entry[k] === BIG) { if (y + 8 > after + extraLength) throw sorry(DAMAGED); entry[k] = Number(list.readBigUInt64LE(y)); y += 8; }
      }
      if (!entry.name.endsWith('/')) entries.set(entry.name, entry);
      at = next;
    }
    /** What is in an entry, a piece at a time. It never gives more than the entry says it holds. */
    const pieces = async function* (entry) {
      if (entry.flags & 1) throw sorry('This backup is protected with a password, so FamilyTree can\'t open it.');
      if (entry.method !== 0 && entry.method !== 8) throw sorry('This backup is compressed in a way FamilyTree can\'t read.');
      const head = await read(entry.at, 30);
      if (head.readUInt32LE(0) !== 0x04034B50) throw sorry(DAMAGED);
      const from = entry.at + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
      if (from + entry.packed > size) throw sorry(DAMAGED);
      const raw = async function* () { for (let n = 0; n < entry.packed; n += PIECE) yield await read(from + n, Math.min(PIECE, entry.packed - n)); };
      let crc = 0, got = 0;
      const check = (piece) => { got += piece.length; if (got > entry.size) throw sorry(DAMAGED); crc = zlib.crc32(piece, crc); return piece; };
      if (entry.method) {
        const grow = zlib.createInflateRaw();
        const feed = (async () => { try { for await (const piece of raw()) if (!grow.write(piece)) await once(grow, 'drain'); grow.end(); } catch (err) { grow.destroy(err); } })();
        try { for await (const piece of grow) yield check(piece); } catch (err) { throw /^Z_/.test(err.code || '') ? sorry(DAMAGED) : err; } finally { grow.destroy(); await feed; }
      } else for await (const piece of raw()) yield check(piece);
      if (got !== entry.size || crc !== entry.crc) throw sorry(DAMAGED);
    };
    return { entries, pieces, close: () => h.close() };
  } catch (e) { await h.close(); throw e; }
}

/** A name Windows can use for a file in the folder: no "..", no drive, none of the characters or names it doesn't allow */
function safeName(name) {
  const parts = name.replace(/\\/g, '/').split('/').filter(x => x && x !== '.' && x !== '..').map(x => {
    const s = x.replace(/[<>:"|?*\x00-\x1F]/g, '_').replace(/[. ]+$/, '').slice(-150) || '_';
    return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s) ? '_' + s : s;
  });
  return parts.join('/') || '_';
}

/** Unpack a tree and its files into a new folder.
 * file: the .gdz; folder: a folder that isn't there yet; name: for the tree file, with no ending.
 * Returns { path: the tree file, files: how many came with it, missing: [names the tree uses that aren't in it, or can't be used] }.
 * If anything goes wrong, the new folder is taken away again. */
async function unpack(file, folder, name, how = {}) {
  const zip = await openZip(file);
  try {
    const tree = zip.entries.get(TREE) || [...zip.entries.values()].find(e => e.name.toLowerCase() === TREE);
    if (!tree) throw sorry('There is no family tree in this file.');
    if (tree.size > 5e8) throw sorry(DAMAGED);
    const bytes = [];
    for await (const piece of zip.pieces(tree)) bytes.push(piece);
    // Only what the tree uses, and only kinds of file it can show or open: never a program
    const wanted = new Map(), missing = new Set(), taken = new Set([(name + '.ged').toLowerCase()]);
    const text = changeFiles(decodeText(Buffer.concat(bytes)).text, (fp) => {
      if (!isLocal(fp)) return null;
      const entry = !/^file:/i.test(fp) && (zip.entries.get(decoded(fp)) || zip.entries.get(fp));
      if (!entry || !MediaFiles.formFor(entry.name)) { missing.add(MediaFiles.toPath(fp, '')); return null; }
      if (!wanted.has(entry)) wanted.set(entry, freeName(safeName(entry.name), taken));
      return encode(wanted.get(entry));
    });
    if (!/^\uFEFF?0 HEAD\b/.test(text)) throw sorry('There is no family tree in this file.');

    fs.mkdirSync(folder); // fails if it is there already, so nothing of the person's own can be replaced or taken away
    try {
      let done = 0;
      for (const [entry, to] of wanted) {
        const dest = path.join(folder, ...to.split('/'));
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        const out = await fs.promises.open(dest, 'wx');
        try {
          for await (const piece of zip.pieces(entry)) {
            if (how.cancelled && how.cancelled()) throw stopped();
            for (let n = 0; n < piece.length;) n += (await out.write(piece, n)).bytesWritten;
            done += piece.length;
            if (how.onBytes) how.onBytes(done);
          }
        } finally { await out.close(); }
        const { date, time } = entry, when = new Date((date >> 9) + 1980, (date >> 5 & 15) - 1, date & 31, time >> 11, time >> 5 & 63, (time & 31) * 2);
        if (date && !isNaN(when)) await fs.promises.utimes(dest, when, when).catch(() => {});
      }
      const main = path.join(folder, name + '.ged');
      fs.writeFileSync(main, text, { flag: 'wx' });
      return { path: main, files: wanted.size, missing: [...missing] };
    } catch (e) {
      fs.rmSync(folder, { recursive: true, force: true });
      throw plainWords(e, folder);
    }
  } finally { await zip.close(); }
}

/** How large everything in it is once unpacked */
async function unpackedSize(file) {
  const zip = await openZip(file);
  try { return [...zip.entries.values()].reduce((n, e) => n + e.size, 0); } finally { await zip.close(); }
}

module.exports = { plan, pack, unpack, unpackedSize, openZip, writeZip, changeFiles, safeName };
