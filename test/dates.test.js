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
  for (const [from, to] of [['7/07 MAR 1737/1738', '7 MAR 1737/38'], ['07/7 MAR 1737/1738', '7 MAR 1737/38'], ['5/05 FEB 1742/1743', '5 FEB 1742/43'],
    ['7/17 MAR 1737', '7/17 MAR 1737'], ['17/7 MAR 1737', '17/7 MAR 1737'], ['5/05/1959', '5/05/1959']]) assert.strictEqual(D.normalize(from), to); // the last three could mean something else
  // saved as text by an earlier version: understood when the tree is opened again
  assert.deepStrictEqual(D.fromGed7('', '7/07 MAR 1737/1738'), { date: '7 MAR 1737/38', phrase: '' });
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

test('two numbers with a slash are an Old Style pair only when they are a year apart', () => {
  for (const [date, year] of [['1699/00', 1700], ['1700/01', 1701], ['1752/53', 1753], ['5 MAR 1709/10', 1710], ['ABT 1904/05', 1905]]) {
    assert.deepStrictEqual([D.normalize(date), D.year(date)], [date, year]);
  }
  assert.strictEqual(D.year('1850/1850'), 1850);
  for (const date of ['5/1990', '7/91', '12/2001', 'ABT 5/1850', '5/5', '5/6', '1850/05', '1850/60', '1914/18', '1923/7', '1850/1849', '5 MAR 1850/05']) {
    assert.deepStrictEqual([D.normalize(date), D.year(date), D.sortKey(date)], [date, null, null], date);
    assert.deepStrictEqual(D.toGed7(date), { date: '', phrase: date });
    assert.deepStrictEqual(D.fromGed7('', date), { date, phrase: '' });
  }
  assert.strictEqual(D.normalize('5/5 may 1850'), '5 MAY 1850');
});

test('a month and a year typed in numbers', () => {
  for (const order of ['ask', 'dmy', 'mdy']) {
    for (const [typed, date] of [['5/1990', 'MAY 1990'], ['05/1990', 'MAY 1990'], ['12/2001', 'DEC 2001'], ['abt 11/1850', 'ABT NOV 1850'], ['c. 5/1990', 'ABT MAY 1990'], ['between 5/1990 and 7/1991', 'BET MAY 1990 AND JUL 1991'],
      ['from 1850 to 5/1851', 'FROM 1850 TO MAY 1851'], ['13/1990', '13/1990'], ['0/1990', '0/1990'], ['October 5/1990', 'October 5/1990'], ['1990/05', '1990/05'], ['bet 5 and 7/1990', 'bet 5 and 7/1990'], ['1699/00', '1699/00']]) {
      assert.deepStrictEqual(D.read(typed, order), { date, ask: null }, typed);
    }
  }
});

test('days of one month: the first number is a day, not a year', () => {
  assert.strictEqual(D.normalize('bet 5 and 10 May 1850'), 'BET 5 MAY 1850 AND 10 MAY 1850');
  assert.strictEqual(D.normalize('FROM 5 TO 10 MAY 1850'), 'FROM 5 MAY 1850 TO 10 MAY 1850');
  assert.strictEqual(D.normalize('BET 5 AND 10 MAY'), 'BET 5 MAY AND 10 MAY');
  assert.strictEqual(D.year('BET 5 AND 10 MAY 1850'), 1850);
  assert.deepStrictEqual([D.normalize('BET 30 AND 2 MAY 1850'), D.year('BET 30 AND 2 MAY 1850')], ['BET 30 AND 2 MAY 1850', null]); // the 30th of which month?
  assert.strictEqual(D.normalize('BET 850 AND 10 MAY 860'), 'BET 850 AND 10 MAY 860');
});

test('"before" and "after" in front of two years are not lost', () => {
  for (const date of ['before 1850-1860', 'AFT 1914/1918']) assert.deepStrictEqual([D.normalize(date), D.year(date)], [date, null]);
  assert.strictEqual(D.normalize('1850-1860'), 'BET 1850 AND 1860');
  assert.strictEqual(D.normalize('abt 1850-1860'), 'BET 1850 AND 1860');
});

test('GEDCOM 7: a range with one Old Style year keeps the other year', () => {
  for (const [stored, date] of [['BET 1700/01 AND 1705', 'BET 1701 AND 1705'], ['BET 11 FEB 1680/81 AND 5 MAY 1685', 'BET 11 FEB 1681 AND 5 MAY 1685'], ['BET 1675 AND 2 MAR 1680/81', 'BET 1675 AND 2 MAR 1681'],
    ['FROM 1699/00 TO 1712', 'FROM 1700 TO 1712'], ['FROM 1712 TO 1720/21', 'FROM 1712 TO 1721'], ['BET 1700/01 AND 1704/05', 'BET 1701 AND 1705']]) {
    assert.deepStrictEqual(D.toGed7(stored), { date, phrase: stored });
    assert.ok(D.isGed7Date(date));
    assert.deepStrictEqual(D.fromGed7(date, stored), { date: stored, phrase: '' });
  }
});

