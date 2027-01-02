const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { Tree, capitals, formatName } = require('../src/js/model.js');
const { exportGedcom } = require('../src/js/gedcom-export.js');
const { importGedcom } = require('../src/js/gedcom-import.js');
const { exportGedcom7, readTreeFile } = require('../src/js/gedcom7.js');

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

test('a copy made from a snapshot is the same tree', () => {
  const { t } = sample();
  const t2 = new Tree(JSON.parse(JSON.stringify(t.snapshot())));
  assert.deepStrictEqual(t2.snapshot(), t.snapshot());
});

test('primary individual can be changed', () => {
  const { t, kid } = sample();
  t.setHome(kid);
  assert.strictEqual(t.snapshot().meta.homePerson, kid);
});

test('undoing back to the saved state clears unsaved changes', () => {
  const { t, kid } = sample();
  t.markSaved();
  assert.strictEqual(t.dirty, false);
  t.updatePerson(kid, { nicks: ['Annie'] });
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
  const saved = t.snapshot().people[id].names;
  assert.strictEqual(saved[0].surnameFirst, true);
  assert.ok(!('surnameFirst' in saved[2]));
});

test('new person fields are saved and can be edited', () => {
  const t = new Tree();
  const id = t.addPerson({ names: [{ type: 'birth', given: 'A', surname: 'B' }] });
  t.updatePerson(id, { description: 'Tall', neverMarried: true, refn: '42', fsid: 'LRPW-WQQ', tags: ['Emigrants'],
    events: [{ type: 'DEAT', date: '2000', cause: 'Fever' }] });
  const back = new Tree(t.snapshot());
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
  const back = new Tree(t.snapshot());
  assert.deepStrictEqual(back.photos(back.person(a)).map(x => x.rec.title), ['One']);
});

test('documents, sound and video beside the photos', () => {
  const { MediaFiles: MF } = require('../src/js/model.js'), t = new Tree(), a = t.addPerson({});
  const [doc, sound, one, two] = t.addPhotos(a, ['will.pdf', 'talk.mp3', 'one.jpg', 'two.png'].map(x => ({ file: 'media/' + x, form: MF.formFor(x) })));
  assert.strictEqual(t.undoStack[t.undoStack.length - 1].label.split(' to ')[0], 'Add file');
  assert.deepStrictEqual(t.photos(a).map(x => MF.kind(x.rec)), ['document', 'sound', 'photo', 'photo']);
  assert.deepStrictEqual([t.mainPhoto(a).id, MF.count(t.photos(a)), MF.count([])], [one, '2 photos, 2 files', '']);
  t.setMainPhoto(a, two);
  assert.strictEqual(t.mainPhoto(a).id, two);
  // Only a photo is marked as the main one for other programs
  const text = exportGedcom(t, { simplified: true, baseDir: 'B:\\Tree' }), blocks = text.split('\r\n1 OBJE\r\n').slice(1);
  assert.deepStrictEqual(blocks.map(x => [/FORM (\w+)/.exec(x)[1], (/_PRIM (.)/.exec(x) || [])[1]]), [['png', 'Y'], ['pdf', undefined], ['mp3', undefined], ['jpg', 'N']]);
  assert.deepStrictEqual(MF.kind(new Tree(importGedcom(text).data).photos('I1')[2].rec), 'sound');
  // What says it is a picture no longer does once the file is another kind
  t.data.media[doc].medi = 'BOOK'; t.data.media[one].medi = 'PHOTO';
  t.updatePhoto(one, { file: 'media/x.mp4', form: 'video/mp4' }); t.updatePhoto(doc, { file: 'media/y.docx', form: MF.formFor('y.docx') });
  assert.deepStrictEqual([t.data.media[one].medi, t.data.media[doc].medi], [undefined, 'BOOK']);
  t.removePhoto(a, two); t.removePhoto(a, sound);
  assert.strictEqual(t.mainPhoto(a), null);
  assert.deepStrictEqual([MF.kind({ file: 'x', form: '' }), MF.kind({ file: 'x.mp4', form: 'application/octet-stream' }), MF.formFor('x.exe'), MF.formFor('x.html'), MF.formFor('x.docm')], ['photo', 'video', '', '', '']);
  assert.deepStrictEqual([MF.ext551('audio/wav', 'data:audio/wav;base64,AA'), MF.ext551('image/jpeg', ''), MF.name('data:audio/wav;base64,AA')], ['wav', 'jpg', 'File']);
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
  const list = (id) => t.siblingList(id).map(x => [x.person.id, x.kind, x.via && x.via.id]);
  assert.deepStrictEqual(list(kid), [[half, 'half', mum]]);
  assert.deepStrictEqual(list(half), [[kid, 'half', mum]]);
});

