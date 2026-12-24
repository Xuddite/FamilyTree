/* Bold, italics and lists in notes: reading and writing the HTML, and keeping it in the tree file. Run with: node --test test/ */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const R = require('../src/js/richtext.js');
const { Tree } = require('../src/js/model.js');
const { exportGedcom7, readTreeFile } = require('../src/js/gedcom7.js');
const Merge = require('../src/js/merge.js');
const { exportGedcom } = require('../src/js/gedcom-export.js');

const text = (html) => R.toText(R.fromHtml(html));
const line = (t, more, list) => ({ list: list || '', runs: t ? [Object.assign({ t }, more)] : [] });

test('formatted notes: HTML is read as lines, and plain text is made from them', () => {
  assert.deepStrictEqual(R.fromHtml('<p>One <b>two</b> <em>three</em></p>'), [{ list: '', runs: [{ t: 'One ' }, { t: 'two', b: true }, { t: ' ' }, { t: 'three', i: true }] }]);
  assert.strictEqual(text('<p>a<br>b</p><p>c</p><ul><li>d</li><li>e<br></li></ul><ol><li>f<li>g</ol>h'), 'a\nb\n\nc\n• d\n• e\n1. f\n2. g\nh');
  assert.strictEqual(text('<h2>Life</h2>\n  <div>one\n two</div><div><br></div><div>three</div>'), 'Life\n\none two\n\nthree');
  assert.strictEqual(text('<p>a</p>\n<p>&nbsp;</p>\n<p>b</p>'), 'a\n\nb');
  assert.strictEqual(text('caf&eacute; &amp; &lt;b&gt; &#8220;x&#x201D; &nosuch; &quot;'), 'café & <b> “x” &nosuch; "');
  assert.strictEqual(text('<table><tr><td>a</td><td>b</td></tr><tr><td>c</td></tr></table>'), 'a b\nc');
  assert.strictEqual(text('<ul><li>a<ul><li>b</li></ul></li><li><p>c</p></li></ul>'), '• a\n• b\n• c');
  assert.deepStrictEqual(R.fromHtml('<b style="font-weight:normal">a<span style="font-style: italic; font-weight:700">b</span></b>'), [{ list: '', runs: [{ t: 'a' }, { t: 'b', b: true, i: true }] }]);
  assert.deepStrictEqual(R.fromHtml(''), []);
});

test('formatted notes: nothing in the HTML can run or be loaded', () => {
  const bad = '<script>alert(1)</script><img src=x onerror="alert(1)"><a href="javascript:x">link</a><style>p{}</style><!-- c --><svg><script>x</script></svg><p onclick="a>b">ok</p><b';
  assert.strictEqual(text(bad), 'link\n\nok\n\n<b');
  assert.strictEqual(R.toHtml(R.fromHtml(bad)), '<p>link</p><p>ok</p><p>&lt;b</p>');
  assert.strictEqual(R.toHtml(R.fromText('<img src=x> & "y"')), '<p>&lt;img src=x&gt; &amp; "y"</p>');
  const started = Date.now();
  R.fromHtml('<a '.repeat(3000)); R.fromHtml('<'.repeat(50000)); R.fromHtml('<b>'.repeat(3000) + 'x');
  assert.ok(Date.now() - started < 3000, 'a damaged one is not slow');
});

test('formatted notes: any lines come back the same from their HTML, and from the box they are typed in', () => {
  let seed = 7;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n; };
  const words = ['a', ' ', '  ', 'b c', '<', '&amp;', 'é', '1. ', '• ', '-', '😀', '\'"'];
  for (let n = 0; n < 3000; n++) {
    const lines = R.tidy(Array.from({ length: 1 + rnd(6) }, () => ({ list: ['', '', '', 'ul', 'ol'][rnd(5)],
      runs: Array.from({ length: rnd(4) }, () => Object.assign({ t: words[rnd(words.length)] }, ...R.FORMATS.filter(() => !rnd(5)).map(k => ({ [k]: true })))) })));
    assert.deepStrictEqual(R.fromHtml(R.toHtml(lines)), lines, R.toHtml(lines));
    assert.deepStrictEqual(R.fromHtml(R.toEditor(lines), true), lines, R.toEditor(lines));
    assert.deepStrictEqual(R.tidy(lines), lines);
    assert.ok(R.isPlain(lines) ? R.toText(R.fromText(R.toText(lines))) === R.toText(lines) : true);
    assert.ok(!/&(?!amp;|lt;|gt;)|\n/.test(R.toHtml(lines)), 'only what GEDCOM 7 allows');
  }
});

