/* Reading, saving and backing up files (src/files.js), without starting the program. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { decodeText, keepCopy, photoPath, readSettings, windowPlace, writeDurably } = require('../src/files.js');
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
  assert.strictEqual(photoPath('media/x.exe', tree), null);
  assert.strictEqual(photoPath('../x.jpg', tree), null);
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