test('step links: half-siblings through the shared parent, step-siblings through the step-parent', () => {
  const { t, dad, kid } = sample();
  const P = (given, sex) => t.addPerson({ sex: sex || 'F', names: [{ type: 'birth', given, surname: 'X' }] });
  // Dad remarries; Ann is added to the new family as a step child
  const stepmum = P('Sue');
  const fam2 = t.addFamily(dad, stepmum);
  t.addChild(fam2, kid, 'step');
  const baby = P('Baby');
  t.addChild(fam2, baby);
  // Sue's son from her first marriage
  const sueEx = P('Rob', 'M');
  const fam3 = t.addFamily(sueEx, stepmum);
  const sueSon = P('Sam', 'M');
  t.addChild(fam3, sueSon);

  const kinds = (id) => Object.fromEntries(t.siblingList(id).map(x => [t.displayName(x.person.id), x.kind + (x.via ? ':' + t.displayName(x.via.id) : '')]));
  assert.deepStrictEqual(kinds(kid), { 'Baby X': 'half:John Smith', 'Sam X': 'step:Sue X' });
  assert.deepStrictEqual(kinds(baby), { 'Ann Smith': 'half:John Smith', 'Sam X': 'half:Sue X' });
  assert.strictEqual(kinds(sueSon)['Ann Smith'], 'step:John Smith');
});

test('step-siblings show up even without a step link, and a shared family record means full siblings', () => {
  const { t, dad, mum, fam, kid } = sample();
  const P = (given) => t.addPerson({ sex: 'F', names: [{ type: 'birth', given, surname: 'X' }] });
  const sis = P('Sis'); t.addChild(fam, sis);
  // a family record with only Mum in it, holding both girls, still makes them full sisters
  const solo = t.addFamily(null, P('Solo'));
  const a = P('A'), b = P('B'); t.addChild(solo, a); t.addChild(solo, b);
  assert.strictEqual(t.siblingList(a)[0].kind, 'full');
  // Mum's second husband's daughter from his first marriage: Ann's step-sister
  const h2 = t.addPerson({ sex: 'M', names: [{ type: 'birth', given: 'Hal', surname: 'X' }] });
  t.addFamily(h2, mum);
  const f0 = t.addFamily(h2, P('Ex'));
  const hd = P('Hd'); t.addChild(f0, hd);
  const list = t.siblingList(kid);
  assert.deepStrictEqual(list.map(x => x.kind).sort(), ['full', 'step']);
  assert.strictEqual(list.find(x => x.kind === 'step').via.id, h2);
  assert.ok(!t.siblingList(kid).some(x => x.person.id === dad));
});

test('a step-grandparent: mum keeps her birth parents as main, step family is an extra set', () => {
  const t = new Tree();
  const P = (given, sex) => t.addPerson({ sex: sex || 'F', names: [{ type: 'birth', given, surname: 'X' }] });
  const grandma = P('Grandma'), bioDad = P('BioDad', 'M'), grandpa = P('Grandpa', 'M');
  const fBirth = t.addFamily(bioDad, grandma);
  const fStep = t.addFamily(grandpa, grandma);
  const mum = P('Mum');
  t.addChild(fBirth, mum);
  t.addChild(fStep, mum, 'step');
  const pfs = t.parentFamilies(mum);
  assert.strictEqual(pfs[0].father.id, bioDad);            // birth parents stay the main ones
  assert.strictEqual(pfs[1].father.id, grandpa);
  assert.strictEqual(pfs[1].pedi, 'step');
  // Grandpa's own children with Grandma are Mum's half-siblings (through Grandma)
  const uncle = P('Uncle', 'M'); t.addChild(fStep, uncle);
  assert.deepStrictEqual(t.siblingList(mum).map(x => [x.kind, x.via.id]), [['half', grandma]]);
  assert.ok(Tree.isParentPedi('adopted') && !Tree.isParentPedi('step') && !Tree.isParentPedi('foster'));
});

test('undo history is capped by memory as well as by steps', () => {
  const { t, kid } = sample();
  const saved = Tree.UNDO_MAX_CHARS;
  try {
    Tree.UNDO_MAX_CHARS = JSON.stringify(t.data).length * 3.5; // room for about 3 copies
    for (let i = 0; i < 10; i++) t.updatePerson(kid, { nicks: ['n' + i] });
    assert.ok(t.undoStack.length >= 1 && t.undoStack.length <= 3, 'kept ' + t.undoStack.length);
    t.undo();
    assert.deepStrictEqual(t.person(kid).nicks, ['n8']);
  } finally { Tree.UNDO_MAX_CHARS = saved; }
});

