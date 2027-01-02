/* make-map-data.js — makes the files in src/data from freely available data. It is only needed to bring that data up to date:
 * the files it makes are kept with the program, which never downloads anything.
 *
 * 1. Download these into one folder, and leave them zipped:
 *    from https://download.geonames.org/export/dump/ (CC BY 4.0): allCountries.zip, admin1CodesASCII.txt, admin2Codes.txt, countryInfo.txt
 *    from https://naciscdn.org/naturalearth/10m/ (public domain): cultural/ne_10m_admin_0_countries.zip,
 *    cultural/ne_10m_admin_1_states_provinces.zip, physical/ne_10m_lakes.zip, physical/ne_10m_rivers_lake_centerlines.zip
 * 2. Run: npm run map-data -- "that folder"   (add "map" or "places" to make only one of them)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { promisify } = require('util');
const { fold, toBytes } = require('../src/places.js');

const OUT = path.join(__dirname, '..', 'src', 'data');
const brotli = promisify(zlib.brotliCompress), C = zlib.constants;
const pack = (buf) => brotli(buf, { params: { [C.BROTLI_PARAM_QUALITY]: 11, [C.BROTLI_PARAM_LGWIN]: 24, [C.BROTLI_PARAM_SIZE_HINT]: buf.length } });
const mb = (n) => (n / 1048576).toFixed(1) + ' MB';

// ---------- reading zip files ----------
/** Where one file is in a zip: { start, end, packed } */
function inZip(zip, name) {
  const fd = fs.openSync(zip, 'r');
  try {
    const size = fs.fstatSync(fd).size, tail = Buffer.alloc(Math.min(size, 65557));
    fs.readSync(fd, tail, 0, tail.length, size - tail.length);
    const end = tail.lastIndexOf('PK\x05\x06', undefined, 'latin1');
    if (end < 0) throw new Error('Not a zip file: ' + zip);
    const list = Buffer.alloc(tail.readUInt32LE(end + 12));
    fs.readSync(fd, list, 0, list.length, tail.readUInt32LE(end + 16));
    for (let p = 0; p < list.length;) {
      const n = list.readUInt16LE(p + 28), own = list.toString('utf8', p + 46, p + 46 + n);
      if (own === name) {
        const head = Buffer.alloc(30), at = list.readUInt32LE(p + 42);
        fs.readSync(fd, head, 0, 30, at);
        const start = at + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
        return { start, end: start + list.readUInt32LE(p + 20) - 1, packed: list.readUInt16LE(p + 10) === 8 };
      }
      p += 46 + n + list.readUInt16LE(p + 30) + list.readUInt16LE(p + 32);
    }
  } finally { fs.closeSync(fd); }
  throw new Error(name + ' is not in ' + zip);
}
function unzip(zip, name) {
  const { start, end, packed } = inZip(zip, name), raw = fs.createReadStream(zip, { start, end, highWaterMark: 1 << 20 });
  return packed ? raw.on('error', (e) => { throw e; }).pipe(zlib.createInflateRaw({ chunkSize: 1 << 20 })) : raw;
}
async function whole(zip, name) { const all = []; for await (const c of unzip(zip, name)) all.push(c); return Buffer.concat(all); }

