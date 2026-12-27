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
  assert.deepStrictEqual(again.snapshot().people.I670, t.snapshot().people.I670);
});
function FT_name(n) { return require('../src/js/model.js').formatName(n); }

test('when a record was last changed: the time stays the same, and is not made up if the file does not say', () => {
  const { exportGedcom7, readTreeFile } = require('../src/js/gedcom7.js');
  const zone = process.env.TZ;
  process.env.TZ = 'America/Vancouver';
  try {
    assert.strictEqual(new Date('2020-01-01T00:00:00Z').getHours(), 16, 'the time zone is in use');
    const ged = ['0 HEAD', '1 GEDC', '2 VERS 5.5.1', '1 CHAR UTF-8',
      '0 @I1@ INDI', '1 NAME Ann /Example/', '1 FAMS @F1@', '1 CHAN', '2 DATE 16 MAY 2022', '3 TIME 00:18:17', '1 OBJE', '2 FILE C:\\Photos\\ann.jpg',
      '0 @I2@ INDI', '1 NAME Bob /Example/', '1 FAMS @F1@',
      '0 @F1@ FAM', '1 HUSB @I2@', '1 WIFE @I1@', '0 TRLR'].join('\n');
    const t = new Tree(readTreeFile(ged).data);
    assert.strictEqual(new Date(t.person('I1').changed).getHours(), 0, 'shown as it was written');
    const chan = (text) => (text.replace(/\r/g, '').match(/1 CHAN\n2 DATE .*\n3 TIME .*/g) || []).map(x => x.split('\n').slice(1).join(' '));
    // only the one date that was in the file, and the same after saving and opening it in either format
    const same = ['2 DATE 16 MAY 2022 3 TIME 00:18:17'];
    for (const write of [exportGedcom7, exportGedcom]) {
      const text = write(t);
      assert.deepStrictEqual(chan(text), same);
      assert.deepStrictEqual(chan(write(new Tree(readTreeFile(text).data))), same);
    }
    // a time known to be UTC stays UTC in GEDCOM 7, and is written as local time in 5.5.1, which can't say so
    t.person('I2').changed = '2022-05-16T03:00:00Z';
    assert.deepStrictEqual(chan(exportGedcom7(t)), [...same, '2 DATE 16 MAY 2022 3 TIME 03:00:00Z']);
    assert.deepStrictEqual(chan(exportGedcom(t)), [...same, '2 DATE 15 MAY 2022 3 TIME 20:00:00']);
    assert.strictEqual(new Tree(readTreeFile(exportGedcom7(t)).data).person('I2').changed, '2022-05-16T03:00:00Z');
    // a date with no time is that day everywhere
    t.person('I2').changed = '2022-05-16T00:00:00Z';
    assert.deepStrictEqual(chan(exportGedcom(t)), [...same, '2 DATE 16 MAY 2022 3 TIME 00:00:00']);
    // an edit is dated as usual
    t.updatePerson('I2', { title: 'Dr' });
    assert.match(t.person('I2').changed, /Z$/);
    assert.ok(Date.now() - new Date(t.person('I2').changed) < 60000);
  } finally {
    if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone;
  }
});

const { exportGedcom7, readTreeFile } = require('../src/js/gedcom7.js');
const old = (...body) => ['0 HEAD', '1 GEDC', '2 VERS 5.5.1', '1 CHAR UTF-8', ...body, '0 TRLR'].join('\n');
const flat = (text) => text.replace(/\r\n/g, '\n');
/** The tree in a 5.5.1 file, and the GEDCOM 7 file it is saved as */
const convert = (...body) => { const r = importGedcom(old(...body)), t = new Tree(r.data); return { t, report: r.report, text: flat(exportGedcom7(t)) }; };

test('the time a GEDCOM 5.5.1 export takes grows with the tree, not with its square', () => {
  const t = new Tree();
  t.change('Add', () => { for (let i = 0; i < 6000; i++) t.addPerson({ names: [{ type: 'birth', given: 'Ann', surname: 'Example' }], events: [{ type: 'BIRT', date: '1850' }] }); });
  const start = Date.now();
  exportGedcom(t, { simplified: false });
  assert.ok(Date.now() - start < 1500, (Date.now() - start) + ' ms');
});