test('living people are worked out from dates and relatives', () => {
  const { t, dad, mum, kid } = sample(); // kid born 1900, parents have no dates
  assert.strictEqual(t.isLiving(kid, 2026), false);
  assert.strictEqual(t.isLiving(dad, 2026), false, 'a parent of someone born in 1900 is not living');
  const young = t.addPerson({ names: [{ type: 'birth', given: 'Zoe', surname: 'Smith' }], events: [{ type: 'BIRT', date: '12 MAR 1990', place: 'Leeds' }] });
  const nodates = t.addPerson({ names: [{ type: 'birth', given: 'Unknown', surname: 'Brown' }] });
  const died = t.addPerson({ names: [{ type: 'birth', given: 'Gone', surname: 'Brown' }], events: [{ type: 'BIRT', date: '1990' }, { type: 'DEAT', date: '2020' }] });
  assert.strictEqual(t.isLiving(young, 2026), true);
  assert.strictEqual(t.isLiving(nodates, 2026), true, 'no dates counts as living, to be safe');
  assert.strictEqual(t.isLiving(died, 2026), false);
  assert.strictEqual(t.isLiving(mum, 2026), false);
});

test('a privatized copy hides living people but keeps the family links', () => {
  const { t, kid } = sample();
  const zoe = t.addPerson({ names: [{ type: 'birth', given: 'Zoe', surname: 'Smith' }], events: [{ type: 'BIRT', date: '1990', place: 'Leeds' }], notes: ['secret'] });
  const fam = t.addFamily(kid, null);
  t.addChild(fam, zoe);
  const copy = t.privatizedCopy(2026);
  assert.strictEqual(copy.displayName(zoe), 'Living Smith');
  assert.deepStrictEqual(copy.person(zoe).events, []);
  assert.deepStrictEqual(copy.person(zoe).notes, []);
  assert.strictEqual(copy.primaryParents(zoe).father ? copy.primaryParents(zoe).father.id : copy.primaryParents(zoe).mother.id, kid);
  assert.strictEqual(copy.displayName(kid), 'Ann Smith', 'people who have died are unchanged');
  assert.strictEqual(t.displayName(zoe), 'Zoe Smith', 'the real tree is not changed');
  assert.deepStrictEqual(copy.checkLinks(), []);
});

test('relationship names', () => {
  const { relationshipTerm: T } = require('../src/js/model.js');
  assert.strictEqual(T(0, 1, 'F'), 'daughter');
  assert.strictEqual(T(5, 0, 'M'), '3rd great-grandfather');
  assert.strictEqual(T(3, 1, 'F'), 'great-aunt');
  assert.strictEqual(T(1, 2, 'U'), 'nephew or niece');
  assert.strictEqual(T(2, 2, 'M'), 'first cousin');
  assert.strictEqual(T(3, 4, 'M'), 'second cousin once removed');
  assert.strictEqual(T(2, 5, 'M'), 'first cousin 3 times removed');
  assert.strictEqual(T(1, 1, 'M', { half: true }), 'half-brother');
  assert.strictEqual(T(3, 3, 'F', { prefix: 'step' }), 'step second cousin');
  assert.strictEqual(T(2, 0, 'M', { prefix: 'step' }), 'step-grandfather');
});

test('how two people are related: blood, step, in-law', () => {
  const t = new Tree();
  const P = (given, sex) => t.addPerson({ sex: sex || 'F', names: [{ type: 'birth', given, surname: 'X' }] });
  const kids = (fam, ...ids) => ids.forEach(id => t.addChild(fam, id));
  // Grandma's first husband (my mum's dad) died; she married Grandpa, who raised Mum
  const grandma = P('Grandma'), bioDad = P('BioDad', 'M'), grandpa = P('Grandpa', 'M');
  const fBirth = t.addFamily(bioDad, grandma), fStep = t.addFamily(grandpa, grandma);
  const mum = P('Mum'); t.addChild(fBirth, mum); t.addChild(fStep, mum, 'step');
  const dad = P('Dad', 'M'); const fMe = t.addFamily(dad, mum);
  const me = P('Me', 'M'); const sis = P('Sis'); kids(fMe, me, sis);
  // Grandpa's parents, his sister, her daughter and the daughter's children
  const ggpa = P('GGpa', 'M'), ggma = P('GGma'); const fGG = t.addFamily(ggpa, ggma); kids(fGG, grandpa);
  const greatAunt = P('GreatAunt'); kids(fGG, greatAunt);
  const gaFam = t.addFamily(P('GAHusband', 'M'), greatAunt);
  const cousinMum = P('CousinMum'); kids(gaFam, cousinMum);
  const cmFam = t.addFamily(P('CMHusband', 'M'), cousinMum);
  const cousin = P('Cousin', 'M'); kids(cmFam, cousin);
  const cousinKid = P('CousinKid'); kids(t.addFamily(cousin, null), cousinKid);

  let r = t.relationship(me, cousin);
  assert.strictEqual(r.kind, 'step');
  assert.strictEqual(r.blood, false);
  assert.strictEqual(r.term, 'step second cousin');
  assert.deepStrictEqual(r.steps.map(s => [s.parent.id, s.child.id, s.link]), [[grandpa, mum, 'step']]);
  assert.strictEqual(t.relationship(me, cousinKid).term, 'step second cousin once removed');
  assert.strictEqual(t.relationship(me, grandpa).term, 'step-grandfather');
  assert.strictEqual(t.relationship(me, greatAunt).term, 'step-great-aunt');
  // Blood relatives stay blood
  r = t.relationship(me, bioDad);
  assert.strictEqual(r.kind, 'blood');
  assert.strictEqual(r.term, 'grandfather');
  assert.strictEqual(t.relationship(me, sis).term, 'sister');
  assert.strictEqual(t.relationship(sis, me).term, 'brother');
  assert.strictEqual(t.relationship(grandma, me).term, 'grandson');
  // Spouse and in-laws
  assert.strictEqual(t.relationship(mum, dad).term, 'husband');
  const dadsSis = P('Aunt'); const fDadP = t.addFamily(P('DadsDad', 'M'), P('DadsMum')); kids(fDadP, dad, dadsSis);
  assert.strictEqual(t.relationship(me, dadsSis).term, 'aunt');
  assert.strictEqual(t.relationship(mum, dadsSis).term, 'sister-in-law');
  assert.strictEqual(t.relationship(dadsSis, mum).term, 'sister-in-law');
  assert.strictEqual(t.relationship(grandma, dad).term, 'son-in-law');
  assert.strictEqual(t.relationship(mum, t.primaryParents(dad).father.id).term, 'father-in-law');
  // Not related at all
  const stranger = P('Stranger');
  assert.deepStrictEqual([t.relationship(me, stranger).kind, t.relationship(me, stranger).term], ['none', null]);
});

