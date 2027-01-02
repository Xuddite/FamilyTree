/* Advanced search and Find everywhere. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { Tree } = require('../src/js/model.js');
const { readTreeFile } = require('../src/js/gedcom7.js');
const Dates = require('../src/js/dates.js');
const Search = require('../src/js/search.js');

const open = () => new Tree(readTreeFile(fs.readFileSync(path.join(__dirname, 'test-tree.ged'), 'utf8')).data);
const tagged = (t, tag) => t.people().find(p => (p.tags || []).includes('Test: ' + tag));
const cond = (field, op, a, b) => ({ field, op, a: a || '', b: b || '' });
const find = (t, conds, more) => Search.people(t, Object.assign({ all: true, conds }, more)).map(p => p.id);
const same = (t, ids, fn, why) => assert.deepStrictEqual(ids, t.people().filter(fn).map(p => p.id), why);
/** Does someone born then fit? */
const born = (date, op, a, b, maybe) => {
  const t = new Tree();
  t.addPerson({ names: [{ type: 'birth', given: 'Ann', surname: 'Example' }], events: [{ type: 'BIRT', date }] });
  return find(t, [cond('birthDate', op, a, b)], { maybe }).length === 1;
};

test('the days a date could be', () => {
  const day = Dates.dayNumber;
  assert.deepStrictEqual(Dates.span('1850'), [day(1850, 1, 1), day(1850, 12, 31)]);
  assert.deepStrictEqual(Dates.span('ABT FEB 1804'), [day(1804, 2, 1), day(1804, 2, 29)]);
  assert.deepStrictEqual(Dates.span('BEF 1900'), [-Infinity, day(1899, 12, 31)]);
  assert.deepStrictEqual(Dates.span('AFT MAR 1900'), [day(1900, 4, 1), Infinity]);
  assert.deepStrictEqual(Dates.span('BET 3 MAR 1850 AND 9 APR 1851'), [day(1850, 3, 3), day(1851, 4, 9)]);
  assert.deepStrictEqual(Dates.span('FROM 1811'), [day(1811, 1, 1), Infinity]);
  assert.deepStrictEqual(Dates.span('TO 1812'), [-Infinity, day(1812, 12, 31)]);
  assert.deepStrictEqual(Dates.span('11 FEB 1680/81'), [day(1681, 2, 11), day(1681, 2, 11)]);
  assert.deepStrictEqual(Dates.span('44 BCE'), [day(-43, 1, 1), day(-43, 12, 31)]);
  assert.deepStrictEqual(Dates.span('JULIAN 5 MAR 1700'), [day(1700, 3, 16), day(1700, 3, 16)]);
  for (const x of ['', null, '27 AUG', 'Unknown, perhaps spring']) assert.strictEqual(Dates.span(x), null);
});

test('dates: before, after, in and between', () => {
  for (const [date, op, a, b, sure, maybe] of [
    ['31 DEC 1849', 'before', '1850', '', true, true],
    ['1 JAN 1850', 'before', '1850', '', false, false],
    ['1850', 'after', '1850', '', false, false],
    ['1 JAN 1851', 'after', '1850', '', true, true],
    ['1850', 'after', '5 Mar 1850', '', false, true],
    ['12 JUN 1850', 'in', 'jun 1850', '', true, true],
    ['1850', 'in', 'Jun 1850', '', false, true],
    ['BEF 1850', 'before', '1850', '', true, true],
    ['BEF 1900', 'before', '1850', '', false, true],
    ['AFT 1850', 'before', '1850', '', false, false],
    ['BET 1845 AND 1855', 'before', '1850', '', false, true],
    ['BET 1845 AND 1849', 'before', '1850', '', true, true],
    ['ABT 1852', 'before', '1850', '', false, true],
    ['ABT 1860', 'before', '1850', '', false, false],
    ['1855', 'between', '1860', '1850', true, true],
    ['1861', 'between', '1850', '1860', false, false],
    ['44 BCE', 'before', '100', '', true, true],
    ['27 AUG', 'after', '100', '', false, false],
  ]) assert.deepStrictEqual([born(date, op, a, b), born(date, op, a, b, true)], [sure, maybe], [date, op, a, b].join(' '));
});