test('how an associated person is related is written in words, and read back', () => {
  const t = new Tree(readTreeFile(['0 HEAD', '1 GEDC', '2 VERS 7.0', '0 @I1@ INDI', '1 NAME Ann /Example/', ...['GODP', 'NGHBR', 'WITN', 'MULTIPLE', 'CLERGY'].flatMap(x => ['1 ASSO @I2@', '2 ROLE ' + x]),
    '1 ASSO @I2@', '2 ROLE GODP', '3 PHRASE Godmother', '0 @I2@ INDI', '1 NAME Bob /Example/', '0 TRLR'].join('\n')).data);
  const text = exportGedcom(t, { simplified: false });
  assert.deepStrictEqual(text.match(/(?<=2 RELA ).+(?=\r)/g), ['Godparent', 'Neighbour', 'Witness', 'Multiple birth', 'Clergy', 'Godmother']);
  assert.deepStrictEqual(exportGedcom7(new Tree(importGedcom(text).data)).match(/(?<=2 ROLE ).+(?=\r)/g), ['GODP', 'NGHBR', 'WITN', 'MULTIPLE', 'CLERGY', 'GODP']);
});

test('an emoji where a long line is split is not lost', () => {
  for (const note of ['x'.repeat(199) + '\u{1F600}zz', 'x'.repeat(196) + '\u{1F600}\u{1F600}    zz', '\u{1F600} '.repeat(150) + 'end', 'x' + '\u{1F600}'.repeat(300)]) {
    const t = new Tree(), id = t.addPerson({ names: [{ type: 'birth', given: 'A', surname: 'B' }], notes: [note] });
    for (const simplified of [true, false]) assert.strictEqual(new Tree(importGedcom(exportGedcom(t, { simplified })).data).person(id).notes[0], note);
  }
});

test('a title on the NAME line as well as in NPFX is only read once', () => {
  const name = (...lines) => { const n = convert('0 @I1@ INDI', ...lines).t.person('I1').names[0]; return [n.prefix, n.given, n.surname, n.suffix, !!n.surnameFirst]; };
  assert.deepStrictEqual(name('1 NAME Rev. Tom /Oak/ Jr', '2 NPFX Rev.', '2 GIVN Tom', '2 SURN Oak', '2 NSFX Jr'), ['Rev.', 'Tom', 'Oak', 'Jr', false]);
  assert.deepStrictEqual(name('1 NAME Dr. /Oak/', '2 NPFX Dr.'), ['Dr.', '', 'Oak', '', false]);
  assert.deepStrictEqual(name('1 NAME Dr. /Oak/ Jr', '2 NPFX Dr.'), ['Dr.', '', 'Oak', 'Jr', false]);
  assert.deepStrictEqual(name('1 NAME Dr. /Lam/ Mei-ling', '2 NPFX Dr.', '2 GIVN Mei-ling'), ['Dr.', 'Mei-ling', 'Lam', '', true]);
  assert.deepStrictEqual(name('1 NAME Rev. Ann-Anna /Oak/', '2 NPFX Rev.', '2 GIVN Ann/Anna'), ['Rev.', 'Ann/Anna', 'Oak', '', false]);
  // not on the NAME line, or part of the given name: as before
  assert.deepStrictEqual(name('1 NAME Tom /Oak/', '2 NPFX Rev.'), ['Rev.', 'Tom', 'Oak', '', false]);
  assert.deepStrictEqual(name('1 NAME Drew /Oak/', '2 NPFX Dr'), ['Dr', 'Drew', 'Oak', '', false]);
  assert.deepStrictEqual(name('1 NAME Dean Paul /Oak/', '2 NPFX Dean', '2 GIVN Dean Paul'), ['Dean', 'Dean Paul', 'Oak', '', false]);
});

