/* Nothing about a living person may be in an export or a report that hides living people, whatever field it is in. test-app/marked.js makes
 * a family with one living person who has something to look for in every field there is, and around them in the records of their dead relatives. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { Tree } = require('../src/js/model.js');
const { readTreeFile, exportGedcom7 } = require('../src/js/gedcom7.js');
const { exportGedcom } = require('../src/js/gedcom-export.js');
const Sharing = require('../src/js/sharing.js');
const Doc = require('../src/js/reports/doc.js');
const Kinds = require('../src/js/reports/kinds.js');
const Writers = require('../src/js/reports/writers.js');
const { marked, found, unzip, wordsIn, NAME } = require('../test-app/marked.js');

const { text: FILE, words: WORDS } = marked();
const TREE = new Tree(readTreeFile(FILE).data), LIVING = 'I1';
Object.assign(TREE.data.people[LIVING], { tags: ['Zqtag'], fsid: 'Zqfsid', living: true, private: false }); // (not in the standard)
TREE.data.people[LIVING].names[1].surnameFirst = true;
TREE.data.people[LIVING].events.push({ type: 'MILI', date: '4 MAY 1994', place: 'Zqmiliplace', value: 'Zqmilivalue', note: 'Zqmilinote' });
TREE.data.meta.homePerson = LIVING;
TREE.data.bookmarks = [LIVING, 'I2'];
const FORMATS = { 7: (t, o) => exportGedcom7(t, o), 551: (t, o) => exportGedcom(t, Object.assign({ simplified: false }, o)), simple: (t, o) => exportGedcom(t, Object.assign({ simplified: true }, o)) };

test('the living person has something in every field that the program knows', () => {
  assert.deepStrictEqual(TREE.personIds().filter(id => TREE.isLiving(id)), [LIVING]);
  assert.ok(WORDS.size > 5000);
  // Nothing of it was lost when the file was opened, so all of it is there to be found
  const whole = new Set(exportGedcom7(TREE).match(/Zq\w+/g)), lost = [...WORDS].filter(([w, what]) => !whole.has(w) && !/^HEAD SOUR/.test(what)); // (which program made it)
  assert.deepStrictEqual(lost, []);
  // A new field has to be added to marked.js (or here), or this fails. The test tree has one of everything
  const all = new Tree(readTreeFile(fs.readFileSync(path.join(__dirname, 'test-tree.ged'), 'utf8')).data);
  const empty = (v) => v === undefined || v === null || v === '' || v === false || (Array.isArray(v) && !v.length);
  const missing = (theirs, every) => [...new Set(every.flatMap(o => Object.keys(o)))].filter(k => theirs.every(o => empty(o[k])));
  const person = TREE.person(LIVING), family = TREE.family('F1'), { people, families } = all.data, cites = (o) => [o, ...(o.names || []), ...o.events].flatMap(x => x.citations || []);
  assert.deepStrictEqual(missing([person], Object.values(people)), ['private']);
  assert.deepStrictEqual(missing([family], Object.values(families)), ['notMarried', 'private'].filter(k => Object.values(families).some(f => k in f)));
  assert.deepStrictEqual(missing(person.names, Object.values(people).flatMap(p => p.names)), []);
  assert.deepStrictEqual(missing(person.events.concat(family.events), [...Object.values(people), ...Object.values(families)].flatMap(o => o.events)), []);
  assert.deepStrictEqual(missing(cites(person), Object.values(people).flatMap(cites)), []);
  const types = new Set(person.events.map(e => e.type)), died = ['DEAT', 'BURI', 'CREM', 'PROB'];
  assert.deepStrictEqual([...new Set(Object.values(people).flatMap(p => p.events.map(e => e.type)))].filter(x => !types.has(x) && !died.includes(x)), []);
});

test('no export that hides living people has anything about them, whatever field it was in', () => {
  const wrong = new Map(), before = JSON.stringify(TREE.data);
  let n = 0;
  const parts = [{}, ...Sharing.PARTS.map(x => ({ [x.key]: false }))], everyone = new Set(TREE.personIds());
  for (const names of [false, true]) for (const people of [everyone, new Set([LIVING, 'I2', 'I3']), new Set(['I2', 'I3', 'I4', 'I5', 'I6'])]) for (const part of parts) {
    const t = Sharing.withoutParts(Sharing.onlyPeople(TREE.privatizedCopy(undefined, names), people), part); // (as in the Export window)
    for (const tree of [t, Sharing.shortPaths(t)]) for (const [version, write] of Object.entries(FORMATS)) for (const excludePrivate of [false, true]) {
      const out = write(tree, { excludePrivate });
      n++;
      for (const x of found(out, WORDS, names ? NAME : [])) if (!wrong.has(x)) wrong.set(x, `${version}, ${names ? 'names' : 'hidden'}, ${JSON.stringify(part)}`);
      // Of them and their marriage there are only these lines (a yes or no, such as "never married", has no word to look for)
      for (const [id, tags] of [[LIVING, /^(0 @\S+|1 (NAME|SEX|FAMC|FAMS|UID|_UID)|2 (NPFX|GIVN|SURN|NSFX)) /], ['F1', /^(0 @\S+|1 (HUSB|WIFE|CHIL|UID|_UID)) /]]) {
        const record = (out.split(new RegExp(`^(?=0 @${id}@ )`, 'm'))[1] || '').split(/\r?\n(?=0 )/)[0].split(/\r?\n/).filter(Boolean);
        for (const l of record) if (!tags.test(l)) wrong.set(`${id}: ${l}`, version);
        assert.strictEqual(record.length > 0, people.has(id) || (id === 'F1' && people.has('I2')));
      }
      // What is known about those who have died is still there
      for (const [kept, key] of [['Keptcause'], ['Keptjob'], ['Keptnote', 'notes'], ['Keptwedding', 'notes'], ['Keptpage', 'sources'], ['Keptsource', 'sources']]) {
        if (!(key && part[key] === false) && !(kept === 'Keptwedding' && !people.has('I4'))) assert.ok(out.includes(kept), `${kept} in ${version} ${JSON.stringify(part)}`);
      }
      assert.strictEqual(out.includes(names ? 'Zqgiven' : 'Living /Example/'), people.has(LIVING));
    }
  }
  assert.deepStrictEqual([...wrong], []);
  assert.strictEqual(n, 2 * 3 * 6 * 2 * 3 * 2);
  assert.strictEqual(JSON.stringify(TREE.data), before, 'the tree is as it was');
});

test('no report that hides living people has anything about them, in any of its formats', async () => {
  const wrong = new Map(), copies = [true, false].map(excludePrivate => Doc.treeFor(TREE, { hideLiving: true, excludePrivate })); // (made once, as in the Reports window)
  let n = 0;
  const look = (x, what) => { for (const y of found(x, WORDS)) if (!wrong.has(y)) wrong.set(y, what); };
  for (const kind of Kinds.KINDS.filter(k => !k.showsLiving)) {
    // Each choice of each option, with everything else that adds something switched on
    const most = Object.fromEntries(kind.options.filter(x => typeof x.std === 'boolean' && !x.values).map(x => [x.key, true])), variants = [most];
    for (const x of kind.options) for (const v of x.values ? x.values.map(y => y[0]) : typeof x.std === 'boolean' ? [false] : []) variants.push(Object.assign({}, most, { [x.key]: v }));
    variants.push(Object.assign({}, most, { type: 'hourglass', detail: 'full' }), Object.assign({}, most, { type: 'descendants', detail: 'full' }), Object.assign({}, most, { who: 'ancestors', gens: 99 }));
    for (const pid of TREE.personIds()) for (const options of variants) for (const excludePrivate of [true, false]) {
      const doc = Kinds.build(TREE, kind.key, pid, Object.assign({ hideLiving: true, excludePrivate }, options), { today: '1 JAN 2027', units: 'cm', title: 'Examples', shared: (tree, o) => { assert.ok(o.hideLiving); return copies[o.excludePrivate ? 0 : 1]; } });
      const what = `${kind.key} of ${pid} ${JSON.stringify(options)}`;
      n++;
      look(JSON.stringify([doc.name, doc.title, doc.footer]), what);
      look(wordsIn(Writers.toHtml(doc, doc.footer)), what + ' as a page');
      if (!excludePrivate) continue; // (the other formats are made from the same report)
      for (const f of Writers.FORMATS.filter(x => !['pdf', 'html'].includes(x.key) && (x.charts || !doc.blocks.every(b => b.k === 'chart')))) {
        const made = await f.write(doc, doc.footer);
        look(typeof made === 'string' ? made : wordsIn(unzip(made)), `${what} as ${f.key}`);
      }
    }
  }
  assert.deepStrictEqual([...wrong], []);
  assert.ok(n > 500, n + ' reports');
  // The same search does find them in a report that doesn't hide them
  const open = Kinds.build(TREE, 'narrative', LIVING, { who: 'person', notes: true, excludePrivate: false }, { today: '1 JAN 2027' });
  assert.ok(found(wordsIn(Writers.toHtml(open, '')), WORDS).length > 100);
});
