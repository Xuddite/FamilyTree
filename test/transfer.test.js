/* Copying people from one open tree to another (src/js/transfer.js), with the test tree. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { Tree } = require('../src/js/model.js');
const { readTreeFile, exportGedcom7 } = require('../src/js/gedcom7.js');
const Match = require('../src/js/match.js');
const Merge = require('../src/js/merge.js');
const { WHO, peopleFor, alreadyThere, copyPeople, filesFor } = require('../src/js/transfer.js');

const text = fs.readFileSync(path.join(__dirname, 'test-tree.ged'), 'utf8');
const load = () => new Tree(readTreeFile(text).data);
const tagged = (t, tag) => t.people().find(p => (p.tags || []).includes('Test: ' + tag)).id;
const read = (t) => new Tree(readTreeFile(exportGedcom7(t)).data);
/** Another tree with a few people of its own, whose IDs are the same as those of others in the test tree */
const small = () => {
  const t = new Tree(Tree.emptyData('Other')), a = t.addPerson({ names: [{ type: 'birth', given: 'Una', surname: 'Sample' }] }), b = t.addPerson({ names: [{ type: 'birth', given: 'Quin', surname: 'Sample' }] });
  t.addChild(t.addFamily(a, null), b);
  t.markSaved();
  return t;
};
const byUid = (t, from, id) => t.people().find(p => p.uid === from.person(id).uid);
const names = (t, list) => list.filter(Boolean).map(p => t.displayName(p)).sort();
/** No link leads nowhere, in the data or in the lines kept from other programs */
function sound(t) {
  assert.deepStrictEqual(t.checkLinks(), []);
  const out = exportGedcom7(t), ids = new Set([...out.matchAll(/^0 @([^@]+)@/gm)].map(m => m[1]));
  for (const m of out.matchAll(/^[1-9]\d* \S+ @([^@ ]+)@\r?$/gm)) assert.ok(m[1] === 'VOID' || ids.has(m[1]), 'link to ' + m[1]);
}

test('everyone copied to an empty tree is the same tree', () => {
  const from = load(), before = JSON.stringify(from.data), to = new Tree(Tree.emptyData('New'));
  const r = copyPeople(from, to, new Set(from.personIds()));
  assert.strictEqual(r.added.length, from.count);
  assert.strictEqual(JSON.stringify(from.data), before, 'the first tree is as it was');
  sound(to);
  const count = (t) => ['people', 'families'].map(k => Object.keys(t.data[k]).length);
  assert.deepStrictEqual(count(to), count(from));
  // Everything about each person is there, whatever the numbers of the records
  const about = (t, p) => JSON.stringify([p.names.map(n => [n.type, t.displayName(p), n.given, n.surname, n.extra]), p.sex, p.nicks, p.notes, p.events.map(e => [e.type, e.date, e.place, e.value, e.note, e.placeExtra, (e.citations || []).map(c => [t.sourceTitle(c.source), c.page])]),
    t.parentFamilies(p.id).map(x => [x.pedi, x.father && x.father.uid, x.mother && x.mother.uid]), t.spouseFamilies(p.id).map(x => [x.spouse && x.spouse.uid, x.family.events.map(e => [e.type, e.date]), t.children(x.fam).map(c => c.uid)]),
    t.photos(p).map(x => [x.rec.file, x.rec.title]), p.notes.map(n => t.noteLines(n))]);
  for (const p of from.people()) assert.strictEqual(about(to, byUid(to, from, p.id)), about(from, p), from.displayName(p));
  sound(read(to));
  assert.strictEqual(read(to).count, from.count);
});

test('people get new numbers, and undo takes them all away again', () => {
  const from = load(), to = small(), before = JSON.stringify(to.data), id = tagged(from, 'home person');
  for (const { key } of WHO) {
    const ids = peopleFor(from, key, id), r = copyPeople(from, to, ids);
    assert.ok(ids.has(id));
    assert.strictEqual(r.added.length, ids.size, key);
    assert.strictEqual(to.count, ids.size + 2);
    assert.deepStrictEqual([to.displayName('I1'), to.displayName('I2')], ['Una Sample', 'Quin Sample']);
    assert.strictEqual(to.meta.homePerson, 'I1');
    sound(to);
    assert.ok(to.dirty);
    to.undo();
    assert.deepStrictEqual([JSON.stringify(to.data), to.dirty, to.canUndo()], [before, false, true]);
  }
});

