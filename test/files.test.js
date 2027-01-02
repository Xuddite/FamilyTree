/* Reading, saving and backing up files (src/files.js), without starting the program. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { backupFolderFor, bringMedia, copyMedia, decodeText, fileResponse, keepCopy, mergeSettings, photoPath, readSettings, windowPlace, writeChosen, writeDurably } = require('../src/files.js');
const Settings = require('../src/js/settings.js');
const { Tree } = require('../src/js/model.js');
const { readTreeFile } = require('../src/js/gedcom7.js');

const ged = (char, name) => ['0 HEAD', '1 GEDC', '2 VERS 5.5.1', ...(char ? ['1 CHAR ' + char] : []), '0 @I1@ INDI', `1 NAME ${name}`, '0 TRLR'].join('\r\n');
const nameIn = (buf) => { const r = decodeText(buf); return [new Tree(readTreeFile(r.text).data).displayName('I1'), !!r.note]; };

test('accented names are read correctly whatever lettering the file uses', () => {
  const name = 'Zoë /Müller/', text = ged('UNICODE', name);
  assert.deepStrictEqual(nameIn(Buffer.from(ged('UTF-8', name))), ['Zoë Müller', false]);
  assert.deepStrictEqual(nameIn(Buffer.from('\ufeff' + text, 'utf16le')), ['Zoë Müller', false]);
  assert.deepStrictEqual(nameIn(Buffer.from('\ufeff' + text, 'utf16le').swap16()), ['Zoë Müller', false]);
  assert.deepStrictEqual(nameIn(Buffer.from(text, 'utf16le')), ['Zoë Müller', false]);
  assert.deepStrictEqual(nameIn(Buffer.from(ged('ANSI', name), 'latin1')), ['Zoë Müller', true]);
  assert.deepStrictEqual(nameIn(Buffer.from(ged('', 'Zo\xeb /\x8aima/'), 'latin1')), ['Zoë Šima', true]);
  // ANSEL writes the accent before the letter; \xb1 is a letter of its own
  assert.deepStrictEqual(nameIn(Buffer.from(ged('ANSEL', 'Zo\xe8e /M\xe8u\xb1ler/'), 'latin1')), ['Zoë Müłler', true]);
});

test('a stray letter in a UTF-8 file does not spoil the good ones', () => {
  const b = Buffer.concat([Buffer.from(ged('UTF-8', 'Zoë /M').replace(/\r\n0 TRLR$/, '')), Buffer.from([0xFC]), Buffer.from('ller/\r\n0 TRLR')]);
  assert.deepStrictEqual(nameIn(b), ['Zoë Müller', true]);
});

test('trees with similar names keep their own backups', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ft-')), backups = path.join(dir, 'b');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(backups);
  const others = ['Example family 2001-01-01 100000.ged', 'Example 2001-01-01 100000.txt', 'Example my own copy.ged'];
  const old = ['Example 2001-01-01 100000.ged', 'Example 2002-01-01 100000.ged', 'Example 2003-01-01 100000.ged'];
  for (const f of [...others, ...old]) fs.writeFileSync(path.join(backups, f), 'x');
  const file = path.join(dir, 'Example.ged');
  writeDurably(file, 'new');
  const copy = keepCopy(file, backups, 2);
  assert.deepStrictEqual(fs.readdirSync(backups).sort(), [...others, old[2], path.basename(copy)].sort());
  assert.strictEqual(fs.readFileSync(copy, 'utf8'), 'new');
});

test('two saves in one second keep the backup of the version before the first', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2020, 0, 2, 10, 0, 0) });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ft-')), file = path.join(dir, 'Example.ged'), own = path.join(dir, 'own'), second = path.join(dir, 'second');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(file, 'one');
  for (const next of ['two', 'three']) { keepCopy(file, own, 10, true); writeDurably(file, next); keepCopy(file, second, 10); }
  const all = (d) => fs.readdirSync(d).map(f => fs.readFileSync(path.join(d, f), 'utf8'));
  assert.deepStrictEqual([all(own), all(second)], [['one'], ['three']], 'the second folder has the version just saved');
});

test('trees with the same file name have their own folders for second backups', () => {
  const a = backupFolderFor(path.resolve('/trees/north/Family.ged')), b = backupFolderFor(path.resolve('/trees/south/Family.ged'));
  assert.match(a, /^Family \(north\) [0-9a-f]{8}$/);
  assert.match(b, /^Family \(south\) /);
  assert.notStrictEqual(a, backupFolderFor(path.resolve('/other/north/Family.ged')));
  if (process.platform === 'win32') assert.strictEqual(backupFolderFor('C:\\Trees\\A.ged').slice(-8), backupFolderFor('c:\\trees\\a.GED').slice(-8));
  assert.match(backupFolderFor(path.resolve('/Family.ged')), /^Family [0-9a-f]{8}$/);
});

test('a file that can\'t be written says so plainly, stays as it was and leaves nothing behind', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ft-')), file = path.join(dir, 'a.ged');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(file, 'old');
  for (const code of ['EPERM', 'ENOSPC']) {
    const m = t.mock.method(fs, 'renameSync', () => { throw Object.assign(new Error(code + ': no'), { code }); });
    assert.throws(() => writeDurably(file, 'new'), { code });
    assert.throws(() => writeChosen(file, 'new'), code === 'EPERM' ? /^Error: a\.ged is open in another program/ : { code });
    m.mock.restore();
    assert.deepStrictEqual([fs.readdirSync(dir), fs.readFileSync(file, 'utf8')], [['a.ged'], 'old']);
  }
  // It can't even be read, for the backup made first
  const m = t.mock.method(fs, 'openSync', () => { throw Object.assign(new Error('EBUSY: no'), { code: 'EBUSY' }); });
  assert.throws(() => keepCopy(file, path.join(dir, 'own'), 10, true), /^Error: a\.ged is open in another program/);
  m.mock.restore();
  assert.deepStrictEqual(fs.readdirSync(dir), ['a.ged']);
});

test('photos are brought along to a new folder: all of them, and it says which were not', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ft-')), from = path.join(dir, 'media'), to = path.join(dir, 'new', 'media');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const put = (f, data) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); };
  for (const f of ['a.png', 'bad.png', 'dup.png', 'same.png', 'sub/in.png', 'z.png', 'notes.xyz']) put(path.join(from, f), f);
  put(path.join(to, 'dup.png'), 'another'); put(path.join(to, 'same.png'), 'same.png'); put(path.join(to, 'notes.xyz'), 'another');
  const copy = fs.copyFileSync, m = t.mock.method(fs, 'copyFileSync', (a, b) => { if (a.endsWith('bad.png')) throw new Error('no'); return copy(a, b); });
  assert.deepStrictEqual(await bringMedia(from, to), { failed: ['bad.png'], clash: ['dup.png'] });
  m.mock.restore();
  assert.deepStrictEqual(fs.readdirSync(to).sort(), ['a.png', 'dup.png', 'notes.xyz', 'same.png', 'sub', 'z.png']);
  assert.deepStrictEqual([fs.readFileSync(path.join(to, 'dup.png'), 'utf8'), fs.readFileSync(path.join(to, 'sub', 'in.png'), 'utf8')], ['another', 'sub/in.png']);
  // Saved inside the old media folder: copied once, not for ever
  assert.deepStrictEqual(await bringMedia(from, path.join(from, 'media')), { failed: [], clash: [] });
  assert.ok(fs.existsSync(path.join(from, 'media', 'sub', 'in.png')) && !fs.existsSync(path.join(from, 'media', 'media')));
});

test('photos on another computer are not opened, unless the tree is kept there', { skip: process.platform !== 'win32' }, () => {
  const tree = 'C:\\trees\\a.ged', shared = '\\\\nas\\trees\\a.ged';
  for (const f of ['file://evil.example/share/x.jpg', 'file:////evil.example/share/x.jpg', '//evil.example/x.jpg', '\\\\evil.example\\x.jpg', 'http://evil.example/x.jpg']) {
    assert.strictEqual(photoPath(f, tree), null, f);
    assert.strictEqual(photoPath(f, shared), null, f);
  }
  assert.strictEqual(photoPath('file:///C:/photos/x.jpg', tree), 'C:\\photos\\x.jpg');
  assert.strictEqual(photoPath('media/x%20y.jpg', tree), 'C:\\trees\\media\\x y.jpg');
  assert.strictEqual(photoPath('media/x.jpg', shared), '\\\\nas\\trees\\media\\x.jpg');
  assert.strictEqual(photoPath('file://nas/photos/x.jpg', shared), '\\\\nas\\photos\\x.jpg');
  for (const bad of ['x.exe', 'x.bat', 'x.html', 'x.lnk', 'x.docm', 'x.pdf.exe', 'x']) assert.strictEqual(photoPath('media/' + bad, tree), null, bad);
  for (const ok of ['x.pdf', 'x.docx', 'x.MP3', 'x.mp4']) assert.strictEqual(photoPath('media/' + ok, tree), 'C:\\trees\\media\\' + ok);
  assert.strictEqual(photoPath('../x.jpg', tree), null);
});

test('files are copied beside the tree: an identical one once, another with the same name under a new name', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ft-media-'));
  try {
    const tree = path.join(dir, 'a.ged'), from = (folder, data) => { fs.mkdirSync(path.join(dir, folder), { recursive: true }); const f = path.join(dir, folder, 'My talk (1).mp3'); fs.writeFileSync(f, data); return f; };
    const big = Buffer.alloc(3 << 20, 7), other = Buffer.from(big);
    other[other.length - 1] = 8;
    const files = await copyMedia([from('one', big), from('two', big), from('three', other)], tree);
    assert.deepStrictEqual(files.map(f => f.file), ['media/My-talk-1.mp3', 'media/My-talk-1.mp3', 'media/My-talk-1-2.mp3']);
    assert.deepStrictEqual([files[0].form, files[0].title, fs.readdirSync(path.join(dir, 'media')).length], ['audio/mpeg', 'My talk (1)', 2]);
    fs.writeFileSync(path.join(dir, 'x.exe'), '');
    await assert.rejects(copyMedia([path.join(dir, 'x.exe')], tree), /not a supported file type/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('sound and video can be read from any point', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ft-media-')), file = path.join(dir, 'x.mp3');
  try {
    fs.writeFileSync(file, '0123456789');
    const read = async (range) => { const r = fileResponse(file, range); return [r.status, await r.text(), r.headers.get('content-range')]; };
    assert.deepStrictEqual(await read(null), [200, '0123456789', null]);
    assert.deepStrictEqual(await read('bytes=4-'), [206, '456789', 'bytes 4-9/10']);
    assert.deepStrictEqual(await read('bytes=2-3'), [206, '23', 'bytes 2-3/10']);
    assert.deepStrictEqual(await read('bytes=-3'), [206, '789', 'bytes 7-9/10']);
    assert.deepStrictEqual(await read('bytes=2-99'), [206, '23456789', 'bytes 2-9/10']);
    assert.strictEqual((await read('bytes=10-'))[0], 416);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the window opens where it was, unless that screen is gone', () => {
  const main = { x: 0, y: 0, width: 1920, height: 1040 }, left = { x: -1920, y: 200, width: 1920, height: 1040 };
  const last = { x: -1500, y: 300, width: 1300, height: 800 };
  assert.deepStrictEqual(windowPlace(last, [main, left]), last);
  assert.deepStrictEqual(windowPlace(last, [main]), { width: 1300, height: 800 });
  assert.deepStrictEqual(windowPlace({ x: 100, y: 1035, width: 1300, height: 800 }, [main]), { width: 1300, height: 800 }, 'title bar under the bottom edge');
  assert.deepStrictEqual(windowPlace({ x: -8, y: -8, width: 1936, height: 1056 }, [main]), { x: -8, y: -8, width: 1936, height: 1056 });
  assert.deepStrictEqual(windowPlace({ x: 3000, y: 0, width: 2500, height: 1400 }, [main]), { width: 1920, height: 1040 });
  assert.deepStrictEqual(windowPlace(undefined, [main]), { width: 1360, height: 880 });
});

test('settings: none yet, as saved, and damaged', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ft-settings-')), file = path.join(dir, 'settings.json');
  const fresh = { recent: [], prefs: {}, folders: {}, treeColors: {} };
  try {
    assert.deepStrictEqual(readSettings(file), { settings: fresh, problem: '' });
    // From before there were settings, and with parts that make no sense
    fs.writeFileSync(file, JSON.stringify({ recent: ['a.ged', 5], lastFile: 'a.ged', backupDir: 'E:\\Copies', prefs: [], folders: { trees: 'D:\\Trees', exports: 7 }, later: 1 }));
    assert.deepStrictEqual(readSettings(file), { settings: { recent: ['a.ged'], lastFile: 'a.ged', backupDir: 'E:\\Copies', prefs: {}, folders: { trees: 'D:\\Trees' }, treeColors: {}, later: 1 }, problem: '' });
    // Damaged: put aside, not lost
    for (const text of ['{"recent": [', '', 'null', '[]']) {
      fs.writeFileSync(file, text);
      const r = readSettings(file);
      assert.deepStrictEqual(r.settings, fresh);
      const kept = fs.readdirSync(dir).filter(f => /^settings \(damaged .*\)\.json$/.test(f));
      assert.ok(/damaged/.test(r.problem) && !fs.existsSync(file) && kept.length === 1, text);
      assert.strictEqual(fs.readFileSync(path.join(dir, kept[0]), 'utf8'), text);
      fs.rmSync(path.join(dir, kept[0]));
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('settings that can\'t be read for a moment are not lost', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ft-settings-')), file = path.join(dir, 'settings.json');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(file, JSON.stringify({ recent: ['a.ged', 'b.ged'], backupDir: 'E:\\Copies', prefs: { theme: 'blue', capitals: true } }));
  const read = fs.readFileSync;
  let fails = 2;
  t.mock.method(fs, 'readFileSync', (...a) => { if (fails-- > 0) throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' }); return read(...a); });
  assert.strictEqual(readSettings(file).settings.prefs.theme, 'blue');
  fails = 1;
  const r = readSettings(file, 1);
  assert.deepStrictEqual([r.unread, /Default settings will be used/.test(r.problem)], [true, true]);
  // Read later: what was changed meanwhile goes on top
  Object.assign(r.settings, { recent: ['c.ged', 'B.ged'], lastFile: 'c.ged' });
  r.settings.prefs.capitals = false;
  assert.deepStrictEqual(mergeSettings(readSettings(file, 1).settings, r.settings),
    { recent: ['c.ged', 'B.ged', 'a.ged'], lastFile: 'c.ged', backupDir: 'E:\\Copies', prefs: { theme: 'blue', capitals: false }, folders: {}, treeColors: {} });
});

test('settings: only values that are allowed are used', () => {
  const standard = Settings.tidy({});
  for (const bad of [null, undefined, 'x', { capitals: 'yes', number: 'toString', textSize: 1000, keepBackups: 0, constructor: 1 }]) assert.deepStrictEqual(Settings.tidy(bad), standard);
  for (const [key, s] of Object.entries(Settings.LIST)) {
    assert.ok(Settings.valid(key, s.std), key);
    for (const v of s.values) assert.strictEqual(Settings.tidy({ [key]: v })[key], v);
  }
  assert.ok(Settings.valid('chartColor', '#1B3a2a') && ['red', '#fff', '#1b3a2a;', 5].every(x => !Settings.valid('chartColor', x)));
  assert.ok(Settings.valid('burialDays', 45) && [-1, 1.5, '30', 9999].every(x => !Settings.valid('burialDays', x)));
  assert.ok(Settings.valid('textSize', 120) && !Settings.valid('textSize', 120.5) && !Settings.valid('toString', true));
});

test('accented names in Macintosh and MS-DOS files', () => {
  const file = (char, name) => Buffer.concat([Buffer.from(`0 HEAD\r\n1 CHAR ${char}\r\n0 @I1@ INDI\r\n1 NAME `), Buffer.from(name), Buffer.from('\r\n0 TRLR\r\n')]);
  const mac = [0x4A, 0x6F, 0x73, 0x8E, 0x20, 0x2F, 0x4D, 0x9F, 0x6C, 0x6C, 0x65, 0x72, 0x2F], dos = [0x4A, 0x6F, 0x73, 0x82, 0x20, 0x2F, 0x4D, 0x81, 0x6C, 0x6C, 0x65, 0x72, 0x2F], ansi = [0x4A, 0x6F, 0x73, 0xE9, 0x20, 0x2F, 0x4D, 0xFC, 0x6C, 0x6C, 0x65, 0x72, 0x2F];
  for (const [char, bytes] of [['MACINTOSH', mac], ['IBMPC', dos], ['IBM DOS', dos], ['CP437', dos], ['IBM WINDOWS', ansi], ['ANSI', ansi]]) assert.deepStrictEqual(nameIn(file(char, bytes)), ['José Müller', true], char);
});

test('blank lines before the first line of a file', () => {
  const text = '\r\n \r\n' + ged('UTF-8', 'Zoë /Müller/');
  for (const buf of [Buffer.from(text), Buffer.from('\uFEFF' + text), Buffer.from(text, 'utf16le'), Buffer.from('\uFEFF' + text, 'utf16le'), Buffer.from(text, 'utf16le').swap16()]) assert.deepStrictEqual(nameIn(buf), ['Zoë Müller', false]);
  assert.throws(() => readTreeFile('\n\nhello'), /not a GEDCOM file/);
});
