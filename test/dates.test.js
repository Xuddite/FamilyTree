const test = require('node:test');
const assert = require('node:assert');
const D = require('../src/js/dates.js');

test('normalises common date forms', () => {
  assert.strictEqual(D.normalize('2 JAN 1956'), '2 JAN 1956');
  assert.strictEqual(D.normalize('2 January 1956'), '2 JAN 1956');
  assert.strictEqual(D.normalize('Jan 2, 1956'), '2 JAN 1956');
  assert.strictEqual(D.normalize('1956-01-02'), '2 JAN 1956');
  assert.strictEqual(D.normalize('about 1850'), 'ABT 1850');
  assert.strictEqual(D.normalize('c1850'), 'ABT 1850');
  assert.strictEqual(D.normalize('before Mar 1900'), 'BEF MAR 1900');
  assert.strictEqual(D.normalize('between 1850 and 1860'), 'BET 1850 AND 1860');
  assert.strictEqual(D.normalize('14 MAY'), '14 MAY');
  assert.strictEqual(D.normalize('NOT MARRIED'), 'NOT MARRIED');
  assert.strictEqual(D.normalize(''), '');
});

test('dual (Old Style/New Style) dates', () => {
  assert.strictEqual(D.normalize('21 MAR 1692/1693'), '21 MAR 1692/93');
  assert.strictEqual(D.normalize('21/21 MAR 1692/1693'), '21 MAR 1692/93'); // AQ export quirk
  assert.strictEqual(D.normalize('1699/00'), '1699/00');
  assert.strictEqual(D.year('16 JAN 1694/1695'), 1695);
  assert.strictEqual(D.normalize('1904/1920'), 'BET 1904 AND 1920'); // not consecutive = range
});

test('sorting is chronological with blanks and text last', () => {
  const list = ['1850', 'ABT 1849', '', '3 MAR 1850', 'BEF 1850', 'AFT 1850', 'NOT MARRIED', '1 JAN 1850', 'MAR 1850', '21 MAR 1692/93'];
  const sorted = list.slice().sort(D.compare);
  assert.deepStrictEqual(sorted, ['21 MAR 1692/93', 'ABT 1849', 'BEF 1850', '1850', '1 JAN 1850', 'MAR 1850', '3 MAR 1850', 'AFT 1850', '', 'NOT MARRIED']);
});

test('display and ages', () => {
  assert.strictEqual(D.display('2 JAN 1956'), '2 Jan 1956');
  assert.strictEqual(D.display('ABT 1850'), 'abt 1850');
  assert.deepStrictEqual(D.ageBetween('2 JAN 1956', '1 JAN 2000'), { years: 43, approx: false });
  assert.strictEqual(D.ageBetween('1850', '1900').approx, true);
  assert.strictEqual(D.ageBetween('', '1900'), null);
});

test('invalid day is flagged', () => {
  assert.strictEqual(D.parse('31 FEB 1900').valid, false);
  assert.strictEqual(D.parse('Mountainview Cemetery').kind, 'text');
});