test('relationship: half relations, and a step-parent by marriage alone', () => {
  const { t, dad, mum, kid } = sample();
  const P = (given, sex) => t.addPerson({ sex: sex || 'F', names: [{ type: 'birth', given, surname: 'X' }] });
  const mum2 = P('Mum2'); const f2 = t.addFamily(dad, mum2);
  const halfBro = P('HalfBro', 'M'); t.addChild(f2, halfBro);
  let r = t.relationship(kid, halfBro);
  assert.strictEqual(r.term, 'half-brother');
  assert.strictEqual(r.blood, true);
  // Dad's second wife: never linked to Ann as a parent, but married to her father
  r = t.relationship(kid, mum2);
  assert.strictEqual(r.term, 'step-mother');
  assert.strictEqual(r.steps[0].link, 'marriage');
  assert.strictEqual(r.steps[0].through.id, dad);
  // Mum2's daughter from another marriage
  const sd = P('StepSis'); t.addChild(t.addFamily(P('Other', 'M'), mum2), sd);
  assert.strictEqual(t.relationship(kid, sd).term, 'step-sister');
  // A child in a family record with only one parent entered is still a full sibling
  const solo = t.addFamily(null, mum);
  const a = P('A'), b = P('B'); t.addChild(solo, a); t.addChild(solo, b);
  assert.strictEqual(t.relationship(a, b).term, 'sister');
});

test('a person can have several nicknames, and an old single nickname is kept', () => {
  const { t, kid } = sample();
  t.updatePerson(kid, { nicks: ['Annie', 'Nan'] });
  assert.deepStrictEqual(t.person(kid).nicks, ['Annie', 'Nan']);
  const old = Tree.normalizeData({ people: { I9: { id: 'I9', names: [{ type: 'birth', given: 'Tom' }], nick: 'Tommy' } } });
  assert.deepStrictEqual(old.people.I9.nicks, ['Tommy']);
  assert.ok(!('nick' in old.people.I9));
});

test('a christening with a date is used when the birth has none', () => {
  const { t, kid } = sample();
  t.updatePerson(kid, { events: [{ type: 'BIRT', place: 'Elmsworth' }, { type: 'CHR', date: '3 MAR 1901' }, { type: 'DEAT' }, { type: 'BURI', date: '1950' }] });
  assert.strictEqual(t.lifespan(kid), '1901–1950');
  t.updatePerson(kid, { events: [{ type: 'BIRT', date: '1 MAR 1901' }, { type: 'CHR', date: '3 MAR 1901' }] });
  assert.strictEqual(t.birth(t.person(kid)).type, 'BIRT');
  t.updatePerson(kid, { events: [{ type: 'BIRT' }, { type: 'CHR', place: 'Elmsworth' }] });
  assert.strictEqual(t.birth(t.person(kid)).type, 'CHR');
  t.updatePerson(kid, { events: [{ type: 'BIRT' }, { type: 'CHR' }] });
  assert.strictEqual(t.birth(t.person(kid)).type, 'BIRT');
});

