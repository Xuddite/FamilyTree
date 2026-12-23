/* Names, notes and families in GEDCOM 5.5.1 files, the kind older and other programs write. */
const test = require('node:test');
const assert = require('node:assert');
const { Tree } = require('../src/js/model.js');
const { importGedcom } = require('../src/js/gedcom-import.js');
const { exportGedcom } = require('../src/js/gedcom-export.js');

test('names from other programs: every nickname read, and a suffix written as NSFX plus TITL is not kept as a title', () => {
  const ged = ['0 HEAD', '1 GEDC', '2 VERS 5.5.1', '1 CHAR UTF-8',
    '0 @I1@ INDI', '1 NAME Thomas Edward /Hartley/', '2 GIVN Thomas Edward', '2 SURN Hartley', '2 NICK Tom', '2 NICK Ted', '1 SEX M',
    '0 @I2@ INDI', '1 NAME William /Carver/', '2 GIVN William', '2 SURN Carver', '2 NSFX III', '1 TITL III', '1 SEX M',
    '0 TRLR'].join('\n');
  const t = new Tree(importGedcom(ged).data);
  assert.strictEqual(t.displayName('I1'), 'Thomas Edward Hartley');
  assert.deepStrictEqual(t.person('I1').nicks, ['Tom', 'Ted']);
  // and both are written back
  const back = new Tree(importGedcom(exportGedcom(t)).data);
  assert.deepStrictEqual(back.person('I1').nicks, ['Tom', 'Ted']);
  assert.strictEqual(t.displayName('I2'), 'William Carver III');
  assert.strictEqual(t.person('I2').title, '');
});

test('long notes are split and rejoined', () => {
  const t = new Tree();
  const id = t.addPerson({ names: [{ type: 'birth', given: 'A', surname: 'B' }], notes: ['x'.repeat(450) + '\nsecond line'] });
  const back = new Tree(importGedcom(exportGedcom(t)).data);
  assert.strictEqual(back.person(id).notes[0], 'x'.repeat(450) + '\nsecond line');
});

test('a family with two HUSB (or two WIFE) lines keeps both people', () => {
  const ged = ['0 HEAD', '1 GEDC', '2 VERS 5.5.1', '1 CHAR UTF-8',
    '0 @I1@ INDI', '1 NAME Adam /A/', '1 SEX M', '1 FAMS @F1@',
    '0 @I2@ INDI', '1 NAME Ben /B/', '1 SEX M', '1 FAMS @F1@',
    '0 @F1@ FAM', '1 HUSB @I1@', '1 HUSB @I2@', '0 TRLR'].join('\n');
  const t = new Tree(importGedcom(ged).data);
  assert.deepStrictEqual(t.checkLinks(), []);
  const ids = Object.keys(t.data.people);
  const fam = t.spouseFamilies(ids[0])[0];
  assert.ok(fam.spouse, 'spouse kept');
  assert.notStrictEqual(fam.spouse.id, ids[0]);
  // round-trips through export
  const back = new Tree(importGedcom(exportGedcom(t)).data);
  assert.ok(back.spouseFamilies(Object.keys(back.data.people)[0])[0].spouse);
});

test('surname-first names survive export and import, both ways of writing them', () => {
  const t = new Tree();
  const id = t.addPerson({ sex: 'F', names: [
    { type: 'birth', given: 'Mei-ling', surname: 'Lam', surnameFirst: true },
    { type: 'aka', given: '美玲', surname: '林', surnameFirst: true }] });
  // Simplified: usual NAME line plus a marker
  const old = exportGedcom(t);
  assert.match(old, /1 NAME Mei-ling \/Lam\/\r?\n2 _NAMEORDER SURNAME_FIRST/);
  assert.match(old, /2 _AKA 林美玲/);
  const back = new Tree(importGedcom(old).data);
  assert.strictEqual(back.displayName(id), 'Lam Mei-ling');
  // Standard GEDCOM: surname written first on the NAME line
  const std = exportGedcom(t, { simplified: false });
  assert.match(std, /1 NAME \/Lam\/ Mei-ling\r?\n2 GIVN Mei-ling\r?\n2 SURN Lam/);
  const back2 = new Tree(importGedcom(std).data);
  assert.strictEqual(back2.displayName(id), 'Lam Mei-ling');
  assert.deepStrictEqual(back2.person(id).names[1], { type: 'aka', given: '美玲', surname: '林', prefix: '', suffix: '', surnameFirst: true });
});

test('a NAME line starting with the surname is read as surname first, but "/Smith/ Jr" is still a suffix', () => {
  const { splitName } = require('../src/js/gedcom-import.js');
  assert.deepStrictEqual(splitName('/Lam/ Mei-ling'), { given: 'Mei-ling', surname: 'Lam', suffix: '', surnameFirst: true });
  assert.deepStrictEqual(splitName('/Lam/ Mei-ling Jr', 'Mei-ling'), { given: 'Mei-ling', surname: 'Lam', suffix: 'Jr', surnameFirst: true });
  assert.deepStrictEqual(splitName('/Smith/ Jr'), { given: '', surname: 'Smith', suffix: 'Jr' });
  assert.deepStrictEqual(splitName('John /Smith/ III'), { given: 'John', surname: 'Smith', suffix: 'III' });
});

test('every field another program may fill in is read, and written back the same way', () => {
  // As another program writes it with every box filled in (contact details trimmed)
  const person = ['0 @I670@ INDI', '1 NAME Test /Test/', '2 NICK Nick', '2 _AKA Aka', '2 FONE Fone', '2 ROMN Romn',
    '2 _MARNM Marnm', '2 NPFX Dr', '2 NSFX Jr', '1 DEAT', '2 DATE 1 JAN 2000', '2 PLAC Here', '2 CAUS Fever',
    '1 DSCR Tall', '1 _STAT Never Married', '1 REFN 42', '1 _FSFTID LRPW-WQQ', '1 PHON +1-234-567-8900'];
  const ged = ['0 HEAD', '1 GEDC', '2 VERS 5.5.1', '1 CHAR UTF-8', ...person, '0 TRLR'].join('\n');
  const t = new Tree(importGedcom(ged).data);
  const p = t.person('I670');
  assert.deepStrictEqual(p.names.map(n => [n.type, FT_name(n)]),
    [['birth', 'Dr Test Test Jr'], ['aka', 'Aka'], ['phonetic', 'Fone'], ['romanized', 'Romn'], ['married', 'Marnm']]);
  assert.strictEqual(t.event(p, 'DEAT').cause, 'Fever');
  assert.strictEqual(p.description, 'Tall');
  assert.strictEqual(p.neverMarried, true);
  assert.strictEqual(p.refn, '42');
  assert.strictEqual(p.fsid, 'LRPW-WQQ');
  assert.deepStrictEqual(p.extra, ['0 PHON +1-234-567-8900']); // contact details are kept as they were
  const out = exportGedcom(t);
  for (const line of ['2 FONE Fone', '2 ROMN Romn', '2 CAUS Fever', '1 DSCR Tall', '1 _STAT Never Married', '1 REFN 42', '1 _FSFTID LRPW-WQQ', '1 PHON +1-234-567-8900']) {
    assert.ok(out.split(/\r?\n/).includes(line), 'missing ' + line);
  }
  // and back again unchanged
  const again = new Tree(importGedcom(out).data);
  assert.deepStrictEqual(again.snapshot().people.I670, Object.assign(t.snapshot().people.I670, { changed: again.snapshot().people.I670.changed }));
});
function FT_name(n) { return require('../src/js/model.js').formatName(n); }
