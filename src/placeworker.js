/* placeworker.js — the place finder and the map, in a thread of their own: opening the list of a large country can take a second, and the
 * window shouldn't wait for it. main.js starts this when it is first needed, and ends it when it has not been used for a while.
 * A message is { id, what, args }; the answer is { id, result } or { id, error }. */
'use strict';
const { parentPort } = require('worker_threads');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { Places } = require('./places.js');
const Text = require('./placetext.js');

let places = null;
const DO = {
  /** Where places are (see find in places.js), in the same order */
  find: (names) => names.map(n => {
    const r = places.find(n);
    for (const p of [r.at, ...r.others]) if (p && p.kind !== 'n') p.countryName = (places.countries.get(p.country) || {}).name;
    return r;
  }),
  /** How this tree writes places, which the next two need. Opens the lists of the countries it uses most, so that they are ready. */
  style: (list) => { const st = Text.style(places, list); for (const cc of st.order.slice(0, 2)) places.list(cc); return st; },
  suggest: (typed, st, most) => Text.suggest(places, typed, st, most),
  /** The county check, for [[place, year], …], in the same order */
  check: (list, st) => list.map(([place, year]) => Text.check(places, place, year, st)),
  /** The largest settlements in part of the map: [name, lat, lon]. box: [west, south, east, north]; codes: the countries to look in, or none for the larger towns of the world */
  inside: (box, codes, most) => {
    const out = [];
    for (const l of (codes.length ? codes : ['towns']).map(c => places.list(c))) if (l) out.push(...l.inside(box, most));
    return out.sort((a, b) => b[3] - a[3]).slice(0, most).map(x => x.slice(0, 3));
  },
  map: () => zlib.brotliDecompressSync(fs.readFileSync(path.join(__dirname, 'data', 'map.bin'))),
};
parentPort.on('message', ({ id, what, args }) => {
  try {
    places = places || new Places(path.join(__dirname, 'data', 'places'));
    parentPort.postMessage({ id, result: DO[what](...args) });
  } catch (e) { parentPort.postMessage({ id, error: e.message }); }
});
