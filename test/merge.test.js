/* Merging two people, finding people who are in the tree twice, and correcting places. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { Tree } = require('../src/js/model.js');
const { exportGedcom } = require('../src/js/gedcom-export.js');
const { exportGedcom7, readTreeFile } = require('../src/js/gedcom7.js');
const Merge = require('../src/js/merge.js');
const Match = require('../src/js/match.js');

const TEXT = fs.readFileSync(path.join(__dirname, 'test-tree.ged'), 'utf8');
const open = (text) => new Tree(readTreeFile(text).data);
const tagged = (t, tag) => t.people().find(p => (p.tags || []).includes('Test: ' + tag)).id;
const twice = (t) => [tagged(t, 'in the tree twice, first record'), tagged(t, 'in the tree twice, second record')];
const asked = (t, a, b, choices) => Merge.preview(t, a, b, choices).questions.map(q => [q.key, q.pick]);
const person = (fields) => Object.assign({ names: [{ type: 'birth', given: 'Ann', surname: 'Example', prefix: '', suffix: '' }] }, fields);
/** A tree holding just these two people */
const pair = (a, b) => { const t = new Tree(); return [t, t.addPerson(person(a)), t.addPerson(person(b))]; };

test('two records of one person: everything from both is kept, and one undo puts them back', () => {
  const t = open(TEXT), [a, b] = twice(t), steps = t.undoStack.length;
  const bFam = t.person(b).fams[0], wife = t.family(bFam).wife, friend = t.people().find(p => p.extra.includes(`0 ASSO @${b}@`)).id;
  t.data.bookmarks.push(b);
  t.data.meta.homePerson = b;
  const start = JSON.stringify(t.data);
  assert.deepStrictEqual(asked(t, a, b), [['name', 'both'], ['BIRT', 'both']]);
  assert.strictEqual(JSON.stringify(t.data), start, 'looking changes nothing');

  Merge.people(t, a, b);
  const p = t.person(a);
  assert.strictEqual(t.person(b), null);
  assert.deepStrictEqual(p.names.map(n => [n.type, n.surname]), [['birth', 'Quillfeather'], ['aka', 'Quilfeather']]);
  assert.deepStrictEqual(p.names[1].citations, [{ source: 'S1', page: 'p. 40' }]);
  assert.deepStrictEqual(t.events(p, 'BIRT').map(e => e.date), ['12 MAR 1850', '1850']);
  assert.strictEqual(t.death(p).date, '2 NOV 1911');
  assert.deepStrictEqual(p.notes, ['Kept bees', 'Played the fiddle']);
  assert.strictEqual(p.refn, '401');
  assert.ok(p.extra.includes('0 REFN 77'));
  assert.ok(p.tags.length === 3 && p.fams.includes(bFam) && t.family(bFam).husband === a && t.family(bFam).wife === wife);
  assert.ok(t.person(friend).extra.includes(`0 ASSO @${a}@`), 'whoever pointed at the other one follows');
  assert.ok(t.data.meta.homePerson === a && t.data.bookmarks.includes(a) && !t.data.bookmarks.includes(b));
  assert.deepStrictEqual(t.checkLinks(), []);
  for (const text of [exportGedcom7(t), exportGedcom(t), exportGedcom(t, { simplified: false })]) assert.ok(!text.includes('@' + b + '@'));

  assert.strictEqual(t.undoStack.length, steps + 1);
  t.undo();
  assert.strictEqual(JSON.stringify(t.data), start);
});

test('what was chosen is what is kept; sources and what only one of them has stay', () => {
  const t = open(TEXT), [a, b] = twice(t);
  Merge.people(t, a, b, { name: 'b', BIRT: 'a' });
  const p = t.person(a);
  assert.deepStrictEqual(p.names.map(n => n.surname), ['Quilfeather']);
  assert.deepStrictEqual(t.events(p, 'BIRT'), [{ type: 'BIRT', date: '12 MAR 1850', place: 'Elmsworth, Northshire, Fictland', citations: [{ source: 'S1', page: 'p. 3' }] }]);
  t.undo();
  Merge.people(t, a, b, { name: 'both-b', BIRT: 'b' });
  assert.deepStrictEqual([t.person(a).names.map(n => n.surname), t.birth(t.person(a)).date], [['Quilfeather', 'Quillfeather'], '1850']);
});

