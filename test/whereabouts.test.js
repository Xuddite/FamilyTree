/* Who was where: which events count, where they are on the map, and points that overlap. */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { Tree } = require('../src/js/model.js');
const { readTreeFile } = require('../src/js/gedcom7.js');
const W = require('../src/js/whereabouts.js');

const t = new Tree(readTreeFile(fs.readFileSync(path.join(__dirname, 'test-tree.ged'), 'utf8')).data);

test('everyone: every event with a place is there once, with both partners of a marriage', () => {
  const all = W.everyone(t), usage = t.placeUsage();
  assert.ok(all.length > 300);
  for (const [place, uses] of usage) assert.ok(all.filter(v => v.place === place).length <= uses, place);
  const fam = Object.values(t.data.families).find(f => f.husband && f.wife && f.events.some(e => e.type === 'MARR' && e.place)), wed = fam.events.find(e => e.type === 'MARR' && e.place);
  assert.deepStrictEqual(all.filter(v => v.event === wed).map(v => v.ids), [[fam.husband, fam.wife]]);
});

test('one life: in order, numbered, with the marriages', () => {
  const fam = Object.values(t.data.families).find(f => f.husband && f.wife && f.events.some(e => e.type === 'MARR' && e.place) && t.person(f.husband).events.some(e => e.type === 'BIRT' && e.place)), life = W.life(t, fam.husband);
  assert.deepStrictEqual(life.map(v => v.n), life.map((v, i) => i + 1));
  assert.ok(life[0].event.type === 'BIRT' && life.some(v => v.event.type === 'MARR' && v.ids.includes(fam.wife)));
  const before = JSON.stringify(t.data);
  W.everyone(t); W.life(t, fam.husband);
  assert.strictEqual(JSON.stringify(t.data), before);
});

const v = (place, ids, own) => ({ place, ids, event: { type: 'BIRT', place }, own: own || null });
const saved = new Map([['Saved', { at: [{ lat: 1, lon: 1, uses: 2 }, { lat: 9, lon: 9, uses: 1 }], without: 1 }]]);
const found = (p) => ({ Exact: { sure: 'exact', at: { lat: 2, lon: 2 } }, Town: { sure: 'in', at: { lat: 2, lon: 2 } }, Area: { sure: 'near', at: { lat: 3, lon: 3 } }, Nowhere: { sure: 'none', at: null } })[p];

test('a saved position comes before the place list, and the event\'s own comes first', () => {
  assert.deepStrictEqual(W.where(v('Saved', ['I1'], { lat: 5, lon: 5 }), saved, found), { lat: 5, lon: 5, sure: 'saved' });
  assert.deepStrictEqual(W.where(v('Saved', ['I1']), saved, found), { lat: 1, lon: 1, sure: 'saved' });
  assert.deepStrictEqual(W.where(v('Town', ['I1']), saved, found), { lat: 2, lon: 2, sure: 'in' });
  assert.deepStrictEqual([W.where(v('Nowhere', ['I1']), saved, found), W.where(v('Not asked yet', ['I1']), saved, found)], [null, null]);
});

test('places at one point are one spot, and uncertain ones can be left out', () => {
  const list = [v('Exact', ['I1']), v('Town', ['I1', 'I2']), v('Area', ['I3']), v('Nowhere', ['I4'])];
  const all = W.spots(list, saved, found, true);
  assert.deepStrictEqual(all.spots.map(s => [s.key, s.certain, [...s.places], [...s.people]]), [['2, 2', true, ['Exact', 'Town'], ['I1', 'I2']], ['3, 3', false, ['Area'], ['I3']]]);
  assert.deepStrictEqual(all.missing.map(x => x.place), ['Nowhere']);
  const sure = W.spots(list, saved, found, false);
  assert.deepStrictEqual([sure.spots.map(s => [...s.places]), sure.missing.map(x => x.place)], [[['Exact']], ['Town', 'Area', 'Nowhere']]);
});

