/* What must not be in a file that is shared, and who counts as living. Only made-up people. */
const test = require('node:test');
const assert = require('node:assert');
const Dates = require('../src/js/dates.js');
const { Tree } = require('../src/js/model.js');
const { importGedcom7, exportGedcom7 } = require('../src/js/gedcom7.js');
const { exportGedcom } = require('../src/js/gedcom-export.js');
const Sharing = require('../src/js/sharing.js');
const Problems = require('../src/js/problems.js');
const Settings = require('../src/js/settings.js');

const NOW = 2026;
const open7 = (...lines) => new Tree(importGedcom7(['0 HEAD', '1 GEDC', '2 VERS 7.0', ...lines, '0 TRLR'].join('\n')).data);
const all = (t) => [exportGedcom7(t), exportGedcom(t, { simplified: false }), exportGedcom(t, { simplified: true })];
const has = (t, re) => { for (const x of all(t)) assert.match(x, re); };
const lacks = (t, re) => { for (const x of all(t)) assert.doesNotMatch(x, re); };
const LIVING = (id, name, ...more) => [`0 @${id}@ INDI`, `1 NAME ${name}`, '1 BIRT', '2 DATE 1990', ...more];
const DEAD = (id, name, ...more) => [`0 @${id}@ INDI`, `1 NAME ${name}`, '1 BIRT', '2 DATE 1900', '1 DEAT', '2 DATE 1970', ...more];

test('a year typed with one or two digits is asked about', () => {
  for (const [typed, want] of [['12 Jun 85', ['12 JUN 1985', '12 JUN 1885']], ['5 May 50', ['5 MAY 1950', '5 MAY 1850']], ['85', ['1985', '1885']], ['abt 7', ['ABT 2007', 'ABT 1907']]]) {
    const r = Dates.read(typed);
    assert.ok(r.short, typed);
    assert.deepStrictEqual(r.ask.slice(0, 2), want, typed);
  }
  for (const fine of ['12 Jun 1985', '85 BC', 'AD 85', '0085', '1985', '1750/51', '']) assert.ok(!Dates.read(fine).short, fine);
});

test('someone with a birth year like 85 doesn\'t count as dead, and the year is in Problems', () => {
  const t = new Tree(), id = t.addPerson({ names: [{ type: 'birth', given: 'Ann', surname: 'Example' }], sex: 'F', events: [{ type: 'BIRT', date: '12 JUN 85' }] });
  assert.ok(t.isLiving(id, NOW));
  lacks(t.privatizedCopy(NOW), /Ann|12 JUN/);
  const found = Problems.finder(t, Settings.tidy({})).person(id).filter(x => x.check === 'checkShortYear');
  assert.strictEqual(found.length, 1);
  assert.match(found[0].text, /85/);
});

test('a photo of a living person is left out, whoever else is in it', () => {
  const t = open7(...DEAD('I1', 'Otto /Example/', '1 OBJE @M1@', '1 OBJE @M2@'), ...LIVING('I2', 'Zelda /Example/', '1 OBJE @M1@'),
    '0 @M1@ OBJE', '1 FILE fig-lane.jpg', '2 FORM image/jpeg', '2 TITL Otto and Zelda at 9 Fig Lane', '0 @M2@ OBJE', '1 FILE otto.jpg', '2 FORM image/jpeg', '2 TITL Otto alone');
  for (const names of [false, true]) { const x = t.privatizedCopy(NOW, names); lacks(x, /[Ff]ig.[Ll]ane/); has(x, /Otto alone/); }
  has(t, /Fig Lane/);
});

