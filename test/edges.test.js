/* Ways a tree could lose something while it is saved, copied or typed in (see also kept-details.test.js and privacy.test.js). Only made-up people. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Files = require('../src/files.js');
const { Tree } = require('../src/js/model.js');
const { importGedcom7, readTreeFile } = require('../src/js/gedcom7.js');
const Transfer = require('../src/js/transfer.js');
const Templates = require('../src/js/templates.js');
const RichText = require('../src/js/richtext.js');

const folder = (t) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ft-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); return dir; };
const open7 = (...lines) => new Tree(importGedcom7(['0 HEAD', '1 GEDC', '2 VERS 7.0', ...lines, '0 TRLR'].join('\n')).data);

test('a backup that is the same as the newest one isn\'t made again', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2020, 0, 2, 10, 0, 0) });
  const dir = folder(t), file = path.join(dir, 'Kin.ged'), own = path.join(dir, 'own');
  for (const text of ['one', 'two', 'three', 'three', 'three', 'three']) { fs.writeFileSync(file, text); Files.keepCopy(file, own, 3, true); t.mock.timers.tick(60000); }
  assert.deepStrictEqual(fs.readdirSync(own).sort().map(f => fs.readFileSync(path.join(own, f), 'utf8')), ['one', 'two', 'three']);
  // Going back to an older version is a change
  fs.writeFileSync(file, 'two');
  assert.strictEqual(fs.readFileSync(Files.keepCopy(file, own, 3, true), 'utf8'), 'two');
  assert.strictEqual(fs.readdirSync(own).length, 3);
});

test('photos aren\'t copied to a folder that was renamed meanwhile', async (t) => {
  const dir = folder(t), photo = path.join(dir, 'ann.png');
  fs.writeFileSync(photo, 'x');
  await assert.rejects(Files.copyMedia([photo], path.join(dir, 'gone', 'Kin.ged')), /folder of this tree can't be found/);
  assert.ok(!fs.existsSync(path.join(dir, 'gone')));
});

test('copying files can be stopped, and leaves nothing half done', async (t) => {
  const dir = folder(t), video = path.join(dir, 'long.mp4'), base = path.join(dir, 'tree', 'Kin.ged');
  fs.mkdirSync(path.dirname(base));
  fs.writeFileSync(video, Buffer.alloc(9 << 20, 7));
  let done = 0;
  await assert.rejects(Files.copyMedia([video], base, { onBytes: (n) => { done += n; }, cancelled: () => done > 0 }), { cancelled: true });
  assert.deepStrictEqual(fs.readdirSync(path.join(dir, 'tree', 'media')), []);
  done = 0;
  const [{ file }] = await Files.copyMedia([video], base, { onBytes: (n) => { done += n; }, cancelled: () => false });
  assert.deepStrictEqual([file, done, fs.readFileSync(path.join(dir, 'tree', file)).equals(fs.readFileSync(video))], ['media/long.mp4', 9 << 20, true]);
});

test('someone copied from another tree never gets the photo of someone else there', () => {
  const photo = ['0 @M1@ OBJE', '1 FILE media/portrait.png', '2 FORM image/png'];
  const to = open7('0 @I1@ INDI', '1 NAME Gertie /Example/', '1 OBJE @M1@', ...photo), from = open7('0 @I1@ INDI', '1 NAME Wilf /Example/', '1 OBJE @M1@', ...photo);
  const copy = (files) => { const t = new Tree(JSON.parse(JSON.stringify(to.data))), { added } = Transfer.copyPeople(from, t, new Set(['I1']), { files }); return [t.photos(added[0])[0].rec.file, t.photos('I1')[0].rec.file]; };
  assert.deepStrictEqual(copy(new Map()), ['media/portrait-2.png', 'media/portrait.png'], 'nobody could find the file');
  assert.deepStrictEqual(copy(new Map([['media/portrait.png', 'media/portrait-5.png']])), ['media/portrait-5.png', 'media/portrait.png'], 'copied under another name');
  assert.deepStrictEqual(copy(new Map([['media/portrait.png', 'media/portrait.png']])), ['media/portrait.png', 'media/portrait.png'], 'it is the same file');
});

test('a small file can\'t become an endless one through notes that refer to each other', () => {
  const lines = ['0 HEAD', '1 GEDC', '2 VERS 7.0', '0 @I1@ INDI', '1 NAME Ann /Example/', '1 SNOTE @N0@'];
  for (let i = 0; i < 40; i++) lines.push(`0 @N${i}@ SNOTE Note ${i}`, ...[1, 2].flatMap(() => ['1 SOUR @S1@', `2 SNOTE @N${i + 1}@`]));
  lines.push('0 @N40@ SNOTE Last', '0 @S1@ SOUR', '1 TITL Book', '0 TRLR');
  const started = Date.now();
  assert.throws(() => readTreeFile(lines.join('\n')), /refer to each other too many times/);
  assert.ok(Date.now() - started < 5000);
});

test('one person can\'t be both parents', () => {
  const t = new Tree(), una = t.addPerson({ names: [{ type: 'birth', given: 'Una', surname: 'Example' }], sex: 'F' }), kid = t.addPerson({ names: [{ type: 'birth', given: 'Kit', surname: 'Example' }] }), f = t.addFamily(null, una);
  t.addChild(f, kid);
  assert.throws(() => t.setSpouse(f, 'husband', una), (e) => e.forUser && /already in this family/.test(e.message));
  assert.deepStrictEqual([t.family(f).husband, t.family(f).wife, t.person(una).fams], [null, una, [f]]);
});

test('the address of a link in a note is shown, and stays when the note is edited', () => {
  const html = '<p>See <a href="https://example.com/a?b=1&amp;c=2">the register</a> or <a href="https://example.org/">example.org</a>.</p>';
  const t = open7('0 @I1@ INDI', '1 NAME Ann /Example/', '1 NOTE ' + html, '2 MIME text/html');
  assert.strictEqual(t.person('I1').notes[0], 'See the register (https://example.com/a?b=1&c=2) or example.org.');
  // The plain words of another program's note needn't have it
  const u = open7('0 @I1@ INDI', '1 NAME Ann /Example/', '1 NOTE See the register', '2 TRAN <b>See</b> <a href="https://example.com/a">the register</a>', '3 MIME text/html');
  assert.strictEqual(RichText.toText(u.noteLines('See the register', 'I1')), 'See the register (https://example.com/a)');
  assert.strictEqual(RichText.toText(RichText.fromHtml('<a href="javascript:x">link</a>', false, true)), 'link');
});

test('a number typed with commas stays one number', () => {
  const both = Templates.setPart(Templates.setPart('', 'Film', '1,234,567', ['Film', 'Frame']), 'Frame', '344', ['Film', 'Frame']);
  assert.strictEqual(both, 'Film: 1,234,567, Frame: 344');
  assert.deepStrictEqual([Templates.partOf(both, 'Film'), Templates.partOf(both, 'Frame')], ['1,234,567', '344']);
});

test('the files a tree has beside it', () => {
  const text = ['1 FILE media/a%20b.png', '1 FILE photos/cat.png', '1 FILE file:///C:/x/dog.png', '1 FILE https://example.com/d.png', '1 FILE ../up.png', '1 FILE notes.exe'].join('\r\n');
  assert.deepStrictEqual(Files.filesBeside(text), [path.join('media', 'a b.png'), path.join('photos', 'cat.png')]);
});
