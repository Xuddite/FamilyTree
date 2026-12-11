const test = require('node:test');
const assert = require('node:assert');
const { Tree } = require('../src/js/model.js');

function sample() {
  const t = new Tree();
  const dad = t.addPerson({ sex: 'M', names: [{ type: 'birth', given: 'John', surname: 'Smith' }] });
  const mum = t.addPerson({ sex: 'F', names: [{ type: 'birth', given: 'Mary', surname: 'Jones' }] });
  const fam = t.addFamily(dad, mum);
  const kid = t.addPerson({ sex: 'F', names: [{ type: 'birth', given: 'Ann', surname: 'Smith' }], events: [{ type: 'BIRT', date: '1900' }] });
  t.addChild(fam, kid);
  return { t, dad, mum, fam, kid };
}

test('links are two-way', () => {
  const { t, dad, mum, fam, kid } = sample();
  assert.deepStrictEqual(t.checkLinks(), []);
  assert.strictEqual(t.primaryParents(kid).father.id, dad);
  assert.strictEqual(t.spouseFamilies(mum)[0].spouse.id, dad);
  assert.strictEqual(t.children(fam)[0].id, kid);
  assert.strictEqual(t.meta.homePerson, dad);
});

test('undo and redo restore the tree', () => {
  const { t, kid } = sample();
  t.updatePerson(kid, { names: [{ type: 'birth', given: 'Annie', surname: 'Smith' }] });
  assert.strictEqual(t.displayName(kid), 'Annie Smith');
  t.undo();
  assert.strictEqual(t.displayName(kid), 'Ann Smith');
  t.redo();
  assert.strictEqual(t.displayName(kid), 'Annie Smith');
});

test('deleting a person cleans up links', () => {
  const { t, dad, mum, fam, kid } = sample();
  t.deletePerson(dad);
  assert.deepStrictEqual(t.checkLinks(), []);
  assert.strictEqual(t.family(fam).husband, null);
  assert.strictEqual(t.meta.homePerson, mum);
  t.deletePerson(kid);
  assert.strictEqual(t.family(fam), null, 'family with only one spouse and nothing else is removed');
  assert.deepStrictEqual(t.checkLinks(), []);
});

test('children insert in birth order and can be reordered', () => {
  const { t, fam, kid } = sample();
  const older = t.addPerson({ names: [{ type: 'birth', given: 'Bob', surname: 'Smith' }], events: [{ type: 'BIRT', date: '1895' }] });
  t.addChild(fam, older);
  assert.deepStrictEqual(t.family(fam).children, [older, kid]);
  t.moveChild(fam, older, 1);
  assert.deepStrictEqual(t.family(fam).children, [kid, older]);
});

test('serialize and parse give the same tree', () => {
  const { t } = sample();
  const text = t.serialize();
  const t2 = Tree.parse(text);
  assert.strictEqual(t2.serialize(), text);
  assert.match(text, /"format": "ftree"/);
});

test('primary individual can be changed', () => {
  const { t, kid } = sample();
  t.setHome(kid);
  assert.strictEqual(Tree.parse(t.serialize()).meta.homePerson, kid);
});

test('undoing back to the saved state clears unsaved changes', () => {
  const { t, kid } = sample();
  t.markSaved();
  assert.strictEqual(t.dirty, false);
  t.updatePerson(kid, { nick: 'Annie' });
  assert.strictEqual(t.dirty, true);
  t.undo();
  assert.strictEqual(t.dirty, false);
  t.redo();
  assert.strictEqual(t.dirty, true);
});

test('same-sex couples: nobody\'s sex is changed and labels follow the person', () => {
  const t = new Tree();
  const a = t.addPerson({ sex: 'F', names: [{ type: 'birth', given: 'Ann', surname: 'X' }] });
  const b = t.addPerson({ sex: 'F', names: [{ type: 'birth', given: 'Beth', surname: 'Y' }] });
  const u = t.addPerson({ sex: 'U', names: [{ type: 'birth', given: 'Pat', surname: 'Z' }] });
  const fam = t.addFamily(a, b); // a woman in the first slot
  t.addChild(fam, u);
  assert.deepStrictEqual(t.checkLinks(), []);
  assert.strictEqual(t.person(a).sex, 'F');
  assert.strictEqual(t.spouseLabel(t.person(a)), 'Wife');
  assert.strictEqual(t.parentLabel(t.primaryParents(u).father), 'Mother');
  // someone of unknown sex placed in a family keeps unknown sex
  const f2 = t.addFamily(u, null);
  assert.strictEqual(t.person(u).sex, 'U');
  assert.strictEqual(t.spouseLabel(t.person(u)), 'Spouse');
  // the free slot is used whatever the sex
  assert.strictEqual(t.slotFor(t.family(f2), t.person(a)), 'wife');
  assert.strictEqual(t.slotFor({ husband: null, wife: 'I9' }, t.person(a)), 'husband');
  assert.strictEqual(t.emptySlotSex({ husband: a, wife: null }, 'wife'), 'M');
});
