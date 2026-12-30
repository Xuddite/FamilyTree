/* What goes in an export (src/js/sharing.js), with the test tree. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { Tree } = require('../src/js/model.js');
const { readTreeFile, exportGedcom7 } = require('../src/js/gedcom7.js');
const { exportGedcom } = require('../src/js/gedcom-export.js');
const { PEOPLE, PARTS, peopleFor, onlyPeople, withoutParts } = require('../src/js/sharing.js');

const load = () => new Tree(readTreeFile(fs.readFileSync(path.join(__dirname, 'test-tree.ged'), 'utf8')).data);
const formats = (t) => ({ 7: exportGedcom7(t), 551: exportGedcom(t, { simplified: false }), simple: exportGedcom(t) });
const TAGS = { notes: /^\d+ (@\S+ )?(NOTE|SNOTE)\b/m, sources: /^\d+ (@\S+ SOUR|SOUR @|(@\S+ )?REPO)/m, media: /^\d+ (@\S+ )?OBJE\b/m, contact: /^2 (ADDR|PHON|EMAIL|FAX|WWW)\b/m, submitter: /^\d+ (@\S+ )?SUBM\b/m };

test('each kind of detail can be left out, and only that', () => {
  const t = load(), before = JSON.stringify(t.data), whole = formats(t);
  // The test tree may not have every one of these
  t.data.meta.headExtra = [...(t.data.meta.headExtra || []), '0 SUBM @U99@'];
  t.data.meta.gedcomExtra = [...(t.data.meta.gedcomExtra || []), '0 @U99@ SUBM', '1 NAME Pat Example', '1 EMAIL pat@example.com'];
  const id = t.personIds()[0];
  t.data.people[id].events.push({ type: 'RESI', extra: ['0 ADDR 1 Example Street', '1 CITY Exampleton', '0 PHON 555 0100'] });
  t.data.people[id].notes.push('A note');
  const now = JSON.stringify(t.data), all = formats(t);
  for (const { key } of PARTS) {
    assert.match(all[7], TAGS[key], key + ' is there to start with');
    const without = withoutParts(t, { [key]: false }), out = formats(without);
    assert.deepStrictEqual(without.checkLinks(), []);
    for (const [v, text] of Object.entries(out)) {
      // (the plainest form has the words of a date as a note, and a partner known only by name is one in 5.5.1)
      if (key === 'notes' && v !== '7') assert.doesNotMatch(text, /A note/); else assert.doesNotMatch(text, TAGS[key], `${key} in ${v}`);
      assert.strictEqual(text.match(/^0 @\S+ (INDI|FAM)\b/gm).length, all[v].match(/^0 @\S+ (INDI|FAM)\b/gm).length);
    }
    // The others are still there, except pictures that are only with a source
    for (const other of Object.keys(TAGS)) if (other !== key) assert.match(out[7], TAGS[other], `${other} without ${key}`);
    const again = new Tree(readTreeFile(out[7]).data);
    assert.strictEqual(again.count, t.count);
  }
  assert.strictEqual(JSON.stringify(t.data), now, 'the tree is as it was');
  assert.strictEqual(withoutParts(t, { notes: true }), t);
  assert.ok(before && whole);
});

test('choosing people', () => {
  const t = load(), pid = t.personIds().find(id => t._ancestry(id, false).size > 6 && t.spouseFamilies(id).some(sf => sf.family.children.length && sf.spouse));
  const who = Object.fromEntries(PEOPLE.map(({ key }) => [key, peopleFor(t, key, pid, [pid, 'I99999'])]));
  assert.strictEqual(who.all.size, t.count);
  assert.deepStrictEqual([...who.namelist], [pid]);
  assert.strictEqual(who.ancestors.size, t._ancestry(pid, false).size);
  const { spouse, family } = t.spouseFamilies(pid).find(sf => sf.family.children.length && sf.spouse);
  for (const k of ['descendants', 'direct', 'relatives']) for (const x of [pid, spouse.id, ...family.children]) assert.ok(who[k].has(x), k + ' ' + x);
  assert.ok(!who.ancestors.has(spouse.id));
  for (const x of [...who.ancestors, ...who.descendants]) assert.ok(who.direct.has(x));
  for (const x of who.direct) assert.ok(who.relatives.has(x));
  assert.strictEqual(peopleFor(t, 'ancestors', 'I99999').size, 0);

  const before = JSON.stringify(t.data);
  for (const key of ['ancestors', 'descendants', 'direct', 'relatives', 'namelist']) {
    const part = onlyPeople(t, who[key]), gone = t.personIds().filter(id => !who[key].has(id));
    assert.deepStrictEqual(part.personIds(), t.personIds().filter(id => who[key].has(id)), key);
    assert.deepStrictEqual(part.checkLinks(), [], key);
    for (const text of Object.values(formats(part))) {
      const known = new Set([...text.matchAll(/^0 @([^@]+)@/gm)].map(m => m[1]));
      for (const m of text.matchAll(/^[1-9]\d* \S+ @([^@ ]+)@\r?$/gm)) assert.ok(known.has(m[1]) || m[1] === 'VOID', key + ': ' + m[0]);
      for (const id of gone) assert.ok(!text.includes(`@${id}@`), key + ' still has ' + id);
    }
  }
  assert.strictEqual(JSON.stringify(t.data), before);
  assert.strictEqual(onlyPeople(t, who.all), t);
});

test('living people with only their names', () => {
  const t = load(), id = t.addPerson({ sex: 'F', names: [{ type: 'birth', given: 'Tessa', surname: 'Quillon', suffix: 'II' }, { type: 'married', given: 'Tessa', surname: 'Farbridge' }],
    events: [{ type: 'BIRT', date: '1 MAY 1990', place: 'Exampleton' }], notes: ['About her'] });
  const names = t.privatizedCopy(2026, true), none = t.privatizedCopy(2026);
  assert.strictEqual(names.displayName(id), 'Tessa Quillon II');
  assert.deepStrictEqual([names.person(id).events, names.person(id).notes, names.person(id).names.length], [[], [], 1]);
  assert.strictEqual(none.displayName(id), 'Living Quillon');
  // A name has no source or note under it, and the submitter is left out either way
  assert.ok(names.people().filter(p => t.isLiving(p.id, 2026)).every(p => !p.names[0].citations && !p.names[0].extra));
});
