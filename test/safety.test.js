/* Ways a tree could once be damaged, or say more than it should when shared. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { Tree } = require('../src/js/model.js');
const { exportGedcom } = require('../src/js/gedcom-export.js');
const { exportGedcom7, readTreeFile } = require('../src/js/gedcom7.js');
const Dates = require('../src/js/dates.js');

const TEXT = fs.readFileSync(path.join(__dirname, 'test-tree.ged'), 'utf8');
const open = (text) => new Tree(readTreeFile(text).data);
const person = (given, more) => Object.assign({ names: [{ type: 'birth', given, surname: 'Example', prefix: '', suffix: '' }] }, more);
const formats = { 'GEDCOM 7': exportGedcom7, '5.5.1': (t, o) => exportGedcom(t, { simplified: false, ...o }), '5.5.1 simplified': (t, o) => exportGedcom(t, o) };

test('unusual line breaks in pasted text can be saved and opened again', () => {
  const t = new Tree(), note = 'one\u2028two\u2029three\u0085four';
  t.addPerson(person('Ann', { notes: [note], extra: ['0 _OTHER five\u2028six'] }));
  t.person('I1').extra = ['0 _OTHER five\u2028six'];
  for (const [name, write] of Object.entries(formats)) {
    const p = open(write(t)).person('I1');
    assert.deepStrictEqual([p.notes, p.extra], [[note.replace('\u0085', '\n')], ['0 _OTHER five\u2028six']], name);
  }
});

test('a damaged line does not stop a file opening, and its text is kept', () => {
  for (const version of ['5.5.1', '7.0']) {
    const r = readTreeFile(['0 HEAD', '1 GEDC', '2 VERS ' + version, '0 @I1@ INDI', '1 NAME Ann /Example/', '1 SEX F', 'loose words', '1 NOTE first',
      'second', '1850 was a good year', '1 BIRT', '3 DATE 1850', '0 @I2@ INDI', '1 NAME Bob /Example/', '0 TRLR', '\x1a'].join('\r\n'));
    const t = new Tree(r.data), p = t.person('I1');
    assert.strictEqual(r.report.damaged, 4);
    assert.deepStrictEqual([p.sex, p.notes, p.events], ['F', ['loose words', 'first\nsecond\n1850 was a good year'], [{ type: 'BIRT', date: '1850' }]]);
    assert.strictEqual(t.displayName('I2'), 'Bob Example');
  }
  assert.strictEqual(readTreeFile(TEXT).report.damaged, 0);
});

test('a date that cannot be right is kept as typed, not half read', () => {
  for (const s of ['1947-13-05', '1947-00-05', '1947-01-32', '12 1950']) {
    assert.deepStrictEqual([Dates.normalize(s), Dates.display(s), Dates.parse(s).kind], [s, s, 'text'], s);
  }
  assert.strictEqual(Dates.normalize('1947-12-05'), '5 DEC 1947');
  const ok = (s) => Dates.parse(s).valid;
  assert.deepStrictEqual(['29 FEB 1900', '29 FEB 1901', '31 JUN 1947', 'BET 1 JAN 1900 AND 31 FEB 1900'].map(ok), [false, false, false, false]);
  assert.deepStrictEqual(['29 FEB 2000', '29 FEB 1904', '29 FEB 1700', '29 FEB', '30 JUN 1947'].map(ok), [true, true, true, true, true]);
});

test('the couple in a family can change places, or be changed, without losing anyone', () => {
  const t = new Tree();
  const [a, b, c, kid] = ['Ann', 'Bob', 'Cat', 'Kit'].map(n => t.addPerson(person(n)));
  const f = t.addFamily(a, b);
  t.addChild(f, kid);
  const save = (husband, wife, children) => {
    t.saveFamily(f, { events: [], notes: [], notMarried: false, husband, wife, children: children || [{ id: kid, pedi: 'birth' }] });
    assert.deepStrictEqual([t.family(f).husband, t.family(f).wife, t.checkLinks()], [husband, wife, []]);
  };
  save(b, a);
  assert.deepStrictEqual([t.person(a).fams, t.person(b).fams, t.family(f).children], [[f], [f], [kid]]);
  save(c, b); // Bob moves over and Cat replaces Ann
  assert.deepStrictEqual([t.person(a).fams, t.person(c).fams], [[], [f]]);
  save(null, b, [{ id: kid, pedi: 'adopted' }]);
  assert.strictEqual(t.childPedi(kid, f), 'adopted');
  for (let i = 0; i < 3; i++) t.undo();
  assert.deepStrictEqual([t.family(f).husband, t.family(f).wife], [a, b]);
});

test('hiding living people also leaves out whoever made the file', () => {
  const t = open(TEXT);
  t.person('I2').extra = [...(t.person('I2').extra || []), '0 SUBM @U1@'];
  for (const [name, write] of Object.entries(formats)) {
    const text = write(t.privatizedCopy());
    assert.ok(!/Submitter|SUBM|@U1@/.test(text), name);
    assert.ok(text.includes('0 @R1@ REPO'), name + ' keeps the other records');
    assert.deepStrictEqual(open(text).checkLinks(), [], name);
  }
  assert.ok(exportGedcom7(t).includes('Test Submitter'), 'saving still keeps it');
});

test('leaving out a private person leaves out the details of their marriage', () => {
  const t = new Tree();
  const a = t.addPerson(person('Ann')), b = t.addPerson(person('Secretman', { private: true })), kid = t.addPerson(person('Kit'));
  const f = t.addFamily(b, a);
  t.addChild(f, kid);
  t.updateFamily(f, { events: [{ type: 'MARR', date: '1 MAY 1900', place: 'Elmsworth', note: 'Secretman wore blue' }], notes: ['Secretman again'] });
  t.data.media.M1 = { id: 'M1', file: 'media/wedding.jpg', form: 'image/jpeg', title: 'Secretman wedding' };
  t.family(f).media = [{ id: 'M1' }];
  for (const [name, write] of Object.entries(formats)) {
    const text = write(t, { excludePrivate: true });
    assert.ok(!/Secretman|Elmsworth|1900|wedding/.test(text), name);
    const back = open(text);
    assert.deepStrictEqual([back.family(f).wife, back.family(f).children], [a, [kid]], name);
    assert.ok(write(t).includes('Elmsworth'), name + ': kept when nobody is left out');
  }
});

const kept = (...more) => open(['0 HEAD', '1 GEDC', '2 VERS 7.0', ...more, '0 TRLR'].join('\n'));

test('what another program marked as confidential is left out, also when the program only keeps it', () => {
  const t = kept('0 @I1@ INDI', '1 NAME Ann /Example/', '1 DSCR Secret scar', '2 RESN confidential', '2 SOUR @S1@', '1 _TODO Secret plan', '2 RESN LOCKED, PRIVACY', '1 DSCR Tall', '2 NOTE Seen by all', '3 RESN CONFIDENTIAL', '1 FAMS @F1@',
    '0 @F1@ FAM', '1 WIFE @I1@', '1 _TODO Secret family', '2 RESN CONFIDENTIAL', '0 @S1@ SOUR', '1 TITL Secret papers');
  const before = JSON.stringify(t.data);
  for (const [name, write] of Object.entries(formats)) {
    const text = write(t, { excludePrivate: true });
    assert.ok(!text.includes('Secret'), name + text);
    assert.ok(/1 DSCR Tall/.test(text), name);
    assert.ok(write(t, {}).includes('Secret scar'), name + ': kept when nothing is left out');
  }
  assert.strictEqual(JSON.stringify(t.data), before);
});

test('leaving out a private family or photo leaves out what was kept about it elsewhere', () => {
  const t = kept('0 @I1@ INDI', '1 NAME Ann /Example/', '1 FAMS @F1@', '2 NOTE Secret note', '2 SOUR @S1@', '0 @I2@ INDI', '1 NAME Kit /Example/', '1 ADOP', '2 FAMC @F1@', '3 ADOP WIFE', '3 _WHY Secret reason', '1 FAMC @F1@',
    '0 @F1@ FAM', '1 RESN CONFIDENTIAL', '1 WIFE @I1@', '1 CHIL @I2@', '0 @S1@ SOUR', '1 TITL Secret papers');
  assert.ok(exportGedcom7(t).includes('Secret note'));
  for (const [name, write] of Object.entries(formats)) assert.ok(!write(t, { excludePrivate: true }).includes('Secret'), name);
});

test('hiding living people also hides what was kept about them on someone who has died', () => {
  const t = kept('0 @I1@ INDI', '1 NAME Ann /Example/', '1 DEAT', '2 DATE 1960', '2 ASSO @I2@', '3 PHRASE Secret witness', '1 ASSO @I2@', '2 PHRASE Secret friend', '2 SOUR @S1@', '1 ASSO @I3@', '2 PHRASE Old friend', '1 FAMS @F1@', '2 NOTE Secret note', '1 FAMS @F2@', '2 NOTE Old note',
    '0 @I2@ INDI', '1 NAME Cal /Example/', '1 BIRT', '2 DATE 1990', '1 FAMS @F1@', '0 @I3@ INDI', '1 NAME Bob /Example/', '1 DEAT', '2 DATE 1950', '1 FAMS @F2@',
    '0 @F1@ FAM', '1 HUSB @I2@', '1 WIFE @I1@', '0 @F2@ FAM', '1 HUSB @I3@', '1 WIFE @I1@', '0 @S1@ SOUR', '1 TITL Secret papers');
  const before = JSON.stringify(t.data);
  for (const [name, write] of Object.entries(formats)) {
    const text = write(t.privatizedCopy(2026));
    assert.ok(!text.includes('Secret'), name + text);
    assert.ok(text.includes('Old friend'), name);
  }
  assert.ok(exportGedcom7(t.privatizedCopy(2026)).includes('Old note'));
  assert.strictEqual(JSON.stringify(t.data), before);
});
