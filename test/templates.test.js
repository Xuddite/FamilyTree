/* Templates for describing a source, and the parts of one entry in it. Run with: node --test test/ */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const T = require('../src/js/templates.js');
const { fold } = require('../src/js/model.js');

const TYPES = [.../const TYPES = \[([^\]]*)\]/.exec(fs.readFileSync(path.join(__dirname, '../src/js/views/sources.js'), 'utf8'))[1].matchAll(/'((?:[^'\\]|\\.)*)'/g)].map(m => m[1]);

test('every template is complete, and makes a reference from its own examples', () => {
  assert.ok(TYPES.length > 80);
  assert.strictEqual(new Set(T.TEMPLATES.map(x => x.key)).size, T.TEMPLATES.length);
  for (const x of T.TEMPLATES) {
    const keys = x.fields.map(f => f[0]), used = [...Object.values(x.make).join().matchAll(/\{(\w+)\}/g)].map(m => m[1]);
    assert.ok(TYPES.includes(x.type), x.type);
    assert.deepStrictEqual([...new Set(used)].sort(), [...keys].sort(), x.key + ': every field is used, and none is missing');
    assert.ok(x.use.endsWith('.') && x.fields.every(f => f[1] && f[2]), x.key);
    const all = Object.fromEntries(x.fields.map(f => [f[0], f[2]])), must = Object.fromEntries(x.fields.filter(f => f[3]).map(f => [f[0], f[2]]));
    assert.ok(Object.keys(must).length, x.key);
    for (const values of [all, must]) for (const [box, text] of Object.entries(T.apply(x, values))) {
      assert.ok(!/[{}[\]]|undefined|\s[,.]|,,|^\s|\s$|^,|,$/.test(text), x.key + ' ' + box + ': ' + text);
      if (box === 'title') assert.ok(text, x.key);
    }
    assert.strictEqual(T.missing(x, must), '');
    assert.strictEqual(T.missing(x, {}), x.fields.find(f => f[3])[1]);
    for (const text of [x.use, x.name]) assert.ok(!/undefined/.test(text));
  }
  for (const type of Object.keys(T.PARTS)) assert.ok(TYPES.includes(type), type);
});

test('what a template writes, with some fields left empty', () => {
  const made = (key, values) => { const { type, ...boxes } = T.apply(T.TEMPLATES.find(x => x.key === key), values); return Object.fromEntries(Object.entries(boxes).filter(([, v]) => v)); };
  assert.deepStrictEqual(made('census', { year: '1881', country: 'Fictland', place: ' Elmsworth ', repo: 'Archive', ref: 'C 11' }), { title: '1881 census of Fictland, Elmsworth', repoName: 'Archive', callno: 'C 11' });
  assert.deepStrictEqual(made('book', { author: 'Ann Example', title: 'Elmsworth', publisher: 'Example Press' }), { title: 'Elmsworth', author: 'Ann Example', publ: 'Example Press' });
  assert.deepStrictEqual(made('book', { title: 'Elmsworth', town: 'York', year: '1962' }), { title: 'Elmsworth', publ: 'York: 1962' });
  assert.deepStrictEqual(made('headstone', { who: 'Ann', cemetery: 'Old Yard', date: '2019' }), { title: 'Ann, headstone, Old Yard', publ: '2019' });
  assert.strictEqual(T.fill('{a}[ {b}]', { a: '{b} [x]', b: '$& $1' }), '{b} [x] $& $1', 'what is typed is never a pattern');
});

test('a template is started once one of its own fields has something in it', () => {
  const census = T.TEMPLATES.find(x => x.key === 'census');
  assert.deepStrictEqual([{}, { year: ' ' }, { cemetery: 'Old Yard' }, { year: '1881' }].map(v => T.started(census, v)), [false, false, false, true]);
});

test('templates are found by other words for the same thing', () => {
  const first = (q) => T.search(q, fold).map(x => x.key);
  for (const [q, key] of [['grave', 'headstone'], ['obituary', 'newspaper'], ['BAPTISM', 'parish'], ['ship', 'passengers'], ['email', 'letter'], ['electoral roll', 'voters'], ['birth cert', 'birthCertificate']]) assert.ok(first(q).includes(key), q);
  assert.deepStrictEqual([first('zzz'), first('').length], [[], T.TEMPLATES.length]);
});

test('the parts of an entry go in and out of its one line of text', () => {
  const labels = ['Film', 'Frame', 'Page', 'Line'], set = (text, label, value) => T.setPart(text, label, value, labels);
  assert.strictEqual(['Line', 'Film', 'Frame'].reduce((s, k, i) => set(s, k, ['28', '1234567', '344'][i]), ''), 'Film: 1234567, Frame: 344, Line: 28');
  assert.strictEqual(T.partOf('Film: 12, 13, Line: 5', 'film'), '12, 13');
  assert.strictEqual(set('Film: 12, 13, Line: 5', 'Line', ''), 'Film: 12, 13');
  assert.strictEqual(set('page 12, entry 4', 'Line', '5'), 'page 12, entry 4, Line: 5', 'what was typed as text stays');
  assert.strictEqual(set('page 12, entry 4, Line: 5', 'Line', ''), 'page 12, entry 4');
  assert.strictEqual(set('Dwelling: 3', 'Page', '9'), 'Dwelling: 3, Page: 9');
  assert.strictEqual(T.partOf('https://example.com/a?b, 12:30', 'https'), '');
});

test('a template starts with what the tree knows already', () => {
  const birth = { type: 'BIRT', date: '12 Mar 1905', year: '1905', place: 'Elmsworth, Northshire, Fictland' }, census = { ...birth, type: 'CENS' };
  const about = (event) => ({ name: 'Ann Example', couple: 'Tom Hartley and Ann Example', event, own: (type) => (type === 'BIRT' ? birth : null) });
  const known = (key, event) => T.known(T.TEMPLATES.find(x => x.key === key), about(event));
  assert.deepStrictEqual(known('birthCertificate', birth), { who: 'Ann Example', date: '12 Mar 1905', place: 'Elmsworth, Northshire, Fictland' });
  assert.deepStrictEqual(known('birthCertificate', null), known('birthCertificate', birth), 'for the person in general, their own birth');
  assert.deepStrictEqual(known('deathCertificate', birth), { who: 'Ann Example' }, 'the date of another event says nothing');
  assert.deepStrictEqual(known('marriageCertificate', { ...birth, type: 'MARR' }).who, 'Tom Hartley and Ann Example');
  assert.deepStrictEqual(known('census', census), { year: '1905', country: 'Fictland', place: 'Elmsworth, Northshire' });
  assert.deepStrictEqual([known('book', birth), T.known(T.TEMPLATES[0], undefined)], [{}, {}]);
});

test('an entry is shown in separate boxes only if all of it fits there', () => {
  const labels = ['Volume', 'Page'];
  assert.deepStrictEqual(['', 'Page: 12', 'page: 12, Volume: 3', 'page 12', 'Page: 12, Line: 4', 'see note, Page: 2'].map(x => T.onlyParts(x, labels)), [true, true, true, false, false, false]);
});