test('someone with no birth date is judged by the latest they can have been born', () => {
  // A much younger widow
  const t = open7('0 @I1@ INDI', '1 NAME Harold /Finch/', '1 SEX M', '1 BIRT', '2 DATE 1899', '1 DEAT', '2 DATE 1975', '1 FAMS @F1@', '0 @I2@ INDI', '1 NAME Nora /Finch/', '1 SEX F', '1 RESI 4 Mill Row', '1 FAMS @F1@',
    ...LIVING('I3', 'Kit /Finch/', '1 FAMC @F1@').map(l => l.replace('1990', '1962')), '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 CHIL @I3@');
  assert.ok(t.isLiving('I2', NOW));
  lacks(t.privatizedCopy(NOW), /Mill Row|Nora/);
  // A general fact with an old date, and "after", say nothing about when someone died
  const u = open7('0 @I1@ INDI', '1 NAME Ann /Example/', '1 PROP The old farm', '2 DATE 1790', '0 @I2@ INDI', '1 NAME Ben /Example/', '1 BIRT', '2 DATE AFT 1890', '0 @I3@ INDI', '1 NAME Cat /Example/', '1 BIRT', '2 DATE 1850',
    '0 @I4@ INDI', '1 NAME Di /Example/', '1 FAMS @F1@', ...DEAD('I5', 'Eve /Example/', '1 FAMC @F1@').map(l => l.replace('1900', '1860')), '0 @F1@ FAM', '1 WIFE @I4@', '1 CHIL @I5@');
  assert.deepStrictEqual(['I1', 'I2', 'I3', 'I4'].map(id => u.isLiving(id, NOW)), [true, true, false, false]);
});

test('only the plain family links of living people are exported', () => {
  const t = open7(...LIVING('I1', 'Ann /Example/', '1 FAMS @F1@'), ...LIVING('I2', 'Ben /Example/', '1 FAMS @F1@'),
    ...LIVING('I3', 'Cat /Example/', '1 FAMC @F1@', '2 PEDI ADOPTED', '3 PHRASE From the city home', '2 NOTE Told at 18'), ...LIVING('I4', 'Di /Example/', '1 FAMC @F1@', '2 PEDI OTHER', '3 PHRASE Raised by Ann'),
    '0 @F1@ FAM', '1 WIFE @I1@', '1 HUSB @I2@', '1 CHIL @I3@', '1 CHIL @I4@', '1 NO MARR');
  has(t, /adopted/i);
  for (const names of [false, true]) {
    const x = t.privatizedCopy(NOW, names);
    lacks(x, /PEDI|NO MARR|not married|city home|Told at|Raised by/i);
    assert.deepStrictEqual(x.family('F1').children, ['I3', 'I4']);
  }
});

test('the header\'s copyright and note, and other programs\' own records, stay out when living people are hidden', () => {
  const t = new Tree(importGedcom7(['0 HEAD', '1 GEDC', '2 VERS 7.0', '1 COPR (c) 2026 Pat Example, pat@example.com', '1 NOTE Made by Pat', '1 LANG en', '1 PLAC', '2 FORM Town, County', '0 @I1@ INDI', '1 NAME Otto /Example/', '1 DEAT Y', '1 _SEEN @X2@',
    '0 @X1@ _GROUP', '1 NAME Zoe\'s birthday group', '0 @X2@ _STONE', '1 NAME Row 4', '0 TRLR'].join('\n')).data);
  has(t, /INDI/);
  assert.match(exportGedcom7(t), /pat@example\.com[^]*birthday group/);
  const x = t.privatizedCopy(NOW);
  lacks(x, /pat@example|Made by Pat|birthday group/);
  assert.match(exportGedcom7(x), /1 LANG en\r\n1 PLAC\r\n2 FORM Town, County/);
  assert.match(exportGedcom7(x), /Row 4/, 'what someone in the export points at is still there');
});

