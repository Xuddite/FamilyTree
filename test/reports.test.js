/* Reports and charts (src/js/reports/): what they say, how they are laid out, and the files they are saved as. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { Tree } = require('../src/js/model.js');
const { readTreeFile } = require('../src/js/gedcom7.js');
const { Report, treeFor, pageSize, plain } = require('../src/js/reports/doc.js');
const Reports = require('../src/js/reports/reports.js');
const Charts = require('../src/js/reports/charts.js');
const Kinds = require('../src/js/reports/kinds.js');
const Writers = require('../src/js/reports/writers.js');

const TREE = new Tree(readTreeFile(fs.readFileSync(path.join(__dirname, 'test-tree.ged'), 'utf8')).data);
const TODAY = '24 DEC 2026';
const tagged = (tag, t = TREE) => t.people().find(p => (p.tags || []).includes('Test: ' + tag)).id;
const build = (kind, pid, options, t = TREE) => Kinds.build(t, kind, pid, options, { today: TODAY, units: 'cm' });
const cells = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? plain(c) : (c.paras || [c.runs]).map(plain).join('\n'));
/** All the words of a report: a line for each paragraph and each row of a table */
const wordsOf = (doc) => doc.blocks.flatMap(b => (b.k === 'table' ? [...(b.head ? [b.head] : []), ...b.rows].map(r => r.map(cells).join(' | ')) : b.k === 'notes' ? b.items.map(x => x.n + '. ' + plain(x.runs)) : b.k === 'chart' ? b.shapes.filter(s => s.k === 'text').map(s => s.text) : b.runs ? [plain(b.runs)] : []));
const text = (doc) => wordsOf(doc).join('\n');
const small = (add) => { const t = new Tree(), person = (given, sex, events, more) => t.addPerson({ sex, names: [{ type: 'birth', given, surname: 'Example', prefix: '', suffix: '' }], events: Object.entries(events || {}).map(([type, date]) => ({ type, date })), ...more }); return Object.assign({ t }, add(t, person)); };