test('a couple who are in the tree twice become one family, with one of each child', () => {
  const t = open(TEXT), [a, b] = twice(t), wives = [a, b].map(id => t.spouseFamilies(id)[0].spouse.id), fams = [a, b].map(id => t.person(id).fams[0]);
  const sons = fams.map(f => t.family(f).children[0]);
  Merge.people(t, a, b);
  assert.deepStrictEqual(asked(t, ...wives), [['name', 'both'], ['BIRT', 'a'], ['family:' + fams.join(':'), 'one'], [fams.join(':') + ':MARR', 'a']], 'the more exact date is suggested');
  Merge.people(t, ...wives);
  const f = t.family(fams[0]);
  assert.strictEqual(t.family(fams[1]), null);
  assert.deepStrictEqual([f.husband, f.wife, f.children.length, f.notes, t.event(f, 'MARR').date], [a, wives[0], 3, ['Married in the rain'], '4 JUN 1874']);
  assert.deepStrictEqual([t.person(a).fams, t.person(wives[0]).fams], [[fams[0]], [fams[0]]]);
  assert.deepStrictEqual(asked(t, ...sons), []);
  Merge.people(t, ...sons);
  assert.deepStrictEqual([t.family(fams[0]).children.length, t.person(sons[0]).famc, t.death(t.person(sons[0])).date], [2, [{ fam: fams[0] }], '1940']);
  assert.deepStrictEqual(t.checkLinks(), []);
  assert.deepStrictEqual(Match.duplicates(t).filter(d => [a, ...wives, ...sons].includes(d.a)), []);
  // The other way round: the child first, who then has the parents twice until they are merged too
  while (t.canUndo()) t.undo();
  assert.deepStrictEqual(asked(t, ...sons), [['parents', 'a']]);
  Merge.people(t, ...sons, { parents: 'b' });
  assert.deepStrictEqual(t.parentFamilies(sons[0]).map(x => x.fam), [fams[1], fams[0]]);
  Merge.people(t, a, b);
  Merge.people(t, ...wives);
  assert.deepStrictEqual([t.parentFamilies(sons[0]).map(x => x.fam), t.family(fams[0]).children.length, t.checkLinks()], [[fams[0]], 2, []]);
});

test('a couple who really married twice keep both marriages', () => {
  const t = open(TEXT), id = tagged(t, 'married the same person twice'), [f, g] = t.person(id).fams, wife = t.family(f).wife;
  // Take her second marriage to be with someone entered separately
  const other = t.addPerson({ sex: 'F', names: [{ type: 'birth', given: 'Winifred', surname: 'Twiceover', prefix: '', suffix: '' }] });
  t.setSpouse(g, 'wife', other);
  assert.deepStrictEqual(asked(t, wife, other), [['family:' + f + ':' + g, 'two']]);
  Merge.people(t, wife, other);
  assert.deepStrictEqual([t.person(wife).fams, t.family(g).wife, t.checkLinks()], [[f, g], wife, []]);
});

test('people who can\'t be the same are refused, and nothing changes', () => {
  const t = open(TEXT), before = JSON.stringify(t.data), pf = t.primaryParents('I1'), grandfather = t.primaryParents(pf.father.id).father.id;
  const refused = (a, b, why) => { assert.match(Merge.preview(t, a, b).problem, why); assert.throws(() => Merge.people(t, a, b), (e) => e.forUser && why.test(e.message)); };
  refused(pf.father.id, pf.mother.id, /are a couple/);
  refused('I1', pf.father.id, /is a parent of/);
  refused('I1', grandfather, /is an ancestor of/);
  refused('I1', 'I1', /two different people/);
  assert.strictEqual(JSON.stringify(t.data), before);
});

test('a parent known on one record only isn\'t given to brothers and sisters without asking', () => {
  for (const sibling of [false, true]) {
    const [t, a, b] = pair({}, {}), dad = t.addPerson({ sex: 'M' }), mum = t.addPerson({ sex: 'F' });
    const one = t.addFamily(dad, null), both = t.addFamily(dad, mum);
    t.addChild(one, a);
    t.addChild(both, b);
    if (sibling) t.addChild(one, t.addPerson({}));
    assert.deepStrictEqual(asked(t, a, b), [['family:' + one + ':' + both, sibling ? 'two' : 'one']].concat(sibling ? [['parents', 'a']] : []));
    Merge.people(t, a, b);
    assert.deepStrictEqual(t.parentFamilies(a).length, sibling ? 2 : 1);
    if (!sibling) assert.deepStrictEqual([t.family(one).husband, t.family(one).wife, t.family(both)], [dad, mum, null]);
    assert.deepStrictEqual(t.checkLinks(), []);
  }
});

