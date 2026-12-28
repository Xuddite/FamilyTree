const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { Tree } = require('../src/js/model.js');
const { unsaved, list } = require('../src/js/changes.js');
const { exportGedcom7, readTreeFile } = require('../src/js/gedcom7.js');

const text = fs.readFileSync(path.join(__dirname, 'test-tree.ged'), 'utf8');
const open = (s) => new Tree(readTreeFile(s || text, { title: 'Test' }).data);
const short = (l) => l.map(x => [x.how, x.kind, x.name, ...x.lines.map(y => `${y.label}: ${y.was} > ${y.now}`)]);

function sample() {
  const t = new Tree();
  const dad = t.addPerson({ sex: 'M', names: [{ type: 'birth', given: 'John', surname: 'Example' }], notes: ['A note'], events: [{ type: 'BIRT', date: '1870', place: 'Elmsworth' }, { type: 'RESI', date: '1901', place: 'Here' }, { type: 'RESI', date: '1911', place: 'There' }] });
  const mum = t.addPerson({ sex: 'F', names: [{ type: 'birth', given: 'Mary', surname: 'Sample' }] });
  const fam = t.addFamily(dad, mum), kid = t.addPerson({ sex: 'F', names: [{ type: 'birth', given: 'Ann', surname: 'Example' }] });
  t.addChild(fam, kid);
  t.markSaved();
  return { t, dad, mum, fam, kid };
}

test('a tree just opened or saved has no changes', () => {
  assert.deepStrictEqual(unsaved(open()), []);
  const { t } = sample();
  assert.deepStrictEqual(unsaved(t), []);
});

test('a changed detail is shown before and after, and only that one', () => {
  const { t, dad } = sample();
  const p = t.person(dad);
  t.updatePerson(dad, { events: [{ ...p.events[0], date: '1807' }, p.events[1], { ...p.events[2], place: 'Elsewhere' }], notes: ['Another note'] });
  assert.deepStrictEqual(short(unsaved(t)), [['changed', 'person', 'John Example',
    'Birth: 1870 · Elmsworth > 1807 · Elmsworth', 'Residence: 1911 · There > 1911 · Elsewhere', 'Note: A note > Another note']]);
});

test('a deleted person comes first, with everything they had', () => {
  const { t, kid, dad } = sample();
  t.updatePerson(dad, { nicks: ['Jack'] });
  t.addPerson({ sex: 'M', names: [{ type: 'birth', given: 'New', surname: 'Person' }] });
  t.deletePerson(kid);
  assert.deepStrictEqual(short(unsaved(t)), [
    ['deleted', 'person', 'Ann Example', 'Name: Ann Example > ', 'Sex: Female > '],
    ['changed', 'person', 'John Example', 'Nicknames:  > Jack'],
    ['changed', 'family', 'John Example & Mary Sample', 'Child: Ann Example > '],
    ['added', 'person', 'New Person', 'Name:  > New Person', 'Sex:  > Male']]);
});

test('sources, primary individual, bookmarks and note formatting', () => {
  const { t, dad, mum } = sample();
  const s = t.addSource({ title: 'Census' });
  t.addCitation({ owner: dad, part: 'event', index: 0 }, { source: s, page: 'p. 4' });
  t.setHome(mum);
  t.toggleBookmark(dad);
  t.updatePerson(dad, { noteFormats: { 'A note': '<b>A note</b>' } });
  assert.deepStrictEqual(short(unsaved(t)), [
    ['changed', 'person', 'John Example', 'Birth source:  > Census · p. 4', 'Note formatting:  > Changed: A note'],
    ['changed', 'tree', 'Tree', 'Primary individual: John Example > Mary Sample', 'Bookmark:  > John Example'],
    ['added', 'source', 'Census', 'Title:  > Census']]);
});

test('they are always compared with the last save, through undo and redo', () => {
  const { t, dad } = sample();
  const nick = (x) => t.updatePerson(dad, { nicks: [x] }), now = () => short(unsaved(t)).map(x => x[3]);
  nick('Jack'); nick('Jacky');
  assert.deepStrictEqual(now(), ['Nicknames:  > Jacky']);
  t.markSaved();
  t.undo();
  assert.deepStrictEqual(now(), ['Nicknames: Jacky > Jack']);
  t.undo();
  assert.deepStrictEqual(now(), ['Nicknames: Jacky > ']);
  t.redo(); t.redo();
  assert.deepStrictEqual(now(), []);
  t.undo(); nick('Johnny');
  assert.deepStrictEqual(now(), ['Nicknames: Jacky > Johnny']);
});

test('changed there and back is no change', () => {
  const { t, dad } = sample();
  t.updatePerson(dad, { nicks: ['Jack'] });
  t.updatePerson(dad, { nicks: [] });
  assert.deepStrictEqual([t.dirty, unsaved(t)], [true, []]);
});

test('no field of a record can change without being listed', () => {
  const t = open(), dates = new Set(['id', 'changed']), missed = [];
  // (links between people and families are kept at both ends, and listed once, with the family)
  const ends = { people: ['fams', 'famc'], families: [] }, seen = new Set();
  for (const coll of ['people', 'families', 'sources', 'repositories', 'media']) for (const [id, rec] of Object.entries(t.data[coll])) for (const key of Object.keys(rec)) {
    if (dates.has(key) || (ends[coll] || []).includes(key) || seen.has(coll + key)) continue;
    const v = rec[key];
    if (coll === 'families' && ['husband', 'wife'].includes(key) && !v) continue;
    if (v === '' || (Array.isArray(v) && !v.length)) continue; // nothing there to change
    seen.add(coll + key);
    const after = open();
    after.data[coll][id][key] = Array.isArray(v) ? v.slice(1) : typeof v === 'boolean' ? !v : v && typeof v === 'string' && !['husband', 'wife', 'repo'].includes(key) ? v + 'x' : null;
    if (!list(t, after).some(x => x.id === id)) missed.push(coll + '.' + key);
  }
  for (const [coll, recs] of [['people', t.people()], ['families', t.familyIds().map(id => t.family(id))]]) for (const rec of recs) rec.events.forEach((e, i) => {
    for (const key of Object.keys(e)) {
      if (seen.has('event' + key)) continue;
      seen.add('event' + key);
      const after = open();
      delete after.data[coll][rec.id].events[i][key];
      if (!list(t, after).some(x => x.id === rec.id)) missed.push('event.' + key);
    }
  });
  assert.deepStrictEqual(missed, []);
  assert.ok(seen.size > 30, String(seen.size));
});

test('saving and opening the tree again gives no changes (as for a recovered tree)', () => {
  const t = open(), again = open(exportGedcom7(t));
  assert.deepStrictEqual(short(list(t, again)), []);
});
