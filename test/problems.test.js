/* Possible problems in a tree (src/js/problems.js). */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { Tree } = require('../src/js/model.js');
const { readTreeFile } = require('../src/js/gedcom7.js');
const Problems = require('../src/js/problems.js');
const Settings = require('../src/js/settings.js');
const Dates = require('../src/js/dates.js');

const TREE = new Tree(readTreeFile(fs.readFileSync(path.join(__dirname, 'test-tree.ged'), 'utf8')).data);
const look = (t, options) => Problems.finder(t, Object.assign(Settings.tidy({}), options));
const checks = (list) => list.map(x => x.check);

/** A family: { father, mother, child, wed }: events as { BIRT: '1900' }, wed as { MARR: '1920' }, and pedi for the child */
function family({ father, mother, child, wed, pedi, notMarried }) {
  const t = new Tree(), events = (x) => Object.entries(x || {}).map(([type, date]) => ({ type, date }));
  const add = (given, sex, x) => t.addPerson({ sex, names: [{ type: 'birth', given, surname: 'Example', prefix: '', suffix: '' }], events: events(x) });
  const f = add('Adam', 'M', father), m = add('Eve', 'F', mother), c = add('Carol', 'F', child), fam = t.addFamily(f, m);
  t.addChild(fam, c, pedi);
  t.updateFamily(fam, { events: events(wed), notMarried });
  return { t, f, m, c, fam, of: (id, options) => look(t, options).person(id).map(x => [x.check, x.text]) };
}

test('ages count birthdays', () => {
  const day = (s) => Dates.span(s)[0], years = (a, b) => Dates.wholeYears(day(a), day(b));
  assert.deepStrictEqual([years('1 JAN 1900', '31 DEC 1999'), years('1 JAN 1900', '1 JAN 2000'), years('29 FEB 1904', '28 FEB 1918'), years('29 FEB 1904', '1 MAR 1918'), years('5 MAY 1900', '4 MAY 1890')], [99, 100, 13, 14, -11]);
  assert.strictEqual(Dates.wholeYears(-Infinity, 5), Infinity);
  assert.deepStrictEqual([Dates.possible('ABT 1850')[0] < day('1846'), Dates.possible('1850'), Dates.possible('one day')], [true, Dates.span('1850'), null]);
});

test('the test tree has the problems it should', () => {
  const tagged = (tag) => TREE.people().find(p => (p.tags || []).includes('Test: ' + tag)).id, of = (tag) => look(TREE).person(tagged(tag)).map(x => x.text);
  assert.deepStrictEqual(of('died before birth (mistake in data)'), ['Death (1890) is before birth (1900)']);
  assert.deepStrictEqual(of('lived to 109'), ['Age at death is 109']);
  assert.deepStrictEqual(of('no name at all, unknown sex'), ['No sex entered', 'Given name is missing', 'Surname is missing']);
  for (const fine of ['born and died the same day', 'every event type', 'died, date and place unknown', 'places only, no dates', 'date "Unknown, perhaps spring"', 'date "44 BCE"']) assert.deepStrictEqual(of(fine), [], fine);
  // In the order of the checks, each with a key of its own; and looking changes nothing
  const before = JSON.stringify(TREE.data), all = look(TREE).all(), at = all.map(x => Problems.CHECKS.findIndex(c => c.key === x.check));
  assert.deepStrictEqual(at, at.slice().sort((a, b) => a - b));
  assert.strictEqual(new Set(all.map(x => x.key)).size, all.length);
  assert.strictEqual(JSON.stringify(TREE.data), before);
  assert.deepStrictEqual(look(TREE, Object.fromEntries(Problems.CHECKS.map(c => [c.key, false]))).all(), []);
});

