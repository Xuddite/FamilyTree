/* A tree and its files in one .gdz file (src/gedzip.js), without starting the program. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { plan, pack, unpack, openZip, writeZip, changeFiles, safeName } = require('../src/gedzip.js');

const folder = (t) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ft-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); return dir; };
const put = (dir, name, data) => { const f = path.join(dir, name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); return f; };
const ged = (files) => '\uFEFF' + ['0 HEAD', '1 GEDC', '2 VERS 7.0', '0 @I1@ INDI', '1 NAME Ann /Example/', '1 NOTE x', '2 CONT 1 FILE media/a.jpg',
  ...files.flatMap((f, i) => [`0 @M${i + 1}@ OBJE`, `1 FILE ${f}`, '2 FORM image/jpeg']), '0 TRLR'].join('\r\n') + '\r\n';
const filesIn = (text) => [...text.matchAll(/^1 FILE (.*?)\r?$/gm)].map(m => m[1]);
const allFiles = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => path.relative(dir, path.join(e.parentPath, e.name)).replace(/\\/g, '/')).sort();
const url = (f) => 'file:///' + encodeURI(f.replace(/\\/g, '/'));

test('a tree and its files come back the same', async (t) => {
  const dir = folder(t), old = new Date(2001, 4, 6, 7, 8, 10), text1 = 'Zoë '.repeat(500000);
  const base = put(dir, 'tree/Example.ged', ''), far = put(dir, 'far/a.jpg', 'another picture');
  const a = put(dir, 'tree/media/a.jpg', 'a picture');
  put(dir, 'tree/media/50% é.txt', text1);
  put(dir, 'tree/scans/empty.pdf', '');
  fs.utimesSync(a, old, old);
  const text = ged(['media/a.jpg', 'media/50%25%20%C3%A9.txt', 'scans/empty.pdf', url(far), 'media/A.JPG', 'media/gone.jpg', 'https://example.com/x.jpg', 'data:image/png;base64,AAAA']);
  const p = plan(text, base);
  assert.deepStrictEqual(p.files.map(f => f.name), ['media/a.jpg', 'media/50% é.txt', 'scans/empty.pdf', 'media/a (2).jpg']); // the same file twice goes in once
  assert.deepStrictEqual(p.missing, ['media\\gone.jpg']);
  assert.ok(p.text.includes('2 CONT 1 FILE media/a.jpg'));

  const file = path.join(dir, 'x.gdz');
  let seen = 0;
  await pack(file, p, { onBytes: (n) => { seen = n; } });
  assert.strictEqual(seen, p.bytes);
  assert.ok(fs.statSync(file).size < 100000, 'words are compressed');
  const zip = await openZip(file);
  assert.deepStrictEqual([...zip.entries.keys()], ['gedcom.ged', ...p.files.map(f => f.name)]);
  await zip.close();

  const to = path.join(dir, 'back'), r = await unpack(file, to, 'Example');
  assert.deepStrictEqual([r.path, r.files, r.missing], [path.join(to, 'Example.ged'), 4, ['media\\gone.jpg']]);
  assert.deepStrictEqual(allFiles(to), ['Example.ged', 'media/50% é.txt', 'media/a (2).jpg', 'media/a.jpg', 'scans/empty.pdf']);
  assert.strictEqual(fs.readFileSync(path.join(to, 'media/50% é.txt'), 'utf8'), text1);
  assert.strictEqual(fs.readFileSync(path.join(to, 'media/a (2).jpg'), 'utf8'), 'another picture');
  assert.strictEqual(fs.statSync(path.join(to, 'media/a.jpg')).mtime.getTime(), old.getTime());
  const back = fs.readFileSync(r.path, 'utf8');
  assert.deepStrictEqual(filesIn(back), ['media/a.jpg', 'media/50%25%20%C3%A9.txt', 'scans/empty.pdf', 'media/a%20(2).jpg', 'media/a.jpg', 'media/gone.jpg', 'https://example.com/x.jpg', 'data:image/png;base64,AAAA']);
  await assert.rejects(unpack(file, to, 'Example'), /EEXIST|exist/); // never into a folder that is there
  assert.strictEqual(allFiles(to).length, 5);
});

test('files that can\'t be shown, or are elsewhere, are not packed', (t) => {
  const dir = folder(t), base = put(dir, 'tree/x.ged', '');
  put(dir, 'tree/run.exe', 'x');
  put(dir, 'secret.txt', 'x');
  const p = plan(ged(['run.exe', '../secret.txt', 'file://server/share/a.jpg', 'media/%E0%A4%A.jpg']), base);
  assert.deepStrictEqual([p.files, p.missing.length], [[], 4]);
  assert.deepStrictEqual(plan(ged(['media/a.jpg']), null).missing, ['media\\a.jpg']); // not saved yet
});

test('a file from another program can only make files inside the new folder', async (t) => {
  const dir = folder(t), file = path.join(dir, 'x.gdz'), time = new Date();
  const e = (name, data) => ({ name, time, data: Buffer.from(data) });
  await writeZip(file, [e('photos/what?.jpg', '1'), e('photos/what*.jpg', '2'), e('CON.jpg', '3'), e('../out.jpg', '4'), e('run.exe', '5'), e('extra.jpg', '6'),
    e('gedcom.ged', ged(['photos/what%3F.jpg', 'photos/what*.jpg', 'CON.jpg', '../out.jpg', 'run.exe', 'C:/x.jpg']))]);
  const to = path.join(dir, 'to'), r = await unpack(file, to, 'x');
  assert.deepStrictEqual(allFiles(to), ['_CON.jpg', 'out.jpg', 'photos/what_ (2).jpg', 'photos/what_.jpg', 'x.ged']);
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['to', 'x.gdz']);
  assert.deepStrictEqual(filesIn(fs.readFileSync(r.path, 'utf8')).slice(0, 4), ['photos/what_.jpg', 'photos/what_%20(2).jpg', '_CON.jpg', 'out.jpg']);
  assert.strictEqual(r.missing.length, 2);
  assert.deepStrictEqual(['a/../../b', 'C:\\x\\y.jpg', 'a./b ', '..', 'x/nul'].map(safeName), ['a/b', 'C_/x/y.jpg', 'a/b', '_', 'x/_nul']);
});

test('a damaged backup is refused, and nothing is left behind', async (t) => {
  const dir = folder(t), base = put(dir, 'x.ged', ''), file = path.join(dir, 'x.gdz'), to = path.join(dir, 'to');
  put(dir, 'media/a.jpg', Buffer.alloc(5000, 7));
  await pack(file, plan(ged(['media/a.jpg']), base));
  const good = fs.readFileSync(file), at = good.indexOf(Buffer.alloc(100, 7));
  const bad = [good.subarray(0, 300), good.subarray(0, good.length - 30), Buffer.alloc(0), Buffer.from('not a zip file'), Buffer.concat([good.subarray(0, at), Buffer.from('X'), good.subarray(at + 1)])];
  for (const b of bad) {
    fs.writeFileSync(file, b);
    await assert.rejects(unpack(file, to, 'x'), /damaged or incomplete/);
    assert.ok(!fs.existsSync(to));
  }
  await writeZip(file, [{ name: 'other.txt', time: new Date(), data: Buffer.from('x') }]);
  await assert.rejects(unpack(file, to, 'x'), /No family tree/);
});

test('stopping part way leaves the file that was there', async (t) => {
  const dir = folder(t), base = put(dir, 'x.ged', ''), file = put(dir, 'x.gdz', 'an earlier one');
  put(dir, 'media/a.jpg', 'x');
  put(dir, 'media/b.wav', Buffer.alloc(3e6, 1));
  for (const f of ['media/a.jpg', 'media/b.wav']) await assert.rejects(pack(file, plan(ged([f]), base), { cancelled: () => true }), (e) => e.cancelled);
  fs.unlinkSync(path.join(dir, 'media/a.jpg'));
  const p = plan(ged(['media/b.wav']), base);
  fs.unlinkSync(path.join(dir, 'media/b.wav')); // gone since it was looked at
  await assert.rejects(pack(file, p));
  assert.deepStrictEqual([fs.readFileSync(file, 'utf8'), fs.readdirSync(dir).sort()], ['an earlier one', ['media', 'x.gdz', 'x.ged']]);
});

test('more files than an ordinary zip file can hold', async (t) => {
  const dir = folder(t), file = path.join(dir, 'x.zip'), time = new Date(), n = 66000;
  await writeZip(file, Array.from({ length: n }, (x, i) => ({ name: `media/${i}.jpg`, time, data: Buffer.from(String(i)) })));
  const zip = await openZip(file);
  try {
    assert.strictEqual(zip.entries.size, n);
    const got = [];
    for await (const b of zip.pieces(zip.entries.get('media/65999.jpg'))) got.push(b);
    assert.strictEqual(Buffer.concat(got).toString(), '65999');
  } finally { await zip.close(); }
});

test('only the FILE lines of files are changed', () => {
  const text = '0 HEAD\n1 FILE a\n0 @M1@ OBJE\n1 FILE @@b\n1 FILE c\n2 FILE d\n0 @I1@ INDI\n1 FILE e\n0 TRLR\n', seen = [];
  assert.strictEqual(changeFiles(text, (f) => { seen.push(f); return f === 'c' ? '@x' : null; }), text.replace('1 FILE c', '1 FILE @@x'));
  assert.deepStrictEqual(seen, ['@b', 'c']);
});

test('files that aren\'t in the folder of the tree are named', (t) => {
  const dir = folder(t), base = put(dir, 'tree/x.ged', ''), near = put(dir, 'tree/media/a.jpg', 'x'), odd = put(dir, 'tree/..b.jpg', 'x'), far = put(dir, 'tree 2/c.jpg', 'x');
  const url = (f) => 'file:///' + encodeURI(f.replace(/\\/g, '/')), text = ged(['media/a.jpg', url(near), url(odd), url(far)]);
  assert.deepStrictEqual([plan(text, base).files.length, plan(text, base).outside], [3, [far]]);
  assert.deepStrictEqual(plan(ged(['media/a.jpg', url(near)]), base).outside, []);
  assert.deepStrictEqual(plan(ged([url(near)]), null).outside, [near], 'a tree that isn\'t saved has no folder');
});