test('nobody can be made their own ancestor', () => {
  const { t, dad, mum, fam, kid } = sample();
  const P = (given, sex) => t.addPerson({ sex, names: [{ type: 'birth', given, surname: 'X' }] });
  const man = P('Max', 'M'), fam2 = t.addFamily(man, kid), grandkid = P('Gil', 'M');
  t.addChild(fam2, grandkid);
  const above = t.addFamily(grandkid, null), before = JSON.stringify(t.data);
  const why = /John Smith is an ancestor of Gil X, so they cannot also be their child\./;
  assert.throws(() => t.addChild(above, dad), why);
  assert.throws(() => t.setSpouse(fam, 'wife', kid), /cannot be their own parent/);
  assert.throws(() => t.saveFamily(above, { husband: grandkid, wife: null, children: [{ id: dad, pedi: 'birth' }] }), why);
  assert.strictEqual(JSON.stringify(t.data), before, 'nothing changed');

  // The other way round: a descendant can't be put in as the parent
  const up = t.addFamily(null, P('Una', 'F'));
  t.addChild(up, dad);
  assert.throws(() => t.setSpouse(up, 'husband', grandkid), why);
  assert.throws(() => t.setCouple(up, grandkid, null), why);

  // Cousins marrying, a step link, and removing the person in the same edit are all fine
  t.addChild(above, dad, 'step');
  assert.strictEqual(t.childPedi(dad, above), 'step');
  assert.throws(() => t.addChild(above, dad), why);
  t.saveFamily(up, { husband: grandkid, wife: null, children: [] });
  assert.strictEqual(t.family(up).husband, grandkid);
  assert.deepStrictEqual(t.checkLinks(), []);
  assert.ok(mum);
});

test('a file that already has someone as their own ancestor opens, and can be put right', () => {
  const { t, dad, fam, kid } = sample();
  const f2 = t.addFamily(kid, null);
  t.family(f2).children.push(dad);
  t.person(dad).famc.push({ fam: f2 }); // as another program might have written it
  t.saveFamily(f2, { notes: ['still editable'], husband: kid, wife: null, children: [{ id: dad, pedi: 'birth' }] });
  assert.deepStrictEqual(t.family(f2).notes, ['still editable']);
  t.saveFamily(f2, { husband: kid, wife: null, children: [], notes: ['x'] });
  assert.deepStrictEqual(t.person(dad).famc, []);
  assert.ok(t.family(fam));
});

test('living, dead or not known', () => {
  const { t, kid } = sample();
  const alone = t.addPerson({ names: [{ type: 'birth', given: 'Zara', surname: 'X' }] });
  const set = (...events) => { t.updatePerson(alone, { events }); return [t.livingStatus(alone, 2026), t.isLiving(alone, 2026)]; };
  assert.deepStrictEqual(set(), ['unknown', true]);
  assert.deepStrictEqual(set({ type: 'BIRT', date: '1927' }), ['living', true]);
  assert.deepStrictEqual(set({ type: 'BIRT', date: '1921' }), ['living', true], 'up to 105');
  assert.deepStrictEqual(set({ type: 'BIRT', date: '1920' }), ['dead', false], 'over 105');
  assert.deepStrictEqual(set({ type: 'BIRT', date: '1990' }, { type: 'CREM' }), ['dead', false]);
  assert.ok(kid);

  // Someone said they are alive: that counts for more than any dates, but not than a death
  t.updatePerson(alone, { living: true });
  assert.deepStrictEqual(set(), ['living', true]);
  assert.deepStrictEqual(set({ type: 'CENS', date: '1890' }), ['living', true]);
  assert.deepStrictEqual(set({ type: 'BIRT', date: '1900' }), ['living', true], 'whatever their age');
  assert.doesNotMatch(JSON.stringify(t.privatizedCopy(2026).person(alone)), /Zara|1900/);
  assert.deepStrictEqual(set({ type: 'BIRT', date: '1900' }, { type: 'BURI' }), ['dead', false]);
  assert.deepStrictEqual(set({ type: 'DEAT', unsure: true, note: 'Perhaps in the war?' }), ['living', true]);
  assert.strictEqual(t.lifespan(alone), '');
  assert.deepStrictEqual(set({ type: 'DEAT' }), ['dead', false]);
  assert.strictEqual(t.lifespan(alone), 'deceased');
  t.updatePerson(alone, { living: false });
  assert.deepStrictEqual(set({ type: 'CENS', date: '1890' }), ['dead', false]);
});

test('sources: add, use, move to another event, change where it is kept, undo', () => {
  const { t, kid } = sample();
  const s = t.addSource({ title: 'Register', repoName: 'Example Archive', repoAddress: '1 Example Street', callno: 'X1' });
  const birth = { owner: kid, part: 'event', index: 0 }, all = { owner: kid, part: 'record', index: 0 };
  t.addCitation(birth, { source: s, page: 'p. 1', text: '' });
  assert.deepStrictEqual(t.citedPart(birth).citations, [{ source: s, page: 'p. 1' }]);
  t.updateCitation(birth, 0, { source: s, page: 'p. 2' }, all);
  assert.deepStrictEqual([t.citedPart(birth).citations || [], t.person(kid).citations], [[], [{ source: s, page: 'p. 2' }]]);
  t.addCitation(all, { source: 'S99' }); // no such source
  assert.strictEqual(t.citations(kid).length, 1);

  // Another source in the same archive shares it; an archive nobody uses any more is forgotten
  const two = t.addSource({ title: 'Second', repoName: 'Example Archive' });
  assert.strictEqual(t.source(two).repo, t.source(s).repo);
  t.updateSource(s, { repoName: '' });
  assert.strictEqual(Object.keys(t.data.repositories).length, 1);
  t.updateSource(two, { repoName: 'Another Archive' });
  assert.deepStrictEqual(Object.values(t.data.repositories).map(r => r.name), ['Another Archive']);
  t.removeCitation(all, 0);
  assert.strictEqual(t.citations(kid).length, 0);
  t.undo();
  assert.strictEqual(t.citations(kid).length, 1);
});