test('spots that overlap are drawn together, and nobody is counted twice', () => {
  const s = (key, x, ...people) => ({ key, x, people: new Set(people) }), list = [s('a', 0, 'I1'), s('b', 5, 'I1', 'I2'), s('c', 100, 'I3')];
  const g = W.groups(list, (o) => [o.x, 0], () => 8);
  assert.deepStrictEqual(g.map(o => [o.spots.map(x => x.key), o.people.size]), [[['b', 'a'], 2], [['c'], 1]]);
  assert.strictEqual(W.groups(list, (o) => [o.x * 10, 0], () => 8).length, 3); // apart when closer
  // No two circles touch, also when a circle grew because others joined it
  const many = Array.from({ length: 60 }, (_, i) => s('k' + i, (i * 37) % 400, ...Array.from({ length: 1 + i % 7 }, (_, j) => 'P' + i + j)));
  const all = W.groups(many, (o) => [o.x, 0], (o) => 4 + o.people.size);
  all.forEach((a, i) => all.slice(0, i).forEach(b => assert.ok(Math.abs(a.x - b.x) >= a.r + b.r)));
  assert.strictEqual(all.flatMap(o => o.spots).length, 60);
});

test('the numbers of events say exactly which ones', () => {
  assert.deepStrictEqual([[3], [2, 1], [4, 1, 2], [1, 2, 3, 7], [1, 3, 5, 7]].map(x => W.numbers(x)), ['3', '1, 2', '1, 2, 4', '1–3, 7', '1, 3, 5, 7']);
  assert.strictEqual(W.numbers([1, 3, 5, 7], 3), '1, 3, 5…');
});

test('only one type of event, or only some years', () => {
  const at = (date, type) => ({ place: 'P', ids: [], event: { type: type || 'RESI', date } });
  const list = [at('1850'), at('BET 1855 AND 1865'), at('BEF 1900'), at('FROM 1870'), at(''), at('5 MAY 1861', 'BIRT'), at('1862', 'EVEN')];
  list[6].event.kind = 'Arrival';
  const dates = (f) => { const r = W.only(list, f); return [r.visits.map(x => x.event.date), r.undated]; };
  assert.deepStrictEqual(dates({}), [list.map(x => x.event.date), 0]);
  assert.deepStrictEqual(dates({ type: 'Birth' }), [['5 MAY 1861'], 0]);
  assert.deepStrictEqual(dates({ type: 'Arrival' }), [['1862'], 0]);
  assert.deepStrictEqual(dates({ from: '1860', to: '1861' }), [['BET 1855 AND 1865', '5 MAY 1861'], 1]);
  assert.deepStrictEqual(dates({ from: '1866' }), [['BEF 1900', 'FROM 1870'], 1]);
  assert.deepStrictEqual(dates({ type: 'Residence', to: '1850' }), [['1850'], 1]);
});

test('who was at a place: everyone once, with all their events', () => {
  const list = [v('P', ['I1']), v('P', ['I2', 'I1']), v('P', [])];
  assert.deepStrictEqual(W.byPerson(list), [{ id: 'I1', visits: [list[0], list[1]] }, { id: 'I2', visits: [list[1]] }, { id: null, visits: [list[2]] }]);
});

test('only a short way over the date line leaves the map at one edge and comes back at the other', () => {
  assert.deepStrictEqual([[178, -172], [-172, 178], [138, -123], [-123, 138], [0, 138], [-3, 2]].map(x => W.overEdge(...x)), [true, true, false, false, false, false]);
});

test('a trip there and back is two trips, and the same one again is not drawn twice', () => {
  assert.deepStrictEqual(W.trips(['a', 'b', 'b', 'a', 'b', 'c']), [{ from: 'a', to: 'b', back: true }, { from: 'b', to: 'a', back: true }, { from: 'b', to: 'c', back: false }]);
  assert.deepStrictEqual(W.trips(['a']), []);
});