/** Every tag is closed, in the right order, and nothing is left unescaped */
function wellFormed(xml, what) {
  const open = [], rest = xml.replace(/<\?[^]*?\?>|<!DOCTYPE[^>]*>/g, '').replace(/<(\/?)([\w:]+)((?:\s+[\w:-]+="[^"<]*")*)\s*(\/?)>/g, (_, end, tag, attrs, empty) => {
    if (end) assert.strictEqual(open.pop(), tag, what); else if (!empty) open.push(tag);
    assert.ok(!/&(?!(?:amp|lt|gt|quot|#\d+);)/.test(attrs), what + ': ' + attrs);
    return '';
  });
  assert.deepStrictEqual(open, [], what);
  assert.ok(!/<|&(?!(?:amp|lt|gt|quot|#\d+);)/.test(rest), what + ' has something unescaped');
}
/** The files in a zip, read the way another program does: from the list at its end */
function unzip(bytes) {
  const b = Buffer.from(bytes), end = b.lastIndexOf(Buffer.from([0x50, 0x4B, 5, 6])), files = new Map();
  assert.strictEqual(b.readUInt32LE(end + 12) + b.readUInt32LE(end + 16), end, 'the list ends where the end record starts');
  let at = b.readUInt32LE(end + 16);
  for (let i = 0; i < b.readUInt16LE(end + 10); i++) {
    assert.strictEqual(b.readUInt32LE(at), 0x02014B50);
    const method = b.readUInt16LE(at + 10), crc = b.readUInt32LE(at + 16), packed = b.readUInt32LE(at + 20), size = b.readUInt32LE(at + 24), name = b.toString('utf8', at + 46, at + 46 + b.readUInt16LE(at + 28)), from = b.readUInt32LE(at + 42);
    assert.strictEqual(b.readUInt32LE(from), 0x04034B50);
    const start = from + 30 + b.readUInt16LE(from + 26) + b.readUInt16LE(from + 28), data = method ? zlib.inflateRawSync(b.subarray(start, start + packed)) : b.subarray(start, start + packed);
    assert.deepStrictEqual([data.length, zlib.crc32(data)], [size, crc], name);
    files.set(name, { text: data.toString('utf8'), method });
    at += 46 + b.readUInt16LE(at + 28) + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32);
  }
  return files;
}

test('every report can be made for everyone in the test tree, and changes nothing', () => {
  const before = JSON.stringify(TREE.data), some = [['family', { notes: true }], ['pedigree', { gens: 99, perPage: 4 }], ['descendants', { gens: 99 }], ['narrative', { gens: 3, notes: true }], ['narrative', { who: 'ancestors', gens: 3 }], ['narrative', { who: 'person' }], ['timeline', { notes: true }],
    ...['ancestors', 'descendants', 'hourglass', 'bowtie', 'fan'].map((type, i) => ['wall', { type, up: 99, gens: 99, detail: ['names', 'years', 'full'][i % 3], across: i % 2 === 0, fit: ['page', 'sheets', 'single'][i % 3] }])];
  let alone = 0;
  for (const id of TREE.personIds()) for (const [kind, o] of some) {
    let doc;
    try { doc = build(kind, id, o); } catch (e) { if (!e.forUser) throw new Error(`${kind} of ${id}: ${e.stack}`); alone++; continue; }
    const html = Writers.toHtml(doc, doc.footer);
    wellFormed(html.replace(/<style>[^]*?<\/style>/, ''), `${kind} of ${id}`);
    assert.ok(!/undefined|NaN|\[object|Infinity|null/.test(html), `${kind} of ${id}`);
    // Every link leads somewhere
    const ids = new Set([...html.matchAll(/ id="([^"]+)"/g)].map(m => m[1]));
    for (const [, to] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.has(to), `${kind} of ${id}: ${to}`);
  }
  assert.ok(alone < 60, 'only people without any family have no family group sheet: ' + alone);
  assert.strictEqual(JSON.stringify(TREE.data), before);
});

test('options: saved ones that are not allowed are ignored', () => {
  const wall = Kinds.kindOf('wall'), calendar = Kinds.kindOf('calendar');
  assert.deepStrictEqual([Kinds.tidy(wall, { type: 'spiral', up: 6, scale: 9, paper: 'B5', across: false }), Kinds.tidy(wall, null)].map(o => [o.type, o.up, o.scale, o.paper, o.across]), [['ancestors', 6, 100, 'A4', false], ['ancestors', 5, 100, 'A4', true]]);
  assert.deepStrictEqual([new Date(2026, 10, 30), new Date(2026, 11, 1)].map(d => Kinds.tidy(calendar, {}, d).year), [2026, 2027], 'next year from December');
  assert.ok(!Kinds.optionsOf(calendar).some(x => x.key === 'hideLiving'));
  assert.strictEqual(Kinds.kindOf('nonsense').key, 'family');
});

test('family group sheet', () => {
  const doc = build('family', tagged('14 children, twins and triplets')), all = wordsOf(doc);
  assert.strictEqual(doc.subtitle, 'Albert Bigbrood (1840–1915) & Matilda Bigbrood (1844–1920)');
  assert.ok(all.includes('Marriage | 6 Dec 1862 | Elmsworth, Northshire, Fictland'));
  assert.strictEqual(all.filter(x => /^\d+ \| [MF] \| /.test(x)).length, 14);
  const wives = tagged('married five times'), rep = new Report(TREE, { today: TODAY }), list = Reports.familiesOf(rep, wives);
  assert.strictEqual(list.length, 5);
  assert.match(build('family', wives, { family: list[2].fam }).subtitle, /Edith Wifely/);
  assert.match(text(build('family', wives)), /Other spouses \| .*Zelda Wifely/);
  const { t, a } = small((x, person) => ({ a: person('Ann', 'F') }));
  assert.throws(() => build('family', a, {}, t), (e) => e.forUser && /Ann Example has no spouse, children or parents recorded/.test(e.message));
});

test('descendant list', () => {
  const { t, a } = small((x, person) => {
    const a = person('Adam', 'M', { BIRT: '1 MAY 1900', DEAT: '1970' }), b = person('Eve', 'F', { BIRT: '1902' }), c = person('Carol', 'F', { BIRT: '1925' }), d = person('Dan', 'M', { BIRT: '1927' }), e = person('Fred', 'M', { BIRT: '1950' }), step = person('Stella', 'F', { BIRT: '1920' });
    const f = x.addFamily(a, b);
    for (const k of [c, d]) x.addChild(f, k);
    x.addChild(f, step, 'step');
    x.addChild(x.addFamily(d, null), e);
    x.updateFamily(f, { events: [{ type: 'MARR', date: '3 JUN 1924', place: 'Elmsworth' }] });
    return { a };
  });
  assert.deepStrictEqual(wordsOf(build('descendants', a, { gens: 99 }, t)).slice(0, 2), ['1 Adam Example, b. 1 May 1900; d. 1970', 'm. Eve Example (3 Jun 1924, Elmsworth), b. 1902']);
  const lines = wordsOf(build('descendants', a, { gens: 99, spouses: false }, t));
  assert.ok(lines.some(x => /^1\.\d\.1 Fred Example, b\. 1950/.test(x)), lines.join('\n'));
  assert.ok(!/Fred/.test(text(build('descendants', a, { gens: 2 }, t))));
  assert.ok(!/Elmsworth/.test(text(build('descendants', a, { places: false }, t))));
});

test('narrative report: sentences, and numbered source notes', () => {
  const doc = build('narrative', 'I60', { gens: 4 }), all = text(doc);
  assert.match(all, /Barnaby Larkspur was born around 1728 in Saltmere, Eastvale, Fictland\. He died in Sep 1791 in Fort Example, Prairie Province, Newland, aged about 63\./);
  assert.match(all, /He married Edith Merriweather on 8 Jul 1755 in Little Dripping, Northshire, Fictland\./);
  assert.match(all, /Horace Stanley Larkspur \(1758–1833\) – no\. 2/);
  const sourced = TREE.people().map(p => build('narrative', p.id, { who: 'person', excludePrivate: false })).filter(d => d.blocks.some(b => b.k === 'notes'));
  assert.ok(sourced.length > 0);
  for (const d of sourced) {
    // Numbered in the order they come up, each one in the list once, and each one used
    const marks = d.blocks.flatMap(b => (b.runs || []).filter(r => r.note).map(r => r.note)), items = d.blocks.find(b => b.k === 'notes').items;
    assert.deepStrictEqual([...new Set(marks)], items.map(x => x.n));
    assert.deepStrictEqual(items.map(x => x.n), items.map((_, i) => i + 1));
  }
  assert.ok(!TREE.people().some(p => build('narrative', p.id, { who: 'person', sources: false, excludePrivate: false }).blocks.some(b => b.k === 'notes' || (b.runs || []).some(r => r.note))));
});

test('timeline', () => {
  const doc = build('timeline', tagged('14 children, twins and triplets')), all = text(doc);
  assert.match(all, /6 Dec 1862 \| abt 22 \| Marriage to Matilda Bigbrood/);
  assert.match(all, /1870 \| abt 30 \| Death of son, Desmond Bigbrood/);
  assert.ok(doc.blocks.some(b => b.k === 'chart') && !build('timeline', 'I1', { chart: false }).blocks.some(b => b.k === 'chart'));
  assert.ok(!/Birth of/.test(text(build('timeline', tagged('14 children, twins and triplets'), { family: false }))));
});

test('calendar', () => {
  const { t, a, b } = small((x, person) => {
    const a = person('Ann', 'F', { BIRT: '29 FEB 2000' }), b = person('Bob', 'M', { BIRT: '5 MAR 1998' }), c = person('Cid', 'M', { BIRT: '5 MAR 1850', DEAT: '1910' }), d = person('Dee', 'F', { BIRT: 'MAR 1990' });
    x.updateFamily(x.addFamily(b, a), { events: [{ type: 'MARR', date: '7 JUL 2022' }] });
    x.addFamily(c, d);
    return { a, b };
  });
  const on = (doc) => doc.blocks.filter(x => x.k === 'table').flatMap((m, i) => m.rows.flat().flatMap(c => (c.paras || []).slice(1).map(p => `${i + 1}/${plain(c.paras[0])} ${plain(p)}`)));
  assert.deepStrictEqual(on(build('calendar', a, { year: 2027 }, t)), ['2/28 Ann Example (27) (born 29 Feb)', '3/5 Bob Example (29)', '7/7 Bob Example & Ann Example (5 years)']);
  assert.deepStrictEqual(on(build('calendar', a, { year: 2028, ages: false, anniversaries: false, living: false }, t)), ['2/29 Ann Example', '3/5 Cid Example', '3/5 Bob Example'], 'the oldest first');
  assert.deepStrictEqual(on(build('calendar', b, { year: 1999 }, t)), ['3/5 Bob Example (1)'], 'nobody before they were born');
  // The days are under the right names
  for (const [weekStart, first] of [['sunday', 5], ['monday', 4]]) {
    const jan = build('calendar', a, { year: 2027, weekStart }, t).blocks.find(x => x.k === 'table');
    assert.deepStrictEqual([cells(jan.head[first]), cells(jan.rows[0][first]), jan.rows[0].slice(0, first).every(c => c.cls === 'off')], ['Friday', '1', true]);
  }
  assert.deepStrictEqual(Array.from({ length: 12 }, (_, i) => build('calendar', a, { year: 2028 }, t).blocks.filter(x => x.k === 'table')[i].rows.flat().filter(c => c.cls !== 'off').length), [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]);
  // Relatives: by blood, with their spouses
  const kin = on(build('calendar', 'I1', { year: 2027, who: 'descendants', living: false }));
  assert.ok(kin.some(x => /Walter Whitmore/.test(x)) && kin.some(x => /Silas Whitmore \(/.test(x)) && kin.length < on(build('calendar', 'I1', { year: 2027, living: false })).length);
});

test('living people and what is private can be left out of every report', () => {
  const hidden = tagged('private person'), name = TREE.displayName(hidden);
  for (const kind of ['descendants', 'narrative', 'timeline', 'pedigree', 'wall']) assert.throws(() => build(kind, hidden, { excludePrivate: true }), (e) => e.forUser && /marked private/.test(e.message));
  const near = [...TREE.parentFamilies(hidden).map(x => [x.family.husband, x.family.wife]), ...TREE.spouseFamilies(hidden).map(x => [x.spouse && x.spouse.id, ...x.family.children])].flat().filter(Boolean);
  for (const id of near) for (const kind of ['family', 'descendants', 'narrative', 'timeline', 'wall']) assert.ok(!text(build(kind, id, { excludePrivate: true, type: 'hourglass', gens: 99, up: 99 })).includes(name), kind);
  assert.ok(!text(build('calendar', hidden, { excludePrivate: true, living: false, year: 2027 })).includes(name));
  const kids = TREE.spouseFamilies('I1').flatMap(sf => sf.family.children).filter(id => TREE.isLiving(id));
  assert.ok(kids.length);
  for (const kind of ['family', 'descendants', 'narrative', 'timeline', 'wall']) {
    const [all, less] = [false, true].map(hideLiving => text(build(kind, 'I1', { hideLiving, type: 'descendants' })));
    assert.ok(all.includes(TREE.displayName(kids[0])) && !less.includes(TREE.displayName(kids[0])) && !less.includes('1962'), kind);
  }
});

test('charts: nobody overlaps, everything fits, and the sheets show all of it', () => {
  const inside = (b, w, h) => b[0] >= -0.5 && b[1] >= -0.5 && b[2] <= w + 0.5 && b[3] <= h + 0.5;
  for (const [type, pid] of [['ancestors', 'I1'], ['descendants', 'I60'], ['hourglass', 'I57'], ['bowtie', 'I1'], ['descendants', tagged('married five times')], ['descendants', tagged('14 children, twins and triplets')]]) for (const across of [true, false]) {
    const o = { type, across, up: 99, gens: 99, detail: 'full' }, one = build('wall', pid, Object.assign({ fit: 'single' }, o)), [chart] = one.blocks, boxes = chart.shapes.filter(s => s.k === 'rect'), what = `${type} of ${pid}, ${across}`;
    for (let i = 0; i < boxes.length; i++) for (let j = 0; j < i; j++) { const a = boxes[i], b = boxes[j]; assert.ok(a.x + a.w <= b.x + 0.01 || b.x + b.w <= a.x + 0.01 || a.y + a.h <= b.y + 0.01 || b.y + b.h <= a.y + 0.01, what); }
    for (const s of chart.shapes) assert.ok(inside(Charts.boxOf(s), chart.w, chart.h), what);
    assert.deepStrictEqual([one.pages, one.page.paper[0] >= chart.w + 28], [1, true]);
    const many = build('wall', pid, Object.assign({ fit: 'sheets' }, o)), parts = many.blocks.filter(b => b.k === 'chart').map(b => b.part);
    assert.strictEqual(parts.length, many.pages);
    for (const s of boxes) {
      assert.ok(parts.some(([x, y, w, h]) => s.x + s.w > x && s.x < x + w && s.y + s.h > y && s.y < y + h), what);
      // Every corner of every box is on a sheet
      for (const [cx, cy] of [[s.x, s.y], [s.x + s.w, s.y + s.h]]) assert.ok(parts.some(([x, y, w, h]) => cx >= x && cx <= x + w && cy >= y && cy <= y + h), what);
    }
  }
  const { pw, ph } = pageSize({ paper: 'A4', landscape: false });
  for (const angle of [180, 270, 360]) {
    const doc = build('wall', 'I1', { type: 'fan', up: 9, angle, turn: 'portrait' }), [c] = doc.blocks, [x, y, w, h] = c.part;
    assert.ok(Math.abs(w * c.scale - pw) < 0.01 && h * c.scale <= ph);
    for (const s of c.shapes) { const b = Charts.boxOf(s); assert.ok(b[0] >= x - 0.5 && b[1] >= y - 0.5 && b[2] <= x + w + 0.5 && b[3] <= y + h + 0.5, 'fan of ' + angle); }
  }
  // A line of twelve generations: a fan stops at ten, and says so
  const { t, last } = small((x, person) => { let last = person('P1', 'M'); const first = last; for (let i = 2; i <= 12; i++) { const up = person('P' + i, 'M'); x.addChild(x.addFamily(up, null), last); last = up; } return { last: first }; });
  assert.deepStrictEqual([build('wall', last, { type: 'fan', up: 99 }, t).info, build('wall', last, { type: 'ancestors', up: 99 }, t).info].map(x => [parseInt(x, 10), /A fan shows up to 10 generations/.test(x)]), [[10, true], [12, false]]);
  // The size said in the person's own units
  assert.match(Kinds.build(TREE, 'wall', 'I1', { fit: 'single' }, { units: 'in' }).info, /One page, [\d.]+ × [\d.]+ in$/);
});

test('pedigree chart: further pages for further generations', () => {
  const doc = build('pedigree', 'I1', { gens: 9 }), charts = doc.blocks.filter(b => b.k === 'chart'), words = charts.map(c => c.shapes.filter(s => s.k === 'text').map(s => s.text));
  assert.ok(charts.length > 1);
  words.forEach((w, i) => { if (i) assert.ok(w.some(x => new RegExp(`^No\\. 1 on this chart is no\\. \\d+ on chart \\d+$`).test(x)) && words.some((other, j) => j < i && other.includes('Chart ' + (i + 1))), 'chart ' + (i + 1)); });
  const numbers = doc.sheets[0].rows.map(r => r[0]);
  assert.deepStrictEqual(numbers.slice(0, 3), [1, 2, 3]);
  assert.strictEqual(new Set(numbers).size, numbers.length);
  assert.strictEqual(build('pedigree', 'I1', { gens: 4 }).blocks.length, 1);
});

test('files: Word, Excel and EPUB are sound, and say what the report says', async () => {
  const odd = tagged('emoji and HTML in text');
  for (const [kind, pid, o] of [['family', tagged('family with every family event'), { notes: true }], ['pedigree', 'I1', { gens: 7 }], ['descendants', 'I60', {}], ['narrative', odd, { notes: true }], ['narrative', 'I1', { who: 'ancestors' }], ['timeline', tagged('every event type'), { notes: true }], ['calendar', 'I1', { year: 2027, living: false }]]) {
    const doc = build(kind, pid, o), name = TREE.displayName(kind === 'calendar' ? 'I1' : pid).split(' ')[0];
    for (const f of Writers.FORMATS.filter(x => ['docx', 'xlsx', 'epub'].includes(x.key))) {
      const files = unzip(await f.write(doc, doc.footer)), what = `${f.key} of ${kind}`;
      for (const [part, { text: xml }] of files) if (!/\.css$|^mimetype$/.test(part)) wellFormed(xml, `${what}: ${part}`);
      const main = [...files].filter(([part]) => /document\.xml$|core\.xml$|sheet\d+\.xml$|part\d+\.xhtml$/.test(part)).map(([, x]) => x.text).join('');
      assert.ok(main.includes(name), what);
      if (f.key === 'epub') {
        assert.deepStrictEqual([[...files.keys()][0], files.get('mimetype').method, files.get('mimetype').text], ['mimetype', 0, 'application/epub+zip']);
        const pages = Object.fromEntries([...files].map(([part, x]) => [part.replace('book/', ''), x.text]));
        for (const x of Object.values(pages)) for (const [, to, id] of x.matchAll(/href="(part\d+\.xhtml)(?:#([^"]+))?"/g)) assert.ok(pages[to] && (!id || pages[to].includes(` id="${id}"`)), to + '#' + id);
      } else for (const [part] of files) if (/\.rels$/.test(part)) {
        const base = part.replace(/_rels\/[^/]*$/, '');
        for (const [, to] of files.get(part).text.matchAll(/Target="([^"]+)"/g)) assert.ok(files.has(base + to), what + ': ' + to);
      }
    }
  }
  assert.strictEqual(Writers.crc32(Buffer.from('123456789')), 0xCBF43926);
});

test('files: text that means something in a web page or in Markdown stays text', () => {
  const { t, a } = small((x, person) => ({ a: person('A*n_n <b>#1</b>', 'F', { BIRT: '1900' }, { notes: ['1. first\n<script>alert(1)</script>\n\n- a [link](x) & more'] }) })), doc = build('narrative', a, { who: 'person', notes: true }, t);
  const html = Writers.toHtml(doc, 'A "title" </style><script>'), md = Writers.toMarkdown(doc);
  assert.ok(!/<script/i.test(html) && html.includes('&lt;script&gt;') && !/<\/style>[^]*<\/style>/.test(html));
  assert.ok(md.includes('A\\*n\\_n \\<b\\>\\#1\\</b\\>') && md.includes('1\\. first') && !/[^\\]<script/.test(md), md);
  assert.match(Writers.toMarkdown(build('timeline', 'I1')), /^\| Date \| Age \| Event \| Place \|\n\|( --- \|){4}\n/m);
});

test('the tree a report is made from', () => {
  assert.strictEqual(treeFor(TREE, {}), TREE, 'the tree itself, if nothing is left out');
  const less = treeFor(TREE, { hideLiving: true, excludePrivate: true });
  assert.ok(less !== TREE && !less.person(tagged('private person')));
});

test('bold, italics and lists in notes are kept in every kind of report', async () => {
  const p = TREE.people().find(x => (x.tags || []).includes('Test: notes with bold, italics and a list'));
  const doc = build('narrative', p.id, { notes: true }), html = Writers.toHtml(doc), md = Writers.toMarkdown(doc);
  assert.ok(html.includes('Sailed with his <b>brothers</b>:') && html.includes('• Amos, <i>the eldest</i></p>') && html.includes('He kept a <b>diary</b> &amp; two dogs.'), html);
  assert.ok(md.includes('Sailed with his **brothers**:\n\n  - Amos, *the eldest*\n  - Silas\n\nThey never came back.'), md);
  assert.ok(!md.includes('- •'));
});

test('pedigree chart: a death is never left out for a place, and the last person fits on the page', () => {
  for (const paper of ['A4', 'A3', 'Letter', 'Legal', 'Tabloid']) for (const turn of ['portrait', 'landscape']) for (const perPage of [4, 5]) {
    const what = `${paper} ${turn}, ${perPage} per page`, [chart] = build('pedigree', 'I1', { paper, turn, perPage }).blocks, words = chart.shapes.filter(s => s.k === 'text');
    for (const s of words) assert.ok(Charts.boxOf(s)[3] <= chart.h, what + ': ' + s.text);
    const at = words.findIndex(s => s.text === 'Gilbert Arthur Hartley'), next = words.findIndex((s, i) => i > at && s.bold); // no. 8, who was married
    assert.ok(words.slice(at, next).some(s => /^d\. 1 Oct 1943/.test(s.text)), what);
  }
});

test('pedigree chart: a place does not run into the number of the next chart', () => {
  for (const paper of ['A3', 'A4']) for (const [turn, perPage] of [['portrait', 5], ['landscape', 4]]) for (const { shapes } of build('pedigree', 'I1', { paper, turn, perPage, gens: 9 }).blocks.filter(b => b.k === 'chart')) {
    const words = shapes.filter(s => s.k === 'text' && s.y > 11), ink = (s) => { const b = Charts.boxOf(s); return [b[0], s.y - s.size * 0.74, b[2], s.y + s.size * 0.22]; };
    for (const label of words.filter(s => /^Chart \d/.test(s.text)).map(ink)) for (const s of words.filter(x => /^ {3}/.test(x.text))) {
      const b = ink(s);
      assert.ok(b[2] <= label[0] || b[0] >= label[2] || b[3] <= label[1] || b[1] >= label[3], paper + ' ' + turn + ': ' + s.text);
    }
  }
});

test('box charts: the ancestors of someone who is there twice are shown once', () => {
  // The parents of every couple are the same two couples, twenty generations back
  const { t, first } = small((x, person) => {
    const first = person('First', 'M');
    let kids = [first];
    for (let g = 1; g < 20; g++) {
      const p = [0, 1, 2, 3].map(j => person(`G${g}n${j}`, j % 2 ? 'F' : 'M')), f = [x.addFamily(p[0], p[1]), x.addFamily(p[2], p[3])];
      if (kids.length === 1) { x.addChild(f[0], kids[0]); kids = p.slice(0, 2); } else { [0, 1, 1, 0].slice(0, kids.length).forEach((k, j) => x.addChild(f[k], kids[j])); kids = p; }
    }
    return { first };
  });
  const doc = build('wall', first, { type: 'ancestors', up: 99 }, t), said = doc.blocks[0].shapes.filter(s => s.k === 'text').map(s => s.text);
  assert.ok(doc.blocks[0].shapes.length < 1000 && said.includes('Shown more than once'));
  const people = new Set(said.filter(x => / Example$/.test(x) && !/^Ancestors/.test(x)));
  assert.strictEqual(parseInt(doc.info, 10), people.size, 'each person is counted once');
  assert.ok(people.size > 60);
  // Someone who comes up first at the edge, and again nearer: the nearer one goes on
  const near = small((x, person) => {
    const me = person('Me', 'M'), dad = person('Dad', 'M'), mum = person('Mum', 'F'), gran = person('Gran', 'F'), old = person('Old', 'M'), older = person('Older', 'M');
    x.addChild(x.addFamily(dad, mum), me); x.addChild(x.addFamily(null, gran), dad); x.addChild(x.addFamily(old, null), gran); x.addChild(x.addFamily(old, null), mum); x.addChild(x.addFamily(older, null), old);
    return { me };
  });
  const names = (up) => build('wall', near.me, { type: 'ancestors', up }, near.t).blocks[0].shapes.filter(s => s.k === 'text').map(s => s.text);
  assert.ok(names(4).includes('Older Example'));
  assert.strictEqual(names(99).filter(x => x === 'Older Example').length, 1);
});

test('fan charts: names, dates and places stay inside their piece', () => {
  for (const angle of [180, 360]) {
    const { shapes } = build('wall', 'I1', { type: 'fan', up: 8, angle, detail: 'full', fit: 'single' }).blocks[0], middle = shapes.filter(s => s.k === 'path').pop().box, cx = (middle[0] + middle[2]) / 2, cy = (middle[1] + middle[3]) / 2;
    let piece = null, looked = 0;
    for (const s of shapes) {
      if (s.k === 'path') { const m = /^M(\S+) (\S+?)A\S+ \S+ 0 \d 1 (\S+) (\S+?)L/.exec(s.d); piece = m && [Math.atan2(m[2] - cy, m[1] - cx), Math.atan2(m[4] - cy, m[3] - cx)]; continue; }
      if (!piece || !s.turn) continue;
      const wide = (piece[1] - piece[0] + 2 * Math.PI) % (2 * Math.PI), half = Charts.widthOf(s.text, s.size, s.bold) / 2, a = s.turn * Math.PI / 180;
      if (wide > Math.PI / 7) continue; // the outer rings
      for (const [u, v] of [[-half, 0], [half, 0], [-half, -s.size * 0.7], [half, -s.size * 0.7]]) {
        const x = s.x + u * Math.cos(a) - v * Math.sin(a) - cx, y = s.y + u * Math.sin(a) + v * Math.cos(a) - cy, off = Math.atan2(y, x) - piece[0] - wide / 2;
        assert.ok((Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) - wide / 2) * Math.hypot(x, y) < 0.3, `${angle}: ${s.text}`);
      }
      looked++;
    }
    assert.ok(looked > 50);
  }
});

test('Excel: names of sheets that Excel accepts, and the sources and notes asked for', async () => {
  const { t, a } = small((x) => ({ a: x.addPerson({ sex: 'M', names: [{ type: 'birth', given: 'Christopher J', surname: 'O\'Neil', prefix: '', suffix: '' }] }) }));
  const names = [...unzip(await Writers.toXlsx(build('narrative', a, {}, t))).get('xl/workbook.xml').text.matchAll(/<sheet name="([^"]*)"/g)].map(m => m[1]);
  assert.deepStrictEqual(names, ['Descendants of Christopher J O']);
  const by = (name) => TREE.people().find(p => TREE.displayName(p) === name).id, all = async (doc) => [...unzip(await Writers.toXlsx(doc))].filter(([part]) => /sheet\d/.test(part)).map(([, x]) => x.text).join('\n');
  for (const kind of ['timeline', 'descendants']) {
    const doc = build(kind, by('Beatrice Nora Underhay')), [main, list] = doc.sheets;
    assert.strictEqual(list.name, 'Sources');
    assert.match(await all(doc), /Parish Register of Elmsworth/);
    assert.deepStrictEqual([main.cols[main.cols.length - 1].title, main.rows.every(r => r.length === main.cols.length)], ['Sources', true]);
    assert.ok(main.rows.some(r => r[r.length - 1] === '1'), 'the number of a source is beside what it is for');
    const none = build(kind, by('Beatrice Nora Underhay'), { sources: false }).sheets;
    assert.deepStrictEqual([none.length, none[0].rows.every(r => r.length === none[0].cols.length && r.length === main.cols.length - 1)], [1, true]);
  }
  const every = tagged('every event type');
  assert.match(await all(build('timeline', every, { notes: true })), /Rained all day/);
  assert.doesNotMatch(await all(build('timeline', every)), /Rained all day/);
});

test('Word: large paper is made to fit, busy weeks take room from the others, and each link has its own name', async () => {
  const xml = async (doc) => unzip(await Writers.toDocx(doc, '')).get('word/document.xml').text, sizes = async (paper) => /<w:pgSz w:w="(\d+)" w:h="(\d+)"/.exec(await xml(build('calendar', 'I1', { paper, year: 2027 }))).slice(1).map(Number);
  assert.deepStrictEqual(await sizes('A4'), [16838, 11906]);
  for (const paper of ['A2', 'A1', 'A0']) { const [w, h] = await sizes(paper); assert.ok(w === 31680 && Math.abs(w / h - Math.SQRT2) < 0.01, paper + ' ' + w + ' ' + h); }
  const { t, a } = small((x, person) => { let last = null, a = null; for (let i = 0; i < 24; i++) { const p = person('P' + i, 'M'); if (last) x.addChild(x.addFamily(last, null), p); else a = p; last = p; } return { a }; });
  const marks = [...(await xml(build('descendants', a, { gens: 99 }, t))).matchAll(/w:name="([^"]+)"/g)].map(m => m[1]);
  assert.deepStrictEqual([marks.length, new Set(marks).size], [24, 24]);
  const busy = small((x, person) => { let a; for (let i = 0; i < 14; i++) a = person('Bartholomew Maximilian' + i, 'M', { BIRT: '12 JAN 1990' }); return { a }; });
  const weeks = async (living) => [...(await xml(build('calendar', busy.a, { year: 2027, living }, busy.t))).split('<w:tbl>')[1].matchAll(/<w:trHeight w:val="(\d+)"/g)].map(m => +m[1]), high = await weeks(true);
  assert.ok(high[2] > high[0] * 1.5 && new Set(high.filter((_, i) => i !== 2)).size === 1, String(high));
  assert.ok(high.reduce((x, y) => x + y) <= (pageSize({ paper: 'A4', landscape: true }).ph - 24) / 25.4 * 1440, String(high));
});

test('narrative report: the age of a baby with only years recorded', () => {
  const { t, a, b } = small((x, person) => ({ a: person('Ann', 'F', { BIRT: '1850', DEAT: '1850' }), b: person('Bea', 'F', { BIRT: '1840', DEAT: '1850' }) }));
  assert.match(text(build('narrative', a, {}, t)), /died in 1850, aged under 1\./);
  assert.match(text(build('narrative', b, {}, t)), /died in 1850, aged about 10\./);
});

test('timeline: the birth of a stepchild is not that of a son or daughter', () => {
  const { t, a } = small((x, person) => {
    const a = person('Adam', 'M', { BIRT: '1900', DEAT: '1980' }), b = person('Eve', 'F'), c = person('Cid', 'M', { BIRT: '1925' }), s = person('Stella', 'F', { BIRT: '1920' }), d = person('Dora', 'F', { BIRT: '1930' }), both = person('Both', 'M', { BIRT: '1932' });
    const f = x.addFamily(a, b), alone = x.addFamily(a, null);
    x.addChild(f, c); x.addChild(f, s, 'step'); x.addChild(f, d, 'adopted'); x.addChild(f, both, 'step'); x.addChild(alone, both);
    return { a };
  }), all = text(build('timeline', a, {}, t));
  for (const [name, there] of [['son, Cid', true], ['daughter, Stella', false], ['daughter, Dora', true], ['son, Both', true]]) assert.strictEqual(all.includes('Birth of ' + name), there, name);
});

test('a divorce that is not confirmed is not said to have happened', () => {
  const made = (events) => small((x, person) => { const a = person('Adam', 'M', { BIRT: '1 MAY 1950' }), b = person('Eve', 'F', { BIRT: '6 MAR 1952' }); x.updateFamily(x.addFamily(a, b), { events: [{ type: 'MARR', date: '7 JUL 1975' }, ...events] }); return { a }; });
  const rumour = { type: 'DIV', unsure: true, note: 'Rumoured' }, says = ({ t, a }) => [/divorced/.test(text(build('descendants', a, {}, t))), build('calendar', a, { year: 2027 }, t).info.split(', ')[1]];
  assert.deepStrictEqual(says(made([rumour])), [false, '1 anniversary']);
  assert.deepStrictEqual(says(made([rumour, { type: 'DIV', date: '1990' }])), [true, '0 anniversaries'], 'one confirmed after one that is not');
});

test('leaving out what is private: a private death does not make someone living, and nothing is said of a couple', () => {
  const { t, a } = small((x, person) => { const a = person('Zed', 'M', { BIRT: '5 MAR 1950', DEAT: '1 JAN 2010' }); x.updatePerson(a, { events: x.person(a).events.map(e => (e.type === 'DEAT' ? { ...e, private: true } : e)) }); person('Liv', 'F', { BIRT: '6 MAR 1950' }); return { a }; });
  for (const excludePrivate of [false, true]) {
    const said = text(build('calendar', a, { year: 2027, excludePrivate }, t));
    assert.deepStrictEqual([said.includes('Zed'), said.includes('Liv')], [false, true]);
  }
  const doc = build('timeline', a, { excludePrivate: true }, t), bar = doc.blocks[0].shapes.find(s => s.k === 'rect');
  assert.ok(bar.w < 1 && !bar.dash, 'no life up to this year, and no sign of the death either');
  assert.doesNotMatch(text(doc), /2010|deceased/);
  const pair = small((x, person) => { const a = person('Adam', 'M'), b = person('Eve', 'F', {}, { private: true }), f = x.addFamily(a, b); x.addChild(f, person('Cid', 'M')); x.updateFamily(f, { notMarried: true }); return { a }; });
  assert.match(text(build('family', pair.a, { excludePrivate: false }, pair.t)), /Not married/);
  assert.doesNotMatch(text(build('family', pair.a, {}, pair.t)), /Not married|Eve/, 'left out unless asked for');
  assert.doesNotMatch(text(build('family', pair.a, { excludePrivate: true }, pair.t)), /Not married|Eve/);
});

test('calendar: the weeks of a month share one page', () => {
  const html = Writers.toHtml(build('calendar', 'I1', { year: 2027 })), [, high] = /<table class="calendar" style="height:([\d.]+)mm">/.exec(html);
  assert.ok(high < pageSize({ paper: 'A4', landscape: true }).ph - 12);
  assert.ok(/<tr style="height:16\.67%">/.test(html) && !/<tr style="height:[\d.]+mm/.test(html));
});

test('descendants who can be reached by lines of different lengths are listed where they are nearest', () => {
  // Ann had Bob and Cat. Bob's daughter Dot married Ann's son Abe: their children are grandchildren of Ann by Abe, and great-grandchildren by Dot
  const { t, a } = small((x, person) => {
    const ann = person('Ann', 'F', { BIRT: '1900' }), bob = person('Bob', 'M', { BIRT: '1920' }), abe = person('Abe', 'M', { BIRT: '1940' }), dot = person('Dot', 'F', { BIRT: '1942' }), eli = person('Eli', 'M', { BIRT: '1965' }), fay = person('Fay', 'F', { BIRT: '1990' });
    const f1 = x.addFamily(null, ann); x.addChild(f1, bob); x.addChild(f1, abe);
    const f2 = x.addFamily(bob, null); x.addChild(f2, dot);
    const f3 = x.addFamily(abe, dot); x.addChild(f3, eli);
    const f4 = x.addFamily(eli, null); x.addChild(f4, fay);
    return { a: ann };
  });
  // Four generations: Fay is the daughter of a grandson
  for (const spouses of [true, false]) {
    const doc = build('descendants', a, { gens: 4, spouses }, t), lines = wordsOf(doc);
    assert.ok(lines.some(x => /^1\.2\.1\.1 Fay Example/.test(x)), lines.join('\n'));
    assert.strictEqual(lines.filter(x => /Eli Example/.test(x) && /see 1\.2\.1/.test(x)).length, 1, lines.join('\n'));
    assert.match(doc.info, /^6 people, 4 generations/);
    assert.match(Writers.toHtml(doc), /href="#d1\.2\.1"[^]*id="d1\.2\.1"|id="d1\.2\.1"[^]*href="#d1\.2\.1"/, 'the link goes to where they are');
  }
  for (const type of ['descendants', 'hourglass']) assert.match(text(build('wall', a, { type, gens: 4 }, t)), /Fay/, type);
});

test('narrative report: someone whose death is private and left out is still written about in the past', () => {
  const { t, a } = small((x, person) => {
    const mum = person('Mum', 'F'), a = person('Zed', 'F', { BIRT: '5 MAR 1950', DEAT: '1 JAN 2010' });
    x.addChild(x.addFamily(null, mum), a);
    x.updatePerson(a, { events: x.person(a).events.map(e => (e.type === 'DEAT' ? { ...e, private: true } : e)) });
    return { a };
  });
  const said = text(build('narrative', a, { who: 'person', excludePrivate: true }, t));
  assert.match(said, /was the daughter of/);
  assert.doesNotMatch(said, /is the daughter of|2010/);
});