test('events in an impossible order', () => {
  const of = (events) => { const y = family({ child: events }); return y.of(y.c).map(([, text]) => text); };
  assert.deepStrictEqual(of({ BIRT: '1900', CENS: '1899', DEAT: '1950', RESI: '1951', PROB: '1951', EVEN: '1960' }), ['Census (1899) is before birth (1900)', 'Residence (1951) is after death (1950)']);
  assert.deepStrictEqual(of({ BIRT: '1900', DEAT: '10 MAY 1950', BURI: '9 MAY 1950' }), ['Burial (9 May 1950) is before death (10 May 1950)']);
  assert.deepStrictEqual(of({ BIRT: '1900', DEAT: '1900', BURI: '1900', CHR: 'BEF 1901' }), []);
  assert.deepStrictEqual(of({ BIRT: 'ABT 1900', DEAT: '1896' }), []);
  assert.deepStrictEqual(of({ CHR: '1900', OCCU: '1890' }), [], 'christened late, perhaps');
  // Of a marriage: each person's own dates, and what belongs before and after it
  const x = family({ father: { BIRT: '1900', DEAT: '1930' }, mother: { BIRT: '1902' }, wed: { MARR: '1931', DIV: '1925', ENGA: '1932', CENS: '1940' } });
  assert.deepStrictEqual(x.of(x.f).map(([, text]) => text), ['Marriage (1931) is after death (1930)', 'Engagement (1932) is after death (1930)', 'Divorce (1925) is before marriage (1931)', 'Engagement (1932) is after marriage (1931)']);
  assert.deepStrictEqual(x.of(x.m), []);
  assert.deepStrictEqual(look(x.t).person(x.f)[0].about, [{ label: 'Wife', id: x.m }]);
});

test('a birth beside the parents\' lives', () => {
  const parents = { father: { BIRT: '1900', DEAT: '1 JAN 1930' }, mother: { BIRT: '1902', DEAT: '1 JAN 1930' }, wed: { MARR: '1925' } };
  const of = (birth, more, options) => { const x = family(Object.assign({}, parents, { child: { BIRT: birth } }, more)); return x.of(x.c, options).map(([check]) => check); };
  assert.deepStrictEqual(of('1927'), []);
  assert.deepStrictEqual(of('1924'), ['checkBeforeMarriage']);
  assert.deepStrictEqual(of('1924', { notMarried: true }), []);
  assert.deepStrictEqual(of('2 JAN 1930'), ['checkAfterMother']);
  assert.deepStrictEqual(of('1 OCT 1930'), ['checkAfterMother']);
  assert.deepStrictEqual(of('1 DEC 1930'), ['checkAfterFather', 'checkAfterMother']);
  assert.deepStrictEqual(of('1 DEC 1930', {}, { afterFatherMonths: 12 }), ['checkAfterMother']);
  assert.deepStrictEqual(of('1901', { wed: {} }), ['checkFatherAge', 'checkBeforeParent']);
  assert.deepStrictEqual(of('1912', { wed: {} }), ['checkFatherAge', 'checkMotherAge']);
  assert.deepStrictEqual(of('1915', { wed: {} }), ['checkMotherAge'], 'the father may be 14 or 15');
  assert.deepStrictEqual(of('1915', { wed: {} }, { motherAgeMin: 13 }), []);
  assert.deepStrictEqual(of('1915', { wed: {} }, { checkMotherAge: false }), []);
  assert.deepStrictEqual(of('ABT 1911', { wed: {} }), [], 'about: up to 5 years later');
  // Only a christening is known: born at any time before it
  assert.deepStrictEqual(of('1924', { child: { CHR: '1924' } }), ['checkBeforeMarriage']);
  assert.deepStrictEqual(of('', { child: { CHR: '1940' } }), []);
  // Not the birth parents
  for (const pedi of ['adopted', 'step', 'foster']) assert.deepStrictEqual(of('1890', { pedi }), [], pedi);
});

