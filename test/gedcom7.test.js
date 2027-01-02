/* GEDCOM 7: the program's own file format.
 * Every file written here is checked against the rules of the FamilySearch GEDCOM 7.0 specification,
 * and must read back into exactly the same tree.
 * The whole-tree test uses test-tree.ged (about 400 fictional people); set FT_TREE to a .ged file to use another tree. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { Tree, formatName } = require('../src/js/model.js');
const { parseLines } = require('../src/js/gedcom-import.js');
const { exportGedcom7, readTreeFile, gedcomVersion, EXT } = require('../src/js/gedcom7.js');
const Dates = require('../src/js/dates.js');

/** Check text against the GEDCOM 7 rules the program relies on. Returns a list of problems. */
function check7(text) {
  const marked = text.startsWith('\uFEFF');
  text = text.replace(/^\uFEFF/, '');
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
  const ONE = { INDI: ['SEX', 'RESN'], NAME: ['TYPE'], EVENT: ['DATE', 'SDATE', 'PLAC', 'CAUS', 'TYPE', 'RESN'], FAM: ['HUSB', 'WIFE', 'RESN'] };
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
    const foreign = parent && parent.foreign || node.tag[0] === '_';
    node.foreign = foreign;
    if (!foreign && ['AFN', 'RFN', 'RIN', 'RELA', 'SUBN'].includes(node.tag)) bad(node.line, node.tag + ' is not in GEDCOM 7');
    if (!foreign && node.tag === 'AGE' && node.value && !/^([<>] )?\d+[ymwd]( \d+[mwd])*$/.test(node.value)) bad(node.line, 'AGE ' + node.value);
    if (!foreign && node.tag === 'ASSO' && !node.children.some(c => c.tag === 'ROLE')) bad(node.line, 'ASSO without ROLE');
    if (!foreign && node.tag === 'IDNO' && !node.children.some(c => c.tag === 'TYPE')) bad(node.line, 'IDNO without TYPE');
    if (!foreign && ['NCHI', 'NMR'].includes(node.tag) && !/^\d+$/.test(node.value)) bad(node.line, node.tag + ' ' + node.value);
    if (node.tag === 'NO' && !EVENTS.has(node.value)) bad(node.line, 'NO ' + node.value);
    if ((node.tag === 'EVEN' || node.tag === 'FACT') && parent && ['INDI', 'FAM'].includes(parent.tag) && !node.children.some(c => c.tag === 'TYPE')) bad(node.line, node.tag + ' without TYPE');
    if (parent && parent.tag === 'INDI' && ['ADDR', 'PHON', 'EMAIL', 'WWW', 'FAX'].includes(node.tag)) bad(node.line, node.tag + ' is not allowed directly on a person');
    if (node.tag === 'INDI' || node.tag === 'FAM') once(node, ONE[node.tag], node.tag);
    if (node.tag === 'NAME') once(node, ONE.NAME, 'NAME');
    if (parent && ['INDI', 'FAM'].includes(parent.tag) && EVENTS.has(node.tag)) once(node, ONE.EVENT, node.tag);
    for (const c of node.children) walk(c, node);
  };
  for (const r of roots) walk(r, null);
  if (!marked) problems.push('no byte-order mark');
  if (!head.children.some(c => c.tag === 'GEDC' && c.children.some(v => v.tag === 'VERS' && v.value === '7.0'))) problems.push('no GEDC.VERS 7.0');
  return problems;
}

