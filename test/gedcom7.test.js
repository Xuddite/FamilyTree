/* GEDCOM 7: the program's own file format.
 * Every file written here is checked against the rules of the FamilySearch GEDCOM 7.0 specification,
 * and must read back into exactly the same tree.
 * Set FT_TREE to a .ftree or .ged file to also round-trip a real tree (default: B:/Documents/MyTree.ftree). */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { Tree, formatName } = require('../src/js/model.js');
const { parseLines } = require('../src/js/gedcom-import.js');
const { exportGedcom7, readTreeFile, gedcomVersion, EXT } = require('../src/js/gedcom7.js');
const Dates = require('../src/js/dates.js');

/** Check text against the GEDCOM 7 rules the program relies on. Returns a list of problems. */
function check7(text) {
  const problems = [];
  const bad = (n, msg) => problems.push(`line ${n}: ${msg}`);
  const raw = text.split(/\r\n/);
  if (raw[raw.length - 1] === '') raw.pop();
  if (raw[0] !== '0 HEAD') problems.push('does not start with 0 HEAD');
  if (raw[raw.length - 1] !== '0 TRLR') problems.push('does not end with 0 TRLR');
  const LINE = /^(0|[1-9]\d*) (?:(@[A-Z0-9_]+@) )?([A-Z][A-Z0-9_]*|_[A-Z0-9_]+)(?: (.+))?$/;
  const xrefs = new Set();
  let prev = -1;
  raw.forEach((l, i) => {
    const m = LINE.exec(l);
    if (!m) return bad(i + 1, 'not a valid line: ' + l);
    const lvl = +m[1];
    if (lvl > prev + 1) bad(i + 1, 'level jumps');
    prev = lvl;
    if (m[3] === 'CONC') bad(i + 1, 'CONC is not GEDCOM 7');
    if (m[2]) { if (lvl) bad(i + 1, 'xref on a substructure'); if (xrefs.has(m[2])) bad(i + 1, 'duplicate xref'); xrefs.add(m[2]); }
    if (/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(l)) bad(i + 1, 'banned character');
  });
  // A value starting with "@" is a pointer to a record in the file (or @VOID@), unless the "@" is doubled
  raw.forEach((l, i) => {
    const v = (LINE.exec(l) || [])[4];
    if (!v || !v.startsWith('@') || v.startsWith('@@')) return;
    if (!/^@[A-Z0-9_]+@$/.test(v)) bad(i + 1, 'a value starting with @ must be a pointer');
    else if (v !== '@VOID@' && !xrefs.has(v)) bad(i + 1, 'pointer to nothing: ' + v);
  });
  const roots = parseLines(text);
  const head = roots[0];
  const schema = new Set((head.children.find(c => c.tag === 'SCHMA') || { children: [] }).children.map(c => c.value.split(' ')[0]));
  const ONE = { INDI: ['SEX', 'RESN'], NAME: ['TYPE', 'NPFX', 'GIVN', 'SURN', 'NSFX'], EVENT: ['DATE', 'PLAC', 'CAUS', 'TYPE'], FAM: ['HUSB', 'WIFE', 'RESN'] };
  const EVENTS = new Set(['ADOP', 'BAPM', 'BARM', 'BASM', 'BIRT', 'BLES', 'BURI', 'CENS', 'CHR', 'CHRA', 'CONF', 'CREM', 'DEAT', 'EMIG', 'FCOM', 'GRAD',
    'IMMI', 'NATU', 'ORDN', 'PROB', 'RETI', 'WILL', 'EVEN', 'FACT', 'CAST', 'DSCR', 'EDUC', 'IDNO', 'NATI', 'NCHI', 'NMR', 'OCCU', 'PROP', 'RELI', 'RESI',
    'SSN', 'TITL', 'ANUL', 'DIV', 'DIVF', 'ENGA', 'MARB', 'MARC', 'MARL', 'MARR', 'MARS']);
  const once = (node, tags, where) => {
    for (const t of tags) if (node.children.filter(c => c.tag === t).length > 1) bad(node.line, `more than one ${t} in ${where}`);
  };
  const walk = (node, parent) => {
    if (node.tag !== 'TRLR' && node.tag !== 'HEAD' && node.value === '' && !node.children.length) bad(node.line, `${node.tag} has no payload and no substructures`);
    // Other programs' private tags may be undeclared (allowed, though not recommended); ours are always declared
    if (EXT[node.tag] && !schema.has(node.tag)) bad(node.line, `${node.tag} is not declared in SCHMA`);
    if (node.tag === 'DATE' && parent && parent.tag !== 'CHAN' && parent.tag !== 'HEAD') {
      if (node.value ? !Dates.isGed7Date(node.value) : !node.children.some(c => c.tag === 'PHRASE')) bad(node.line, 'not a GEDCOM 7 date: ' + node.value);
    }
    if (node.tag === 'SEX' && !/^[MFXU]$/.test(node.value)) bad(node.line, 'SEX ' + node.value);
    if (node.tag === 'PEDI' && !['ADOPTED', 'BIRTH', 'FOSTER', 'SEALING', 'OTHER'].includes(node.value)) bad(node.line, 'PEDI ' + node.value);
    if (node.tag === 'RESN' && !node.value.split(/, */).every(v => ['CONFIDENTIAL', 'LOCKED', 'PRIVACY'].includes(v))) bad(node.line, 'RESN ' + node.value);
    if (node.tag === 'TYPE' && parent && parent.tag === 'NAME' && !['AKA', 'BIRTH', 'IMMIGRANT', 'MAIDEN', 'MARRIED', 'PROFESSIONAL', 'OTHER'].includes(node.value)) bad(node.line, 'NAME.TYPE ' + node.value);
    if (node.tag === 'NO' && !EVENTS.has(node.value)) bad(node.line, 'NO ' + node.value);
    if ((node.tag === 'EVEN' || node.tag === 'FACT') && parent && ['INDI', 'FAM'].includes(parent.tag) && !node.children.some(c => c.tag === 'TYPE')) bad(node.line, node.tag + ' without TYPE');
    if (parent && parent.tag === 'INDI' && ['ADDR', 'PHON', 'EMAIL', 'WWW', 'FAX'].includes(node.tag)) bad(node.line, node.tag + ' is not allowed directly on a person');
    if (node.tag === 'INDI' || node.tag === 'FAM') once(node, ONE[node.tag], node.tag);
    if (node.tag === 'NAME') once(node, ONE.NAME, 'NAME');
    if (parent && ['INDI', 'FAM'].includes(parent.tag) && EVENTS.has(node.tag)) once(node, ONE.EVENT, node.tag);
    for (const c of node.children) walk(c, node);
  };
  for (const r of roots) walk(r, null);
  if (!head.children.some(c => c.tag === 'GEDC' && c.children.some(v => v.tag === 'VERS' && v.value === '7.0'))) problems.push('no GEDC.VERS 7.0');
  return problems;
}

