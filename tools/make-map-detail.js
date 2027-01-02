/* make-map-detail.js — makes src/data/detail.bin: the accurate coast, lakes, borders and main roads that the map shows from close by.
 * Only needed to bring that data up to date, as with make-map-data.js. All of it is from OpenStreetMap (© OpenStreetMap contributors,
 * Open Database Licence, openstreetmap.org/copyright), so the file made here is under that licence too.
 *
 * 1. Put these into one folder:
 *    simplified-land-polygons-complete-3857.zip from https://osmdata.openstreetmap.de/data/land-polygons.html (leave it zipped)
 *    roads.pmtiles, made with the pmtiles program from https://docs.protomaps.com/basemaps/downloads (about 550 MB):
 *    pmtiles extract https://build.protomaps.com/20270101.pmtiles roads.pmtiles --minzoom=8 --maxzoom=8   (the date of a recent day)
 * 2. Run: npm run map-detail -- "that folder"
 *
 * Places on the map are whole numbers here: the world is a square of 2^20 by 2^20 (38 m each at the equator, 22 m in England), as in
 * the tiles of zoom 8. It is cut in 64 by 64 blocks. How one is written is described in src/js/mapfile.js.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { whole, pack, mb, OUT } = require('./make-map-data.js');

const WORLD = 2 ** 20, BLOCKS = 64, SIZE = WORLD / BLOCKS, TILE = 4096, PER = SIZE / TILE;
const OFF = 70;     // metres a line may be moved by, to leave points out
const LAKE = 3000;  // metres across: smaller lakes and the islands in them are left out (there are millions, most of them in the north)
const RIVER = 700;  // and parts of rivers
const SLACK = 64;   // how far shapes go on past the edge of their block, so that their cut edges are never seen
const metres = (y) => 40075017 / WORLD / Math.cosh((0.5 - y / WORLD) * 2 * Math.PI); // one step at this height on the map

// ---------- reading ----------
function numbers(b, p, end = b.length) { const out = []; for (let v = 0, unit = 1; p < end; p++) { v += (b[p] & 127) * unit; if (b[p] > 127) unit *= 128; else { out.push(v); v = 0; unit = 1; } } return out; }
/** The fields of a protocol buffer: f(number, value) or f(number, start, end) */
function fields(b, p, end, f) {
  const raw = () => { let v = 0, unit = 1, x; do { x = b[p++]; v += (x & 127) * unit; unit *= 128; } while (x > 127); return v; };
  while (p < end) {
    const key = raw(), n = key >>> 3, type = key & 7;
    if (type === 0) f(n, raw()); else if (type === 2) { const l = raw(); f(n, p, p + l); p += l; } else p += type === 5 ? 4 : 8;
  }
}
/** What is wanted of a vector tile: wanted(layer, kind, detail) says which. f(that, ref, parts), with parts as lists of points. */
function readTile(b, wanted, f) {
  fields(b, 0, b.length, (n, p, end) => {
    if (n !== 3) return;
    const keys = [], values = [], features = [];
    let layer = '';
    fields(b, p, end, (n, s, e) => {
      if (n === 1) layer = b.toString('utf8', s, e); else if (n === 2) features.push([s, e]); else if (n === 3) keys.push(b.toString('utf8', s, e));
      else if (n === 4) fields(b, s, e, (m, x, y) => values.push(m === 1 ? b.toString('utf8', x, y) : x));
      else if (n === 5 && s !== TILE) throw new Error('Tiles of ' + s);
    });
    for (const [s, e] of features) {
      const about = {};
      let type = 0, shape = null;
      fields(b, s, e, (n, x, y) => { if (n === 2) { const t = numbers(b, x, y); for (let i = 0; i < t.length; i += 2) about[keys[t[i]]] = values[t[i + 1]]; } else if (n === 3) type = x; else if (n === 4) shape = [x, y]; });
      const what = shape && type > 1 && wanted(layer, about.kind, about.kind_detail);
      if (!what) continue;
      const g = numbers(b, ...shape), parts = [], step = (v) => (v & 1 ? -(v + 1) / 2 : v / 2);
      for (let i = 0, x = 0, y = 0; i < g.length;) {
        const does = g[i] & 7, count = g[i++] >>> 3;
        if (does !== 7) for (let k = 0; k < count; k++) { x += step(g[i++]); y += step(g[i++]); if (does === 1) parts.push([]); parts[parts.length - 1].push([x, y]); }
      }
      f(what, about.ref || '', parts);
    }
  });
}
/** The tiles of zoom 8 in a .pmtiles file (version 3): 'x/y' => [offset, length] */
function tilesIn(fd) {
  const read = (at, n) => { const b = Buffer.alloc(n); fs.readSync(fd, b, 0, n, at); return b; }, head = read(0, 127), big = (at) => Number(head.readBigUInt64LE(at));
  if (head.toString('latin1', 0, 7) !== 'PMTiles' || head[7] !== 3) throw new Error('Not a PMTiles file');
  const entries = (at, n) => {
    const v = numbers(zlib.gunzipSync(read(at, n)), 0, undefined), count = v[0], out = [];
    for (let i = 0, id = 0; i < count; i++) { id += v[1 + i]; const o = v[1 + 3 * count + i], last = out[i - 1]; out.push({ id, run: v[1 + count + i], n: v[1 + 2 * count + i], at: o ? o - 1 : last.at + last.n }); }
    return out;
  };
  const first = (4 ** 8 - 1) / 3, out = new Map();
  const walk = (at, n) => { for (const e of entries(at, n)) {
    if (!e.run) { walk(big(40) + e.at, e.n); continue; }
    for (let i = 0; i < e.run; i++) {
      let t = e.id + i - first, x = 0, y = 0;
      if (t < 0 || t >= 4 ** 8) continue;
      for (let s = 1; s < 256; s *= 2) { // along a Hilbert curve
        const rx = 1 & (t / 2), ry = 1 & (t ^ rx);
        if (!ry) { if (rx) { x = s - 1 - x; y = s - 1 - y; } [x, y] = [y, x]; }
        x += s * rx; y += s * ry; t = Math.floor(t / 4);
      }
      out.set(x + '/' + y, [big(56) + e.at, e.n]);
    }
  } };
  walk(big(8), big(16));
  return out;
}