test('one person alone has no family, and nothing about a marriage', () => {
  const from = load(), to = small(), id = tagged(from, 'married five times');
  const { added } = copyPeople(from, to, new Set([id])), p = to.person(added[0]);
  assert.deepStrictEqual([p.fams, p.famc, Object.keys(to.data.families).length], [[], [], 1]);
  assert.strictEqual(to.undoLabel(), 'Copy ' + from.displayName(id));
});

test('someone who is there already is not copied again: new relatives are linked to them', () => {
  const from = load(), to = small(), id = tagged(from, 'home person'), family = peopleFor(from, 'family', id);
  copyPeople(from, to, new Set([id]));
  to.updatePerson(byUid(to, from, id).id, { notes: ['Written here'] });
  const r = copyPeople(from, to, family);
  assert.deepStrictEqual([r.existing, r.added.length], [1, family.size - 1]);
  sound(to);
  const now = byUid(to, from, id);
  assert.deepStrictEqual(now.notes, ['Written here']);
  const kin = (t, p) => { const pf = t.primaryParents(p.id); return [names(t, pf ? [pf.father, pf.mother] : []), names(t, t.spouseFamilies(p.id).map(x => x.spouse)), names(t, t.allChildren(p.id))]; };
  assert.deepStrictEqual(kin(to, now), kin(from, from.person(id)));
  // Again: nothing to do, and no step to undo
  const edits = to.edits;
  assert.deepStrictEqual([copyPeople(from, to, family).added, to.edits], [[], edits]);
  assert.strictEqual(alreadyThere(from, to, family).size, family.size);
});

test('piece by piece gives the same families as all at once', () => {
  const from = load(), to = small();
  const fam = from.familyIds().map(id => from.family(id)).find(f => f.husband && f.wife && f.children.length > 2 && f.events.length && from.person(f.husband).fams.length === 1 && from.person(f.wife).fams.length === 1);
  for (const ids of [[fam.children[1]], [fam.children[1], fam.husband], [fam.children[0], fam.husband], [fam.husband, fam.wife, fam.children[1]], [fam.children[2], fam.husband, fam.wife]]) { copyPeople(from, to, new Set(ids)); sound(to); }
  const father = byUid(to, from, fam.husband);
  assert.strictEqual(father.fams.length, 1);
  const g = to.family(father.fams[0]);
  assert.strictEqual(to.person(g.wife).uid, from.person(fam.wife).uid);
  assert.deepStrictEqual(g.children.map(c => to.person(c).uid).sort(), fam.children.slice(0, 3).map(c => from.person(c).uid).sort());
  assert.deepStrictEqual(g.events.map(e => [e.type, e.date]), fam.events.map(e => [e.type, e.date]), 'the marriage comes with the second partner');
});

test('someone there with other parents keeps them', () => {
  const from = load(), to = small(), child = from.people().find(p => p.famc.length === 1 && from.primaryParents(p.id).father && from.primaryParents(p.id).mother), father = from.primaryParents(child.id).father;
  copyPeople(from, to, new Set([child.id]));
  const c = byUid(to, from, child.id).id;
  to.addChild(to.addFamily('I1', 'I2'), c);
  copyPeople(from, to, new Set([child.id, father.id]));
  sound(to);
  assert.strictEqual(to.person(c).famc.length, 1);
  assert.strictEqual(to.primaryParents(c).father.id, 'I1');
});

test('a link that would make someone their own ancestor is refused, and nothing is changed', () => {
  const from = new Tree(Tree.emptyData('A')), a = from.addPerson({}), b = from.addPerson({}), c = from.addPerson({});
  from.addChild(from.addFamily(a, null), b);
  from.addChild(from.addFamily(b, null), c);
  const to = new Tree(Tree.emptyData('B')), x = to.addPerson({ uid: from.person(c).uid }), y = to.addPerson({ uid: from.person(a).uid });
  to.addChild(to.addFamily(x, null), y);
  const before = JSON.stringify(to.data);
  assert.throws(() => copyPeople(from, to, new Set([a, b, c])), (e) => e.forUser);
  assert.strictEqual(JSON.stringify(to.data), before);
});