/** Field-by-field differences between two trees (as saved), ignoring nothing. */
function differences(t1, t2) {
  const a = t1.snapshot(), b = t2.snapshot();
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
  const lily = t.addPerson({ sex: 'F', nicks: ['Lily', 'Mei'], refn: '27', fsid: 'ABCD-123', tags: ['Elmsworth', 'To research'],
    description: 'Short\nblack hair', private: true,
    names: [
      { type: 'birth', given: 'Mei-ling', surname: 'Lam', surnameFirst: true },
      { type: 'aka', given: '美玲', surname: '林', surnameFirst: true },
      { type: 'romanized', given: 'Mei-ling', surname: 'Lam', surnameFirst: true },
      { type: 'phonetic', given: 'May-ling', surname: 'Lahm' },
      { type: 'married', given: 'Lily', surname: 'Whitmore' }],
    events: [
      { type: 'BIRT', date: '11 FEB 1680/81', place: 'Elmsworth', note: '@home\nsecond line' },
      { type: 'CHR', date: '27 AUG' },
      { type: 'MILI', date: 'ABT 1715', value: 'Army' },
      { type: 'DIV', date: '1720' },
      { type: 'OCCU', value: 'Teacher', date: 'FROM 1700 TO 1710' },
      { type: 'EVEN', kind: 'Emigrated with family', date: 'BET 1700 AND 1705' },
      { type: 'EVEN', date: '1701' },
      { type: 'FACT', kind: 'Hobby', value: 'Mahjong' },
      { type: 'CREM', value: 'Ashes scattered at sea' },
      { type: 'DEAT', date: 'NOT KNOWN', cause: 'Fever', private: true, sortDate: '1712' },
      { type: 'IDNO', value: '12' }, { type: 'NCHI', value: 'three or four' }, { type: 'NMR', value: '2' }] });
  const dad = t.addPerson({ sex: 'M', names: [{ type: 'birth', prefix: 'Dr', given: 'Henry James', surname: 'Whitmore', suffix: 'Jr' }], neverMarried: false, title: 'Duke of York' });
  const x = t.addPerson({ sex: 'X', names: [{ type: 'birth', given: 'Sam', surname: '' }], neverMarried: true });
  const f1 = t.addFamily(dad, lily);
  t.data.families[f1].events = [{ type: 'MARR', date: '14 JUN 1975', place: 'Elmsworth' }, { type: 'SEP', date: '2010' }, { type: 'MARR' }];
  const kid = t.addPerson({ sex: 'M', names: [{ type: 'birth', given: 'Kid', surname: 'Whitmore' }] });
  t.addChild(f1, kid);
  const f2 = t.addFamily(x, null);
  t.addChild(f2, kid);
  const p = t.data.people[kid];
  p.famc = [{ fam: f1, pedi: 'step' }, { fam: f2, pedi: 'adopted', primary: true }];
  t.data.meta.homePerson = lily;
  t.data.bookmarks = [dad, kid];
  return { t: new Tree(JSON.parse(JSON.stringify(t.snapshot()))), lily, dad, x, kid };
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
  has('1 NAME /Lam/ Mei-ling\n2 GIVN Mei-ling\n2 SURN Lam\n2 NICK Lily\n2 NICK Mei');
  has('1 NAME /林/美玲\n2 TYPE AKA');
  has('1 NAME Lily /Whitmore/\n2 TYPE MARRIED');
  has('2 TYPE OTHER\n3 PHRASE Romanized');
  has('1 NAME Dr Henry James /Whitmore/ Jr\n2 NPFX Dr\n2 NSFX Jr');
  has('1 RESN CONFIDENTIAL');
  has('1 SEX X');
  has('1 NO MARR');
  has('1 EXID ABCD-123\n2 TYPE https://gedcom.io/exid-type/FamilySearch-PersonId');
  has('1 REFN 27');
  has('1 DSCR Short\n2 CONT black hair');
  has('1 BIRT\n2 DATE 11 FEB 1681\n3 PHRASE 11 FEB 1680/81');
  has('2 NOTE @@home\n3 CONT second line');
  has('1 CHR\n2 DATE\n3 PHRASE 27 AUG');
  has('1 EVEN Army\n2 TYPE Military service');
  has('1 EVEN\n2 TYPE Divorce');
  has('1 DEAT\n2 DATE\n3 PHRASE NOT KNOWN\n2 SDATE 1712\n2 RESN CONFIDENTIAL\n2 CAUS Fever');
  has('1 IDNO 12\n2 TYPE ID number');
  has('1 FACT three or four\n2 TYPE Number of children');
  has('1 NMR 2');
  has('1 CREM Y\n2 TYPE Ashes scattered at sea');
  has('1 EVEN\n2 TYPE Separation');
  has('1 MARR Y');
  has('1 _TAG Elmsworth');
  has('1 _TITLE Test tree');
  // the main (adopted) parents come first, the step-parents are PEDI OTHER
  assert.match(text, /1 FAMC @F2@\r\n2 PEDI ADOPTED\r\n1 FAMC @F1@\r\n2 PEDI OTHER\r\n3 PHRASE step/);
});