test('leaving out contact details leaves out addresses typed in the program', () => {
  const t = new Tree(), id = t.addPerson({ names: [{ type: 'birth', given: 'Ann', surname: 'Example' }], events: [{ type: 'RESI', value: '12 Mill Lane, tel 555 0100', date: '1990', place: 'Elmsworth' }, { type: 'RESI', value: '3 High Street' }] });
  has(t, /12 Mill Lane/);
  const x = Sharing.withoutParts(t, { contact: false });
  lacks(x, /Mill Lane|555|High Street/);
  assert.deepStrictEqual(x.person(id).events, [{ type: 'RESI', date: '1990', place: 'Elmsworth' }]);
});

test('with living people hidden, photos are named without the folders they are in', () => {
  const t = open7(...DEAD('I1', 'Otto /Example/', '1 OBJE @M1@', '1 OBJE @M2@', '1 OBJE @M3@'), '0 @M1@ OBJE', '1 FILE file:///C:/Users/pat/Pictures/otto%20one.jpg', '2 FORM image/jpeg', '0 @M2@ OBJE', '1 FILE media/two.jpg', '2 FORM image/jpeg',
    '0 @M3@ OBJE', '1 FILE https://example.com/three.jpg', '2 FORM image/jpeg', '1 FILE file:///C:/Users/pat/Pictures/more.jpg', '2 FORM image/jpeg');
  has(t, /pat/);
  const x = Sharing.shortPaths(t);
  lacks(x, /pat|Users/);
  assert.match(exportGedcom7(x), /1 FILE otto%20one\.jpg[^]*1 FILE media\/two\.jpg[^]*1 FILE https:\/\/example\.com\/three\.jpg/);
  assert.match(exportGedcom(x, { simplified: false }), /1 FILE otto one\.jpg[^]*1 FILE media\\two\.jpg/);
});

test('witnesses and friends known only by name are left out with living people', () => {
  const t = open7(...DEAD('I1', 'Otto /Example/', '2 ASSO @VOID@', '3 PHRASE Zoe Fern', '3 ROLE WITN', '1 ASSO @VOID@', '2 PHRASE Kim Fern', '2 ROLE FRIEND', '1 ASSO @I2@', '2 ROLE FRIEND'), ...DEAD('I2', 'Ben /Example/'));
  assert.match(exportGedcom7(t), /Zoe Fern[^]*Kim Fern/);
  const x = t.privatizedCopy(NOW);
  lacks(x, /Fern/);
  assert.match(exportGedcom7(x), /ASSO @I2@/);
});

test('with living people hidden, the primary individual isn\'t marked', () => {
  const t = open7(...LIVING('I1', 'Ann /Example/'), ...DEAD('I2', 'Ben /Example/'));
  t.data.meta.homePerson = 'I1';
  assert.match(exportGedcom7(t), /_HOME @I1@/);
  assert.doesNotMatch(exportGedcom7(t.privatizedCopy(NOW)), /_HOME @/);
});

test('sources of a hidden person\'s photo go, and those of a photo that stays do not', () => {
  const t = open7(...DEAD('I1', 'Otto /Example/', '1 OBJE @M1@'), ...LIVING('I2', 'Zelda /Example/', '1 OBJE @M2@', '1 SOUR @S3@'),
    '0 @M1@ OBJE', '1 FILE one.jpg', '2 FORM image/jpeg', '1 SOUR @S1@', '0 @M2@ OBJE', '1 FILE two.jpg', '2 FORM image/jpeg', '1 SOUR @S2@',
    '0 @S1@ SOUR', '1 TITL Album one', '0 @S2@ SOUR', '1 TITL Album two', '0 @S3@ SOUR', '1 TITL Hidden letters', '1 REPO @R1@', '1 REPO @R2@', '0 @R1@ REPO', '1 NAME First archive', '0 @R2@ REPO', '1 NAME Second archive');
  const text = exportGedcom7(t.privatizedCopy(NOW));
  assert.match(text, /Album one/);
  assert.doesNotMatch(text, /Album two|Hidden letters|First archive|Second archive/);
});

