/* What is typed, or comes from another program's file, is still there after saving and opening again. */
const test = require('node:test');
const assert = require('node:assert');
const { Tree, blankSource } = require('../src/js/model.js');
const { exportGedcom } = require('../src/js/gedcom-export.js');
const { importGedcom } = require('../src/js/gedcom-import.js');
const { exportGedcom7, importGedcom7 } = require('../src/js/gedcom7.js');
const T = require('../src/js/templates.js');

/** A GEDCOM 7 file with these lines between its first and last, opened */
const open7 = (...lines) => { const r = importGedcom7(['0 HEAD', '1 GEDC', '2 VERS 7.0', ...lines, '0 TRLR'].join('\n')); return Object.assign(new Tree(r.data), { report: r.report }); };
/** The same for GEDCOM 5.5.1 */
const open551 = (...lines) => { const r = importGedcom(['0 HEAD', '1 GEDC', '2 VERS 5.5.1', '1 CHAR UTF-8', ...lines, '0 TRLR'].join('\n')); return Object.assign(new Tree(r.data), { report: r.report }); };
const again = (t) => { const r = importGedcom7(exportGedcom7(t)); return Object.assign(new Tree(r.data), { report: r.report }); };
const again551 = (t, simplified) => new Tree(importGedcom(exportGedcom(t, { simplified: !!simplified })).data);

test('a source with only one box filled in keeps it, in every kind of file', () => {
  const boxes = { type: 'Census', title: 'A title', author: 'An author', publ: 'A publisher', text: 'Some text', callno: 'AB 123456', other: 'Something else', quality: '2', notes: ['A note'], repoName: 'Fictland Archive' };
  for (const [key, value] of Object.entries(boxes)) {
    const t = new Tree();
    t.addSource({ [key]: value });
    const read = (x) => { const s = x.sources()[0]; return key === 'repoName' ? x.repository(s.repo) && x.repository(s.repo).name : s[key]; };
    for (const [what, x] of [['GEDCOM 7', again(t)], ['5.5.1', again551(t)], ['5.5.1 simplified', again551(t, true)]]) assert.deepStrictEqual(read(x), value, key + ' in ' + what);
  }
});

test('the number of a source stays when its repository is removed', () => {
  const t = new Tree(), id = t.addSource({ title: 'Birth of Ann Example', repoName: 'Fictland Archive', callno: 'AB 123456' });
  t.updateSource(id, { repoName: '', repoAddress: '' });
  const s = again(t).sources()[0];
  assert.deepStrictEqual([s.repo, s.callno], [null, 'AB 123456']);
  assert.match(exportGedcom7(t), /\r\n1 REPO @VOID@\r\n2 CALN AB 123456\r\n/);
  assert.match(exportGedcom(t, { simplified: false }), /\r\n1 REPO\r\n2 CALN AB 123456\r\n/);
});

test('two pages of one website each keep their own address', () => {
  const website = T.TEMPLATES.find(x => x.key === 'website'), t = new Tree();
  const add = (title, address) => t.addSource(T.apply(website, { title, site: 'Fictland Online', address, seen: '2 Feb 2026' }));
  const first = add('Elmsworth marriages', 'https://example.com/marriages'), before = JSON.stringify([t.source(first), t.data.repositories]);
  const second = add('Northshire wills', 'https://example.com/wills');
  assert.strictEqual(JSON.stringify([t.source(first), t.data.repositories]), before);
  assert.match(t.source(first).publ, /https:\/\/example\.com\/marriages/);
  assert.match(t.source(second).publ, /https:\/\/example\.com\/wills/);
  assert.strictEqual(t.source(first).repo, t.source(second).repo, 'the website is one repository');
});

