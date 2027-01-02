/* The outline map that comes with the program (src/data/map.bin): read, and right about where things are. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { read, blocksIn, block, BLOCKS } = require('../src/js/mapfile.js');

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

const packed = fs.readFileSync(path.join(__dirname, '../src/data/detail.bin')), where = blocksIn(packed);
const at = (lon, lat) => [lon / 360 + 0.5, 0.5 - Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / (2 * Math.PI)];
/** The block a place is in, and where it is on the map */
function near(lon, lat) {
  const [x, y] = at(lon, lat), id = Math.floor(y * BLOCKS) * BLOCKS + Math.floor(x * BLOCKS);
  return { x, y, b: where.has(id) ? block(zlib.brotliDecompressSync(packed.subarray(...where.get(id))), id) : null, metre: 1 / (40075017 * Math.cos(lat * Math.PI / 180)) };
}
const inside = (list, x, y) => list.reduce((n, { at: p }) => { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > y) !== (p[j + 1] > y) && x < (p[j] - p[i]) * (y - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; return c ? !n : n; }, false);
/** How far the nearest of these lines is, in metres */
function away(list, { x, y, metre }) {
  let least = Infinity;
  for (const { at: p } of list) for (let i = 2; i < p.length; i += 2) {
    const dx = p[i] - p[i - 2], dy = p[i + 1] - p[i - 1], u = Math.max(0, Math.min(1, ((x - p[i - 2]) * dx + (y - p[i - 1]) * dy) / (dx * dx + dy * dy || 1)));
    least = Math.min(least, Math.hypot(p[i - 2] + u * dx - x, p[i - 1] + u * dy - y));
  }
  return least / metre;
}

test('the detailed map has land, sea, lakes and borders in the right places', () => {
  for (const [name, lon, lat, land] of [['Whitby', -0.63, 54.47, true], ['the sea off Whitby', -0.5, 54.56, false], ['Ryde, on the Isle of Wight', -1.17, 50.72, true], ['the Solent', -1.2, 50.76, false], ['Halifax, Nova Scotia', -63.6, 44.65, true], ['Sydney', 151.1, -33.87, true]]) {
    const p = near(lon, lat);
    assert.strictEqual(inside(p.b.land, p.x, p.y), land, name);
  }
  const lake = near(-79.0, 43.5), town = near(-80.25, 43.55); // Lake Ontario and Guelph
  assert.ok(lake.b.water.some(r => inside([r], lake.x, lake.y)) && !town.b.water.some(r => inside([r], town.x, town.y)));
  const border = near(7.5886, 47.5897); // the three countries' corner near Basel
  assert.ok(away(border.b.borders[0], border) < 1000);
  assert.strictEqual(near(-30, 45).b, null); // the Atlantic
});

test('main roads on the detailed map are where they are in the world, with their numbers', () => {
  for (const [ref, kind, lon, lat] of [['M25', 0, -0.2387, 51.6877], ['A1(M)', 0, -1.3900, 54.0950], ['401', 0, -79.3470, 43.7669]]) {
    const p = near(lon, lat), roads = p.b.roads[kind].filter(l => l.ref.split(';').includes(ref));
    assert.ok(roads.length, ref);
    assert.ok(away(roads, p) < 1500, ref + ' is ' + Math.round(away(roads, p)) + ' m away');
  }
});

test('names on the map are at a place inside the shape, for nearly all countries', () => {
  const off = map.countries.shapes.filter(s => !around(map.countries, ...s.at).includes(s.name));
  assert.ok(off.length < 15, off.map(s => s.name).join(', '));
});