test('surnames in capitals, and nicknames, for showing on the screen', () => {
  for (const [surname, shown] of [['Hartley', 'HARTLEY'], ['smith', 'SMITH'], ['McDonald', 'McDONALD'], ['MacLeod', 'MacLEOD'], ['Mackie', 'MACKIE'], ['van der Berg', 'van der BERG'], ["O'Brien", "O'BRIEN"],
    ["d'Arcy", "d'ARCY"], ['Hartley-Müller', 'HARTLEY-MÜLLER'], ['', ''], ['林', '林']]) assert.strictEqual(capitals(surname), shown);
  const n = { prefix: 'Dr', given: 'John Paul', surname: 'Example', suffix: 'Jr' };
  assert.strictEqual(formatName(n), 'Dr John Paul Example Jr');
  assert.strictEqual(formatName(n, { capitals: true, nick: '(Jack)' }), 'Dr John Paul (Jack) EXAMPLE Jr');
  assert.strictEqual(formatName({ given: 'Mei-ling', surname: 'Lam', surnameFirst: true }, { capitals: true, nick: '“May”' }), 'LAM Mei-ling “May”');
});

test('on this day: births, marriages and deaths on the same date in any year', () => {
  const t = new Tree(), person = (given, events) => t.addPerson({ names: [{ type: 'birth', given, surname: 'Example' }], events: Object.entries(events).map(([type, date]) => ({ type, date })) });
  const a = person('Ann', { BIRT: '24 DEC 1900', DEAT: '24 DEC 1980' }), b = person('Bob', { BIRT: 'ABT 24 DEC 1890', DEAT: 'DEC 1950' });
  person('Cid', { BIRT: '29 FEB 1804', DEAT: '24 DEC' });
  person('Dee', { BIRT: '28 FEB 1700', BURI: '24 DEC 1750', DEAT: '24 DEC 2030' });
  t.updateFamily(t.addFamily(b, a), { events: [{ type: 'MARR', date: '24 DEC 1920' }] });
  const on = (...day) => t.onThisDay(new Date(...day)).map(x => [x.type, x.year, x.people.map(p => p.names[0].given).join('+')].join(' '));
  assert.deepStrictEqual(on(2026, 11, 24), ['BIRT 1900 Ann', 'MARR 1920 Bob+Ann', 'DEAT 1980 Ann', 'DEAT  Cid'], 'exact dates up to now, the oldest first and no year last');
  assert.deepStrictEqual(on(2026, 11, 23), []);
  assert.deepStrictEqual([on(2027, 1, 28), on(2028, 1, 28), on(2028, 1, 29)], [['BIRT 1700 Dee', 'BIRT 1804 Cid'], ['BIRT 1700 Dee'], ['BIRT 1804 Cid']]);
});

test('undoing back to the oldest step that was kept is not the saved file, once older steps were dropped', () => {
  const steps = Tree.UNDO_STEPS, chars = Tree.UNDO_MAX_CHARS;
  try {
    for (const [n, max] of [[3, chars], [steps, 1]]) {
      Tree.UNDO_STEPS = n; Tree.UNDO_MAX_CHARS = max;
      const { t: made, kid } = sample(), t = new Tree(made.data), type = (i) => t.updatePerson(kid, { description: 'text ' + i });
      t.markSaved();
      for (let i = 0; i < 6; i++) type(i);
      while (t.canUndo()) t.undo();
      assert.deepStrictEqual([t.person(kid).description !== undefined, t.dirty], [true, true]);
      t.markSaved(); // with nothing to undo
      assert.strictEqual(t.dirty, false);
      type(7);
      assert.strictEqual(t.dirty, true);
      t.undo();
      assert.strictEqual(t.dirty, false);
    }
  } finally { Tree.UNDO_STEPS = steps; Tree.UNDO_MAX_CHARS = chars; }
});