const ARCHIVE = ['0 @S1@ SOUR', '1 TITL Register', '1 REPO @R1@', '0 @R1@ REPO', '1 NAME Nortshire Archive', '1 PHON 555 0100', '1 NOTE Closed on Mondays'];
test('correcting the name of a repository keeps its other details', () => {
  const t = open7(...ARCHIVE);
  t.updateSource('S1', { repoName: 'Northshire Archive', repoAddress: '', repoRename: true });
  const r = again(t).repository('R1');
  assert.deepStrictEqual([r.name, r.extra], ['Northshire Archive', ['0 PHON 555 0100', '0 NOTE Closed on Mondays']]);
  // Using a different one instead leaves the first as it was
  const u = open7(...ARCHIVE);
  u.updateSource('S1', { repoName: 'Another Archive', repoAddress: '' });
  assert.deepStrictEqual([u.repository(u.source('S1').repo).name, u.repository('R1').extra.length], ['Another Archive', 2]);
});

test('a repository whose name runs over two lines stays the same one when the source is edited', () => {
  for (const name of ['Northshire Archive', 'NorthshireArchive']) { // as its box shows it now, and as it did before
    const t = open7(...ARCHIVE.map(l => l.replace('1 NAME Nortshire Archive', '1 NAME Northshire\n2 CONT Archive')));
    t.updateSource('S1', { type: 'Census', repoName: name, repoAddress: '' });
    assert.strictEqual(t.source('S1').repo, 'R1');
    assert.strictEqual(t.repository('R1').extra.length, 2);
  }
});

// ---------- reading files ----------
test('a photo nothing uses yet is kept, but is never in an export for sharing', () => {
  const t = open7('0 @I1@ INDI', '1 NAME Ann /Example/', '1 BIRT', '2 DATE 1850', '1 OBJE @M2@', '0 @M1@ OBJE', '1 FILE media/church.jpg', '2 FORM image/jpeg', '2 TITL Village church', '0 @M2@ OBJE', '1 FILE media/ann.jpg', '2 FORM image/jpeg');
  t.updatePerson('I1', { title: 'Dr' }); // any change used to remove it
  assert.match(exportGedcom7(t), /1 FILE media\/church\.jpg\r\n2 FORM image\/jpeg\r\n2 TITL Village church/);
  assert.match(exportGedcom(t, { simplified: false }), /Village church/);
  const twice = again(t);
  twice.updatePerson('I1', { title: '' });
  assert.ok(twice.data.media.M1, 'after saving and opening again too');
  const Sharing = require('../src/js/sharing.js');
  for (const x of [t.privatizedCopy(2026), Sharing.withoutParts(t, { notes: false }), Sharing.onlyPeople(t, new Set(['I1']))]) {
    if (x !== t) for (const text of [exportGedcom7(x), exportGedcom(x, { simplified: false })]) assert.doesNotMatch(text, /church/);
  }
  assert.doesNotMatch(exportGedcom7(t, { excludePrivate: true }), /church/);
  // One that is used and then removed goes, as before
  t.removePhoto('I1', 'M2');
  assert.ok(!t.data.media.M2 && t.data.media.M1);
});

const COUPLE = (gap) => ['0 @I1@ INDI', '1 NAME Ann /Example/', '1 FAMS @F1@' + gap, '0 @I2@ INDI', '1 NAME Ben /Example/', '1 FAMS @F1@' + gap, '0 @I3@ INDI', '1 NAME Cat /Example/', '1 FAMC @F1@' + gap,
  '0 @F1@ FAM', '1 WIFE @I1@' + gap, '1 HUSB @I2@' + gap, '1 CHIL @I3@' + gap];
test('spaces after the links between people don\'t break them', () => {
  for (const open of [open7, open551]) {
    const t = open(...COUPLE('  ')), f = t.family('F1');
    assert.deepStrictEqual([f.husband, f.wife, f.children, t.person('I3').famc.map(x => x.fam), t.person('I1').fams], ['I2', 'I1', ['I3'], ['F1'], ['F1']]);
    assert.deepStrictEqual(t.report.warnings, []);
  }
});