// ---------- shapes ----------
/** The part of a ring on one side: axis 0 or 1, keep the points where sign * place >= sign * at */
function half(ring, axis, at, sign) {
  const out = [], inside = (p) => (p[axis] - at) * sign >= 0;
  ring.forEach((b, i) => {
    const a = ring[(i || ring.length) - 1];
    if (inside(a) !== inside(b)) { const u = (at - a[axis]) / (b[axis] - a[axis]), p = [0, 0]; p[axis] = at; p[1 - axis] = Math.round(a[1 - axis] + u * (b[1 - axis] - a[1 - axis])); out.push(p); }
    if (inside(b)) out.push(b);
  });
  return out;
}
/** The parts of a line inside a square from 0 to size */
function within(line, size) {
  const out = [];
  let now = null;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1], dx = line[i][0] - ax, dy = line[i][1] - ay;
    let from = 0, to = 1;
    for (const [d, room] of [[-dx, ax], [dx, size - ax], [-dy, ay], [dy, size - ay]]) { if (!d) { if (room < 0) to = -1; } else if (d < 0) from = Math.max(from, room / d); else to = Math.min(to, room / d); }
    if (from > to) { now = null; continue; }
    const at = (u) => [Math.round(ax + u * dx), Math.round(ay + u * dy)];
    if (!now || from > 0) out.push(now = [at(from)]);
    now.push(at(to));
    if (to < 1) now = null;
  }
  return out;
}
/** Leave out the points that hardly change a line (Douglas and Peucker's way) */
function simpler(line, off) {
  const keep = new Uint8Array(line.length), todo = [[0, line.length - 1]];
  keep[0] = keep[line.length - 1] = 1;
  while (todo.length) {
    const [i, j] = todo.pop(), [ax, ay] = line[i], dx = line[j][0] - ax, dy = line[j][1] - ay, long = dx * dx + dy * dy;
    let most = off * off, at = -1;
    for (let k = i + 1; k < j; k++) {
      const u = long ? Math.max(0, Math.min(1, ((line[k][0] - ax) * dx + (line[k][1] - ay) * dy) / long)) : 0, d = (line[k][0] - ax - u * dx) ** 2 + (line[k][1] - ay - u * dy) ** 2;
      if (d > most) { most = d; at = k; }
    }
    if (at > 0) { keep[at] = 1; todo.push([i, at], [at, j]); }
  }
  return line.filter((p, i) => keep[i]);
}
/** Lines that meet end to end become one */
function joined(lines) {
  const ends = new Map(), key = (p) => p[0] * 65536 + p[1], all = new Set(lines);
  const note = (l) => { for (const p of [l[0], l[l.length - 1]]) { const k = key(p); if (!ends.has(k)) ends.set(k, new Set()); ends.get(k).add(l); } };
  const drop = (l) => { all.delete(l); for (const p of [l[0], l[l.length - 1]]) ends.get(key(p)).delete(l); };
  lines.forEach(note);
  for (const start of lines) {
    if (!all.has(start)) continue;
    for (let l = start, more = true; more;) {
      more = false;
      for (const last of [true, false]) {
        const p = last ? l[l.length - 1] : l[0], next = [...ends.get(key(p))].find(x => x !== l);
        if (!next) continue;
        drop(l); drop(next);
        const a = last ? l : l.slice().reverse(), b = key(next[0]) === key(p) ? next : next.slice().reverse();
        l = a.concat(b.slice(1));
        all.add(l); note(l);
        more = true;
        break;
      }
    }
  }
  return [...all];
}
const extent = (r) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const [x, y] of r) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } return Math.max(c - a, d - b); };