test('the ID of someone who was deleted is not given to anyone else, so what pointed at them does not point at a stranger', () => {
  const open = (...more) => new Tree(readTreeFile(['0 HEAD', '1 GEDC', '2 VERS 7.0', '0 @I1@ INDI', '1 NAME Ann /Example/', '1 BAPM', '2 DATE 1900', '2 ASSO @I3@', '3 ROLE GODP', '1 FAMS @F1@', '2 NOTE Parted here',
    '0 @I2@ INDI', '1 NAME Bob /Example/', '1 FAMS @F1@', '0 @I3@ INDI', '1 NAME Cal /Example/', '0 @F1@ FAM', '1 HUSB @I2@', '1 WIFE @I1@', ...more, '0 TRLR'].join('\n')).data);
  const t = open();
  t.deletePerson('I3');
  const id = t.addPerson({});
  assert.strictEqual(id, 'I4');
  assert.match(exportGedcom7(t), /2 ASSO @VOID@/);
  t.undo(); t.undo();
  assert.ok(t.person('I3'));
  assert.strictEqual(t.addPerson({}), 'I5');
  t.deleteFamily('F1');
  assert.strictEqual(t.addFamily('I2', 'I1'), 'F2');
  assert.ok(!exportGedcom7(t).includes('Parted here'));
});

test('a new child born on the same day as another goes after them', () => {
  const t = new Tree(), f = t.addFamily(t.addPerson({}), null);
  const kids = ['5 MAY 1902', '5 MAY 1902', '5 MAY 1902', '1900'].map(date => { const id = t.addPerson({ events: [{ type: 'BIRT', date }] }); t.addChild(f, id); return id; });
  assert.deepStrictEqual(t.family(f).children, [kids[3], kids[0], kids[1], kids[2]]);
});

test('a family with a photo or a source stays when one of the couple is deleted', () => {
  for (const more of [{ media: [{ id: 'M1' }] }, { citations: [{ source: 'S1', page: 'entry 12' }] }, {}]) {
    const t = new Tree(), a = t.addPerson({}), b = t.addPerson({}), f = t.addFamily(a, b);
    t.data.media.M1 = { id: 'M1', file: 'media/wedding.jpg', form: 'image/jpeg', title: '' };
    t.addSource({ title: 'Register' });
    Object.assign(t.family(f), more);
    t.deletePerson(b);
    assert.deepStrictEqual([!!t.family(f), !!t.data.media.M1, t.checkLinks()], [!!Object.keys(more).length, !!more.media, []]);
    t.deletePerson(a);
    assert.strictEqual(t.family(f), null, 'with nobody in it, it goes');
  }
});

test('deleting a source also deletes its repository, if nothing else needs that', () => {
  const t = new Tree(), a = t.addSource({ title: 'One', repoName: 'Example Archive' }), b = t.addSource({ title: 'Two', repoName: 'Example Archive' }), c = t.addSource({ title: 'Three', repoName: 'Other Archive' });
  t.data.repositories.R9 = { id: 'R9', name: 'Never used', address: '', extra: [] };
  t.repository(t.source(c).repo).extra = ['0 PHON 555 0100'];
  const names = () => Object.values(t.data.repositories).map(r => r.name).sort();
  t.deleteSource(a);
  assert.deepStrictEqual(names(), ['Example Archive', 'Never used', 'Other Archive']);
  t.deleteSource(b);
  t.deleteSource(c);
  assert.deepStrictEqual(names(), ['Never used', 'Other Archive']);
});

test('editing a source never takes the address off a repository that others use', () => {
  const make = () => {
    const t = new Tree(), a = t.addSource({ title: 'One', repoName: 'Dale Library', repoAddress: '4 Dale Road' }), b = t.addSource({ title: 'Two', repoName: 'Mill Archive', repoAddress: '9 Mill Lane' });
    return { t, a, b, at: (s) => { const r = t.repository(t.source(s).repo); return r && r.name + ', ' + r.address; } };
  };
  let { t, a, b, at } = make();
  // A new source there, with nothing in the address box
  const c = t.addSource({ title: 'Three', repoName: 'Dale Library', repoAddress: '' });
  assert.deepStrictEqual([at(a), at(c)], ['Dale Library, 4 Dale Road', 'Dale Library, 4 Dale Road']);
  // Another name typed over it, with the last one's address still in the box
  t.updateSource(a, { repoName: 'Mill Archive', repoAddress: '4 Dale Road' });
  assert.deepStrictEqual([at(a), at(b), at(c)], ['Mill Archive, 9 Mill Lane', 'Mill Archive, 9 Mill Lane', 'Dale Library, 4 Dale Road']);
  // Changed or cleared on purpose
  t.updateSource(b, { repoName: 'Mill Archive', repoAddress: '10 Mill Lane' });
  assert.strictEqual(at(a), 'Mill Archive, 10 Mill Lane');
  t.updateSource(b, { repoName: 'Mill Archive', repoAddress: '' });
  assert.strictEqual(at(a), 'Mill Archive, ');
  t.updateSource(c, { repoName: 'New Archive', repoAddress: '4 Dale Road' });
  assert.strictEqual(at(c), 'New Archive, 4 Dale Road');

  // Two repositories of the same name: each source stays with its own
  ({ t, a, b, at } = make());
  Object.assign(t.repository(t.source(b).repo), { name: 'Dale Library ', address: 'Mill Lane\nElmsworth', extra: ['0 PHON 555 0100'] });
  const repos = JSON.stringify(t.data.repositories);
  t.updateSource(b, { title: 'Second', repoName: 'Dale Library', repoAddress: 'Mill LaneElmsworth' });
  assert.strictEqual(JSON.stringify(t.data.repositories), repos);
  assert.notStrictEqual(t.source(a).repo, t.source(b).repo);
});