test('a living person\'s photo that a source has too, and how they adopted someone who has died, are left out', () => {
  const t = open7(...LIVING('I1', 'Ann /Example/', '1 FAMS @F1@', '1 OBJE @M1@'), ...DEAD('I2', 'Cat /Example/', '1 FAMC @F1@', '1 ADOP Y', '2 FAMC @F1@', '3 ADOP WIFE', '4 PHRASE Ann took them in', '1 SOUR @S1@'),
    '0 @F1@ FAM', '1 WIFE @I1@', '1 CHIL @I2@', '1 CHAN', '2 DATE 3 MAR 2021', '0 @M1@ OBJE', '1 FILE ann.jpg', '2 FORM image/jpeg', '2 TITL Ann at 9 Fig Lane', '0 @M2@ OBJE', '1 FILE page.jpg', '2 FORM image/jpeg', '2 TITL The register',
    '0 @S1@ SOUR', '1 TITL Parish register', '1 OBJE @M1@', '1 OBJE @M2@');
  assert.match(exportGedcom7(t), /took them in[^]*Fig Lane/);
  for (const names of [false, true]) {
    const x = t.privatizedCopy(NOW, names);
    lacks(x, /took them|Fig Lane|ann\.jpg|MAR 2021/);
    has(x, /Parish register/);
    assert.match(exportGedcom7(x), /1 ADOP Y\r?\n2 FAMC @F1@[^]*The register/);
  }
});

test('how someone came to be the child of a person marked private is left out', () => {
  const t = open7(...DEAD('I1', 'Ann /Example/', '1 RESN CONFIDENTIAL', '1 FAMS @F1@'), ...DEAD('I2', 'Ben /Example/', '1 FAMS @F1@'), ...DEAD('I3', 'Cat /Example/', '1 FAMC @F1@', '2 PEDI ADOPTED', '3 PHRASE Found by Ann', '2 NOTE Ann told her', '1 ADOP Y', '2 FAMC @F1@', '3 ADOP WIFE', '4 PHRASE Ann took them in'),
    '0 @F1@ FAM', '1 HUSB @I2@', '1 WIFE @I1@', '1 CHIL @I3@');
  has(t, /Ann/);
  for (const x of [exportGedcom7(t, { excludePrivate: true }), exportGedcom(t, { excludePrivate: true, simplified: false }), exportGedcom(t, { excludePrivate: true, simplified: true })]) {
    assert.doesNotMatch(x, /Ann/);
    assert.match(x, /PEDI adopted/i);
  }
});

test('sources that only a hidden person\'s source, or the submitter, used are left out', () => {
  const t = open7('1 SUBM @U1@', ...LIVING('I1', 'Ann /Example/', '1 SOUR @S1@'), ...DEAD('I2', 'Otto /Example/', '1 SOUR @S5@'), '0 @U1@ SUBM', '1 NAME Pat Example', '1 NOTE About Pat', '2 SOUR @S4@',
    '0 @S1@ SOUR', '1 TITL Letters to Ann', '1 NOTE Found with these', '2 SOUR @S2@', '1 REPO @R1@', '0 @S2@ SOUR', '1 TITL Diary of Ann', '0 @R1@ REPO', '1 NAME Desk', '1 NOTE See', '2 SOUR @S3@',
    '0 @S3@ SOUR', '1 TITL Inventory of Ann', '0 @S4@ SOUR', '1 TITL Passport of Pat', '0 @S5@ SOUR', '1 TITL Census', '1 NOTE Compare', '2 SOUR @S6@', '0 @S6@ SOUR', '1 TITL Map of the town', '0 @S7@ SOUR', '1 TITL Not used yet');
  has(t, /Letters to Ann[^]*Diary of Ann[^]*Inventory of Ann[^]*Passport of Pat/);
  const x = t.privatizedCopy(NOW);
  lacks(x, /Ann|Pat\b|Desk/);
  has(x, /Census[^]*Map of the town[^]*Not used yet/);
  assert.deepStrictEqual(x.checkLinks(), []);
});
