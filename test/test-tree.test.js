/* Checks that use the whole test tree (test-tree.ged: 400 fictional people, each special case tagged "Test: ..."). */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { Tree, MediaFiles } = require('../src/js/model.js');
const { exportGedcom } = require('../src/js/gedcom-export.js');
const { exportGedcom7, readTreeFile } = require('../src/js/gedcom7.js');
const Dates = require('../src/js/dates.js');

const TEXT = fs.readFileSync(path.join(__dirname, 'test-tree.ged'), 'utf8');
const open = (text) => new Tree(readTreeFile(text).data);
const tagged = (t, tag) => t.people().find(p => (p.tags || []).includes('Test: ' + tag));
const oneName = (n) => { const t = new Tree(); t.addPerson({ names: [Object.assign({ type: 'birth', prefix: '', suffix: '' }, n)] }); return t; };

test('a "/" inside a name survives every format, and the surname stays the surname', () => {
  for (const surnameFirst of [false, true]) {
    const t = oneName({ given: 'Ann/Anna', surname: 'Hart/Harte', prefix: 'Dr/Rev', suffix: 'I/II', surnameFirst });
    for (const text of [exportGedcom7(t), exportGedcom(t), exportGedcom(t, { aqCompat: false })]) {
      assert.strictEqual((/^1 NAME (.*)$/m.exec(text)[1].match(/\//g) || []).length, 2);
      const n = open(text).person('I1').names[0];
      assert.deepStrictEqual([n.given, n.surname, n.prefix, n.suffix, !!n.surnameFirst], ['Ann/Anna', 'Hart/Harte', 'Dr/Rev', 'I/II', surnameFirst]);
    }
  }
});

test('GEDCOM 5.5.1 keeps every event with its date wording, map position and type', () => {
  const t = open(TEXT), back = open(exportGedcom(t, { aqCompat: false }));
  for (const p of t.people()) {
    const b = back.person(p.id);
    assert.deepStrictEqual(b.events, p.events, p.id);
    assert.deepStrictEqual([b.sex, b.private, b.tags], [p.sex, p.private, p.tags], p.id);
  }
  for (const id of t.familyIds()) assert.deepStrictEqual(back.family(id).events, t.family(id).events, id);
});

test('reads other programs\' 5.5.1 details: event types, places on the map, calendars, notes used in several places', () => {
  const t = open(['0 HEAD', '1 GEDC', '2 VERS 5.5.1', '1 COPR Example', '0 @I1@ INDI', '1 NAME Ann /Example/', '1 RESN privacy', '1 FAMS @F1@',
    '1 BIRT', '2 DATE @#DJULIAN@ 5 MAR 1700', '2 PLAC Elmsworth', '3 MAP', '4 LATI N50', '4 LONG W1',
    '1 DEAT', '2 DATE INT 1760 (about sixty)', '2 SOUR @S1@', '3 NOTE @N1@', '1 NOTE @N1@', '1 NATI Fictlander',
    '0 @F1@ FAM', '1 WIFE @I1@', '1 MARR', '2 TYPE Civil', '0 @S1@ SOUR', '1 TITL Register', '0 @N1@ NOTE Shared', '1 CONT note', '0 TRLR'].join('\n'));
  const check = (x) => {
    const p = x.person('I1');
    assert.strictEqual(p.private, true);
    assert.deepStrictEqual(p.events[0], { type: 'BIRT', date: 'JULIAN 5 MAR 1700', place: 'Elmsworth', placeExtra: ['0 MAP', '1 LATI N50', '1 LONG W1'] });
    assert.strictEqual(p.events[1].datePhrase, 'about sixty');
    assert.deepStrictEqual(p.events[1].extra, ['0 SOUR @S1@', '1 NOTE Shared', '2 CONT note']);
    assert.strictEqual(p.events[2].type, 'NATI');
    assert.deepStrictEqual(p.notes, ['Shared\nnote']);
    assert.strictEqual(x.family('F1').events[0].value, 'Civil');
    assert.deepStrictEqual(x.meta.headExtra, ['0 COPR Example']);
  };
  check(t);
  check(open(exportGedcom7(t)));
});

test('the header\'s copyright, language and note are kept when saving', () => {
  const out = exportGedcom7(open(TEXT)).split('\r\n');
  for (const l of ['1 COPR Fictional test data: no real people', '1 LANG en', '1 SUBM @U1@']) assert.ok(out.includes(l), l);
});

test('private people are left out even when living people are hidden too', () => {
  const t = open(TEXT), p = tagged(t, 'private person');
  assert.ok(t.isLiving(p));
  for (const text of [exportGedcom7(t.privatizedCopy(), { excludePrivate: true }), exportGedcom(t.privatizedCopy(), { excludePrivate: true })]) {
    assert.ok(!text.includes('0 @' + p.id + '@ INDI'));
    const back = open(text);
    assert.deepStrictEqual(back.checkLinks(), []);
    for (const q of t.people()) if (t.isLiving(q) && back.person(q.id)) assert.deepStrictEqual([back.person(q.id).events, back.person(q.id).names[0].given], [[], 'Living'], q.id);
  }
});

test('a family whose members are all private is left out with them', () => {
  const t = new Tree();
  const a = t.addPerson({ private: true }), b = t.addPerson({ private: true }), c = t.addPerson({});
  const f = t.addFamily(a, b);
  t.updateFamily(f, { events: [{ type: 'MARR', date: '1900', place: 'Elmsworth' }] });
  const text = exportGedcom7(t, { excludePrivate: true });
  assert.ok(!text.includes('Elmsworth') && !text.includes(' FAM') && text.includes('@' + c + '@ INDI'));
});

test('dates before the common era and in the Julian calendar sort, show and save', () => {
  for (const [typed, stored, shown, year] of [['abt 44 BC', 'ABT 44 BCE', 'abt 44 BCE', -44], ['5 Mar 1700 (Julian)', 'JULIAN 5 MAR 1700', '5 Mar 1700 (Julian)', 1700]]) {
    assert.deepStrictEqual([Dates.normalize(typed), Dates.display(stored), Dates.year(stored), Dates.normalize(shown)], [stored, shown, year, stored]);
    assert.deepStrictEqual(Dates.toGed7(stored), { date: stored, phrase: '' });
  }
  assert.ok(Dates.compare('44 BCE', '20 BCE') < 0 && Dates.compare('1 BCE', '800') < 0);
  assert.strictEqual(Dates.sortKey('JULIAN 5 MAR 1700'), Dates.sortKey('16 MAR 1700') );
  const t = open(TEXT), p = tagged(t, 'date "44 BCE"');
  assert.strictEqual(t.lifespan(p), '44 BCE–20 BCE');
  assert.strictEqual(Dates.parse('Vancouver BC').kind, 'text');
});

test('a photo file name with a stray "%" does not stop the screen', () => {
  assert.strictEqual(MediaFiles.name('media/50% off.jpg'), '50% off.jpg');
  assert.strictEqual(MediaFiles.toPath('media/50% off.jpg'), 'media\\50% off.jpg');
});

test('a guardian counts like a foster parent, not a step-parent', () => {
  const t = open(TEXT), g = tagged(t, 'guardian (other link type)');
  assert.strictEqual(t.relationship(g.id, t.parentFamilies(g.id)[0].father.id).term, 'foster father');
});

test('a step-parent who married a birth parent is listed once, without repeating the birth parent', () => {
  const t = open(TEXT), hazel = tagged(t, 'step-child link');
  const [birth, step] = t.parentFamilies(hazel.id);
  const shared = [birth.father, birth.mother].find(x => x && [step.father, step.mother].includes(x));
  const other = [step.father, step.mother].find(x => x !== shared);
  const sets = t.parentSets(hazel.id);
  assert.deepStrictEqual(sets.map(s => [s.fam, s.added.map(a => [a.fam, a.pedi, a.parent.id])]), [[birth.fam, [[step.fam, 'step', other.id]]]]);
  // On the step-parent's own page the child is still a step-child of that family
  assert.deepStrictEqual(t.addedParents(hazel.id, other.id), []);
  // Adoptive parents and separate birth parents stay two sets; a foster-only child keeps the foster set
  assert.strictEqual(t.parentSets(tagged(t, 'adopted, with birth parents too').id).length, 2);
  assert.strictEqual(t.parentSets(tagged(t, 'foster child').id).length, 1);
  // With the step family as the main set, both sets are kept
  hazel.famc.forEach(fc => { fc.primary = fc.fam === step.fam; });
  assert.deepStrictEqual(t.parentSets(hazel.id).map(s => s.fam), [step.fam, birth.fam]);
});