test('several conditions at once: all of them, or any', () => {
  const t = open(), before = JSON.stringify(t.data);
  const early = cond('birthDate', 'before', '1850'), undead = cond('deathDate', 'blank');
  const both = find(t, [early, undead]), a = find(t, [early]), b = find(t, [undead]);
  assert.ok(both.length > 0 && both.length < a.length && both.length < b.length);
  assert.deepStrictEqual(both, a.filter(id => b.includes(id)));
  same(t, find(t, [early, undead], { all: false }), p => a.includes(p.id) || b.includes(p.id));
  same(t, b, p => !p.events.some(e => e.type === 'DEAT' && (e.date || e.datePhrase)));
  assert.strictEqual(JSON.stringify(t.data), before, 'looking changes nothing');
});

test('what isn\'t filled in is left out, and what can\'t be understood finds nobody', () => {
  const t = open(), men = cond('sex', 'is', 'M');
  assert.deepStrictEqual(find(t, []), []);
  assert.deepStrictEqual(find(t, [cond('name', 'contains', ' ')]), []);
  same(t, find(t, [men, cond('name', 'contains', ''), cond('birthDate', 'between', '1850', '')]), p => p.sex === 'M');
  assert.deepStrictEqual(find(t, [men, cond('nonsense', 'is', 'x'), cond('sex', 'before', '1850'), cond('toString', 'is', 'x')]), find(t, [men]));
  for (const typed of ['long ago', '12 May', 'before 1850']) {
    const r = Search.prepare(t, { all: false, conds: [men, cond('birthDate', 'before', typed)] });
    assert.ok(!r.problems[0] && /year or a date/.test(r.problems[1]), typed);
    assert.ok(!t.people().some(r.test));
  }
  // Numbers that could be two dates, unless the settings say which way round they are typed
  const unsure = () => Search.prepare(t, { all: true, conds: [cond('birthDate', 'before', '5/10/1959')] }).problems[0];
  assert.match(unsure(), /5 Oct 1959 or 10 May 1959/);
  Dates.setTyped('mdy');
  assert.ok(!unsure());
  assert.deepStrictEqual(find(t, [cond('birthDate', 'before', '5/10/1959')]), find(t, [cond('birthDate', 'before', '10 May 1959')]));
  Dates.setTyped('ask');
});

test('names, places and other text', () => {
  const t = new Tree();
  const add = (given, surname, more) => t.addPerson(Object.assign({ names: [{ type: 'birth', given, surname }] }, more));
  const zoe = add('Zoë Anne', 'Smyth', { nicks: ['Zed'], events: [{ type: 'BIRT', place: 'Elmsworth, Northshire' }] }), tom = add('Tom', '', { notes: ['Kept  bees\nall his life'] });
  t.updatePerson(tom, { names: [{ type: 'birth', given: 'Tom', surname: '' }, { type: 'aka', given: 'Tom', surname: 'Smith' }] });
  const one = (field, op, a) => find(t, [cond(field, op, a)]);
  assert.deepStrictEqual(one('name', 'contains', 'smyth ZOE'), [zoe]);
  assert.deepStrictEqual(one('name', 'contains', 'zed'), [zoe]);
  assert.deepStrictEqual(one('surname', 'sounds', 'Smith'), [zoe, tom]);
  assert.deepStrictEqual(one('surname', 'is', 'smith'), [tom]);
  assert.deepStrictEqual(one('surname', 'blank'), [tom], 'the main name has none, though another name does');
  assert.deepStrictEqual(one('given', 'starts', 'zoe a'), [zoe]);
  assert.deepStrictEqual(one('birthPlace', 'contains', 'northshire'), [zoe]);
  assert.deepStrictEqual(one('birthPlace', 'not', 'northshire'), [tom], 'someone with no birth place fits "does not contain"');
  assert.deepStrictEqual(one('notes', 'contains', 'bees all'), [tom]);
});