/** Field-by-field differences between two trees (as saved), ignoring nothing. */
function differences(t1, t2) {
  const a = JSON.parse(t1.serialize()), b = JSON.parse(t2.serialize());
  const out = [];
  const cmp = (x, y, path) => {
    if (JSON.stringify(x) === JSON.stringify(y)) return;
    if (x && y && typeof x === 'object' && typeof y === 'object') { for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) cmp(x[k], y[k], path + '.' + k); }
    else out.push(`${path}: ${JSON.stringify(x)} -> ${JSON.stringify(y)}`);
  };
  cmp(a, b, '');
  return out;
}

function roundTrip(t) {
  const text = exportGedcom7(t);
  const r = readTreeFile(text);
  assert.strictEqual(r.kind, 'ged7');
  return { text, back: new Tree(r.data), report: r.report };
}

/** A small tree using every feature the program has. */
function everything() {
  const t = new Tree(Tree.emptyData('Test tree'));
  const lily = t.addPerson({ sex: 'F', nick: 'Lily', refn: '27', fsid: 'ABCD-123', tags: ['Hong Kong', 'To research'],
    description: 'Short\nblack hair', private: true,
    names: [
      { type: 'birth', given: 'Mei-ling', surname: 'Lam', surnameFirst: true },
      { type: 'aka', given: '美玲', surname: '林', surnameFirst: true },
      { type: 'romanized', given: 'Mei-ling', surname: 'Lam', surnameFirst: true },
      { type: 'phonetic', given: 'May-ling', surname: 'Lahm' },
      { type: 'married', given: 'Lily', surname: 'Whitmore' }],
    events: [
      { type: 'BIRT', date: '21 MAR 1692/93', place: 'Hong Kong', note: '@home\nsecond line' },
      { type: 'CHR', date: '27 AUG' },
      { type: 'MILI', date: 'ABT 1715', value: 'Army' },
      { type: 'DIV', date: '1720' },
      { type: 'OCCU', value: 'Teacher', date: 'FROM 1700 TO 1710' },
      { type: 'EVEN', kind: 'Emigrated with family', date: 'BET 1700 AND 1705' },
      { type: 'EVEN', date: '1701' },
      { type: 'FACT', kind: 'Hobby', value: 'Mahjong' },
      { type: 'CREM', value: 'Ashes scattered at sea' },
      { type: 'DEAT', date: 'NOT KNOWN', cause: 'Fever' },
      { type: 'RESI' }] });
  const dad = t.addPerson({ sex: 'M', names: [{ type: 'birth', prefix: 'Dr', given: 'Henry James', surname: 'Whitmore', suffix: 'Jr' }], neverMarried: false, title: 'Duke of York' });
  const x = t.addPerson({ sex: 'X', names: [{ type: 'birth', given: 'Sam', surname: '' }], neverMarried: true });
  const f1 = t.addFamily(dad, lily);
  t.data.families[f1].events = [{ type: 'MARR', date: '23 DEC 2005', place: 'Calgary' }, { type: 'SEP', date: '2010' }, { type: 'MARR' }];
  const kid = t.addPerson({ sex: 'M', names: [{ type: 'birth', given: 'Kid', surname: 'Whitmore' }] });
  t.addChild(f1, kid);
  const f2 = t.addFamily(x, null);
  t.addChild(f2, kid);
  const p = t.data.people[kid];
  p.famc = [{ fam: f1, pedi: 'step' }, { fam: f2, pedi: 'adopted', primary: true }];
  t.data.meta.homePerson = lily;
  t.data.bookmarks = [dad, kid];
  return { t: new Tree(JSON.parse(t.serialize())), lily, dad, x, kid };
}

