/* mapfile.js — reads the outline map that comes with the program (src/data/map.bin, unpacked), made by tools/make-map-data.js
 * from Natural Earth (public domain). Nothing here draws it.
 *
 * Neighbours share their border: it is there once, as a line, and each shape is a list of the lines around it.
 * The file: a line of JSON ({ layers: [{ name, sizes, shapes }] }), then the lines and shapes of each layer, as numbers. */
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

  const api = { read };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.FT = root.FT || {}; root.FT.MapFile = api; }
})(typeof window !== 'undefined' ? window : globalThis);