test('every "@" that is doubled in a 5.5.1 file is read as one', () => {
  const { t, text } = convert('0 @I1@ INDI', '1 NAME Kim /Example/', '1 RESI', '2 EMAIL kim@@example.com', '1 NOTE @@home, a@', '2 CONC @b.org', '2 CONT @@c', '1 NOTE @@I1@@');
  assert.deepStrictEqual(t.person('I1').notes, ['@home, a@b.org\n@c', '@@I1@@']); // the last must not become a link
  assert.match(text, /^2 EMAIL kim@example\.com$/m);
  // whatever is typed here comes back from a 5.5.1 export
  const all = ['a@b.org', '@home', 'a@@b', '@@x', '@@@', 'x'.repeat(199) + '@@y', 'x'.repeat(200) + '@y'], t2 = new Tree(), id = t2.addPerson({ names: [{ type: 'birth', given: 'A', surname: 'B' }], notes: all });
  assert.deepStrictEqual(new Tree(importGedcom(exportGedcom(t2, { simplified: false })).data).person(id).notes, all);
  // GEDCOM 7 only doubles the first
  assert.deepStrictEqual(new Tree(readTreeFile(exportGedcom7(t2)).data).person(id).notes, all);
});

test('details of a 5.5.1 file the program has no box for are kept', () => {
  const { t, report, text } = convert('0 @I1@ INDI', '1 NAME Jan /van der Berg/', '2 SPFX van der', '2 SURN Berg', '1 NAME John /Berg/', '2 TYPE immigrant', '1 NAME Jack /Berg/', '2 TYPE stage name',
    '1 BIRT', '2 DATE 1850', '2 PLAC Elmsworth', '2 PLAC Oakham', '2 NOTE Born at home', '3 SOUR @S1@', '1 FAMS @F1@', '2 NOTE spouse link note', '1 CHAN', '2 DATE 1 JAN 2020', '2 NOTE change note',
    '0 @I2@ INDI', '1 NAME Kit /Berg/', '1 FAMC @F1@', '2 PEDI adopted', '2 _PRIMARY Y', '2 STAT proven', '2 NOTE child link note', '1 NOTE @N1@',
    '0 @F1@ FAM', '1 HUSB @I1@', '1 CHIL @I2@', '1 NOTE Family note', '2 SOUR @S2@', '1 CHAN', '2 DATE 1 JAN 2020', '2 NOTE family change note',
    '0 @N1@ NOTE Shared note', '1 SOUR @S3@', '1 REFN 77', '0 @N2@ NOTE Unused note', '0 @S1@ SOUR', '1 TITL One', '0 @S2@ SOUR', '1 TITL Two', '0 @S3@ SOUR', '1 TITL Three',
    '0 @M1@ OBJE', '1 FILE a.jpg', '2 FORM jpg', '1 FILE b.jpg', '2 FORM jpg', '0 @I3@ INDI', '1 NAME Pat /Berg/', '1 OBJE @M1@');
  for (const part of ['1 NAME Jan /van der Berg/\n2 SPFX van der\n2 SURN Berg\n', '1 NAME John /Berg/\n2 TYPE IMMIGRANT\n', '1 NAME Jack /Berg/\n2 TYPE OTHER\n3 PHRASE stage name\n', '2 PLAC Oakham\n', '1 FAMS @F1@\n2 NOTE spouse link note\n',
    '1 FAMC @F1@\n2 PEDI ADOPTED\n2 STAT PROVEN\n2 NOTE child link note\n', '2 NOTE change note\n', '2 NOTE family change note\n', '0 @N2@ SNOTE Unused note\n', '1 FILE b.jpg\n2 FORM image/jpeg\n']) assert.ok(text.includes(part), part);
  assert.strictEqual(text.match(/SPFX/g).length, 1);
  assert.deepStrictEqual([t.event(t.person('I1'), 'BIRT'), t.family('F1'), t.person('I2')].map(x => x.citations.map(c => c.source)), [['S1'], ['S2'], ['S3']]);
  assert.deepStrictEqual(report.skipped, { 'SNOTE record (kept)': 1, 'shared note REFN': 1 }); // there is no place for that number, so it is said
  // and nothing changes once it is a GEDCOM 7 file; 5.5.1 has the usual words again
  assert.strictEqual(flat(exportGedcom7(new Tree(readTreeFile(text).data))), text);
  const back = flat(exportGedcom(t, { simplified: false }));
  assert.ok(back.includes('0 @N2@ NOTE Unused note\n') && back.includes('1 NAME Jack /Berg/\n2 TYPE aka\n1 BIRT') && !back.includes('PHRASE'), back);
});