test('a tree with every feature is valid GEDCOM 7 and reads back unchanged', () => {
  const { t } = everything();
  const { text, back } = roundTrip(t);
  assert.deepStrictEqual(check7(text), []);
  assert.deepStrictEqual(differences(t, back), []);
});

test('GEDCOM 7 writes these the standard way', () => {
  const { t } = everything();
  const text = exportGedcom7(t);
  const has = (s) => assert.ok(text.includes(s.replace(/\n/g, '\r\n')), 'expected:\n' + s);
  has('1 NAME /Lam/ Mei-ling\n2 GIVN Mei-ling\n2 SURN Lam\n2 NICK Lily');
  has('1 NAME /林/美玲\n2 TYPE AKA');
  has('1 NAME Lily /Whitmore/\n2 TYPE MARRIED');
  has('2 TYPE OTHER\n3 PHRASE Romanized');
  has('1 NAME Dr Henry James /Whitmore/ Jr\n2 NPFX Dr\n2 NSFX Jr');
  has('1 RESN CONFIDENTIAL');
  has('1 SEX X');
  has('1 NO MARR');
  has('1 EXID ABCD-123\n2 TYPE https://www.familysearch.org/tree/person/');
  has('1 REFN 27');
  has('1 DSCR Short\n2 CONT black hair');
  has('1 BIRT\n2 DATE 21 MAR 1693\n3 PHRASE 21 MAR 1692/93');
  has('2 NOTE @@home\n3 CONT second line');
  has('1 CHR\n2 DATE\n3 PHRASE 27 AUG');
  has('1 EVEN Army\n2 TYPE Military service');
  has('1 EVEN\n2 TYPE Divorce');
  has('1 DEAT\n2 DATE\n3 PHRASE NOT KNOWN\n2 CAUS Fever');
  has('1 CREM\n2 TYPE Ashes scattered at sea');
  has('1 EVEN\n2 TYPE Separation');
  has('1 MARR Y');
  has('1 _TAG Hong Kong');
  has('1 _TITLE Test tree');
  // the main (adopted) parents come first, the step-parents are PEDI OTHER
  assert.match(text, /1 FAMC @F2@\r\n2 PEDI ADOPTED\r\n1 FAMC @F1@\r\n2 PEDI OTHER\r\n3 PHRASE step/);
});

