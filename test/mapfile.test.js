/* The outline map that comes with the program (src/data/map.bin): read, and right about where things are. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { read } = require('../src/js/mapfile.js');

const map = read(zlib.brotliDecompressSync(fs.readFileSync(path.join(__dirname, '../src/data/map.bin'))));

/** Which shapes of a layer a point is in */
function around(layer, lon, lat) {
  return layer.shapes.filter(({ box, rings }) => {
    if (lon < box[0] || lon > box[2] || lat < box[1] || lat > box[3]) return false;
    let inside = false;
    for (const ring of rings) for (const n of ring) {
      const line = layer.lines[n < 0 ? ~n : n];
      for (let i = 2; i < line.length; i += 2) {
        const [x1, y1, x2, y2] = [line[i - 2], line[i - 1], line[i], line[i + 1]];
        if ((y1 > lat) !== (y2 > lat) && lon < (x2 - x1) * (lat - y1) / (y2 - y1) + x1) inside = !inside;
      }
    }
    return inside;
  }).map(s => s.name);
}

test('the map has its layers, and knows which country and province a town is in', () => {
  assert.deepStrictEqual(Object.keys(map), ['countries', 'provinces', 'lakes', 'rivers']);
  assert.ok(map.countries.shapes.length > 240 && map.provinces.shapes.length > 4000 && map.lakes.shapes.length > 1000 && map.rivers.shapes.length > 1000);
  for (const [lon, lat, country, province] of [[-79.4, 43.7, 'Canada', 'Ontario'], [-1.08, 53.96, 'United Kingdom', 'York'], [2.35, 48.86, 'France', 'Paris'], [144.96, -37.8, 'Australia', 'Victoria'], [-99.13, 19.43, 'Mexico', null], [139.7, 35.7, 'Japan', 'Tokyo'], [178, -17.8, 'Fiji', null]]) {
    assert.deepStrictEqual(around(map.countries, lon, lat), [country]);
    const found = around(map.provinces, lon, lat);
    assert.strictEqual(found.length, 1, country);
    if (province) assert.deepStrictEqual(found, [province]);
  }
  assert.deepStrictEqual(around(map.countries, -30, 45), []); // the Atlantic
  assert.deepStrictEqual(around(map.lakes, -87, 44), ['Lake Michigan']);
});

test('every shape on the map is closed, and neighbours share their border', () => {
  for (const name of ['countries', 'provinces', 'lakes']) {
    const { lines, shapes } = map[name];
    for (const s of shapes) for (const ring of s.rings) {
      const ends = ring.map(n => { const l = lines[n < 0 ? ~n : n], e = [[l[0], l[1]], [l[l.length - 2], l[l.length - 1]]]; return n < 0 ? e.reverse() : e; });
      ends.forEach((e, i) => assert.deepStrictEqual(e[1], ends[(i + 1) % ends.length][0], name + ': ' + s.name));
    }
  }
  const lines = (code) => new Set(map.countries.shapes.find(s => s.code === code).rings.flat().map(n => (n < 0 ? ~n : n)));
  const [france, spain, japan] = ['FR', 'ES', 'JP'].map(lines), both = (a, b) => [...a].filter(n => b.has(n)).length;
  assert.ok(both(france, spain) > 0);
  assert.strictEqual(both(france, japan), 0);
});

test('names on the map are at a place inside the shape, for nearly all countries', () => {
  const off = map.countries.shapes.filter(s => !around(map.countries, ...s.at).includes(s.name));
  assert.ok(off.length < 15, off.map(s => s.name).join(', '));
});