test('ages at marriage and death, and time to the burial', () => {
  const x = family({ father: { BIRT: '1 JUN 1900' }, mother: { BIRT: '1850' }, wed: { MARR: '31 MAY 1914' } });
  assert.deepStrictEqual(x.of(x.f), [['checkMarriageAge', 'Age at marriage (31 May 1914) is 13']]);
  assert.deepStrictEqual([x.of(x.m), x.of(x.m, { marriageAgeMax: 60 }).map(([, text]) => text)], [[], ['Age at marriage (31 May 1914) is 63 to 64']]);
  x.t.updateFamily(x.fam, { events: [{ type: 'MARR', date: '1 JUN 1914' }] });
  assert.deepStrictEqual(x.of(x.f), []);
  const of = (events, options) => { const y = family({ child: events }); return y.of(y.c, options); };
  assert.deepStrictEqual(of({ BIRT: '1 MAY 1900', DEAT: '1 MAY 2000' }), [['checkDeathAge', 'Age at death is 100']]);
  assert.deepStrictEqual([of({ BIRT: '1 MAY 1900', DEAT: '30 APR 2000' }), of({ BIRT: '1900', DEAT: '2000' })], [[], []]);
  assert.deepStrictEqual(of({ BIRT: '1800', BURI: '1950' }).map(([check]) => check), ['checkDeathAge'], 'only a burial');
  assert.deepStrictEqual(of({ DEAT: '1 MAY 1950', BURI: '1 JUN 1950' }), [['checkBurial', 'Burial (1 Jun 1950) is 31 days after death (1 May 1950)']]);
  assert.deepStrictEqual([of({ DEAT: '1 MAY 1950', BURI: '31 MAY 1950' }), of({ DEAT: '1950', BURI: '1950' }), of({ DEAT: '1 MAY 1950', BURI: '1 JUN 1950' }, { burialDays: 31 })], [[], [], []]);
});

test('missing names, and what an ignored problem is remembered by', () => {
  const t = new Tree(), name = (type, given, surname) => ({ type, given, surname, prefix: '', suffix: '' });
  const id = t.addPerson({ sex: 'F', names: [name('birth', '?', 'Example'), name('married', '', 'Sample'), name('aka', 'Ann', '')] });
  assert.deepStrictEqual(checks(look(t).person(id)), ['checkGiven']);
  const all = look(t, { checkOtherGiven: true, checkOtherSurname: true }).person(id);
  assert.deepStrictEqual(all.map(x => x.text), ['Given name is missing', 'Given name is missing in Married name: Sample', 'Surname is missing in Also known as: Ann']);
  // By unique ID, so it is the same in another copy of the tree, where the person may have another number
  assert.strictEqual(all[0].key, 'checkGiven|' + t.person(id).uid);
  assert.deepStrictEqual(look(t).person('I99'), []);
});

test('dates in the future', () => {
  const now = new Date(), year = now.getFullYear(), day = (n) => { const d = new Date(year, now.getMonth(), now.getDate() + n); return `${d.getDate()} ${Dates.MONTHS[d.getMonth()]} ${d.getFullYear()}`; };
  const of = (events) => { const x = family({ child: events }); return x.of(x.c).filter(([check]) => check === 'checkFuture').map(([, text]) => text); };
  assert.deepStrictEqual(of({ BIRT: String(year + 60) }), [`Birth (${year + 60}) is in the future`]);
  assert.strictEqual(of({ BIRT: '1950', RESI: day(1) }).length, 1);
  // Only if no day it could be has come yet
  for (const fine of [day(0), String(year), `ABT ${year + 2}`, `BEF ${year + 60}`, `BET 1950 AND ${year + 60}`]) assert.deepStrictEqual(of({ BIRT: fine }), [], fine);
  // Of a marriage, it is said once
  const x = family({ father: { BIRT: '1950' }, mother: { BIRT: '1950' }, wed: { MARR: String(year + 9) } });
  assert.deepStrictEqual([x.f, x.m].map(id => x.of(id, { checkMarriageAge: false }).map(([, text]) => text)), [[`Marriage (${year + 9}) is in the future`], []]);
  assert.deepStrictEqual(x.of(x.f, { checkMarriageAge: false, checkFuture: false }), []);
});
