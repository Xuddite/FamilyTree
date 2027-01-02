/* mapfile.js — reads the outline map that comes with the program (src/data/map.bin, unpacked), made by tools/make-map-data.js
 * from Natural Earth (public domain), and the detailed one (detail.bin), made by tools/make-map-detail.js from OpenStreetMap
 * (© OpenStreetMap contributors, ODbL). Nothing here draws them.
 *
 * Neighbours share their border: it is there once, as a line, and each shape is a list of the lines around it.
 * The outline map: a line of JSON ({ layers: [{ name, sizes, shapes }] }), then the lines and shapes of each layer, as numbers.
 *
 * The detailed map is cut in 64 by 64 blocks, numbered from the north-west, row by row. The file: a line of JSON ({ blocks: [[number, size]] },
 * without those that are only sea), then each block, packed by itself. A block: a line of JSON (the road numbers in it), then lists of
 * lines, as numbers: land, water, borders of countries, regions and counties, motorways, trunk roads and primary roads. After each of the
 * three lists of roads comes the road number of each line. */
(function (root) {
  'use strict';

  /** bytes: a Uint8Array. Returns { countries, provinces, lakes, rivers }, each { lines, shapes }.
   * lines: Float32Array of longitude, latitude, longitude, latitude… in degrees.
   * shapes: [{ name, code, at: [longitude, latitude] for its name, box: [west, south, east, north], rings }], where a ring is a list of
   * lines by number; ~number means that line backwards. */
  function read(bytes) {
    const end = bytes.indexOf(10), about = JSON.parse(new TextDecoder().decode(bytes.subarray(0, end)));
    let at = end + 1;
    const raw = () => { let v = 0, unit = 1, b; do { b = bytes[at++]; v += (b & 127) * unit; unit *= 128; } while (b > 127); return v; };
    const number = () => { const v = raw(); return v & 1 ? -(v + 1) / 2 : v / 2; };
    const map = {};
    for (const layer of about.layers) {
      const lines = Array.from({ length: raw() }, () => {
        const line = new Float32Array(raw() * 2);
        for (let i = 0, x = 0, y = 0; i < line.length; i += 2) { line[i] = (x += number()) / 1000; line[i + 1] = (y += number()) / 1000; }
        return line;
      });
      const shapes = layer.shapes.map(([name, code, lon, lat]) => {
        const rings = Array.from({ length: raw() }, () => Array.from({ length: raw() }, number)), box = [180, 90, -180, -90];
        for (const n of rings.flat()) {
          const line = lines[n < 0 ? ~n : n];
          for (let i = 0; i < line.length; i += 2) {
            box[0] = Math.min(box[0], line[i]); box[1] = Math.min(box[1], line[i + 1]);
            box[2] = Math.max(box[2], line[i]); box[3] = Math.max(box[3], line[i + 1]);
          }
        }
        return { name, code, at: [lon, lat], box, rings };
      });
      map[layer.name] = { lines, shapes };
    }
    return map;
  }

  const BLOCKS = 64, SIZE = 16384; // blocks across the world, and steps across a block
  /** Where each block is in the detailed map: Map of number => [start, end] */
  function blocksIn(bytes) {
    const end = bytes.indexOf(10), out = new Map();
    let at = end + 1;
    for (const [id, size] of JSON.parse(new TextDecoder().decode(bytes.subarray(0, end))).blocks) out.set(id, [at, at += size]);
    return out;
  }
  /** One block, unpacked: { land, water, borders: [3 lists], roads: [3 lists] }. A list is of { at, box, ref }, with at as x, y, x, y…
   * in the world as a square from 0 to 1 both ways (Mercator's projection), and ref the number of a road, such as "A1". */
  function block(bytes, id) {
    const end = bytes.indexOf(10), refs = JSON.parse(new TextDecoder().decode(bytes.subarray(0, end))), x0 = id % BLOCKS, y0 = Math.floor(id / BLOCKS);
    let p = end + 1;
    const raw = () => { let v = 0, unit = 1, b; do { b = bytes[p++]; v += (b & 127) * unit; unit *= 128; } while (b > 127); return v; };
    const number = () => { const v = raw(); return v & 1 ? -(v + 1) / 2 : v / 2; };
    const list = (roads) => {
      let x = 0, y = 0;
      const out = Array.from({ length: raw() }, () => {
        const at = new Float64Array(raw() * 2), box = [Infinity, Infinity, -Infinity, -Infinity];
        for (let i = 0; i < at.length; i += 2) {
          const a = at[i] = ((x += number()) / SIZE + x0) / BLOCKS, b = at[i + 1] = ((y += number()) / SIZE + y0) / BLOCKS;
          if (a < box[0]) box[0] = a; if (b < box[1]) box[1] = b; if (a > box[2]) box[2] = a; if (b > box[3]) box[3] = b;
        }
        return { at, box, ref: '' };
      });
      if (roads) for (const l of out) l.ref = refs[raw()];
      return out;
    };
    return { land: list(), water: list(), borders: [list(), list(), list()], roads: [list(true), list(true), list(true)] };
  }

  const api = { read, blocksIn, block, BLOCKS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.FT = root.FT || {}; root.FT.MapFile = api; }
})(typeof window !== 'undefined' ? window : globalThis);