/** Land by block: 'x/y' => rings */
async function land(zip) {
  const name = 'simplified-land-polygons-complete-3857/simplified_land_polygons.shp', b = await whole(zip, name), out = new Map(), AROUND = 2 * 20037508.342789244;
  let points = 0;
  for (let p = 100; p < b.length; p += 8 + b.readInt32BE(p + 4) * 2) {
    const q = p + 8, n = b.readInt32LE(q + 36), count = b.readInt32LE(q + 40), at = q + 44 + 4 * n;
    for (let i = 0; i < n; i++) {
      let ring = [];
      for (let j = b.readInt32LE(q + 44 + 4 * i), end = i + 1 < n ? b.readInt32LE(q + 48 + 4 * i) : count; j < end; j++) ring.push([Math.round((b.readDoubleLE(at + 16 * j) / AROUND + 0.5) * WORLD), Math.round((0.5 - b.readDoubleLE(at + 16 * j + 8) / AROUND) * WORLD)]);
      ring = ring.filter((p, k) => !k || p[0] !== ring[k - 1][0] || p[1] !== ring[k - 1][1]);
      if (ring.length < 4) continue;
      points += ring.length;
      const span = (axis) => { let a = Infinity, z = -Infinity; for (const p of ring) { a = Math.min(a, p[axis]); z = Math.max(z, p[axis]); } return [Math.max(0, Math.floor((a - SLACK) / SIZE)), Math.min(BLOCKS - 1, Math.floor((z + SLACK) / SIZE))]; };
      const [x0, x1] = span(0), [y0, y1] = span(1);
      for (let x = x0; x <= x1; x++) {
        const column = half(half(ring, 0, x * SIZE - SLACK, 1), 0, (x + 1) * SIZE + SLACK, -1);
        if (column.length > 2) for (let y = y0; y <= y1; y++) {
          const part = half(half(column, 1, y * SIZE - SLACK, 1), 1, (y + 1) * SIZE + SLACK, -1);
          if (part.length < 3) continue;
          if (!out.has(x + '/' + y)) out.set(x + '/' + y, []);
          out.get(x + '/' + y).push(part.map(p => [p[0] - x * SIZE, p[1] - y * SIZE]));
        }
      }
    }
  }
  console.log('land: ' + points + ' points');
  return out;
}

// ---------- writing ----------
const ROADS = ['motorway', 'trunk', 'primary'], BORDERS = ['country', 'region', 'county'], WATER = new Set(['water', 'lake', 'riverbank', 'canal', 'basin', 'dock', 'stream', 'other']);
const wanted = (layer, kind, detail) => (layer === 'roads' ? ROADS.includes(detail) && 'r' + ROADS.indexOf(detail) : layer === 'boundaries' ? BORDERS.includes(kind) && 'b' + BORDERS.indexOf(kind) : layer === 'water' && WATER.has(kind) && (/^(river|canal)/.test(detail || kind) ? 'river' : 'lake'));