test('reads a GEDCOM 7 file written by another program', () => {
  const ged = [
    '0 HEAD', '1 GEDC', '2 VERS 7.0', '1 SCHMA', '2 TAG _SKYPEID http://xmlns.com/foaf/0.1/skypeID',
    '0 @GORDON@ SNOTE "Gordon" is a traditional Scottish surname.', '1 CONT It became a given name.',
    '0 @I1@ INDI',
    '1 NAME Lt. Cmndr. Joseph /Allen/ jr.', '2 NPFX Lt. Cmndr.', '2 GIVN Joseph', '2 SURN Allen', '2 NSFX jr.', '2 SNOTE @GORDON@',
    '1 NAME Joe /Smith/', '2 TYPE MAIDEN',
    '1 SEX M', '1 RESN PRIVACY',
    '1 BIRT', '2 DATE 24 JUN 1852', '3 PHRASE During the feast of St John', '3 TIME 10:00', '2 PLAC Queens, New York', '3 MAP', '4 LATI N40.7', '4 LONG W73.8',
    '1 DEAT Y',
    '1 NOTE See also', '1 SNOTE @GORDON@',
    '1 EXID 123', '2 TYPE https://example.com/ids/',
    '1 _SKYPEID example.person',
    '1 FAMC @F1@', '2 PEDI OTHER', '3 PHRASE Guardian',
    '0 @F1@ FAM', '1 CHIL @I1@', '1 MARR', '2 DATE 1840',
    '0 TRLR'].join('\n');
  const r = readTreeFile(ged);
  assert.strictEqual(r.kind, 'ged7');
  const t = new Tree(r.data);
  const p = t.person('I1');
  assert.strictEqual(t.displayName(p), 'Lt. Cmndr. Joseph Allen jr.');
  assert.strictEqual(p.private, true);
  assert.strictEqual(p.famc[0].pedi, 'guardian');
  const birth = t.event(p, 'BIRT');
  assert.strictEqual(birth.date, '24 JUN 1852');
  assert.strictEqual(birth.datePhrase, 'During the feast of St John');
  assert.deepStrictEqual(p.notes, ['See also', '"Gordon" is a traditional Scottish surname.\nIt became a given name.']);
  assert.strictEqual(p.names[1].type, 'aka');
  // and writing it back keeps what we don't use (maiden TYPE, the time, the map, the other ID, the extension)
  const out = exportGedcom7(t);
  for (const s of ['2 TYPE MAIDEN', '3 TIME 10:00', '4 LATI N40.7', '1 EXID 123', '1 _SKYPEID example.person', '3 PHRASE During the feast of St John']) {
    assert.ok(out.split('\r\n').includes(s), 'kept: ' + s);
  }
});

test('opens older files: .ftree and GEDCOM 5.5.1', () => {
  const { t } = everything();
  assert.strictEqual(readTreeFile(t.serialize()).kind, 'ftree');
  const g551 = ['0 HEAD', '1 GEDC', '2 VERS 5.5.1', '1 CHAR UTF-8', '0 @I1@ INDI', '1 NAME Adam /A/', '1 _FSFTID LRPW-WQQ', '0 TRLR'].join('\n');
  const r = readTreeFile(g551);
  assert.strictEqual(r.kind, 'gedcom');
  assert.strictEqual(r.report.version, '5.5.1');
  assert.strictEqual(r.data.people.I1.fsid, 'LRPW-WQQ');
  assert.strictEqual(gedcomVersion(exportGedcom7(t)), '7.0');
  assert.throws(() => readTreeFile('hello'), /not a family tree file/);
});