test('events: gaps are filled, private and "not confirmed" are respected, and nothing is written twice', () => {
  const [t, a, b] = pair(
    { events: [{ type: 'BIRT', date: '1900', extra: ['0 AGNC One'] }, { type: 'DEAT', unsure: true, note: 'Perhaps at sea' }, { type: 'OCCU', value: 'Baker', citations: [] }, { type: 'BURI', place: 'Elmsworth', placeExtra: ['0 MAP', '1 LATI N1', '1 LONG E1'] }], private: true, living: true, title: 'Dr' },
    { events: [{ type: 'BIRT', place: 'Elmsworth', cause: '', private: true, extra: ['0 AGNC Two', '0 UID 5'] }, { type: 'DEAT', date: '1950', note: 'In bed' }, { type: 'OCCU', value: 'Baker' }, { type: 'OCCU', value: 'Miller' }, { type: 'BURI', place: 'Elmsworth', placeExtra: ['0 MAP', '1 LATI N2', '1 LONG E2'] }], neverMarried: true, title: 'Prof.' });
  assert.deepStrictEqual(asked(t, a, b), [['title', 'both']]);
  Merge.people(t, a, b);
  const p = t.person(a);
  assert.deepStrictEqual(p.events, [
    { type: 'BIRT', date: '1900', extra: ['0 AGNC One', '0 UID 5'], place: 'Elmsworth', private: true, note: 'Agency: Two' },
    { type: 'DEAT', note: 'Perhaps at sea\n\nIn bed', date: '1950' }, { type: 'OCCU', value: 'Baker', citations: [] },
    { type: 'BURI', place: 'Elmsworth', placeExtra: ['0 MAP', '1 LATI N1', '1 LONG E1'], note: 'Map position: N2, E2' }, { type: 'OCCU', value: 'Miller' }, { type: 'TITL', value: 'Prof.' }]);
  assert.deepStrictEqual([p.private, p.living, p.neverMarried, p.title], [true, undefined, true, 'Dr']);
});

test('sex, marital status and the kind of link to the same parents', () => {
  const [t, a, b] = pair({ sex: 'F', neverMarried: true }, { sex: 'M' }), f = t.addFamily(t.addPerson({}), null);
  t.addFamily(b, t.addPerson({}));
  t.addChild(f, a, 'adopted');
  t.addChild(f, b);
  assert.deepStrictEqual(asked(t, a, b), [['sex', 'a'], ['neverMarried', 'b'], ['pedi:' + f, 'a']]);
  Merge.people(t, a, b, { sex: 'b', ['pedi:' + f]: 'b' });
  const p = t.person(a);
  assert.deepStrictEqual([p.sex, p.neverMarried, p.famc, t.family(f).children, t.checkLinks()], ['M', undefined, [{ fam: f }], [a], []]);
});

test('notes put together keep their language and sources', () => {
  const t = open(TEXT.replace(/\r?\n0 TRLR/, '\r\n0 @I901@ INDI\r\n1 NAME Ann /Example/\r\n1 BIRT\r\n2 DATE 1900\r\n2 NOTE Zwei\r\n3 LANG de\r\n0 @I902@ INDI\r\n1 NAME Ann /Example/\r\n1 BIRT\r\n2 DATE 1900\r\n2 NOTE Eins\r\n3 LANG fr\r\n0 TRLR'));
  Merge.people(t, 'I901', 'I902');
  const text = exportGedcom7(t);
  assert.match(text, /2 NOTE Zwei\r\n3 LANG de\r\n2 NOTE Eins\r\n3 LANG fr\r\n/);
  assert.strictEqual(open(text).person('I901').events[0].note, t.person('I901').events[0].note);
});