test('a file that was cut short says so, and how many links lead nowhere', () => {
  const { linksText } = require('../src/js/gedcom-import.js');
  for (const [read, head] of [[importGedcom7, '7.0'], [importGedcom, '5.5.1']]) {
    const whole = ['0 HEAD', '1 GEDC', '2 VERS ' + head, ...COUPLE('')], { report } = read(whole.slice(0, 12).join('\n'));
    assert.ok(report.lost.includes('This file appears to be incomplete. Some people and families may be missing.'), head);
    assert.deepStrictEqual(linksText(report), ['Removed 3 broken links between people.']);
    assert.deepStrictEqual(read([...whole, '0 TRLR'].join('\n')).report.lost, []);
  }
});

test('links that only one side has are put right, and said, in every kind of file', () => {
  const { linksText } = require('../src/js/gedcom-import.js');
  for (const open of [open7, open551]) {
    const t = open('0 @I1@ INDI', '1 NAME Ann /Example/', '1 SEX F', '1 FAMS @F1@', '0 @I2@ INDI', '1 NAME Ben /Example/', '0 @F1@ FAM', '1 HUSB @I2@');
    assert.deepStrictEqual([t.family('F1').wife, t.person('I1').fams, t.person('I2').fams], ['I1', ['F1'], ['F1']]);
    assert.deepStrictEqual(linksText(t.report), ['Repaired 2 broken links between people.']);
  }
  // Parents who have no record, but something said about them
  const t = open7('0 @I1@ INDI', '1 NAME Ann /Example/', '1 FAMC @VOID@', '2 NOTE Left at the church door');
  assert.match(exportGedcom7(again(t)), /1 FAMC @VOID@\r\n2 NOTE Left at the church door/);
  assert.match(exportGedcom(t, { simplified: false }), /1 NOTE Left at the church door/);
});

test('a third partner in one family is named in its notes', () => {
  for (const open of [open7, open551]) {
    const t = open('0 @I1@ INDI', '1 NAME Ann /Example/', '1 FAMS @F1@', '0 @I2@ INDI', '1 NAME Ben /Example/', '1 FAMS @F1@', '0 @I3@ INDI', '1 NAME Cat /Example/', '1 FAMS @F1@', '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 WIFE @I3@');
    assert.deepStrictEqual(t.family('F1').notes, ['Wife: Cat Example']);
    assert.match(t.report.lost.join(), /1 family has more than two partners/);
  }
});

test('5.5.1: how a child is related to each parent, and notes on the links in a family', () => {
  const t = open551('0 @I1@ INDI', '1 NAME Ann /Example/', '1 FAMC @F1@', '0 @I2@ INDI', '1 NAME Ben /Example/', '1 FAMS @F1@', '0 @I4@ INDI', '1 NAME Di /Example/', '1 FAMC @F1@', '0 @I5@ INDI', '1 NAME Eve /Example/', '1 FAMC @F1@',
    '0 @F1@ FAM', '1 HUSB @I2@', '2 NOTE About him', '1 CHIL @I1@', '2 _FREL Natural', '2 _MREL Step', '2 NOTE About her', '1 CHIL @I4@', '2 _FREL Adopted', '2 _MREL Adopted', '1 CHIL @I5@', '2 _FREL Natural', '2 _MREL Natural');
  for (const x of [t, again(t)]) {
    assert.deepStrictEqual(['I1', 'I4', 'I5'].map(id => x.childPedi(id, 'F1')), ['Father: birth, mother: step', 'adopted', 'birth']);
    assert.deepStrictEqual(x.family('F1').members, [{ id: 'I2', extra: ['0 NOTE About him'] }, { id: 'I1', extra: ['0 NOTE About her'] }]);
  }
  assert.match(t.report.lost.join(), /1 child is related to each parent in a different way/);
});