test('someone said to be living is NO DEAT, and one said to have died is DEAT Y', () => {
  const t = new Tree();
  const a = t.addPerson({ living: true }), b = t.addPerson({ events: [{ type: 'DEAT' }] }), c = t.addPerson({ living: false });
  const text = exportGedcom7(t);
  assert.deepStrictEqual(text.match(/^1 (NO|DEAT).*$/gm).map(x => x.trim()), ['1 NO DEAT', '1 DEAT Y']);
  const back = new Tree(readTreeFile(text).data);
  assert.deepStrictEqual([a, b, c].map(id => back.livingStatus(id)), ['living', 'dead', 'unknown']);
  assert.deepStrictEqual(back.snapshot(), t.snapshot());
  // One with more to it, from another program, is kept as it is
  const more = ['0 HEAD', '1 GEDC', '2 VERS 7.0', '0 @I1@ INDI', '1 NO DEAT', '2 DATE TO 1950', '0 TRLR'].join('\n');
  const u = new Tree(readTreeFile(more).data);
  assert.strictEqual(u.livingStatus('I1'), 'unknown');
  assert.match(exportGedcom7(u), /1 NO DEAT\r\n2 DATE TO 1950/);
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
  assert.strictEqual(p.famc[0].pedi, 'Guardian'); // as it is written there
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

test('opens older files: GEDCOM 5.5.1', () => {
  const { t } = everything();
  const g551 = ['0 HEAD', '1 GEDC', '2 VERS 5.5.1', '1 CHAR UTF-8', '0 @I1@ INDI', '1 NAME Adam /A/', '1 _FSFTID LRPW-WQQ', '0 TRLR'].join('\n');
  const r = readTreeFile(g551);
  assert.strictEqual(r.kind, 'gedcom');
  assert.strictEqual(r.report.version, '5.5.1');
  assert.strictEqual(r.data.people.I1.fsid, 'LRPW-WQQ');
  assert.strictEqual(gedcomVersion(exportGedcom7(t)), '7.0');
  assert.throws(() => readTreeFile('hello'), /not a GEDCOM file/);
});

test('contact details from older files become a valid GEDCOM 7 residence', () => {
  const t = new Tree({ people: { I1: { id: 'I1', names: [{ type: 'birth', given: 'A', surname: 'B' }],
    extra: ['0 ADDR', '1 _NAME Test', '1 ADR1 4-123 Test Street', '1 CITY Elmsworth', '1 STAE ON', '1 POST X0X 0X0', '1 CTRY Canada', '0 PHON +1-234-567-8900', '0 _EMAIL a@b.c', '0 _URL x.y'] } } });
  const text = exportGedcom7(t);
  assert.ok(text.includes(['1 RESI', '2 ADDR Test', '3 CONT 4-123 Test Street', '3 CONT Elmsworth, ON X0X 0X0', '3 CONT Canada'].join('\r\n')));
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

/** A file from another program, and what comes of it */
const foreign = (...body) => ['0 HEAD', '1 GEDC', '2 VERS 7.0', '1 SOUR OTHER', ...body, '0 TRLR'].join('\n');
const open = (text) => new Tree(readTreeFile(text).data);
const PEOPLE = ['0 @I1@ INDI', '1 NAME Ann /Example/', '1 FAMS @F1@', '2 NOTE Lived apart', '0 @I2@ INDI', '1 NAME Bob /Example/',
  '1 FAMC @F1@', '2 PEDI BIRTH', '3 PHRASE as he told it', '2 STAT CHALLENGED', '3 PHRASE by a cousin', '2 NOTE Raised by an aunt'];

test('details from other programs\' GEDCOM 7 files are written back, and stay after editing', () => {
  const lines = [...PEOPLE,
    '0 @I3@ INDI', '1 RESN CONFIDENTIAL, LOCKED', '1 NAME Jan Pieter /van der Berg/', '2 GIVN Jan', '2 GIVN Pieter', '2 SPFX van der', '2 SURN Berg',
    '1 NAME Ana /García López/', '2 TYPE AKA', '2 SURN García', '2 SURN López', '1 OBJE @O1@', '1 CHAN', '2 DATE 1 JAN 2020', '3 TIME 10:00:00Z', '2 NOTE Checked by hand',
    '0 @I4@ INDI', '1 RESN PRIVACY', '1 NAME Di /Example/',
    '0 @I5@ INDI', '1 RESN LOCKED', '1 NAME Ed /Example/',
    '0 @F1@ FAM', '1 HUSB @VOID@', '2 PHRASE John Unknown', '1 WIFE @I1@', '2 PHRASE Mother', '1 CHIL @I2@', '2 PHRASE Only son', '1 CHIL @VOID@', '2 PHRASE A stillborn boy',
    '0 @O1@ OBJE', '1 FILE media/a.jpg', '2 FORM image/jpeg', '3 MEDI OTHER', '4 PHRASE Sketch', '2 TRAN media/a.png', '3 FORM image/png'];
  const t = open(foreign(...lines));
  assert.strictEqual(t.displayName('I3'), 'Jan Pieter van der Berg');
  const check = (t) => {
    const { text, back } = roundTrip(t), out = text.split('\r\n');
    assert.deepStrictEqual(check7(text), []);
    assert.deepStrictEqual(differences(t, back), []);
    // every line that was there is still there, as many times
    const left = out.slice();
    for (const l of lines) { const i = left.indexOf(l.replace('@O1@', '@M1@')); assert.ok(i >= 0, 'kept: ' + l); left.splice(i, 1); }
  };
  check(t);
  // editing something else, the way the editors do, keeps them
  const p = t.person('I3');
  t.updatePerson('I3', { title: 'Sir', names: JSON.parse(JSON.stringify(p.names)), private: true });
  t.saveFamily('F1', { husband: null, wife: 'I1', children: [{ id: 'I2', pedi: 'birth' }], notes: ['x'], events: [] });
  p.changed = '2020-01-01T10:00:00Z';
  check(t);
});

test('kept details go when what they describe changes', () => {
  const t = open(foreign(...PEOPLE, '0 @I3@ INDI', '1 NAME Jan /van der Berg/', '2 SPFX van der', '2 SURN Berg',
    '0 @F1@ FAM', '1 HUSB @VOID@', '2 PHRASE John Unknown', '1 WIFE @I1@', '1 CHIL @I2@'));
  t.updatePerson('I3', { names: [Object.assign({}, t.person('I3').names[0], { surname: 'Smith' })] });
  t.addChild('F1', 'I2', 'adopted');
  t.setSpouse('F1', 'husband', 'I3');
  const text = exportGedcom7(t);
  assert.deepStrictEqual(check7(text), []);
  assert.doesNotMatch(text, /SPFX|SURN|as he told it|HUSB @VOID@/);
  assert.match(text, /1 NOTE Husband: John Unknown/); // the name isn't thrown away when a person takes that place
});

test('a family that still names someone without a record isn\'t dropped', () => {
  const t = open(foreign('0 @I1@ INDI', '1 NAME Ann /Example/', '1 FAMS @F1@', '0 @I2@ INDI', '1 NAME Bob /Example/', '1 FAMC @F1@',
    '0 @F1@ FAM', '1 HUSB @VOID@', '2 PHRASE John Unknown', '1 WIFE @I1@', '1 CHIL @I2@'));
  t.removeChild('F1', 'I2');
  assert.match(exportGedcom7(t), /1 HUSB @VOID@\r\n2 PHRASE John Unknown/);
});

test('shared notes keep their language and sources, still show, and one that points round in a circle is no trouble', () => {
  const file = foreign('0 @I1@ INDI', '1 NAME Ann /Example/', '1 SNOTE @N1@', '1 BIRT Y', '2 NOTE plain', '2 SNOTE @N1@', '0 @I2@ INDI', '1 NAME Bob /Example/', '1 SNOTE @N1@',
    '0 @N1@ SNOTE Bonjour', '1 CONT tous', '1 LANG fr', '1 TRAN Hello', '2 LANG en', '1 SOUR @S1@', '2 PAGE 4', '2 SNOTE @N1@',
    '0 @N2@ SNOTE Nobody uses this', '0 @S1@ SOUR', '1 TITL Letters');
  const r = readTreeFile(file), t = new Tree(r.data);
  assert.strictEqual(r.report.lost.length, 1);
  assert.deepStrictEqual(t.person('I1').notes, ['Bonjour\ntous']);
  assert.strictEqual(t.person('I1').events[0].note, 'plain\nBonjour\ntous');
  const { text, back } = roundTrip(t);
  assert.deepStrictEqual(check7(text), []);
  assert.deepStrictEqual(differences(t, back), []);
  assert.strictEqual(text.split('1 NOTE Bonjour\r\n2 CONT tous\r\n2 LANG fr\r\n2 TRAN Hello\r\n3 LANG en\r\n2 SOUR @S1@\r\n3 PAGE 4').length, 3);
  assert.match(text, /2 NOTE plain\r\n2 NOTE Bonjour\r\n3 CONT tous\r\n3 LANG fr/);
  assert.match(text, /0 @N2@ SNOTE Nobody uses this/);
  t.updatePerson('I1', { notes: ['Bonjour'] }); // rewritten: the translation no longer fits
  assert.match(exportGedcom7(t), /1 NOTE Bonjour\r\n[01] /);
});

test('notes with the same words but different details are not mixed up', () => {
  const t = open(foreign('0 @I1@ INDI', '1 NAME Ann /Example/', '1 NOTE Same', '2 LANG en', '0 @I2@ INDI', '1 NAME Bob /Example/', '1 NOTE Same', '2 LANG de', '0 @I3@ INDI', '1 NAME Cy /Example/', '1 NOTE Same'));
  const { text, back } = roundTrip(t);
  assert.deepStrictEqual(differences(t, back), []);
  assert.deepStrictEqual(['I1', 'I2', 'I3'].map(id => new RegExp('0 @' + id + '@ INDI[^]*?1 NOTE Same\\r\\n(2 LANG \\w+|[01] )').exec(text)[1]), ['2 LANG en', '2 LANG de', '0 ']);
});

test('the source of a note goes when it is deleted, or when the note is left out of an export', () => {
  const make = () => open(foreign('0 @I1@ INDI', '1 NAME Ann /Example/', '1 RESN CONFIDENTIAL', '1 NOTE Secret', '2 SOUR @S1@', '0 @I2@ INDI', '1 NAME Bob /Example/', '1 NOTE Open', '2 SOUR @S2@',
    '0 @S1@ SOUR', '1 TITL Her diary', '0 @S2@ SOUR', '1 TITL Newspaper'));
  const { exportGedcom } = require('../src/js/gedcom-export.js');
  const shared = exportGedcom7(make(), { excludePrivate: true });
  assert.deepStrictEqual(check7(shared), []);
  for (const text of [shared, exportGedcom(make(), { simplified: false, excludePrivate: true })]) {
    assert.doesNotMatch(text, /Secret|Her diary/);
    assert.match(text, /Newspaper/);
  }
  const t = make();
  t.deleteSource('S2');
  const text = exportGedcom7(t);
  assert.deepStrictEqual(check7(text), []);
  assert.match(text, /1 NOTE Open\r\n[01] /);
});

test('an export without living people doesn\'t give them away in kept details', () => {
  const t = open(foreign(...PEOPLE, '0 @F1@ FAM', '1 HUSB @VOID@', '2 PHRASE John Unknown', '1 WIFE @I1@', '2 PHRASE Mother', '1 CHIL @I2@', '2 PHRASE Only son', '1 CHAN', '2 DATE 1 JAN 2020', '2 NOTE phoned her'));
  const text = exportGedcom7(t.privatizedCopy());
  assert.deepStrictEqual(check7(text), []);
  assert.doesNotMatch(text, /John|Mother|Only son|phoned|apart|aunt|cousin|told/);
  // nor when only the child is living
  t.updatePerson('I1', { events: [{ type: 'DEAT', date: '1900' }] });
  assert.doesNotMatch(exportGedcom7(t.privatizedCopy()), /John|Only son|aunt|cousin|told/);
});

test('an event says it happened, unless the file it came from didn\'t', () => {
  const t = new Tree();
  const id = t.addPerson({ events: [{ type: 'DEAT', cause: 'Fever' }, { type: 'BURI', note: 'n' }, { type: 'CREM', date: '1900' }, { type: 'GRAD', place: 'Here' }, { type: 'WILL', date: 'NOT KNOWN' }] });
  const { text, back } = roundTrip(t);
  assert.match(text, /1 DEAT Y\r\n2 CAUS Fever\r\n1 BURI Y\r\n2 NOTE n\r\n1 CREM\r\n2 DATE 1900\r\n1 GRAD\r\n2 PLAC Here\r\n1 WILL\r\n2 DATE\r\n/);
  assert.deepStrictEqual(check7(text), []);
  assert.deepStrictEqual(differences(t, back), []);
  assert.strictEqual(back.livingStatus(id), 'dead');

  const body = ['0 @I1@ INDI', '1 NAME Ann /Example/', '1 DEAT', '2 NOTE Perhaps in the war?', '0 @I2@ INDI', '1 NAME Bob /Example/', '1 DEAT Y', '2 NOTE In the war'];
  const u = open(foreign(...body)), again = roundTrip(u);
  assert.deepStrictEqual([u, again.back].map(x => [x.livingStatus('I1'), x.livingStatus('I2')]), [['unknown', 'dead'], ['unknown', 'dead']]);
  assert.match(again.text, /1 DEAT\r\n2 NOTE Perhaps/);
  assert.match(again.text, /1 DEAT Y\r\n2 NOTE In the war/);
  const { exportGedcom } = require('../src/js/gedcom-export.js');
  assert.match(exportGedcom(u, { simplified: false }), /1 DEAT\r\n2 NOTE Perhaps[^]*1 DEAT Y\r\n2 NOTE In the war/);
  // a date settles it
  u.updatePerson('I1', { events: [Object.assign({}, u.person('I1').events[0], { date: '1916' })] });
  assert.strictEqual(u.livingStatus('I1'), 'dead');
  // files saved by FamilyTree before it wrote the "Y"
  const old = open(foreign(...body).replace('1 SOUR OTHER', '1 SOUR FamilyTree\n2 VERS 1.0'));
  assert.ok(!old.person('I1').events[0].unsure);
  assert.match(exportGedcom7(old), /1 DEAT Y\r\n2 NOTE Perhaps/);
});

test('GEDCOM 5.5.1 exports put someone known only by name in a note', () => {
  const { exportGedcom } = require('../src/js/gedcom-export.js');
  const t = open(foreign(...PEOPLE, '0 @F1@ FAM', '1 HUSB @VOID@', '2 PHRASE John Unknown', '1 WIFE @I1@', '1 CHIL @I2@'));
  for (const simplified of [true, false]) {
    const text = exportGedcom(t, { simplified });
    assert.match(text, /1 NOTE Husband: John Unknown/);
    assert.doesNotMatch(text, /VOID/);
  }
});

test('what GEDCOM 5.5.1 wrote differently becomes standard GEDCOM 7, and goes back the old way', () => {
  const { exportGedcom } = require('../src/js/gedcom-export.js');
  const r = readTreeFile(['0 HEAD', '1 SOUR OTHER', '1 SUBM @sub-1@', '1 GEDC', '2 VERS 5.5.1', '0 @I1@ INDI', '1 NAME Ann /Example/', '1 RESN locked', '1 AFN 1A2B', '1 RIN 77', '1 RFN Reg:5431',
    '1 BIRT', '2 AGE INFANT', '2 RESN confidential', '1 DEAT', '2 DATE 1950', '2 AGE 42y3m', '1 BURI', '2 AGE 50', '1 CENS', '2 AGE about forty', '1 OCCU', '1 IDNO 5', '1 SUBM @sub-1@',
    '1 ASSO @I2@', '2 RELA Godfather', '1 ASSO @I2@', '2 RELA Honorary uncle', '3 CONT and lodger', '1 ASSO @I2@', '1 _OLD x', '2 RIN mine',
    '0 @I2@ INDI', '1 NAME Bob /Example/', '1 FAMS @F1@', '0 @F1@ FAM', '1 HUSB @I2@', '1 RESN privacy',
    '0 @sub-1@ SUBM', '1 NAME Sam', '1 LANG English', '0 @SUB_1@ SUBN', '1 FAMF x', '0 TRLR'].join('\n'));
  const t = new Tree(r.data), text = exportGedcom7(t), has = (s) => assert.ok(text.includes('\r\n' + s.replace(/\n/g, '\r\n') + '\r\n'), 'expected:\n' + s + '\nin\n' + text);
  assert.deepStrictEqual(check7(text), []);
  has('1 RESN LOCKED');
  has('1 EXID 1A2B\n2 TYPE https://gedcom.io/terms/v7/AFN');
  has('1 EXID 77\n2 TYPE https://gedcom.io/terms/v7/RIN');
  has('1 EXID 5431\n2 TYPE https://gedcom.io/terms/v7/RFN#Reg');
  has('2 AGE < 1y\n3 PHRASE INFANT');
  has('2 AGE 42y 3m');
  has('2 AGE 50y');
  has('2 AGE\n3 PHRASE about forty');
  has('1 ASSO @I2@\n2 ROLE GODP\n3 PHRASE Godfather');
  has('1 ASSO @I2@\n2 ROLE OTHER\n3 PHRASE Honorary uncle\n4 CONT and lodger');
  has('1 _OLD x\n2 RIN mine'); // another program's own structure: not ours to change
  has('1 NAME Sam\n1 LANG en');
  assert.doesNotMatch(text, /SUBN|FAMF|OCCU|sub-1/);
  assert.strictEqual((text.match(/SUBM @SUB_1_2@/g) || []).length, 2);
  assert.strictEqual(t.family('F1').private, true);
  const again = open(text);
  assert.strictEqual(exportGedcom7(again), text, 'the same when saved again');
  const old = exportGedcom(again, { simplified: false });
  for (const l of ['1 RESN locked', '1 AFN 1A2B', '1 RIN 77', '1 RFN Reg:5431', '2 RELA Godfather']) assert.ok(old.includes('\r\n' + l + '\r\n'), l);
  assert.doesNotMatch(old, /ROLE|EXID/);
});

test('events, families and photos marked private are left out of an export without private people', () => {
  const { exportGedcom } = require('../src/js/gedcom-export.js');
  const file = foreign('0 @I1@ INDI', '1 NAME Ann /Example/', '1 BIRT', '2 DATE 1900', '1 EVEN Secret', '2 TYPE Trial', '2 RESN CONFIDENTIAL, LOCKED', '2 SOUR @S1@', '1 OBJE @O1@', '1 FAMS @F1@', '1 FAMS @F2@',
    '0 @I2@ INDI', '1 NAME Bob /Example/', '1 FAMC @F1@', '0 @I3@ INDI', '1 NAME Cy /Example/', '1 FAMC @F2@',
    '0 @F1@ FAM', '1 RESN PRIVACY', '1 WIFE @I1@', '1 CHIL @I2@', '1 NOTE Hushed up', '0 @F2@ FAM', '1 WIFE @I1@', '1 CHIL @I3@', '1 MARR', '2 DATE 1920', '2 RESN PRIVACY',
    '0 @O1@ OBJE', '1 RESN CONFIDENTIAL', '1 FILE media/x.jpg', '2 FORM image/jpeg', '0 @S1@ SOUR', '1 TITL Court file');
  const t = open(file), before = JSON.stringify(t.data), { text, back } = roundTrip(t);
  assert.deepStrictEqual(check7(text), []);
  assert.deepStrictEqual(differences(t, back), []);
  assert.match(text, /2 RESN CONFIDENTIAL, LOCKED/);
  assert.match(text, /1 RESN PRIVACY/);
  for (const make of [exportGedcom7, (x, o) => exportGedcom(x, Object.assign({ simplified: false }, o)), exportGedcom]) {
    const all = make(t), some = make(t, { excludePrivate: true });
    for (const s of ['Secret', 'Hushed up', 'DATE 1920', 'Court file', 'x.jpg', '@F1@']) assert.ok(all.includes(s) && !some.includes(s), s);
    for (const s of ['Bob', 'Cy', '1900', '@F2@']) assert.ok(some.includes(s), s);
  }
  assert.deepStrictEqual(check7(exportGedcom7(t, { excludePrivate: true })), []);
  assert.strictEqual(JSON.stringify(t.data), before, 'the tree itself is not changed');
  // hiding living people as well
  assert.doesNotMatch(exportGedcom7(t.privatizedCopy(), { excludePrivate: true }), /Secret|Hushed|Court|@F1@/);
});

test('a sort date is kept with all it had, in every format, and never counts as the date', () => {
  const { exportGedcom } = require('../src/js/gedcom-export.js');
  const { sortDate } = require('../src/js/model.js');
  const t = open(foreign('0 @I1@ INDI', '1 NAME Ann /Example/', '1 BIRT', '2 SDATE 3 MAR 1900', '3 TIME 10:00', '3 PHRASE a guess', '2 NOTE n', '1 GRAD', '2 DATE 1920', '2 SDATE 1921'));
  const p = t.person('I1'), { text, back } = roundTrip(t);
  assert.strictEqual(p.events[0].sortDate, '3 MAR 1900');
  assert.ok(!p.events[0].date && p.events[0].unsure);
  assert.strictEqual(t.estimatedBirthYear(p), 1905);
  assert.deepStrictEqual(p.events.map(sortDate), ['3 MAR 1900', '1921']);
  assert.match(text, /2 SDATE 3 MAR 1900\r\n3 TIME 10:00\r\n3 PHRASE a guess/);
  assert.deepStrictEqual(check7(text), []);
  assert.deepStrictEqual(differences(t, back), []);
  assert.strictEqual(open(exportGedcom(t, { simplified: false })).person('I1').events[0].sortDate, '3 MAR 1900');
});

test('another program\'s tag with the same name as one of ours stays theirs', () => {
  for (const schema of [[], ['1 SCHMA', '2 TAG _TAG https://example.com/colour']]) {
    const t = open(foreign(...schema, '0 @I1@ INDI', '1 NAME Ann /Example/', '1 _TAG Blue'));
    assert.ok(!t.person('I1').tags);
    t.updatePerson('I1', { tags: ['Mine'] });
    const { text, back } = roundTrip(t);
    assert.deepStrictEqual(differences(t, back), []);
    assert.deepStrictEqual([back.person('I1').tags, back.person('I1').extra], [['Mine'], ['0 _TAG Blue']]);
    assert.match(text, /2 TAG _FT_TAG https:\/\/familytree/);
    if (schema.length) assert.match(text, /2 TAG _TAG https:\/\/example\.com\/colour/);
  }
});

test('characters GEDCOM does not allow never reach the file', () => {
  const t = new Tree();
  t.addPerson({ fsid: 'AB\nCD', notes: ['one\x0Btwo\x07\uD800 \u{1F600}'], extra: ['0 _X a\x01b'] });
  const text = exportGedcom7(t), p = open(text).person('I1');
  assert.deepStrictEqual(check7(text), []);
  assert.deepStrictEqual([p.fsid, p.notes, p.extra], ['AB CD', ['one\ntwo \u{1F600}'], ['0 _X ab']]);
});

test('the older FamilySearch ID and empty entries in FamilyTree\'s own files are understood', () => {
  const t = open(['0 HEAD', '1 GEDC', '2 VERS 7.0', '1 SOUR FamilyTree', '2 VERS 1.0', '0 @I1@ INDI', '1 NAME Ann /Example/', '1 OCCU Occupation', '1 RESI', '2 DATE 1900',
    '1 EXID ABCD-123', '2 TYPE https://www.familysearch.org/tree/person/', '0 TRLR'].join('\n'));
  assert.strictEqual(t.person('I1').fsid, 'ABCD-123');
  assert.deepStrictEqual(t.person('I1').events, [{ type: 'RESI', date: '1900' }]);
  assert.strictEqual(open(foreign('0 @I1@ INDI', '1 NAME Ann /Example/', '1 OCCU Occupation')).person('I1').events.length, 1); // someone else's word is their word
});

const TREE = process.env.FT_TREE || path.join(__dirname, 'test-tree.ged');
test('a whole family tree survives GEDCOM 7 unchanged and is valid', () => {
  const r = readTreeFile(fs.readFileSync(TREE, 'utf8'));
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

test('photo links in older files: read, main photo first, and written back the same way', () => {
  const { exportGedcom } = require('../src/js/gedcom-export.js');
  const old = ['0 HEAD', '1 GEDC', '2 VERS 5.5.1', '1 CHAR UTF-8', '0 @I1@ INDI', '1 NAME Tom /Hartley/',
    '1 OBJE', '2 FORM jpg', '2 FILE C:\\Pics\\Stevie abt 1958.jpg', '2 _SCBK Y', '2 _PRIM N', '2 _TYPE PHOTO',
    '1 OBJE', '2 FORM JPG', '2 FILE C:\\Pics\\Tom and Clara.JPG', '2 TITL Tom and Clara, 2004', '2 _SCBK Y', '2 _PRIM Y', '2 _TYPE PHOTO',
    '0 TRLR'].join('\n');
  const r = readTreeFile(old);
  const t = new Tree(r.data);
  const ph = t.photos(t.person('I1'));
  assert.deepStrictEqual(ph.map(x => x.rec.title), ['Tom and Clara, 2004', '']);
  assert.strictEqual(ph[0].rec.file, 'file:///C:/Pics/Tom%20and%20Clara.JPG');
  const back = exportGedcom(t, { simplified: true });
  assert.ok(back.includes(['1 OBJE', '2 FORM jpg', '2 FILE C:\\Pics\\Tom and Clara.JPG', '2 TITL Tom and Clara, 2004', '2 _SCBK Y', '2 _PRIM Y'].join('\r\n')), back);
  // a photo added in FamilyTree gets the same marks, main photo Y
  const t2 = new Tree();
  const id = t2.addPerson({ names: [{ type: 'birth', given: 'A', surname: 'B' }] });
  t2.addPhotos(id, [{ file: 'media/a.jpg', form: 'image/jpeg' }]);
  assert.ok(exportGedcom(t2, { simplified: true, baseDir: 'B:\\Tree' }).includes(['1 OBJE', '2 FORM jpg', '2 FILE B:\\Tree\\media\\a.jpg', '2 _SCBK Y', '2 _PRIM Y', '2 _TYPE PHOTO'].join('\r\n')));
});

test('what is said about a private person on others goes with them, and only then', () => {
  const { exportGedcom } = require('../src/js/gedcom-export.js');
  const t = open(foreign('0 @I1@ INDI', '1 NAME Ann /Example/', '1 ASSO @I2@', '2 PHRASE Secret one', '2 ROLE FRIEND', '2 SOUR @S1@', '1 ALIA @I2@', '2 PHRASE Secret two', '1 ASSO @VOID@', '2 PHRASE Public friend', '2 ROLE FRIEND',
    '1 BIRT', '2 DATE 1850', '2 ASSO @I2@', '3 PHRASE Secret three', '3 ROLE WITN', '3 NOTE Secret four', '1 FAMS @F1@', '2 NOTE Secret five', '1 FAMS @F2@', '2 NOTE Public note',
    '0 @I2@ INDI', '1 RESN CONFIDENTIAL', '1 NAME Bob /Hidden/', '1 FAMS @F1@', '0 @I3@ INDI', '1 NAME Cat /Example/', '1 FAMS @F2@',
    '0 @F1@ FAM', '1 WIFE @I1@', '1 HUSB @I2@', '0 @F2@ FAM', '1 WIFE @I1@', '1 HUSB @I3@', '0 @S1@ SOUR', '1 TITL Secret six', '0 @S2@ SOUR', '1 TITL Not cited'));
  const before = JSON.stringify(t.data), text = exportGedcom7(t, { excludePrivate: true });
  assert.doesNotMatch(text, /Secret|Hidden|@I2@/);
  assert.deepStrictEqual(check7(text), []);
  assert.ok(['Public friend', 'Public note', 'Not cited'].every(x => text.includes(x)));
  for (const simplified of [true, false]) assert.doesNotMatch(exportGedcom(t, { simplified, excludePrivate: true }), /Secret|Hidden|@I2@/);
  assert.strictEqual(JSON.stringify(t.data), before);
  for (const x of ['one', 'two', 'three', 'four', 'five', 'six']) assert.ok(exportGedcom7(t).includes('Secret ' + x)); // a save keeps it all
});

test('map coordinates with no place name, and a time with no date, are kept', () => {
  const { exportGedcom } = require('../src/js/gedcom-export.js');
  const body = ['1 BIRT', '2 PLAC', '3 MAP', '4 LATI N1', '4 LONG E1', '1 BURI', '2 DATE', '3 TIME 10:00'], t = open(foreign('0 @I1@ INDI', '1 NAME Ann /Example/', ...body));
  const { text, back } = roundTrip(t);
  assert.ok(text.includes(body.join('\r\n')), text);
  assert.deepStrictEqual(differences(t, back), []);
  for (const simplified of [true, false]) {
    const old = exportGedcom(t, { simplified });
    assert.ok(old.includes(body.join('\r\n')), old);
    assert.ok(exportGedcom7(new Tree(readTreeFile(old).data)).includes(body.join('\r\n')));
  }
});

test('a source written out in full becomes a source, once', () => {
  const t = open(foreign('0 @I1@ INDI', '1 NAME Ann /Example/', '1 SOUR Letter from Ann', '1 SOUR @VOID@', '2 PAGE 3', '1 SOUR @S2@', '1 BIRT', '2 DATE 1850', '2 SOUR Parish book', '3 CONT second line', '3 TEXT the entry', '1 DEAT', '2 DATE 1900', '2 SOUR Letter from Ann',
    '0 @S1@ SOUR', '1 TITL Register'));
  assert.deepStrictEqual(Object.values(t.data.sources).map(s => [s.id, s.title, s.text]).sort(), [['S1', 'Register', ''], ['S3', 'Letter from Ann', ''], ['S4', 'Parish book', 'Parish book\nsecond line']]);
  assert.deepStrictEqual(t.person('I1').citations, [{ source: 'S3' }]); // S2 isn't in the file, so nothing else gets that number
  assert.deepStrictEqual(t.person('I1').events.map(e => e.citations), [[{ source: 'S4', text: 'the entry' }], [{ source: 'S3' }]]);
  const { text, back } = roundTrip(t);
  assert.deepStrictEqual(check7(text), []);
  assert.ok(text.includes('1 SOUR @VOID@\r\n2 PAGE 3'));
  assert.strictEqual(exportGedcom7(back), text);
});