test('whoever is merged with whoever: links stay right, the file reads back the same, and no wording is lost', () => {
  const leaves = (x, out = []) => { if (typeof x === 'string') out.push(x); else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) if (!['changed', 'id', 'type', 'fam', 'fams', 'pedi', 'husband', 'wife', 'children', 'sex'].includes(k)) leaves(v, out); return out; };
  const t = open(TEXT), ids = t.personIds(), start = JSON.stringify(t.data);
  let done = 0;
  for (let i = 0; i < ids.length; i += 2) {
    const a = ids[i], b = ids[(i * 7 + 13) % ids.length];
    if (Merge.problem(t, a, b)) continue;
    const r = Merge.preview(t, a, b);
    if (r.problem) continue;
    done++;
    assert.deepStrictEqual(r.tree.checkLinks(), [], a + ' ' + b);
    const all = leaves(r.tree.data).join('\n'), chosen = r.questions.filter(q => 'ab'.includes(q.pick)).map(q => q[q.pick === 'a' ? 'b' : 'a']).join('\n');
    for (const id of [a, b]) for (const o of [t.person(id), ...t.person(id).fams.concat(t.person(id).famc.map(x => x.fam)).map(f => t.family(f))]) for (const s of leaves(o)) {
      if (/@/.test(s) || all.includes(s) || /^0 ALIA/.test(s)) continue;
      const m = /^\d+ \S+ (.*)$/s.exec(s);
      assert.ok((m && all.includes(m[1])) || chosen.toUpperCase().includes(s.toUpperCase()), `${a} ${b}: lost "${s}"`);
    }
    if (i % 16 === 0) {
      const back = open(exportGedcom7(r.tree));
      assert.deepStrictEqual(back.person(a).events, JSON.parse(JSON.stringify(r.person.events)), a + ' ' + b);
      assert.deepStrictEqual(back.person(a).names.map(n => [n.type, n.given, n.surname]), r.person.names.map(n => [n.type, n.given, n.surname]), a + ' ' + b);
      assert.strictEqual(exportGedcom7(back), exportGedcom7(open(exportGedcom7(back))), a + ' ' + b);
      assert.deepStrictEqual(open(exportGedcom(r.tree, { simplified: false })).checkLinks(), []);
    }
  }
  assert.ok(done > 180, String(done));
  assert.strictEqual(JSON.stringify(t.data), start);
});

test('likely duplicates are found, with the reasons, and different people are not', () => {
  const t = open(TEXT), [a, b] = twice(t), found = Match.duplicates(t);
  const sure = found.filter(d => d.level === 'Very likely').map(d => [d.a, d.b]);
  const wives = [a, b].map(id => t.spouseFamilies(id)[0].spouse.id), sons = [a, b].map(id => t.allChildren(id)[0].id);
  assert.deepStrictEqual(sure.map(String).sort(), [[a, b], wives, sons].map(String).sort());
  assert.deepStrictEqual(found.find(d => d.a === sons[0]).reasons, ['same name', 'born on the same day', 'parents with the same names']);
  assert.ok(found.every((d, i) => !i || found[i - 1].score >= d.score) && found.length < 20);
  assert.strictEqual(Match.matchesFor(t, b)[0].id, a);

  const like = (x, y) => { const [u] = pair(x, y); return Match.duplicates(u).map(d => d.level); };
  const named = (given, surname, more) => Object.assign({ names: [{ type: 'birth', given, surname }] }, more), born = (date) => ({ events: [{ type: 'BIRT', date }] });
  assert.deepStrictEqual(like(named('William', 'Hartley', born('3 MAY 1880')), named('Bill', 'Hartly', born('3 MAY 1880'))), ['Likely']);
  assert.deepStrictEqual(like(named('Thomas', 'Hartley', born('1880')), named('Thomas', 'Hartley', born('1910'))), [], 'a father and son, say');
  assert.deepStrictEqual(like(named('Thomas', 'Hartley', { sex: 'M' }), named('Thomas', 'Hartley', { sex: 'F' })), []);
  assert.deepStrictEqual(like(named('', 'Hartley'), named('', 'Hartley')), [], 'a surname alone says too little');
  assert.deepStrictEqual(like(named('Constructor', 'Hartley'), named('Constructor', 'Hartley')), ['Possible']);
});