test('an old .ftree with a FamilySearch ID left in its extra lines gets the proper field', () => {
  const t = new Tree({ people: { I1: { id: 'I1', names: [{ type: 'birth', given: 'A', surname: 'B' }], extra: ['0 _FSFTID LRPW-WQQ', '0 _OTHER x'] } } });
  assert.strictEqual(t.person('I1').fsid, 'LRPW-WQQ');
  assert.deepStrictEqual(t.person('I1').extra, ['0 _OTHER x']);
});

test('Ancestral Quest contact details become a valid GEDCOM 7 residence', () => {
  const t = new Tree({ people: { I1: { id: 'I1', names: [{ type: 'birth', given: 'A', surname: 'B' }],
    extra: ['0 ADDR', '1 _NAME Test', '1 ADR1 4-123 Test Street', '1 CITY Burnaby', '1 STAE BC', '1 POST V3C 3R4', '1 CTRY Canada', '0 PHON +1-234-567-8900', '0 _EMAIL a@b.c', '0 _URL x.y'] } } });
  const text = exportGedcom7(t);
  assert.ok(text.includes(['1 RESI', '2 ADDR Test', '3 CONT 4-123 Test Street', '3 CONT Burnaby, BC V3C 3R4', '3 CONT Canada'].join('\r\n')));
  assert.ok(text.includes('2 PHON +1-234-567-8900\r\n2 EMAIL a@b.c\r\n2 WWW x.y'));
  assert.deepStrictEqual(check7(text), []);
});

test('names written surname first read back the right way round', () => {
  for (const n of [
    { given: 'Mei-ling', surname: 'Lam', surnameFirst: true },
    { given: '美玲', surname: '林', surnameFirst: true },
    { given: 'Mei-ling', surname: 'Lam', suffix: 'Jr', prefix: 'Dr', surnameFirst: true },
    { given: 'John', surname: 'Smith', suffix: 'III' },
    { given: 'Cher', surname: '' },
    { given: '', surname: 'Unknown' },
  ]) {
    const t = new Tree();
    const id = t.addPerson({ names: [Object.assign({ type: 'birth', prefix: '', suffix: '' }, n)] });
    const back = roundTrip(t).back;
    assert.strictEqual(formatName(back.person(id).names[0]), formatName(t.person(id).names[0]));
    assert.deepStrictEqual(differences(t, back), []);
  }
});

test('a couple who did not marry is written NO MARR, and older "not married" marriages become that', () => {
  const head = '0 HEAD\n1 GEDC\n2 VERS 7.0\n0 @I1@ INDI\n1 FAMS @F1@\n0 @I2@ INDI\n1 FAMS @F1@\n0 @I3@ INDI\n1 FAMC @F1@\n';
  for (const marr of ['1 MARR\n2 TYPE NOT MARRIED', '1 MARR\n2 DATE\n3 PHRASE NOT MARRIED', '1 NO MARR']) {
    const r = readTreeFile(head + '0 @F1@ FAM\n' + marr + '\n1 HUSB @I1@\n1 WIFE @I2@\n1 CHIL @I3@\n0 TRLR\n');
    const f = new Tree(r.data).family('F1');
    assert.strictEqual(f.notMarried, true, marr);
    assert.deepStrictEqual(f.events, [], marr);
  }
  // a real marriage with a place is left alone
  const r = readTreeFile(head + '0 @F1@ FAM\n1 MARR\n2 TYPE NOT MARRIED\n2 PLAC Paris\n1 HUSB @I1@\n0 TRLR\n');
  assert.ok(!r.data.families.F1.notMarried);
  const t = new Tree();
  const a = t.addPerson({}), b = t.addPerson({});
  const fid = t.addFamily(a, b);
  t.updateFamily(fid, { notMarried: true });
  const { text, back } = roundTrip(t);
  assert.ok(text.includes('0 @F1@ FAM\r\n1 NO MARR\r\n'));
  assert.deepStrictEqual(check7(text), []);
  assert.strictEqual(back.family(fid).notMarried, true);
});

