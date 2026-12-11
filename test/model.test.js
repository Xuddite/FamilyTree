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