test('someone about to be added who looks like a person already there', () => {
  const t = open(TEXT), start = JSON.stringify(t.data), [a, b] = twice(t), son = t.allChildren(a)[0], wife = t.spouseFamilies(a)[0].spouse.id;
  const named = (given, surname, date, sex) => ({ sex: sex || 'U', names: [{ type: 'birth', given, surname }], events: date ? [{ type: 'BIRT', date }] : [] });
  const like = (fields, family) => Match.matchesForNew(t, fields, family), ids = (...x) => like(...x).map(r => r.id);
  const again = (id) => { const { sex, names, events } = t.person(id); return { sex, names, events }; };

  assert.deepStrictEqual(ids(again(a)).slice(0, 2).sort(), [a, b].sort());
  assert.deepStrictEqual([ids(named('Zebedee', 'Nobody', '1850')), ids(named('', '')), ids(named('', 'Quillfeather'))], [[], [], []]);
  // By their relatives too: the same parents make it more likely, and nobody is their own parent, child or spouse
  const plain = like(again(son.id)).find(r => r.id === son.id), child = like(again(son.id), { parents: [a, wife] }).find(r => r.id === son.id);
  assert.ok(child.score > plain.score && child.reasons.includes('same parents'));
  for (const family of [{ parents: [a] }, { spouses: [a] }, { children: [a] }]) assert.ok(!ids(again(a), family).includes(a), JSON.stringify(family));
  assert.ok(!ids(again(son.id), { children: [a] }).includes(son.id), 'nor is a father the son of his own child');
  assert.ok(like(again(wife), { spouses: [a], children: [son.id] }).find(r => r.id === wife).reasons.includes('same spouse'));
  // With no dates of their own, their family's say when they lived
  const [u, old] = pair(named('John', 'Hartley', '1820'), named('Kate', 'Hartley', '1990'));
  assert.deepStrictEqual(Match.matchesForNew(u, named('John', 'Hartley')).map(r => r.id), [old]);
  assert.deepStrictEqual(Match.matchesForNew(u, named('John', 'Hartley'), { parents: [u.personIds()[1]] }), []);
  assert.deepStrictEqual(Match.matchesForNew(new Tree(), named('John', 'Hartley')), []);
  assert.strictEqual(JSON.stringify(t.data), start, 'looking changes nothing');
});

test('a brother named after one who had died is not a duplicate', () => {
  const [t, a, b] = pair({ events: [{ type: 'BIRT', date: '1880' }, { type: 'DEAT', date: '1880' }] }, { events: [{ type: 'BIRT', date: '1882' }] });
  const f = t.addFamily(t.addPerson({}), t.addPerson({}));
  t.addChild(f, a);
  t.addChild(f, b);
  assert.deepStrictEqual(Match.duplicates(t), []);
});

test('places that look alike, and correcting them everywhere in one step', () => {
  const t = open(TEXT), right = 'Elmsworth, Northshire, Fictland', wrong = ['Elmsworth, Northshire, Fictlnd', 'elmsworth, Northshire, Fictland'];
  const alike = Match.alikePlaces([...t.placeUsage().keys()]);
  assert.deepStrictEqual([alike.size, alike.get(right).slice().sort()], [3, wrong]);
  const like = (a, b) => Match.alikePlaces([a, b]).size === 2;
  assert.deepStrictEqual([['Elmsworth', 'Elmsworth, Northshire'], ['St. Mary, Elmsworth', 'St Mary,Elmsworth'], ['Ward 1, Elmsworth', 'Ward 2, Elmsworth'], ['Elmsworth', 'New Elmsworth'], ['York', 'Cork']].map(x => like(...x)), [true, true, false, false, false]);

  const before = JSON.stringify(t.data), n = t.placeUsage().get(right), fam = t.familyIds()[0];
  t.updateFamily(fam, { events: [{ type: 'MARR', place: wrong[0], placeExtra: ['0 MAP'] }] });
  assert.strictEqual(t.placeEvents(wrong[0]).length, 2);
  assert.strictEqual(t.renamePlaces(wrong, ' ' + right + ' '), 3);
  assert.deepStrictEqual([t.placeUsage().get(right) >= n + 2, wrong.some(w => t.placeUsage().has(w)), t.family(fam).events[0].placeExtra], [true, false, ['0 MAP']]);
  assert.strictEqual(t.undoLabel(), 'Rename places');
  t.undo(); t.undo();
  assert.strictEqual(JSON.stringify(t.data), before);
  assert.deepStrictEqual([t.renamePlaces(right, ''), t.renamePlaces(right, right), JSON.stringify(t.data) === before], [0, 0, true]);
});