test('a note whose words are corrected keeps its language and sources, and others that say the same keep theirs', () => {
  const file = ['0 HEAD', '1 GEDC', '2 VERS 7.0', ...['I1', 'I2'].flatMap(id => ['0 @' + id + '@ INDI', '1 NAME Ann /Example/', '1 NOTE Born at hom', '2 LANG fr', '2 TRAN Old words', '3 LANG de', '2 SOUR @S1@', '3 PAGE 12']), '0 @S1@ SOUR', '1 TITL Book', '0 TRLR'].join('\n');
  const t = new Tree(readTreeFile(file).data), out = () => exportGedcom7(t).replace(/\r\n/g, '\n');
  const type = (id, now, html, was) => t.updatePerson(id, { notes: [now], noteFormats: { [now]: { html, was } } });
  type('I1', 'Born at home', '', 'Born at hom');
  assert.ok(out().includes('1 NOTE Born at home\n2 LANG fr\n2 SOUR @S1@\n3 PAGE 12\n1 ') || out().includes('1 NOTE Born at home\n2 LANG fr\n2 SOUR @S1@\n3 PAGE 12\n0 '), out());
  assert.ok(out().includes('1 NOTE Born at hom\n2 LANG fr\n2 TRAN Old words\n3 LANG de\n2 SOUR @S1@\n3 PAGE 12\n'), 'the other person still has theirs');
  type('I2', 'Born at home', '<p>Born at <b>home</b></p>', 'Born at hom');
  assert.ok(out().includes('2 LANG fr\n2 SOUR @S1@\n3 PAGE 12\n2 TRAN <p>Born at <b>home</b></p>\n3 MIME text/html\n') && !/LANG fr\n2 LANG|PAGE 12\n2 SOUR/.test(out()), 'each once');

  // The same words typed for someone else are a note of their own: with no formatting, language or source, and changing it leaves the others alone
  const c = t.addPerson({ notes: ['Born at home'], noteFormats: { 'Born at home': { html: '', was: '' } } }), theirs = () => out().split('\n0 ').find(x => x.startsWith('@' + c + '@')) + '\n';
  const looks = () => ['I1', 'I2', c].map(id => !!t.noteLines('Born at home', id));
  assert.deepStrictEqual(looks(), [false, true, false]);
  type(c, 'Born at home', '', 'Something else');
  assert.deepStrictEqual(looks(), [false, true, false]);
  assert.ok(/1 NOTE Born at home\n(?!2)/.test(theirs()), theirs());
  type('I2', 'Born at home', '', 'Born at home');
  assert.strictEqual(t.noteLines('Born at home'), null);
  assert.strictEqual(out().split('1 NOTE Born at home\n2 LANG fr\n2 SOUR @S1@\n3 PAGE 12\n').length, 3, 'two of them have it');
  // Several notes that were in one box
  type('I1', 'Both', '', ['Born at home', 'Other']);
  assert.ok(out().includes('1 NOTE Both\n2 LANG fr\n2 SOUR @S1@\n3 PAGE 12\n'));
});

test('a new record never gets the number of one that is kept as it was, or that the file only points at', () => {
  const { readTreeFile } = require('../src/js/gedcom7.js');
  const t = new Tree(readTreeFile('0 HEAD\n1 GEDC\n2 VERS 7.0\n0 @S1@ SUBM\n1 NAME Ann /Example/\n0 @I1@ INDI\n1 NAME Bob /Example/\n1 ASSO @I2@\n2 ROLE GODP\n0 TRLR\n').data);
  assert.notStrictEqual(t.addSource({ title: 'Register' }), 'S1');
  assert.notStrictEqual(t.addPerson({ names: [{ type: 'birth', given: 'Cas', surname: 'Example' }] }), 'I2');
});

test('someone related in two ways is named by the closest one', () => {
  const T = new Tree(readTreeFile(fs.readFileSync(path.join(__dirname, 'test-tree.ged'), 'utf8')).data);
  const named = (given, surname, more) => T.people().find(p => p.names[0].given === given && p.names[0].surname === surname && (!more || more(p))).id;
  const lavinia = named('Lavinia', 'Outer'), sons = T.allChildren(lavinia).flatMap(c => T.spouseFamilies(c.id)).map(sf => sf.spouse).filter(Boolean), imogen = sons.find(p => p.names[0].given === 'Imogen').id;
  // (she is also the niece of Lavinia's husband)
  assert.strictEqual(T.relationship(lavinia, imogen).term, 'daughter-in-law');
  assert.strictEqual(T.relationship(imogen, lavinia).term, 'mother-in-law');
});
