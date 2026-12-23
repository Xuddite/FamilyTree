const test = require('node:test');
const assert = require('node:assert');
const D = require('../src/js/dates.js');

test('normalises common date forms', () => {
  assert.strictEqual(D.normalize('17 SEP 1947'), '17 SEP 1947');
  assert.strictEqual(D.normalize('17 September 1947'), '17 SEP 1947');
  assert.strictEqual(D.normalize('Sep 17, 1947'), '17 SEP 1947');
  assert.strictEqual(D.normalize('1947-09-17'), '17 SEP 1947');
  assert.strictEqual(D.normalize('about 1850'), 'ABT 1850');
  assert.strictEqual(D.normalize('c1850'), 'ABT 1850');
  assert.strictEqual(D.normalize('before Mar 1900'), 'BEF MAR 1900');
  assert.strictEqual(D.normalize('between 1850 and 1860'), 'BET 1850 AND 1860');
  assert.strictEqual(D.normalize('14 MAY'), '14 MAY');
  assert.strictEqual(D.normalize('NOT MARRIED'), 'NOT MARRIED');
  assert.strictEqual(D.normalize(''), '');
});

test('dual (Old Style/New Style) dates', () => {
  assert.strictEqual(D.normalize('11 FEB 1680/1681'), '11 FEB 1680/81');
  assert.strictEqual(D.normalize('11/11 FEB 1680/1681'), '11 FEB 1680/81'); // some programs write it this way
  assert.strictEqual(D.normalize('1699/00'), '1699/00');
  assert.strictEqual(D.year('16 JAN 1694/1695'), 1695);
  assert.strictEqual(D.normalize('1904/1920'), 'BET 1904 AND 1920'); // not consecutive = range
});

test('sorting is chronological with blanks and text last', () => {
  const list = ['1850', 'ABT 1849', '', '3 MAR 1850', 'BEF 1850', 'AFT 1850', 'NOT MARRIED', '1 JAN 1850', 'MAR 1850', '11 FEB 1680/81'];
  const sorted = list.slice().sort(D.compare);
  assert.deepStrictEqual(sorted, ['11 FEB 1680/81', 'ABT 1849', 'BEF 1850', '1850', '1 JAN 1850', 'MAR 1850', '3 MAR 1850', 'AFT 1850', '', 'NOT MARRIED']);
});

test('display and ages', () => {
  assert.strictEqual(D.display('17 SEP 1947'), '17 Sep 1947');
  assert.strictEqual(D.display('ABT 1850'), 'abt 1850');
  assert.deepStrictEqual(D.ageBetween('17 SEP 1947', '16 SEP 1991'), { years: 43, approx: false });
  assert.strictEqual(D.ageBetween('1850', '1900').approx, true);
  assert.strictEqual(D.ageBetween('', '1900'), null);
});

test('invalid day is flagged', () => {
  assert.strictEqual(D.parse('31 FEB 1900').valid, false);
  assert.strictEqual(D.parse('Oakridge Cemetery').kind, 'text');
});
