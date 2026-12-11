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

test('surname-first names display surname first, with no space in CJK script', () => {
  const t = new Tree();
  const id = t.addPerson({ sex: 'F', names: [
    { type: 'birth', given: 'Mei-ling', surname: 'Lam', surnameFirst: true },
    { type: 'aka', given: '美玲', surname: '林', surnameFirst: true },
    { type: 'aka', given: 'Lily', surname: 'Lam' }] });
  assert.strictEqual(t.displayName(id), 'Lam Mei-ling');
  const { formatName } = require('../src/js/model.js');
  assert.strictEqual(formatName(t.person(id).names[1]), '林美玲');
  assert.strictEqual(formatName(t.person(id).names[2]), 'Lily Lam');
  assert.strictEqual(formatName({ given: 'Thomas Edward', surname: 'Hartley', suffix: 'III' }), 'Thomas Edward Hartley III');
  // sorting and the surname column are unchanged
  assert.deepStrictEqual(t.sortName(t.person(id)), { surname: 'Lam', given: 'Mei-ling' });
  // the flag is saved, and left out of the file for ordinary names
  const saved = JSON.parse(t.serialize()).people[id].names;
  assert.strictEqual(saved[0].surnameFirst, true);
  assert.ok(!('surnameFirst' in saved[2]));
});

test('new person fields are saved and can be edited', () => {
  const t = new Tree();
  const id = t.addPerson({ names: [{ type: 'birth', given: 'A', surname: 'B' }] });
  t.updatePerson(id, { description: 'Tall', neverMarried: true, refn: '42', fsid: 'LRPW-WQQ', tags: ['Emigrants'],
    events: [{ type: 'DEAT', date: '2000', cause: 'Fever' }] });
  const back = new Tree(JSON.parse(t.serialize()));
  const p = back.person(id);
  assert.deepStrictEqual([p.description, p.neverMarried, p.refn, p.fsid, p.tags, p.events[0].cause], ['Tall', true, '42', 'LRPW-WQQ', ['Emigrants'], 'Fever']);
});

test('photos: add, share, main photo, remove, undo', () => {
  const t = new Tree();
  const a = t.addPerson({ names: [{ type: 'birth', given: 'A', surname: 'B' }] });
  const b = t.addPerson({ names: [{ type: 'birth', given: 'C', surname: 'D' }] });
  const [m1, m2] = t.addPhotos(a, [{ file: 'media/one.jpg', form: 'image/jpeg', title: 'One' }, { file: 'media/two.jpg', form: 'image/jpeg' }]);
  assert.strictEqual(t.mainPhoto(t.person(a)).id, m1);
  // the same file on another person is the same photo
  assert.deepStrictEqual(t.addPhotos(b, [{ file: 'media/two.jpg' }]), [m2]);
  assert.strictEqual(Object.keys(t.data.media).length, 2);
  t.setMainPhoto(a, m2);
  assert.deepStrictEqual(t.photos(t.person(a)).map(x => x.id), [m2, m1]);
  t.updatePhoto(m2, { title: 'Two' });
  assert.strictEqual(t.data.media[m2].title, 'Two');
  // removing from one person keeps it for the other; removing the last use forgets it
  t.removePhoto(a, m2);
  assert.ok(t.data.media[m2]);
  t.deletePerson(b);
  assert.ok(!t.data.media[m2]);
  t.undo();
  assert.ok(t.data.media[m2]);
  // saved and loaded again
  const back = new Tree(JSON.parse(t.serialize()));
  assert.deepStrictEqual(back.photos(back.person(a)).map(x => x.rec.title), ['One']);
});

test('photo file paths: Windows paths, the media folder and back', () => {
  const { MediaFiles: MF } = require('../src/js/model.js');
  const fp = MF.fromPath('C:\\Users\\Tom\\My Pictures\\2006 (Jan)\\IM 23.JPG');
  assert.strictEqual(fp, 'file:///C:/Users/Tom/My%20Pictures/2006%20(Jan)/IM%2023.JPG');
  assert.strictEqual(MF.toPath(fp), 'C:\\Users\\Tom\\My Pictures\\2006 (Jan)\\IM 23.JPG');
  assert.strictEqual(MF.toPath('media/Lily%20Lam.jpg', 'B:\\Documents'), 'B:\\Documents\\media\\Lily Lam.jpg');
  assert.strictEqual(MF.formFor('x.JPG'), 'image/jpeg');
  assert.strictEqual(MF.viewable('image/tiff'), false);
});

test('half-siblings: children of a parent with another partner', () => {
  const { t, mum, kid } = sample();
  const dad2 = t.addPerson({ sex: 'M', names: [{ type: 'birth', given: 'Tom', surname: 'Brown' }] });
  const fam2 = t.addFamily(dad2, mum);
  const half = t.addPerson({ sex: 'M', names: [{ type: 'birth', given: 'Bob', surname: 'Brown' }] });
  t.addChild(fam2, half);
  assert.deepStrictEqual(t.siblings(kid), []);
  const hs = t.halfSiblings(kid);
  assert.strictEqual(hs.length, 1);
  assert.strictEqual(hs[0].person.id, half);
  assert.strictEqual(hs[0].parent.id, mum);
  assert.strictEqual(t.halfSiblings(half)[0].person.id, kid);
});