test('5.5.1: what is known about other names, and the parts of a name', () => {
  const t = open551('0 @I1@ INDI', '1 NAME Thomas E. /Example/ Jr', '2 GIVN Thomas Edward', '2 NSFX Junior', '2 _AKA Tom /Smith/', '3 SOUR @S1@', '4 PAGE 7', '3 DATE 1900', '3 NOTE On stage', '2 _MARNM Ann /Jones/', '3 NPFX Dr', '0 @S1@ SOUR', '1 TITL Book');
  for (const x of [t, again(t)]) {
    const [main, aka, married] = x.person('I1').names;
    assert.deepStrictEqual([main.given, main.suffix, main.pieces], ['Thomas E.', 'Jr', [{ of: 'given', text: 'Thomas E.', extra: ['0 GIVN Thomas Edward'] }, { of: 'suffix', text: 'Jr', extra: ['0 NSFX Junior'] }]]);
    assert.deepStrictEqual([aka.type, aka.given, aka.citations, aka.extra], ['aka', 'Tom', [{ source: 'S1', page: '7' }], ['0 NOTE Date: 1900', '0 NOTE On stage']]);
    assert.deepStrictEqual([married.type, married.prefix], ['married', 'Dr']);
  }
  assert.match(exportGedcom(t, { simplified: false }), /1 NAME Thomas E\. \/Example\/ Jr\r\n2 GIVN Thomas Edward\r\n2 NSFX Junior/);
});

test('5.5.1: the kind of a photo, what else is under its file or a note, and the header\'s language and places', () => {
  const t = open551('0 @I1@ INDI', '1 NAME Ann /Example/', '1 OBJE @M1@', '1 NOTE Bonjour', '2 LANG French', '2 _MINE yes', '2 REFN 5', '0 @M1@ OBJE', '1 FILE a.jpg', '2 FORM jpg', '3 TYPE tombstone', '2 TITL Grave', '2 _SIZE 12',
    '0 @M2@ OBJE', '1 FILE b.jpg', '2 FORM jpg', '3 TYPE postcard');
  const text = exportGedcom7(t).replace(/\r\n/g, '\n');
  assert.ok(text.includes('1 FILE a.jpg\n2 FORM image/jpeg\n3 MEDI TOMBSTONE\n2 TITL Grave\n2 _SIZE 12\n'), text);
  assert.ok(text.includes('3 MEDI OTHER\n4 PHRASE postcard\n'), text);
  assert.ok(text.includes('1 NOTE Bonjour\n2 LANG fr\n2 _MINE yes\n'), text);
  assert.strictEqual(t.report.skipped['note REFN'], 1);
  assert.match(exportGedcom(t, { simplified: false }), /2 FORM jpg\r\n3 TYPE tombstone\r\n2 TITL Grave\r\n2 _SIZE 12/);
  const head = new Tree(importGedcom('0 HEAD\n1 GEDC\n2 VERS 5.5.1\n1 LANG English\n1 PLAC\n2 FORM Town, County\n0 @I1@ INDI\n1 NAME Ann /Example/\n0 TRLR').data);
  assert.match(exportGedcom7(head), /1 LANG en\r\n1 PLAC\r\n2 FORM Town, County/);
  assert.match(exportGedcom(head, { simplified: false }), /1 LANG English\r\n1 PLAC\r\n2 FORM Town, County/);
});

test('the type chosen for a name from another program is saved, and its own word stays while it agrees', () => {
  const t = open7('0 @I1@ INDI', '1 NAME Ann /Example/', '1 NAME Ann /Smith/', '2 TYPE MAIDEN', '1 NAME Annie /Example/', '2 TYPE AKA', '3 PHRASE Stage name', '1 NAME Nan /Example/', '2 TYPE MARRIED', '3 PHRASE Second marriage');
  assert.deepStrictEqual(again(t).person('I1').names.map(n => [n.type, n.extra]), [['birth', undefined], ['aka', ['0 TYPE MAIDEN']], ['aka', ['0 TYPE AKA', '1 PHRASE Stage name']], ['married', ['0 TYPE MARRIED', '1 PHRASE Second marriage']]]);
  const names = t.person('I1').names.map(n => ({ ...n }));
  names[1].type = 'married'; names[2].type = 'romanized';
  t.updatePerson('I1', { names });
  assert.deepStrictEqual(again(t).person('I1').names.map(n => [n.type, n.extra]), [['birth', undefined], ['married', undefined], ['romanized', undefined], ['married', ['0 TYPE MARRIED', '1 PHRASE Second marriage']]]);
});