test('GEDCOM 7: dates that older versions wrote wrongly are put right from their wording', () => {
  for (const [date, phrase] of [['BET 1701 AND ', 'BET 1700/01 AND 1705'], ['BET 11 FEB 1681 AND 5 MAY', 'BET 11 FEB 1680/81 AND 5 MAY 1685'], ['BET  AND 2 MAR 1681', 'BET 1675 AND 2 MAR 1680/81'], ['FROM  TO 1721', 'FROM 1712 TO 1720/21'],
    ['1905', '1850/05'], ['5 MAR 1905', '5 MAR 1850/05'], ['1927', '1923/27'], ['91', '7/91'], ['1', '12/1']]) {
    assert.deepStrictEqual(D.fromGed7(date, phrase), { date: phrase, phrase: '' }, phrase);
  }
  // Anyone else's date and wording are both kept
  for (const [date, phrase] of [['1991', '7/1991'], ['1920', '1904/1920'], ['1850', '1850/1849'], ['1905', '1850/06'], ['5 MAR 1900', 'the 5th, 1900/1'], ['ABOUT 1900', '5 MAR 1900']]) {
    assert.deepStrictEqual(D.fromGed7(date, phrase), { date: D.normalize(date), phrase });
  }
});

test('a date that can only be written in words is not lost when it also has its original wording', () => {
  for (const [r, date] of [[D.from551('INT 1914/18 (the war)'), '1914/18 (the war)'], [D.from551('INT 5/5/1959 (a Tuesday)'), '5/5/1959 (a Tuesday)'], [D.from551('INT 14 MAY (Whitsun)'), '14 MAY (Whitsun)'], [D.fromGed7('BET 1701 AND', 'about 1701'), 'BET 1701 AND (about 1701)']]) {
    assert.deepStrictEqual(r, { date, phrase: '' });
    assert.deepStrictEqual(D.toGed7(date), { date: '', phrase: date });
    assert.deepStrictEqual(D.fromGed7('', date), r);
    assert.deepStrictEqual(D.from551(D.to551(date)), r);
  }
  for (const s of ['INT 1760 (about sixty)', 'INT @#DHEBREW@ 5 TSH 5600 (new year)', 'INT 1700/01 (winter)']) assert.ok(D.from551(s).phrase, s);
  // Not the year 30, for another program
  assert.deepStrictEqual(D.toGed7('bet 30 and 2 May 1850'), { date: '', phrase: 'bet 30 and 2 May 1850' });
});

test('GEDCOM 7: the usual calendar may be named', () => {
  assert.deepStrictEqual(D.fromGed7('GREGORIAN 5 MAR 1900', ''), { date: '5 MAR 1900', phrase: '' });
  assert.deepStrictEqual(D.fromGed7('BET GREGORIAN 1900 AND GREGORIAN MAR 1901', ''), { date: 'BET 1900 AND MAR 1901', phrase: '' });
  assert.deepStrictEqual(D.fromGed7('GREGORIAN 11 FEB 1681', '11 FEB 1680/81'), { date: '11 FEB 1680/81', phrase: '' });
  assert.deepStrictEqual(D.fromGed7('GREGORIAN 1900', 'GREGORIAN calendar'), { date: '1900', phrase: 'GREGORIAN calendar' });
  assert.strictEqual(D.fromGed7('5 MAY 1700 in GREGORIAN calendar', '').date, '5 MAY 1700 in GREGORIAN calendar'); // not a valid date: its words stay
  assert.strictEqual(D.fromGed7('JULIAN 5 MAR 1700', '').date, 'JULIAN 5 MAR 1700');
});

test('the day something was changed is the day it was here', () => {
  const zone = process.env.TZ;
  try {
    process.env.TZ = 'America/Vancouver';
    assert.strictEqual(new Date('2026-07-11T04:15:00Z').getDate(), 10, 'the time zone can be set');
    assert.strictEqual(D.localDay('2026-07-11T04:15:00Z'), '2026-07-10');
    assert.strictEqual(D.localDay('2026-07-11T20:15:00.123Z'), '2026-07-11');
    assert.strictEqual(D.localDay('2026-07-11T00:00:00Z'), '2026-07-11'); // from a file with a date and no time
    assert.deepStrictEqual([D.localDay('2026-07-11T04:15:00'), D.localDay('2026-07-11T00:00:00')], ['2026-07-11', '2026-07-11']); // from a file that doesn't say which time zone
    assert.deepStrictEqual([D.localDay(''), D.localDay(undefined)], ['', '']);
    assert.deepStrictEqual(['2026-07-11T04:15:00Z', '2026-07-11T04:15:00', '2026-07-11T00:00:00Z', ''].map(D.localTime), ['2026-07-10T21:15:00', '2026-07-11T04:15:00', '2026-07-11T00:00:00', '']);
  } finally { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; }
});