const REAL = process.env.FT_TREE || 'B:/Documents/MyTree.ftree';
test('the real family tree survives GEDCOM 7 unchanged and is valid', { skip: !fs.existsSync(REAL) && 'no real tree file here' }, () => {
  const r = readTreeFile(fs.readFileSync(REAL, 'utf8'));
  const t = new Tree(r.data);
  const { text, back } = roundTrip(t);
  assert.deepStrictEqual(check7(text), []);
  assert.deepStrictEqual(differences(t, back).slice(0, 20), []);
  // and saving again gives the identical file
  assert.strictEqual(exportGedcom7(back), text);
});

module.exports = { check7 };

test('photos are standard GEDCOM 7 multimedia records and come back the same', () => {
  const { t, lily, dad } = everything();
  t.addPhotos(lily, [{ file: 'media/lily%201985.jpg', form: 'image/jpeg', title: 'Wedding, 1985' }, { file: 'file:///C:/Users/Tom/Pictures/old.JPG', form: 'image/jpeg' }]);
  t.addPhotos(dad, [{ file: 'media/lily%201985.jpg' }]);
  const { text, back } = roundTrip(t);
  assert.deepStrictEqual(check7(text), []);
  assert.deepStrictEqual(differences(t, back), []);
  assert.ok(text.includes(['0 @M1@ OBJE', '1 FILE media/lily%201985.jpg', '2 FORM image/jpeg', '2 TITL Wedding, 1985'].join('\r\n')));
  assert.strictEqual((text.match(/^1 OBJE @M1@$/gm) || []).length, 2, 'one photo, linked from two people');
  // left out with the private person when they're the only one using it
  const shared = exportGedcom7(t, { excludePrivate: true });
  assert.ok(shared.includes('0 @M1@ OBJE') && !shared.includes('0 @M2@ OBJE'));
  assert.deepStrictEqual(check7(shared), []);
});

test('Ancestral Quest photo links: read, main photo first, and written back the AQ way', () => {
  const { exportGedcom } = require('../src/js/gedcom-export.js');
  const aq = ['0 HEAD', '1 GEDC', '2 VERS 5.5.1', '1 CHAR UTF-8', '0 @I1@ INDI', '1 NAME Tom /Hartley/',
    '1 OBJE', '2 FORM jpg', '2 FILE C:\\Pics\\Stevie abt 1958.jpg', '2 _SCBK Y', '2 _PRIM N', '2 _TYPE PHOTO',
    '1 OBJE', '2 FORM JPG', '2 FILE C:\\Pics\\Tom and Clara.JPG', '2 TITL Tom and Clara, 2004', '2 _SCBK Y', '2 _PRIM Y', '2 _TYPE PHOTO',
    '0 TRLR'].join('\n');
  const r = readTreeFile(aq);
  const t = new Tree(r.data);
  const ph = t.photos(t.person('I1'));
  assert.deepStrictEqual(ph.map(x => x.rec.title), ['Tom and Clara, 2004', '']);
  assert.strictEqual(ph[0].rec.file, 'file:///C:/Pics/Tom%20and%20Clara.JPG');
  const back = exportGedcom(t, { aqCompat: true });
  assert.ok(back.includes(['1 OBJE', '2 FORM jpg', '2 FILE C:\\Pics\\Tom and Clara.JPG', '2 TITL Tom and Clara, 2004', '2 _SCBK Y', '2 _PRIM Y'].join('\r\n')), back);
  // a photo added in FamilyTree gets AQ's marks, main photo Y
  const t2 = new Tree();
  const id = t2.addPerson({ names: [{ type: 'birth', given: 'A', surname: 'B' }] });
  t2.addPhotos(id, [{ file: 'media/a.jpg', form: 'image/jpeg' }]);
  assert.ok(exportGedcom(t2, { aqCompat: true, baseDir: 'B:\\Tree' }).includes(['1 OBJE', '2 FORM jpg', '2 FILE B:\\Tree\\media\\a.jpg', '2 _SCBK Y', '2 _PRIM Y', '2 _TYPE PHOTO'].join('\r\n')));
});