test('family, life and record', () => {
  const t = open(), who = (tag) => tagged(t, tag).id;
  assert.ok(find(t, [cond('kids', 'min', '14')]).includes(who('14 children, twins and triplets')));
  assert.ok(find(t, [cond('spouses', 'eq', '5')]).includes(who('married five times')));
  assert.ok(find(t, [cond('spouses', 'eq', '1')]).includes(who('married the same person twice')), 'one spouse, married twice');
  assert.ok(find(t, [cond('age', 'between', '110', '105')]).includes(who('lived to 109')));
  assert.ok(find(t, [cond('age', 'blank')]).includes(who('died before birth (mistake in data)')));
  assert.ok(find(t, [cond('neverMarried', 'yes')]).includes(who('never married')));
  assert.ok(find(t, [cond('private', 'yes')]).includes(who('private person')));
  same(t, find(t, [cond('event', 'is', 'MARR')]), p => t.spouseFamilies(p.id).some(sf => t.event(sf.family, 'MARR')));
  same(t, find(t, [cond('event', 'isnt', 'BIRT')]), p => !t.event(p, 'BIRT'));
  same(t, find(t, [cond('sources', 'filled')]), p => [p, ...p.names, ...p.events].some(x => (x.citations || []).length));
  same(t, find(t, [cond('photos', 'yes')]), p => !!t.mainPhoto(p));
  same(t, find(t, [cond('files', 'yes')]), p => t.photos(p).some(x => x.rec.form === 'application/pdf' || /^(audio|video)/.test(x.rec.form)));
  const kid = tagged(t, 'home person'), dad = t.primaryParents(kid.id).father;
  assert.ok(find(t, [cond('father', 'is', t.displayName(dad))]).includes(kid.id));
  assert.ok(!find(t, [cond('mother', 'is', t.displayName(dad))]).includes(kid.id));
});

test('every field works with everything that can be asked about it, on the whole tree', () => {
  const t = open();
  for (const [field, f] of Object.entries(Search.FIELDS)) for (const op of Object.keys(Search.OPS[f.kind])) {
    const a = f.choices ? f.choices[0][0] : f.kind === 'date' ? '1850' : ['num', 'count'].includes(f.kind) ? '2' : 'a';
    const q = { all: true, conds: [cond(field, op, a, a)] }, r = Search.prepare(t, q);
    assert.deepStrictEqual([r.used, r.problems], [1, ['']], field + ' ' + op);
    t.people().forEach(r.test);
    assert.ok(Search.describe(q).startsWith(f.label), field);
  }
});

test('a search in words', () => {
  assert.strictEqual(Search.describe({ all: true, conds: [cond('birthDate', 'before', '1850'), cond('name', 'contains', ''), cond('deathDate', 'blank')] }), 'Birth date is before 1850, and Death date is blank');
  assert.strictEqual(Search.describe({ all: false, conds: [cond('sex', 'is', 'F'), cond('kids', 'between', '2', '4'), cond('photos', 'no')] }), 'Sex is Female, or Number of children is between 2 and 4, or Has photos: no');
});