async function make(from) {
  const shores = await land(path.join(from, 'simplified-land-polygons-complete-3857.zip'));
  const fd = fs.openSync(path.join(from, 'roads.pmtiles')), tiles = tilesIn(fd), sizes = {}, jobs = [], index = [];
  for (let id = 0; id < BLOCKS * BLOCKS; id++) jobs.push(id);
  console.log('tiles: ' + tiles.size);
  const block = async (id) => {
    const bx = id % BLOCKS, by = Math.floor(id / BLOCKS), step = metres((by + 0.5) * SIZE), off = OFF / step, water = [], lines = new Map();
    for (let ty = 0; ty < PER; ty++) for (let tx = 0; tx < PER; tx++) {
      const at = tiles.get((bx * PER + tx) + '/' + (by * PER + ty));
      if (!at) continue;
      const b = Buffer.alloc(at[1]), moved = (p) => [p[0] + tx * TILE, p[1] + ty * TILE];
      fs.readSync(fd, b, 0, at[1], at[0]);
      readTile(zlib.gunzipSync(b), wanted, (what, ref, parts) => {
        if (what === 'lake' || what === 'river') { for (const r of parts) if (extent(r) * step >= (what === 'lake' ? LAKE : RIVER)) water.push(r.map(moved)); return; }
        const key = what + '|' + (what[0] === 'r' ? ref : '');
        if (!lines.has(key)) lines.set(key, []);
        for (const l of parts) for (const part of within(l, TILE)) if (part.length > 1) lines.get(key).push(part.map(moved));
      });
    }
    const out = [], refs = [''], count = {};
    const raw = (v) => { for (; v > 127; v = Math.floor(v / 128)) out.push(v % 128 + 128); out.push(v); }, number = (v) => raw(v < 0 ? -2 * v - 1 : 2 * v);
    const list = (name, paths) => {
      const was = out.length;
      raw(paths.length);
      let x = 0, y = 0;
      for (const p of paths) { raw(p.length); for (const q of p) { number(q[0] - x); number(q[1] - y); [x, y] = q; } }
      count[name] = out.length - was;
    };
    const shore = shores.get(bx + '/' + by) || [], ponds = water.map(r => simpler(r, off * 2)).filter(r => r.length > 2);
    list('land', shore.map(r => { const s = simpler(r, off); return s.length > 2 ? s : r; }));
    list('water', ponds);
    for (const [letter, kinds] of [['b', BORDERS], ['r', ROADS]]) kinds.forEach((kind, i) => {
      const all = [];
      for (const [key, parts] of lines) if (key.startsWith(letter + i + '|')) for (const l of joined(parts)) { const s = simpler(l, kind === 'county' ? off * 1.5 : off); if (extent(s) * step > OFF) all.push([key.slice(3), s]); }
      list(kind, all.map(x => x[1]));
      if (letter === 'r') for (const [ref] of all) { if (ref && !refs.includes(ref)) refs.push(ref); raw(refs.indexOf(ref)); }
    });
    if (out.length === 8) return null; // open sea
    for (const k in count) sizes[k] = (sizes[k] || 0) + count[k];
    return [id, await pack(Buffer.concat([Buffer.from(JSON.stringify(refs) + '\n'), Buffer.from(out)]))];
  };
  await Promise.all(Array.from({ length: 8 }, async () => { while (jobs.length) { const r = await block(jobs.shift()); if (r) index.push(r); } }));
  index.sort((a, b) => a[0] - b[0]);
  const file = Buffer.concat([Buffer.from(JSON.stringify({ about: '© OpenStreetMap contributors, ODbL', blocks: index.map(([id, b]) => [id, b.length]) }) + '\n'), ...index.map(x => x[1])]);
  fs.writeFileSync(path.join(OUT, 'detail.bin'), file);
  console.log('detail: ' + index.length + ' blocks, ' + mb(file.length) + '. Before packing: ' + Object.entries(sizes).map(([k, n]) => k + ' ' + mb(n)).join(', '));
}
make(process.argv[2]).catch(e => { console.error(e); process.exitCode = 1; });