test('merging two families: a child who is in both keeps the link by birth and their main parents', () => {
  const start = (inOne, inTwo) => {
    const [t, a, b] = pair({ sex: 'M' }, { sex: 'M' }), mum = t.addPerson({ sex: 'F' }), kid = t.addPerson(person({})), one = t.addFamily(a, mum), two = t.addFamily(b, mum);
    t.addChild(one, kid, inOne);
    t.addChild(two, kid, inTwo);
    return { t, a, b, kid, one, two, key: 'pedi:' + one + ':' + kid };
  };
  for (const [x, y, pick] of [['step', 'birth', 'b'], ['birth', 'adopted', 'a'], ['step', 'foster', 'a']]) {
    const { t, a, b, kid, one, two, key } = start(x, y);
    assert.deepStrictEqual(asked(t, a, b), [['family:' + one + ':' + two, 'one'], [key, pick]]);
    Merge.people(t, a, b);
    assert.deepStrictEqual([t.childPedi(kid, one), t.person(kid).famc.length, t.checkLinks()], [pick === 'a' ? x : y, 1, []]);
    t.undo();
    Merge.people(t, a, b, { [key]: pick === 'a' ? 'b' : 'a' });
    assert.strictEqual(t.childPedi(kid, one), pick === 'a' ? y : x);
  }
  assert.ok(!asked(...(({ t, a, b }) => [t, a, b])(start('birth', 'birth'))).some(([k]) => k.startsWith('pedi:')));

  const { t, a, b, kid, one, two } = start('birth', 'birth'), other = t.addFamily(t.addPerson({}), null);
  t.person(kid).famc = [{ fam: two, primary: true }, { fam: other }, { fam: one }];
  t.family(other).children.push(kid);
  Merge.people(t, a, b);
  assert.deepStrictEqual([t.primaryParents(kid).fam, t.person(kid).famc], [one, [{ fam: one, primary: true }, { fam: other }]]);

  // Parents that were added in the program aren't marked: the main ones are then the first by birth
  for (const [order, main] of [['two other one', 'one'], ['one:step other two', 'other']]) {
    const [t, a, b] = pair({ sex: 'M' }, { sex: 'M' }), mum = t.addPerson({ sex: 'F' }), kid = t.addPerson(person({}));
    const fams = { one: t.addFamily(a, mum), two: t.addFamily(b, mum), other: t.addFamily(t.addPerson({}), null) };
    for (const x of order.split(' ')) { const [f, pedi] = x.split(':'); t.addChild(fams[f], kid, pedi); }
    Merge.people(t, a, b);
    assert.deepStrictEqual([t.primaryParents(kid).fam, t.checkLinks()], [fams[main], []], order);
  }
});

test('uncertain dates that can be the same are not taken for different people', () => {
  const level = (type, x, y) => {
    const same = type === 'BIRT' ? { type: 'DEAT', date: '3 MAY 1900' } : { type: 'BIRT', date: '3 MAY 1840' };
    const [t] = pair({ events: [{ type, date: x }, same] }, { events: [{ type, date: y }, same] });
    return Match.duplicates(t).map(d => d.level).join();
  };
  for (const [x, y] of [['BEF 1870', 'BEF 1850'], ['BEF 1870', 'ABT 1855'], ['BEF 1870', 'AFT 1850'], ['BEF 1870', '1855']]) assert.strictEqual(level('BIRT', x, y), 'Likely', x + ' ' + y);
  assert.strictEqual(level('DEAT', 'AFT 1881', 'BEF 1901'), 'Likely');
  assert.strictEqual(level('BIRT', 'BEF 1870', 'BEF 1870'), 'Very likely', 'and the same date still counts for more');
  assert.deepStrictEqual([level('BIRT', 'ABT 1870', 'ABT 1850'), level('BIRT', 'BEF 1870', 'BEF 1810'), level('BIRT', 'BEF 1850', 'AFT 1870'), level('BIRT', 'AFT 1870', 'BEF 1850')], ['', '', '', '']);
});

test('who can\'t be the same person is found without going through every family', () => {
  const t = open(TEXT), f = t.familyIds().map(id => t.family(id)).find(x => x.husband && x.wife && x.children.length);
  const looked = [], families = t.data.families, stranger = t.personIds().find(id => !t.person(id).fams.length && !t.person(id).famc.length);
  t.data.families = new Proxy(families, { ownKeys: (x) => { looked.push(1); return Reflect.ownKeys(x); } });
  assert.strictEqual(Merge.problem(t, stranger, f.husband), '');
  assert.strictEqual(looked.length, 0);
  assert.match(Merge.problem(t, f.husband, f.wife), /are a couple/);
  assert.match(Merge.problem(t, f.children[0], f.wife), /is a parent of/);
});