// ---------- places ----------
const SETTLEMENT = { PPLX: 'x', PPLH: 'h', PPLQ: 'h', PPLW: 'h', PPLCH: 'h' };
const SPOT = { ISL: 'i', ISLS: 'i', RGN: 'r', LCTY: 'l', FRM: 'f', FRMS: 'f', EST: 'f', MN: 'm', CH: 'c', CMTY: 'c' };
function kindOf(cls, code) {
  if (cls === 'P') return SETTLEMENT[code] || 's';
  if (cls !== 'A') return SPOT[code];
  if (/^(ADM.H|RGNH|PCLH)$/.test(code)) return 'o';
  return /^PCL/.test(code) ? 'n' : code === 'ADM1' ? '1' : code === 'ADM2' ? '2' : 'd';
}
const LATIN = /^[\p{Script=Latin}\p{M}'’‘ .()-]+$/u;
/** The other names worth having: in Latin letters, not a code like "YTO", and different once accents and so on are gone */
function otherNames(name, others) {
  const out = [], seen = new Set([fold(name)]);
  for (const n of others ? others.split(',') : []) {
    if (n.length < 2 || !LATIN.test(n) || /^[A-Z]{2,4}$/.test(n)) continue;
    const f = fold(n);
    if (f && !seen.has(f)) { seen.add(f); out.push(n); }
  }
  return out;
}

async function makePlaces(from) {
  const rows = (f) => fs.readFileSync(path.join(from, f), 'utf8').split(/\r?\n/).filter(l => l && l[0] !== '#').map(l => l.split('\t'));
  const named = new Map([...rows('admin1CodesASCII.txt'), ...rows('admin2Codes.txt')].map(r => [r[0], r[1]]));
  const countryName = new Map(rows('countryInfo.txt').map(r => [r[0], r[4]]));
  const by = new Map(), towns = [], countries = new Map(), states = new Map();
  let rest = '', count = 0;
  const line = (l) => {
    const r = l.split('\t', 15), kind = r[6] && kindOf(r[6], r[7]);
    if (!kind || !r[8]) return;
    const cc = r[8], region = [cc, ...(r[10] && r[10] !== '00' ? r[11] ? [r[10], r[11]] : [r[10]] : [])].join('.'), people = +r[14] || 0;
    const name = r[1].replace(/[|\n]/g, ' ').trim(), p = { names: [name, ...otherNames(name, r[3])], lat: +r[4], lon: +r[5], region, kind, size: Math.min(255, Math.round(Math.log2(people + 1) * 8)) };
    if (!fold(name)) return;
    if (!by.has(cc)) by.set(cc, []);
    by.get(cc).push(p);
    count++;
    if (kind === 's' && (people >= 15000 || r[7] === 'PPLC')) towns.push(p);
    if (kind === 'n' && countryName.has(cc) && (!countries.has(cc) || p.size > countries.get(cc).size)) countries.set(cc, p);
    if (kind === '1') states.set(cc + '.' + r[10], p);
  };
  const text = new TextDecoder();
  for await (const c of unzip(path.join(from, 'allCountries.zip'), 'allCountries.txt')) {
    const lines = (rest + text.decode(c, { stream: true })).split('\n');
    rest = lines.pop();
    lines.forEach(line);
  }
  if (rest) line(rest);
  console.log(count + ' places in ' + by.size + ' countries');

  const dir = path.join(OUT, 'places'), regionName = (code) => named.get(code) || '';
  fs.mkdirSync(dir, { recursive: true });
  let total = 0;
  const write = async (name, buf) => { const small = await pack(buf); fs.writeFileSync(path.join(dir, name + '.bin'), small); total += small.length; };
  // Several at once, the largest first
  const jobs = [...by].sort((a, b) => b[1].length - a[1].length).map(([cc, list]) => () => write(cc, toBytes(list, regionName)));
  jobs.push(() => write('towns', toBytes(towns, regionName)));
  const about = (code, name, p) => [code, name, +p.lat.toFixed(3), +p.lon.toFixed(3), p.names.filter(n => n.length > 3 && n !== name)];
  jobs.push(() => write('world', Buffer.from(JSON.stringify({ countries: [...countries].map(([cc, p]) => about(cc, countryName.get(cc), p)), states: [...states].map(([code, p]) => about(code, named.get(code) || p.names[0], p)) }))));
  await Promise.all(Array.from({ length: 4 }, async () => { while (jobs.length) await jobs.shift()(); }));
  console.log('places: ' + mb(total));
}

// ---------- the map ----------
const DETAIL = 5;     // thousandths of a degree a border may be moved by, to leave points out: about half a kilometre
const SMALLEST = 10;  // islands and lakes smaller than this are left out, unless they are all there is of a country

/** The shapes in a .shp file: for each, its rings or lines, as [longitude, latitude] in thousandths of a degree */
function shapes(b) {
  const out = [];
  for (let p = 100; p < b.length; p += 8 + b.readInt32BE(p + 4) * 2) {
    const q = p + 8, rings = [];
    if ([3, 5].includes(b.readInt32LE(q) % 10)) {
      const n = b.readInt32LE(q + 36), points = b.readInt32LE(q + 40), at = q + 44 + 4 * n;
      for (let i = 0; i < n; i++) {
        const ring = [];
        for (let j = b.readInt32LE(q + 44 + 4 * i), end = i + 1 < n ? b.readInt32LE(q + 48 + 4 * i) : points; j < end; j++) {
          const x = Math.round(b.readDoubleLE(at + 16 * j) * 1000), y = Math.round(b.readDoubleLE(at + 16 * j + 8) * 1000), l = ring[ring.length - 1];
          if (!l || l[0] !== x || l[1] !== y) ring.push([x, y]);
        }
        rings.push(ring);
      }
    }
    out.push(rings);
  }
  return out;
}
/** The table that goes with them (.dbf): for each shape, the columns asked for. A column that isn't there is an error. */
function table(b, columns) {
  const count = b.readUInt32LE(4), head = b.readUInt16LE(8), wide = b.readUInt16LE(10), at = {};
  for (let p = 32, x = 1; b[p] !== 13; p += 32) { at[b.toString('latin1', p, p + 11).replace(/\0.*/s, '').toLowerCase()] = [x, b[p + 16]]; x += b[p + 16]; }
  for (const c of columns) if (!at[c]) throw new Error('No column ' + c);
  return Array.from({ length: count }, (_, i) => columns.map(c => { const s = head + i * wide + at[c][0]; return b.toString('utf8', s, s + at[c][1]).replace(/\0/g, '').trim(); }));
}
/** Leave out the points of a line that hardly change it (Douglas and Peucker's way) */
function simpler(line) {
  const keep = new Uint8Array(line.length), todo = [[0, line.length - 1]];
  keep[0] = keep[line.length - 1] = 1;
  while (todo.length) {
    const [i, j] = todo.pop(), [ax, ay] = line[i], dx = line[j][0] - ax, dy = line[j][1] - ay, long = dx * dx + dy * dy;
    let most = 0, at = -1;
    for (let k = i + 1; k < j; k++) {
      const u = long ? Math.max(0, Math.min(1, ((line[k][0] - ax) * dx + (line[k][1] - ay) * dy) / long)) : 0, off = (line[k][0] - ax - u * dx) ** 2 + (line[k][1] - ay - u * dy) ** 2;
      if (off > most) { most = off; at = k; }
    }
    if (most > DETAIL * DETAIL) { keep[at] = 1; todo.push([i, at], [at, j]); }
  }
  return line.filter((_, i) => keep[i]);
}
/** One layer of the map as numbers (see mapfile.js). closed: shapes with an inside, not lines. */
function layer(list, closed, numbers) {
  const id = (p) => p[0] * 1e6 + p[1], beside = new Map(), ends = new Set(), lines = [], known = new Map();
  if (closed) for (const rings of list) for (const r of rings) if (r.length > 1 && id(r[0]) === id(r[r.length - 1])) r.pop();
  const big = (r) => { const x = r.map(p => p[0]), y = r.map(p => p[1]), span = (v) => v.reduce((a, b) => Math.max(a, b)) - v.reduce((a, b) => Math.min(a, b)); return Math.max(span(x), span(y)) >= SMALLEST; };
  list = list.map(rings => { const ok = rings.filter(r => r.length >= (closed ? 3 : 2)), large = closed ? ok.filter(big) : ok; return large.length ? large : ok.slice(0, 1); });
  // A border is cut where its neighbours change, so that both sides have the same lines
  if (closed) for (const rings of list) for (const r of rings) r.forEach((p, i) => {
    const a = id(r[(i + r.length - 1) % r.length]), b = id(r[(i + 1) % r.length]), pair = a < b ? a + '/' + b : b + '/' + a, k = id(p);
    if (!beside.has(k)) beside.set(k, pair); else if (beside.get(k) !== pair) ends.add(k);
  });
  const add = (line) => {
    const a = id(line[0]), z = id(line[line.length - 1]), back = a > z || (a === z && id(line[1]) > id(line[line.length - 2]));
    if (back) line = line.slice().reverse();
    const key = [id(line[0]), id(line[1]), id(line[line.length - 1]), line.length].join();
    if (!known.has(key)) { known.set(key, lines.length); lines.push(simpler(line)); }
    return back ? ~known.get(key) : known.get(key);
  };
  const refs = list.map(rings => rings.map(r => {
    if (!closed) return [add(r)];
    const cuts = r.map((p, i) => (ends.has(id(p)) ? i : -1)).filter(i => i >= 0);
    if (!cuts.length) cuts.push(r.reduce((m, p, i) => (id(p) < id(r[m]) ? i : m), 0));
    return cuts.map((s, n) => { const e = cuts[(n + 1) % cuts.length], line = [r[s]]; let i = s; do { i = (i + 1) % r.length; line.push(r[i]); } while (i !== e); return add(line); });
  }));
  const raw = (v) => { for (; v > 127; v = Math.floor(v / 128)) numbers.push(v % 128 + 128); numbers.push(v); }, number = (v) => raw(v < 0 ? -2 * v - 1 : 2 * v);
  raw(lines.length);
  for (const l of lines) { let x = 0, y = 0; raw(l.length); for (const p of l) { number(p[0] - x); number(p[1] - y); [x, y] = p; } }
  for (const rings of refs) { raw(rings.length); for (const r of rings) { raw(r.length); r.forEach(number); } }
}
async function makeMap(from) {
  const layers = [], numbers = [];
  for (const [name, file, closed, columns] of [
    ['countries', 'ne_10m_admin_0_countries', true, ['name', 'iso_a2_eh', 'label_x', 'label_y']],
    ['provinces', 'ne_10m_admin_1_states_provinces', true, ['name', 'iso_a2', 'longitude', 'latitude']],
    ['lakes', 'ne_10m_lakes', true, ['name']], ['rivers', 'ne_10m_rivers_lake_centerlines', false, ['name']]]) {
    const zip = path.join(from, file + '.zip'), list = shapes(await whole(zip, file + '.shp'));
    const about = table(await whole(zip, file + '.dbf'), columns).map(([n, code, x, y]) => [n, /^[A-Z]{2}$/.test(code || '') ? code : '', +(+x || 0).toFixed(3), +(+y || 0).toFixed(3)]);
    if (about.length !== list.length) throw new Error(file + ': ' + list.length + ' shapes but ' + about.length + ' names');
    layer(list, closed, numbers);
    layers.push({ name, shapes: about });
  }
  const small = await pack(Buffer.concat([Buffer.from(JSON.stringify({ layers }) + '\n'), Buffer.from(numbers)]));
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'map.bin'), small);
  console.log('map: ' + mb(small.length));
}

if (require.main === module) (async () => {
  const [from, only] = process.argv.slice(2);
  if (!from) throw new Error('Say which folder the downloaded files are in');
  if (only !== 'places') await makeMap(from);
  if (only !== 'map') await makePlaces(from);
})().catch(e => { console.error(e.message); process.exitCode = 1; });
module.exports = { whole, pack, mb, OUT };