test('phonetic and romanized names stay that, with the writing they are in', () => {
  const t = open551('0 @I1@ INDI', '1 NAME 花 /森/', '2 FONE Hana /Mori/', '3 TYPE hiragana', '3 SOUR @S1@', '2 ROMN Hana /Mori/', '3 TYPE romaji', '2 FONE Hanna /Mori/', '0 @S1@ SOUR', '1 TITL Book');
  const names = (x) => x.person('I1').names.slice(1).map(n => [n.type, n.extra, (n.citations || []).length]);
  const want = [['phonetic', ['0 TYPE hiragana'], 1], ['romanized', ['0 TYPE romaji'], 0], ['phonetic', undefined, 0]];
  assert.deepStrictEqual(names(t), want);
  assert.match(exportGedcom7(t), /2 TYPE OTHER\r\n3 PHRASE Phonetic \(hiragana\)/);
  assert.deepStrictEqual(names(again(t)), want);
  assert.deepStrictEqual(names(again551(t)), want, 'with their sources, in 5.5.1');
  // A tree converted by an older version
  assert.deepStrictEqual(names(open7('0 @I1@ INDI', '1 NAME 花 /森/', '1 NAME Hana /Mori/', '2 TYPE hiragana', '1 NAME Hana /Mori/', '2 TYPE Romaji')), [['phonetic', ['0 TYPE hiragana'], 0], ['romanized', ['0 TYPE Romaji'], 0]]);
});

test('what shared notes had of their own is said, as there is no place for it', () => {
  const lines = (tag) => ['0 @I1@ INDI', '1 NAME Ann /Example/', `1 ${tag} @N1@`, `0 @N1@ ${tag} Shared`, '1 REFN BOX-7', '1 UID abc'];
  assert.match(open7(...lines('SNOTE')).report.lost.join(), /Some details of shared notes were not imported: 1 REFN, 1 UID/);
  assert.deepStrictEqual(open551(...lines('NOTE')).report.skipped, { 'shared note REFN': 1, 'shared note UID': 1 });
});

test('the words on a child\'s link, and on an event\'s line, are kept as they were', () => {
  for (const open of [open7, open551]) {
    const pedi = open === open7 ? ['2 PEDI OTHER', '3 PHRASE Raised by Aunt Ruth'] : ['2 PEDI Raised by Aunt Ruth'];
    const t = open('0 @I1@ INDI', '1 NAME Ann /Example/', '1 BURI at sea', '1 FAMC @F1@', ...pedi, '0 @F1@ FAM', '1 CHIL @I1@');
    for (const x of [t, again(t)]) assert.deepStrictEqual([x.childPedi('I1', 'F1'), x.person('I1').events[0].value, !!x.person('I1').events[0].unsure], ['Raised by Aunt Ruth', 'at sea', false]);
  }
});

test('"1 DEAT N" means living', () => {
  for (const open of [open7, open551]) for (const no of ['N', 'NO']) {
    const t = open('0 @I1@ INDI', '1 NAME Ann /Example/', '1 DEAT ' + no);
    assert.deepStrictEqual([t.person('I1').living, t.person('I1').events, t.livingStatus('I1')], [true, [], 'living']);
  }
});