test('formatted notes: what a program without lists shows still has an item on each line', () => {
  const lines = [line('Children:'), line('Ann', null, 'ul'), line('Tom', { b: true }, 'ul')];
  const simple = R.toHtml(lines).replace(/\s+/g, ' ').replace(/<\/?p[^>]*>|<br[^>]*>/gi, '\n').replace(/<[^>]*>/g, ''); // the steps in the GEDCOM 7 description
  assert.deepStrictEqual(simple.split('\n').filter(Boolean), ['Children:', 'Ann', 'Tom']);
  assert.ok(R.sameWords('• Ann\n• Tom', 'Ann Tom') && R.sameWords('1. a\n2) b', '- a\n* b') && !R.sameWords('Ann', 'Tom'));
  assert.deepStrictEqual(R.inline(lines, ' ').map(r => r.t).join(''), 'Children: • Ann • Tom');
});

const TEXT = fs.readFileSync(path.join(__dirname, 'test-tree.ged'), 'utf8');
const open = (t) => new Tree(readTreeFile(t).data);
const looks = (lines) => lines && lines.map(l => (l.list ? l.list + ':' : '') + l.runs.map(r => (r.b ? '*' : '') + (r.i ? '_' : '') + r.t).join('|'));

test('formatted notes: from a file and back, and plain text for everything else', () => {
  const t = open(TEXT), p = t.people().find(x => (x.tags || []).includes('Test: notes with bold, italics and a list')), [ours, theirs] = p.notes.slice(-2);
  assert.strictEqual(ours, 'Sailed with his brothers:\n• Amos, the eldest\n• Silas\n\nThey never came back.');
  assert.deepStrictEqual(looks(t.noteLines(ours)), ['Sailed with his |*brothers|:', 'ul:Amos, |_the eldest', 'ul:Silas', '', 'They never came back.']);
  assert.strictEqual(theirs, 'From another program\n\nHe kept a diary & two dogs.', 'HTML from another program is read as text');
  assert.deepStrictEqual(looks(t.noteLines(theirs)), ['*From another program', '', 'He kept a |*diary| & two dogs.']);
  assert.strictEqual(t.noteLines(p.notes[0]), null);
  const text = exportGedcom7(t), back = open(text);
  assert.deepStrictEqual(back.snapshot().people[p.id], t.snapshot().people[p.id]);
  assert.deepStrictEqual(back.meta.noteDetails, t.meta.noteDetails);
  assert.strictEqual(exportGedcom7(back).replace(/\r\n[12] (DATE|TIME) .*/g, ''), text.replace(/\r\n[12] (DATE|TIME) .*/g, ''));
  assert.ok(text.includes('\r\n2 TRAN <h3>From another program</h3><p>He kept a <strong>diary</strong> &amp; two dogs.</p>\r\n3 MIME text/html\r\n'), 'its own HTML is kept');
  for (const simplified of [true, false]) assert.ok(!/<\/(b|p|ul|strong)>|text\/html/.test(exportGedcom(t, { simplified })), 'older files have only the text');
});

test('formatted notes: typed, changed, undone, and made plain again', () => {
  const t = new Tree(), bold = (s) => R.toHtml([line(s, { b: true })]);
  const id = t.addPerson({ notes: ['Tall'], events: [{ type: 'BIRT', note: '@home' }], noteFormats: { Tall: bold('Tall'), '@home': bold('@home') } });
  assert.ok(!('noteFormats' in t.person(id)));
  const again = open(exportGedcom7(t));
  for (const x of [t, again]) assert.deepStrictEqual([looks(x.noteLines('Tall')), looks(x.noteLines('@home')), x.person(id).events[0].note], [['*Tall'], ['*@home'], '@home']);
  t.updatePerson(id, { notes: ['Tall'], noteFormats: { Tall: '' } });
  assert.strictEqual(t.noteLines('Tall'), null);
  t.undo();
  assert.deepStrictEqual(looks(t.noteLines('Tall')), ['*Tall']);
  t.updatePerson(id, { events: [], noteFormats: { Tall: '', '@home': '' } });
  assert.ok(!t.meta.noteDetails);
  const s = t.addSource({ title: 'Book', notes: ['Good'], noteFormats: { Good: bold('Good') } });
  assert.deepStrictEqual([looks(t.noteLines('Good')), 'noteFormats' in t.source(s)], [['*Good'], false]);
});

