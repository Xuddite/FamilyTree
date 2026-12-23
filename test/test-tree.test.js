/* Checks that use the whole test tree (test-tree.ged: about 400 fictional people, each special case tagged "Test: ..."). */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { Tree, MediaFiles } = require('../src/js/model.js');
const { exportGedcom } = require('../src/js/gedcom-export.js');
const { exportGedcom7, readTreeFile } = require('../src/js/gedcom7.js');
const Dates = require('../src/js/dates.js');

const TEXT = fs.readFileSync(path.join(__dirname, 'test-tree.ged'), 'utf8');
const open = (text) => new Tree(readTreeFile(text).data);
const tagged = (t, tag) => t.people().find(p => (p.tags || []).includes('Test: ' + tag));
const oneName = (n) => { const t = new Tree(); t.addPerson({ names: [Object.assign({ type: 'birth', prefix: '', suffix: '' }, n)] }); return t; };

test('a "/" inside a name survives every format, and the surname stays the surname', () => {
  for (const surnameFirst of [false, true]) {
    const t = oneName({ given: 'Ann/Anna', surname: 'Hart/Harte', prefix: 'Dr/Rev', suffix: 'I/II', surnameFirst });
    for (const text of [exportGedcom7(t), exportGedcom(t), exportGedcom(t, { simplified: false })]) {
      assert.strictEqual((/^1 NAME (.*)$/m.exec(text)[1].match(/\//g) || []).length, 2);
      const n = open(text).person('I1').names[0];
      assert.deepStrictEqual([n.given, n.surname, n.prefix, n.suffix, !!n.surnameFirst], ['Ann/Anna', 'Hart/Harte', 'Dr/Rev', 'I/II', surnameFirst]);
    }
  }
});

test('GEDCOM 5.5.1 keeps every event with its date wording, map position and type', () => {
  const t = open(TEXT), back = open(exportGedcom(t, { simplified: false }));
  for (const p of t.people()) {
    const b = back.person(p.id);
    assert.deepStrictEqual(b.events, p.events, p.id);
    assert.deepStrictEqual([b.sex, b.private, b.tags], [p.sex, p.private, p.tags], p.id);
  }
  for (const id of t.familyIds()) assert.deepStrictEqual(back.family(id).events, t.family(id).events, id);
});

test('reads other programs\' 5.5.1 details: event types, places on the map, calendars, notes used in several places', () => {
  const t = open(['0 HEAD', '1 GEDC', '2 VERS 5.5.1', '1 COPR Example', '0 @I1@ INDI', '1 NAME Ann /Example/', '1 RESN privacy', '1 FAMS @F1@',
    '1 BIRT', '2 DATE @#DJULIAN@ 5 MAR 1700', '2 PLAC Elmsworth', '3 MAP', '4 LATI N50', '4 LONG W1',
    '1 DEAT', '2 DATE INT 1760 (about sixty)', '2 SOUR @S1@', '3 NOTE @N1@', '1 NOTE @N1@', '1 NATI Fictlander',
    '0 @F1@ FAM', '1 WIFE @I1@', '1 MARR', '2 TYPE Civil', '0 @S1@ SOUR', '1 TITL Register', '0 @N1@ NOTE Shared', '1 CONT note', '0 TRLR'].join('\n'));
  const check = (x) => {
    const p = x.person('I1');
    assert.strictEqual(p.private, true);
    assert.deepStrictEqual(p.events[0], { type: 'BIRT', date: 'JULIAN 5 MAR 1700', place: 'Elmsworth', placeExtra: ['0 MAP', '1 LATI N50', '1 LONG W1'] });
    assert.strictEqual(p.events[1].datePhrase, 'about sixty');
    assert.deepStrictEqual(p.events[1].citations, [{ source: 'S1', note: 'Shared\nnote' }]);
    assert.strictEqual(x.source('S1').title, 'Register');
    assert.strictEqual(p.events[2].type, 'NATI');
    assert.deepStrictEqual(p.notes, ['Shared\nnote']);
    assert.strictEqual(x.family('F1').events[0].value, 'Civil');
    assert.deepStrictEqual(x.meta.headExtra, ['0 COPR Example']);
  };
  check(t);
  check(open(exportGedcom7(t)));
});

test('the header\'s copyright, language and note are kept when saving', () => {
  const out = exportGedcom7(open(TEXT)).split('\r\n');
  for (const l of ['1 COPR Fictional test data: no real people', '1 LANG en', '1 SUBM @U1@']) assert.ok(out.includes(l), l);
});

test('private people are left out even when living people are hidden too', () => {
  const t = open(TEXT), p = tagged(t, 'private person');
  assert.ok(t.isLiving(p));
  for (const text of [exportGedcom7(t.privatizedCopy(), { excludePrivate: true }), exportGedcom(t.privatizedCopy(), { excludePrivate: true })]) {
    assert.ok(!text.includes('0 @' + p.id + '@ INDI'));
    const back = open(text);
    assert.deepStrictEqual(back.checkLinks(), []);
    for (const q of t.people()) if (t.isLiving(q) && back.person(q.id)) assert.deepStrictEqual([back.person(q.id).events, back.person(q.id).names[0].given], [[], 'Living'], q.id);
  }
});

test('a family whose members are all private is left out with them', () => {
  const t = new Tree();
  const a = t.addPerson({ private: true }), b = t.addPerson({ private: true }), c = t.addPerson({});
  const f = t.addFamily(a, b);
  t.updateFamily(f, { events: [{ type: 'MARR', date: '1900', place: 'Elmsworth' }] });
  const text = exportGedcom7(t, { excludePrivate: true });
  assert.ok(!text.includes('Elmsworth') && !text.includes(' FAM') && text.includes('@' + c + '@ INDI'));
});

test('dates before the common era and in the Julian calendar sort, show and save', () => {
  for (const [typed, stored, shown, year] of [['abt 44 BC', 'ABT 44 BCE', 'abt 44 BCE', -44], ['5 Mar 1700 (Julian)', 'JULIAN 5 MAR 1700', '5 Mar 1700 (Julian)', 1700]]) {
    assert.deepStrictEqual([Dates.normalize(typed), Dates.display(stored), Dates.year(stored), Dates.normalize(shown)], [stored, shown, year, stored]);
    assert.deepStrictEqual(Dates.toGed7(stored), { date: stored, phrase: '' });
  }
  assert.ok(Dates.compare('44 BCE', '20 BCE') < 0 && Dates.compare('1 BCE', '800') < 0);
  assert.strictEqual(Dates.sortKey('JULIAN 5 MAR 1700'), Dates.sortKey('16 MAR 1700') );
  const t = open(TEXT), p = tagged(t, 'date "44 BCE"');
  assert.strictEqual(t.lifespan(p), '44 BCE–20 BCE');
  assert.strictEqual(Dates.parse('Vancouver BC').kind, 'text');
});

test('a photo file name with a stray "%" does not stop the screen', () => {
  assert.strictEqual(MediaFiles.name('media/50% off.jpg'), '50% off.jpg');
  assert.strictEqual(MediaFiles.toPath('media/50% off.jpg'), 'media\\50% off.jpg');
});

test('a guardian counts like a foster parent, not a step-parent', () => {
  const t = open(TEXT), g = tagged(t, 'guardian (other link type)');
  assert.strictEqual(t.relationship(g.id, t.parentFamilies(g.id)[0].father.id).term, 'foster father');
});

test('a step-parent who married a birth parent is listed once, without repeating the birth parent', () => {
  const t = open(TEXT), hazel = tagged(t, 'step-child link');
  const [birth, step] = t.parentFamilies(hazel.id);
  const shared = [birth.father, birth.mother].find(x => x && [step.father, step.mother].includes(x));
  const other = [step.father, step.mother].find(x => x !== shared);
  const sets = t.parentSets(hazel.id);
  assert.deepStrictEqual(sets.map(s => [s.fam, s.added.map(a => [a.fam, a.pedi, a.parent.id])]), [[birth.fam, [[step.fam, 'step', other.id]]]]);
  // On the step-parent's own page the child is still a step-child of that family
  assert.deepStrictEqual(t.addedParents(hazel.id, other.id), []);
  // Adoptive parents and separate birth parents stay two sets; a foster-only child keeps the foster set
  assert.strictEqual(t.parentSets(tagged(t, 'adopted, with birth parents too').id).length, 2);
  assert.strictEqual(t.parentSets(tagged(t, 'foster child').id).length, 1);
  // With the step family as the main set, both sets are kept
  hazel.famc.forEach(fc => { fc.primary = fc.fam === step.fam; });
  assert.deepStrictEqual(t.parentSets(hazel.id).map(s => s.fam), [step.fam, birth.fam]);
});

test('sources are read, and survive every format', () => {
  const t = open(TEXT), who = tagged(t, 'sources, addresses and other kept details');
  const cite = { source: 'S1', page: 'p. 12, entry 4', date: '5 MAY 1881', text: 'Transcribed text of the entry', quality: '3' };
  assert.deepStrictEqual([who.names[0].citations, who.events[0].citations, who.citations], [[cite], [cite], [cite]]);
  const s = t.source('S1');
  assert.deepStrictEqual([s.title, s.author, s.publ, s.abbr, s.text, s.callno], ['Parish register of Elmsworth', 'The (fictional) vicar', 'Never published', 'Elmsworth PR', 'A register.\nWith two lines.', '123-A']);
  assert.strictEqual(t.repository(s.repo).name, 'Fictland Record Office');
  assert.deepStrictEqual(t.sourceUses().get('S1').filter(u => u.owner === who.id).map(u => [u.owner, u.label]), [[who.id, 'This person in general'], [who.id, 'Name'], [who.id, 'Birth']]);

  for (const [format, text] of [['7', exportGedcom7(t)], ['5.5.1', exportGedcom(t, { simplified: false })], ['5.5.1 simplified', exportGedcom(t)]]) {
    const back = open(text), b = back.person(who.id), id = back.sources()[0].id;
    const same = Object.assign({}, cite, { source: id });
    // (In the older formats a source on a note comes back as one more for the person, so only the first is compared)
    assert.deepStrictEqual([b.names[0].citations, b.events[0].citations, b.citations.slice(0, 1)], [[same], [same], [same]], format);
    const x = back.source(id);
    assert.deepStrictEqual([x.title, x.author, x.publ, x.text, x.callno, back.repository(x.repo).name], [s.title, s.author, s.publ, s.text, s.callno, 'Fictland Record Office'], format);
  }
});

test('a deleted source is gone from everywhere, and nothing in the saved file still points to it', () => {
  const t = open(TEXT), before = JSON.stringify(t.data);
  t.deleteSource('S1');
  assert.ok(!t.sourceUses().has('S1'));
  for (const text of [exportGedcom7(t), exportGedcom(t), exportGedcom(t, { simplified: false })]) assert.ok(!/SOUR @S1@/.test(text), text.match(/.*SOUR @S1@.*/));
  t.undo();
  assert.strictEqual(JSON.stringify(t.data), before);
});

test('sources that are only about people left out of an export are left out too', () => {
  const t = open(TEXT), hidden = tagged(t, 'private person'), dead = t.people().find(p => !t.isLiving(p) && !p.private), living = t.people().find(p => t.isLiving(p) && !p.private);
  const add = (title) => t.addSource({ title, repoName: 'Kept with ' + title });
  const secret = add('Certificate of the private person'), alive = add('Certificate of the living person'), both = add('Register with several people'), unused = add('Not used yet');
  for (const [id, sources] of [[hidden.id, [secret, both]], [living.id, [alive]], [dead.id, [both]]]) {
    for (const source of sources) t.addCitation({ owner: id, part: 'record', index: 0 }, { source });
  }
  for (const write of [exportGedcom7, exportGedcom]) {
    const shared = write(t, { excludePrivate: true }), noLiving = write(t.privatizedCopy(), { excludePrivate: true });
    assert.ok(!shared.includes('private person') && shared.includes('Certificate of the living person'));
    assert.ok(!noLiving.includes('Certificate of'));
    for (const text of [shared, noLiving]) assert.ok(text.includes('Register with several people') && text.includes('Not used yet'));
  }
  assert.ok(t.source(secret) && t.source(unused), 'the tree itself is unchanged');
});

test('a source written out beside an event becomes a source of its own, once', () => {
  const t = open(['0 HEAD', '1 GEDC', '2 VERS 5.5.1', '0 @I1@ INDI', '1 NAME Ann /Example/', '1 BIRT', '2 DATE 1900', '2 SOUR Family Bible', '3 PAGE 4',
    '1 DEAT', '2 DATE 1980', '2 SOUR Family Bible', '0 TRLR'].join('\n'));
  assert.strictEqual(t.sources().length, 1);
  const [birth, death] = t.person('I1').events.map(e => e.citations[0]);
  assert.strictEqual(birth.source, death.source);
  assert.deepStrictEqual(open(exportGedcom7(t)).person('I1').events, t.person('I1').events);
});

test('the kind of source is kept in every format, and quality "U" is the same as none', () => {
  const t = open(['0 HEAD', '1 GEDC', '2 VERS 5.5.1', '0 @I1@ INDI', '1 NAME Ann /Example/', '1 BIRT', '2 DATE 1900', '2 SOUR @S1@', '3 QUAY U',
    '0 @S1@ SOUR', '1 TITL Register', '1 _TYPE Church Record', '0 TRLR'].join('\n'));
  t.addSource({ title: 'Other', type: 'Diary/Journal (Manu.)' });
  assert.deepStrictEqual(t.person('I1').events[0].citations, [{ source: 'S1' }]);
  for (const text of [exportGedcom7(t), exportGedcom(t), exportGedcom(t, { simplified: false })]) {
    assert.deepStrictEqual(open(text).sources().map(s => [s.title, s.type, s.extra]), [['Other', 'Diary/Journal (Manu.)', []], ['Register', 'Church Record', []]]);
  }
  assert.match(exportGedcom7(t), /2 TAG _TYPE https:/);
});

test('sources with every box another program has: read, shown and written back the same way', () => {
  const t = open(['0 HEAD', '1 SOUR AncestQuest', '1 GEDC', '2 VERS 5.5.1', '0 @I1@ INDI', '1 NAME Ann /Example/', '1 BIRT', '2 DATE 1 JAN 1901',
    '2 SOUR @S1@', '3 PAGE 1', '3 REFN 123', '3 NOTE A comment', '3 DATA', '4 TEXT The words', '4 DATE 1 JAN 1902', '3 QUAY 2',
    '0 @S1@ SOUR', '1 REPO @REPO1@', '2 CALN 456', '1 _TYPE Birth Record', '1 TITL Births 1901', '1 AUTH Elmsworth City Archives', '2 ABBR City Archives',
    '1 PUBL 1901', '1 _OTHER Water damage', '1 ABBR Births', '1 QUAY 2', '1 NOTE Remarks', '1 TEXT January', '0 @REPO1@ REPO', '1 NAME Archive', '0 TRLR'].join('\n'));
  const check = (x) => {
    const s = x.source('S1');
    assert.deepStrictEqual([s.type, s.title, s.author, s.authorExtra, s.publ, s.other, s.abbr, s.text, s.notes, s.callno, x.repository(s.repo).name, s.quality, s.extra],
      ['Birth Record', 'Births 1901', 'Elmsworth City Archives', ['0 ABBR City Archives'], '1901', 'Water damage', 'Births', 'January', ['Remarks'], '456', 'Archive', '2', []]);
    assert.deepStrictEqual(x.person('I1').events[0].citations, [{ source: 'S1', page: '1', refn: '123', date: '1 JAN 1902', text: 'The words', quality: '2', note: 'A comment' }]);
  };
  check(t);
  for (const write of [exportGedcom7, exportGedcom]) check(open(write(t)));
  const back = exportGedcom(t);
  for (const l of ['1 AUTH Elmsworth City Archives\r\n2 ABBR City Archives', '1 _OTHER Water damage', '3 REFN 123', '1 _TYPE Birth Record']) assert.ok(back.includes(l), l);
  assert.match(back, /\r\n1 QUAY 2\r\n/);
  t.updateSource('S1', { author: 'Someone else' });
  assert.ok(!exportGedcom(t).includes('City Archives'));
});

const PICTURED = 'a picture on one use of a source, which is in the list twice';
const birthOf = (id) => ({ owner: id, part: 'event', index: 0 });

test('a picture of one entry in a source survives every format, and goes when nothing uses it', () => {
  const t = open(TEXT), who = tagged(t, PICTURED);
  assert.deepStrictEqual(who.events[0].citations, [{ source: 'S2', page: 'Baptisms 1871, entry 7', quality: '2', media: [{ id: 'M7' }] }]);
  for (const text of [exportGedcom7(t), exportGedcom(t), exportGedcom(t, { simplified: false })]) {
    const back = open(text), [c] = back.person(who.id).events[0].citations;
    assert.deepStrictEqual([c.page, c.extra, back.photos(c).map(x => [x.rec.title, x.rec.file, x.link.extra])], ['Baptisms 1871, entry 7', undefined, [['Entry 7 of the register', t.data.media.M7.file, undefined]]]);
  }
  // Left out with the person, or when they are hidden as living
  who.private = true;
  for (const write of [exportGedcom7, exportGedcom]) assert.ok(!write(t, { excludePrivate: true }).includes('Entry 7'));
  delete who.private;
  const alive = open(TEXT), her = alive.person(who.id);
  her.events = her.events.filter(e => !['DEAT', 'BURI'].includes(e.type));
  assert.ok(!alive.privatizedCopy(1900).data.media.M7);

  t.deletePerson(who.id);
  assert.ok(!t.data.media.M7);
  t.undo();
  const use = { ref: birthOf(who.id), index: 0 };
  assert.deepStrictEqual(t.photos(use).map(x => x.id), ['M7']);
  t.removePhoto(use, 'M7');
  assert.ok(!t.data.media.M7);
  assert.deepStrictEqual(t.person(who.id).events[0].citations, [{ source: 'S2', page: 'Baptisms 1871, entry 7', quality: '2' }]);
});

test('pictures are added and taken off with a use of a source, in one step', () => {
  const t = open(TEXT), ref = birthOf('I6'), files = [{ file: 'media/line.png', form: 'image/png', title: 'A line' }];
  t.addCitation(ref, { source: 'S1' }, files);
  const [c] = t.citedPart(ref).citations, id = c.media[0].id;
  assert.strictEqual(t.data.media[id].file, 'media/line.png');
  t.updateCitation(ref, 0, c, undefined, [{ id }, { id: 'M7' }, files[0]]);
  assert.deepStrictEqual(t.citedPart(ref).citations[0].media, [{ id }, { id: 'M7' }], 'the same file is only there once');
  t.updateCitation(ref, 0, t.citedPart(ref).citations[0], undefined, []);
  assert.deepStrictEqual([t.citedPart(ref).citations, t.data.media[id], !!t.data.media.M7], [[{ source: 'S1' }], undefined, true]);
  // An event that is deleted takes its picture with it
  t.undo();
  t.updatePerson('I6', { events: t.person('I6').events.slice(1) });
  assert.ok(!t.data.media[id]);
  assert.deepStrictEqual(t.checkLinks(), []);
});

test('a source is copied to several things at once, each its own copy, and never twice', () => {
  const t = open(TEXT), who = tagged(t, PICTURED), ref = birthOf(who.id), before = JSON.stringify(t.data);
  const to = [{ owner: who.id, part: 'event', index: 1 }, { owner: who.fams[0], part: 'record', index: 0 }, { owner: 'I6', part: 'name', index: 0 }];
  assert.strictEqual(t.copyCitation(ref, 0, to.concat(ref)), 3);
  const [c] = t.citedPart(ref).citations;
  for (const x of to) assert.deepStrictEqual(t.citedPart(x).citations, [c]);
  assert.strictEqual(t.citedPart(ref).citations.length, 1);
  assert.ok(!t.copyCitation(ref, 0, to), 'they already have it');
  t.updateCitation(to[0], 0, Object.assign({}, c, { page: 'other' }));
  assert.strictEqual(t.citedPart(to[1]).citations[0].page, c.page);
  t.undo();
  t.undo();
  assert.strictEqual(JSON.stringify(t.data), before);
});

test('two sources that are the same become one, with nothing lost', () => {
  const t = open(TEXT), who = tagged(t, PICTURED), uses = t.sourceUses().get('S1').length;
  assert.deepStrictEqual(t.sourceDifferences('S1', 'S2').map(d => [d.key, !!d.both]), [['title', false], ['publ', false], ['callno', true], ['text', true]]);
  t.person('I6').events[0].citations = [{ source: 'S2', page: '1' }, { page: '1', source: 'S1' }, { source: 'S2', page: '2' }];
  t.data.meta.noteDetails.push({ text: 'x', extra: ['0 NOTE x', '1 SOUR @S2@', '1 NOTE about @S2@'] });
  t.source('S1').extra = ['0 DATA', '1 AGNC One', '1 EVEN BIRT'];
  t.source('S2').extra = ['0 DATA', '1 AGNC Two', '1 EVEN BIRT', '0 REFN 5'];
  t.source('S2').media = [{ id: 'M2' }];
  t.mergeSources('S1', 'S2', { title: 'b', text: 'both', callno: 'both' });
  const s = t.source('S1');
  assert.strictEqual(t.source('S2'), null);
  assert.deepStrictEqual([s.title, s.author, s.publ, s.abbr, s.text, s.callno, s.notes, s.media], ['Parish Register of Elmsworth', 'The (fictional) vicar', 'Never published', 'Elmsworth PR',
    'A register.\nWith two lines.\n\nA register, filmed.', '123-A; Film 9', ['The same register as the other one, from another file'], [{ id: 'M2' }]]);
  assert.deepStrictEqual(s.extra, ['0 DATA', '1 AGNC One', '1 EVEN BIRT', '1 NOTE Agency: Two', '0 REFN 5']);
  assert.deepStrictEqual(Object.values(t.data.repositories).map(r => [r.id, r.address]), [['R1', '2 Example Street, Elmsworth']], 'the archive was in the list twice too');
  assert.deepStrictEqual(t.person(who.id).events[0].citations, [{ source: 'S1', page: 'Baptisms 1871, entry 7', quality: '2', media: [{ id: 'M7' }] }]);
  assert.deepStrictEqual(t.person('I6').events[0].citations, [{ page: '1', source: 'S1' }, { source: 'S1', page: '2' }]);
  assert.deepStrictEqual(t.data.meta.noteDetails.pop().extra, ['0 NOTE x', '1 SOUR @S1@', '1 NOTE about @S2@']);
  assert.strictEqual(t.sourceUses().get('S1').length, uses + 3);
  for (const text of [exportGedcom7(t), exportGedcom(t), exportGedcom(t, { simplified: false })]) assert.ok(!/ @(S2|R2)@/.test(text));
  t.undo();
  assert.ok(t.source('S2') && t.repository('R2'));
});

test('merging sources kept in different places keeps the call number with the place chosen', () => {
  for (const [choice, place, callno] of [['a', 'One', '1'], ['b', 'Two', '2']]) {
    const t = new Tree();
    const a = t.addSource({ title: 'Book', abbr: 'Book', repoName: 'One', callno: '1' }), b = t.addSource({ title: 'The book', author: 'Ann Example', repoName: 'Two', callno: '2', quality: '0' });
    assert.deepStrictEqual(t.sourceDifferences(a, b).map(d => d.key), ['title', 'repo']);
    t.mergeSources(a, b, { repo: choice, title: choice });
    const s = t.source(a);
    assert.deepStrictEqual([t.repository(s.repo).name, s.callno, Object.keys(t.data.repositories).length, s.author, s.quality], [place, callno, 1, 'Ann Example', '0']);
    assert.strictEqual(s.abbr, s.title, 'a short title that was only the title follows it');
  }
});