test('5.5.1 exports have the notes and status on family links', () => {
  const t = open7('0 @I1@ INDI', '1 NAME Ann /Example/', '1 FAMC @F1@', '2 PEDI ADOPTED', '3 PHRASE By her aunt', '2 STAT CHALLENGED', '2 NOTE Not certain', '0 @F1@ FAM', '1 CHIL @I1@');
  assert.match(exportGedcom(t, { simplified: false }), /1 FAMC @F1@\r\n2 PEDI adopted\r\n2 NOTE By her aunt\r\n2 STAT challenged\r\n2 NOTE Not certain/);
});

test('an event with a name of its own keeps it, whatever it is called', () => {
  const t = new Tree(), f = t.addFamily(t.addPerson({ names: [{ type: 'birth', given: 'Ann', surname: 'Example' }] }), null);
  const events = ['Property', 'Title', 'Education', 'Constructor'].map(kind => ({ type: 'EVEN', kind }));
  t.updateFamily(f, { events });
  t.updatePerson(t.personIds()[0], { events: events.slice(3) });
  const x = again(t);
  assert.deepStrictEqual(x.family(f).events, events);
  assert.deepStrictEqual(x.person(t.personIds()[0]).events, events.slice(3));
  t.updateFamily(f, { events: [{ type: 'PROP', value: 'A mill' }] });
  assert.deepStrictEqual(again(t).family(f).events, [{ type: 'PROP', value: 'A mill' }]);
});

test('a note with the same words as someone else\'s is another note', () => {
  const t = open7('0 @I1@ INDI', '1 NAME Ann /Example/', '1 NOTE Emigrated', '2 SOUR @S1@', '2 LANG en', '0 @I2@ INDI', '1 NAME Bob /Example/', '0 @S1@ SOUR', '1 TITL Book');
  t.updatePerson('I2', { notes: ['Emigrated'], noteFormats: { Emigrated: { html: '', was: '' } } });
  for (const x of [t, again(t)]) {
    const [ann, bob] = exportGedcom7(x).split('\r\n0 @').slice(1, 3);
    assert.match(ann, /1 NOTE Emigrated\r\n2 SOUR @S1@\r\n2 LANG en/);
    assert.doesNotMatch(bob, /SOUR|LANG/);
  }
  // Copied to a tree where someone has a plain note with those words, hers keeps its source
  const Transfer = require('../src/js/transfer.js'), to = new Tree();
  to.addPerson({ names: [{ type: 'birth', given: 'Cat', surname: 'Example' }], notes: ['Emigrated'] });
  const { added } = Transfer.copyPeople(t, to, new Set(['I1']), {}), text = exportGedcom7(to).split('\r\n0 @');
  assert.match(text.find(x => x.startsWith(added[0] + '@')), /1 NOTE Emigrated\r\n2 SOUR/);
  assert.doesNotMatch(text.find(x => x.startsWith('I1@')), /SOUR/);
});

test('deleting one of a couple keeps what another program said about the family', () => {
  const t = open7('0 @I1@ INDI', '1 NAME Ann /Example/', '1 FAMS @F1@', '0 @I2@ INDI', '1 NAME Ben /Example/', '1 FAMS @F1@', '0 @F1@ FAM', '1 HUSB @I2@', '1 WIFE @I1@', '1 REFN FAM-12');
  t.deletePerson('I2');
  assert.deepStrictEqual([t.family('F1').extra, t.family('F1').husband], [['0 REFN FAM-12'], null]);
});

test('merging two people who were linked as friends removes the link', () => {
  const t = open7('0 @I1@ INDI', '1 NAME Ann /Example/', '1 ASSO @I2@', '2 ROLE FRIEND', '1 BAPM', '2 DATE 1850', '2 ASSO @I2@', '3 ROLE WITN', '1 ASSO @I3@', '2 ROLE FRIEND', '0 @I2@ INDI', '1 NAME Ann /Example/', '0 @I3@ INDI', '1 NAME Di /Example/');
  require('../src/js/merge.js').people(t, 'I1', 'I2', {});
  assert.doesNotMatch(exportGedcom7(t), /ASSO @I[12]@/);
  assert.match(exportGedcom7(t), /1 ASSO @I3@/);
});