test('find everywhere looks in places, notes, sources, details and photos', () => {
  const t = open(), before = JSON.stringify(t.data), list = Search.index(t), found = (q) => Search.everywhere(list, q);
  const bees = found('BEES kept');
  assert.deepStrictEqual(bees.map(x => [x.group, x.owner, x.label]), [['notes', tagged(t, 'in the tree twice, first record').id, 'Note']]);
  assert.deepStrictEqual(found('bees fiddle'), [], 'both words have to be in one note');
  const right = 'Elmsworth, Northshire, Fictland';
  assert.strictEqual(found('northshire elmsworth').find(x => x.place === right).uses, t.placeUsage().get(right));
  assert.ok(found('microfilm 1971').some(x => x.source === 'S2' && !x.owner));
  assert.ok(found('record office').some(x => x.source === 'S1'), 'where a source is kept');
  assert.ok(found('p. 40').some(x => x.source === 'S1' && x.owner === tagged(t, 'in the tree twice, second record').id && x.ref.part === 'name'));
  assert.deepStrictEqual([found(''), found('   ')], [[], []]);
  // Whatever is found leads somewhere
  for (const x of list) {
    if (x.owner) assert.ok(t.owner(x.owner), x.text);
    if (x.source) assert.ok(t.source(x.source), x.text);
    if (x.ref) assert.ok(t.citedPart(x.ref), x.text);
  }
  assert.deepStrictEqual([...new Set(list.map(x => x.group))].sort(), ['details', 'notes', 'photos', 'places', 'sources']);
  assert.strictEqual(JSON.stringify(t.data), before);
});

test('the words found are marked, wherever they are in a long text', () => {
  const show = (text, q, room) => Search.excerpt(text, q, room).map(x => (x.hit ? '[' + x.text + ']' : x.text)).join('');
  assert.strictEqual(show('Zoë kept bees', 'zoe BEES'), '[Zoë] kept [bees]');
  assert.strictEqual(show('Große Straße 5', 'strasse'), 'Große [Straße] 5');
  assert.strictEqual(show('Ann 👩‍🌾 <b>bees</b>', 'bees'), 'Ann 👩‍🌾 <b>[bees]</b>');
  const long = show('word '.repeat(100) + 'needle ' + 'word '.repeat(100), 'needle', 60);
  assert.match(long, /^…word .*\[needle\].*…$/);
  assert.ok(long.length < 70);
  assert.strictEqual(show('word '.repeat(100) + 'needle', 'needle', 40).slice(-8), '[needle]');
});

test('last changed goes by the day where the computer is', () => {
  const zone = process.env.TZ, t = new Tree(), id = t.addPerson({ names: [{ type: 'birth', given: 'Ann', surname: 'Example' }] });
  const on = (changed, day) => { t.person(id).changed = changed; return find(t, [cond('changed', 'in', day)]).length === 1; };
  try {
    process.env.TZ = 'America/Vancouver';
    assert.deepStrictEqual([on('2026-07-11T04:15:00Z', '10 JUL 2026'), on('2026-07-11T04:15:00Z', '11 JUL 2026')], [true, false]);
    assert.ok(on('2026-07-11T00:00:00Z', '11 JUL 2026'), 'a file that gave no time');
    assert.deepStrictEqual([on('', '11 JUL 2026'), find(t, [cond('changed', 'blank')]).length], [false, 1]);
  } finally { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; }
});

test('"Any name" also finds a name the way it is shown, with the surname first', () => {
  const t = new Tree();
  const id = t.addPerson({ names: [{ type: 'birth', given: '예시', surname: '가', surnameFirst: true }] });
  for (const [op, value] of [['contains', '가예시'], ['is', '가예시'], ['contains', '예시 가']]) assert.deepStrictEqual(find(t, [cond('name', op, value)]), [id], op + ' ' + value);
});

test('the notes and sources of a marriage are searched too', () => {
  const t = new Tree(), ann = t.addPerson({ names: [{ type: 'birth', given: 'Ann', surname: 'Example' }] }), bob = t.addPerson({ names: [{ type: 'birth', given: 'Bob', surname: 'Sample' }] }), f = t.addFamily(bob, ann);
  const page = t.addSource({ title: 'Parish register' }), cert = t.addSource({ title: 'Marriage certificate' });
  t.family(f).citations = [{ source: cert }];
  t.updateFamily(f, { notes: ['Eloped by night'], events: [{ type: 'MARR', date: '1850', note: 'Two witnesses', citations: [{ source: page }] }] });
  for (const [field, words] of [['notes', 'eloped'], ['notes', 'witnesses'], ['sources', 'certificate'], ['sources', 'parish']]) assert.deepStrictEqual(find(t, [cond(field, 'contains', words)]), [ann, bob], words);
});
