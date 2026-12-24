/* Where a place is: typed coordinates, and GEDCOM's MAP lines in the tree. */
const { test } = require('node:test');
const assert = require('node:assert');
const Position = require('../src/js/position.js');
const { Tree } = require('../src/js/model.js');
const { readTreeFile } = require('../src/js/gedcom7.js');

const close = (text, lat, lon) => { const p = Position.parse(text); assert.ok(p && Math.abs(p.lat - lat) < 1e-4 && Math.abs(p.lon - lon) < 1e-4, text + ': ' + JSON.stringify(p)); };

test('coordinates are read the ways people write them', () => {
  for (const text of ['53.83, -1.95', '53.83 -1.95', '53.83,-1.95', 'N53.83 W1.95', '53.83N, 1.95W', '53.83° N 1.95° W', 'W1.95 N53.83', '53.83; −1.95', '53°49\'48"N 1°57\'0"W', '53°49′48″N, 1°57′W', 'N 53 49 48 W 1 57', '53.83n1.95w']) close(text, 53.83, -1.95);
  close('-42, 147', -42, 147); close('S42 E147', -42, 147); close('0, 0', 0, 0); close('90, 180', 90, 180);
});

test('a decimal comma is not taken for degrees and minutes', () => {
  for (const text of ['53,45 N, 1,25 W', '53,45N 1,25W', 'N53,45 W1,25', '53° 27,0\' N 1° 15,0\' W']) close(text, 53.45, -1.25);
  close('53,49,48N 1,57,0W', 53.83, -1.95); // but these are degrees, minutes and seconds
  close('53,49.8N 1,57.0W', 53.83, -1.95); // and these degrees and minutes, as photos have them
  assert.deepStrictEqual(Position.read(['0 MAP', '1 LATI N53,45', '1 LONG W1,25']), { lat: 53.45, lon: -1.25 });
  assert.deepStrictEqual(Position.read(['0 MAP', '1 LATI S-33.8', '1 LONG E151.2']), { lat: -33.8, lon: 151.2 });
});

test('what isn\'t a position is refused', () => {
  for (const text of ['', 'Elmsworth', '53.83', '91, 0', '0, 181', '53.83, W', 'N53 N1', 'E53 W1', 'N-53 W1', '53N 1', '53°70\'N 1°W', '1, 2, 3', 'N53N W1', '53..8, 1']) assert.strictEqual(Position.parse(text), null, text);
});

test('MAP lines are read and written, and the rest is kept', () => {
  assert.deepStrictEqual(Position.read(['0 FORM City, County', '0 MAP', '1 LATI N50.5', '1 LONG W1.25']), { lat: 50.5, lon: -1.25 });
  assert.deepStrictEqual(Position.read(['0 MAP', '1 LATI 50.5', '1 LONG -1.25']), { lat: 50.5, lon: -1.25 }); // some programs leave the letters out
  assert.deepStrictEqual(Position.read(['0 MAP', '1 LATI N50°30\'', '1 LONG W1°15\'']), { lat: 50.5, lon: -1.25 });
  for (const bad of [undefined, [], ['0 MAP'], ['0 MAP', '1 LATI N50.5'], ['0 MAP', '1 LATI N95', '1 LONG E1'], ['0 MAP', '1 LATI E5', '1 LONG E1'], ['0 NOTE x', '1 LATI N5', '1 LONG E1']]) assert.strictEqual(Position.read(bad), null);
  assert.deepStrictEqual(Position.write(['0 MAP', '1 LATI N1', '1 LONG E1', '0 FORM City'], { lat: -42.123456, lon: 147 }), ['0 FORM City', '0 MAP', '1 LATI S42.12346', '1 LONG E147']);
  assert.deepStrictEqual([Position.write(['0 MAP', '1 LATI N1', '1 LONG E1'], null), Position.write(['0 FORM City'], null)], [undefined, ['0 FORM City']]);
  assert.deepStrictEqual(Position.write(null, { lat: 0.0000001, lon: -0.0000001 }), ['0 MAP', '1 LATI N0', '1 LONG W0']);
});

test('a position is saved for every event at a place, with one step to undo', () => {
  const text = ['0 HEAD', '1 GEDC', '2 VERS 7.0', '0 @I1@ INDI', '1 NAME Ann /Example/', '1 BIRT', '2 PLAC Elmsworth, Northshire', '3 MAP', '4 LATI N50.5', '4 LONG W1.25', '3 FORM Town, County', '1 DEAT', '2 PLAC Elmsworth, Northshire',
    '0 @I2@ INDI', '1 NAME Bob /Example/', '1 BIRT', '2 PLAC Saltmere', '0 @F1@ FAM', '1 HUSB @I2@', '1 WIFE @I1@', '1 MARR', '2 PLAC Elmsworth, Northshire', '0 TRLR'].join('\n');
  const t = new Tree(readTreeFile(text).data), place = 'Elmsworth, Northshire', p = { lat: 50.5, lon: -1.25 };
  assert.deepStrictEqual([t.placePositions().get(place), t.placePosition(place), t.placePosition('Saltmere')], [{ at: [{ ...p, uses: 1 }], without: 2 }, p, null]);
  const before = JSON.stringify(t.data);
  assert.strictEqual(t.setPlacePositions([[place, p], ['Saltmere', { lat: 1, lon: 2 }]]), 3);
  assert.deepStrictEqual([t.placePositions().get(place), t.placePosition('Saltmere')], [{ at: [{ ...p, uses: 3 }], without: 0 }, { lat: 1, lon: 2 }]);
  assert.strictEqual(t.setPlacePositions([[place, p]]), 0);
  // Renaming a place without one to a place that has one gives it that position
  t.renamePlaces([place], 'Elmsworth, Northshire, Fictland');
  assert.deepStrictEqual(t.placePosition('Elmsworth, Northshire, Fictland'), p);
  t.undo(); t.undo();
  assert.strictEqual(JSON.stringify(t.data.people), JSON.stringify(JSON.parse(before).people));
  // Different positions at one place: there is no one answer until one is chosen
  t.person('I1').events.find(e => e.type === 'DEAT').placeExtra = Position.write(null, { lat: 51, lon: 0 });
  assert.deepStrictEqual([t.placePosition(place), t.placePositions().get(place).at.length], [null, 2]);
  assert.strictEqual(t.setPlacePositions([[place, null]]), 2);
  assert.deepStrictEqual([t.placePositions().get(place), t.person('I1').events.find(e => e.type === 'BIRT').placeExtra], [{ at: [], without: 3 }, ['0 FORM Town, County']]);
});