test('the kind of the main name is written the 5.5.1 way', () => {
  for (const [type, out] of [['stage name', 'stage name'], ['Immigrant', 'immigrant'], ['married', 'married']]) {
    const { t, text } = convert('0 @I1@ INDI', '1 NAME Ann /Berg/', '2 TYPE ' + type, '2 _X kept');
    for (const simplified of [true, false]) {
      const back = flat(exportGedcom(t, { simplified }));
      assert.ok(back.includes('1 NAME Ann /Berg/\n2 TYPE ' + out + '\n2 _X kept\n') && !back.includes('PHRASE'), back);
      assert.strictEqual(flat(exportGedcom7(new Tree(importGedcom(back).data))).match(/1 NAME[^]*?_X/)[0], text.match(/1 NAME[^]*?_X/)[0]);
    }
  }
});

test('two records with the same number, or none, are all kept', () => {
  for (const version of ['5.5.1', '7.0']) {
    const r = readTreeFile(['0 HEAD', '1 GEDC', '2 VERS ' + version, '0 @I1@ INDI', '1 NAME Ann /One/', '1 FAMS @F1@', '0 @I1@ INDI', '1 NAME Ben /Two/', '0 INDI', '1 NAME Cat /Three/', '0 INDI', '1 NAME Dan /Four/', '0 @I2@ INDI', '1 NAME Eve /Five/',
      '0 @F1@ FAM', '1 WIFE @I1@', '0 @S1@ SOUR', '1 TITL First', '0 @S1@ SOUR', '1 TITL Second', '0 @M1@ OBJE', '1 FILE a.jpg', '0 @M1@ OBJE', '1 FILE b.jpg', '0 TRLR'].join('\n')), t = new Tree(r.data);
    assert.deepStrictEqual(t.people().map(p => p.names[0].given).sort(), ['Ann', 'Ben', 'Cat', 'Dan', 'Eve']);
    assert.deepStrictEqual([t.displayName('I1'), t.displayName('I2'), t.family('F1').wife], ['Ann One', 'Eve Five', 'I1']); // the first keeps its number and its links
    assert.deepStrictEqual(Object.values(t.data.sources).map(s => s.title), ['First', 'Second']);
    assert.ok(t.data.meta.gedcomExtra.includes('1 FILE b.jpg'));
    assert.match(r.report.lost.join(), /^5 records had no number, or the same number/);
    const text = exportGedcom7(t), again = readTreeFile(text);
    assert.strictEqual(new Tree(again.data).count, 5);
    assert.deepStrictEqual(again.report.lost, []); // said once, not each time the saved file is opened
    const xrefs = text.match(/^0 @[^@]+@/gm);
    assert.strictEqual(new Set(xrefs).size, xrefs.length);
  }
});

test('a source is never given the number of a submitter that is kept', () => {
  const { t, text } = convert('1 SUBM @S1@', '0 @S1@ SUBM', '1 NAME Ann Example', '0 @I1@ INDI', '1 NAME Bob /Example/', '1 SOUR @SRC1@', '0 @SRC1@ SOUR', '1 TITL Register', '0 @S4@ SOUR', '1 TITL Letter');
  assert.deepStrictEqual(Object.values(t.data.sources).map(s => [s.id, s.title]).sort(), [['S2', 'Register'], ['S4', 'Letter']].sort());
  assert.match(text, /^1 SUBM @S1@$/m);
  // the same number for both in the file: the submitter keeps it, and so do the links to them
  const both = convert('1 SUBM @S1@', '0 @S1@ SUBM', '1 NAME Ann Example', '0 @I1@ INDI', '1 NAME Bob /Example/', '1 SOUR @S1@', '0 @S1@ SOUR', '1 TITL Register');
  assert.match(both.text, /^1 SUBM @S1@$/m);
  assert.strictEqual(both.t.source(both.t.person('I1').citations[0].source).title, 'Register');
  assert.strictEqual(both.text.match(/^0 @S1@/gm).length, 1);
});