test('two people here who are one person there: the family is linked once', () => {
  const from = new Tree(Tree.emptyData('A')), person = (given, sex) => from.addPerson({ sex, names: [{ type: 'birth', given, surname: 'Sample' }] });
  const [dad, dad2, mum, kid, kid2, late] = [person('Quin', 'M'), person('Quinn', 'M'), person('Una', 'F'), person('Tria', 'F'), person('Trya', 'F'), person('Bo', 'M')];
  const f = from.addFamily(dad, mum), f2 = from.addFamily(dad2, mum);
  from.addChild(f, kid); from.addChild(f, kid2);
  const to = new Tree(JSON.parse(JSON.stringify(from.data)));
  Merge.people(to, dad, dad2, {}); Merge.people(to, kid, kid2, {});
  const families = to.familyIds().length, count = to.count;
  from.addChild(f2, late); // new, in the family of the second record
  const newer = from.addPerson({ names: [{ type: 'birth', given: 'Newer', surname: 'Sample' }] });
  from.addChild(f, newer);
  to.deletePerson(late);
  const r = copyPeople(from, to, new Set(from.personIds()));
  sound(to);
  assert.deepStrictEqual([r.added.length, to.count, to.familyIds().length], [2, count + 1, families]);
  assert.deepStrictEqual(names(to, to.allChildren(dad)), ['Bo Sample', 'Newer Sample', 'Tria Sample']);
  // The same with a new family for the child who was entered twice
  const other = new Tree(Tree.emptyData('B'));
  copyPeople(from, other, new Set([kid]));
  const one = other.personIds()[0];
  other.person(one).extra = ['0 UID ' + from.person(kid2).uid];
  copyPeople(from, other, new Set([dad, mum, kid, kid2]));
  sound(other);
  assert.deepStrictEqual(other.family(other.person(one).famc[0].fam).children, [one]);
  assert.strictEqual(other.person(one).famc.length, 1);
});

test('people with other unique IDs are found, and not copied when they are said to be the same', () => {
  const from = load(), to = new Tree(readTreeFile(text.replace(/^1 UID .*\r?\n/gm, '')).data), ids = new Set(from.personIds());
  assert.strictEqual(alreadyThere(from, to, ids).size, 0);
  const pairs = Match.between(from, to)(ids, new Map());
  assert.ok(pairs.length > 0.9 * from.count);
  for (const p of pairs) assert.strictEqual(p.id, p.there, from.displayName(p.id)); // (the same file, so the same numbers)
  assert.strictEqual(new Set(pairs.map(p => p.there)).size, pairs.length);
  const some = pairs.slice(0, 50), before = some.map(p => JSON.stringify(to.person(p.there).events)), count = to.count;
  const r = copyPeople(from, to, new Set(some.map(p => p.id)), { same: new Map(some.slice(1).map(p => [p.id, p.there])) });
  assert.deepStrictEqual([r.added.length, r.existing, to.count], [1, 49, count + 1]);
  assert.deepStrictEqual(some.map(p => JSON.stringify(to.person(p.there).events)), before);
  sound(to);
  // Known from then on, also after saving
  assert.strictEqual(alreadyThere(from, read(to), new Set(some.map(p => p.id))).size, 50);
  to.undo();
  assert.strictEqual(alreadyThere(from, to, ids).size, 0);
  // Nobody is suggested for someone who is certainly there, or as someone who is
  const twin = new Tree(JSON.parse(JSON.stringify(from.data)));
  assert.deepStrictEqual(Match.between(from, twin)(ids, alreadyThere(from, twin, ids)), []);
});

test('sources and photos come along once, or are left out', () => {
  const from = load(), all = new Set(from.personIds()), to = small();
  const half = new Set([...all].slice(0, 200));
  copyPeople(from, to, half);
  copyPeople(from, to, all);
  sound(to);
  const uids = Object.values(to.data.sources).map(s => s.uid).filter(Boolean), files = Object.values(to.data.media).map(m => m.file);
  assert.deepStrictEqual([uids.length, files.length], [new Set(uids).size, new Set(files).size]);
  assert.ok(uids.length && files.length);
  const bare = small();
  assert.deepStrictEqual(copyPeople(from, bare, all, { parts: { notes: false, sources: false, media: false } }).files, []);
  assert.deepStrictEqual([bare.data.sources, bare.data.media, bare.people().flatMap(p => p.notes)], [{}, {}, []]);
  sound(bare);
});

test('files are listed first, then given their new addresses', () => {
  const from = load(), to = small(), id = tagged(from, 'several photos'), before = JSON.stringify(to.data);
  const files = filesFor(from, to, new Set([id]), {});
  assert.ok(files.length > 1);
  assert.strictEqual(JSON.stringify(to.data), before);
  const { added } = copyPeople(from, to, new Set([id]), { files: new Map([[files[0], 'media/new-name.jpg']]) });
  assert.ok(to.photos(added[0]).some(x => x.rec.file === 'media/new-name.jpg'));
  assert.ok(!Object.values(to.data.media).some(m => m.file === files[0]));
});
