/* Round trip against a real export from another program.
 * Set FT_GEDCOM to a .ged file, or it uses the re-export kept in the sibling family-tree folder. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { Tree } = require('../src/js/model.js');
const { importGedcom, parseLines } = require('../src/js/gedcom-import.js');
const { exportGedcom } = require('../src/js/gedcom-export.js');
const Dates = require('../src/js/dates.js');

const KEPT = path.join(__dirname, '..', '..', 'family-tree', 'backup-before-place-names', 'working-files');
const GED = process.env.FT_GEDCOM || (fs.existsSync(KEPT) ? fs.readdirSync(KEPT).filter(f => f.endsWith('_reexport_check.ged')).map(f => path.join(KEPT, f))[0] : '');
const have = !!GED && fs.existsSync(GED);

/** A comparable summary of one GEDCOM record, ignoring things we deliberately change. */
function summarize(text) {
  const roots = parseLines(text);
  const out = new Map();
  for (const r of roots) {
    if (r.tag !== 'INDI' && r.tag !== 'FAM') continue;
    const facts = [];
    const walk = (n, prefix) => {
      for (const c of n.children) {
        if (c.tag === 'CHAN') continue;
        let tag = c.tag, val = c.value.trim();
        if (tag === 'FORM' && prefix.endsWith('OBJE.')) val = val.toLowerCase(); // photo type "JPG" = "jpg"
        if (tag === 'DATE') val = Dates.normalize(val);
        if (tag === 'NAME') val = val.replace(/\s+/g, ' ');
        // Some programs write the suffix as NSFX + TITL; we put it on the NAME line instead
        if (tag === 'NSFX' || (tag === 'TITL' && prefix === '')) continue;
        if (tag === '_PRIMARY') continue;
        facts.push(prefix + tag + '=' + val);
        walk(c, prefix + tag + '.');
      }
    };
    walk(r, '');
    out.set(r.xref, facts);
  }
  return out;
}

test('imports a file from another program', { skip: !have && 'no export to test with' }, () => {
  const text = fs.readFileSync(GED, 'utf8');
  const { data, report } = importGedcom(text);
  const t = new Tree(data);
  assert.deepStrictEqual(t.checkLinks(), []);
  assert.strictEqual(report.people, (text.match(/^0 @[^@]+@ INDI/gm) || []).length);
  assert.strictEqual(report.families, (text.match(/^0 @[^@]+@ FAM/gm) || []).length);
  // every photo link comes through (photos used by two people are one photo)
  const links = Object.values(data.people).reduce((n, p) => n + p.media.length, 0) + Object.values(data.families).reduce((n, f) => n + f.media.length, 0);
  assert.strictEqual(links, (text.match(/^1 OBJE/gm) || []).length, 'photo links');
  assert.strictEqual(report.photos, new Set(text.match(/^2 FILE .*/gm) || []).size, 'photos');
  const div = Object.values(data.families).filter(f => f.events.some(e => e.type === 'DIV'));
  const famDivs = roots => roots.filter(r => r.tag === 'FAM' && r.children.some(c => c.tag === 'DIV')).length;
  assert.strictEqual(div.length, famDivs(parseLines(text)));
  assert.deepStrictEqual(report.warnings, []);
});

test('GEDCOM -> tree -> GEDCOM keeps everything, photos included', { skip: !have && 'no export to test with' }, () => {
  const original = fs.readFileSync(GED, 'utf8');
  const { data } = importGedcom(original);
  const t2 = new Tree(data);
  const exported = exportGedcom(t2);

  const a = summarize(original), b = summarize(exported);
  assert.strictEqual(b.size, a.size);
  const problems = [];
  for (const [xref, facts] of a) {
    const other = b.get(xref);
    if (!other) { problems.push(xref + ' missing'); continue; }
    const sa = facts.slice().sort(), sb = other.slice().sort();
    const missing = sa.filter(f => !sb.includes(f));
    const added = sb.filter(f => !sa.includes(f));
    // Suffix moved from NSFX onto the NAME line is expected
    const unexpected = missing.filter(f => !(f.startsWith('NAME=') && added.some(x => x.startsWith('NAME=' + f.slice(5)))));
    // A photo shared by two people now shows its caption for both
    if (unexpected.length || added.filter(x => !x.startsWith('NAME=') && !x.startsWith('OBJE.TITL=')).length) problems.push(`${xref}: lost ${JSON.stringify(unexpected)} gained ${JSON.stringify(added)}`);
  }
  assert.deepStrictEqual(problems.slice(0, 20), []);

  // and re-importing our own export gives an identical tree
  const again = new Tree(importGedcom(exported).data);
  // (The simplified form has no photo ID numbers, so photos are matched by their file)
  const canon = (tree) => {
    const d = tree.snapshot();
    const fileOf = (id) => d.media[id].file;
    for (const o of [...Object.values(d.people), ...Object.values(d.families)]) for (const l of o.media || []) l.id = fileOf(l.id);
    d.media = Object.fromEntries(Object.values(d.media).map(m => [m.file, Object.assign(m, { id: m.file })]).sort());
    return JSON.stringify(d, null, 1).replace(/"(changed|created|modified)": "[^"]*"/g, '');
  };
  assert.strictEqual(canon(again), canon(t2));
});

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
