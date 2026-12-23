const test = require('node:test');
const assert = require('node:assert');
const D = require('../src/js/dates.js');
const Settings = require('../src/js/settings.js');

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

const FORMATS = Settings.LIST.dateFormat.values;

test('every way of showing dates', () => {
  assert.deepStrictEqual(FORMATS.map(f => D.display('10 JAN 1959', f)),
    ['10 Jan 1959', 'Jan 10, 1959', '10 January 1959', 'January 10, 1959', '10 JAN 1959', 'JAN 10, 1959', '10 JANUARY 1959', 'JANUARY 10, 1959']);
  for (const [date, shown] of [['ABT JAN 1959', 'abt January 1959'], ['1959', '1959'], ['10 JAN', 'January 10'], ['BET 3 MAR 1850 AND 9 APR 1851', 'bet March 3, 1850 and April 9, 1851'],
    ['11 FEB 1680/81', 'February 11, 1680/81'], ['44 BCE', '44 BCE'], ['JULIAN 5 MAR 1700', 'March 5, 1700 (Julian)'], ['Unknown, perhaps in may', 'Unknown, perhaps in may'], ['', '']]) {
    assert.strictEqual(D.display(date, 'mdy-long'), shown);
  }
  D.setFormat('mdy');
  assert.strictEqual(D.display('10 JAN 1959'), 'Jan 10, 1959');
  D.setFormat('dmy');
  assert.strictEqual(D.display('10 JAN 1959'), '10 Jan 1959');
});

test('a date shown in any of the ways reads back as the same date, whichever way round numbers are typed', () => {
  const dates = ['10 JAN 1959', 'JAN 1959', '1959', '27 AUG', 'ABT 3 MAY 1850', 'BEF MAR 1900', 'AFT 5 OCT 1959', 'EST 1777', 'CAL 12 JUN 1803', 'BET 3 MAR 1850 AND 9 APR 1851', 'BET MAR 1850 AND APR 1851',
    'BET 1850 AND 1860', 'FROM 3 MAR 1810 TO 5 APR 1812', 'FROM 3 MAR 1811', 'TO 4 MAY 1812', '11 FEB 1680/81', '12 MAY 800', '29 FEB 1804', '31 FEB 1801', 'Unknown, perhaps spring', ''];
  for (const f of FORMATS) for (const order of ['ask', 'dmy', 'mdy']) for (const date of dates) {
    assert.deepStrictEqual(D.read(D.display(date, f), order), { date, ask: null }, [f, order, D.display(date, f)].join(' | '));
  }
});

test('dates typed in numbers', () => {
  const both = { date: '5/10/1959', ask: ['5 OCT 1959', '10 MAY 1959'] };
  assert.deepStrictEqual(D.read('5/10/1959'), both);
  assert.deepStrictEqual(D.read(' 5/10/1959 ', 'ask'), both);
  assert.strictEqual(D.read('5/10/1959', 'dmy').date, '5 OCT 1959');
  assert.strictEqual(D.read('5/10/1959', 'mdy').date, '10 MAY 1959');
  assert.deepStrictEqual(D.read('abt 5-10-1959').ask, ['ABT 5 OCT 1959', 'ABT 10 MAY 1959']);
  for (const order of ['ask', 'dmy', 'mdy']) {
    for (const [typed, date] of [['25/12/1959', '25 DEC 1959'], ['12/25/1959', '25 DEC 1959'], ['25.12.1959', '25 DEC 1959'], ['5/5/1959', '5 MAY 1959'], ['1959-10-05', '5 OCT 1959'],
      ['Oct 5, 1959', '5 OCT 1959'], ['October 5th 1959', '5 OCT 1959'], ['5 october 1959', '5 OCT 1959'], ['between 1850 and 1860', 'BET 1850 AND 1860'],
      ['13/13/1959', '13/13/1959'], ['0/5/1959', '0/5/1959'], ['5/10', '5/10'], ['5/10/59', '5/10/59']]) assert.deepStrictEqual(D.read(typed, order), { date, ask: null }, typed);
  }
});

test('a date in numbers that is already in a tree is left as it is', () => {
  for (const date of ['5/10/1959', '5/5/1959', '25/12/1959']) {
    D.setTyped('mdy');
    assert.deepStrictEqual([D.normalize(date), D.display(date, 'mdy-long'), D.parse(date).kind], [date, date, 'text']);
    D.setTyped('ask');
  }
});