test('formatted notes: a note\'s language and source stay, and a translation is not taken for its formatting', () => {
  const file = (...note) => ['0 HEAD', '1 GEDC', '2 VERS 7.0', '0 @I1@ INDI', '1 NAME Ann /Example/', ...note, '0 @S1@ SOUR', '1 TITL Book', '0 TRLR'].join('\n');
  const t = open(file('1 NOTE Hello', '2 LANG en', '2 TRAN <p><b>Bonjour</b></p>', '3 MIME text/html', '3 LANG fr', '2 SOUR @S1@'));
  assert.strictEqual(t.noteLines('Hello'), null);
  t.setNoteFormats({ Hello: '<p><b>Hello</b></p>' });
  const text = exportGedcom7(t).replace(/\r\n/g, '\n');
  for (const l of ['1 NOTE Hello\n2 LANG en\n', '2 TRAN <p><b>Bonjour</b></p>\n3 MIME text/html\n3 LANG fr\n', '2 SOUR @S1@\n', '2 TRAN <p><b>Hello</b></p>\n3 MIME text/html\n']) assert.ok(text.includes(l), l + text);
  assert.deepStrictEqual(looks(open(text).noteLines('Hello')), ['*Hello']);
  t.setNoteFormats({ Hello: '' });
  assert.ok(!exportGedcom7(t).includes('<b>Hello') && exportGedcom7(t).includes('<b>Bonjour'));
  // Two events that are merged keep both notes as they looked
  const both = new Tree(), [a, b] = ['Ann', 'Anne'].map((x, i) => both.addPerson({ names: [{ type: 'birth', given: x, surname: 'Example' }], events: [{ type: 'BIRT', date: '1850', note: 'Note ' + i }], noteFormats: { ['Note ' + i]: `<p>Note <b>${i}</b></p>` } }));
  Merge.people(both, a, b, {});
  const note = both.birth(both.person(a)).note;
  assert.deepStrictEqual([note, looks(both.noteLines(note)), looks(open(exportGedcom7(both)).noteLines(note))], ['Note 0\nNote 1', ['Note |*0', 'Note |*1'], ['Note |*0', 'Note |*1']]);
  both.updatePerson(a, { noteFormats: { [note]: '<p><i>Note 0</i><br>Note 1</p>' } });
  assert.deepStrictEqual(looks(open(exportGedcom7(both)).noteLines(note)), ['_Note 0', 'Note 1']);

  // Another program changed the words and left the HTML behind: the words are right
  const old = open(file('1 NOTE Born in May', '2 TRAN <p>Born in <b>June</b></p>', '3 MIME text/html'));
  assert.deepStrictEqual([old.person('I1').notes, old.noteLines('Born in May')], [['Born in May'], null]);
});

test('formatted notes: the numbers of Windows for curly quotes and dashes', () => {
  assert.strictEqual(text('<p>She didn&#146;t say &#147;yes&#148; &#150; ever&#133; &#x92;tis &#128;5 &#159;</p>'), 'She didn’t say “yes” – ever… ’tis €5 Ÿ');
  assert.strictEqual(text('a&#129;&#141;&#143;&#144;&#157;b&#160;c'), 'ab c'); // these five mean nothing
  // The note itself may have those characters as they were
  assert.ok(R.sameWords('She didn\u0092t', 'She didn’t'));
  assert.ok(!R.sameWords('She didnt', 'She didn’t'));
  const file = ['0 HEAD', '1 GEDC', '2 VERS 7.0', '0 @I1@ INDI', '1 NAME Ann /Example/', '1 NOTE Don\u0092t <', '2 TRAN <p><b>Don&#146;t</b> &lt;</p>', '3 MIME text/html', '0 TRLR'].join('\n');
  const t = new Tree(readTreeFile(file).data);
  assert.deepStrictEqual(R.toText(t.noteLines(t.person('I1').notes[0]) || []), 'Don’t <');
});
