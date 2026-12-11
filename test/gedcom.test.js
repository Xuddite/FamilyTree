/* Round trip against a real Ancestral Quest export.
 * Set FT_GEDCOM to a .ged file, or it uses the AQ re-export kept in the sibling family-tree folder. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { Tree } = require('../src/js/model.js');
const { importGedcom, parseLines } = require('../src/js/gedcom-import.js');
const { exportGedcom } = require('../src/js/gedcom-export.js');
const Dates = require('../src/js/dates.js');

const GED = process.env.FT_GEDCOM ||
  path.join(__dirname, '..', '..', 'family-tree', 'backup-before-place-names', 'working-files', 'AQ_reexport_check.ged');
const have = fs.existsSync(GED);

/** A comparable summary of one GEDCOM record, ignoring things we deliberately change. */
function summarize(text) {
  const roots = parseLines(text);
  const out = new Map();
  for (const r of roots) {
    if (r.tag !== 'INDI' && r.tag !== 'FAM') continue;
    const facts = [];
    const walk = (n, prefix) => {
      for (const c of n.children) {
        if (['CHAN', 'OBJE'].includes(c.tag)) continue;
        let tag = c.tag, val = c.value.trim();
        if (tag === 'DATE') val = Dates.normalize(val);
        if (tag === 'NAME') val = val.replace(/\s+/g, ' ');
        // AQ writes the suffix as NSFX + TITL; we put it on the NAME line instead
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

test('imports the AQ file', { skip: !have && 'AQ export not found' }, () => {
  const text = fs.readFileSync(GED, 'utf8');
  const { data, report } = importGedcom(text);
  const t = new Tree(data);
  assert.deepStrictEqual(t.checkLinks(), []);
  assert.strictEqual(report.people, (text.match(/^0 @[^@]+@ INDI/gm) || []).length);
  assert.strictEqual(report.families, (text.match(/^0 @[^@]+@ FAM/gm) || []).length);
  assert.strictEqual(report.skipped.OBJE || 0, (text.match(/^1 OBJE/gm) || []).length, 'photo links skipped');
  assert.strictEqual(t.displayName('I1'), 'Thomas Edward Hartley');
  assert.strictEqual(t.person('I1').nick, 'Tom');
  assert.strictEqual(t.displayName('I132'), 'William Carver III');
  assert.strictEqual(t.person('I132').title, '');
  const div = Object.values(data.families).filter(f => f.events.some(e => e.type === 'DIV'));
  assert.strictEqual(div.length, (text.match(/^1 DIV/gm) || []).length);
  assert.deepStrictEqual(report.warnings, []);
});

test('GEDCOM -> ftree -> GEDCOM keeps everything except photos', { skip: !have && 'AQ export not found' }, () => {
  const original = fs.readFileSync(GED, 'utf8');
  const { data } = importGedcom(original);
  const t = new Tree(data);
  // through the .ftree file format too
  const t2 = Tree.parse(t.serialize());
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
    if (unexpected.length || added.filter(x => !x.startsWith('NAME=')).length) problems.push(`${xref}: lost ${JSON.stringify(unexpected)} gained ${JSON.stringify(added)}`);
  }
  assert.deepStrictEqual(problems.slice(0, 20), []);

  // and re-importing our own export gives an identical tree
  const again = new Tree(importGedcom(exported).data);
  const strip = (s) => s.replace(/"(changed|created|modified)": "[^"]*"/g, '');
  assert.strictEqual(strip(again.serialize()), strip(t2.serialize()));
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
