/* What test/app.test.js does in the running program. Each step list starts with a fresh copy of the test tree open. */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { inPage } = require('./forms.js');
const { marked, found, unzip, wordsIn, NAME } = require('./marked.js');

const GIVEN = 'input[placeholder="Given names"]';
const given = `FT.app.tree.person('I1').names[0].given`;
const ready = (t) => t.until(`FT.app.tree && FT.app.current`);
const editInline = async (t) => { await t.js(`FT.app.go('I1', 'individual'); 0`); await t.click('Edit'); };
const KEEP = 'Save changes?';

/** Choose a view in the person menu that is open */
const showIn = (t, view) => t.js(`{ const at = (words) => [...document.querySelectorAll('.dropdown .item')].find(x => x.firstChild.textContent === words); at('Show in').click(); at(${JSON.stringify(view)}).click(); 0 }`);
const toasts = (t) => t.js(`{ const x = [...document.querySelectorAll('.toast')].map(x => x.textContent); document.querySelectorAll('.toast').forEach(x => x.remove()); x }`);
const menu = (t, cmd, arg) => t.win.webContents.send('menu', cmd, arg);
/** Write a small tree and return its path. people: 'Given /Surname/' */
const small = (t, folder, people, more) => {
  const f = path.join(t.dir, folder, 'small.ged');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, '0 HEAD\n1 GEDC\n2 VERS 7.0\n' + people.map((n, i) => `0 @I${i + 1}@ INDI\n1 NAME ${n}\n`).join('') + (more || '') + '0 TRLR\n');
  return f;
};
const open = async (t, file) => { await t.js(`FT.app.tree.markSaved(); FT.app.command('openPath', ${JSON.stringify(file)}); 0`); await t.until(`FT.app.path === ${JSON.stringify(file)}`); };
/** A real key press or click, which does everything one does: a made-up event doesn't press the button that has the focus */
const press = async (t, keyCode, char) => {
  t.win.webContents.sendInputEvent({ type: 'keyDown', keyCode });
  if (char) t.win.webContents.sendInputEvent({ type: 'char', keyCode: char });
  t.win.webContents.sendInputEvent({ type: 'keyUp', keyCode });
  await t.wait(120);
};
const clickAt = async (t, el, clicks) => {
  const at = await t.js(`{ const r = ${el}.getBoundingClientRect(); ({ x: Math.round(r.x + Math.min(60, r.width / 2)), y: Math.round(r.y + r.height / 2) }) }`);
  t.win.webContents.sendInputEvent({ type: 'mouseMove', ...at });
  for (let i = 1; i <= (clicks || 1); i++) for (const type of ['mouseDown', 'mouseUp']) t.win.webContents.sendInputEvent({ type, ...at, button: 'left', clickCount: i });
  await t.wait(150);
};
/** Copying a file whose name has this in it waits, as a large one would, until the function this returns is called */
const holdCopies = (name) => {
  const { open: first, copyFile: second } = fs.promises;
  let go;
  const ready = new Promise(r => { go = r; }), held = (real) => async (...args) => { if (args.slice(0, 2).some(a => String(a).includes(name))) await ready; return real.apply(fs.promises, args); };
  fs.promises.open = held(first); fs.promises.copyFile = held(second);
  return () => { fs.promises.open = first; fs.promises.copyFile = second; go(); };
};
const NL = (cols, more) => `Object.assign(FT.app.viewState.namelist, { marrCols: true, cols: ${JSON.stringify(cols)}, f: null }, ${JSON.stringify(more || {})}); FT.app.setView('namelist'); 0`;
const column = (n) => `[...document.querySelectorAll('.nl-wrap tbody tr')].map(r => r.cells[${n}].textContent)`;

/** Changing any one box of the form of these people in the test tree changes only what it is for, also in what the form doesn't show */
async function keepsTheRest(t, tags, least) {
  await ready(t);
  await t.js(`window.F = (${inPage})(); 0`);
  const r = await t.js(`(async () => {
    const whole = FT.app.tree, tagged = (x) => whole.people().find(p => (p.tags || []).includes('Test: ' + x)).id;
    // What may change in the record with each box: what it is saved as, and what belongs to the words that were there
    const WITH = { Event: 'type|kind|unsure', 'Event type': 'kind', Date: 'date|datePhrase|dateExtra', Place: 'place|placeExtra', Details: 'value', 'Cause of death': 'cause', 'Note about this event': 'note', 'Sort as': 'sortDate|sortExtra', Private: 'private|resn',
      'Type of name': 'type|extra', 'Given names': 'given|pieces', Surname: 'surname|pieces', Prefix: 'prefix|pieces', Suffix: 'suffix|pieces', Order: 'surnameFirst' };
    const ONE = { Sex: 'sex', Nicknames: 'nicks', Private: 'private', 'ID #': 'refn', 'FamilySearch ID': 'fsid', Tags: 'tags', 'Physical description': 'description', Title: 'title', 'Never married': 'neverMarried' };
    const may = (key) => {
      const m = /^(event|name|note) (\\d+): (.*)$/.exec(key);
      return new RegExp('^(changed|' + (!m ? (ONE[key] || (/^Not married/.test(key) ? 'notMarried' : 'private')) + '(\\\\..*)?' : m[1] === 'note' ? 'notes\\\\.' + (m[2] - 1) : m[1] + 's\\\\.' + (m[2] - 1) + '\\\\.(' + WITH[m[3]] + ')(\\\\..*)?') + ')$');
    };
    const seen = [];
    for (const x of ${JSON.stringify(tags)}) {
      const id = tagged(x), near = whole.spouseFamilies(id).concat(whole.parentFamilies(id)).flatMap(f => [f.family.husband, f.family.wife, ...f.family.children]).filter(Boolean);
      const base = F.reopen(FT.Sharing.onlyPeople(whole, new Set([id, ...near])));
      for (const x of F.paths(base.data, F.reopen(base).data, '', []).filter(p => p !== 'meta.modified')) F.wrong.push('saving again changes ' + x);
      const fam = /family/.test(x) ? base.spouseFamilies(id)[0].fam : null, open = fam ? F.family(fam) : F.person(id), group = fam ? 'families' : 'people', own = fam || id;
      let all = await F.look(base, open, (form) => [...F.boxes(form).values()].filter(b => b.shown && b.el.type !== 'radio' && !/^Relationship of/.test(b.label)).map(b => [b.key, F.options(b)[0]]), () => {});
      seen.push(all.length);
      if (all.length > 100) all = all.filter((b, i) => !/^event/.test(b[0]) || i % 13 === 0); // (dozens of events with the same boxes: each box comes up with some of them)
      for (const [key, v] of all) {
        const after = await F.one(x, F.reopen(base), open, key, v, null, (k, value) => /: Event$/.test(key) && k === key + ' type');
        const ok = may(key), record = new RegExp('^' + group + '\\\\.' + own + '\\\\.');
        for (const p of F.paths(base.data, after.data, '', [])) if (!/^meta\\.(modified|noteDetails)/.test(p) && !(record.test(p) && ok.test(p.replace(record, '')))) F.wrong.push(x + ', ' + key + ': changed ' + p);
      }
    }
    return { wrong: F.wrong, saves: F.count(), seen };
  })()`);
  assert.deepStrictEqual(r.wrong, []);
  assert.ok(r.saves > least, JSON.stringify(r));
}

module.exports = {
  async 'typing on the Individual page'(t) {
    await ready(t);
    const before = await t.js(given);
    await editInline(t);
    await t.type(GIVEN, 'Typed');

    // Something else changing the tree must not empty the form
    await t.js(`FT.app.tree.toggleBookmark('I2'); 0`);
    assert.strictEqual(await t.js(`document.querySelector('${GIVEN}').value`), 'Typed');

    // Leaving asks first, for every way of leaving
    for (const leave of [`FT.app.setView('family')`, `FT.app.jumpTo('I2')`, `FT.app.go('I1', 'pedigree')`, `FT.app.command('undo')`, `FT.app.command('exportGedcom')`, `FT.app.command('home')`]) {
      if (leave.includes('home')) await t.js(`FT.app.tree.data.meta.homePerson = 'I3'; 0`);
      if (leave.includes('undo')) await t.js(`document.activeElement.blur()`);
      await t.js(leave + '; 0');
      assert.deepStrictEqual(await t.dialogs(), [KEEP], leave);
      await t.click('Cancel');
      assert.deepStrictEqual(await t.js(`[FT.app.current, FT.app.view, document.querySelector('${GIVEN}').value]`), ['I1', 'individual', 'Typed'], leave);
    }

    // Ctrl+S saves what is typed
    await t.js(`document.querySelector('${GIVEN}').focus()`);
    await t.key('s', true);
    await t.until(`!FT.app.tree.dirty`);
    assert.strictEqual(await t.js(given), 'Typed');
    assert.ok(fs.readFileSync(t.tree, 'utf8').includes('\n1 NAME Typed /'), 'the file has the new name');

    // Leaving with "Keep changes" and with "Discard"
    await editInline(t);
    await t.type(GIVEN, before);
    await t.js(`FT.app.setView('family'); 0`);
    await t.click('Save');
    await t.until(`FT.app.view === 'family'`);
    assert.strictEqual(await t.js(given), before);
    await editInline(t);
    await t.type(GIVEN, 'Nope');
    await t.js(`FT.app.jumpTo('I2'); 0`);
    await t.click('Discard');
    await t.until(`FT.app.current === 'I2'`);
    assert.strictEqual(await t.js(given), before);

    // Nothing typed: no question, and Save changes nothing
    await t.js(`FT.app.tree.markSaved(); 0`);
    await editInline(t);
    await t.js(`FT.app.setView('family'); 0`);
    assert.deepStrictEqual([await t.dialogs(), await t.js(`FT.app.view`)], [[], 'family']);
    await editInline(t);
    await t.click('Save changes');
    assert.strictEqual(await t.js(`FT.app.tree.dirty`), false);
  },

  async 'the family editor'(t) {
    await ready(t);
    await t.js(`window.fid = FT.app.tree.familyIds().find(id => { const f = FT.app.tree.family(id); return f.husband && f.wife; }); FT.app.editFamily(fid); 0`);
    await t.click('+ Add note');
    await t.type('.overlay .note-area', 'A long note');
    await t.js(`FT.UI.toast('a message on screen'); 0`); // Escape once did nothing while one was showing
    await t.key('Escape');
    assert.deepStrictEqual((await t.dialogs()).slice(1), ['Discard changes?']);
    await t.key('Escape');
    assert.strictEqual(await t.js(`[...document.querySelectorAll('.overlay .note-area')].pop().textContent`), 'A long note');
    await t.click('Save');
    await t.until(`!document.querySelector('.overlay')`);
    assert.ok(await t.js(`FT.app.tree.family(fid).notes.includes('A long note')`));
  },

  async 'dropping a file while editing'(t) {
    await ready(t);
    await t.js(`window.drop = () => { const d = new DataTransfer(); d.items.add(new File(['0 HEAD\\n1 GEDC\\n2 VERS 7.0\\n0 @I1@ INDI\\n1 NAME Other /Example/\\n0 TRLR\\n'], 'other.ged'));
      document.dispatchEvent(new DragEvent('drop', { dataTransfer: d, bubbles: true, cancelable: true })); }; window.count = FT.app.tree.count; 0`);
    await t.js(`FT.app.editPerson('I1'); 0`);
    await t.type('.overlay ' + GIVEN, 'Typed');
    await t.js(`drop(); 0`);
    await t.wait(300);
    assert.deepStrictEqual(await t.js(`[FT.app.tree.count === count, document.querySelectorAll('.overlay').length]`), [true, 1]);
    await t.click('Save');
    await t.until(`${given} === 'Typed'`);
    await t.js(`FT.app.tree.markSaved(); drop(); 0`);
    await t.until(`FT.app.tree.count === 1`);
  },

  async 'closing the window while editing'(t) {
    await ready(t);
    const before = fs.readFileSync(t.tree, 'utf8');
    assert.strictEqual(await t.js(`FT.app.tree.dirty`), false);
    await t.js(`FT.app.editPerson('I1'); 0`);
    await t.type('.overlay ' + GIVEN, 'Typed');
    assert.strictEqual(await t.close(), false);
    assert.strictEqual((await t.dialogs()).pop(), KEEP);
    await t.click('Cancel');
    assert.strictEqual(await t.js(`document.querySelector('.overlay ${GIVEN}').value`), 'Typed');
    assert.strictEqual(await t.close(), false);
    await t.click('Save');
    await t.until(`[...document.querySelectorAll('.overlay .body')].some(x => /Do you want to save changes to ".*"\?/.test(x.textContent))`);
    assert.strictEqual(fs.readFileSync(t.tree, 'utf8'), before);
    let gone = false;
    t.win.once('closed', () => { gone = true; });
    await t.click('Save');
    await t.until(() => gone);
    assert.ok(fs.readFileSync(t.tree, 'utf8').includes('\n1 NAME Typed /'), 'the file has the new name');
  },

  async 'closing the window with an untouched form open'(t) {
    await ready(t);
    await editInline(t);
    assert.strictEqual(await t.close(), true);
  },

  async 'exporting'(t) {
    await ready(t);
    const before = fs.readFileSync(t.tree, 'utf8'), folder = path.dirname(t.tree), other = path.join(folder, 'shared.ged');
    fs.writeFileSync(other, 'an earlier export');
    t.answers.push({ filePath: t.tree.toUpperCase() }, { response: 0 }, { filePath: other });
    await t.js(`FT.app.command('exportGedcom'); 0`);
    await t.click('Export…');
    await t.until(() => fs.readFileSync(other, 'utf8') !== 'an earlier export');
    assert.deepStrictEqual(t.asked.map(a => a.kind), ['showSaveDialog', 'showMessageBox', 'showSaveDialog']);
    assert.strictEqual(path.basename(t.asked[0].options.defaultPath), 'test-tree (export).ged');
    assert.strictEqual(fs.readFileSync(t.tree, 'utf8'), before);
    assert.ok(fs.readFileSync(other, 'utf8').includes('\n1 NAME Living /'), 'the file has the new name');
    const kept = fs.readdirSync(path.join(folder, 'FamilyTree backups'));
    assert.strictEqual(fs.readFileSync(path.join(folder, 'FamilyTree backups', kept[0]), 'utf8'), 'an earlier export');
  },

  async 'choosing what to export'(t) {
    await ready(t);
    const out = path.join(t.dir, 'part.ged'), set = (sel, v) => t.js(`{ const x = document.querySelector('${sel}'); x.value = '${v}'; x.dispatchEvent(new Event('change')); 0 }`);
    const part = (k) => t.js(`document.querySelector('[data-part="${k}"]').click(); 0`), count = () => t.js(`document.querySelector('.exp-dialog [role=status]').textContent`);
    const before = await t.js(`JSON.stringify(FT.app.tree.data)`), all = await t.js(`FT.app.tree.count`);
    await t.js(`window.top1 = FT.app.tree.personIds().find(id => FT.app.tree._ancestry(id, false).size > 6); FT.app.go(top1, 'family'); FT.app.command('exportGedcom'); 0`);
    await t.until(`document.querySelector('.exp-dialog')`);
    assert.strictEqual(await count(), `${all} of ${all} people`);
    assert.strictEqual(await t.js(`(({ disabled, checked }) => disabled && !checked)(document.querySelector('[data-part="submitter"]'))`), true, 'the submitter goes with living people');
    await set('#exp-living', 'full');
    assert.strictEqual(await t.js(`(({ disabled, checked }) => !disabled && checked)(document.querySelector('[data-part="submitter"]'))`), true);
    await set('#exp-who', 'bookmarks');
    await t.js(`document.querySelector('.exp-dialog .rep-who').hidden || (() => { throw new Error('no person is needed') })(); 0`);
    await set('#exp-who', 'ancestors');
    const n = await t.js(`FT.app.tree._ancestry(top1, false).size`);
    assert.strictEqual(await count(), `${n} of ${all} people`);
    for (const k of ['notes', 'sources']) await part(k);
    t.answers.push({ filePath: out });
    await t.click('Export…');
    await t.until(() => fs.existsSync(out));
    const text = fs.readFileSync(out, 'utf8');
    assert.strictEqual(text.match(/^0 @I\d+@ INDI/gm).length, n);
    assert.doesNotMatch(text, /^\d+ (@\S+ )?(NOTE|SNOTE|SOUR @\S+|REPO)\b/m);
    assert.strictEqual(await t.js(`JSON.stringify(FT.app.tree.data)`), before, 'the tree is as it was');
    // What was left out is remembered, but not who, and living people are hidden again
    await t.js(`FT.app.command('exportGedcom'); 0`);
    await t.until(`document.querySelector('.exp-dialog')`);
    assert.deepStrictEqual(await t.js(`['notes', 'sources', 'media', 'contact', 'private'].map(k => document.querySelector('[data-part="' + k + '"]').checked).concat(document.querySelector('#exp-who').value, document.querySelector('#exp-living').value)`), [false, false, true, true, true, 'all', 'hide']);
    // The files can only go with GEDCOM 7
    const bundle = `document.querySelector('[data-part="bundle"]').disabled`;
    assert.strictEqual(await t.js(bundle), false);
    await set('#exp-version', '551');
    assert.strictEqual(await t.js(bundle), true);
    // The Name List's filters
    await t.click('Cancel');
    await t.js(`FT.app.setView('namelist'); 0`); // makes its filters
    await t.js(NL(['id', 'name'], { f: { text: '', soundex: false, from: '', to: '', yearOf: 'birth', place: '', sex: 'F', letter: '' } }));
    const women = await t.js(`document.querySelectorAll('.nl-wrap tbody tr').length`);
    await t.js(`FT.app.command('exportGedcom'); 0`);
    await t.until(`document.querySelector('.exp-dialog')`);
    await set('#exp-who', 'namelist');
    assert.strictEqual(await count(), `${women} of ${all} people`);
  },

  async 'backing up with photos and restoring'(t) {
    await ready(t);
    const media = path.join(path.dirname(t.tree), 'media'), out = path.join(t.dir, 'out'), other = path.join(t.dir, 'pictures', 'Aunt Ann.png'), png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    for (const [f, data] of [[path.join(media, 'sub', 'a b.png'), png], [other, Buffer.concat([png, Buffer.from('x')])]]) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); }
    fs.mkdirSync(out);
    await t.js(`{ const u = ${JSON.stringify('file:///' + other.replace(/\\/g, '/').replace(/ /g, '%20'))}; FT.app.tree.addPhotos('I1', [{ file: 'media/sub/a%20b.png', form: 'image/png', title: 'Sub' }, { file: u, form: 'image/png', title: 'Aunt' }]); 0 }`);
    menu(t, 'backup');
    await t.until(`document.querySelector('.overlay')`);
    // Without photos to start with
    const tick = `document.querySelector('.overlay input[type=checkbox]')`;
    assert.strictEqual(await t.js(`${tick}.checked`), false);
    await t.until(`/2 files, 1 KB/.test(document.querySelector('.overlay .exp-hint').textContent)`);
    await t.js(`${tick}.click(); 0`);
    const file = path.join(out, 'Mine 2026-01-02 101112.gdz');
    t.answers.push({ response: 0 }, { filePath: file });
    await t.click('Back up…');
    await t.until(() => fs.existsSync(file));
    await t.until(`document.querySelector('.toast')`);
    assert.match((await toasts(t)).join(), /^Backed up to Mine 2026-01-02 101112\.gdz \(2 files, /);
    assert.match(t.asked[0].options.message, /files were not found/); // the test tree has links to files that aren't there
    assert.match(path.basename(t.asked[1].options.defaultPath), /^test-tree backup \d{4}-\d\d-\d\d \d{6}\.gdz$/);
    assert.strictEqual(await t.js(`FT.app.tree.dirty`), true, 'backing up is not saving');

    // Opening it asks where to put it. A folder that is there already is left alone
    const people = await t.js(`FT.app.tree.count`);
    fs.mkdirSync(path.join(out, 'Mine'));
    await t.js(`FT.app.tree.markSaved(); 0`);
    t.answers.push({ filePaths: [out] });
    await t.js(`FT.app.command('openPath', ${JSON.stringify(file)}); 0`);
    const tree = path.join(out, 'Mine (2)', 'Mine.ged');
    await t.until(`FT.app.path === ${JSON.stringify(tree)}`);
    assert.strictEqual(await t.js(`FT.app.tree.count`), people);
    assert.deepStrictEqual(fs.readdirSync(path.join(out, 'Mine')), []);
    assert.deepStrictEqual(fs.readFileSync(path.join(out, 'Mine (2)', 'media', 'sub', 'a b.png')), png);
    assert.deepStrictEqual(fs.readFileSync(path.join(out, 'Mine (2)', 'media', 'Aunt Ann.png')), fs.readFileSync(other));
    assert.deepStrictEqual(await t.js(`FT.app.tree.photos('I1').map(x => x.rec.file).filter(f => /^media/.test(f) && /ann|sub/i.test(f)).sort()`), ['media/Aunt%20Ann.png', 'media/sub/a%20b.png']);
    assert.ok(await t.js(`new Promise(r => { const i = new Image(); i.onload = () => r(true); i.onerror = () => r(false); i.src = FT.Storage.photoUrl('media/Aunt%20Ann.png'); })`), 'the photo can be shown');
    assert.deepStrictEqual(await t.dialogs(), ['Files not found']);
    await t.click('OK');

    // A backup of the tree alone is restored beside the tree, and never over another file
    const kept = path.join(path.dirname(t.tree), 'FamilyTree backups', 'test-tree 2026-01-02 101112.ged'), to = path.join(path.dirname(t.tree), 'test-tree (restored).ged');
    fs.mkdirSync(path.dirname(kept), { recursive: true });
    fs.copyFileSync(t.tree, kept);
    const was = fs.readFileSync(t.tree);
    t.asked.length = 0;
    t.answers.push({ filePaths: [kept] }, { filePath: t.tree }, { response: 0 }, { filePath: to });
    menu(t, 'restore');
    await t.until(`FT.app.path === ${JSON.stringify(to)}`);
    assert.strictEqual(t.asked[1].options.defaultPath, to);
    assert.deepStrictEqual(fs.readFileSync(t.tree), was);

    // One that is damaged says so and leaves nothing behind
    const bad = path.join(out, 'Bad.gdz');
    fs.writeFileSync(bad, fs.readFileSync(file).subarray(0, 5000));
    t.answers.push({ filePaths: [bad] }, { filePaths: [out] });
    await toasts(t);
    menu(t, 'restore');
    await t.until(`document.querySelector('.toast.err')`);
    assert.deepStrictEqual(await toasts(t), ['Could not restore: This backup is damaged or incomplete and cannot be read.']);
    assert.ok(!fs.existsSync(path.join(out, 'Bad')));
  },

  // The test puts a recovery copy in place before these two start
  async 'recovery: closing without choosing keeps the copy'(t) {
    await t.until(`document.querySelector('.overlay')`);
    await t.key('Escape');
    await t.wait(100);
    assert.deepStrictEqual(await t.dialogs(), ['Restore unsaved changes?']);
    assert.strictEqual(await t.close(), true);
    assert.deepStrictEqual(fs.readdirSync(path.join(t.dir, 'user', 'recovery')).sort(), ['unsaved.ged', 'unsaved.json']);
  },
  async 'recovery: restoring'(t) {
    await t.until(`document.querySelector('.overlay')`);
    await t.click('Restore');
    await ready(t);
    assert.deepStrictEqual(await t.js(`[FT.app.tree.count, FT.app.tree.dirty]`), [1, true]);
    assert.strictEqual(await t.js(`FT.Changes.unsaved(FT.app.tree).filter(x => x.kind === 'person' && x.how === 'deleted').length`), fs.readFileSync(t.tree, 'utf8').match(/^0 @\S+@ INDI/gm).length - 1, 'compared with the file');
    assert.strictEqual(await t.close(), false);
    await t.click("Don't save");
    await t.until(() => t.win.isDestroyed());
    assert.deepStrictEqual(fs.readdirSync(path.join(t.dir, 'user', 'recovery')), []);
  },

  async 'details from another program stay after editing and saving'(t) {
    await ready(t);
    const file = path.join(t.dir, 'other.ged');
    const kept = ['1 RESN LOCKED', '2 SPFX van der', '2 SURN Berg', '1 HUSB @VOID@', '2 PHRASE John Unknown', '2 NOTE Raised by an aunt', '2 LANG fr'];
    fs.writeFileSync(file, ['0 HEAD', '1 GEDC', '2 VERS 7.0', '1 SOUR OTHER', '0 @I1@ INDI', '1 RESN LOCKED', '1 NAME Jan /van der Berg/', '2 SPFX van der', '2 SURN Berg',
      '1 DEAT', '2 NOTE Perhaps in the war?', '1 BURI Y', '2 NOTE At sea', '1 SNOTE @N1@', '1 FAMC @F1@', '2 NOTE Raised by an aunt',
      '0 @I2@ INDI', '1 NAME Ann /Example/', '1 SNOTE @N1@', '1 FAMS @F1@', '0 @F1@ FAM', '1 HUSB @VOID@', '2 PHRASE John Unknown', '1 WIFE @I2@', '1 CHIL @I1@',
      '0 @N1@ SNOTE Bonjour', '1 LANG fr', '0 TRLR'].join('\n'));
    t.answers.push({ filePaths: [file] });
    await t.js(`FT.app.command('open'); 0`);
    await t.until(`document.querySelector('.overlay')`);
    assert.match(await t.js(`document.querySelector('.overlay').textContent`), /copied to each record that uses them/);
    await t.click('OK');
    await t.until(`!document.querySelector('.overlay')`);
    await t.js(`FT.app.go('I1', 'individual'); 0`);
    assert.strictEqual(await t.js(`document.querySelector('#main').textContent.split('Not confirmed').length - 1`), 1);
    await t.js(`FT.app.editPerson('I1'); 0`);
    await t.type('.overlay ' + GIVEN, 'Pieter');
    await t.click('Save');
    await t.until(`${given} === 'Pieter'`);
    await t.js(`FT.app.editFamily('F1'); 0`);
    await t.click('Save');
    await t.until(`!document.querySelector('.overlay')`);
    await t.js(`FT.app.command('save'); 0`);
    await t.until(`!FT.app.tree.dirty`);
    const text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    for (const l of ['1 NAME Pieter /van der Berg/', '1 DEAT\n2 NOTE Perhaps', '1 BURI Y\n2 NOTE At sea', ...kept]) assert.ok(text.includes('\n' + l), l + '\n' + text);
  },

  async 'a private event with a sort date, and an entry left empty'(t) {
    await ready(t);
    const events = `FT.app.tree.person('I1').events`, count = (await t.js(events)).length;
    await t.js(`FT.app.editPerson('I1'); 0`);
    const top = `[...document.querySelectorAll('.overlay')].pop()`, last = (s) => `[...${top}.querySelectorAll('${s}')].pop()`;
    await t.click('Other…'); // left empty below
    await t.js(`{ const s = ${last('tr.ev-row select')}; s.value = 'OCCU'; s.dispatchEvent(new Event('change')); 0 }`);
    await t.click('Burial');
    assert.strictEqual(await t.js(`${last('tr.more-row')}.style.display`), 'none');
    await t.js(`{ const r = ${last('tr.ev-row')}; r.querySelector('button[title="More options"]').click(); 0 }`);
    await t.js(`{ const r = ${last('tr.more-row')}, d = r.querySelector('input[type=text]'), c = r.querySelector('input[type=checkbox]');
      d.value = '1 jan 1700'; d.dispatchEvent(new Event('input')); c.click(); 0 }`);
    assert.ok(await t.js(`{ const b = ${top}.querySelector('table.edit:not(.names)'); b.scrollWidth <= b.parentElement.clientWidth }`), 'the table fits');
    await t.click('Save');
    await t.until(`!document.querySelector('.overlay')`);
    const after = await t.js(events);
    assert.strictEqual(after.length, count + 1, 'the empty occupation is not kept');
    assert.deepStrictEqual(after.pop(), { type: 'BURI', sortDate: '1 JAN 1700', private: true });
    await t.js(`FT.app.go('I1', 'individual'); 0`);
    assert.match(await t.js(`[...document.querySelectorAll('#main .panel table.grid tr')][0].textContent`), /^Burial.*private/, 'sorted first');
    // and a family
    const fid = await t.js(`FT.app.tree.person('I1').fams[0] || FT.app.tree.person('I1').famc[0].fam`);
    await t.js(`FT.app.editFamily('${fid}'); 0`);
    await t.js(`[...${top}.querySelectorAll('label')].find(l => l.textContent.startsWith(' Private (')).click(); 0`);
    await t.click('Save');
    await t.until(`FT.app.tree.family('${fid}').private === true`);
    await t.js(`FT.app.command('save'); 0`);
    await t.until(`!FT.app.tree.dirty`);
    const text = fs.readFileSync(t.tree, 'utf8').replace(/\r\n/g, '\n');
    assert.ok(text.startsWith('\uFEFF0 HEAD\n') && text.includes(`\n0 @${fid}@ FAM\n1 RESN CONFIDENTIAL\n`) && text.includes('\n1 BURI Y\n2 SDATE 1 JAN 1700\n2 RESN CONFIDENTIAL\n'));
    assert.match(text, /\n1 SOUR FamilyTree\n2 VERS \d+\.\d+/);
    assert.doesNotMatch(text, /\n2 VERS 1\.0\n/);
  },

  async 'opening something that is not a tree'(t) {
    await ready(t);
    t.answers.push({ filePaths: [path.join(t.dir, 'readme.txt')] });
    await t.js(`FT.app.command('open'); 0`);
    await t.until(`document.querySelector('.toast')`);
    assert.match(await t.js(`document.querySelector('.toast').textContent`), /^Not a family tree file/);
    assert.ok(await t.js(`FT.app.tree.count > 1`));
  },

  async 'the Name List fits the window'(t) {
    await ready(t);
    t.win.setContentSize(1904, 967);
    await t.until(`innerWidth === 1904`);
    // A new user gets these; the widest list anyone has without changing anything is the standard one up to 1.1.0
    await t.js(`FT.app.go('I1', 'namelist'); 0`);
    const cols = `[FT.app.viewState.namelist.cols.join(' '), [...document.querySelectorAll('.nl-wrap th')].filter(x => x.scrollWidth > x.clientWidth).length, document.querySelector('.nl-wrap').scrollWidth - document.querySelector('.nl-wrap').clientWidth]`;
    assert.deepStrictEqual(await t.js(cols), ['id name sex birthDate birthPlace deathDate deathPlace age', 0, 0]);
    t.win.setContentSize(1280, 720);
    await t.until(`innerWidth === 1280`);
    await t.js(`FT.app.render()`);
    assert.deepStrictEqual(await t.js(cols), ['id name sex birthDate birthPlace deathDate deathPlace age', 0, 0]);
    t.win.setContentSize(1904, 967);
    await t.until(`innerWidth === 1904`);
    await t.js(`FT.app.viewState.namelist.cols = ['name', 'sex', 'birthDate', 'birthPlace', 'deathDate', 'deathPlace', 'marriages', 'id']; FT.app.render()`);
    const m = await t.js(`(() => {
      const main = document.querySelector('#main'), wrap = document.querySelector('.nl-wrap'), cut = (x) => x.scrollWidth > x.clientWidth;
      const col = (name) => [...wrap.querySelectorAll('thead th')].findIndex(x => x.textContent.startsWith(name));
      const cells = (name) => [...wrap.querySelectorAll('tbody tr')].map(r => r.cells[col(name)]);
      return { page: main.scrollHeight - main.clientHeight, sideways: wrap.scrollWidth - wrap.clientWidth,
        ids: cells('ID').filter(cut).length, dates: cells('Birth date').filter(cut).filter(c => c.textContent.length < 13).length,
        comma: cells('Name').filter(c => /^[^\\p{L}(]*,/u.test(c.textContent)).length, noName: cells('Name').some(c => c.textContent.includes('(no name)')),
        married: wrap.querySelector('tr.sel').cells[col('Marriages')].textContent };
    })()`);
    assert.deepStrictEqual(m, { page: 0, sideways: 0, ids: 0, dates: 0, comma: 0, noName: true, married: 'Silas Whitmore, 1986, Port Sable, Westmark, Fictland' });
  },

  async 'the Name List with your own columns'(t) {
    await ready(t);
    t.win.setContentSize(1904, 967);
    await t.until(`innerWidth === 1904`);
    await t.wait(400); // the list is drawn again shortly after a change of size
    const cols = ['id', 'name', 'birthDate', 'birthPlace', 'chrPlace', 'deathDate', 'deathPlace', 'burialPlace', 'father', 'mother', 'marriages', 'spouse', 'tags'];
    const widths = `[...document.querySelectorAll('.nl-wrap thead th')].map(x => Math.round(x.getBoundingClientRect().width))`;
    const across = `document.querySelector('.nl-wrap').scrollLeft`;
    await t.js(`FT.app.viewState.namelist = { marrCols: true, cols: ${JSON.stringify(cols)} }; FT.app.go('I1', 'namelist'); 0`);

    // Not squeezed to fit: a column is as wide as what is in it (up to 320), and the list scrolls sideways
    const natural = await t.js(widths);
    assert.strictEqual(natural[10], 320, String(natural));
    assert.ok(natural.reduce((a, b) => a + b, 0) > 2400 && natural.every((w, i) => i === 0 || w >= 90), String(natural));
    assert.deepStrictEqual(await t.js(`FT.app.viewState.namelist.cols`), cols);

    // Choosing someone keeps the place, sideways too
    await t.js(`document.querySelector('.nl-wrap').scrollLeft = 500`);
    await t.until(`FT.app._nlScrollX === 500`);
    await t.js(`document.querySelectorAll('.nl-wrap tbody tr')[3].click()`);
    assert.strictEqual(await t.js(across), 500);
    await t.js(`document.querySelector('.nl-wrap tr.sel').focus({ preventScroll: true })`);
    await t.key('ArrowDown');
    assert.strictEqual(await t.js(across), 500);

    // Dragging one column changes that one only, and it stays after a redraw
    await t.js(`{ const grip = document.querySelectorAll('.nl-wrap .col-resize')[3], ev = (type, x) => new MouseEvent(type, { clientX: x, button: 0, bubbles: true });
      grip.dispatchEvent(ev('mousedown', 100)); document.dispatchEvent(ev('mousemove', 180)); document.dispatchEvent(ev('mouseup', 180)); 0 }`);
    const dragged = natural.map((w, i) => i === 3 ? w + 80 : w);
    assert.deepStrictEqual(await t.js(widths), dragged);
    await t.js(`FT.app.go('I2'); 0`);
    assert.deepStrictEqual(await t.js(widths), dragged);
    assert.strictEqual(await t.js(across), 500);
  },

  async 'the Name List from the keyboard'(t) {
    await ready(t);
    await t.js(`FT.app.go('I1', 'namelist'); document.querySelector('.nl-wrap tr.sel').focus(); 0`);
    t.win.setContentSize(1300, 800); // redraws the list, which must not lose the place
    await t.until(`innerWidth === 1300`);
    await t.wait(400);
    const row = `document.querySelector('.nl-wrap tr.sel').sectionRowIndex`;
    const at = await t.js(row);
    await t.key('ArrowDown');
    await t.key('ArrowDown');
    assert.deepStrictEqual(await t.js(`[${row}, document.activeElement.matches('tr.sel')]`), [at + 2, true]);
    await t.key('End');
    assert.strictEqual(await t.js(row), await t.js(`FT.app.tree.count - 1`));
    const last = await t.js(`FT.app.current`);
    await t.key('Enter');
    assert.deepStrictEqual(await t.js(`[FT.app.current, FT.app.view]`), [last, 'family']);

    // A heading sorts with Enter, and keeps its place
    await t.js(`FT.app.setView('namelist'); document.querySelectorAll('.nl-wrap th')[1].focus(); 0`);
    await t.key('Enter');
    assert.deepStrictEqual(await t.js(`[document.activeElement.getAttribute('aria-sort'), document.activeElement.tagName]`), ['descending', 'TH']);
  },

  async 'the Pedigree fits the window'(t) {
    await ready(t);
    for (const [w, ht, most] of [[1904, 967, 7], [1280, 720, 5]]) {
      t.win.setContentSize(w, ht);
      await t.until(`innerWidth === ${w}`);
      for (const g of [3, 4, 5, 6, 7]) {
        const m = await t.js(`(() => {
          FT.app.viewState.pedigree = { gens: ${g} };
          FT.app.go('I1', 'pedigree'); FT.app.render();
          const main = document.querySelector('#main'), root = document.querySelector('.pbox.root').getBoundingClientRect();
          return { over: main.scrollHeight - main.clientHeight, sideways: main.scrollWidth - main.clientWidth, seen: root.bottom < innerHeight,
            place: document.querySelector('.pbox.root').textContent.includes('Elmsworth') };
        })()`);
        const what = JSON.stringify([w, ht, g, m]);
        if (g <= most) assert.deepStrictEqual([m.over, m.sideways], [0, 0], what);
        assert.ok((m.seen || g > most) && m.place, what);
      }
    }
  },

  async 'the Pedigree: arrows, details and seven generations'(t) {
    await ready(t);
    t.win.setContentSize(1904, 967);
    await t.until(`innerWidth === 1904`);
    await t.wait(400); // the chart is drawn again for the new size
    // Pointing at someone shows their details inside the window, without scroll bars, whoever it is
    for (const g of [6, 7]) {
      const bad = await t.js(`(async () => {
        const later = window.setTimeout; // the details wait a moment before showing: not here
        FT.app.viewState.pedigree = { gens: ${g} }; FT.app.go('I1', 'pedigree'); FT.app.render();
        const main = document.querySelector('#main'), bad = [];
        for (const b of document.querySelectorAll('.pbox:not(.blank)')) {
          window.setTimeout = (f) => later(f, 0);
          b.dispatchEvent(new MouseEvent('mouseenter'));
          window.setTimeout = later;
          await new Promise(r => later(r, 5));
          const c = document.querySelector('.ped-card').getBoundingClientRect();
          if (c.left < 0 || c.top < 0 || c.right > innerWidth || c.bottom > innerHeight || main.scrollWidth > main.clientWidth || main.scrollHeight > main.clientHeight) bad.push(b.dataset.slot);
          b.dispatchEvent(new MouseEvent('mouseleave'));
        }
        return bad;
      })()`);
      assert.deepStrictEqual(bad, [], g + ' generations');
    }

    // The arrow after the last generation moves the chart one generation along that line
    const m = await t.js(`(() => {
      const arrow = document.querySelector('[data-more]'), n = +arrow.dataset.more, first = n >> 5;
      const T = FT.app.tree, parents = T.primaryParents('I1'), parent = (first === 2 ? parents.father : parents.mother).id;
      const who = () => [...document.querySelectorAll('.pbox:not(.blank) .n')].map(x => x.textContent.trim());
      const name = document.querySelector('.pbox[data-slot="' + n + '"] .n').textContent.trim();
      arrow.click();
      return { at: FT.app.current, parent, there: who().includes(name) };
    })()`);
    assert.deepStrictEqual([m.at, m.there], [m.parent, true]);

    // Seven generations in a small window: ask first
    t.win.setContentSize(1100, 700);
    await t.until(`innerWidth === 1100`);
    await t.js(`FT.app.viewState.pedigree.gens = 5; FT.app.render(); 0`);
    await t.click('7');
    assert.deepStrictEqual(await t.dialogs(), ['Show 7 generations?']);
    await t.click('Cancel');
    await t.wait(50);
    assert.strictEqual(await t.js(`FT.app.viewState.pedigree.gens`), 5);
    await t.click('7');
    await t.click('Show 7 generations');
    await t.until(`FT.app.viewState.pedigree.gens === 7`);
  },

  async 'photos in the Pedigree and Family views'(t) {
    await ready(t);
    t.win.setContentSize(1280, 800);
    await t.until(`innerWidth === 1280`);
    await t.wait(400); // the chart is drawn again for the new size
    const tree = await t.js(`JSON.stringify(FT.app.tree.data)`), shown = `[...document.querySelectorAll('.photo-under, .photo-left')].map(x => x.dataset.drag)`;
    const draw = (pid, gens) => t.js(`FT.app.viewState.pedigree = { gens: ${gens} }; FT.app.go('${pid}', 'pedigree'); FT.app.render(); 0`);
    const tick = (key) => t.js(`document.querySelector('.set-dialog [data-key="${key}"]').click(); 0`);
    const missing = await t.js(`FT.app.tree.people().find(p => (p.tags || []).includes('Test: missing photo file')).id`);

    // Off to start with in Pedigree, and on in Family
    await draw('I1', 4);
    assert.strictEqual(await t.js(`document.querySelectorAll('.ped-photo').length`), 0);
    await t.js(`FT.app.go('I1', 'family'); 0`);
    assert.strictEqual(await t.js(`document.querySelectorAll('.card-photo').length`), 1);

    // Both change straight away
    await t.js(`FT.app.command('settings'); [...document.querySelectorAll('.set-tabs button')].find(b => b.textContent === 'Display').click(); 0`);
    await tick('photosFamily');
    await t.until(`!document.querySelector('.card-photo')`);
    await tick('photosPedigree');
    await t.click('Close');
    await t.js(`FT.app.tree.change('Test', () => { const x = FT.app.tree, pf = x.primaryParents('I1'); pf.father.media = [{ id: 'M1' }]; pf.mother.media = [{ id: 'M3' }]; }); 0`);
    const father = await t.js(`FT.app.tree.primaryParents('I1').father.id`);

    // Inside the box, beside the name. One whose file is missing leaves no gap
    for (const g of [3, 4, 5]) {
      await draw('I1', g);
      await t.until(`${shown}.length === 2`);
      await t.wait(100);
      const m = await t.js(`[...document.querySelectorAll('.pbox:not(.blank)')].slice(0, 3).map(b => { const i = b.matches('.photo-under, .photo-left') && b.querySelector('.ped-photo'), r = b.getBoundingClientRect(), x = i && i.getBoundingClientRect();
        const apart = (e) => { const q = e.getBoundingClientRect(); return q.left >= x.right || q.top >= x.bottom || q.bottom <= x.top; };
        return { id: b.dataset.drag, has: !!i, fits: !x || (x.left >= r.left && x.top >= r.top && x.bottom <= r.bottom && [...b.querySelectorAll('.n, .y')].every(apart)) }; })`);
      assert.deepStrictEqual(m.map(x => [x.fits, x.has]), [[true, true], [true, true], [true, false]], g + ' generations ' + JSON.stringify(m));
      assert.deepStrictEqual(await t.js(shown), ['I1', father]);
      assert.strictEqual(await t.js(`[...document.querySelectorAll('.pbox:not(.blank)')].filter(b => [...b.querySelectorAll('.n, .y')].some(x => x.getBoundingClientRect().bottom > b.getBoundingClientRect().bottom - 1 || x.getBoundingClientRect().top < b.getBoundingClientRect().top + 1)).length`), 0, 'no line is cut off at the top or bottom');
      // A name has as much room as without a photo, and dates and places end with a whole part
      assert.strictEqual(await t.js(`document.querySelector('.pbox.root .n').clientWidth === document.querySelector('.pbox[data-slot="3"] .n').clientWidth`), true);
      assert.deepStrictEqual(await t.js(`[...document.querySelectorAll('.pbox .y[data-ways]')].filter(y => y.scrollWidth > y.clientWidth && y.textContent !== JSON.parse(y.dataset.ways).pop()).map(y => y.textContent)`), []);
      assert.deepStrictEqual(await t.js(`(() => { const x = document.querySelector('#main'); return [x.scrollHeight - x.clientHeight, x.scrollWidth - x.clientWidth]; })()`), [0, 0], g + ' generations');
    }
    await draw(missing, 4);
    await t.wait(200);
    assert.strictEqual(await t.js(`document.querySelectorAll('.photo-under, .photo-left').length`), 0);
    // No room in a box of one line
    await draw('I1', 7);
    assert.strictEqual(await t.js(`document.querySelectorAll('.pbox.one-line .ped-photo').length`), 0);
    await t.js(`FT.app.tree.undo(); 0`);
    assert.strictEqual(await t.js(`JSON.stringify(FT.app.tree.data)`), tree);
  },

  async 'every text box has an X that deletes its text'(t) {
    await ready(t);
    t.win.setContentSize(1280, 800);
    await t.until(`innerWidth === 1280`);
    t.win.webContents.debugger.attach(); // a hidden window never has the focus: this one acts as if it does
    await t.win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
    const BOX = 'input:not([type]), input[type=text], input[type=search], input[type=number], textarea';
    /** Click where the X is, as a person would */
    const clickX = async (el) => {
      const at = await t.js(`{ const b = ${el}; b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); ({ x: Math.round(r.right - 12), y: Math.round(b.tagName === 'TEXTAREA' ? r.top + 13 : r.top + r.height / 2) }) }`);
      t.win.webContents.sendInputEvent({ type: 'mouseMove', ...at });
      for (const type of ['mouseDown', 'mouseUp']) t.win.webContents.sendInputEvent({ type, ...at, button: 'left', clickCount: 1 });
      await t.wait(60);
    };
    /** Fill each box on the screen and clear it with its X */
    const all = async (where, atLeast, pause) => {
      const list = `[...document.querySelectorAll('${where}')].flatMap(x => [...x.querySelectorAll('${BOX}')]).filter(x => x.offsetWidth && !x.disabled && !x.readOnly)`, n = await t.js(list + '.length');
      assert.ok(n >= atLeast, where + ': ' + n + ' boxes');
      for (let i = 0; i < n; i++) {
        if (pause) await t.wait(pause); // the Name List makes its boxes again after a change
        await t.js(`window.boxes = ${list}; 0`);
        const b = `window.boxes[${i}]`, what = where + ' ' + await t.js(b + '.outerHTML');
        const look = `getComputedStyle(${b}).backgroundImage !== 'none'`;
        await t.js(`${b}.focus(); ${b}.value = ''; 0`);
        assert.strictEqual(await t.js(look), false, 'no X when empty: ' + what);
        await t.js(`${b}.value = '12'; 0`);
        assert.strictEqual(await t.js(look), true, 'an X: ' + what);
        await clickX(b);
        assert.deepStrictEqual(await t.js(`[${b}.value, document.activeElement === ${b}]`), ['', true], what);
      }
    };

    // The Name List: the list follows
    await t.js(`FT.app.setView('namelist'); 0`);
    const count = `document.querySelector('#main h1 .muted').textContent`, everyone = await t.js(count), name = `document.querySelector('[data-focus-key=nl-text]')`;
    await t.type('[data-focus-key=nl-text]', 'har');
    await t.until(`${count} !== ${JSON.stringify(everyone)}`);
    await clickX(name);
    await t.until(`${count} === ${JSON.stringify(everyone)}`);
    // Clicking in the text itself only puts the cursor there
    await t.type('[data-focus-key=nl-text]', 'har');
    await clickAt(t, name);
    assert.strictEqual(await t.js(name + '.value'), 'har');
    // Ctrl+Z brings the text back
    await t.js(`${name}.select(); document.execCommand('insertText', false, 'hart'); 0`);
    await t.wait(400);
    await clickX(name);
    assert.strictEqual(await t.js(name + '.value'), '');
    await t.js(`document.execCommand('undo'); 0`);
    assert.strictEqual(await t.js(name + '.value'), 'hart');
    await clickX(name);
    await t.until(`${count} === ${JSON.stringify(everyone)}`);

    await all('#main .nl-filters', 4, 500);
    await editInline(t);
    await all('#side', 1);
    await all('#main', 12);
    // Notes have one among their buttons
    await t.click('Cancel');
    await t.wait(200);
    if ((await t.dialogs()).length) await t.click('Discard');
    await t.js(`FT.app.editPerson('I1'); 0`);
    await t.js(`[...document.querySelectorAll('.overlay .iconbtn')].find(b => b.title === 'Add a note').click(); window.note = document.activeElement; 0`);
    const area = 'window.note', x = `${area}.closest('.note-box').querySelector('.note-x')`;
    await t.js(`${area}.focus(); getSelection().selectAllChildren(${area}); document.execCommand('insertText', false, 'One'); document.execCommand('insertUnorderedList'); document.execCommand('insertParagraph'); document.execCommand('insertText', false, 'Two'); 0`);
    assert.deepStrictEqual(await t.js(`[${area}.textContent.length, ${area}.querySelectorAll('li').length, ${x}.hidden]`), [6, 2, false]);
    await clickAt(t, x);
    assert.deepStrictEqual(await t.js(`[${area}.textContent, ${area}.querySelectorAll('li').length, ${x}.hidden, document.activeElement === ${area}]`), ['', 0, true, true]);
    // In a large box it is in the corner, where it is clicked
    await t.js(`{ const x = document.querySelector('.overlay textarea'); x.focus(); x.value = 'Tall'; 0 }`);
    assert.strictEqual(await t.js(`getComputedStyle(document.querySelector('.overlay textarea')).backgroundPosition`), 'calc(100% - 7px) 8px');
    await clickX(`document.querySelector('.overlay textarea')`);
    assert.strictEqual(await t.js(`document.querySelector('.overlay textarea').value`), '');
    await t.click('Cancel');
    await t.wait(200);
    if ((await t.dialogs()).length) await t.click('Discard');
    await t.until(`!document.querySelector('.overlay')`);
    for (const [cmd, n] of [['findEverywhere', 1], ['advancedSearch', 1]]) {
      await t.js(`FT.app.command('${cmd}'); 0`);
      await t.until(`document.querySelector('.overlay')`);
      await all('.overlay', n);
      await t.js(`document.querySelector('.overlay header .x').click(); 0`);
      await t.until(`!document.querySelector('.overlay')`);
    }
    await t.js(`FT.app.command('problems'); 0`);
    await t.until(`document.querySelector('.overlay')`);
    await t.click('Options…');
    // A box that can't be empty goes back to what it was, as when its text is deleted by hand
    const limit = `document.querySelector('.prob-options [data-key=deathAge]')`, was = await t.js(limit + '.value');
    await clickX(limit);
    assert.strictEqual(await t.js(limit + '.value'), '');
    await t.js(`document.activeElement.blur(); 0`);
    assert.strictEqual(await t.js(limit + '.value'), was);
  },

  async 'the Family view: one click shows details, two go there'(t) {
    await ready(t);
    await t.js(`FT.app.go('I159', 'family'); 0`);
    const look = `({ main: FT.app.current, chosen: FT.app.selected, info: document.querySelector('.fam-info').textContent,
      people: [...document.querySelectorAll('.fam-top [data-pid], .fam-spouses [data-pid]')].map(x => x.dataset.pid), top: document.querySelector('.fam-spouses').getBoundingClientRect().top })`;
    const row = (id) => `document.querySelector('.fam-spouses [data-pid="${id}"]')`;
    const before = await t.js(look);
    await t.js(`${row('I162')}.click(); 0`);
    const after = await t.js(look);
    assert.deepStrictEqual([after.main, after.chosen, after.people, after.top], ['I159', 'I162', before.people, before.top]);
    assert.ok(after.info.includes(await t.js(`FT.app.tree.displayName('I162')`)) && after.info !== before.info);
    // Other views are about whoever is highlighted
    await t.js(`FT.app.setView('individual'); 0`);
    assert.strictEqual(await t.js(`FT.app.current`), 'I162');
    await t.js(`FT.app.go('I159', 'family'); 0`);
    await t.js(`${row('I162')}.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); 0`);
    assert.deepStrictEqual(await t.js(`[FT.app.current, FT.app.view]`), ['I162', 'family']);
    assert.ok(await t.js(`!!${row('I159')}`));
    // The same from the keyboard
    await t.js(`${row('I159')}.focus(); 0`);
    await t.key(' ');
    assert.deepStrictEqual(await t.js(`[FT.app.current, FT.app.selected]`), ['I162', 'I159']);
    await t.js(`${row('I159')}.focus(); 0`);
    await t.key('Enter');
    assert.strictEqual(await t.js(`FT.app.current`), 'I159');
  },

  async 'the Tree view'(t) {
    await ready(t);
    t.win.setContentSize(1400, 860);
    await t.until(`innerWidth === 1400 && innerHeight === 860`);
    t.win.webContents.debugger.attach('1.3'); // no gliding: it needs a window that is on the screen
    await t.win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await t.js(`FT.app.command('view', 'tree'); 0`);
    const look = (id) => t.js(`FT.Views.tree.look('${id}')`);
    const mouse = async (id, clicks = 1, button = 'left') => {
      const { x, y } = await look(id), at = { x: Math.round(x), y: Math.round(y) };
      t.win.webContents.sendInputEvent({ type: 'mouseMove', ...at });
      for (let i = 1; i <= clicks; i++) for (const type of ['mouseDown', 'mouseUp']) t.win.webContents.sendInputEvent({ type, ...at, button, clickCount: i });
    };
    const kid = await t.js(`FT.app.tree.allChildren('I1')[0].id`), spouse = await t.js(`FT.app.tree.spouseFamilies('I1')[0].spouse.id`);
    const start = await look('I1');
    assert.deepStrictEqual([start.root, start.zoom], ['I1', 1]);

    // A click selects someone and moves nothing; the box says how they are related, and Back goes back
    await mouse(kid);
    await t.until(`FT.app.current === '${kid}'`);
    const after = await look('I1');
    assert.deepStrictEqual([after.x, after.y, after.root], [start.x, start.y, 'I1']);
    assert.match(await t.js(`document.querySelector('.tree-who').textContent`), /’s (son|daughter|child)/);
    assert.strictEqual(await t.js(`document.querySelector('.sb-row.sel').dataset.pid`), kid);
    await t.js(`FT.app.command('back'); 0`);
    assert.strictEqual(await t.js(`FT.app.current`), 'I1');

    // Pointing at someone tells more; two clicks centre the tree on them, and a button goes back
    await t.wait(500); // (not a double click with the one before)
    t.win.webContents.sendInputEvent({ type: 'mouseMove', x: 5, y: 5 });
    const s = await look(spouse);
    t.win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(s.x), y: Math.round(s.y) });
    await t.until(`getComputedStyle(document.querySelector('.tree-tip')).display === 'block'`);
    assert.ok((await t.js(`document.querySelector('.tree-tip').textContent`)).includes(await t.js(`FT.app.tree.displayName('${spouse}')`)));
    // Their close family stands out: partners, parents and children, and nobody else
    await t.until(`(FT.Views.tree.look('I1').close || []).length`);
    assert.deepStrictEqual((await look('I1')).close.sort(), await t.js(`{ const T = FT.app.tree, s = '${spouse}'; [...new Set([s, ...T.parentFamilies(s).flatMap(x => [x.father, x.mother]).filter(Boolean).map(p => p.id), ...T.spouseFamilies(s).flatMap(x => [x.spouse && x.spouse.id, ...x.family.children]).filter(Boolean)])].sort() }`));
    t.win.webContents.sendInputEvent({ type: 'mouseMove', x: 5, y: 5 });
    await t.until(`!FT.Views.tree.look('I1').close`);
    // The zoom buttons are not on the chart
    assert.strictEqual(await t.js(`document.querySelectorAll('.tree-area button:not(.tree-who button)').length`), 0);
    await mouse(spouse, 2);
    await t.until(`FT.Views.tree.look('I1').root === '${spouse}'`);
    assert.strictEqual(await t.js(`FT.app.current`), spouse);
    await t.js(`[...document.querySelectorAll('.tree-head button')].find(b => b.textContent.startsWith('Back to')).click(); 0`);
    assert.deepStrictEqual([(await look('I1')).root, await t.js(`FT.app.current`)], ['I1', 'I1']);

    // The keyboard: arrows move about without selecting, Enter selects, and the canvas keeps the keyboard
    await t.js(`document.querySelector('.tree-area canvas').focus(); 0`);
    await t.key('ArrowRight');
    const { hover } = await look('I1');
    assert.ok(hover && hover !== 'I1' && (await t.js(`document.querySelector('.tree-area .sr-only').textContent`)).length > 3);
    assert.strictEqual(await t.js(`FT.app.current`), 'I1');
    await t.key('Enter');
    assert.deepStrictEqual(await t.js(`[FT.app.current, document.activeElement.tagName]`), [hover, 'CANVAS']);
    await t.key('+');
    assert.ok((await look('I1')).zoom > 1);
    await t.key('0');
    assert.ok((await look('I1')).zoom < 0.7, 'the whole tree');

    // Fewer people: anyone left out is said to be, with a way to show them
    const aunt = await t.js(`(() => { const T = FT.app.tree, l = FT.TreeLayout.layout(T, 'I1', 'direct'); return [...FT.TreeLayout.layout(T, 'I1', 'all').nodes.keys()].find(x => !l.nodes.has(x)); })()`);
    await t.click('Ancestors and descendants');
    const few = await look('I1');
    assert.ok(few.people < start.people);
    await t.js(`FT.app.jumpTo('${aunt}'); 0`);
    assert.match(await t.js(`document.querySelector('.tree-who').textContent`), /Not in this view/);
    await t.click('Show everyone');
    assert.strictEqual((await look(aunt)).people, start.people);
    assert.strictEqual(await t.js(`JSON.parse(localStorage.getItem('ft.viewState')).tree.show`), 'all');

    // Someone with no link to the primary individual gets a tree of their own
    await t.js(`FT.app.jumpTo('I192'); 0`);
    assert.strictEqual((await look('I192')).root, 'I192');
    await t.js(`FT.app.jumpTo('I1'); 0`);
    assert.strictEqual((await look('I1')).root, 'I1');

    // A change is drawn straight away, and nobody else moves; undo too. The place and zoom are kept while in another view
    const here = await look('I1');
    await t.js(`{ const T = FT.app.tree; T.addChild(T.spouseFamilies('I1')[0].fam, T.addPerson({ names: [{ type: 'birth', given: 'New', surname: 'Example' }] })); 0 }`);
    const more = await look('I1');
    assert.deepStrictEqual([more.people, Math.round(more.x), Math.round(more.y)], [here.people + 1, Math.round(here.x), Math.round(here.y)]);
    await t.js(`FT.app.command('undo'); FT.app.command('undo'); FT.app.setView('family'); FT.app.setView('tree'); 0`);
    const back = await look('I1');
    assert.deepStrictEqual([back.people, Math.round(back.x), back.zoom], [here.people, Math.round(here.x), here.zoom]);

    // On paper the background is white, whatever its colour is on the screen
    const corner = () => t.js(`(() => { const c = document.querySelector('.tree-area canvas'); return [...c.getContext('2d').getImageData(c.width - 3, c.height - 3, 1, 1).data].slice(0, 3); })()`);
    await t.js(`FT.Prefs.values.chartColor = '#1b3a2a'; FT.Prefs.apply(); FT.app.render(); 0`);
    assert.deepStrictEqual(await corner(), [27, 58, 42]);
    await t.js(`dispatchEvent(new Event('beforeprint')); 0`);
    assert.deepStrictEqual(await corner(), [255, 255, 255]);
    await t.js(`dispatchEvent(new Event('afterprint')); 0`);
    assert.deepStrictEqual(await corner(), [27, 58, 42]);
  },

  async 'the list of names at the side'(t) {
    await ready(t);
    await t.js(`FT.app.go('I1', 'pedigree'); 0`);
    const rows = `[...document.querySelectorAll('.sb-row')].map(x => x.dataset.pid)`, shown = `getComputedStyle(document.querySelector('#side')).display !== 'none'`;
    assert.strictEqual((await t.js(rows)).length, await t.js(`FT.app.tree.count`));
    assert.strictEqual(await t.js(`document.querySelector('.sb-row.sel').dataset.pid`), 'I1');
    await t.type('#sb-search', 'keziah');
    assert.deepStrictEqual(await t.js(rows), ['I134']);
    await t.key('Enter');
    assert.strictEqual(await t.js(`FT.app.current`), 'I134');
    await t.key('Escape');
    await t.click('Recent');
    assert.ok((await t.js(rows)).includes('I134'));
    await t.click('Bookmarks');
    assert.deepStrictEqual((await t.js(rows)).sort(), (await t.js(`FT.app.tree.data.bookmarks`)).sort());
    await t.click('Everyone');

    // Dragging its edge changes its width, and the chart takes what is left; it is remembered
    const width = `document.querySelector('#side').getBoundingClientRect().width`;
    const was = await t.js(width);
    await t.js(`{ const ev = (type, x) => new MouseEvent(type, { clientX: x, button: 0, bubbles: true }), g = document.querySelector('.sb-grip');
      g.dispatchEvent(ev('mousedown', 500)); document.dispatchEvent(ev('mousemove', 440)); document.dispatchEvent(ev('mouseup', 440)); 0 }`);
    assert.strictEqual(await t.js(width), was + 60);
    assert.strictEqual(await t.js(`JSON.parse(localStorage.getItem('ft.sidebar')).w`), was + 60);

    // Hidden and shown again; the Name List has the whole window
    await t.js(`FT.app.command('names'); 0`);
    assert.strictEqual(await t.js(shown), false);
    await t.js(`FT.app.command('names'); 0`);
    assert.strictEqual(await t.js(shown), true);
    await t.js(`FT.app.setView('namelist'); 0`);
    assert.strictEqual(await t.js(shown), false);
  },

  async 'sources'(t) {
    await ready(t);
    // Add one to a birth, describing the source on the way
    await t.js(`FT.app.go('I1', 'individual'); document.querySelector('.src-mark.none').click(); 0`);
    await t.click('New source…');
    await t.type('.overlay input[placeholder^="e.g. Parish register"]', 'Letters to the example');
    await t.js(`[...document.querySelectorAll('.overlay')].pop().querySelector('select').value = 'Letter'; [...document.querySelectorAll('.overlay')].pop().querySelectorAll('select')[1].value = '3'; 0`);
    await t.click('Create source');
    await t.type('.overlay input[placeholder^="e.g. page"]', 'letter 2');
    assert.strictEqual(await t.js(`FT.app.tree.sources().some(s => s.title === 'Letters to the example')`), false, 'nothing is added until the end');
    // Closing with something typed asks first
    await t.key('Escape');
    assert.strictEqual((await t.dialogs()).length, 2);
    await t.key('Escape');
    await t.click('Add source');
    await t.until(`!document.querySelector('.overlay')`);
    const cited = `FT.app.tree.birth(FT.app.tree.person('I1')).citations`;
    const [c] = await t.js(cited);
    assert.strictEqual(c.quality, '3', 'a new use starts with the quality of the source');
    assert.deepStrictEqual([c.page, await t.js(`FT.app.tree.source('${c.source}').title`), await t.js(`FT.app.tree.source('${c.source}').type`)], ['letter 2', 'Letters to the example', 'Letter']);

    // Editing the person keeps it
    await t.js(`FT.app.editPerson('I1'); 0`);
    await t.type('.overlay ' + GIVEN, 'Typed');
    await t.click('Save');
    await t.until(`${given} === 'Typed'`);
    assert.deepStrictEqual(await t.js(cited), [c]);

    // A note moves into a source, and one undo puts it back
    await t.js(`FT.app.go('I134', 'individual'); window.notes = JSON.stringify(FT.app.tree.person('I134').notes); FT.Sources.moveNote(FT.app, 'I134', { note: 1 }); 0`);
    await t.js(`document.querySelector('.overlay .picker-list .item').click(); 0`);
    await t.click('Move to source');
    await t.until(`!document.querySelector('.overlay')`);
    assert.deepStrictEqual(await t.js(`[FT.app.tree.person('I134').notes.length, FT.app.tree.person('I134').citations.pop().text]`), [1, 'Shared note used by two people\nwith a second line']);
    await t.js(`FT.app.command('undo'); 0`);
    assert.ok(await t.js(`JSON.stringify(FT.app.tree.person('I134').notes) === notes`));

    // The list of sources: search, open, see where it is used, delete
    await t.js(`FT.app.setView('sources'); 0`);
    await t.type('#main input[type=search]', 'vicar');
    assert.strictEqual(await t.js(`document.querySelector('.src-title').textContent`), 'Parish register of Elmsworth');
    assert.match(await t.js(`document.querySelector('.src-detail').textContent`), /Used by \(5\)/);
    await t.click('Delete…');
    await t.click('Delete');
    await t.until(`!FT.app.tree.source('S1')`);
  },

  async 'source templates'(t) {
    await ready(t);
    const top = `[...document.querySelectorAll('.overlay')].pop()`, field = (key, text) => t.type(`.tpl-side [data-field="${key}"]`, text), box = (key) => t.js(`document.querySelector('.src-dialog [data-help=${key}]').querySelector('.f').value`);
    await t.js(`FT.app.go('I1', 'individual'); document.querySelector('.src-mark.none').click(); 0`);
    await t.click('New source…');
    await t.click('Use template…');
    assert.strictEqual((await t.dialogs()).pop(), 'Source templates');
    await t.click('Use template');
    assert.match(await t.js(`document.querySelector('.toast.err').textContent`), /Choose a template\./);
    // Found by another word for it, and chosen with Enter
    await t.type('.tpl-pick input', 'household');
    assert.deepStrictEqual(await t.js(`[...document.querySelectorAll('.tpl-list .item')].map(x => x.textContent)`), ['Census']);
    await t.key('Enter');
    await field('year', '1881');
    await t.click('Use template');
    assert.match(await t.js(`[...document.querySelectorAll('.toast.err')].pop().textContent`), /Enter: Country/);
    await field('country', 'Fictland');
    await field('repo', 'Fictland Records Online');
    assert.strictEqual(await t.js(`document.querySelector('.tpl-preview').textContent`), 'Preview1881 census of Fictland. Fictland Records Online.');
    await t.click('Use template');
    await t.until(`document.querySelectorAll('.overlay').length === 2`);
    assert.deepStrictEqual([await box('type'), await box('title'), await box('author'), await box('repoName')], ['Census', '1881 census of Fictland', '', 'Fictland Records Online']);
    // Opened again, it has what was typed; and it asks before replacing something typed in the form itself
    await t.click('Use template…');
    assert.strictEqual(await t.js(`document.querySelector('.tpl-side [data-field=year]').value`), '1881');
    await field('place', 'Elmsworth');
    await t.click('Use template');
    await t.until(`document.querySelector('.src-dialog [data-help=title] .f').value === '1881 census of Fictland, Elmsworth'`);
    await t.type('.src-dialog [data-help=title] .f', 'My own title');
    await t.click('Use template…');
    await t.click('Use template');
    await t.until(`/^Replace/.test([...document.querySelectorAll('.overlay header span')].pop().textContent)`);
    await t.click('Cancel');
    assert.strictEqual(await box('title'), 'My own title');
    await t.click('Create source');
    await t.until(`document.querySelectorAll('.overlay').length === 1`);

    // The parts of an entry in a census, or the one box they are kept in
    const page = `.overlay input[placeholder^="e.g. page"]`, part = (label, text) => t.type(`.src-parts [data-part="${label}"]`, text);
    const shown = `[...document.querySelectorAll('.src-entry .src-row, .src-parts')].map(x => x.offsetParent !== null)`;
    assert.deepStrictEqual(await t.js(shown), [false, true]);
    assert.deepStrictEqual(await t.js(`[...document.querySelectorAll('.src-parts label')].map(x => x.textContent)`), ['District', 'Folio', 'Page', 'Household', 'Line']);
    await part('Line', '4');
    await part('Folio', '12');
    assert.strictEqual(await t.js(`document.querySelector('${page}').value`), 'Folio: 12, Line: 4');
    await t.click('Use one field');
    assert.deepStrictEqual(await t.js(shown), [true, false]);
    await t.type(page, 'Folio: 13, Line: 4, Page: 2');
    assert.deepStrictEqual(await t.js(`[...document.querySelectorAll('.src-parts input')].map(x => x.value)`), ['', '13', '2', '', '4']);
    await t.click('Use separate fields');
    assert.deepStrictEqual(await t.js(shown), [false, true]);
    await t.click('Add source');
    await t.until(`!document.querySelector('.overlay')`);
    const c = await t.js(`FT.app.tree.birth(FT.app.tree.person('I1')).citations[0]`);
    assert.deepStrictEqual([c.page, await t.js(`FT.app.tree.source('${c.source}').title`)], ['Folio: 13, Line: 4, Page: 2', 'My own title']);
  },

  async 'a picture of one entry, and copying a source to other things'(t) {
    await ready(t);
    const birth = `FT.app.tree.birth(FT.app.tree.person('I19'))`;
    await t.js(`FT.app.go('I19', 'individual'); 0`);
    assert.strictEqual(await t.js(`document.querySelectorAll('#ind-sources .photo-tile img').length`), 1);

    // Add another while editing: nothing changes until it is saved
    const file = path.join(t.dir, 'Line of the register.png');
    fs.copyFileSync(path.join(__dirname, '..', 'assets', 'icon.png'), file);
    t.answers.push({ filePaths: [file] });
    await t.js(`[...document.querySelectorAll('#ind-sources button')].find(b => b.textContent === 'Edit…').click()`);
    await t.click('+ Add file…');
    await t.until(`document.querySelectorAll('.overlay .src-pic').length === 2`);
    assert.strictEqual(await t.js(`${birth}.citations[0].media.length`), 1);
    await t.click('Save');
    await t.until(`!document.querySelector('.overlay')`);
    const added = await t.js(`FT.app.tree.photos(${birth}.citations[0]).map(x => x.rec.file)`);
    assert.strictEqual(added[1], 'media/Line-of-the-register.png');
    await t.until(`[...document.querySelectorAll('#ind-sources .photo-tile img')].every(i => i.naturalWidth > 0)`);

    // Look at it, and take it off
    await t.js(`document.querySelectorAll('#ind-sources .photo-tile')[1].click()`);
    assert.strictEqual(await t.js(`[...document.querySelectorAll('.overlay button')].some(b => /main photo/.test(b.textContent))`), false);
    await t.click('Remove from this entry');
    await t.click('Remove');
    await t.until(`${birth}.citations[0].media.length === 1`);

    // Copy it to her death and her father's birth
    await t.js(`[...document.querySelectorAll('#ind-sources button')].find(b => b.textContent === 'Copy to…').click()`);
    assert.deepStrictEqual((await t.js(`[...document.querySelectorAll('.src-copy summary')].map(x => x.textContent.split(' · ')[1])`)).slice(1, 4), ['father', 'mother', 'husband']);
    await t.click('Copy');
    assert.match(await t.js(`document.querySelector('.toast.err').textContent`), /at least one/);
    await t.js(`for (const [g, name] of [[0, 'Death'], [1, 'Birth']]) [...document.querySelectorAll('.src-copy')[g].querySelectorAll('label')].find(l => l.textContent === name).click()`);
    await t.click('Copy');
    await t.until(`!document.querySelector('.overlay')`);
    assert.ok(await t.js(`(() => { const T = FT.app.tree, c = JSON.stringify(${birth}.citations[0]);
      return [T.event(T.person('I19'), 'DEAT'), T.event(T.primaryParents('I19').father, 'BIRT')].every(e => JSON.stringify(e.citations) === '[' + c + ']'); })()`));
    await t.js(`FT.app.command('undo'); 0`);
    assert.strictEqual(await t.js(`FT.app.tree.sourceUses().get('S2').length`), 1);
  },

  async 'documents, sound and video'(t) {
    await ready(t);
    const { shell } = require('electron'), opened = [], dir = path.join(t.dir, 'from');
    shell.openPath = async (file) => { opened.push(path.basename(file)); return ''; };
    const who = await t.js(`FT.app.tree.people().find(p => (p.tags || []).includes('Test: sound, video and a document among the photos')).id`);
    await t.js(`FT.app.go('${who}', 'individual'); 0`);
    const tile = (text) => t.js(`[...document.querySelectorAll('#main .photo-tile')].find(x => x.title.startsWith(${JSON.stringify(text)})).click(); 0`);
    const top = `[...document.querySelectorAll('.overlay')].pop()`, buttons = () => t.js(`[...${top}.querySelectorAll('footer button')].map(b => b.textContent)`);
    assert.strictEqual(await t.js(`document.querySelectorAll('#main .photo-tile .file-box').length`), 4);
    // The one inside the tree file can be played
    await tile('Interview');
    await t.until(`${top}.querySelector('audio').duration > 0`);
    assert.ok(!(await buttons()).includes('Set as main photo'));
    await t.click('Close');
    // One that isn't there says so
    await tile('Film that is missing');
    await t.until(`!${top}.querySelector('video') && /File not found/.test(${top}.textContent)`);
    await t.click('Close');

    // Add a sound and a document from the disk
    fs.mkdirSync(dir);
    const wav = Buffer.from((await t.js(`FT.app.tree.data.media.M8.file`)).split(',')[1], 'base64'), long = Buffer.concat([wav, Buffer.alloc(400000, 128)]);
    long.writeUInt32LE(long.length - 8, 4); long.writeUInt32LE(long.length - 44, 40);
    fs.writeFileSync(path.join(dir, 'Talk.wav'), long);
    fs.writeFileSync(path.join(dir, 'Will.pdf'), '%PDF-1.4');
    t.answers.push({ filePaths: [path.join(dir, 'Talk.wav'), path.join(dir, 'Will.pdf')] });
    await t.js(`FT.app.go('I1', 'individual'); [...document.querySelectorAll('#main h3')].find(x => x.textContent.startsWith('Photos and files')).querySelector('button').click(); 0`);
    await t.until(`FT.app.tree.photos('I1').some(x => x.rec.file === 'media/Will.pdf')`);
    assert.strictEqual(t.asked[0].options.filters.some(f => f.extensions.includes('exe') || f.extensions.includes('*')), false);
    const main = await t.js(`(FT.app.tree.mainPhoto('I1') || {}).id || ''`);
    assert.ok(!main || await t.js(`FT.app.tree.data.media['${main}'].form.startsWith('image/')`));
    await tile('Talk');
    await t.until(`${top}.querySelector('audio').duration > 40`);
    await t.js(`${top}.querySelector('audio').currentTime = 30; 0`); // near the end, without reading it all
    await t.until(`${top}.querySelector('audio').currentTime === 30 && !${top}.querySelector('audio').seeking`);
    await t.click('Close');
    await tile('Will');
    await t.click('Open in default app');
    await t.until(() => opened.length === 1);
    assert.strictEqual(opened[0], 'Will.pdf');
    await t.click('Remove from ' + await t.js(`FT.UI.nameText(FT.app.tree, 'I1')`));
    assert.deepStrictEqual((await t.dialogs()).pop(), 'Remove file?');
    await t.click('Remove');
    await t.until(`!FT.app.tree.photos('I1').some(x => x.rec.file === 'media/Will.pdf')`);
    // A document can't be read by the window itself
    assert.strictEqual(await t.js(`new Promise(done => { const i = new Audio(FT.Storage.photoUrl('media/Will.pdf')); i.onerror = () => done('no'); i.onloadedmetadata = () => done('yes'); })`), 'no');
  },

  async 'merging two sources'(t) {
    await ready(t);
    await t.js(`FT.app.sourceShown = 'S1'; FT.app.setView('sources'); 0`);
    await t.click('Merge…');
    await t.js(`document.querySelector('.overlay .picker-list .item').click()`);
    assert.deepStrictEqual(await t.js(`[...document.querySelectorAll('.src-diff legend')].map(x => x.textContent)`), ['Title', 'Publisher', 'Call number', 'Text from the source']);
    await t.js(`document.querySelector('[data-key=publ]').querySelectorAll('input')[1].click()`);
    await t.click('Merge');
    await t.until(`!document.querySelector('.overlay')`);
    assert.deepStrictEqual(await t.js(`[FT.app.tree.sources().length, FT.app.tree.source('S1').publ, FT.app.tree.source('S1').title, document.querySelector('.src-title').textContent]`),
      [1, 'Microfilm, 1971', 'Parish register of Elmsworth', 'Parish register of Elmsworth']);
    assert.match(await t.js(`document.querySelector('.src-detail').textContent`), /Used by \(6\).*has files/);
    assert.strictEqual(await t.js(`[...document.querySelectorAll('.src-detail button')].some(b => b.textContent === 'Merge…')`), false, 'there is no other one left');
  },

  async 'finding and merging people who are in the tree twice'(t) {
    await ready(t);
    const pairs = `[...document.querySelectorAll('.dup')].map(x => x.dataset.pair)`, press = (pair, label) => t.js(`[...document.querySelector('.dup[data-pair="${pair}"]').querySelectorAll('button')].find(b => b.textContent === '${label}').click(); 0`);
    const before = await t.js(`JSON.stringify(FT.app.tree.data)`), count = await t.js(`FT.app.tree.count`);
    await t.js(`FT.app.go('I405', 'individual'); FT.app.command('duplicates'); 0`);
    assert.deepStrictEqual((await t.js(pairs)).slice(0, 3).sort(), ['I401 I405', 'I402 I406', 'I403 I407']);

    // Compare: closing after a choice asks first and changes nothing
    await press('I401 I405', 'Compare…');
    assert.deepStrictEqual(await t.js(`[...document.querySelectorAll('.merge-dialog tr.ask')].map(x => x.dataset.key)`), ['name', 'BIRT']);
    const pick = (at) => t.js(`document.querySelector('.merge-dialog [data-at="${at}"]').click(); 0`);
    await pick('BIRT=a');
    await t.key('Escape');
    await t.click('Discard');
    assert.strictEqual(await t.js(`JSON.stringify(FT.app.tree.data)`), before);

    // Merge, with one choice changed. Whoever was shown is now the one that was kept
    await press('I401 I405', 'Compare…');
    await pick('BIRT=a');
    await t.click('Merge');
    await t.until(`document.querySelectorAll('.overlay').length === 1`);
    assert.deepStrictEqual(await t.js(`[FT.app.tree.count, !!FT.app.tree.person('I405'), FT.app.current, FT.app.tree.events(FT.app.tree.person('I401'), 'BIRT').length, FT.app.tree.person('I401').notes.length]`), [count - 1, false, 'I401', 1, 2]);
    assert.ok(!(await t.js(pairs)).includes('I401 I405'));
    await t.click('Undo');
    assert.strictEqual(await t.js(`JSON.stringify(FT.app.tree.data)`), before);

    // Two different people are not suggested again, until they are restored
    await press('I401 I405', 'Not a duplicate');
    assert.ok(!(await t.js(pairs)).includes('I401 I405'));
    await t.click('Close');
    await t.js(`FT.app.command('duplicates'); 0`);
    assert.ok(!(await t.js(pairs)).includes('I401 I405'));
    await t.js(`document.querySelector('.dup-dialog input[type=checkbox]').click(); 0`);
    await press('I401 I405', 'Restore');
    await t.js(`document.querySelector('.dup-dialog input[type=checkbox]').click(); 0`);
    assert.ok((await t.js(pairs)).includes('I401 I405'));
    await t.click('Close');

    // From the person's menu: a couple is refused, someone else can be chosen
    await t.js(`FT.UI.personMenu(FT.app, 'I401', 200, 200); [...document.querySelectorAll('.dropdown .item')].find(x => x.textContent.includes('Merge with')).click(); 0`);
    const choose = async (id) => { await t.type('.merge-dialog input[type=search]', id); await t.js(`document.querySelector('.merge-dialog .picker-list .item').click(); 0`); };
    await choose('I402');
    await t.click('Merge');
    assert.match(await t.js(`document.querySelector('.merge-dialog .warnlist').textContent`), /are a couple/);
    assert.strictEqual(await t.js(`JSON.stringify(FT.app.tree.data)`), before);
    await t.click('Change…');
    await choose('I405');
    await t.click('⇄ Swap');
    await t.click('Merge');
    await t.until(`!document.querySelector('.overlay')`);
    assert.deepStrictEqual(await t.js(`[!!FT.app.tree.person('I401'), !!FT.app.tree.person('I405')]`), [false, true]);
    await t.js(`FT.app.command('undo'); 0`);
    assert.strictEqual(await t.js(`JSON.stringify(FT.app.tree.data)`), before);
  },

  async 'adding someone who looks like a person already there'(t) {
    await ready(t);
    const data = `JSON.stringify(FT.app.tree.data)`, count = `FT.app.tree.count`, before = await t.js(data), n = await t.js(count), I401 = await t.js(`FT.app.tree.person('I401').names[0]`);
    const surname = 'input[placeholder="Surname"]', shown = `[...document.querySelectorAll('.dup')].map(x => x.dataset.id)`, FORM = 'Add person', ASK = 'Possible duplicate';
    const fill = async (name) => { await t.until(`document.querySelector('${GIVEN}')`); await t.type(GIVEN, name.given); await t.type(surname, name.surname); };
    const use = (id) => t.js(`document.querySelector('.dup[data-id="${id}"] button').click(); 0`);
    const asks = async () => { const d = await t.dialogs(); return d.length === 2 && d[1].startsWith(ASK); };

    // Going back keeps what was typed; choosing the other person adds nobody
    await t.js(`FT.app.command('addPerson'); 0`);
    await fill(I401);
    await t.click('Add person');
    assert.ok(await asks());
    assert.ok((await t.js(shown)).includes('I401'));
    await press(t, 'Enter');
    assert.ok(await asks(), 'Enter does not add them by itself');
    await t.click('Cancel');
    assert.deepStrictEqual([await t.dialogs(), await t.js(`document.querySelector('${GIVEN}').value`), await t.js(data) === before], [[FORM], I401.given, true]);
    await t.click('Add person');
    await t.key('Escape');
    assert.deepStrictEqual(await t.dialogs(), [FORM]);
    await t.click('Add person');
    await use('I401');
    await t.until(`!document.querySelector('.overlay') && FT.app.current === 'I401'`);
    assert.strictEqual(await t.js(data), before);

    // Added anyway
    await t.js(`FT.app.command('addPerson'); 0`);
    await fill(I401);
    await t.click('Add person');
    await t.click('Add anyway');
    await t.until(`${count} === ${n + 1}`);
    await t.js(`FT.app.command('undo'); 0`);
    assert.strictEqual(await t.js(data), before);

    // As a relative: linked to the person who is there. Someone who is in the family already can't be chosen
    const [dad, kid] = await t.js(`{ const x = FT.app.tree, dad = x.personIds().find(id => x.allChildren(id).length && !['I401', 'I405'].includes(id) && x.spouseFamilies(id).length === 1); [dad, x.allChildren(dad)[0].id] }`);
    const loner = await t.js(`{ const id = FT.app.tree.addPerson({ sex: 'M', names: [{ type: 'birth', given: 'Peregrine', surname: 'Lonely' }] }); id }`), m = await t.js(count);
    const addChild = async (id) => { await t.js(`FT.app.addChildTo('${dad}'); 0`); await t.click('+ New person'); await fill(await t.js(`FT.app.tree.person('${id}').names[0]`)); await t.click('Add child'); };
    await addChild(kid);
    assert.strictEqual(await t.js(`document.querySelector('.dup[data-id="${kid}"] .dup-do').textContent`), 'Already in this family');
    await t.click('Cancel');
    await t.key('Escape');
    await t.click('Discard');
    await t.until(`!document.querySelector('.overlay')`);
    await addChild(loner);
    await use(loner);
    await t.until(`FT.app.tree.allChildren('${dad}').some(p => p.id === '${loner}')`);
    assert.deepStrictEqual(await t.js(`[${count}, FT.app.tree.checkLinks()]`), [m, []]);

    // Closing the form from elsewhere closes the question too
    await t.js(`FT.app.command('addPerson'); 0`);
    await fill(I401);
    await t.click('Add person');
    await t.js(`FT.app.forms[0].discard(); 0`);
    assert.deepStrictEqual(await t.dialogs(), []);

    // Turned off in the settings
    await t.js(`FT.Prefs.set('checkDuplicates', false); FT.app.command('addPerson'); 0`);
    await fill(I401);
    await t.click('Add person');
    await t.until(`${count} === ${m + 1}`);
    assert.deepStrictEqual(await t.dialogs(), []);
  },

  async 'correcting a place everywhere'(t) {
    await ready(t);
    const right = 'Elmsworth, Northshire, Fictland', rows = `[...document.querySelectorAll('.places-dialog tbody tr')].map(x => x.dataset.place)`;
    const before = await t.js(`JSON.stringify(FT.app.tree.data)`), uses = `FT.app.tree.placeUsage().get('${right}')`, was = await t.js(uses);
    await t.js(`FT.app.command('places'); 0`);
    assert.strictEqual((await t.js(rows)).length, await t.js(`FT.app.tree.placeUsage().size`));
    await t.js(`document.querySelector('.places-dialog input[type=checkbox]').click(); 0`);
    assert.strictEqual((await t.js(rows)).length, 3);

    // Two misspelled ones take the right spelling together, and one undo brings them back
    await t.js(`document.querySelector('.places-dialog tr[data-place="${right}"]').click(); document.querySelectorAll('.tidy-alike input').forEach(x => x.click()); 0`);
    assert.strictEqual(await t.js(`document.querySelector('.tidy-hint').textContent`), 'This will update 2 events.');
    await t.click('Rename');
    assert.deepStrictEqual([await t.js(uses), await t.js(rows)], [was + 2, [undefined]]);
    await t.click('Undo');
    assert.strictEqual(await t.js(`JSON.stringify(FT.app.tree.data)`), before);

    // Typing another spelling changes every use of it
    await t.js(`document.querySelector('.places-dialog tr[data-place="${right}"]').click(); 0`);
    await t.type('.places-dialog input[aria-label="Rename to"]', 'Elmsworth, Northshire, Kingdom of Fictland');
    await t.click('Rename');
    assert.deepStrictEqual(await t.js(`[${uses}, FT.app.tree.placeUsage().get('Elmsworth, Northshire, Kingdom of Fictland')]`), [undefined, was]);
  },

  async 'positions of places'(t) {
    await ready(t);
    const place = 'Elmsworth, Northshire, Fictland', other = 'Fort William, Ontario, Canada', at = (p) => t.js(`JSON.stringify(FT.app.tree.placePositions().get(${JSON.stringify(p)}))`).then(JSON.parse);
    const cell = (p) => `document.querySelector('.places-dialog tr[data-place="${p}"]').children[1].textContent`, open = (p) => t.js(`document.querySelector('.places-dialog tr[data-place="${p}"]').click(); 0`);
    await t.js(`FT.app.tree.change('Test', () => { FT.app.tree.person('I1').events.push({ type: 'RESI', place: '${other}' }, { type: 'RESI', place: 'Portmeirion, Merionethshire, Wales' }, { type: 'RESI', place: 'Hallstatt, Austria' }); }); 0`);
    const before = await t.js(`JSON.stringify(FT.app.tree.data)`), was = await at(place);
    assert.deepStrictEqual(was.at, [{ lat: 50.5, lon: -1.25, uses: 1 }]);

    // Looking changes nothing. The finder runs in the background and says how sure it is
    await t.js(`FT.app.command('places'); 0`);
    await t.until(`document.querySelector('.place-all .muted').textContent === '' && !document.querySelector('.place-map').hidden`);
    assert.deepStrictEqual(await t.js(`[${cell(place)}, ${cell(other)}, ${cell('Hallstatt, Austria')}]`), ['Partly saved', 'Check', 'Exact match']);
    assert.strictEqual(await t.js(`JSON.stringify(FT.app.tree.data)`), before);
    await t.until(`(() => { const c = document.querySelector('.place-map canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, s = new Set(); for (let i = 0; i < d.length; i += 4) s.add(d[i] * 65536 + d[i + 1] * 256 + d[i + 2]); return s.size > 10; })()`); // the map is drawn

    // One that is only saved for one event: for all of them, and back
    await open(place);
    await t.click('Save position');
    assert.deepStrictEqual([await at(place), await t.js(cell(place))], [{ at: [{ lat: 50.5, lon: -1.25, uses: was.without + 1 }], without: 0 }, 'Saved']);
    await t.click('Undo');
    assert.strictEqual(await t.js(`JSON.stringify(FT.app.tree.data)`), before);

    // Set by hand: typed, or by clicking the map
    const hand = '.place-hand input[type=text]', disabled = `[...document.querySelectorAll('.place-do button')][0].disabled`;
    await open(other);
    await t.type(hand, 'somewhere');
    assert.deepStrictEqual([await t.js(disabled), await t.js(`document.querySelector('.place-wrong').textContent !== ''`)], [true, true]);
    await t.type(hand, '48°22\'48"N 89°15\'W');
    await t.click('Save position');
    assert.deepStrictEqual((await at(other)).at, [{ lat: 48.38, lon: -89.25, uses: 1 }]);
    await t.js(`{ const c = document.querySelector('.place-map canvas'), r = c.getBoundingClientRect(); for (const type of ['pointerdown', 'pointerup']) c.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX: r.left + r.width / 2 + 60, clientY: r.top + r.height / 2, bubbles: true })); 0 }`).catch(e => { if (!/setPointerCapture/.test(e.message)) throw e; });
    const typed = (await t.js(`document.querySelector('${hand}').value`)).split(', ').map(Number);
    assert.ok(Math.abs(typed[0] - 48.38) < 0.1 && typed[1] > -89.25 && typed[1] < -88.5, 'where the map was clicked: ' + typed);
    await t.click('Save position');
    assert.deepStrictEqual((await at(other)).at, [{ lat: typed[0], lon: typed[1], uses: 1 }]);
    await t.click('Remove position');
    assert.deepStrictEqual(await at(other), { at: [], without: 1 });

    // All that are certain together; then they are saved in the file the standard way, and are there when it is opened again
    assert.strictEqual(await t.js(`document.querySelector('.place-all button').textContent`), 'Save all exact matches (2)');
    await t.click('Save all exact matches (2)');
    assert.deepStrictEqual([await t.js(cell('Hallstatt, Austria')), await t.js(cell(other))], ['Saved', 'Check']);
    await t.js(`{ const x = document.querySelector('.place-pick select'); x.value = 'unsaved'; x.dispatchEvent(new Event('change')); 0 }`);
    assert.ok(!(await t.js(`!!document.querySelector('.places-dialog tr[data-place="Hallstatt, Austria"]')`)), 'only those without one');
    await t.click('Close');
    await t.key('s', true);
    await t.until(`!FT.app.tree.dirty`);
    assert.match(fs.readFileSync(t.tree, 'utf8'), /\n2 PLAC Hallstatt, Austria\r?\n3 MAP\r?\n4 LATI N47\.\d+\r?\n4 LONG E13\.\d+/);
  },

  async 'checking places one after the other'(t) {
    await ready(t);
    const mine = ['Hallstatt, Austria', 'Newport, England', 'Ripon, Yorkshire, England'];
    await t.js(`FT.app.tree.change('Test', () => { for (const place of ${JSON.stringify(mine)}) FT.app.tree.person('I1').events.push({ type: 'RESI', place }); }); 0`);
    const rows = () => t.js(`[...document.querySelectorAll('.places-dialog tbody tr')].map(x => x.dataset.place)`), name = `document.querySelector('.place-top h3').textContent`;
    const pick = (n, value) => t.js(`{ const x = document.querySelectorAll('.place-pick select')[${n}]; x.value = '${value}'; x.dispatchEvent(new Event('change')); 0 }`), option = (v) => t.js(`document.querySelector('.place-pick option[value=${v}]').textContent`);
    // What is written on the map of the panel, whenever it is drawn
    await t.js(`{ const P = CanvasRenderingContext2D.prototype, { fillText } = P; window.written = []; P.fillText = function (text, ...at) { written.push([text, this.font]); return fillText.call(this, text, ...at); };
      const { panel } = FT.PlaceMap; FT.PlaceMap.panel = (o) => { const p = panel(o), { pins } = p.map; p.map.pins = (list) => { window.pinned = list; pins(list); }; return p; }; } 0`);
    await t.js(`FT.app.command('places'); 0`);
    await t.until(`document.querySelector('.place-all .muted').textContent === '' && !document.querySelector('.place-map').hidden`);
    const all = (await rows()).length;
    assert.strictEqual(await t.js(`document.querySelector('.place-count').textContent`), `0 of ${all} places saved`);

    // By how sure the position is, and in another order
    await pick(0, 'exact');
    assert.deepStrictEqual([await rows(), await option('exact')], [['Hallstatt, Austria', 'Ripon, Yorkshire, England'], 'Not saved: exact match (2)']);
    await pick(0, 'check');
    assert.deepStrictEqual(await rows(), ['Newport, England']);
    await pick(0, 'all'); await pick(1, 'used');
    const used = await t.js(`[...document.querySelectorAll('.places-dialog tbody tr')].map(x => +x.children[2].textContent)`);
    assert.deepStrictEqual(used, used.slice().sort((a, b) => b - a));
    await pick(1, 'area');
    const order = await rows();
    assert.ok(order.indexOf('Hallstatt, Austria') < order.indexOf('Newport, England') && order.indexOf('Newport, England') < order.indexOf('Ripon, Yorkshire, England'));

    // The chosen place has its name on the map, in bold, and the main roads are there
    await t.js(`written.length = 0; document.querySelector('.places-dialog tr[data-place="Ripon, Yorkshire, England"]').click(); 0`);
    await t.until(`written.some(([text, font]) => text === 'Ripon' && /^(700|bold) /.test(font)) && written.some(x => x[0] === 'A1(M)') && written.some(x => /OpenStreetMap/.test(x[0]))`);

    // With the marker moved somewhere else, the town that was found is an ordinary place on the map. Chosen again, it has the pin
    const pins = () => t.js(`window.pinned.map(p => p.name + ': ' + p.kind)`);
    await t.type('.place-hand input[type=text]', '54.2, -1.6');
    assert.deepStrictEqual(await pins(), ['Ripon: town', 'Ripon: on']);
    await t.js(`written.length = 0; 0`);
    await t.until(`written.some(([text, font]) => text === 'Ripon' && /^600 /.test(font))`);
    await t.js(`document.querySelector('.place-options input').click(); 0`);
    assert.deepStrictEqual(await pins(), ['Ripon: on']);

    // Save and next: saved, and on to the next that isn't, with the keyboard ready for it. Holding Enter down saves only the first.
    await pick(0, 'exact'); await pick(1, 'name');
    await t.js(`document.querySelector('.places-dialog tr[data-place="Hallstatt, Austria"]').click(); [...document.querySelectorAll('.place-do button')][0].focus(); 0`);
    assert.strictEqual(await t.js(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true }))`), false);
    await press(t, 'Enter', '\r');
    assert.deepStrictEqual([await t.js(name), await rows(), await t.js(`document.activeElement.textContent`)], ['Ripon, Yorkshire, England', ['Ripon, Yorkshire, England'], 'Save and next']);
    assert.strictEqual(await t.js(`FT.app.tree.placePositions().get('Hallstatt, Austria').at.length`), 1);
    await press(t, 'Enter', '\r'); // the last one
    assert.deepStrictEqual([await rows(), await t.js(`document.querySelector('.place-count').textContent`)], [[undefined], `2 of ${all} places saved`]);
    await t.click('Undo');
    assert.deepStrictEqual(await rows(), ['Ripon, Yorkshire, England']);

    // Several places with one name: none is chosen, so nothing can be saved until one is
    await pick(0, 'check');
    assert.deepStrictEqual(await t.js(`[...document.querySelectorAll('.place-do button')].slice(0, 2).map(b => b.disabled)`), [true, true]);
    await t.js(`document.querySelector('.place-options input').click(); 0`);
    assert.deepStrictEqual(await t.js(`[...document.querySelectorAll('.place-do button')].slice(0, 2).map(b => b.disabled)`), [false, false]);

    // With the arrows through the list, without saving; what is typed stays while the list is drawn again
    await pick(0, 'all');
    const list = await rows();
    await t.js(`document.querySelector('.places-dialog tbody tr').click(); document.querySelector('.place-nav button:last-child').click(); 0`);
    assert.strictEqual(await t.js(name), list[1]);
    assert.strictEqual(await t.js(`document.querySelector('.place-nav span').textContent`), `2 of ${list.length}`);

    // A place opened from elsewhere is in the list, whatever it showed last
    await pick(0, 'saved');
    await t.click('Close');
    await t.js(`FT.Tidy.placesDialog(FT.app, 'Newport, England'); 0`);
    assert.strictEqual(await t.js(name), 'Newport, England');
  },

  async 'a position can be saved from the map'(t) {
    await ready(t);
    await t.js(`FT.app.tree.change('Test', () => { FT.app.tree.person('I1').events.push({ type: 'RESI', date: '1990', place: 'Hallstatt, Austria' }); }); FT.app.go('I1', 'map'); 0`);
    const item = `[...document.querySelectorAll('.map-side .item')].find(x => x.dataset.key === 'place:Hallstatt, Austria')`;
    await t.until(item);
    await t.js(`${item}.click(); 0`);
    assert.ok((await t.js(`document.querySelector('.map-side').textContent`)).includes('not saved'));
    await t.click('Save position');
    assert.strictEqual(await t.js(`FT.app.tree.placePositions().get('Hallstatt, Austria').at.length`), 1);
    assert.ok((await t.js(`document.querySelector('.map-side').textContent`)).includes('Position saved'));
    await t.js(`FT.app.tree.undo(); 0`);
    assert.strictEqual(await t.js(`FT.app.tree.placePositions().get('Hallstatt, Austria').at.length`), 0);
  },

  async 'the map and the tree keep their room in a small window with large text'(t) {
    await ready(t);
    const high = `document.querySelector('.tree-area canvas').getBoundingClientRect().height`, seen = (css) => t.js(`(() => { const x = document.querySelector('${css}'), r = x && x.getBoundingClientRect(); return !!r && r.width > 0 && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; })()`);
    t.win.setSize(900, 600);
    t.win.webContents.setZoomFactor(1.5);
    for (const [view, inside, key] of [['map', '.map-filters select', '.tree-key'], ['tree', '.tree-head .tools', '.tree-signs']]) {
      await t.js(`FT.app.go('I1', '${view}'); 0`);
      await t.until(`document.querySelector('.tree-area canvas') && innerWidth < 700 && ${high} > 170`); // it was 65 and 105
      assert.deepStrictEqual([await seen(inside), await seen(key)], [false, false], view);
      for (const [n, what] of [['options', inside], ['key', key]]) {
        await t.js(`document.querySelector('.tree-fold[data-fold=${n}]').click(); 0`);
        assert.ok(await seen(what), view + ': ' + n);
        assert.strictEqual(await t.js(`document.querySelector('.tree-fold[data-fold=${n}]').getAttribute('aria-expanded')`), 'true');
      }
      await t.js(`document.querySelector('.tree-fold').focus(); 0`);
      await t.key('Escape');
      assert.deepStrictEqual([await seen(key), await t.js(`document.activeElement.dataset.fold`), await t.js(`FT.app.view`)], [false, 'key', view]);
    }
    // With room for them, they are where they always were
    t.win.setSize(1366, 768);
    t.win.webContents.setZoomFactor(1);
    for (const [view, inside, key] of [['map', '.map-filters select', '.tree-key'], ['tree', '.tree-head .tools', '.tree-signs']]) {
      await t.js(`FT.app.go('I1', '${view}'); 0`);
      await t.until(`innerWidth > 1300 && document.querySelector('${inside}')`);
      assert.deepStrictEqual([await seen(inside), await seen(key), await seen('.tree-fold')], [true, true, false], view);
    }
  },

  async 'suggesting places and checking counties'(t) {
    await ready(t);
    const fs2 = () => (JSON.parse(fs.readFileSync(path.join(t.dir, 'user', 'settings.json'), 'utf8')).prefs || {}).countyCheck;
    const box = 'input[placeholder="Town, County, Country"]', items = `[...document.querySelectorAll('.place-pop .item')].map(x => x.dataset.text)`, value = `[...document.querySelectorAll('${box}')].pop().value`, hint = `[...document.querySelectorAll('.place-hint')].pop().textContent`;
    const change = () => t.js(`[...document.querySelectorAll('${box}')].pop().dispatchEvent(new Event('change', { bubbles: true })); 0`);
    // (the program's window is hidden: it must think that it has the focus)
    await t.js(`FT.app.tree.change('Test', () => { FT.app.tree.person('I1').events.push({ type: 'RESI', place: 'Leeds, Yorkshire, England' }); }); FT.app.go('I1', 'individual'); 0`);
    await t.click('Edit');
    await t.click('Other…');

    // The tree's own places come first, then the place list. Escape closes only the list, and what was typed stays
    await t.type(box, 'Elms');
    await t.until(`${items}.includes('Elmsworth, Northshire, Fictland')`);
    await t.type(box, 'Ripo');
    await t.until(`${items}.includes('Ripon, Yorkshire, England')`);
    assert.strictEqual(await t.js(`document.querySelector('.place-head').textContent`), 'Place list');
    await t.key('Escape');
    assert.deepStrictEqual(await t.js(`[${items}.length, ${value}, !!document.querySelector('${box}')]`), [0, 'Ripo', true]);

    // Chosen with the keyboard
    await t.type(box, 'Ripon, Y');
    await t.until(`${items}.includes('Ripon, Yorkshire, England')`);
    await t.key('ArrowDown');
    assert.strictEqual(await t.js(`document.querySelector('.place-pop .active').dataset.text`), 'Ripon, Yorkshire, England');
    await t.key('Enter');
    assert.deepStrictEqual(await t.js(`[${items}.length, ${value}]`), [0, 'Ripon, Yorkshire, England']);

    // The county check is off until it is turned on
    await t.type(box, 'Ripon, Lancashire, England');
    await change();
    await t.wait(300);
    assert.strictEqual(await t.js(hint), '');
    await t.js(`FT.Prefs.set('countyCheck', true); 0`);
    await t.until(() => fs2() === true);
    await change();
    await t.until(`${hint}.startsWith('Ripon was not found in Lancashire.')`);
    await t.click('Ripon, Yorkshire, England');
    await t.until(`${hint} === ''`);
    assert.strictEqual(await t.js(value), 'Ripon, Yorkshire, England');
    await t.click('Save changes');
    assert.strictEqual(await t.js(`FT.app.tree.placeUsage().get('Ripon, Yorkshire, England')`), 1);

    // In Tools > Places: found, corrected by hand, and gone from the list. Looking changes nothing
    await t.js(`FT.app.tree.change('Test', () => { FT.app.tree.person('I2').events.push({ type: 'RESI', date: '1850', place: 'Wigan, Greater Manchester, England' }); }); 0`);
    const before = await t.js(`JSON.stringify(FT.app.tree.data)`), rows = `[...document.querySelectorAll('.places-dialog tbody tr')].map(x => x.dataset.place)`;
    await t.js(`FT.app.command('places'); 0`);
    await t.until(`/county to check \\(1\\)/.test(document.querySelector('.src-listing').textContent)`);
    await t.js(`[...document.querySelectorAll('.src-listing label')].find(x => x.textContent.includes('county to check')).querySelector('input').click(); 0`);
    assert.deepStrictEqual(await t.js(rows), ['Wigan, Greater Manchester, England']);
    assert.ok((await t.js(`document.querySelector('.place-county').textContent`)).startsWith('Greater Manchester was created in 1974.'));
    assert.strictEqual(await t.js(`JSON.stringify(FT.app.tree.data)`), before);
    await t.js(`document.querySelector('.place-county button').click(); 0`);
    await t.click('Rename');
    await t.until(`document.querySelector('.places-dialog tbody').textContent === 'No matches'`);
    assert.strictEqual(await t.js(`FT.app.tree.placeUsage().get('Wigan, Lancashire, England')`), 1);
  },

  async 'a right-click on a name, bar or dot in the timeline opens the menu of that person'(t) {
    await ready(t);
    await t.js(`FT.app.go('I1', 'timeline'); 0`);
    const father = await t.js(`FT.app.tree.primaryParents('I1').father.id`);
    const press = (css) => t.js(`(() => { FT.UI.closeMenu(); const x = document.querySelector('svg.tl ${css}'), r = x.getBoundingClientRect();
      const on = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2), went = on.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + 5 }));
      const menu = document.querySelector('.dropdown'); return [went, !!menu && [...menu.querySelectorAll('.item')].some(i => i.textContent.startsWith('Show in'))]; })()`);
    for (const css of [`text[data-pid="${father}"]`, `rect[data-pid="${father}"]`, 'circle.ev']) assert.deepStrictEqual(await press(css), [false, true], css);
    assert.strictEqual(await t.js(`FT.app.current`), 'I1');
    // It is the menu of the person who was pointed at
    await press(`text[data-pid="${father}"]`);
    await showIn(t, 'Map');
    assert.strictEqual(await t.js(`FT.app.current`), father);
    // Beside them there is none
    await t.js(`FT.app.go('I1', 'timeline'); 0`);
    assert.deepStrictEqual(await press('text.axis'), [true, false]);
  },

  async 'the places are looked up before the map is opened'(t) {
    await ready(t);
    const all = (places) => `${JSON.stringify(places)}.every(p => FT.PlaceMap.found(p))`;
    await t.until(`[...FT.app.tree.placePositions()].every(([p, x]) => x.at.length || FT.PlaceMap.found(p))`);
    assert.strictEqual(await t.js(`document.querySelectorAll('.place-map').length`), 0);
    await t.click('⌖Map');
    assert.match(await t.js(`document.querySelector('.tree-head').textContent`), /on the map/); // at once, with nothing left to look up

    // Another tree opened later too. Places with a saved position aren't looked up
    await t.js(`FT.app.view = 'family'; FT.app.load('0 HEAD\\n1 GEDC\\n2 VERS 7.0\\n0 @I1@ INDI\\n1 NAME Ann /Example/\\n1 BIRT\\n2 PLAC Hallstatt, Austria\\n1 DEAT\\n2 PLAC Ushuaia, Argentina\\n3 MAP\\n4 LATI S54.8\\n4 LONG W68.3\\n0 TRLR\\n', null); 0`);
    await t.until(all(['Hallstatt, Austria']));
    assert.strictEqual(await t.js(`FT.PlaceMap.found('Ushuaia, Argentina') === undefined`), true);

    // Asked for twice at the same time, each place is only looked up once
    assert.deepStrictEqual(await t.js(`(async () => {
      const { Storage, PlaceMap } = FT, was = Storage.findPlaces, asked = [];
      Storage.findPlaces = (names) => { asked.push(...names); return was(names); };
      await Promise.all([PlaceMap.lookUp(['Vienna, Austria', 'Graz, Austria'], () => true), PlaceMap.lookUp(['Graz, Austria', 'Linz, Austria'], () => true)]);
      Storage.findPlaces = was;
      return asked;
    })()`), ['Vienna, Austria', 'Graz, Austria', 'Linz, Austria']);
  },

  async 'the map of everyone and of one life'(t) {
    await ready(t);
    const place = 'Elmsworth, Northshire, Fictland', item = (p) => `[...document.querySelectorAll('.map-side .item')].find(x => x.dataset.key.endsWith(':${p}'))`, side = `document.querySelector('.map-side').textContent`;
    await t.js(`FT.app.tree.setPlacePositions([['${place}', { lat: 53.8, lon: -1.6 }], ['Crowhaven, Westmark, Fictland', { lat: 44.6, lon: -63.6 }]]);
      FT.app.tree.change('Test', () => { FT.app.tree.person('I1').events.push({ type: 'RESI', date: '1990', place: 'Hallstatt, Austria' }, { type: 'RESI', date: '1995', place: 'New York, USA' }); }); 0`);
    const before = await t.js(`JSON.stringify(FT.app.tree.data)`);
    await t.js(`{ const { create } = FT.PlaceMap; FT.PlaceMap.create = (o) => window.map = create(o); } 0`);
    await t.click('⌖Map');
    await t.until(`FT.app.view === 'map' && /on the map/.test(document.querySelector('.tree-head').textContent)`);
    const all = await t.js(side), used = await t.js(`new Set(FT.Whereabouts.everyone(FT.app.tree).filter(v => v.place === '${place}').flatMap(v => v.ids)).size`);
    assert.ok(all.includes('Not on the map (') && all.includes('New York, USAChoose'), all);
    assert.strictEqual(await t.js(`${item(place)}.querySelector('.sub').textContent`), used + ' people');

    // Who was there, from the list. A name goes to that person, and the map stays
    const shows = () => t.js(`(({ x, y, k }) => ({ x, y, k }))(window.map.view())`);
    await t.until(`!/Looking up/.test(document.querySelector('.tree-head').textContent)`);
    const far = await shows();
    await t.js(`${item(place)}.click(); 0`);
    assert.ok((await shows()).k > far.k * 5, 'a place from the list is shown closer');
    assert.ok((await t.js(side)).includes(`People (${used})`));
    assert.strictEqual(await t.js(`document.querySelectorAll('.map-who .rel').length`), used); // everyone once
    const other = await t.js(`{ const a = [...document.querySelectorAll('.map-who .plink')].pop(); a.click(); FT.app.current }`);
    assert.deepStrictEqual(await t.js(`[FT.app.view, document.querySelector('.map-side h3').textContent, '${other}' !== 'I1']`), ['map', place, true]);
    await t.click('‹ All places');
    assert.deepStrictEqual(await shows(), far, 'and back again');

    // Uncertain positions can be hidden
    await t.js(`document.querySelector('.map-unsure input').click(); 0`);
    assert.ok((await t.js(side)).split('Not on the map (')[1].includes('New York, USA'));
    await t.js(`document.querySelector('.map-unsure input').click(); 0`);

    // Only marriages, and only some years. A year without any says so, and the filters can be cleared
    const filter = (n, value) => t.js(`{ const x = document.querySelectorAll('.map-filters select, .map-filters input')[${n}]; x.value = '${value}'; x.dispatchEvent(new Event(${n} ? 'input' : 'change', { bubbles: true })); 0 }`);
    await filter(0, 'Marriage');
    const wed = await t.js(`new Set(FT.Whereabouts.everyone(FT.app.tree).filter(v => v.place === '${place}' && v.event.type === 'MARR').flatMap(v => v.ids)).size`);
    assert.strictEqual(await t.js(`${item(place)}.querySelector('.sub').textContent`), wed + ' people');
    await filter(1, '2900'); await filter(2, '2950'); // both at once
    await t.until(`${side}.includes('No matches')`);
    assert.deepStrictEqual(await t.js(`[...document.querySelectorAll('.map-filters input')].map(x => x.value)`), ['2900', '2950']);
    await t.click('Clear filters');
    assert.strictEqual(await t.js(`${item(place)}.querySelector('.sub').textContent`), used + ' people');
    assert.deepStrictEqual(await t.js(`[...document.querySelectorAll('.map-filters select, .map-filters input')].map(x => x.value)`), ['', '', '']);

    // One life, from the person's menu: in order, and a click on the map says who was there
    await t.js(`FT.UI.personMenu(FT.app, 'I1', 10, 10); 0`);
    await showIn(t, 'Map');
    const life = await t.js(`FT.Whereabouts.life(FT.app.tree, 'I1').map(v => v.n + ':' + v.place)`);
    assert.ok(life.length > 2);
    assert.deepStrictEqual(await t.js(`[...document.querySelectorAll('.map-side .item')].map(x => x.dataset.key)`), life);
    // An event added later is in view too, as long as the map wasn't moved
    const middle = () => t.js(`(() => { const i = document.querySelector('.place-map canvas').getContext('2d').getImageData(0, 0, 9999, 1).data; let n = 0; for (let k = 0; k < 4000; k++) n = (n * 31 + i[k]) | 0; return n; })()`), was = await middle();
    await t.js(`FT.app.tree.change('Test', () => { FT.app.tree.person('I1').events.push({ type: 'RESI', date: '1999', place: 'Ushuaia, Argentina' }); }); 0`);
    for (let i = 0; i < 60 && await middle() === was; i++) await t.wait(50);
    assert.notStrictEqual(await middle(), was, 'the map shows the new place too');
    await t.js(`FT.app.tree.undo(); 0`);
    // (the first circle found: a point with the accent colour 8 pixels to every side)
    await t.until(`(() => { const c = document.querySelector('.place-map canvas'), i = document.createElement('i'); i.style.color = 'var(--accent)'; document.body.append(i);
      const ink = getComputedStyle(i).color.match(/\\d+/g).map(Number), px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, is = (x, y) => [0, 1, 2].every(k => px[(y * c.width + x) * 4 + k] === ink[k]); i.remove();
      for (let y = 20; y < c.height - 20; y++) for (let x = 60; x < c.width - 20; x++) if (is(x - 8, y) && is(x + 8, y) && is(x, y - 8) && is(x, y + 8)) return window.circle = [x / devicePixelRatio, y / devicePixelRatio];
    })()`);
    await t.js(`{ const c = document.querySelector('.place-map canvas'), r = c.getBoundingClientRect(); c.setPointerCapture = () => {};
      for (const type of ['pointerdown', 'pointerup']) c.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX: r.left + circle[0], clientY: r.top + circle[1], bubbles: true })); 0 }`);
    assert.match(await t.js(side), /People \(|Places \(/);
    assert.strictEqual(await t.js(`JSON.stringify(FT.app.tree.data)`), before); // looking changes nothing

    // A place without a position leads to the Places window, and what is saved there is on the map at once
    await t.js(`FT.app.go('I1'); FT.app.viewState.map.show = 'all'; FT.app.render(); 0`);
    await t.js(`${item('New York, USA')}.click(); 0`);
    await t.click('Set position…');
    assert.strictEqual(await t.js(`document.querySelector('.places-dialog tr.sel').dataset.place`), 'New York, USA');
    await t.type('.place-hand input[type=text]', '40.7, -74');
    await t.click('Save position');
    await t.js(`[...document.querySelectorAll('.places-dialog footer button')].pop().click(); 0`);
    assert.ok((await t.js(side)).includes('Position saved'));
  },

  async 'finding words everywhere'(t) {
    await ready(t);
    const before = await t.js(`JSON.stringify(FT.app.tree.data)`);
    const look = async (text) => {
      await t.js(`document.activeElement.blur(); document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'F', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true })); 0`);
      await t.until(`document.querySelector('.find-dialog')`);
      await t.type('.find-dialog input', text);
      await t.until(`[...document.querySelectorAll('.find-dialog mark, .find-dialog .item')].length && FT.app.findText === ${JSON.stringify(text)}`);
    };
    const groups = `[...document.querySelectorAll('.find-out section')].map(x => x.dataset.group)`;

    // A note: go to the person, with the note pointed out
    await look('kept bees');
    assert.deepStrictEqual(await t.js(groups), ['notes']);
    assert.deepStrictEqual(await t.js(`[...document.querySelectorAll('.find-dialog mark')].map(x => x.textContent)`), ['Kept', 'bees']);
    await t.key('ArrowDown');
    await t.key('Enter');
    const first = `FT.app.tree.people().find(p => (p.tags || []).includes('Test: in the tree twice, first record')).id`;
    assert.deepStrictEqual(await t.js(`[FT.app.view, FT.app.current === ${first}, document.querySelector('.found-here').textContent.includes('Kept bees'), !!document.querySelector('.overlay')]`), ['individual', true, true, false]);

    // Several kinds at once, a few of each, and all of them when asked
    await look('fictland');
    assert.ok((await t.js(groups)).includes('places') && (await t.js(groups)).includes('sources'));
    const places = `document.querySelectorAll('[data-group=places] .item').length`, few = await t.js(places);
    assert.strictEqual(few, 6);
    await t.js(`document.querySelector('[data-group=places] button').click(); 0`);
    assert.ok(await t.js(places) > few);
    assert.ok(await t.js(`document.activeElement === document.querySelectorAll('[data-group=places] .item')[6]`));

    // A place opens in the Places window
    const place = await t.js(`{ const x = document.querySelector('[data-group=places] .item'); x.click(); x.firstChild.textContent }`);
    assert.deepStrictEqual(await t.js(`[document.querySelectorAll('.overlay').length, document.querySelector('.places-dialog tr.sel').dataset.place]`), [1, place]);
    await t.key('Escape');

    // A source, even if the list of sources was filtered to something else
    await t.js(`FT.app.sourceFind = 'zzz'; 0`);
    await look('microfilm');
    await t.key('Enter');
    assert.deepStrictEqual(await t.js(`[FT.app.view, document.querySelector('.src-listing tr.sel').dataset.id]`), ['sources', 'S2']);

    // What was taken from a source, and a person by name
    await look('p. 40');
    await t.js(`document.querySelector('[data-group=sources] .item').click(); 0`);
    assert.ok(await t.js(`document.querySelector('.src-use.found-here').textContent.includes('p. 40')`));
    await look('Edith Hartley');
    await t.js(`document.querySelector('[data-group=people] .item').click(); 0`);
    assert.strictEqual(await t.js(`FT.app.current`), 'I1');

    // Everything in the tree can be gone to without a mistake
    const failed = await t.js(`{ const bad = [], t = FT.app.tree, err = console.error; console.error = (e) => bad.push(String(e));
      const words = new Set(FT.Search.index(t).filter(x => x.group !== 'places').map(x => x.text.split(/\\s+/).slice(0, 4).join(' ')));
      for (const w of [...words].slice(0, 150)) { FT.app.findText = w; FT.Find.everywhereDialog(FT.app); const x = document.querySelector('.find-dialog .item'); if (!x) { bad.push('not found: ' + w); } else x.click(); document.querySelectorAll('.overlay header .x').forEach(b => b.click()); }
      console.error = err; bad }`);
    assert.deepStrictEqual(failed, []);
    assert.strictEqual(await t.js(`JSON.stringify(FT.app.tree.data)`), before);
  },

  async 'advanced search'(t) {
    await ready(t);
    const count = `document.querySelector('.adv-result h4').textContent`, rows = `[...document.querySelectorAll('.adv-row')]`;
    const set = (row, box, value) => t.js(`{ const x = ${rows}[${row}].querySelectorAll('select, input')[${box}]; x.value = ${JSON.stringify(value)}; x.dispatchEvent(new Event(x.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); 0 }`);
    const want = await t.js(`FT.Search.people(FT.app.tree, { all: true, conds: [{ field: 'birthDate', op: 'before', a: '1850' }, { field: 'deathDate', op: 'blank' }] }).map(p => p.id).sort()`);
    await t.js(`FT.app.command('advancedSearch'); 0`);
    await t.until(`document.querySelector('.adv-dialog')`);
    assert.match(await t.js(count), /Enter a condition/);

    // Born before 1850, and no death date
    await set(0, 0, 'birthDate');
    for (const [typed, why] of [['long ago', /year or a date/], ['5/10/1849', /5 Oct 1849 or 10 May 1849/]]) {
      await set(0, 2, typed);
      await t.until(`/Check the date/.test(${count}) && ${why}.test(document.querySelector('.adv-problem').textContent)`);
    }
    await set(0, 2, '1850');
    await t.click('+ Add condition');
    await set(1, 0, 'deathDate');
    await set(1, 1, 'blank');
    await t.until(`${count} === '${want.length} people found'`);
    assert.deepStrictEqual(await t.js(`[...document.querySelectorAll('.adv-result tbody tr')].map(x => x.dataset.pid).sort()`), want);

    // The same people in the Name List, until it is removed
    await t.click('Show in Name List');
    const listed = `[...document.querySelectorAll('#main .nl-wrap tbody tr')].length`;
    assert.deepStrictEqual(await t.js(`[FT.app.view, ${listed}, document.querySelector('.nl-adv span').textContent]`), ['namelist', want.length, 'Advanced search: Birth date is before 1850, and Death date is blank']);
    await t.click('Remove');
    assert.strictEqual(await t.js(listed), await t.js(`FT.app.tree.count`));

    // It is still there next time; clicking someone goes to them
    await t.js(`FT.app.setView('family'); FT.app.command('advancedSearch'); 0`);
    await t.until(`${count} === '${want.length} people found'`);
    const pid = await t.js(`{ const x = document.querySelector('.adv-result tbody tr'); x.click(); x.dataset.pid }`);
    assert.deepStrictEqual(await t.js(`[FT.app.current, FT.app.view, !!document.querySelector('.overlay')]`), [pid, 'family', false]);

    // A kept search this version can't use doesn't stop it, and Start again empties it
    await t.js(`FT.app.viewState.search = { conds: [{ field: 'gone', op: 'is' }, { field: 'sex', op: 'is', a: 'X' }, null] }; FT.app.command('advancedSearch'); 0`);
    await t.until(`/2 people found/.test(${count})`);
    await t.click('Clear all');
    assert.deepStrictEqual(await t.js(`[${rows}.length, /Enter a condition/.test(${count}), FT.app.tree.dirty]`), [1, true, false]);
  },

  async 'the life summary under the list'(t) {
    await ready(t);
    const text = `document.querySelector('.sb-sum-body').textContent`;
    await t.js(`FT.app.go('I19', 'family'); 0`);
    assert.match(await t.js(text), /Beatrice Nora Underhay 1871–19541 sourceBirth24 Jul 1871.*Baptism1871.*Marriage.*with .*Death18 Sep 1954.*Burial.*Father.*Mother.*Husband.*child.*Siblings\d+$/s);
    // It follows whoever is highlighted, and the list above keeps its height
    // (measured in one go: just after the window opens, Windows adds the menu bar and everything gets lower)
    const tall = `document.querySelector('.sb-list').offsetHeight`;
    const father = await t.js(`FT.app.tree.primaryParents('I19').father.id`);
    const [height, after] = await t.js(`{ const before = ${tall}; document.querySelector('#main [data-pid="${father}"]').click(); [before, ${tall}] }`);
    assert.strictEqual(await t.js(`${text}.startsWith(FT.app.tree.displayName('${father}'))`), true);
    assert.deepStrictEqual([after, await t.js(`FT.app.current`)], [height, 'I19']);
    // Every kind of person in the tree can be shown
    await t.js(`FT.app.go('I1', 'individual'); for (const p of FT.app.tree.people()) FT.Sidebar.summary(p); 0`);
    // Hiding it is remembered, and gives the list the room
    await t.js(`document.querySelector('.sb-sum-head').click()`);
    assert.ok(await t.js(tall) > height);
    assert.deepStrictEqual(await t.js(`[${text}, JSON.parse(localStorage.getItem('ft.sidebar')).summary]`), ['', false]);
    // From the list of sources a name goes to the person's own page
    await t.js(`document.querySelector('.sb-sum-head').click(); FT.app.setView('sources'); document.querySelector('.sb-sum-body table .plink').click()`);
    assert.strictEqual(await t.js(`FT.app.view`), 'individual');
  },

  async 'on this day, under the list'(t) {
    await ready(t);
    const text = `document.querySelector('.sb-day').textContent`, on = (y, m, d) => t.js(`FT.Sidebar.now = () => new Date(${y}, ${m - 1}, ${d}); window.dispatchEvent(new Event('focus')); ${text}`);
    assert.match(await on(2026, 12, 25), /^On this day, 25 Dec \(4\)▾1824.* · (born|married|died) 202 years ago1896.*130 years ago1931.*95 years ago1976.*50 years ago$/);
    assert.match(await on(2027, 2, 28), /1804.*223 years ago/, 'born on 29 February');
    assert.match(await on(2026, 12, 23), /\(0\)▾No births, marriages or deaths on this day$/);
    // A name goes to that person, and from the list of sources to their own page
    await on(2026, 12, 25);
    await t.js(`FT.app.setView('sources'); document.querySelector('.sb-day .plink').click()`);
    assert.deepStrictEqual(await t.js(`[FT.app.view, FT.app.tree.onThisDay(FT.Sidebar.now())[0].people[0].id === FT.app.current]`), ['individual', true]);
    // It follows changes to the tree, and hiding it is remembered
    await t.js(`FT.app.tree.updatePerson('I1', { events: [{ type: 'BIRT', date: '25 DEC 1950' }] }); 0`);
    assert.match(await t.js(text), /\(5\)/);
    await t.js(`document.querySelector('.sb-day .sb-sum-head').click()`);
    assert.deepStrictEqual(await t.js(`[document.querySelector('.sb-day .sb-sum-body').offsetHeight, JSON.parse(localStorage.getItem('ft.sidebar')).day]`), [0, false]);
  },

  async 'the back and forward buttons of a mouse'(t) {
    await ready(t);
    await t.js(`FT.app.go('I2', 'family'); FT.app.go('I3'); 0`);
    const press = (button) => t.js(`{ const e = new MouseEvent('mouseup', { button: ${button}, bubbles: true, cancelable: true }); document.querySelector('#main').dispatchEvent(e); [FT.app.current, e.defaultPrevented] }`);
    assert.deepStrictEqual([await press(3), await press(3), await press(4), await press(1)], [['I2', true], ['I1', true], ['I2', true], ['I2', false]]);
    await t.key('BrowserForward');
    assert.strictEqual(await t.js(`FT.app.current`), 'I3');
    // Not while a window is open, and typing isn't lost
    await t.js(`FT.app.command('settings'); 0`);
    assert.deepStrictEqual(await press(3), ['I3', true]);
    await t.click('Close');
    await t.js(`FT.app.go('I3', 'individual'); 0`);
    await t.click('Edit');
    await t.type(GIVEN, 'Typed');
    assert.deepStrictEqual([await press(3), await t.dialogs()], [['I3', true], [KEEP]]);
  },

  async 'the source form says what each box is for'(t) {
    await ready(t);
    await t.js(`FT.app.setView('sources'); 0`);
    await t.click('+ New source');
    const tip = `document.querySelector('.src-help').textContent`, tall = `document.querySelector('.src-help').offsetHeight`;
    assert.match(await t.js(tip), /Sources are sorted by title/, 'the title, where the cursor starts');
    const rows = await t.js(`[...document.querySelectorAll('.overlay [data-help]')].map(x => x.dataset.help)`);
    assert.strictEqual(rows.length, 11);
    const height = await t.js(tall);
    for (const type of ['', 'Census', 'Book', 'Letter', 'Internet']) {
      const seen = new Set();
      for (const r of rows) {
        await t.js(`{ const type = document.querySelector('[data-help=type] select'); type.value = '${type}'; const x = document.querySelector('[data-help=${r}]').querySelector('.f, .note-area'); x.dispatchEvent(new Event('focusin', { bubbles: true })); 0 }`); // (a hidden window gets no real ones)
        seen.add(await t.js(tip));
        assert.strictEqual(await t.js(tall), height, type + ' ' + r + ': nothing moves');
      }
      assert.strictEqual(seen.size, 11, type);
      for (const x of seen) assert.match(x, /^[A-Z](?!.*undefined).*[."]\.?$/, type);
    }
  },

  async 'people with the same name are in order of birth'(t) {
    await ready(t);
    await t.js(`window.T = FT.app.tree; T.updatePerson('I102', { events: [{ type: 'BIRT', date: 'ABT 1995' }] }); T.updatePerson('I103', { events: [{ type: 'DEAT', date: '1800' }] }); FT.app.go('I1', 'family'); 0`);
    const order = (rows, id) => `[...document.querySelectorAll('${rows}')].map(r => ${id}).filter(x => ['I102', 'I103', 'I104'].includes(x))`;
    assert.deepStrictEqual(await t.js(order('.sb-row', 'r.dataset.pid')), ['I104', 'I102', 'I103'], 'nobody\'s birth date comes last');
    await t.js(`FT.app.go('I1', 'namelist'); 0`);
    assert.deepStrictEqual(await t.js(order('.nl-wrap tbody tr', 'r.cells[[...document.querySelectorAll(".nl-wrap thead th")].findIndex(x => x.textContent === "ID")].textContent')), ['I104', 'I102', 'I103']);
  },

  async 'living, yes or no'(t) {
    await ready(t);
    const id = await t.js(`FT.app.tree.people().find(p => (p.tags || []).some(x => x.startsWith('Test: no dates at all'))).id`);
    const person = `FT.app.tree.person('${id}')`, box = (n) => `[...document.querySelectorAll('.overlay .living input')][${n}]`;
    const shown = `[${box(0)}.checked, ${box(1)}.checked]`, events = `[...document.querySelectorAll('.overlay tr.ev-row select')].map(x => x.value)`;
    const open = async () => { await t.js(`FT.app.editPerson('${id}'); 0`); await t.until(`document.querySelector('.overlay .living')`); };
    const save = async () => { await t.click('Save'); await t.until(`!document.querySelector('.overlay')`); };
    const pick = (n) => t.js(`${box(n)}.click(); 0`);

    // Not known: neither. "No" adds a death with nothing in it
    await open();
    assert.deepStrictEqual(await t.js(shown), [false, false]);
    await pick(1);
    assert.deepStrictEqual([await t.js(shown), await t.js(events)], [[false, true], ['DEAT']]);
    await save();
    assert.deepStrictEqual(await t.js(`[${person}.events, FT.app.tree.livingStatus('${id}')]`), [[{ type: 'DEAT' }], 'dead']);

    // "Yes" takes it out again
    await open();
    await pick(0);
    assert.deepStrictEqual([await t.js(shown), await t.js(events)], [[true, false], []]);
    await save();
    assert.deepStrictEqual(await t.js(`[${person}.events, ${person}.living, FT.app.tree.livingStatus('${id}')]`), [[], true, 'living']);

    // Yes stays, whatever birth date is typed
    await open();
    await t.click('Birth');
    await t.js(`{ const d = document.querySelector('.overlay tr.ev-row td:nth-child(2) input'); d.value = '1850'; d.dispatchEvent(new Event('input', { bubbles: true })); d.dispatchEvent(new Event('change', { bubbles: true })); 0 }`);
    assert.deepStrictEqual(await t.js(shown), [true, false]);
    await t.key('Escape');
    await t.click('Discard');

    // A death with details is not thrown away, and trying things out changes nothing
    const dead = await t.js(`FT.app.tree.people().find(p => FT.app.tree.event(p, 'DEAT')?.date).id`);
    await t.js(`FT.app.editPerson('${dead}'); 0`);
    await pick(0);
    assert.deepStrictEqual(await t.js(shown), [false, true]);
    assert.match(await t.js(`document.querySelector('.toast').textContent`), /A death or burial is recorded/);
    await t.key('Escape');
    assert.deepStrictEqual(await t.dialogs(), []);
    await t.js(`FT.app.editPerson('I104'); 0`); // born 1990
    assert.deepStrictEqual(await t.js(shown), [true, false]);
    await pick(1);
    await pick(0);
    await t.key('Escape');
    assert.deepStrictEqual(await t.dialogs(), []);

    // Until someone chooses, it follows the birth date: over 105 is No. Yes can still be chosen, and is kept
    await t.js(`FT.app.editPerson('I104'); 0`);
    await t.js(`{ const d = document.querySelector('.overlay tr.ev-row td:nth-child(2) input'); d.value = '1850'; d.dispatchEvent(new Event('input', { bubbles: true })); d.dispatchEvent(new Event('change', { bubbles: true })); 0 }`);
    assert.deepStrictEqual(await t.js(shown), [false, true]);
    assert.match(await t.js(`document.querySelector('.overlay .living-why').textContent`), /more than 105 years ago/);
    await pick(0);
    assert.deepStrictEqual(await t.js(shown), [true, false]);
    await save();
    assert.deepStrictEqual(await t.js(`[FT.app.tree.person('I104').living, FT.app.tree.livingStatus('I104')]`), [true, 'living']);
  },

  async 'the Pedigree from the keyboard'(t) {
    await ready(t);
    await t.js(`FT.app.go('I1', 'pedigree'); document.querySelector('.pbox.root').focus(); 0`);
    const slot = `+document.activeElement.dataset.slot`;
    for (const [key, n] of [['ArrowRight', 2], ['ArrowDown', 3], ['ArrowRight', 6], ['ArrowUp', 5], ['ArrowLeft', 2]]) {
      await t.key(key);
      assert.strictEqual(await t.js(slot), n, key);
    }
    const father = await t.js(`FT.app.tree.parentFamilies('I1')[0].father.id`);
    await t.key('Enter');
    assert.deepStrictEqual(await t.js(`[FT.app.current, ${slot}]`), [father, 1]);
  },

  async 'menus and windows from the keyboard'(t) {
    await ready(t);
    await t.js(`FT.app.go('I1', 'family'); document.querySelector('.card .plink, .card a, .card button').focus(); window.was = document.activeElement; FT.UI.personMenu(FT.app, 'I1', 200, 200); 0`);
    await t.key('ArrowDown');
    assert.ok(await t.js(`document.activeElement.matches('.dropdown .item')`), 'the arrow keys move in the menu');
    await t.key('Escape');
    assert.deepStrictEqual(await t.js(`[!!document.querySelector('.dropdown'), document.activeElement === was]`), [false, true]);

    // Tab stays inside a window, and closing it goes back
    await t.js(`FT.UI.confirm('Sure?', 'A question'); 0`);
    const inside = `!!document.activeElement.closest('.dialog')`;
    assert.ok(await t.js(inside));
    const buttons = `[...document.querySelectorAll('.dialog button')]`;
    await t.js(`${buttons}.pop().focus()`);
    await t.key('Tab');
    assert.ok(await t.js(`document.activeElement === ${buttons}[0]`), 'Tab goes round to the first button');
    await t.key('Escape');
    assert.ok(await t.js(`document.activeElement === was`));
  },

  async 'right-clicking a word that is spelled wrong'(t) {
    await ready(t);
    const { Menu } = require('electron'), shown = [];
    Menu.prototype.popup = function () { shown.push(this.items.map(i => i.label).filter(Boolean)); };
    const fixed = [];
    t.win.webContents.replaceMisspelling = (word) => fixed.push(word);
    const click = (p) => t.win.webContents.emit('context-menu', {}, Object.assign({ isEditable: true, editFlags: {}, selectionText: '', dictionarySuggestions: [] }, p));
    click({ misspelledWord: 'Merriage', dictionarySuggestions: ['Marriage'] });
    click({ isEditable: false });
    assert.deepStrictEqual(shown.map(x => x.slice(0, 2)), [['Marriage', 'Add to dictionary']]);
    // Notes are checked; names and places are not
    await t.js(`FT.app.editPerson('I1'); 0`);
    await t.click('+ Add note');
    assert.deepStrictEqual(await t.js(`[document.querySelector('.overlay ${GIVEN}'), [...document.querySelectorAll('.overlay .note-area')].pop()].map(x => x.spellcheck)`), [false, true]);
  },

  async 'a note on an event'(t) {
    await ready(t);
    await t.js(`FT.app.editPerson('I1'); 0`);
    await t.js(`[...document.querySelectorAll('.overlay .iconbtn')].find(b => b.title === 'Add a note').click()`);
    assert.ok(await t.js(`document.activeElement.offsetWidth > 700`), 'there is room to write');
    await t.type('.overlay tr.note-row .note-area', 'Born at home');
    await t.click('Save');
    await t.until(`!document.querySelector('.overlay')`);
    assert.strictEqual(await t.js(`FT.app.tree.birth(FT.app.tree.person('I1')).note`), 'Born at home');
  },

  async 'bold, italics and lists in notes'(t) {
    await ready(t);
    const area = `[...document.querySelectorAll('.overlay .note-area')].pop()`, html = () => t.js(`FT.RichText.toHtml(FT.RichText.fromHtml(${area}.innerHTML, true))`);
    const key = (k, o) => t.js(`${area}.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ key: '${k}', ctrlKey: true, bubbles: true, cancelable: true }, ${JSON.stringify(o || {})})))`);
    const paste = (type, data) => t.js(`{ const d = new DataTransfer(); d.setData('${type}', ${JSON.stringify(data)}); ${area}.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); 0 }`);
    const type = (text) => t.js(`document.execCommand('insertText', false, ${JSON.stringify(text)}); 0`), enter = () => t.js(`document.execCommand('insertParagraph'); 0`);
    await t.js(`FT.app.editPerson('I1'); 0`);
    await t.click('+ Add note');
    assert.deepStrictEqual(await t.js(`[document.activeElement === ${area}, ${area}.classList.contains('blank')]`), [true, true]);
    await type('He was ');
    assert.strictEqual(await key('b'), false, 'Ctrl+B is for the note, not the Names sidebar');
    assert.strictEqual(await t.js(`${area}.parentElement.querySelector('[data-cmd=bold]').getAttribute('aria-pressed')`), 'true');
    await type('tall');
    await key('b');
    await type('  and kind.');
    await enter();
    await key('*', { shiftKey: true, code: 'Digit8' });
    await type('One');
    await enter();
    await type('Two');
    await enter();
    await enter(); // a second one ends the list
    await type('End <b>');
    assert.strictEqual(await html(), '<p>He was <b>tall</b> \u00A0and kind.</p><ul><li>One<br></li><li>Two<br></li></ul><p>End &lt;b&gt;</p>');
    // Pasting keeps the words and the look, and nothing else
    await paste('text/html', '<html><body><!--StartFragment--><p style="color:red"> with <i>care</i><img src=x onerror="window.bad = 1"></p><script>window.bad = 1</' + 'script><!--EndFragment--></body></html>');
    await paste('text/plain', '\u00A7 <i>x</i>');
    assert.match(await html(), /<p>End &lt;b&gt;with <i>care(<\/i>)?\u00A7 &lt;i&gt;x&lt;\/i&gt;(<\/i>)?<\/p>$/);
    assert.deepStrictEqual(await t.js(`[window.bad || 0, ${area}.querySelectorAll('img, script, p, [style]').length]`), [0, 0]);
    const text = await t.js(`FT.RichText.toText(FT.RichText.fromHtml(${area}.innerHTML, true))`);
    // Undo and redo are for the typing
    await t.js(`FT.app.command('undo'); 0`);
    assert.doesNotMatch(await html(), /\u00A7/);
    await t.js(`FT.app.command('redo'); 0`);
    assert.match(await html(), /\u00A7/);
    // An event's note keeps its look when the table is drawn again
    await t.js(`[...document.querySelectorAll('.overlay .iconbtn')].find(b => b.title === 'Add a note').click()`);
    const first = `document.querySelector('.overlay .note-row .note-area')`;
    await t.js(`${first}.focus(); document.execCommand('insertText', false, 'At home'); document.execCommand('selectAll'); ${first}.parentElement.querySelector('[data-cmd=italic]').click(); 0`);
    await t.click('Burial');
    assert.strictEqual(await t.js(`${first}.innerHTML`), '<div><i>At home</i></div>');
    await t.click('Save');
    await t.until(`!document.querySelector('.overlay')`);
    assert.deepStrictEqual(await t.js(`[FT.app.tree.person('I1').notes.slice(-1)[0], FT.app.tree.birth(FT.app.tree.person('I1')).note]`), [text, 'At home']);

    // On the screen
    await t.js(`FT.app.go('I1', 'individual'); 0`);
    const shown = `[...document.querySelectorAll('#main .one-note')].pop()`;
    assert.deepStrictEqual(await t.js(`[${shown}.querySelector('b').textContent, ${shown}.querySelectorAll('ul li').length, document.querySelector('#main .notes-text > i').textContent]`), ['tall', 2, 'At home']);
    // Opening and saving without typing changes nothing
    await t.js(`FT.app.command('save'); 0`);
    await t.until(`!FT.app.tree.dirty`);
    await t.js(`FT.app.editPerson('I1'); 0`);
    await t.click('Save');
    await t.until(`!document.querySelector('.overlay')`);
    assert.strictEqual(await t.js(`FT.app.tree.dirty`), false);
    const file = fs.readFileSync(t.tree, 'utf8');
    assert.ok(file.includes('\n1 NOTE He was tall  and kind.\r\n2 CONT • One\r\n2 CONT • Two\r\n2 CONT End <b>') && file.includes('\n2 TRAN <p>He was <b>tall</b>'), 'plain text first');
    // Search finds it, list marks and all
    await t.js(`FT.app.command('findEverywhere'); 0`);
    await t.type('.overlay input[type=search]', 'tall two end');
    await t.until(`document.querySelector('.overlay .item')`);
    await t.js(`document.querySelector('.overlay .item').click(); 0`);
    await t.until(`${shown}.classList.contains('found-here')`);

    // A comment about a use of a source, and one about the source
    await t.js(`FT.app.go('I19', 'individual'); [...document.querySelectorAll('#ind-sources button')].find(b => b.textContent === 'Edit…').click(); 0`);
    await t.js(`${area}.focus(); document.execCommand('selectAll'); document.execCommand('insertText', false, 'Clear'); document.execCommand('selectAll'); 0`);
    await key('b');
    await t.click('Save');
    await t.until(`!document.querySelector('.overlay')`);
    assert.strictEqual(await t.js(`document.querySelector('#ind-sources .notes-text.muted b').textContent`), 'Clear');
  },

  async 'the other screens say what things are'(t) {
    await ready(t);
    await t.js(`FT.app.go('I1', 'relationship'); 0`);
    assert.match(await t.js(`document.querySelector('#main').textContent`), /Choose a person to compare with Edith Hartley\./);
    await t.js(`FT.app.go('I1', 'timeline'); 0`);
    assert.deepStrictEqual(await t.js(`[...document.querySelectorAll('.tl .evtxt')].map(x => x.textContent)`), ['Birth 1962', 'Marriage 1986']);
    await t.js(`FT.app.go('I1', 'descendants'); 0`);
    assert.match(await t.js(`document.querySelector('.desc').textContent`), /m\. 1986 \S* ?Silas Whitmore/);
    await t.js(`FT.app.go('I1', 'family'); 0`);
    assert.strictEqual(await t.js(`[...document.querySelectorAll('#main button')].filter(b => /child/i.test(b.textContent)).length`), 1);
  },

  async 'the backups folder is the open tree\'s own'(t) {
    await ready(t);
    const { Menu, shell } = require('electron');
    const opened = [];
    shell.openPath = async (p) => { opened.push(p); return ''; };
    const show = () => Menu.getApplicationMenu().items[0].submenu.items.find(i => i.label === 'Open backups folder').click();
    show();
    assert.deepStrictEqual([opened, t.asked.map(a => a.options.message)], [[], ['No backups found for this tree.']]);
    await t.js(`FT.app.command('save'); 0`);
    const dir = path.join(path.dirname(t.tree), 'FamilyTree backups');
    await t.until(() => fs.existsSync(dir));
    show();
    assert.deepStrictEqual(opened.map(p => p.toLowerCase()), [dir.toLowerCase()]);
  },

  async 'a change that would make someone their own ancestor is refused'(t) {
    await ready(t);
    // Edith's father can't also be her child: the family window says so and stays open, with what was typed
    const before = await t.js(`JSON.stringify(FT.app.tree.data)`);
    await t.js(`window.T = FT.app.tree; window.fid = T.spouseFamilies('I1')[0].fam; window.dad = T.primaryParents('I1').father.id; FT.app.editFamily(fid); 0`);
    await t.click('+ Add note');
    await t.type('.overlay .note-area', 'Typed already');
    await t.js(`T.familyProblem = ((real) => function (f, parents, kids) { return real.call(this, f, parents, kids.concat({ id: dad, pedi: 'birth' })); })(T.familyProblem); 0`);
    await t.click('Save');
    await t.until(`document.querySelector('.toast')`);
    assert.match(await t.js(`document.querySelector('.toast').textContent`), /Edwin Hartley is an ancestor of Edith Hartley/);
    assert.strictEqual(await t.js(`[...document.querySelectorAll('.overlay .note-area')].pop().textContent`), 'Typed already');
    assert.strictEqual(await t.js(`JSON.stringify(T.data)`), before);

    // The same from "Add child"
    await t.js(`document.querySelector('.toast').remove(); FT.app.getPerson = async () => ({ id: dad }); FT.app.addChildToFamily(fid); 0`);
    await t.until(`document.querySelector('.toast')`);
    assert.match(await t.js(`document.querySelector('.toast').textContent`), /is an ancestor of/);
    assert.strictEqual(await t.js(`JSON.stringify(T.data)`), before);
  },

  async 'the settings window'(t) {
    await ready(t);
    const { Menu } = require('electron');
    const menu = (top, label) => Menu.getApplicationMenu().items.find(i => i.label.replace('&', '') === top).submenu.items.find(i => i.label === label).click();
    const box = (key) => `document.querySelector('.set-dialog [data-key="${key}"]')`;
    const choose = (key, text) => t.js(`{ const x = ${box(key)}; x.focus(); x.selectedIndex = [...x.options].findIndex(o => o.textContent.startsWith(${JSON.stringify(text)})); if (x.selectedIndex < 0) throw new Error('No choice: ' + ${JSON.stringify(text)}); x.dispatchEvent(new Event('change', { bubbles: true })); 0 }`);
    const kept = (key) => (JSON.parse(fs.readFileSync(path.join(t.dir, 'user', 'settings.json'), 'utf8')).prefs || {})[key];
    const row = (pid) => t.js(`document.querySelector('.sb-row[data-pid="${pid}"] .nm').textContent.trim()`);
    const tree = await t.js(`JSON.stringify(FT.app.tree.data)`), text = `FT.Gedcom7.exportGedcom7(FT.app.tree).replace(/^[12] (DATE|TIME) .*$/m, '').replace(/^2 TIME .*$/gm, '')`, file = await t.js(text);
    const csv = `new Promise(done => { const real = FT.Storage.exportText; FT.Storage.exportText = async (n, text) => { FT.Storage.exportText = real; done(text); return null; };
      FT.app.setView('namelist'); [...document.querySelectorAll('#main button')].find(b => b.textContent === 'Export list (CSV)…').click(); })`;
    const list = await t.js(csv);
    await t.js(`FT.app.go('I1', 'individual'); 0`);
    assert.strictEqual(await t.js(`document.querySelector('.home-star') && document.querySelectorAll('.num-after').length`), 0);

    menu('File', 'Settings…');
    await t.until(`document.querySelector('.set-dialog')`);
    assert.deepStrictEqual(await t.js(`[...document.querySelectorAll('.set-tabs button')].map(b => b.textContent)`), ['Startup and saving', 'Folders', 'Names and dates', 'Display']);

    // Fewer backups asks first, because it deletes some
    await choose('keepBackups', '25');
    assert.deepStrictEqual(await t.dialogs(), ['Settings', 'Keep fewer backups?']);
    await t.click('Cancel');
    await t.until(`${box('keepBackups')}.value === '100'`);
    assert.strictEqual(kept('keepBackups'), undefined);
    await choose('keepBackups', '25');
    await t.click('Keep 25');
    await t.until(() => kept('keepBackups') === 25);

    await t.click('Names and dates');
    // Spelling: a language Windows doesn't have is said to be missing, and nothing is downloaded
    const { session } = require('electron'), ses = session.defaultSession;
    assert.ok(ses.getSpellCheckerLanguages().length <= (await t.js(`FT.Prefs.spellLanguages.length`)));
    await choose('spellCheck', 'Off');
    await t.until(() => kept('spellCheck') === 'off' && !ses.isSpellCheckerEnabled());
    ses.emit('spellcheck-dictionary-download-failure', {}, 'sq');
    await choose('spellCheck', 'Albanian');
    await t.until(() => kept('spellCheck') === 'sq');
    await choose('spellCheck', 'Windows languages');
    await t.until(() => kept('spellCheck') === 'windows' && ses.isSpellCheckerEnabled());

    // Names and dates on the screen
    await t.js(`${box('capitals')}.click(); 0`);
    await choose('nicknames', 'John (Jack)');
    await choose('number', 'Person ID');
    await choose('dateFormat', 'January 10, 1959');
    await t.until(() => kept('dateFormat') === 'mdy-long');
    assert.strictEqual(await row('I91'), '♂SANDYWELL, Henry James (Harry) III, OBE [I91]');
    assert.match(await t.js(`document.querySelector('#main').textContent`), /Edith HARTLEY[^]*September 28, 1962/);
    await choose('nicknames', 'John “Jack”');
    await choose('number', 'ID #');
    await t.until(() => kept('number') === 'refn');
    assert.deepStrictEqual([await row('I91'), await row('I90')].map(x => x.replace(/^\S*?(?=[A-Z])/, '')).map(x => /“Harry”|\[27\]$/.test(x)), [true, true]);
    assert.strictEqual(await t.js(`JSON.stringify(FT.app.tree.data) === ${JSON.stringify(tree)} && !FT.app.tree.dirty`), true);

    // The size of everything: the same as Zoom in the View menu
    await t.click('Display');
    await choose('units', 'Inches');
    await t.until(() => kept('units') === 'in');
    await choose('textSize', '125%');
    await t.until(() => Math.round(t.win.webContents.getZoomFactor() * 100) === 125);
    menu('View', 'Zoom in');
    await t.until(`${box('textSize')}.selectedOptions[0].textContent === '150%'`);
    assert.deepStrictEqual([Math.round(t.win.webContents.getZoomFactor() * 100), kept('textSize')], [150, 150]);
    menu('View', 'Actual size');
    await t.until(`${box('textSize')}.selectedOptions[0].textContent === '100%'`);

    // The list of names on the left, where dragging its edge to the right makes it wider
    await choose('sideList', 'Left');
    const at = (id) => t.js(`{ const r = document.querySelector('${id}').getBoundingClientRect(); [r.left, r.width].map(Math.round) }`);
    assert.ok((await at('#side'))[0] < (await at('#main'))[0]);
    const was = (await at('#side'))[1];
    await t.js(`{ const ev = (type, x) => new MouseEvent(type, { clientX: x, button: 0, bubbles: true }), g = document.querySelector('.sb-grip');
      g.dispatchEvent(ev('mousedown', 300)); document.dispatchEvent(ev('mousemove', 340)); document.dispatchEvent(ev('mouseup', 340)); 0 }`);
    assert.strictEqual((await at('#side'))[1], was + 40);

    // Back to the defaults, one tab at a time
    await t.click('Restore defaults…');
    await t.click('Restore defaults');
    await t.until(() => kept('sideList') === 'right');
    assert.ok((await at('#side'))[0] > (await at('#main'))[0]);
    assert.strictEqual(kept('capitals'), true);

    // What is exported and saved has names and dates as they are in the tree
    await t.click('Close');
    assert.strictEqual(await t.js(csv), list);
    assert.ok(await t.js(text) === file, 'the file is the same');
  },

  async 'the Reports window'(t) {
    await ready(t);
    const { app, Menu, shell, BrowserWindow } = require('electron');
    const opened = [], printed = [], out = path.join(t.dir, 'reports'), user = path.join(t.dir, 'user');
    fs.mkdirSync(out);
    shell.openPath = async (file) => { opened.push(path.basename(file)); return ''; };
    app.on('browser-window-created', (e, w) => { w.webContents.print = (o, done) => { printed.push(o); done(true); }; });
    const item = (label) => Menu.getApplicationMenu().items.find(i => i.label === '&Reports').submenu.items.find(i => i.label === label).click();
    const page = `document.querySelector('.rep-page').contentDocument`, box = (key) => `document.querySelector('.rep-dialog [data-key="${key}"]')`;
    const pick = (what, label) => t.js(`{ const x = ${what}; x.selectedIndex = [...x.options].findIndex(o => o.textContent === ${JSON.stringify(label)}); if (x.selectedIndex < 0) throw new Error('No choice: ' + ${JSON.stringify(label)}); x.dispatchEvent(new Event('change', { bubbles: true })); 0 }`);
    const report = (label) => pick(`document.querySelector('#rep-kind')`, label), format = (label) => pick(`document.querySelector('.rep-format select')`, label);
    const shows = (text) => t.until(`${page} && ${page}.body && ${page}.body.textContent.includes(${JSON.stringify(text)})`);
    const info = () => t.js(`document.querySelector('.rep-dialog footer .left').textContent`);
    const toast = (text) => t.until(`[...document.querySelectorAll('.toast')].some(x => x.textContent.includes(${JSON.stringify(text)}))`);
    const save = async (name, label) => { await format(label); t.answers.push({ filePath: path.join(out, name) }); await t.click('Save…'); };
    const tree = fs.readFileSync(t.tree, 'utf8'), data = await t.js(`JSON.stringify(FT.app.tree.data)`);

    // Each report in the menu opens the window on that report, about the selected person
    for (const [label, name, text] of [['Family group sheet…', 'Family group sheet', 'Husband: Silas Whitmore'], ['Pedigree chart…', 'Pedigree chart', 'Pedigree Chart of Edith Hartley'], ['Descendant list…', 'Descendant list', 'Descendants of Edith Hartley'],
      ['Narrative report…', 'Narrative report', 'Edith Hartley was born on 28 Sep 1962'], ['Timeline…', 'Timeline', 'Marriage to Silas Whitmore'], ['Calendar…', 'Calendar', 'January 20'], ['Box, fan and wall charts…', 'Box, fan and wall charts', 'Ancestors of Edith Hartley']]) {
      item(label);
      await t.until(`document.querySelector('.rep-dialog')`);
      assert.strictEqual(await t.js(`document.querySelector('#rep-kind').selectedOptions[0].textContent`), name);
      await shows(text);
      await t.key('Escape');
      assert.deepStrictEqual(await t.dialogs(), []);
    }

    // The options change the preview, and are remembered
    item('Narrative report…');
    await shows('Generation 1');
    await pick(box('who'), 'Ancestors');
    await shows('Grandparents');
    assert.ok(!/Silas Whitmore was born/.test(await t.js(`${page}.querySelector('h2:last-of-type').textContent`)));
    await t.js(`${box('hideLiving')}.click(); 0`);
    await t.until(`!${page}.body.textContent.includes('1962')`);
    await t.js(`${box('hideLiving')}.click(); 0`);
    await shows('1962');
    // A link goes to another part of the report, and leaves the preview as it is
    assert.deepStrictEqual(await t.js(`{ const a = [...${page}.querySelectorAll('a[href]')].pop(); a.click(); [!!${page}.querySelector('h1'), ${page}.defaultView.scrollY > 0] }`), [true, true]);

    // Someone else: a person the tree has no family for has no family group sheet
    await t.click('Change…');
    await t.type('.dialog.narrow input.f', 'Hangul');
    await t.key('Escape');
    assert.deepStrictEqual(await t.dialogs(), ['Reports']);

    // Saved in every format, opened afterwards or not
    await save('story.pdf', 'PDF');
    await toast('Saved story.pdf');
    await t.js(`{ const x = [...document.querySelectorAll('.rep-dialog footer input')].pop(); x.click(); 0 }`);
    for (const [name, label, start] of [['story.docx', 'Word', 'PK'], ['story.xlsx', 'Excel', 'PK'], ['story.epub', 'E-book (EPUB)', 'PK'], ['story.html', 'Web page (HTML)', '<!DOCTYPE html>'], ['story.md', 'Markdown', '# Ancestors of Edith Hartley']]) {
      await save(name, label);
      await toast('Saved ' + name);
      assert.strictEqual(fs.readFileSync(path.join(out, name), 'latin1').slice(0, start.length), start);
    }
    assert.strictEqual(fs.readFileSync(path.join(out, 'story.pdf'), 'latin1').slice(0, 5), '%PDF-');
    assert.deepStrictEqual(opened, ['story.pdf']);
    assert.strictEqual(t.asked[0].options.defaultPath, path.join(path.dirname(t.tree), 'Narrative - Edith Hartley.pdf'));

    // It never takes the place of the tree, or of another file without asking
    t.answers.push({ filePath: t.tree });
    await t.click('Save…');
    await toast('Saved test-tree.ged.md');
    assert.strictEqual(fs.readFileSync(t.tree, 'utf8'), tree);
    fs.writeFileSync(path.join(out, 'other.md'), 'mine');
    t.answers.push({ filePath: path.join(out, 'other') }, { response: 1 }, { canceled: true });
    await t.click('Save…');
    await t.until(() => t.asked.filter(x => x.kind === 'showMessageBox').length === 1);
    await t.wait(200);
    assert.strictEqual(fs.readFileSync(path.join(out, 'other.md'), 'utf8'), 'mine');
    // Something in the way: it says so
    fs.mkdirSync(path.join(out, 'folder.md'));
    await save('folder.md', 'Markdown');
    await toast('Could not save: folder.md is open in another program');
    assert.deepStrictEqual(fs.readdirSync(out).filter(x => /saving/.test(x)), []);

    // A wall chart: its size, and one page as large as the chart
    await report('Box, fan and wall charts');
    await pick(box('up'), '8');
    await pick(box('fit'), 'Multiple sheets');
    await shows('Row 1 of 2');
    assert.match(await info(), /^59 people\. \d+ sheets \(2 × \d\), [\d.]+ × [\d.]+ cm total$/);
    assert.deepStrictEqual(await t.js(`[...document.querySelectorAll('.rep-format option')].map(o => o.textContent)`), ['PDF', 'Web page (HTML)']);
    await t.click('Print…');
    await t.until(() => printed.length === 1);
    assert.deepStrictEqual([printed[0].pageSize, printed[0].landscape], ['A4', false]);
    await pick(box('fit'), 'One large page');
    await t.until(`[...document.querySelectorAll('.rep-dialog footer button')].find(b => b.textContent === 'Print…').disabled`);
    await save('wall.pdf', 'PDF');
    await toast('Saved wall.pdf');
    const [, w, h] = /MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)/.exec(fs.readFileSync(path.join(out, 'wall.pdf'), 'latin1')).map(Number), size = /([\d.]+) × ([\d.]+) cm/.exec(await info()).slice(1).map(Number);
    assert.ok(Math.abs(w / 72 * 2.54 - size[0]) < 0.1 && Math.abs(h / 72 * 2.54 - size[1]) < 0.1, `${w} × ${h} points for ${size} cm`);

    // Nothing is left behind, and the tree is as it was
    assert.deepStrictEqual([BrowserWindow.getAllWindows().length, fs.readdirSync(user).filter(x => /^report/.test(x))], [1, []]);
    await t.click('Close');
    assert.strictEqual(await t.js(`JSON.stringify(FT.app.tree.data) === ${JSON.stringify(data)} && !FT.app.tree.dirty`), true);
    await t.js(`FT.app.command('report', { pid: 'I60' }); 0`);
    await shows('Barnaby Larkspur');
    assert.deepStrictEqual(await t.js(`[document.querySelector('#rep-kind').selectedIndex, ${box('fit')}.selectedOptions[0].textContent, ${box('up')}.value]`), [6, 'One large page', '8']);
  },

  async 'colours can be read in every theme'(t) {
    await ready(t);
    const { lightness, inkOn } = require('../src/js/look.js');
    const ratio = (a, b) => { const [x, y] = [lightness(a), lightness(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    // The colours as the page works them out, on the page and (for .sel) on a selected row
    const read = `(() => { const names = ['bg', 'panel', 'field', 'ink', 'head-ink', 'muted', 'bar', 'nav', 'nav-hover', 'nav-ink', 'beige', 'accent', 'accent-soft', 'hover', 'sel', 'gold', 'gold-soft', 'unk-soft', 'male', 'female', 'warn', 'warn-soft', 'ok', 'ok-soft'];
      const all = (cls) => { const x = document.createElement('div'); x.className = cls; document.body.append(x);
        const r = Object.fromEntries(names.map(n => { x.style.color = 'var(--' + n + ')'; return [n, '#' + getComputedStyle(x).color.match(/[\\d.]+/g).slice(0, 3).map(v => Math.round(+v).toString(16).padStart(2, '0')).join('')]; })); x.remove(); return r; };
      return [all(''), all('sel')]; })()`;
    const { LIST } = require('../src/js/settings.js'), looks = new Set(), bad = [];
    for (const theme of LIST.theme.values) for (const contrast of LIST.contrast.values) {
      await t.js(`FT.Look.theme('${theme}', '${contrast}')`);
      const [c, sel] = await t.js(read), least = contrast === 'standard' ? 4.5 : 7;
      looks.add(JSON.stringify(c));
      const check = (on, text, min) => { if (ratio(on, text) < min) bad.push(`${theme} ${contrast}: ${text} on ${on} is ${ratio(on, text).toFixed(2)}, not ${min}`); };
      for (const on of ['bg', 'panel', 'field', 'accent-soft', 'hover', 'unk-soft', 'gold-soft']) for (const text of ['ink', 'muted']) check(c[on], c[text], least);
      for (const [on, text] of [['beige', 'ink'], ['beige', 'head-ink'], ['panel', 'accent'], ['field', 'accent'], ['accent-soft', 'accent'], ['nav', 'nav-ink'], ['gold', 'ink']]) check(c[on], c[text], least);
      for (const on of ['bar', 'accent']) check(c[on], '#ffffff', least);
      check(c['nav-hover'], c['nav-ink'], 4.5);
      for (const [on, text] of [['panel', 'warn'], ['warn-soft', 'warn'], ['ok-soft', 'ok']]) check(c[on], c[text], 4.5);
      for (const text of ['male', 'female']) check(c.panel, c[text], contrast === 'standard' ? 3 : 4.5); // signs and edges, not words
      for (const text of ['ink', 'muted', 'warn']) check(sel.sel, sel[text], contrast === 'standard' ? 4.5 : text === 'warn' ? 5 : 7);
    }
    assert.deepStrictEqual(bad, []);
    assert.strictEqual(looks.size, LIST.theme.values.length * LIST.contrast.values.length, 'each looks different');
    assert.deepStrictEqual(['#ffffff', '#000000', '#1b3a2a', '#f6efe2', '#777777'].map(inkOn), ['#000000', '#ffffff', '#ffffff', '#000000', '#000000']);
    for (let i = 0; i < 256; i += 5) { const g = '#' + i.toString(16).padStart(2, '0').repeat(3); assert.ok(ratio(g, inkOn(g)) >= 4.5, g); }
  },

  async 'choosing colours in the settings'(t) {
    await ready(t);
    const file = path.join(t.dir, 'user', 'settings.json'), kept = () => JSON.parse(fs.readFileSync(file, 'utf8'));
    const css = (selector, what) => t.js(`getComputedStyle(document.querySelector('${selector}')).${what}`);
    const pick = (key, value) => t.js(`{ const x = document.querySelector('.set-dialog [data-key="${key}"]'); x.value = '${value}'; x.dispatchEvent(new Event('change', { bubbles: true })); 0 }`);
    const saved = fs.readFileSync(t.tree, 'utf8'), bar = await css('#topbar', 'backgroundColor');
    await t.js(`FT.app.go('I1', 'pedigree'); FT.app.command('settings'); 0`);
    await t.click('Display');
    await t.js(`{ const x = document.querySelector('[data-key=theme]'); x.selectedIndex = 1; x.dispatchEvent(new Event('change', { bubbles: true })); 0 }`);
    await t.until(() => kept().prefs.theme === 'blue');
    assert.notStrictEqual(await css('#topbar', 'backgroundColor'), bar);

    // The chart background: only on Pedigree and Family, with text that can be read, and not on paper
    await pick('chartColor', '#1b3a2a');
    await t.until(() => kept().prefs.chartColor === '#1b3a2a');
    assert.deepStrictEqual([await css('#main', 'backgroundColor'), await css('.ped-head h1', 'color'), await css('.pbox.root .n', 'color') !== 'rgb(255, 255, 255)'], ['rgb(27, 58, 42)', 'rgb(255, 255, 255)', true]);
    await t.js(`FT.app.setView('family'); 0`);
    assert.deepStrictEqual([await css('#main', 'backgroundColor'), await css('.view-head h2', 'color')], ['rgb(27, 58, 42)', 'rgb(255, 255, 255)']);
    await t.js(`FT.app.setView('individual'); 0`);
    assert.strictEqual(await css('#main', 'backgroundColor'), 'rgba(0, 0, 0, 0)');
    await t.js(`FT.app.setView('family'); 0`);
    t.win.webContents.debugger.attach('1.3');
    await t.win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { media: 'print' });
    assert.deepStrictEqual([await css('#main', 'backgroundColor'), await css('.view-head h2', 'color') !== 'rgb(255, 255, 255)'], ['rgba(0, 0, 0, 0)', true]);
    await t.win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { media: '' });
    t.win.webContents.debugger.detach();
    await t.click('Clear');
    await t.until(() => kept().prefs.chartColor === '');

    // This tree's own colour goes with the file, and with a copy of it, but not into it
    await pick('treeColor', '#c02080');
    await t.until(`document.body.classList.contains('tree-color')`);
    assert.deepStrictEqual(Object.values(kept().treeColors), ['#c02080']);
    assert.match(await t.js(`FT.Storage.setTreeColor('', 'red')`), /Invalid/);
    await t.click('Close');
    const copy = path.join(t.dir, 'tree', 'copy.ged');
    t.answers.push({ filePath: copy });
    await t.js(`FT.app.command('saveAs')`);
    await t.until(`FT.app.path === ${JSON.stringify(copy)}`);
    assert.deepStrictEqual(Object.values(kept().treeColors), ['#c02080', '#c02080']);
    await t.js(`FT.app.command('settings'); 0`);
    await t.click('Display');
    await t.click('Clear');
    await t.until(`!document.body.classList.contains('tree-color')`);
    await t.click('Close');
    await t.js(`FT.app.command('openPath', ${JSON.stringify(t.tree)})`);
    await t.until(`document.body.classList.contains('tree-color') && FT.app.treeColor === '#c02080'`);
    assert.ok(fs.readFileSync(t.tree, 'utf8') === saved && !/c02080/i.test(fs.readFileSync(copy, 'utf8')));
    // A tree with no file yet has none, and it can't be chosen
    await t.js(`FT.app.setTree(new FT.Tree(), null); FT.app.command('settings'); 0`);
    await t.until(`!document.body.classList.contains('tree-color')`);
    assert.strictEqual(await t.js(`document.querySelector('[data-key=treeColor]').disabled`), true);
  },

  async 'finding problems'(t) {
    await ready(t);
    const { Menu } = require('electron');
    const rows = `[...document.querySelectorAll('[data-problem]')]`, count = () => t.js(rows + '.length');
    const button = (text, label) => t.js(`{ const r = ${rows}.find(x => x.textContent.includes(${JSON.stringify(text)})); [...r.querySelectorAll('button')].find(b => b.textContent === '${label}').click(); 0 }`);
    const before = await t.js(`JSON.stringify(FT.app.tree.data)`);
    assert.strictEqual(await t.js(`document.querySelectorAll('.alert-mark').length`), 0, 'no marks unless they are turned on');
    Menu.getApplicationMenu().items.find(i => i.label.replace('&', '') === 'Tools').submenu.items.find(i => i.label === 'Find problems…').click();
    await t.until(rows + '.length');
    const all = await count();
    assert.match(await t.js(rows + '[0].textContent'), /Backwards Calendar.*Death \(1890\) is before birth \(1900\)/);

    // One kind only
    await t.js(`{ const x = document.querySelector('.prob-top select'); x.value = 'checkDeathAge'; x.dispatchEvent(new Event('change', { bubbles: true })); 0 }`);
    assert.strictEqual(await count(), 3);

    // Ignored, still so next time, and put back
    await button('Methuselina', 'Ignore');
    assert.strictEqual(await count(), 2);
    await t.click('Close');
    await t.js(`FT.app.command('problems'); 0`);
    await t.until(rows + '.length === 2');
    await t.js(`document.querySelector('.prob-dialog input[type=checkbox]').click(); 0`);
    await button('Methuselina', 'Restore');
    await t.js(`document.querySelector('.prob-dialog input[type=checkbox]').click(); 0`);
    assert.strictEqual(await count(), 3);
    assert.deepStrictEqual(await t.js(`localStorage.getItem('ft.ignoredProblems')`), '[]');

    // The options count at once
    await t.click('Options…');
    const limit = async (key, value) => { await t.js(`{ const x = document.querySelector('.prob-options [data-key=${key}]'); x.value = '${value}'; x.dispatchEvent(new Event('change', { bubbles: true })); 0 }`); await t.wait(100); return t.js(`[document.querySelector('.prob-options [data-key=${key}]').value, FT.Prefs.values.${key}]`); };
    assert.deepStrictEqual(await limit('deathAge', 110), ['110', 110]);
    assert.deepStrictEqual(await limit('deathAge', 'x'), ['110', 110]);
    assert.deepStrictEqual(await limit('motherAgeMin', 60), ['14', 14], 'more than the maximum');
    await t.click('Close');
    assert.strictEqual(await count(), 2);
    await t.click('Options…');
    await t.click('Clear all');
    await t.until(`!FT.Prefs.values.checkOtherSurname && !FT.Prefs.values.checkSurname`);
    await t.click('Close');
    assert.match(await t.js(`document.querySelector('.prob-dialog').textContent`), /All checks are turned off/);
    await t.click('Options…');
    await t.click('Restore defaults…');
    await t.click('Restore defaults');
    await t.until(`FT.Prefs.values.checkSurname && FT.Prefs.values.deathAge === 100`);
    await t.click('Close');
    assert.strictEqual(await count(), all);
    assert.strictEqual(await t.js(`JSON.stringify(FT.app.tree.data)`), before);

    // Put right from the list, and it is gone from it
    await button('Backwards Calendar', 'Edit…');
    await t.until(`document.querySelectorAll('.overlay').length === 2`);
    await t.js(`{ const d = [...document.querySelectorAll('.overlay')].pop().querySelectorAll('tr.ev-row td:nth-child(2) input')[1]; d.value = '1980'; d.dispatchEvent(new Event('input', { bubbles: true })); d.dispatchEvent(new Event('change', { bubbles: true })); 0 }`);
    await t.click('Save');
    await t.until(rows + `.length === ${all - 1}`);

    // A name goes to that person. Marks and a line saying what is wrong, if they are turned on.
    await t.js(`{ const r = ${rows}.find(x => x.textContent.includes('Methuselina')); r.querySelector('a').click(); 0 }`);
    assert.deepStrictEqual([await t.dialogs(), await t.js(`[FT.app.current, FT.app.view]`), await t.js(`document.querySelectorAll('.alert-mark, .alert-line').length`)], [[], ['I128', 'individual'], 0]);
    await t.js(`FT.Prefs.set('problemAlerts', true).then(() => FT.app.render())`);
    assert.match(await t.js(`document.querySelector('.alert-line').textContent`), /Age at death is 109/);
    assert.match(await t.js(`document.querySelector('.sb-row[data-pid=I128] .alert-mark').title`), /Age at death is 109/);
    for (const view of ['pedigree', 'family', 'namelist']) { await t.js(`FT.app.setView('${view}'); 0`); assert.ok(await t.js(`document.querySelectorAll('#main .alert-mark').length`), view); }
  },

  async 'folders chosen in the settings'(t) {
    await ready(t);
    const { shell } = require('electron');
    const opened = [], dirs = {};
    shell.openPath = async (p) => { opened.push(p); return ''; };
    for (const d of ['trees', 'exports', 'copies', 'reports', 'pictures']) fs.mkdirSync(dirs[d] = path.join(t.dir, 'My ' + d));
    const own = path.join(path.dirname(t.tree), 'FamilyTree backups');
    const pick = async (kind, dir) => {
      t.answers.push({ filePaths: [dir] });
      await t.js(`document.querySelector('[data-folder="${kind}"] [data-do=choose]').click(); 0`);
      await t.until(`document.querySelector('[data-folder="${kind}"] .set-path').textContent === ${JSON.stringify(dir)}`);
    };
    const last = async (code, count) => { const n = t.asked.length; await t.js(code + '; 0'); await t.until(() => t.asked.length >= n + (count || 1)); await t.wait(100); return t.asked.slice(n).map(a => a.options.defaultPath || a.options.message); };

    // Where the file windows start when nothing is chosen: beside the last tree
    assert.deepStrictEqual(await last(`FT.Storage.exportText('x.csv', 'a', 'csv')`), [path.join(path.dirname(t.tree), 'x.csv')]);

    await t.js(`FT.app.command('settings'); 0`);
    await t.click('Folders');
    for (const [kind, d] of [['trees', 'trees'], ['exports', 'exports'], ['reports', 'reports'], ['pictures', 'pictures'], ['backup', 'copies']]) await pick(kind, dirs[d]);
    await t.js(`document.querySelector('[data-folder=exports] [data-do=open]').click(); 0`);
    await t.until(() => opened.length);
    assert.deepStrictEqual(opened, [dirs.exports]);
    await t.click('Close');
    assert.deepStrictEqual(await last(`FT.Storage.exportText('x.csv', 'a', 'csv')`), [path.join(dirs.exports, 'x.csv')]);
    assert.deepStrictEqual(await last(`FT.app.command('open')`), [dirs.trees]);
    assert.deepStrictEqual(await last(`FT.Storage.addPhotos(FT.app.path, true)`), [dirs.pictures]);
    assert.ok((await last(`FT.app.command('print')`))[0].startsWith(dirs.reports));

    // Saving copies to the second backup folder too
    await t.js(`FT.app.tree.toggleBookmark('I2'); FT.app.command('save'); 0`);
    await t.until(() => fs.readdirSync(dirs.copies).length === 1);
    await t.until(`!FT.app.tree.dirty`);

    // The folder the first backups go to can't also be the second one: that would overwrite them
    await t.js(`FT.app.command('settings'); 0`);
    await pick('backup', own);
    await t.click('Close');
    const before = fs.readdirSync(own).length;
    await t.wait(1100); // backups are named by the second
    await t.js(`FT.app.tree.toggleBookmark('I2'); FT.app.command('save'); 0`);
    await t.until(`[...document.querySelectorAll('.toast')].some(x => /no second backup was created/.test(x.textContent))`);
    const copies = fs.readdirSync(own).filter(f => f.endsWith('.ged')).sort();
    assert.strictEqual(fs.readdirSync(own).length, before + 1);
    assert.notStrictEqual(fs.readFileSync(path.join(own, copies.pop()), 'utf8'), fs.readFileSync(t.tree, 'utf8'), 'the backup is the version before');

    // A folder that has gone: said once, and the usual place is used
    fs.rmdirSync(dirs.exports);
    const gone = await last(`FT.Storage.exportText('x.csv', 'a', 'csv')`, 2);
    assert.ok(gone[0].includes(dirs.exports) && gone[1] === path.join(path.dirname(t.tree), 'x.csv'), gone.join());
    assert.strictEqual((await last(`FT.Storage.exportText('x.csv', 'a', 'csv')`)).length, 1);
    await t.js(`FT.app.command('settings'); 0`);
    await t.until(`document.querySelector('[data-folder=exports] .set-gone')`);

    // Restoring the defaults forgets them all, and deletes nothing
    await t.click('Restore defaults…');
    await t.click('Restore defaults');
    await t.until(`document.querySelectorAll('.set-path.muted').length === 5`);
    const s = JSON.parse(fs.readFileSync(path.join(t.dir, 'user', 'settings.json'), 'utf8'));
    assert.deepStrictEqual([s.folders, s.backupDir, fs.readdirSync(dirs.copies).length], [{}, undefined, 1]);
  },

  async 'starting as chosen in the settings'(t) {
    await ready(t);
    const look = `[FT.app.current, FT.app.view, FT.Sidebar.st.list, document.body.classList.contains('no-side'), document.body.classList.contains('side-left')]`;
    assert.deepStrictEqual(await t.js(look), ['I1', 'timeline', 'bookmarks', true, true]);
    assert.strictEqual(Math.round(t.win.webContents.getZoomFactor() * 100), 125);
    const restart = async () => { const loaded = new Promise(done => t.win.webContents.once('did-finish-load', done)); t.win.webContents.reload(); await loaded; };
    // The primary individual, unless it is to be the last person
    await t.js(`FT.app.go('I19', 'family'); 0`);
    await restart();
    await ready(t);
    assert.deepStrictEqual((await t.js(look)).slice(0, 2), ['I1', 'timeline']);
    await t.js(`FT.app.go('I19'); FT.Prefs.set('startWith', 'last')`);
    await restart();
    await ready(t);
    assert.strictEqual(await t.js(`FT.app.current`), 'I19');
    // Without the last tree: the list of recent files
    await t.js(`FT.Prefs.set('openLast', false)`);
    await restart();
    await t.until(`document.querySelector('#main').textContent.includes('test-tree.ged')`);
    assert.strictEqual(await t.js(`!!FT.app.tree`), false);
    // The settings can be opened without a tree, on every tab
    await t.js(`FT.app.command('settings'); 0`);
    for (const tab of ['Startup and saving', 'Folders', 'Names and dates', 'Display']) await t.click(tab);
    assert.deepStrictEqual(await t.js(`[document.documentElement.dataset.theme, document.documentElement.dataset.contrast]`), ['green', 'high']);
    await t.click('Close');
  },

  async 'a settings file that is damaged'(t) {
    await t.until(`document.querySelector('.overlay')`);
    assert.match(await t.js(`document.querySelector('.overlay').textContent`), /settings file was damaged/);
    await t.click('OK');
    const user = path.join(t.dir, 'user');
    assert.strictEqual(fs.readdirSync(user).filter(f => f.startsWith('settings (damaged')).length, 1);
    await t.js(`FT.Prefs.set('capitals', true)`);
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(user, 'settings.json'), 'utf8')).prefs.capitals, true);
    // Nor can a wrong value get in
    assert.match(await t.js(`FT.Storage.setSetting('capitals', 'x')`), /Invalid value/);
    // A change that can't be saved says so
    const real = fs.renameSync;
    fs.renameSync = () => { throw new Error('disk full'); };
    try { assert.match(await t.js(`FT.Prefs.set('capitals', false)`), /Could not save/); } finally { fs.renameSync = real; }
  },

  async 'dates typed in numbers'(t) {
    await ready(t);
    const birth = `FT.app.tree.birth(FT.app.tree.person('I1')).date`, box = '#main table.edit input[placeholder^="e.g."]';
    const buttons = `[...document.querySelectorAll('.hint.ask button')].map(b => b.textContent)`;
    await editInline(t);
    await t.type(box, '');
    await t.js(`{ const x = document.querySelector('${box}'); x.focus(); x.value = '5/10/1959'; x.dispatchEvent(new Event('input', { bubbles: true })); 0 }`);
    assert.deepStrictEqual(await t.js(buttons), ['5 Oct 1959', '10 May 1959', 'Keep as text']);

    // It can't be saved, in any way, until that is answered
    for (const save of [() => t.click('Save changes'), () => t.js(`FT.app.command('save'); 0`)]) {
      await save();
      assert.deepStrictEqual(await t.js(`[!!document.querySelector('${box}'), ${birth}, /Choose the correct date/.test(document.querySelector('.toast').textContent)]`), [true, '28 SEP 1962', true]);
      await t.js(`document.querySelector('.toast').remove()`);
    }
    await t.click('10 May 1959');
    assert.deepStrictEqual(await t.js(buttons), []);
    await t.click('Save changes');
    await t.until(`${birth} === '10 MAY 1959'`);

    // Kept as it was typed. Afterwards it stays like that, whatever the settings say, as nobody has typed it again.
    await editInline(t);
    await t.js(`{ const x = document.querySelector('${box}'); x.focus(); x.value = '5/10/1959'; x.dispatchEvent(new Event('input', { bubbles: true })); 0 }`);
    await t.click('Keep as text');
    await t.click('Save changes');
    await t.until(`${birth} === '5/10/1959'`);
    await t.js(`FT.Prefs.set('typedDates', 'mdy').then(() => FT.Prefs.set('dateFormat', 'dmy-long'))`);
    await editInline(t);
    await t.type(GIVEN, 'Typed');
    await t.js(`document.querySelector('${box}').focus(); document.querySelector('${GIVEN}').focus(); 0`);
    await t.click('Save changes');
    await t.until(`${given} === 'Typed'`);
    assert.strictEqual(await t.js(birth), '5/10/1959');

    // Typed now, it is read the chosen way without a question
    await editInline(t);
    await t.js(`{ const x = document.querySelector('${box}'); x.focus(); x.value = '6/10/1959'; x.dispatchEvent(new Event('input', { bubbles: true })); 0 }`);
    assert.deepStrictEqual(await t.js(`[${buttons}, document.querySelector('${box}').parentNode.querySelector('.hint').textContent]`), [[], '= 10 June 1959']);
    await t.click('Save changes');
    await t.until(`${birth} === '10 JUN 1959'`);
  },

  // Everything here is tried against a listener on this computer, which notes whatever reaches it
  async 'the program never goes online'(t) {
    const { net, session, BrowserWindow } = require('electron');
    const reached = [], server = require('node:http').createServer((q, r) => { reached.push(q.url); r.end('x'); });
    server.on('upgrade', (q, socket) => { reached.push(q.url); socket.destroy(); });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const at = '127.0.0.1:' + server.address().port, web = 'http://' + at;
    try {
      await new Promise((done, no) => require('node:http').get(web + '/works', r => r.resume().on('end', done)).on('error', no));
      assert.deepStrictEqual(reached.splice(0), ['/works']); // the listener does notice

      // From the window
      await t.js(`(async () => {
        const img = new Image(); img.src = '${web}/img'; document.body.append(img);
        const frame = document.createElement('iframe'); frame.src = '${web}/frame'; document.body.append(frame);
        const css = document.createElement('style'); css.textContent = '@import "${web}/css"; body { background: url(${web}/background) }'; document.head.append(css);
        const link = document.createElement('link'); link.rel = 'prefetch'; link.href = '${web}/prefetch'; document.head.append(link);
        try { new WebSocket('ws://${at}/socket'); } catch (e) {}
        try { navigator.sendBeacon('${web}/beacon', 'x'); } catch (e) {}
        await fetch('${web}/fetch').catch(() => {});
        window.open('${web}/open');
        location.href = '${web}/go';
      })().then(() => 0)`);
      // Calls between browsers don't go through the block on requests: they must find no way out of this computer
      assert.deepStrictEqual(await t.js(`(async () => {
        const pc = new RTCPeerConnection(), ways = [];
        pc.onicecandidate = (e) => { if (e.candidate && e.candidate.candidate) ways.push(e.candidate.candidate); };
        pc.createDataChannel('x'); await pc.setLocalDescription(await pc.createOffer());
        for (let i = 0; i < 100 && pc.iceGatheringState !== 'complete'; i++) await new Promise(r => setTimeout(r, 50));
        const state = pc.iceGatheringState; pc.close();
        return [state, ways.length];
      })()`), ['complete', 0]);
      // From main.js, and from a page without the rules of index.html
      await net.fetch(web + '/net').catch(() => {});
      await session.defaultSession.fetch(web + '/session').catch(() => {});
      const other = new BrowserWindow({ show: false });
      await other.loadURL('data:text/html,<img src="' + web + '/other"><script>new WebSocket("ws://' + at + '/othersocket")</script>');
      await t.wait(2000);
      other.destroy();
      assert.deepStrictEqual(reached, []);
    } finally { server.close(); }
  },

  async 'back and forward pass people who were deleted'(t) {
    await ready(t);
    await t.js(`for (const id of ['I2', 'I3', 'I4']) FT.app.go(id, 'family'); FT.app.tree.deletePerson('I3'); FT.app.command('back'); 0`);
    const at = `[FT.app.current, FT.app.el.back.disabled, FT.app.el.fwd.disabled, !!document.querySelector('.warnlist')]`;
    assert.deepStrictEqual(await t.js(at), ['I2', false, false, false]);
    await t.js(`FT.app.command('forward'); 0`);
    assert.deepStrictEqual(await t.js(at), ['I4', false, true, false]);
    // Undo makes them someone to go back to again
    await t.js(`FT.app.tree.undo(); FT.app.command('back'); 0`);
    assert.strictEqual(await t.js(`FT.app.current`), 'I3');
    // No one left to go to: the button is off, and nothing happens
    await t.js(`FT.app.go('I5'); for (const id of ['I1', 'I2', 'I3']) FT.app.tree.deletePerson(id); FT.app.command('back'); 0`);
    assert.deepStrictEqual(await t.js(at), ['I5', true, true, false]);
    // The view opened from a person's menu is the last one used
    await t.js(`FT.app.go('I5', 'timeline'); 0`);
    assert.strictEqual(await t.js(`localStorage.getItem('ft.view')`), 'timeline');
  },

  async 'undoing the deletion of the only person'(t) {
    await ready(t);
    await open(t, small(t, 'one', ['Una /Sample/']));
    await t.js(`FT.app.setView('family'); FT.app.tree.deletePerson('I1'); 0`);
    assert.match(await t.js(`document.querySelector('#main').textContent`), /This tree is empty/);
    await t.js(`FT.app.tree.undo(); 0`);
    assert.deepStrictEqual(await t.js(`[FT.app.current, /This tree is empty/.test(document.querySelector('#main').textContent)]`), ['I1', false]);
    // The first person of a new tree is in the history
    await t.js(`FT.app.tree.markSaved(); FT.app.command('new'); 0`);
    await t.until(`document.querySelector('.overlay')`);
    await t.type('input[placeholder="Given names"]', 'First');
    await t.click('Add person');
    await t.until(`FT.app.current`);
    await t.js(`FT.app.go(FT.app.tree.addPerson({ names: [{ type: 'birth', given: 'Second', surname: '' }] })); FT.app.command('back'); 0`);
    assert.strictEqual(await t.js(`FT.app.tree.displayName(FT.app.current)`), 'First');
  },

  async 'opening another tree leaves nothing of the last one'(t) {
    await ready(t);
    const { nativeImage } = require('electron');
    const picture = (w) => nativeImage.createFromBitmap(Buffer.alloc(w * w * 4, 99), { width: w, height: w }).toPNG();
    const obje = '1 OBJE @O1@\n0 @O1@ OBJE\n1 FILE media/photo.png\n2 FORM image/png\n';
    const files = ['north', 'south', 'east'].map(d => small(t, d, ['Una /Sample/', 'Tria /Sample/', 'Quin /Sample/'], obje));
    for (const [i, w] of [[0, 12], [1, 34]]) { fs.mkdirSync(path.join(path.dirname(files[i]), 'media')); fs.writeFileSync(path.join(path.dirname(files[i]), 'media', 'photo.png'), picture(w)); }
    await t.js(`FT.app.setView('individual'); 0`);
    const seen = [];
    for (const f of files) {
      await open(t, f);
      await t.js(`FT.app.go('I3'); 0`);
      await t.wait(400);
      seen.push(await t.js(`{ const i = document.querySelector('#main img'); i ? i.naturalWidth : 0 }`));
    }
    assert.deepStrictEqual(seen, [12, 34, 0]);
    const same = await t.js(`{ const a = FT.Storage.photoUrl('media/photo.png'); FT.Storage.setTreePath(FT.app.path); a === FT.Storage.photoUrl('media/photo.png') }`);
    assert.ok(same, 'saving does not load the pictures again');

    // Who was compared with, and the last source
    await open(t, t.tree);
    await t.js(`FT.app.viewState.relationship = { other: 'I3' }; FT.app.viewState.pedigree = { alt: { I1: 'F2' } }; FT.app.saveViewState(); FT.app.lastCitation = { source: 'S1', page: '7' }; FT.app.lastPictures = [{}]; FT.app.sourceFind = 'x'; 0`);
    const kept = `[(FT.app.viewState.relationship || {}).other, (FT.app.viewState.pedigree || {}).alt, FT.app.lastCitation, FT.app.lastPictures.length, FT.app.sourceFind].map(x => x || null)`;
    await open(t, files[0]);
    assert.deepStrictEqual(await t.js(kept), [null, null, null, null, null]);
    // The same tree again, at the next start, keeps the choice
    await t.js(`FT.app.viewState.relationship = { other: 'I2' }; FT.app.saveViewState(); 0`);
    const loaded = new Promise(done => t.win.webContents.once('did-finish-load', done));
    t.win.webContents.reload();
    await loaded;
    await ready(t);
    assert.deepStrictEqual(await t.js(`[FT.app.path, FT.app.viewState.relationship.other]`), [files[0], 'I2']);
  },

  async 'a file that can\'t be written'(t) {
    await ready(t);
    const folder = path.dirname(t.tree), real = fs.renameSync, before = fs.readFileSync(t.tree, 'utf8'), out = (f) => path.join(folder, f);
    for (const f of ['x.ged', 'x.pdf']) fs.writeFileSync(out(f), 'old');
    fs.renameSync = (a, b) => { if (path.dirname(b) === folder) throw Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' }); return real(a, b); };
    const says = async (start, name) => { await t.until(`document.querySelector('.toast.err')`); assert.deepStrictEqual(await toasts(t), [`${start}: ${name} is open in another program or cannot be changed. Close it and try again, or choose another name.`]); };
    try {
      t.answers.push({ filePath: out('x.ged') });
      menu(t, 'exportGedcom');
      await t.until(`document.querySelector('.overlay')`);
      await t.click('Export…');
      await says('Could not export', 'x.ged');
      t.answers.push({ filePath: out('x.pdf') });
      menu(t, 'print');
      await says('Could not save', 'x.pdf');
      await t.js(`FT.app.tree.toggleBookmark('I2'); 0`);
      menu(t, 'save');
      await says('Could not save', 'test-tree.ged');
      assert.strictEqual(await t.js(`FT.app.tree.dirty`), true);
    } finally { fs.renameSync = real; }
    assert.deepStrictEqual([fs.readFileSync(t.tree, 'utf8') === before, fs.readdirSync(folder).filter(f => f.endsWith('.saving'))], [true, []]);
  },

  async 'saving under another name'(t) {
    await ready(t);
    const old = path.dirname(t.tree), dir = path.join(t.dir, 'new');
    for (const f of ['aa.png', 'dup.png', 'kk/in.png', 'zz.png']) { fs.mkdirSync(path.dirname(path.join(old, 'media', f)), { recursive: true }); fs.writeFileSync(path.join(old, 'media', f), f); }
    fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'media', 'dup.png'), 'another');
    fs.writeFileSync(path.join(dir, 'Mine.txt.ged'), 'in the way');
    // .ged is added, and a file already there isn't replaced without asking
    t.answers.push({ filePath: path.join(dir, 'Mine.txt') }, { response: 1 }, { filePath: path.join(dir, 'Other.txt') });
    menu(t, 'saveAs');
    await t.until(`/Other.txt.ged$/.test(FT.app.path)`);
    assert.deepStrictEqual(t.asked.map(a => a.kind), ['showSaveDialog', 'showMessageBox', 'showSaveDialog']);
    assert.strictEqual(fs.readFileSync(path.join(dir, 'Mine.txt.ged'), 'utf8'), 'in the way');
    assert.ok(!fs.existsSync(path.join(dir, 'Other.txt')));
    assert.deepStrictEqual([fs.readdirSync(path.join(dir, 'media')).sort(), fs.readdirSync(path.join(dir, 'media', 'kk'))], [['aa.png', 'dup.png', 'kk', 'zz.png'], ['in.png']]);
    await t.until(`document.querySelector('.toast')`);
    assert.deepStrictEqual(await toasts(t), ['Saved, but some photos and files were not copied because the new media folder has different files with the same names: dup.png.']);
  },

  async 'backups: two saves at once, and trees with the same name'(t) {
    await ready(t);
    const second = path.join(t.dir, 'copies'), before = fs.readFileSync(t.tree, 'utf8'), older = 'test-tree 2001-01-01 100000.ged';
    fs.mkdirSync(second);
    fs.writeFileSync(path.join(second, older), 'from an older version');
    t.answers.push({ filePaths: [second] });
    await t.js(`FT.Storage.chooseFolder('backup')`);
    while (Date.now() % 1000 > 300) await t.wait(20); // both in one second
    await t.js(`FT.app.tree.toggleBookmark('I2'); FT.app.save().then(() => FT.app.save()).then(() => 0)`);
    const own = path.join(path.dirname(t.tree), 'FamilyTree backups'), first = fs.readdirSync(own).sort()[0];
    assert.ok(fs.readFileSync(path.join(own, first), 'utf8') === before, 'the version before the first save is kept');
    // In the second folder each tree has a folder of its own; what is already there is left alone
    const other = path.join(t.dir, 'other', 'test-tree.ged');
    fs.mkdirSync(path.dirname(other));
    fs.copyFileSync(t.tree, other);
    await open(t, other);
    await t.js(`FT.app.save().then(() => 0)`);
    const now = fs.readdirSync(second).sort();
    assert.strictEqual(now.length, 3);
    assert.match(now.join('|'), /^test-tree \(other\) \w{8}\|test-tree \(tree\) \w{8}\|test-tree 2001-01-01 100000\.ged$/);
    assert.strictEqual(fs.readFileSync(path.join(second, older), 'utf8'), 'from an older version');
  },

  async 'reviewing changes before saving'(t) {
    await ready(t);
    const before = fs.readFileSync(t.tree, 'utf8'), was = await t.js(given);
    const shown = `[...document.querySelectorAll('.change')].map(x => [x.dataset.change, ...[...x.querySelectorAll('tbody tr')].map(r => [...r.children].map(c => c.textContent).join('|'))])`;
    menu(t, 'changes');
    await t.until(`document.querySelector('.change-dialog')`);
    assert.match(await t.js(`document.querySelector('.change-dialog .body').textContent`), /^No changes$/);
    await t.click('Close');
    await t.js(`{ const p = FT.app.tree.person('I1'), names = JSON.parse(JSON.stringify(p.names)); names[0].given = 'Mistake'; FT.app.tree.updatePerson('I1', { names }); 0 }`);
    // From the bottom of the window; the name goes to the person
    await t.js(`document.querySelector('#status a').click(); 0`);
    await t.until(`document.querySelector('.change')`);
    const full = await t.js(`FT.app.tree.displayName('I1')`), rows = await t.js(shown);
    assert.deepStrictEqual(rows, [['changed', `Name|${full.replace('Mistake', was)}|${full}`]]);
    await t.js(`document.querySelector('.change a').click(); 0`);
    assert.deepStrictEqual([await t.dialogs(), await t.js(`[FT.app.current, FT.app.view]`)], [[], ['I1', 'individual']]);
    // From the question when closing, which then asks again
    assert.strictEqual(await t.close(), false);
    await t.click('Review changes…');
    await t.until(`document.querySelector('.change')`);
    assert.deepStrictEqual(await t.js(shown), rows);
    await t.click('Back');
    await t.until(`document.querySelector('.overlay')`);
    assert.deepStrictEqual(await t.dialogs(), ['Save changes?']);
    await t.click('Cancel');
    assert.strictEqual(fs.readFileSync(t.tree, 'utf8'), before);
    // Save from the list
    await t.js(`FT.app.command('changes'); 0`);
    await t.until(`document.querySelector('.change')`);
    if (process.env.FT_SHOT) fs.writeFileSync(process.env.FT_SHOT, (await t.win.webContents.capturePage()).toPNG());
    await t.click('Save');
    await t.until(`!FT.app.tree.dirty`);
    assert.ok(fs.readFileSync(t.tree, 'utf8').includes('\n1 NAME Mistake /'));
  },

  async 'a change made while the tree is being saved'(t) {
    await ready(t);
    // Changed after the text was made, but before the program says it was saved
    await t.js(`{ const real = FT.Storage.save; FT.Storage.save = async (...a) => { const r = await real(...a); FT.app.tree.toggleBookmark('I3'); return r; }; FT.app.tree.toggleBookmark('I2'); window.done = FT.app.save().then(() => { FT.Storage.save = real; }); 0 }`);
    await t.js(`done.then(() => 0)`);
    const dirty = `[FT.app.tree.dirty, document.querySelector('#status').textContent.includes('Unsaved changes')]`;
    assert.deepStrictEqual(await t.js(dirty), [true, true]);
    assert.deepStrictEqual(await t.js(`FT.Changes.unsaved(FT.app.tree).flatMap(x => x.lines.map(l => l.label))`), ['Bookmark']);
    await t.js(`FT.app.tree.undo(); 0`);
    assert.deepStrictEqual(await t.js(dirty), [false, false], 'back at what is in the file');
    await t.js(`FT.app.tree.undo(); 0`);
    assert.deepStrictEqual(await t.js(dirty), [true, true]);
    // The same while closing the window with "Save": it asks about the new change
    await t.js(`{ const real = FT.Storage.save; FT.Storage.save = async (...a) => { const r = await real(...a); FT.Storage.save = real; FT.app.tree.toggleBookmark('I4'); return r; }; 0 }`);
    assert.strictEqual(await t.close(), false);
    await t.click('Save');
    await t.until(`!FT.app.tree.dirty || document.querySelector('.toast')`);
    await t.wait(300);
    assert.deepStrictEqual([await t.dialogs(), await t.js(`FT.app.tree.dirty`)], [['Save changes?'], true]);
    await t.click('Save');
    await t.wait(500);
    assert.ok(t.win.isDestroyed(), 'closed, with everything saved');
  },

  async 'opening a file at the wrong moment, or one that isn\'t a tree'(t) {
    await ready(t);
    const other = small(t, 'other', ['Una /Sample/']), junk = path.join(t.dir, 'junk.ged');
    fs.writeFileSync(junk, 'Notes\n0 HEAD\n1 GEDC\n2 VERS 7.0\n0 TRLR\n'); // (refused because of its first line)
    await t.js(`FT.app.command('settings'); 0`);
    menu(t, 'openPath', other);
    await t.until(`document.querySelector('.toast')`);
    assert.deepStrictEqual(await toasts(t), ['Close the open window first.']);
    await t.click('Close');
    menu(t, 'openPath', junk);
    await t.until(`document.querySelector('.toast')`);
    const s = JSON.parse(fs.readFileSync(path.join(t.dir, 'user', 'settings.json'), 'utf8'));
    assert.deepStrictEqual([s.lastFile, s.recent], [t.tree, [t.tree]]);
    // An older file: what is kept isn't called "not imported"
    const old = path.join(t.dir, 'old.ged');
    fs.writeFileSync(old, '0 HEAD\n1 SOUR X\n1 SUBM @U1@\n1 GEDC\n2 VERS 5.5.1\n1 CHAR UTF-8\n0 @U1@ SUBM\n1 NAME Una Sample\n0 @I1@ INDI\n1 NAME Una /Sample/\n0 TRLR\n');
    menu(t, 'openPath', old);
    await t.until(`document.querySelector('.overlay')`);
    assert.ok(!/Not imported/.test(await t.js(`document.querySelector('.overlay').textContent`)));
  },

  async 'dragging text into a box'(t) {
    await ready(t);
    await t.js(`FT.app.editPerson('I2'); 0`);
    await t.until(`document.querySelector('.overlay input[placeholder="Given names"]')`);
    const dbg = t.win.webContents.debugger;
    dbg.attach('1.3');
    const drop = async (sel) => {
      const [x, y] = await t.js(`{ const e = document.querySelector(${JSON.stringify(sel)}); e.scrollIntoView({ block: 'center' }); const b = e.getBoundingClientRect(); [b.x + 12, b.y + 10] }`);
      for (const type of ['dragEnter', 'dragOver', 'drop']) await dbg.sendCommand('Input.dispatchDragEvent', { type, x, y, data: { items: [{ mimeType: 'text/plain', data: 'DROPPED' }], dragOperationsMask: 3 } });
      await t.wait(150);
    };
    await drop('.overlay input[placeholder="Given names"]');
    assert.match(await t.js(`document.querySelector('.overlay input[placeholder="Given names"]').value`), /DROPPED/);
    // Everywhere else a drop is still stopped
    const stopped = (type) => `{ const d = new DataTransfer(); d.setData('text/uri-list', 'https://example.com/'); const e = new DragEvent('${type}', { dataTransfer: d, bubbles: true, cancelable: true }); document.querySelector('.overlay header').dispatchEvent(e); e.defaultPrevented }`;
    assert.deepStrictEqual([await t.js(stopped('dragover')), await t.js(stopped('drop'))], [true, true]);
  },

  async 'the Pedigree after the window was resized under a dialog'(t) {
    await ready(t);
    t.win.setSize(1366, 768);
    await t.wait(500);
    await t.js(`FT.app.go('I1', 'pedigree'); FT.app.editPerson('I1'); 0`);
    t.win.setSize(1000, 700);
    await t.until(`innerWidth < 1010 && FT.app._relayoutLater`); // a slow computer reports the new size late
    await t.key('Escape');
    await t.until(`!document.querySelector('.overlay')`);
    await t.wait(100);
    const width = await t.js(`document.querySelector('#main').scrollWidth`);
    await t.js(`FT.app.render(); 0`);
    assert.strictEqual(width, await t.js(`document.querySelector('#main').scrollWidth`));
  },

  async 'the list at the side shows the selected person'(t) {
    await ready(t);
    const seen = () => t.js(`{ const l = document.querySelector('.sb-list').getBoundingClientRect(), r = document.querySelector('.sb-row.sel').getBoundingClientRect(); [r.top >= l.top - 1 && r.bottom <= l.bottom + 1, l.height > 60] }`);
    await t.wait(300);
    assert.deepStrictEqual(await seen(), [true, true]);
    // A small window with everything larger still has a few names, and every button
    t.win.setSize(900, 600);
    t.win.webContents.setZoomFactor(1.5);
    await t.until(`document.body.classList.contains('no-side')`); // closed, to leave room for the view (a slow computer reports the new size late)
    await t.click('◨Names');
    await t.js(`FT.app.go('I3', 'family'); FT.app.jumpTo('I60'); 0`);
    await t.wait(200);
    assert.deepStrictEqual(await seen(), [true, true]);
    for (const v of ['family', 'namelist']) {
      await t.js(`FT.app.setView('${v}'); 0`);
      assert.ok(await t.js(`document.querySelector('#topbar').scrollWidth <= innerWidth`), v);
    }
    t.win.webContents.setZoomFactor(1);
  },

  async 'the welcome screen is shown once'(t) {
    await t.until(`document.querySelector('.empty-state')`);
    await t.js(`FT.app.render(); FT.app.render(); 0`);
    await t.wait(200);
    assert.strictEqual(await t.js(`document.querySelectorAll('.empty-state').length`), 1);
    // The plain address, so a zoom chosen before there was a setting for it is found
    assert.ok(!t.win.webContents.getURL().includes('?'), t.win.webContents.getURL());
  },

  async 'the Name List sorts largest first, and shows an age of 0'(t) {
    await ready(t);
    await t.js(`FT.app.setView('namelist'); 0`);
    await t.js(NL(['name', 'age', 'id'], { sort: [{ col: 'age', dir: -1 }] }));
    const ages = await t.js(column(1)), known = ages.filter(Boolean).map(Number);
    assert.ok(known.length > 100);
    assert.deepStrictEqual(known, known.slice().sort((a, b) => b - a));
    assert.ok(ages.slice(known.length).every(x => x === ''), 'blanks are last');
    assert.strictEqual(known[known.length - 1], 0, 'a baby who died before their first birthday');
    await t.js(NL(['name', 'birthDate', 'id'], { sort: [{ col: 'id', dir: -1 }] }));
    const ids = (await t.js(column(2))).map(x => +x.slice(1));
    assert.deepStrictEqual(ids, ids.slice().sort((a, b) => b - a));
    await t.js(NL(['name', 'birthDate', 'id'], { sort: [{ col: 'birthDate', dir: -1 }] }));
    assert.ok(await t.js(`(() => { const k = ${column(2)}.map(id => FT.Dates.sortKey((FT.app.tree.event(FT.app.tree.person(id), 'BIRT') || {}).date)).filter(x => x != null); return k.length > 100 && k.every((x, i) => !i || x <= k[i - 1]); })()`));
  },

  async 'the arrow keys go on from a clicked row of the Name List'(t) {
    await ready(t);
    await t.js(`FT.app.go('I1', 'namelist'); document.querySelector('.nl-wrap').scrollTop = 0; 0`);
    const row = (i) => `document.querySelectorAll('.nl-wrap tbody tr')[${i}]`, at = `[...document.querySelectorAll('.nl-wrap tbody tr')].findIndex(r => r === document.activeElement && r.matches('.sel'))`;
    await clickAt(t, row(3));
    assert.strictEqual(await t.js(at), 3);
    await press(t, 'Down');
    assert.strictEqual(await t.js(at), 4);
    await clickAt(t, row(5), 2);
    assert.strictEqual(await t.js(`FT.app.view`), 'family', 'a double click still opens the family');
  },

  async 'exporting the Name List says how it went'(t) {
    await ready(t);
    await t.js(`FT.app.setView('namelist'); 0`);
    await t.js(NL(['name', 'hasFiles', 'birthDate', 'age']));
    const file = path.join(t.dir, 'list.csv'), toasts = `[...document.querySelectorAll('.toast')].map(x => x.textContent + (x.matches('.err') ? '!' : ''))`;
    t.answers.push({ filePath: file });
    await t.click('Export list (CSV)…');
    await t.until(`${toasts}.includes('Exported list.csv')`);
    const lines = fs.readFileSync(file, 'utf8').replace('\ufeff', '').split('\r\n');
    assert.strictEqual(lines[0], 'Name,"Has documents, sound or video",Birth date,Age at death/burial');
    assert.ok(lines.some(x => /^Infant Calendar,.*,0$/.test(x)), 'an age of 0 is not blank');
    // A folder of that name can't be written over, whoever has it open
    fs.mkdirSync(path.join(t.dir, 'taken.csv'));
    t.answers.push({ filePath: path.join(t.dir, 'taken.csv') });
    await t.click('Export list (CSV)…');
    await t.until(`${toasts}.some(x => /^Could not export: (?!Error invoking).+!$/.test(x))`);
  },

  async 'the Name List: one person, and a parent of another sex'(t) {
    await ready(t);
    await t.js(`{ const x = new FT.Tree(), pat = x.addPerson({ sex: 'X', names: [{ type: 'birth', given: 'Pat', surname: 'Example' }] });
      window.kidOf = () => { const una = x.addPerson({ sex: 'F', names: [{ type: 'birth', given: 'Una', surname: 'Example' }] }), kit = x.addPerson({ sex: 'M', names: [{ type: 'birth', given: 'Kit', surname: 'Example' }] }); x.addChild(x.addFamily(pat, una), kit); return kit; };
      FT.app.setTree(x, null); FT.app.setView('namelist'); 0 }`);
    const head = `document.querySelector('.view-head h1').textContent`;
    assert.match(await t.js(head), /^Name List 1 person$/);
    await t.js(`FT.app.setView('descendants'); 0`);
    assert.match(await t.js(head), /1 person shown$/);
    await t.js(`window.kit = kidOf(); FT.app.setView('namelist'); 0`);
    await t.js(NL(['id', 'name', 'father', 'mother']));
    assert.match(await t.js(head), /^Name List 3 people$/);
    assert.deepStrictEqual(await t.js(`[...[...document.querySelectorAll('.nl-wrap tbody tr')].find(r => r.cells[0].textContent === kit).cells].slice(2).map(c => c.textContent)`), ['Pat Example', 'Una Example']);
  },

  async 'finding someone by a name shown without a space'(t) {
    await ready(t);
    assert.deepStrictEqual(await t.js(`['가예시', '가 예시', 'Lam Mei-ling', 'Mei-ling Lam'].map(q => FT.UI.findPeople(FT.app.tree, q).length)`), [1, 1, 1, 1]);
    await t.js(`FT.app.setView('namelist'); 0`);
    for (const soundex of [false, true]) {
      await t.js(NL(['name', 'id'], { f: { text: '가예시', soundex, from: '', to: '', yearOf: 'birth', place: '', sex: '', letter: '' } }));
      assert.strictEqual((await t.js(column(1))).length, 1, 'sounds like: ' + soundex);
    }
  },

  async 'Enter chooses a person once'(t) {
    await ready(t);
    await t.js(`FT.app.command('settings'); 0`);
    await t.until(`document.querySelector('.set-tabs')`);
    await t.click('Startup and saving');
    await t.js(`document.querySelector('.overlay').querySelectorAll('button').forEach(b => { if (b.textContent === 'Change…') window.change = b; }); change.focus(); change.click(); 0`);
    await t.until(`document.activeElement.matches('.overlay input[placeholder^="Search by name"]')`);
    const before = await t.dialogs(), id = await t.js(`FT.app.tree.personIds().find(x => x !== FT.app.tree.meta.homePerson)`);
    assert.strictEqual(before.length, 2);
    await t.type('.overlay input[placeholder^="Search by name"]', id);
    const first = await t.js(`FT.UI.findPeople(FT.app.tree, '${id}')[0].id`);
    await press(t, 'Return', '\r');
    assert.deepStrictEqual(await t.dialogs(), before.slice(0, 1));
    assert.strictEqual(await t.js(`FT.app.tree.meta.homePerson`), first);
  },

  async 'an old text date typed again is read as a date'(t) {
    await ready(t);
    await t.js(`{ const t = FT.app.tree; t.change('x', () => { t.person('I1').events = [{ type: 'BIRT', date: '25/12/1959' }]; }); FT.app.editPerson('I1'); 0 }`);
    const box = `document.querySelector('.overlay tr.ev-row td:nth-child(2) input')`, hint = `${box}.parentElement.querySelector('.hint').textContent`;
    const set = (v) => t.js(`{ const x = ${box}; x.focus(); x.value = ${JSON.stringify(v)}; x.dispatchEvent(new Event('input', { bubbles: true })); 0 }`);
    assert.match(await t.js(hint), /saved as text/);
    await set('25/12/1959x'); await set('25/12/1959');
    assert.match(await t.js(hint), /saved as text/, 'a slip put right changes nothing');
    await t.js(`${box}.focus(); ${box}.select(); 0`);
    for (const c of '25/12/1959') t.win.webContents.sendInputEvent({ type: 'char', keyCode: c });
    await t.until(`${box}.value === '25/12/1959' && ${hint} === '= ' + FT.Dates.display('25 DEC 1959')`);
    // Ctrl+Z after typing over it brings back the text as it was
    await t.js(`FT.app.forms[0].discard(); FT.app.editPerson('I1'); 0`);
    await t.wait(150); // the window puts the cursor in its first box a moment after it opens
    await t.js(`${box}.focus(); ${box}.select(); 0`);
    t.win.webContents.sendInputEvent({ type: 'char', keyCode: '2' });
    await t.until(`${box}.value === '2'`);
    t.win.webContents.undo();
    await t.until(`${box}.value === '25/12/1959'`);
    assert.match(await t.js(hint), /saved as text/);
    // "Keep as text" is remembered as before
    await set(''); await set('5/10/1959');
    await t.click('Keep as text');
    assert.match(await t.js(hint), /saved as text/);
    await set(''); await set('25/12/1959');
    await t.click('Save');
    await t.until(`!document.querySelector('.overlay')`);
    assert.strictEqual(await t.js(`FT.app.tree.person('I1').events[0].date`), '25 DEC 1959');
  },

  async 'other names with only a prefix, a suffix or a source are kept'(t) {
    await ready(t);
    const names = `FT.app.tree.person('I1').names.slice(1).map(n => [n.type, n.given, n.surname, n.prefix, n.suffix, (n.citations || []).length].map(x => x || '').join('|'))`;
    await t.js(`{ const t = FT.app.tree; t.change('x', () => { const p = t.person('I1'); p.names = [p.names[0], { type: 'married', given: '', surname: '', prefix: 'Mrs', suffix: '' }, { type: 'aka', given: '', surname: '', prefix: '', suffix: 'Jr' },
      { type: 'aka', given: '', surname: '', prefix: '', suffix: '', citations: [{ source: t.sources()[0].id, page: '9' }] }, { type: 'aka', given: 'Ann', surname: 'Example', prefix: 'Miss', suffix: '' }]; }); 0 }`);
    const want = ['married|||Mrs||', 'aka||||Jr|', 'aka|||||1'];
    assert.deepStrictEqual((await t.js(names)).slice(0, 3), want);
    await t.js(`FT.app.editPerson('I1'); 0`);
    await t.click('+ Other name (married, also known as, phonetic, romanized…)');
    // Emptying a name still removes it, and so does its ✕
    await t.js(`{ const row = document.querySelectorAll('.overlay table.names tr')[4]; for (const ph of ['Given names', 'Surname']) { const x = row.querySelector('input[placeholder="' + ph + '"]'); x.value = ''; x.dispatchEvent(new Event('input', { bubbles: true })); } 0 }`);
    await t.click('Save');
    await t.until(`!document.querySelector('.overlay')`);
    assert.deepStrictEqual(await t.js(names), want);
    await t.js(`FT.app.editPerson('I1'); document.querySelectorAll('.overlay table.names button.del')[0].click(); 0`);
    await t.click('Save');
    await t.until(`!document.querySelector('.overlay')`);
    assert.deepStrictEqual(await t.js(names), want.slice(1));
  },

  async 'saving an untouched source changes nothing'(t) {
    await ready(t);
    const data = await t.js(`JSON.stringify(FT.app.tree.data)`), same = `JSON.stringify(FT.app.tree.data) === ${JSON.stringify(data)} && !FT.app.tree.dirty && !FT.app.tree.canUndo()`;
    await t.js(`FT.app.sourceShown = FT.app.tree.sources().find(s => s.repo).id; FT.app.setView('sources'); 0`);
    await t.click('Edit…');
    assert.deepStrictEqual(await t.dialogs(), ['Edit source']);
    await t.click('Save');
    assert.deepStrictEqual([await t.dialogs(), await t.js(same)], [[], true]);
    await t.js(`{ const t = FT.app.tree, pid = t.personIds().find(id => t.citations(id).length), c = t.citations(pid)[0]; FT.Sources.citeForm(FT.app, pid, { ref: c.ref, index: c.index }); 0 }`);
    assert.deepStrictEqual(await t.dialogs(), ['Edit source details']);
    await t.click('Save');
    assert.deepStrictEqual([await t.dialogs(), await t.js(same)], [[], true]);
    // Something typed is still saved, and an empty new source still says what is missing
    await t.click('Edit…');
    await t.type('.overlay input[placeholder="Author or creator"]', 'Ann Example');
    await t.click('Save');
    assert.strictEqual(await t.js(`FT.app.tree.source(FT.app.sourceShown).author`), 'Ann Example');
    await t.click('+ New source');
    await t.click('Create source');
    assert.deepStrictEqual(await t.dialogs(), ['New source']);
  },

  async 'the preview of a template waits for something to show'(t) {
    await ready(t);
    await t.js(`FT.app.setView('sources'); 0`);
    await t.click('+ New source');
    await t.click('Use template…');
    const preview = `document.querySelector('.tpl-preview').lastChild.textContent`, open = (key) => t.js(`document.querySelector('.tpl-list [data-key="${key}"]').click(); 0`);
    for (const key of await t.js(`FT.Templates.TEMPLATES.map(x => x.key)`)) { await open(key); assert.strictEqual(await t.js(preview), 'Fill in the fields to see a preview.', key); }
    await open('census');
    await t.type('.overlay [data-field="year"]', '1881');
    assert.match(await t.js(preview), /^1881 census/);
  },

  async 'a month and year typed in numbers'(t) {
    await ready(t);
    const box = '#main table.edit input[placeholder^="e.g."]', birth = `FT.app.tree.birth(FT.app.tree.person(FT.app.current)).date`;
    const type = (s) => t.js(`(() => { const x = document.querySelector('${box}'); x.focus(); x.value = '${s}'; x.dispatchEvent(new Event('input', { bubbles: true })); return x.classList.contains('bad'); })()`);
    await t.js(`{ const id = FT.app.tree.addPerson({ names: [{ type: 'birth', given: 'Tessa', surname: 'Quillon' }], events: [{ type: 'BIRT', date: '1990', place: 'Farbridge' }] }); FT.app.go(id, 'individual'); 0 }`);
    // One that can't be read is pointed out and kept as typed, and the person is not taken for dead
    for (const [typed, bad, date] of [['1990/05', true, '1990/05'], ['5/1990', false, 'MAY 1990']]) {
      await t.click('Edit');
      assert.strictEqual(await type(typed), bad, typed);
      await t.click('Save changes');
      await t.until(`${birth} === '${date}'`);
      assert.notStrictEqual(await t.js(`FT.app.tree.livingStatus(FT.app.current)`), 'dead');
    }
    // Someone born then is left out of a copy without living people
    const out = path.join(t.dir, 'shared.ged');
    t.answers.push({ canceled: false, filePath: out });
    await t.js(`FT.app.command('exportGedcom'); 0`);
    await t.until(`document.querySelector('.overlay')`);
    assert.strictEqual(await t.js(`document.querySelector('#exp-living').value`), 'hide');
    await t.click('Export…');
    await t.until(() => fs.existsSync(out));
    assert.doesNotMatch(fs.readFileSync(out, 'utf8'), /Tessa|Farbridge/);
  },
  async 'Shift+Enter in a list in a note'(t) {
    await ready(t);
    const area = `[...document.querySelectorAll('.overlay .note-area')].pop()`, type = (s) => t.js(`document.execCommand('insertText', false, '${s}'); 0`);
    const press = async (modifiers) => { const w = t.win.webContents; w.focus(); w.sendInputEvent({ type: 'keyDown', keyCode: 'Enter', modifiers }); w.sendInputEvent({ type: 'char', keyCode: '\r', modifiers }); w.sendInputEvent({ type: 'keyUp', keyCode: 'Enter', modifiers }); await t.wait(100); };
    await t.js(`FT.app.editPerson('I1'); 0`);
    await t.click('+ Add note');
    await t.js(`${area}.focus(); 0`);
    // Outside a list it is a new line, in one it is a new item
    await type('before'); await press(['shift']); await type('list'); await press([]);
    await t.js(`${area}.parentElement.querySelector('[data-cmd=insertUnorderedList]').click(); 0`);
    await type('one'); await press(['shift']); await type('two');
    await t.click('Save');
    await t.until(`!document.querySelector('.overlay')`);
    assert.strictEqual(await t.js(`FT.app.tree.person('I1').notes.slice(-1)[0]`), 'before\nlist\n• one\n• two');
  },

  async 'a new source in a repository that is there already leaves its address alone'(t) {
    await ready(t);
    const address = `Object.values(FT.app.tree.data.repositories).find(r => r.name === 'Fictland Record Office' && r.address).address`, was = await t.js(address);
    await t.js(`FT.app.go('I1', 'individual'); document.querySelector('.src-mark.none').click(); 0`);
    await t.click('New source…');
    await t.type('.src-dialog [data-help=title] .f', 'Example register');
    await t.type('.src-dialog [data-help=repoName] .f', 'Fictland Record Office');
    await t.key('Enter', true); // without leaving the box, so the address was never filled in
    await t.until(`document.querySelectorAll('.overlay').length === 1`);
    await t.type(`.overlay input[placeholder^="e.g. page"]`, 'p. 1');
    await t.click('Add source');
    await t.until(`document.querySelectorAll('.overlay').length === 0`);
    assert.strictEqual(await t.js(`FT.app.tree.sources().filter(s => s.title === 'Example register').length`), 1);
    assert.strictEqual(await t.js(address), was);
  },

  async 'merging two fathers asks how a child of both families is linked'(t) {
    await ready(t);
    const [a, b, kid, one] = await t.js(`{ const x = FT.app.tree, p = (given, sex) => x.addPerson({ sex, names: [{ type: 'birth', given, surname: 'Example', prefix: '', suffix: '' }] });
      const a = p('Bob', 'M'), b = p('Bob', 'M'), mum = p('Ann', 'F'), kid = p('Kit', 'M'), one = x.addFamily(a, mum), two = x.addFamily(b, mum);
      x.addChild(one, kid, 'step'); x.addChild(two, kid); FT.Tidy.mergeForm(FT.app, a, b); [a, b, kid, one] }`);
    const row = `document.querySelector('.merge-dialog tr[data-key="pedi:${one}:${kid}"]')`;
    assert.strictEqual(await t.js(`${row}.querySelector('th').textContent`), 'Link to parents: Kit Example');
    assert.strictEqual(await t.js(`${row}.querySelector('input:checked').dataset.at`), `pedi:${one}:${kid}=b`);
    await t.click('Merge');
    await t.until(`document.querySelectorAll('.overlay').length === 0`);
    assert.deepStrictEqual(await t.js(`[!!FT.app.tree.person('${b}'), FT.app.tree.childPedi('${kid}', '${one}'), FT.app.tree.checkLinks()]`), [false, 'birth', []]);
  },

  /** An older file with titles on the NAME line and doubled "@" opens the right way in the program, and exports quickly */
  async 'an older file with titles and e-mail addresses opens correctly'(t) {
    await t.until("window.FT && FT.app && FT.app.tree");
    const r = await t.js(`(() => { const App = FT.app;
      App.load(['0 HEAD', '1 GEDC', '2 VERS 5.5.1', '1 CHAR UTF-8', '0 @I1@ INDI', '1 NAME Rev. Tom /Oak/', '2 NPFX Rev.', '2 GIVN Tom', '2 SURN Oak', '1 NOTE tom@@example.com', '0 @I1@ INDI', '1 NAME Ann /Elm/', '0 TRLR'].join('\\n'), 'C:/older.ged');
      return { names: App.tree.people().map(p => App.tree.displayName(p)), note: App.tree.person('I1').notes[0], old: FT.Gedcom.exportGedcom(App.tree, { simplified: false }).includes('NAME Tom /Oak/') };
    })()`);
    if (JSON.stringify(r) !== JSON.stringify({ names: ['Rev. Tom Oak', 'Ann Elm'], note: 'tom@example.com', old: true })) throw new Error(JSON.stringify(r));
  },

  // Places with the name of a hamlet and of a city, and places in a country that was larger
  async 'a hamlet is not saved as the position of a city with its name'(t) {
    await t.until('FT.app.tree && FT.app.current');
    const places = ['Milano, Italy', 'New York, New York, USA', 'Kiev, Russia', 'Newry, Ireland', 'Belfast, Antrim, Ireland'];
    await t.js(`FT.app.tree.change('Test', () => { ${JSON.stringify(places)}.forEach((place, i) => FT.app.tree.person('I1').events.push({ type: 'RESI', place, date: String(1850 + i) })); }); FT.app.command('places'); 0`);
    const row = (p) => `document.querySelector('.places-dialog tr[data-place="${p}"]').textContent`;
    const all = `[...document.querySelectorAll('.places-dialog button')].find(b => /^Save all exact/.test(b.textContent))`;
    for (const p of places) await t.until(`/Exact match|Choose/.test(${row(p)})`);
    for (const p of ['Milano, Italy', 'Kiev, Russia', 'Newry, Ireland']) assert.match(await t.js(row(p)), /Choose/, p);
    await t.until(`${all} && !${all}.disabled`);
    await t.js(`${all}.click(); 0`);
    const saved = (p) => t.js(`(FT.app.tree.placePosition(${JSON.stringify(p)}) || { lat: null }).lat`);
    for (const p of ['Milano, Italy', 'Kiev, Russia', 'Newry, Ireland']) assert.strictEqual(await saved(p), null, p);
    assert.ok(Math.abs(await saved('New York, New York, USA') - 40.71) < 0.1 && Math.abs(await saved('Belfast, Antrim, Ireland') - 54.6) < 0.1);
  },
  async 'choosing a suggested place keeps the accents that were typed'(t) {
    const box = 'input[placeholder="Town, County, Country"]', items = `[...document.querySelectorAll('.place-pop .item')].map(x => x.dataset.text)`;
    await t.until('FT.app.tree && FT.app.current');
    await t.js(`FT.app.go('I1', 'individual'); 0`);
    await t.click('Edit'); await t.click('Other…');
    for (const [typed, want] of [['München', 'München, Bavaria, Germany'], ['Göteborg', 'Göteborg, Västra Götaland, Sweden']]) {
      await t.type(box, typed);
      await t.until(`${items}.includes(${JSON.stringify(want)})`);
      await t.js(`[...document.querySelectorAll('.place-pop .item')].find(x => x.dataset.text === ${JSON.stringify(want)}).click(); 0`);
      assert.strictEqual(await t.js(`[...document.querySelectorAll('${box}')].pop().value`), want);
    }
  },
  async 'a place at the date line is seen in full on the map'(t) {
    await t.until('FT.app.tree && FT.app.current');
    const x = await t.js(`(async () => {
      const map = FT.PlaceMap.create({ onPick: () => {} }), at = (lon) => map.at({ lat: 0, lon })[0];
      Object.assign(map.el.style, { position: 'fixed', inset: '0 auto auto 0', width: '600px', height: '400px', zIndex: 99 });
      document.body.append(map.el);
      await map.ready;
      for (let i = 0; i < 100 && at(90) === at(0); i++) await new Promise(r => setTimeout(r, 50)); // until it has a size
      const east = (map.look([{ lat: -18.1, lon: 178.4 }], 6000), at(178.4)), west = (map.look([{ lat: -13.8, lon: -179.5 }], 6000), at(-179.5)), wide = map.el.querySelector('canvas').clientWidth;
      map.look([{ lat: -18.1, lon: 178.4 }, { lat: -13.8, lon: -179.5 }], 60);
      const both = [wide - at(178.4), at(-179.5)];
      map.el.remove();
      return [wide - east, west, ...both];
    })()`);
    assert.ok(x.every(n => n >= 20), JSON.stringify(x));
  },

  async 'reports: a busy calendar prints one month per page, and pedigree charts fit'(t) {
    await t.until('window.FT && FT.app && FT.app.tree && FT.app.tree.count');
    const pages = async (kind, options) => {
      const out = path.join(t.dir, 'report.pdf');
      t.answers.push({ filePath: out });
      await t.js(`(async () => { const d = FT.ReportKinds.build(FT.app.tree, '${kind}', 'I1', ${JSON.stringify(options)}, { name: FT.UI.nameText, units: 'cm' }); await FT.Storage.saveReport(d.name, 'pdf', FT.Writers.toHtml(d, d.footer), false); return 0; })()`);
      return (fs.readFileSync(out, 'latin1').match(/\/Type\s*\/Page\b/g) || []).length;
    };
    // Every birthday and anniversary in the tree: some weeks need far more room than others
    for (const o of [{ turn: 'portrait' }, { paper: 'Letter' }, {}]) assert.strictEqual(await pages('calendar', Object.assign({ year: 2028, living: false }, o)), 12, JSON.stringify(o));
    for (const o of [{ gens: 4, perPage: 4 }, { gens: 5, turn: 'portrait' }]) assert.strictEqual(await pages('pedigree', o), 1, JSON.stringify(o));
    // The weeks of a quiet month are the same height, on the page as drawn
    const high = await t.js(`(async () => {
      const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;width:1200px;height:800px;left:0;top:0';
      const d = FT.ReportKinds.build(FT.app.tree, 'calendar', 'I1', { year: 2027 }, { name: FT.UI.nameText, units: 'cm' });
      await new Promise(r => { f.onload = r; f.srcdoc = FT.Writers.toHtml(d, ''); document.body.append(f); });
      const all = [...f.contentDocument.querySelectorAll('table.calendar')].map(x => [...x.tBodies[0].rows].map(r => r.getBoundingClientRect().height)); f.remove(); return all; })()`);
    assert.strictEqual(high.length, 12);
    for (const weeks of high) assert.ok(Math.max(...weeks) - Math.min(...weeks) < 1, weeks.join(' '));
  },

  async 'a template keeps the address of a repository that is there already'(t) {
    await ready(t);
    await t.js(`window.old = FT.app.tree.sources().find(s => s.repo && (FT.app.tree.repository(s.repo).address || '')); window.was = JSON.stringify(FT.app.tree.repository(old.repo));
      window.apply = FT.Templates.apply; FT.Templates.apply = (...a) => Object.assign(apply(...a), { repoName: FT.app.tree.repository(old.repo).name }); FT.app.setView('sources'); 0`);
    const use = async () => {
      await t.click('Use template…');
      await t.js(`[...document.querySelectorAll('.tpl-dialog .item')].find(x => x.dataset.key === 'census').click(); 0`);
      for (const x of await t.js(`[...document.querySelectorAll('.tpl-dialog [aria-required]')].map(x => x.dataset.field)`)) await t.type(`.tpl-dialog [data-field="${x}"]`, '1881');
      await t.click('Use template');
      await t.wait(150);
      if ((await t.dialogs()).pop() === 'Replace existing details?') await t.click('Replace');
      await t.until(`!document.querySelector('.tpl-dialog')`);
    };
    // A new source, and then the one that is kept there already
    for (const button of ['+ New source', 'Edit…']) {
      await t.click(button);
      await use();
      await t.click(button === 'Edit…' ? 'Save' : 'Create source');
      await t.until(`!document.querySelector('.overlay')`);
      assert.deepStrictEqual(await t.js(`(({ changed, ...r }) => r)(FT.app.tree.repository(old.repo))`), await t.js(`(({ changed, ...r }) => r)(JSON.parse(was))`), button);
    }
  },

  async 'correcting a note keeps its language and source'(t) {
    await ready(t);
    await t.js(`{ const text = 'An old leter'; FT.app.tree.change('x', () => { FT.app.tree.person('I1').notes = [text]; FT.app.tree.data.meta.noteDetails = [{ text, extra: ['0 NOTE ' + text, '1 LANG fr'] }]; }); FT.app.editPerson('I1'); 0 }`);
    await t.type('.overlay .note-area', 'An old letter');
    await t.click('Save');
    await t.until(`!document.querySelector('.overlay')`);
    assert.deepStrictEqual(await t.js(`[FT.app.tree.person('I1').notes, FT.app.tree.data.meta.noteDetails.find(x => x.text === 'An old letter').extra]`), [['An old letter'], ['0 NOTE An old letter', '1 LANG fr']]);
  },

  // ---------- several trees open at once ----------
  async 'several trees: each tab keeps its own place, and saves to its own file'(t) {
    await ready(t);
    const north = small(t, 'north', ['Una /Sample/', 'Tria /Sample/']), before = fs.readFileSync(t.tree, 'utf8');
    const tabs = `[...document.querySelectorAll('.tree-tab')].map(x => x.querySelector('.tree-title').textContent + (x.querySelector('.dirty') ? '*' : '') + (x.matches('.active') ? '<' : ''))`;
    assert.deepStrictEqual(await t.js(`[document.querySelector('#trees').hidden, ${tabs}]`), [true, []], 'no tabs with one tree');
    // Unsaved changes stay in their own tab, with no question
    await t.js(`FT.app.go('I19', 'pedigree'); FT.app.tree.toggleBookmark('I2'); FT.app.viewState.relationship = { other: 'I3' }; FT.app.command('openPath', ${JSON.stringify(north)}); 0`);
    await t.until(`FT.app.path === ${JSON.stringify(north)}`);
    const title = await t.js(`FT.Trees.title(FT.Trees.list[0])`);
    assert.deepStrictEqual(await t.js(tabs), [title + '*', 'small<']);
    assert.deepStrictEqual(await t.js(`[FT.app.tree.count, FT.app.current, FT.app.tree.dirty, (FT.app.viewState.relationship || {}).other || null, FT.app.tree.canUndo()]`), [2, 'I1', false, null, false]);
    await t.js(`FT.app.go('I2', 'individual'); 0`);
    await t.key('Tab', true);
    await t.until(`FT.app.path === ${JSON.stringify(t.tree)}`);
    assert.deepStrictEqual(await t.js(`[FT.app.current, FT.app.view, FT.app.tree.dirty, FT.app.viewState.relationship.other, FT.app.stepTo(-1) >= 0]`), ['I19', 'pedigree', true, 'I3', true]);
    // A form with something typed in it asks first
    await t.js(`document.querySelectorAll('.tree-name')[1].click(); 0`);
    await t.until(`FT.app.path === ${JSON.stringify(north)}`);
    assert.deepStrictEqual(await t.js(`[FT.app.current, FT.app.view]`), ['I2', 'individual']);
    await t.click('Edit');
    await t.type(GIVEN, 'Typed');
    await t.js(`document.querySelectorAll('.tree-name')[0].click(); 0`);
    await t.until(`document.querySelector('.overlay')`);
    assert.deepStrictEqual(await t.dialogs(), [KEEP]);
    await t.click('Cancel');
    assert.strictEqual(await t.js(`FT.app.path`), north);
    await t.js(`document.querySelectorAll('.tree-name')[0].click(); 0`);
    await t.until(`document.querySelector('.overlay')`);
    await t.click('Save');
    await t.until(`FT.app.path === ${JSON.stringify(t.tree)}`);
    assert.deepStrictEqual(await t.js(tabs), [title + '*<', 'small*']);
    // Saving one leaves the other alone
    menu(t, 'save');
    await t.until(`!FT.app.tree.dirty`);
    assert.deepStrictEqual(await t.js(tabs), [title + '<', 'small*']);
    assert.ok(fs.readFileSync(t.tree, 'utf8') !== before && !fs.readFileSync(north, 'utf8').includes('Typed'));
    // Opening one that is open already goes to its tab, with its changes
    menu(t, 'openPath', north.toUpperCase().replace(/GED$/, 'ged'));
    await t.until(`FT.app.path === ${JSON.stringify(north)}`);
    assert.deepStrictEqual(await t.js(`[FT.Trees.list.length, FT.app.tree.dirty]`), [2, true]);
    // Closing asks about that tree only
    menu(t, 'closeTree');
    await t.until(`document.querySelector('.overlay')`);
    await t.click('Cancel');
    assert.strictEqual(await t.js(`FT.Trees.list.length`), 2);
    menu(t, 'closeTree');
    await t.until(`document.querySelector('.overlay')`);
    await t.click('Save');
    await t.until(`FT.Trees.list.length === 1`);
    assert.ok(fs.readFileSync(north, 'utf8').includes('Typed'));
    assert.deepStrictEqual(await t.js(`[FT.app.path, FT.app.current, document.querySelector('#trees').hidden]`), [t.tree, 'I19', true]);
    // The last one too: back at the welcome screen
    menu(t, 'closeTree');
    await t.until(`document.querySelector('.empty-state')`);
    assert.deepStrictEqual(await t.js(`[FT.app.tree, FT.app.current, document.body.classList.contains('no-side')]`), [null, null, true]);
    await t.js(`FT.app.command('openPath', ${JSON.stringify(t.tree)}); 0`);
    await t.until(`FT.app.path === ${JSON.stringify(t.tree)}`);
  },

  async 'several trees: up to four, and opened again at the next start'(t) {
    await ready(t);
    const files = ['a', 'b', 'c', 'd'].map(d => small(t, d, ['Una /' + d.toUpperCase() + '/'])), kept = () => JSON.parse(fs.readFileSync(path.join(t.dir, 'user', 'settings.json'), 'utf8'));
    for (const f of files.slice(0, 3)) await open(t, f);
    await toasts(t);
    menu(t, 'openPath', files[3]);
    await t.until(`document.querySelector('.toast')`);
    assert.deepStrictEqual(await toasts(t), ['Up to 4 trees can be open at once. Close a tree first.']);
    menu(t, 'new');
    await t.until(`document.querySelector('.toast')`);
    assert.strictEqual(await t.js(`FT.Trees.list.length`), 4);
    // Trees with the same title are told apart by file name, and none can be saved or exported over another
    t.answers.push({ filePath: files[0] }, { response: 0 });
    t.asked.length = 0;
    await t.js(`FT.app.command('saveAs').then(() => 0)`);
    assert.deepStrictEqual(t.asked.map(a => a.options.message || a.kind), ['showSaveDialog', 'That file is open in another tab.', 'showSaveDialog']);
    t.answers.push({ filePath: files[0] }, { response: 0 });
    t.asked.length = 0;
    await t.js(`FT.Storage.exportText('x.ged', '0 HEAD\\n0 TRLR\\n', 'ged').then(() => 0)`);
    assert.strictEqual(t.asked[1].options.message, 'That file is currently open.');
    assert.ok(fs.readFileSync(files[0], 'utf8').includes('/A/'));
    // The same ones next time, with the same one shown, and what was chosen for it
    await t.js(`FT.Trees.show(FT.Trees.list[2]); FT.app.viewState.relationship = { other: 'I1' }; FT.app.saveViewState(); FT.app.setView('individual'); 0`);
    await t.until(() => kept().lastFile === files[1]);
    assert.deepStrictEqual(kept().openFiles, [t.tree, ...files.slice(0, 3)]);
    const restart = async () => { const loaded = new Promise(done => t.win.webContents.once('did-finish-load', done)); t.win.webContents.reload(); await loaded; };
    await restart();
    await t.until(`FT.app.path === ${JSON.stringify(files[1])} && !FT.Trees.starting`);
    assert.deepStrictEqual(await t.js(`[FT.Trees.list.map(d => FT.Trees.of(d).path), FT.app.viewState.relationship.other, FT.app.view]`), [[t.tree, ...files.slice(0, 3)], 'I1', 'individual']);
    // One whose file has gone is left out
    fs.unlinkSync(files[0]);
    await restart();
    await t.until(`FT.app.path === ${JSON.stringify(files[1])} && !FT.Trees.starting`);
    assert.deepStrictEqual(await t.js(`FT.Trees.list.map(d => FT.Trees.of(d).path)`), [t.tree, files[1], files[2]]);
  },

  async 'several trees: unsaved changes in more than one'(t) {
    await ready(t);
    const north = small(t, 'north', ['Una /Sample/']), dir = path.join(t.dir, 'user', 'recovery'), before = fs.readFileSync(t.tree, 'utf8');
    await t.js(`FT.app.tree.toggleBookmark('I2'); FT.app.command('openPath', ${JSON.stringify(north)}); 0`);
    await t.until(`FT.app.path === ${JSON.stringify(north)}`);
    await t.js(`FT.app.tree.toggleBookmark('I1'); FT.app.writeRecovery(); 0`);
    await t.until(() => fs.existsSync(dir) && fs.readdirSync(dir).length === 4);
    assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['unsaved 2.ged', 'unsaved 2.json', 'unsaved.ged', 'unsaved.json']);
    assert.deepStrictEqual(['unsaved.json', 'unsaved 2.json'].map(f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).path), [t.tree, north]);
    // After a crash: a question about each
    const loaded = new Promise(done => t.win.webContents.once('did-finish-load', done));
    t.win.webContents.reload();
    await loaded;
    await t.until(`document.querySelector('.overlay')`);
    await t.click('Restore');
    await t.until(`document.querySelector('.overlay') && document.querySelector('.overlay').textContent.includes('small')`);
    await t.click('Restore');
    await t.until(`!FT.Trees.starting`);
    assert.deepStrictEqual(await t.js(`FT.Trees.list.map(d => { const x = FT.Trees.of(d); return [x.path, x.tree.dirty, x.tree.data.bookmarks.length > 0, d.slot]; })`), [[t.tree, true, true, 1], [north, true, true, 2]]);
    // Closing the window asks about each. Cancel leaves both open
    assert.strictEqual(await t.close(), false);
    await t.click("Don't save");
    await t.until(`document.querySelector('.overlay') && document.querySelector('.overlay').textContent.includes('small')`);
    assert.strictEqual(await t.js(`FT.app.path`), north, 'the one it is about is shown');
    await t.click('Cancel');
    assert.deepStrictEqual(await t.js(`FT.Trees.list.map(d => FT.Trees.of(d).tree.dirty)`), [true, true]);
    assert.strictEqual(await t.close(), false);
    await t.click('Save');
    await t.until(`document.querySelector('.overlay') && !document.querySelector('.overlay').textContent.includes('small')`);
    await t.click("Don't save");
    await t.until(() => t.win.isDestroyed());
    assert.ok(/_BKM|BOOKM/i.test(fs.readFileSync(north, 'utf8')) && fs.readFileSync(t.tree, 'utf8') === before);
    assert.deepStrictEqual(fs.readdirSync(dir), []);
  },

  async 'several trees: dragging someone to another tree'(t) {
    await ready(t);
    const north = small(t, 'north', ['Una /Sample/']), media = path.join(path.dirname(t.tree), 'media'), id = await t.js(`FT.app.tree.people().find(p => (p.tags || []).includes('Test: PDF, TIFF and web address as photos')).id`);
    fs.mkdirSync(media, { recursive: true });
    const file = await t.js(`FT.app.tree.photos('${id}').map(x => x.rec.file).find(f => /^media/.test(f))`), name = decodeURIComponent(file.split('/').pop());
    fs.writeFileSync(path.join(media, name), 'this one');
    fs.mkdirSync(path.join(path.dirname(north), 'media'));
    fs.writeFileSync(path.join(path.dirname(north), 'media', name), 'another with the same name');
    await open(t, north);
    await t.js(`FT.Trees.show(FT.Trees.list[0]); FT.app.go('${id}', 'family'); 0`);
    const drag = (from, tab) => t.js(`{ const el = document.querySelector(${JSON.stringify(from)}), to = document.querySelectorAll('.tree-tab')[${tab}], d = new DataTransfer(), fire = (x, type) => x.dispatchEvent(new DragEvent(type, { dataTransfer: d, bubbles: true, cancelable: true }));
      el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
      const can = el.closest('[draggable=true]') !== null;
      fire(el, 'dragstart'); const over = !fire(to, 'dragover'); fire(to, 'drop'); fire(el, 'dragend'); [can, over] }`);
    // Not onto its own tab
    await drag(`.sb-row[data-pid="${id}"]`, 0);
    assert.deepStrictEqual(await t.dialogs(), []);
    assert.deepStrictEqual(await drag(`.sb-row[data-pid="${id}"]`, 1), [true, true]);
    await t.until(`document.querySelector('.overlay')`);
    assert.deepStrictEqual(await t.dialogs(), ['Copy to another tree']);
    const says = `document.querySelector('.overlay [role=status]').textContent`;
    assert.strictEqual(await t.js(says), '1 person will be copied.');
    if (process.env.FT_SHOT) fs.writeFileSync(process.env.FT_SHOT, (await t.win.webContents.capturePage()).toPNG());
    await t.click('Copy');
    await t.until(`document.querySelector('.toast')`);
    assert.match((await toasts(t)).join(), /^Copied 1 person to "small"\. 2 files could not be found\.$/);
    // It has its own copy of the photo, and the one that was there is left alone
    assert.deepStrictEqual(await t.js(`[FT.app.tree.dirty, FT.Trees.of(FT.Trees.list[1]).tree.dirty, FT.Trees.of(FT.Trees.list[1]).tree.count, !!document.querySelectorAll('.tree-tab')[1].querySelector('.dirty')]`), [false, true, 2, true]);
    const files = fs.readdirSync(path.join(path.dirname(north), 'media')), added = files.find(f => f !== name);
    assert.strictEqual(fs.readFileSync(path.join(path.dirname(north), 'media', added), 'utf8'), 'this one');
    assert.strictEqual(fs.readFileSync(path.join(path.dirname(north), 'media', name), 'utf8'), 'another with the same name');
    assert.ok(await t.js(`Object.values(FT.Trees.of(FT.Trees.list[1]).tree.data.media).some(m => m.file === 'media/' + encodeURIComponent(${JSON.stringify(added)}))`));
    assert.deepStrictEqual(await t.js(`Object.values(FT.Trees.of(FT.Trees.list[1]).tree.data.media).filter(m => /^media|test-tree|tree\\/media/.test(m.file)).map(m => m.file.startsWith('file:///') ? 'link' : 'copy').sort()`), ['copy', 'link', 'link'], 'what is missing is linked to where it should be');
    // Someone else from the menu, then again with the family: only the others are new
    await t.js(`FT.app.go('I1'); 0`);
    menu(t, 'copyPerson');
    await t.until(`document.querySelector('.overlay')`);
    await t.click('Copy');
    await t.until(`document.querySelector('.toast')`);
    assert.deepStrictEqual(await toasts(t), ['Copied 1 person to "small"']);
    menu(t, 'copyPerson');
    await t.until(`document.querySelector('.overlay')`);
    assert.strictEqual(await t.js(says), 'This person is already in "small".');
    await t.js(`{ const x = document.querySelector('#copy-who'); x.value = 'family'; x.dispatchEvent(new Event('change')); 0 }`);
    assert.match(await t.js(says), /^\d+ people will be copied\. 1 already in "small" will not be copied again/);
    await t.click('Copy');
    await t.until(`document.querySelector('.toast')`);
    await t.js(`FT.Trees.show(FT.Trees.list[1]); 0`);
    assert.deepStrictEqual(await t.js(`[FT.app.tree.checkLinks(), FT.app.tree.undoLabel().startsWith('Copy '), FT.app.current]`), [[], true, 'I1']);
    // Undone there, in three steps
    await t.js(`FT.app.command('undo').then(() => FT.app.command('undo')).then(() => FT.app.command('undo')).then(() => 0)`);
    assert.deepStrictEqual(await t.js(`[FT.app.tree.count, FT.app.tree.dirty]`), [1, false]);
    // One that has no file yet can't take photos
    await t.js(`FT.Trees.add(); FT.app.setTree(new FT.Tree(FT.Tree.emptyData('New')), null); FT.Trees.show(FT.Trees.list[0]); FT.Trees.copyWindow('${id}', FT.Trees.list[2]); 0`);
    await t.until(`document.querySelector('.overlay')`);
    assert.deepStrictEqual(await t.js(`[document.querySelector('[data-part=media]').disabled, document.querySelector('.exp-under').textContent]`), [true, 'To include photos and files, save "New" first.']);
    await t.click('Copy');
    await t.until(`FT.Trees.of(FT.Trees.list[2]).tree.count === 1`);
    await t.js(`FT.Trees.show(FT.Trees.list[2]); 0`);
    assert.strictEqual(await t.js(`!!FT.app.current && FT.app.tree.meta.homePerson === FT.app.current`), true);
  },

  async 'several trees: a real drag with the mouse, from every place with a name'(t) {
    await ready(t);
    await open(t, small(t, 'north', ['Una /Sample/']));
    await t.js(`FT.Trees.show(FT.Trees.list[0]); 0`);
    const cdp = t.win.webContents.debugger, send = (m, p) => cdp.sendCommand('Input.' + m, p), mid = (el) => t.js(`{ const r = ${el}.getBoundingClientRect(); ({ x: Math.round(r.x + Math.min(40, r.width / 2)), y: Math.round(r.y + r.height / 2) }) }`);
    cdp.attach('1.3');
    await send('setInterceptDrags', { enabled: true });
    for (const [view, from] of [['family', '.sb-row.sel'], ['family', '#main [data-pid="I1"]'], ['pedigree', '#main .pbox.root'], ['namelist', '#main tr.sel'], ['descendants', '#main a.plink'], ['timeline', '#main .tl text[data-pid="I1"]'], ['timeline', '#main .tl rect[data-pid="I1"]'], ['tree', '']]) {
      await t.js(`FT.app.go('I1', '${view}'); FT.app.revealCurrent(); 0`);
      await t.wait(150);
      const look = `(({ x, y, zoom }) => [x, y, zoom])(FT.Views.tree.look('I1'))`, was = view === 'tree' && await t.js(look);
      const a = was ? { x: Math.round(was[0]), y: Math.round(was[1]) } : await mid(`document.querySelector('${from}')`), b = await mid(`document.querySelectorAll('.tree-tab')[1]`);
      const data = new Promise((done, no) => { cdp.on('message', (e, m, p) => { if (m === 'Input.dragIntercepted') done(p.data); }); setTimeout(() => no(new Error('No drag from ' + view + ' ' + from)), 3000); });
      await send('dispatchMouseEvent', { type: 'mousePressed', ...a, button: 'left', clickCount: 1 });
      for (const n of [4, 12, 24]) send('dispatchMouseEvent', { type: 'mouseMoved', x: a.x + n, y: a.y + n / 3, button: 'left', buttons: 1 }).catch(() => {}); // (not answered at once when a drag begins)
      const d = await data;
      assert.deepStrictEqual(d.items.map(x => [x.mimeType, x.data]), [['application/x-familytree-person', 'I1']], view + ': only the person, not a link');
      for (const type of ['dragEnter', 'dragOver', 'drop']) await send('dispatchDragEvent', { type, ...b, data: d });
      send('dispatchMouseEvent', { type: 'mouseReleased', ...b, button: 'left', clickCount: 1 }).catch(() => {});
      await t.until(`document.querySelector('.overlay')`);
      assert.deepStrictEqual(await t.dialogs(), ['Copy to another tree'], view);
      if (process.env.FT_SHOT) { await t.wait(300); fs.writeFileSync(process.env.FT_SHOT, (await t.win.webContents.capturePage()).toPNG()); }
      await t.click('Cancel');
      cdp.removeAllListeners('message');
      await t.until(`!document.querySelector('.drag-name')`);
      if (was) assert.deepStrictEqual(await t.js(look), was, 'the chart stays where it is');
    }
    // Beside the names the Tree view still moves, and with one tree open it does so from anywhere
    const pull = async (x, y) => {
      const at = `(({ x, y }) => [Math.round(x), Math.round(y)])(FT.Views.tree.look('I1'))`, [x0, y0] = await t.js(at);
      await send('dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
      for (const n of [10, 20, 30]) await send('dispatchMouseEvent', { type: 'mouseMoved', x: x + n, y, button: 'left', buttons: 1 });
      await send('dispatchMouseEvent', { type: 'mouseReleased', x: x + 30, y, button: 'left', clickCount: 1 });
      const [x1, y1] = await t.js(at);
      return [x1 - x0, y1 - y0];
    };
    const empty = await t.js(`{ const r = document.querySelector('#main canvas').getBoundingClientRect(); ({ x: Math.round(r.right - 60), y: Math.round(r.bottom - 8) }) }`);
    assert.deepStrictEqual(await pull(empty.x, empty.y), [30, 0]);
    await t.js(`FT.Trees.close(FT.Trees.list[1]); 0`);
    await t.until(`FT.Trees.list.length === 1`);
    await t.win.webContents.capturePage(); // (the chart is measured again, without the tabs, when the window is next drawn)
    await t.wait(150);
    const [x, y] = await t.js(`(({ x, y }) => [Math.round(x), Math.round(y)])(FT.Views.tree.look('I1'))`);
    assert.deepStrictEqual(await pull(x, y), [30, 0]);
    cdp.detach();
  },

  async 'several trees: two with the same title are told apart'(t) {
    await ready(t);
    const copy = path.join(t.dir, 'other', 'Relative.ged'), third = path.join(t.dir, 'third', 'Relative.ged');
    for (const f of [copy, third]) { fs.mkdirSync(path.dirname(f)); fs.copyFileSync(t.tree, f); }
    const shown = `[[...document.querySelectorAll('.tree-title')].map(x => x.textContent), document.title.replace(/ - FamilyTree$/, '')]`, title = await t.js(`FT.app.tree.meta.title`);
    assert.strictEqual((await t.js(shown))[1], title);
    await open(t, copy);
    assert.deepStrictEqual(await t.js(shown), [['test-tree', 'Relative'], 'Relative']);
    await open(t, third);
    assert.deepStrictEqual(await t.js(shown), [['test-tree', 'Relative (other)', 'Relative (third)'], 'Relative (third)']);
    await t.js(`FT.Trees.add(); FT.app.setTree(new FT.Tree(FT.Tree.emptyData(${JSON.stringify(title)})), null); 0`);
    assert.strictEqual((await t.js(shown))[1], title + ' (not saved)');
    // Back to its title once no other has it
    await t.js(`for (const d of [...FT.Trees.list].reverse().slice(0, 3)) { FT.Trees.show(d); FT.Trees.remove(d); } 0`);
    assert.strictEqual((await t.js(shown))[1], title);
  },

  async 'several trees: closing one that is not shown'(t) {
    await ready(t);
    const [a, b] = ['a', 'b'].map(d => small(t, d, ['Una /' + d.toUpperCase() + '/'])), shut = (n) => t.js(`document.querySelectorAll('.tree-x')[${n}].click(); 0`);
    await open(t, a);
    await open(t, b);
    // Nothing to save: it just goes, and a form that is open stays as it is
    await t.js(`FT.app.go('I1', 'individual'); 0`);
    await t.click('Edit');
    await t.type(GIVEN, 'Typed');
    await shut(1);
    await t.until(`FT.Trees.list.length === 2`);
    assert.deepStrictEqual(await t.js(`[FT.app.path, document.querySelector(${JSON.stringify(GIVEN)}).value, document.querySelectorAll('.overlay').length]`), [b, 'Typed', 0]);
    await t.until(() => JSON.stringify(JSON.parse(fs.readFileSync(path.join(t.dir, 'user', 'settings.json'), 'utf8')).openFiles) === JSON.stringify([t.tree, b]));
    menu(t, 'save'); // with what is in the form
    await t.until(() => fs.readFileSync(b, 'utf8').includes('Typed'));
    // With unsaved changes it is shown for the question, and then the one from before again
    await open(t, a);
    await t.js(`FT.app.tree.toggleBookmark('I1'); FT.Trees.show(FT.Trees.list[0]); 0`);
    await shut(2);
    await t.until(`document.querySelector('.overlay')`);
    assert.strictEqual(await t.js(`FT.app.path`), a);
    await t.click("Don't save");
    await t.until(`FT.Trees.list.length === 2`);
    assert.strictEqual(await t.js(`FT.app.path`), t.tree);
  },

  async 'several trees: someone who looks like a person already there'(t) {
    await ready(t);
    const [name, born] = await t.js(`{ const p = FT.app.tree.person('I1'), n = FT.app.tree.primaryName(p); [n.given + ' /' + n.surname + '/', FT.app.tree.birth(p).date] }`);
    await open(t, small(t, 'north', [name + '\n1 BIRT\n2 DATE ' + born, 'Una /Sample/']));
    await t.js(`FT.Trees.show(FT.Trees.list[0]); FT.Trees.copyWindow('I1', FT.Trees.list[1]); 0`);
    await t.until(`document.querySelector('.overlay')`);
    const says = `document.querySelector('.overlay [role=status]').textContent`, box = `document.querySelector('[data-same=I1]')`;
    assert.deepStrictEqual(await t.js(`[${says}, ${box}.checked, document.querySelector('.copy-alike').hidden]`), ['1 person will be copied.', false, false]);
    await t.js(`${box}.click(); 0`);
    assert.deepStrictEqual(await t.js(`[${says}, ${box}.checked, document.activeElement.dataset.same || '']`), ['This person is already in "small".', true, '']);
    await t.js(`{ const x = document.querySelector('#copy-who'); x.value = 'family'; x.dispatchEvent(new Event('change')); 0 }`);
    assert.match(await t.js(says), /^\d+ people will be copied\. 1 already in "small"/);
    if (process.env.FT_SHOT2) { await t.wait(300); fs.writeFileSync(process.env.FT_SHOT2, (await t.win.webContents.capturePage()).toPNG()); }
    await t.click('Copy');
    await t.until(`document.querySelector('.toast')`);
    await t.js(`FT.Trees.show(FT.Trees.list[1]); 0`);
    assert.deepStrictEqual(await t.js(`[FT.app.tree.people().filter(p => FT.app.tree.displayName(p) === FT.app.tree.displayName('I1')).length, FT.app.tree.person('I1').fams.length + FT.app.tree.person('I1').famc.length > 0, FT.app.tree.checkLinks()]`), [1, true, []]);
  },

  async 'several trees: the Tree view and the map stay as they were in each'(t) {
    await ready(t);
    const north = small(t, 'north', ['Una /Sample/']);
    await t.js(`FT.app.setView('tree'); 0`);
    await t.js(`document.querySelector('canvas').dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true })); 0`);
    await t.wait(700);
    const look = `{ const { x, y, zoom, root } = FT.Views.tree.look('I1'); [Math.round(x), Math.round(y), zoom, root] }`;
    await open(t, north);
    assert.strictEqual(await t.js(`FT.Views.tree.look('I1').people`), 1);
    await t.js(`FT.Trees.show(FT.Trees.list[0]); 0`);
    const was = await t.js(look);
    await t.js(`FT.Trees.show(FT.Trees.list[1]); FT.Trees.show(FT.Trees.list[0]); 0`);
    await t.wait(300);
    assert.deepStrictEqual(await t.js(look), was);
    for (const view of ['map', 'namelist', 'sources', 'timeline', 'relationship', 'descendants', 'pedigree', 'family', 'individual']) {
      await t.js(`FT.app.setView('${view}'); FT.Trees.show(FT.Trees.list[1]); FT.app.setView('${view}'); FT.Trees.show(FT.Trees.list[0]); 0`);
      assert.strictEqual(await t.js(`document.querySelectorAll('#main .warnlist').length`), 0, view);
    }
  },

  // ---------- forms keep what is typed, and what they don't show ----------
  async 'the address of a source needs the name of its repository'(t) {
    await ready(t);
    await t.js(`FT.app.setView('sources'); 0`);
    await t.click('+ New source');
    await t.type('.src-dialog [data-help=title] .f', 'Example page');
    await t.type('.src-dialog [data-help=repoAddress] .f', 'https://example.com/page');
    await t.key('Enter', true);
    await t.wait(100);
    assert.deepStrictEqual([await t.dialogs(), await t.js(`document.querySelector('.toast.err')?.textContent`)], [['New source'], 'Enter a repository name for this address.']);
    await t.type('.src-dialog [data-help=repoName] .f', 'Example website');
    await t.key('Enter', true);
    await t.until(`!document.querySelector('.overlay')`);
    assert.strictEqual(await t.js(`{ const x = FT.app.tree; x.repository(x.sources().find(s => s.title === 'Example page').repo).address }`), 'https://example.com/page');
    // The same when the name of one that is there already is emptied
    await t.js(`FT.app.sourceShown = FT.app.tree.sources().find(s => s.title === 'Example page').id; FT.app.render(); 0`);
    await t.click('Edit…');
    await t.type('.src-dialog [data-help=repoName] .f', '');
    await t.click('Save');
    assert.deepStrictEqual(await t.dialogs(), ['Edit source']);
  },

  async 'another address for a repository that other sources use is asked about'(t) {
    await ready(t);
    await t.js(`{ const t = FT.app.tree; window.first = t.addSource({ title: 'First page', repoName: 'Fictland Online', repoAddress: 'https://example.com/first' }); FT.app.setView('sources'); 0 }`);
    const address = `FT.app.tree.repository(FT.app.tree.source(first).repo).address`;
    const add = async (title) => {
      await t.click('+ New source');
      await t.type('.src-dialog [data-help=title] .f', title);
      await t.type('.src-dialog [data-help=repoName] .f', 'Fictland Online');
      await t.type('.src-dialog [data-help=repoAddress] .f', 'https://example.com/second');
      await t.key('Enter', true);
      await t.wait(100);
      assert.strictEqual((await t.dialogs()).pop(), 'Change the repository address?');
    };
    await add('Second page');
    await t.click('Keep address');
    await t.until(`!document.querySelector('.overlay')`);
    assert.deepStrictEqual([await t.js(address), await t.js(`FT.app.tree.sources().filter(s => s.title === 'Second page').length`)], ['https://example.com/first', 1]);
    await add('Third page');
    await t.click('Change address');
    await t.until(`!document.querySelector('.overlay')`);
    assert.strictEqual(await t.js(address), 'https://example.com/second');
  },

  async 'correcting the name of a repository asks whether to rename it'(t) {
    await ready(t);
    await open(t, small(t, 'repo', ['Ann /Example/'], '0 @S1@ SOUR\n1 TITL Parish register\n2 CONT of Elmsworth\n1 REPO @R1@\n0 @R1@ REPO\n1 NAME Nortshire Archive\n1 PHON 555 0100\n'));
    await t.js(`FT.app.sourceShown = 'S1'; FT.app.setView('sources'); 0`);
    await t.click('Edit…');
    await t.type('.src-dialog [data-help=repoName] .f', 'Northshire Archive');
    await t.click('Save');
    await t.wait(100);
    assert.strictEqual((await t.dialogs()).pop(), 'Rename repository?');
    await t.click('Rename');
    await t.until(`!document.querySelector('.overlay')`);
    assert.deepStrictEqual(await t.js(`(({ name, extra }) => ({ name, extra }))(FT.app.tree.repository('R1'))`), { name: 'Northshire Archive', extra: ['0 PHON 555 0100'] });
  },

  async 'changing one box leaves the line breaks in the others'(t) {
    await ready(t);
    await open(t, small(t, 'lines', ['Ann /Example/\n1 TITL Duchess\n2 CONT of Elmsworth\n1 BIRT\n2 DATE 1850\n2 SOUR @S1@\n3 PAGE page 1\n4 CONT entry 2'], '0 @S1@ SOUR\n1 TITL Parish register\n2 CONT of Elmsworth\n1 AUTH Ann\n2 CONT Example\n'));
    await t.js(`FT.app.sourceShown = 'S1'; FT.app.setView('sources'); 0`);
    await t.click('Edit…');
    assert.strictEqual(await t.js(`document.querySelector('.src-dialog [data-help=title] .f').value`), 'Parish register of Elmsworth');
    await t.js(`document.querySelector('.src-dialog [data-help=type] select').value = 'Census'; 0`);
    await t.type('.src-dialog [data-help=author] .f', 'Ann Example, comp.');
    await t.click('Save');
    assert.deepStrictEqual(await t.js(`(({ type, title, author }) => [type, title, author])(FT.app.tree.source('S1'))`), ['Census', 'Parish register\nof Elmsworth', 'Ann Example, comp.']);
    await t.js(`FT.Sources.citeForm(FT.app, 'I1', { ref: { owner: 'I1', part: 'event', index: 0 }, index: 0 }); 0`);
    await t.js(`[...document.querySelectorAll('.src-dialog select')].find(x => [...x.options].some(o => o.value === '3' && /rimary/.test(o.textContent))).value = '3'; 0`);
    await t.click('Save');
    assert.deepStrictEqual(await t.js(`(({ page, quality }) => [page, quality])(FT.app.tree.person('I1').events[0].citations[0])`), ['page 1\nentry 2', '3']);
    await t.js(`FT.app.editPerson('I1'); 0`);
    await t.type('.overlay ' + GIVEN, 'Anna');
    await t.click('Save');
    await t.until(`${given} === 'Anna'`);
    assert.strictEqual(await t.js(`FT.app.tree.person('I1').title`), 'Duchess\nof Elmsworth');
  },

  // ---------- saving, backups and files ----------
  async 'a year typed with two digits is asked about'(t) {
    await ready(t);
    const birth = `FT.app.tree.birth(FT.app.tree.person('I1')).date`, box = '#main table.edit input[placeholder^="e.g."]', buttons = `[...document.querySelectorAll('.hint.ask button')].map(b => b.textContent)`;
    const typeDate = `{ const x = document.querySelector('${box}'); x.focus(); x.value = '12 Jun 85'; x.dispatchEvent(new Event('input', { bubbles: true })); 0 }`;
    await editInline(t);
    await t.js(typeDate);
    assert.deepStrictEqual(await t.js(buttons), ['12 Jun 1985', '12 Jun 1885', 'Keep as typed']);
    await t.click('Save changes');
    assert.deepStrictEqual(await t.js(`[!!document.querySelector('${box}'), ${birth}]`), [true, '28 SEP 1962']);
    await t.click('12 Jun 1885');
    await t.click('Save changes');
    await t.until(`${birth} === '12 JUN 1885'`);
    await editInline(t);
    await t.js(typeDate);
    await t.click('Keep as typed');
    await t.click('Save changes');
    await t.until(`${birth} === '12 JUN 85'`);
  },

  async 'only the first name can be of the type Name'(t) {
    await ready(t);
    await t.js(`FT.app.editPerson('I1'); 0`);
    await t.js(`[...document.querySelectorAll('.overlay button')].find(b => /^\\+ Other name/.test(b.textContent)).click(); 0`);
    assert.deepStrictEqual(await t.js(`[...document.querySelectorAll('.overlay table.names select')].map(s => s.querySelector('option[value=birth]').disabled)`), await t.js(`[...document.querySelectorAll('.overlay table.names select')].map((s, i) => i > 0)`));
  },

  async 'a file goes to the person it was added to, whichever tree is shown by then'(t) {
    await ready(t);
    const north = small(t, 'north', ['Una /Sample/']), photo = path.join(t.dir, 'long film.mp4');
    fs.writeFileSync(photo, 'film');
    await open(t, north);
    await t.js(`FT.Trees.show(FT.Trees.list[0]); window.had = FT.app.tree.photos('I1').length; 0`);
    const go = holdCopies('long-film');
    t.answers.push({ filePaths: [photo] });
    await t.js(`FT.app.addPhotos('I1'); 0`);
    await t.wait(200);
    await t.js(`FT.Trees.show(FT.Trees.list[1]); 0`);
    await t.until(`document.querySelector('.overlay')`);
    assert.deepStrictEqual(await t.dialogs(), ['Copying files…']);
    go();
    await t.until(`!document.querySelector('.overlay')`);
    await t.until(`document.querySelector('.toast')`);
    assert.deepStrictEqual(await t.js(`FT.Trees.list.map(d => FT.Trees.of(d).tree.photos('I1').length)`), [await t.js(`had + 1`), 0]);
  },

  async 'closing while files are being copied, or during a backup, asks first'(t) {
    await ready(t);
    const photo = path.join(t.dir, 'long film.mp4'), had = await t.js(`FT.app.tree.photos('I1').length`);
    fs.writeFileSync(photo, 'film');
    let go = holdCopies('long-film');
    t.answers.push({ filePaths: [photo] }, { response: 0 });
    await t.js(`FT.app.addPhotos('I1'); 0`);
    await t.wait(200);
    assert.strictEqual(await t.close(), false);
    assert.strictEqual(t.asked.pop().options.message, 'Files are still being copied.');
    go();
    await t.until(`FT.app.tree.photos('I1').length === ${had + 1}`);
    await t.js(`FT.app.tree.markSaved(); FT.app.syncDirty(); 0`);

    const Gedzip = require('../src/gedzip.js'), pack = Gedzip.pack, out = path.join(t.dir, 'Mine.gdz');
    let stop;
    Gedzip.pack = async (file, plan, how) => { while (!stop) { if (how.cancelled()) throw Object.assign(new Error('Cancelled'), { cancelled: true }); await t.wait(20); } return pack(file, plan, how); };
    try {
      t.answers.push({ response: 0 }, { filePath: out }, { response: 1 });
      t.js(`FT.Storage.saveBundle('Mine', FT.Gedcom7.exportGedcom7(FT.app.tree), 'backup', true).then(() => 0)`).catch(() => {});
      await t.wait(400);
      assert.strictEqual(await t.close(), true);
      assert.strictEqual(t.asked.pop().options.message, 'A backup is in progress.');
      assert.ok(!fs.existsSync(out));
    } finally { Gedzip.pack = pack; }
  },

  async 'a source waits for the files that are being copied'(t) {
    await ready(t);
    const photo = path.join(t.dir, 'long film.mp4'), count = `FT.app.tree.citations ? 0 : FT.app.tree.person('I1').citations.length`, had = await t.js(count);
    fs.writeFileSync(photo, 'film');
    await t.js(`FT.app.go('I1', 'individual'); [...document.querySelectorAll('#ind-sources button')].find(b => b.textContent === '+ Add').click(); 0`);
    await t.js(`document.querySelector('.overlay .picker-list .item').click(); 0`);
    const go = holdCopies('long-film');
    t.answers.push({ filePaths: [photo] });
    await t.click('+ Add file…');
    await t.wait(100);
    await t.click('Add source');
    assert.deepStrictEqual([await t.js(count), await toasts(t)], [had, ['Files are still being copied. Try again when it is complete.']]);
    go();
    await t.until(`document.querySelectorAll('.overlay .src-pic').length === 1 && document.querySelectorAll('.overlay').length === 1`);
    await t.click('Add source');
    await t.until(`!document.querySelector('.overlay')`);
    assert.strictEqual(await t.js(`FT.app.tree.photos(FT.app.tree.person('I1').citations[${had}]).length`), 1);
  },

  async 'a file another program changed isn\'t replaced without asking'(t) {
    await ready(t);
    const theirs = fs.readFileSync(t.tree, 'utf8').replace('0 TRLR', '0 @I9999@ INDI\n1 NAME Added /Elsewhere/\n0 TRLR'), own = path.join(path.dirname(t.tree), 'FamilyTree backups'), copy = path.join(t.dir, 'copy.ged');
    fs.writeFileSync(t.tree, theirs);
    await t.js(`FT.app.tree.toggleBookmark('I2'); 0`);
    t.answers.push({ response: 2 });
    await t.js(`FT.app.save().then(() => 0)`);
    assert.strictEqual(t.asked[0].options.message, 'This file has been changed by another program.');
    assert.deepStrictEqual(t.asked[0].options.buttons, ['Replace', 'Save as…', 'Cancel']);
    assert.deepStrictEqual([fs.readFileSync(t.tree, 'utf8') === theirs, await t.js(`FT.app.tree.dirty`)], [true, true]);
    t.answers.push({ response: 0 });
    await t.js(`FT.app.save().then(() => 0)`);
    assert.ok(!fs.readFileSync(t.tree, 'utf8').includes('Elsewhere'));
    assert.ok(fs.readdirSync(own).some(f => fs.readFileSync(path.join(own, f), 'utf8') === theirs), 'the other version is in the backups');
    // Saved by this program, it isn't asked again
    await t.js(`FT.app.tree.toggleBookmark('I3'); 0`);
    await t.js(`FT.app.save().then(() => 0)`);
    assert.strictEqual(t.asked.length, 2);
    fs.writeFileSync(t.tree, theirs);
    await t.js(`FT.app.tree.toggleBookmark('I4'); 0`);
    t.answers.push({ response: 1 }, { filePath: copy });
    await t.js(`FT.app.save().then(() => 0)`);
    assert.deepStrictEqual([await t.js(`FT.app.path`), await t.js(`FT.app.tree.dirty`), fs.readFileSync(t.tree, 'utf8') === theirs, fs.existsSync(copy)], [copy, false, true, true]);
  },

  async 'saving in another folder brings all the photos, also those of an older file'(t) {
    await ready(t);
    const dir = path.join(t.dir, 'old'), put = (f, text) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text); };
    for (const f of ['photos/cat.png', 'media/dog.png', 'media/not in the tree.png']) put(f, f);
    const people = ['Ann /Example/\n1 OBJE @M1@\n1 OBJE @M2@\n1 OBJE @M3@'], records = '0 @M1@ OBJE\n1 FILE photos/cat.png\n2 FORM image/png\n0 @M2@ OBJE\n1 FILE media/dog.png\n2 FORM image/png\n0 @M3@ OBJE\n1 FILE photos/gone.png\n2 FORM image/png\n';
    await open(t, small(t, 'old', people, records));
    const to = path.join(t.dir, 'new', 'Kin.ged');
    fs.mkdirSync(path.dirname(to));
    await toasts(t);
    t.answers.push({ filePath: to });
    await t.js(`FT.app.save(true).then(() => 0)`);
    const all = (d) => fs.readdirSync(d, { recursive: true }).map(x => x.replace(/\\/g, '/')).filter(x => x.endsWith('.png')).sort();
    assert.deepStrictEqual(all(path.dirname(to)), ['media/dog.png', 'media/not in the tree.png', 'photos/cat.png']);
    assert.deepStrictEqual(await toasts(t), ['Saved'], 'the one that was missing already isn\'t this program\'s doing');

    // An older file: its photos can be seen before it is saved, and only its own come along
    put('older.ged', '0 HEAD\n1 GEDC\n2 VERS 5.5.1\n0 @I1@ INDI\n1 NAME Ann /Example/\n1 OBJE\n2 FILE photos\\cat.png\n2 FORM png\n1 OBJE\n2 FILE media\\dog.png\n2 FORM png\n0 TRLR\n');
    fs.copyFileSync(path.join(__dirname, '..', 'assets', 'icon.png'), path.join(dir, 'photos', 'cat.png'));
    await t.js(`FT.app.command('openPath', ${JSON.stringify(path.join(dir, 'older.ged'))}); 0`);
    await t.until(`document.querySelector('.overlay')`);
    await t.click('OK');
    assert.ok(await t.js(`new Promise(r => { const i = new Image(); i.onload = () => r(true); i.onerror = () => r(false); i.src = FT.Storage.photoUrl('photos/cat.png'); })`), 'the photo can be shown');
    const next = path.join(t.dir, 'next', 'Kin.ged');
    fs.mkdirSync(path.dirname(next));
    t.answers.push({ filePath: next });
    await t.js(`FT.app.save().then(() => 0)`);
    assert.deepStrictEqual(all(path.dirname(next)), ['media/dog.png', 'photos/cat.png']);
  },

  async 'someone copied out of an older file keeps their own photo'(t) {
    await ready(t);
    const dir = path.join(t.dir, 'old'), gertie = small(t, 'kin', ['Gertie /Example/\n1 OBJE @M1@'], '0 @M1@ OBJE\n1 FILE media/portrait.png\n2 FORM image/png\n');
    for (const [d, text] of [[path.dirname(gertie), 'Gertie'], [dir, 'Wilf']]) { fs.mkdirSync(path.join(d, 'media'), { recursive: true }); fs.writeFileSync(path.join(d, 'media', 'portrait.png'), text); }
    fs.writeFileSync(path.join(dir, 'older.ged'), '0 HEAD\n1 GEDC\n2 VERS 5.5.1\n0 @I1@ INDI\n1 NAME Wilf /Example/\n1 OBJE\n2 FILE media\\portrait.png\n2 FORM png\n0 TRLR\n');
    await open(t, gertie);
    await t.js(`FT.app.command('openPath', ${JSON.stringify(path.join(dir, 'older.ged'))}); 0`);
    await t.until(`document.querySelector('.overlay')`);
    await t.click('OK');
    await t.js(`FT.app.command('copyPerson'); 0`);
    await t.until(`document.querySelector('#copy-to')`);
    await t.js(`{ const x = document.querySelector('#copy-to'); x.value = [...x.options].find(o => /small/i.test(o.textContent)).value; x.dispatchEvent(new Event('change')); 0 }`);
    await t.click('Copy');
    await t.until(`!document.querySelector('.overlay')`);
    const file = await t.js(`{ const k = FT.Trees.of(FT.Trees.list.find(d => FT.Trees.of(d).path === ${JSON.stringify(gertie)})).tree; k.photos(k.people().find(p => p.names[0].given === 'Wilf').id)[0].rec.file }`);
    assert.strictEqual(fs.readFileSync(path.join(path.dirname(gertie), file), 'utf8'), 'Wilf');
  },

  async 'a save that fails, or changes nothing, leaves the older backups alone'(t) {
    await ready(t);
    const own = path.join(path.dirname(t.tree), 'FamilyTree backups'), real = fs.renameSync, old = Array.from({ length: 10 }, (_, i) => `test-tree 2001-01-0${i} 100000.ged`);
    fs.mkdirSync(own);
    for (const f of old) fs.writeFileSync(path.join(own, f), f);
    await t.js(`FT.Prefs.set('keepBackups', 10).then(() => 0)`);
    const left = () => fs.readdirSync(own).filter(f => old.includes(f)).length;
    fs.renameSync = (a, b) => { if (b === t.tree) throw Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' }); return real(a, b); };
    try { await t.js(`FT.app.tree.toggleBookmark('I2'); FT.app.save().then(() => 0)`); } finally { fs.renameSync = real; }
    assert.strictEqual(left(), 10);
    await t.js(`FT.app.save().then(() => 0)`);
    const after = left();
    for (let i = 0; i < 3; i++) { await t.wait(1050); await t.js(`FT.app.save().then(() => 0)`); }
    assert.ok(after >= 9 && left() === after, `${left()} of ${after}`);
    // A backup someone made has another name, so it is never one of those
    t.answers.push({ canceled: true });
    await t.js(`FT.Storage.saveBundle('test-tree', FT.Gedcom7.exportGedcom7(FT.app.tree), 'backup', false).then(() => 0, () => 0)`);
    const name = path.basename(t.asked.pop().options.defaultPath);
    assert.match(name, /^test-tree backup \d{4}-\d\d-\d\d \d{6}\.ged$/);
    fs.writeFileSync(path.join(own, name.replace(/\d{4}/, '1999')), 'mine');
    await t.wait(1050);
    await t.js(`FT.app.tree.toggleBookmark('I3'); FT.app.save().then(() => 0)`);
    assert.ok(fs.existsSync(path.join(own, name.replace(/\d{4}/, '1999'))));
  },

  async 'an autosave that fails is tried again, and it says so'(t) {
    await ready(t);
    const real = fs.openSync, file = path.join(t.dir, 'user', 'recovery', 'unsaved.ged');
    await t.js(`FT.app.tree.toggleBookmark('I2'); 0`);
    fs.openSync = (f, ...more) => { if (/recovery/.test(String(f))) throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' }); return real(f, ...more); };
    try {
      await t.js(`FT.app.writeRecovery(); 0`);
      await t.wait(150);
      assert.deepStrictEqual(await toasts(t), [], 'once can be bad luck');
      await t.js(`FT.app.writeRecovery(); 0`);
      await t.until(`document.querySelector('.toast.err')`);
      assert.match((await toasts(t)).join(), /Could not autosave ".+": ENOSPC: no space left on device\. Save the tree to keep your changes\./);
    } finally { fs.openSync = real; }
    await t.js(`FT.app.writeRecovery(); 0`);
    await t.until(() => fs.existsSync(file));
  },

  async 'recovery: a copy whose details are damaged is still offered'(t) {
    await t.until(`document.querySelector('.overlay')`);
    fs.writeFileSync(path.join(t.dir, 'user', 'recovery', 'unsaved.json'), '{"path": ');
    t.win.webContents.reload();
    await t.wait(800);
    await t.until(`document.querySelector('.overlay')`);
    assert.deepStrictEqual(await t.dialogs(), ['Restore unsaved changes?']);
    await t.click('Restore');
    await ready(t);
    assert.deepStrictEqual(await t.js(`[FT.app.tree.count, FT.app.tree.dirty, FT.app.path]`), [1, true, null]);
  },

  async 'restoring a backup of only the tree'(t) {
    await ready(t);
    const own = path.join(t.dir, 'kin', 'FamilyTree backups'), kept = path.join(own, 'Kin 2026-01-02 101112.ged'), dir = path.join(t.dir, 'elsewhere'), to = path.join(dir, 'Kin.ged');
    fs.mkdirSync(path.join(t.dir, 'kin', 'media'), { recursive: true }); fs.mkdirSync(own); fs.mkdirSync(dir);
    fs.writeFileSync(path.join(t.dir, 'kin', 'media', 'ann.png'), 'x');
    fs.writeFileSync(kept, '0 HEAD\n1 GEDC\n2 VERS 7.0\n0 @I1@ INDI\n1 NAME Ann /Example/\n1 OBJE @M1@\n0 @M1@ OBJE\n1 FILE media/ann.png\n2 FORM image/png\n0 TRLR\n');
    t.answers.push({ filePaths: [kept] }, { filePath: to });
    menu(t, 'restore');
    await t.until(`document.querySelector('.overlay')`);
    assert.deepStrictEqual(await t.dialogs(), ['Files not found']);
    assert.match(await t.js(`document.querySelector('.overlay').textContent`), /does not include photos and files.*not found.*media.ann\.png/s);
    await t.click('OK');
    // Something else with that ending: nothing is asked or left behind
    const bad = path.join(own, 'Letter.ged'), out = path.join(dir, 'Letter.ged');
    fs.writeFileSync(bad, 'Dear Ann');
    await toasts(t);
    t.answers.push({ filePaths: [bad] }, { filePath: out });
    menu(t, 'restore');
    await t.until(`document.querySelector('.toast.err')`);
    assert.match((await toasts(t)).join(), /not a GEDCOM file/);
    assert.ok(!fs.existsSync(out));
  },

  async 'the folder of the tree was renamed while it is open'(t) {
    await ready(t);
    const was = path.dirname(t.tree), now = was + ' renamed', file = path.join(now, 'test-tree.ged'), photo = path.join(t.dir, 'ann.png');
    fs.writeFileSync(photo, 'x');
    fs.renameSync(was, now);
    t.answers.push({ filePaths: [photo] });
    await t.js(`FT.app.addPhotos('I1'); 0`);
    await t.until(`document.querySelector('.toast.err')`);
    assert.match((await toasts(t)).join(), /folder for this tree was not found/);
    await t.js(`FT.app.tree.toggleBookmark('I2'); 0`);
    t.asked.length = 0;
    t.answers.push({ response: 1 });
    await t.js(`FT.app.save().then(() => 0)`);
    assert.deepStrictEqual([t.asked[0].options.message, fs.existsSync(was), await t.js(`FT.app.tree.dirty`)], ['The folder for this tree was not found.', false, true]);
    t.answers.push({ response: 0 }, { filePath: file });
    await t.js(`FT.app.save().then(() => 0)`);
    assert.deepStrictEqual([await t.js(`FT.app.path`), fs.existsSync(was)], [file, false]);
  },

  async 'the folder of a tree opened through a linked folder was renamed'(t) {
    await ready(t);
    const real = path.join(t.dir, 'real'), link = path.join(t.dir, 'link'), photo = path.join(t.dir, 'ann.png');
    fs.mkdirSync(real);
    fs.copyFileSync(t.tree, path.join(real, 'Kin.ged'));
    fs.writeFileSync(photo, 'x');
    fs.symlinkSync(real, link, 'junction');
    await open(t, path.join(link, 'Kin.ged'));
    fs.renameSync(real, real + ' renamed');
    t.answers.push({ filePaths: [photo] });
    await t.js(`FT.app.addPhotos('I1'); 0`);
    await t.until(`document.querySelector('.toast.err')`);
    assert.match((await toasts(t)).join(), /folder for this tree was not found/);
    await t.js(`FT.app.tree.toggleBookmark('I2'); 0`);
    t.asked.length = 0;
    t.answers.push({ response: 1 });
    await t.js(`FT.app.save().then(() => 0)`);
    assert.deepStrictEqual([t.asked[0].options.message, await t.js(`FT.app.tree.dirty`)], ['The folder for this tree was not found.', true]);
  },

  async 'a file reached another way is the same file'(t) {
    await ready(t);
    const link = path.join(t.dir, 'link');
    fs.symlinkSync(path.dirname(t.tree), link, 'junction');
    await t.js(`FT.app.tree.toggleBookmark('I2'); 0`);
    await t.js(`FT.Storage.openPath(${JSON.stringify(path.join(link, 'test-tree.ged'))}).then(f => FT.app.loadFile(f))`);
    assert.deepStrictEqual(await t.js(`[FT.Trees.list.length, FT.app.path, FT.app.tree.dirty]`), [1, t.tree, true]);
  },

  async 'a file that can\'t be opened isn\'t tried again at the next start, and a crash is explained'(t) {
    await ready(t);
    const bad = path.join(t.dir, 'bad.ged'), settings = () => JSON.parse(fs.readFileSync(path.join(t.dir, 'user', 'settings.json'), 'utf8'));
    fs.writeFileSync(bad, '0 HEAD\n1 GEDC\n2 VERS 7.0\n' + Array.from({ length: 30 }, (_, i) => `0 @N${i}@ SNOTE Note\n1 SOUR @S1@\n2 SNOTE @N${i + 1}@\n1 SOUR @S1@\n2 SNOTE @N${i + 1}@\n`).join('') + '0 @I1@ INDI\n1 NAME Ann /Example/\n1 SNOTE @N0@\n0 TRLR\n');
    // (an older version ran out of memory here, so what is checked first is that the file wasn't remembered before it was open)
    await t.js(`FT.Storage.openPath(${JSON.stringify(bad)}).then(() => 0)`);
    assert.deepStrictEqual([settings().lastFile, settings().recent.includes(bad)], [t.tree, false]);
    await t.js(`FT.app.command('openPath', ${JSON.stringify(bad)}); 0`);
    await t.until(`document.querySelector('.toast.err')`);
    assert.match((await toasts(t)).join(), /refer to each other too many times/);
    t.answers.push({ response: 1 });
    t.win.webContents.forcefullyCrashRenderer();
    await t.until(() => t.asked.some(a => a.options.message === 'FamilyTree has stopped working.'));
  },

  async 'Ctrl+S while a window is open says that nothing was saved'(t) {
    await ready(t);
    await t.js(`FT.app.editPerson('I1'); 0`);
    await t.until(`document.querySelector('.overlay')`);
    await t.key('s', true);
    assert.deepStrictEqual(await toasts(t), ['The tree was not saved. Close the open window first.']);
  },

  async 'looking at a photo changes nothing'(t) {
    await ready(t);
    await t.js(`{ const t = FT.app.tree; t.addPhotos('I1', [{ file: 'media/w.png', form: 'image/png', title: 'Wedding\\nday ' }]); t.markSaved(); FT.app.syncDirty(); window.w = t.photos('I1').pop(); FT.app.viewPhoto('I1', w.id); 0 }`);
    await t.click('Close');
    assert.deepStrictEqual(await t.js(`[FT.app.tree.dirty, w.rec.title]`), [false, 'Wedding\nday ']);
    await t.js(`FT.app.viewPhoto('I1', w.id); 0`);
    await t.type('.overlay input', 'Wedding day, 1985');
    await t.click('Close');
    assert.strictEqual(await t.js(`FT.app.tree.data.media[w.id].title`), 'Wedding day, 1985');
  },

  async 'someone who is the mother already can\'t be chosen as the father'(t) {
    await ready(t);
    await open(t, small(t, 'kin', ['Kit /Example/\n1 FAMC @F1@', 'Una /Sample/\n1 SEX F\n1 FAMS @F1@', 'Otto /Sample/'], '0 @F1@ FAM\n1 WIFE @I2@\n1 CHIL @I1@\n'));
    for (const how of [`FT.app.addParent('I1', 'husband')`, `FT.app.addParents('I1')`]) {
      await t.js(how + '; 0');
      await t.type('.overlay input', 'Sample');
      const found = await t.js(`document.querySelector('.overlay .picker-list').textContent`);
      assert.ok(/Otto/.test(found) && !/Una/.test(found), found);
      await t.key('Escape');
    }
  },

  async 'a note that ends in a space keeps its source when something else is edited'(t) {
    await ready(t);
    await open(t, small(t, 'kin', ['Ann /Example/\n1 NOTE Née à Lyon \n2 LANG fr\n2 SOUR @S1@'], '0 @S1@ SOUR\n1 TITL Book\n'));
    await t.js(`FT.app.editPerson('I1'); 0`);
    await t.type('.overlay input[placeholder="e.g. Tom, Tommy"]', 'Nan');
    await t.click('Save');
    await t.until(`!document.querySelector('.overlay')`);
    const text = await t.js(`FT.Gedcom7.exportGedcom7(FT.app.tree)`);
    assert.match(text, /1 NICK|2 NICK/);
    assert.match(text, /1 NOTE Née à Lyon \r\n2 LANG fr\r\n2 SOUR @S1@/);
  },

  async 'the timeline warns only about dates that can\'t be right'(t) {
    await ready(t);
    const people = ['Mary /Example/\n1 SEX F\n1 BIRT\n2 DATE 1820\n1 DEAT\n2 DATE 1850\n1 FAMS @F1@', 'Baby /Example/\n1 BIRT\n2 DATE 5 MAY 1850\n1 DEAT\n2 DATE 1850\n1 FAMC @F1@', 'Ada /Example/\n1 BIRT\n2 DATE 1831\n1 FAMC @F1@\n2 PEDI ADOPTED',
      'Late /Example/\n1 BIRT\n2 DATE 1852\n1 DEAT\n2 DATE 1851\n1 FAMC @F1@', 'Early /Example/\n1 BIRT\n2 DATE 1830\n1 FAMC @F1@'];
    await open(t, small(t, 'dates', people, '0 @F1@ FAM\n1 WIFE @I1@\n1 CHIL @I2@\n1 CHIL @I3@\n1 CHIL @I4@\n1 CHIL @I5@\n'));
    await t.js(`FT.app.go('I1', 'timeline'); 0`);
    const warned = (await t.js(`[...document.querySelectorAll('.warnlist div')].map(x => x.textContent)`)).join('\n');
    assert.ok(!/Baby|Ada/.test(warned), warned);
    assert.match(warned, /Late.*died before birth/);
    assert.match(warned, /Late.*born after mother died/);
    assert.match(warned, /Early.*born when parent was 1[01]/);
  },

  async 'the map goes to the position that is typed or chosen in Places'(t) {
    await ready(t);
    await t.js(`FT.app.tree.change('Test', () => { FT.app.tree.person('I1').events.push({ type: 'RESI', place: 'Nowhere at all' }); }); FT.app.command('places'); 0`);
    await t.js(`document.querySelector('.places-dialog tr[data-place="Nowhere at all"]').click(); 0`);
    const canvas = `document.querySelector('.places-dialog canvas')`, drawn = `${canvas}.toDataURL().length + ':' + ${canvas}.toDataURL().slice(-400)`;
    await t.until(`${canvas} && ${canvas}.clientWidth > 50`);
    await t.wait(300);
    const frame = async () => { for (let i = 0; i < 3; i++) { await t.win.webContents.capturePage(); await t.wait(100); } }; // a hidden window draws only when asked
    await t.js(`window.errors = []; window.addEventListener('error', e => errors.push(e.message)); 0`);
    await t.type('.places-dialog input[aria-label="Coordinates"]', '53.83, -1.95');
    await frame();
    const first = await t.js(drawn);
    assert.deepStrictEqual(await t.js(`errors`), []);
    await t.type('.places-dialog input[aria-label="Coordinates"]', '-33.9, 18.4');
    await frame();
    assert.deepStrictEqual(await t.js(`errors`), []);
    assert.notStrictEqual(await t.js(drawn), first, 'it shows another part of the world');
  },

  async 'the Individual page in a small window'(t) {
    await ready(t);
    await t.js(`FT.app.go('I19', 'individual'); 0`);
    // What lies under the boxes on the right, and words cut in two
    const look = `(() => { const [l, r] = document.querySelector('.ind-cols').children, a = l.getBoundingClientRect(), b = r.getBoundingClientRect(); let covered = 0, cut = 0;
      if (b.top < a.bottom - 5) for (const e of l.querySelectorAll('td, button')) { const x = e.getBoundingClientRect(); if (x.width && x.right > b.left + 1) covered++; }
      for (const td of l.querySelectorAll('table.grid td:nth-child(3)')) { const w = document.createTreeWalker(td, 4); for (let x; (x = w.nextNode());) for (const m of x.data.matchAll(/[\\p{L}'-]+/gu)) { const g = document.createRange(); g.setStart(x, m.index); g.setEnd(x, m.index + m[0].length); if (g.getClientRects().length > 1) cut++; } }
      return [covered, cut]; })()`;
    for (const [w, ht, zoom] of [[900, 600, 1], [1130, 700, 1], [1366, 700, 1.25], [1904, 967, 2], [1904, 967, 1]]) {
      t.win.setContentSize(w, ht); t.win.webContents.setZoomFactor(zoom);
      await t.wait(250);
      assert.deepStrictEqual(await t.js(look), [0, 0], [w, ht, zoom].join());
    }
  },

  // ---------- the UI review ----------
  async 'people marked private are left out of an export, and the window says how many there are'(t) {
    await ready(t);
    const out = path.join(t.dir, 'shared.ged'), id = await t.js(`FT.app.tree.addPerson({ names: [{ type: 'birth', given: 'Quillon', surname: 'Secretson' }], private: true, events: [{ type: 'BIRT', date: '1850' }, { type: 'DEAT', date: '1901' }] })`);
    const n = await t.js(`FT.app.tree.people().filter(p => p.private).length`);
    for (const exclude of [true, false]) {
      fs.rmSync(out, { force: true });
      await t.js(`FT.app.command('exportGedcom'); 0`);
      await t.until(`document.querySelector('.exp-dialog')`);
      assert.deepStrictEqual(await t.dialogs(), ['Export']);
      assert.deepStrictEqual(await t.js(`[...document.querySelectorAll('.exp-grid > .rep-label')].map(x => x.textContent)`), ['People', 'Living people', 'Private', 'GEDCOM version', 'Include']);
      const box = `document.querySelector('[data-part="private"]')`;
      assert.deepStrictEqual(await t.js(`[${box}.checked, ${box}.closest('label').textContent.trim()]`), [true, 'Exclude everything marked private'], 'ticked every time');
      assert.ok((await t.js(`document.querySelector('.exp-dialog').textContent`)).includes(`${n} people are marked private.`));
      if (!exclude) await t.js(`${box}.click(); 0`);
      t.answers.push({ filePath: out });
      await t.click('Export…');
      await t.until(() => fs.existsSync(out));
      assert.strictEqual(/Secretson/.test(fs.readFileSync(out, 'utf8')), !exclude);
    }
    // Reports too
    await t.js(`FT.app.go('${id}', 'individual'); FT.app.command('report', 'family'); 0`);
    await t.until(`document.querySelector('.rep-dialog [data-key="excludePrivate"]')`);
    assert.strictEqual(await t.js(`document.querySelector('.rep-dialog [data-key="excludePrivate"]').checked`), true);
  },

  async 'the first source of an event, with a template'(t) {
    await ready(t);
    await t.js(`FT.app.go('I1', 'individual'); window.b = FT.app.tree.birth(FT.app.tree.person('I1')); document.querySelector('.src-mark.none').click(); 0`);
    await t.type('.overlay .src-pick input', 'birth cert');
    await t.click('New source…');
    const buttons = `[...[...document.querySelectorAll('.overlay')].pop().querySelectorAll('footer button')].map(x => x.textContent)`;
    assert.deepStrictEqual(await t.js(buttons), ['Cancel', 'Create source']);
    await t.click('Use template…');
    await t.js(`document.querySelector('.tpl-list [data-key="birthCertificate"]').click(); 0`);
    assert.deepStrictEqual(await t.js(`['who', 'date', 'place'].map(k => document.querySelector('.tpl-side [data-field="' + k + '"]').value)`), await t.js(`[FT.formatName(FT.app.tree.primaryName(FT.app.tree.person('I1'))), FT.Dates.display(b.date), b.place]`));
    // Nothing was typed yet, so closing doesn't ask; and another template doesn't take the date of the birth for its own
    await t.js(`document.querySelector('.tpl-list [data-key="headstone"]').click(); 0`);
    assert.strictEqual(await t.js(`document.querySelector('.tpl-side [data-field="date"]').value`), '');
    await t.click('Cancel');
    assert.strictEqual((await t.dialogs()).length, 2);
    // The title was only what was searched for, so it isn't asked about
    await t.click('Use template…');
    await t.js(`document.querySelector('.tpl-list [data-key="birthCertificate"]').click(); 0`);
    await t.click('Use template');
    await t.wait(100);
    assert.strictEqual((await t.dialogs()).length, 2);
    assert.match(await t.js(`document.querySelector('.src-dialog [data-help=title] .f').value`), /, birth certificate, .*1962/);
    const labels = `[...[...document.querySelectorAll('.overlay')].pop().querySelectorAll('.lab')].filter(x => x.offsetParent).map(x => x.textContent)`;
    assert.deepStrictEqual(await t.js(labels), ['Type', 'Quality', 'Title', 'Author', 'Other details', 'Publisher', 'Repository', 'Call number', 'Repository address', 'Text from the source', 'Comments about the source']);
    await t.click('Create source');
    assert.deepStrictEqual(await t.js(labels), ['Source for', 'Source', 'Volume', 'Page', 'Entry', 'Certificate', 'Entry date', 'Quality', 'Reference', 'Text from the source', 'Comments', 'Photos and files']);
    assert.strictEqual(await t.js(`[...document.querySelectorAll('.overlay select')].some(x => /Undetermined/.test(x.textContent))`), false);
    await t.click('Add source');
    await t.until(`!document.querySelector('.overlay')`);
    assert.strictEqual(await t.js(`FT.app.tree.birth(FT.app.tree.person('I1')).citations.length`), 1);
  },

  async 'small buttons are large enough to press, and symbols are in place of a second ✕'(t) {
    await ready(t);
    const high = (css) => t.js(`{ const x = [...document.querySelectorAll(${JSON.stringify(css)})].filter(x => x.offsetWidth).map(x => x.getBoundingClientRect()); x.length ? [Math.min(...x.map(r => r.width)), Math.min(...x.map(r => r.height))].map(Math.round) : null }`);
    const atLeast = async (css, size) => { const [w, h] = await high(css); assert.ok(w >= size && h >= size, css + ' is ' + w + ' x ' + h); };
    await t.js(`FT.app.go('I1', 'individual'); 0`);
    await atLeast('.panel h3 .btn.small', 28);
    await atLeast('.src-mark', 24);
    await t.js(`FT.app.setView('family'); 0`);
    for (const css of ['.fam-kids .btn.small', '.fam-go', '.fam-kids .iconbtn']) await atLeast(css, 28);
    await t.js(`FT.app.setView('descendants'); 0`);
    await atLeast('.desc .tog', 28);
    await t.js(`FT.app.editPerson('I1'); 0`);
    await t.until(`document.querySelector('.ev-row')`);
    await atLeast('.ev-row .iconbtn', 28);
    await t.js(`{ const d = document.querySelector('.ev-row').querySelectorAll('input')[1]; d.value = '5/10/1959'; for (const e of ['input', 'change']) d.dispatchEvent(new Event(e, { bubbles: true })); 0 }`);
    await t.until(`document.querySelector('.hint.ask .btn')`);
    await atLeast('.hint.ask .btn', 28);
    // A bin removes the event; an ✕ empties a box
    assert.deepStrictEqual(await t.js(`[...document.querySelectorAll('.ev-row [title="Remove this event"]')].map(b => [!!b.querySelector('svg'), b.textContent, b.getAttribute('aria-label')])[0]`), [true, '', 'Remove this event']);
    // In the smallest window the row still fits
    t.win.setSize(900, 600);
    await t.wait(200);
    assert.deepStrictEqual(await t.js(`{ const b = document.querySelector('.dialog .body'), r = document.querySelector('.ev-row'); [b.scrollWidth <= b.clientWidth, new Set([...r.querySelectorAll('.iconbtn')].map(x => Math.round(x.getBoundingClientRect().top))).size] }`), [true, 1]);
  },

  async 'faint words and signs can be read'(t) {
    await ready(t);
    const ratio = (css, on) => t.js(`{ const light = (c) => c.slice(0, 3).map(v => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
      const rgb = (s) => s.match(/[\\d.]+/g).map(Number), x = document.querySelector(${JSON.stringify(css)}), s = getComputedStyle(x), back = rgb(getComputedStyle(x.closest(${JSON.stringify(on)})).backgroundColor), o = +s.opacity;
      const a = light(rgb(s.color).map((v, i) => v * o + back[i] * (1 - o))), b = light(back); (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) }`);
    await t.js(`FT.app.go('I1', 'individual'); 0`);
    for (const contrast of ['standard', 'high', 'maximum']) {
      await t.js(`FT.Prefs.set('contrast', '${contrast}')`);
      const r = await ratio('.src-mark.none', '.panel');
      assert.ok(r >= 4.5, 'add source at ' + contrast + ': ' + r.toFixed(1));
    }
    await t.js(`FT.Prefs.set('contrast', 'standard')`);
    const r = await ratio('.panel .sexmark.M', '.panel');
    assert.ok(r >= 4.5, 'the sign for male: ' + r.toFixed(1));
  },

  async 'a new person starts with an empty birth and death, and a child has its parents in the title'(t) {
    await ready(t);
    const dad = await t.js(`FT.app.tree.personIds().find(id => { const sfs = FT.app.tree.spouseFamilies(id); return sfs.length === 1 && sfs[0].spouse && FT.app.tree.allChildren(id).length; })`), name = await t.js(`FT.UI.nameText(FT.app.tree, '${dad}')`);
    const rows = `[...document.querySelectorAll('.ev-row select')].map(s => s.value)`, fam = await t.js(`FT.app.tree.spouseFamilies('${dad}')[0].fam`), before = await t.js(`FT.app.tree.children('${fam}').map(c => c.id)`);
    await t.js(`FT.app.addChildTo('${dad}'); 0`);
    await t.click('+ New person');
    await t.until(`document.querySelector('.ev-row')`);
    assert.deepStrictEqual(await t.js(`[document.querySelector('.dialog header span').textContent, document.querySelector('.dialog footer .primary').textContent]`), ['Add child of ' + name, 'Add child']);
    assert.deepStrictEqual(await t.js(rows), ['BIRT', 'DEAT']);
    assert.strictEqual(await t.js(`[...document.querySelectorAll('.form-sec')].find(s => s.textContent.includes('FamilySearch ID')).querySelector('h4').textContent`), 'More details');
    // Nothing is known of them yet, and nothing was typed
    assert.match(await t.js(`document.querySelector('.living-why').textContent`), /^Unknown/);
    assert.strictEqual(await t.js(`FT.app.forms[0].changed()`), false);
    await t.type(GIVEN, 'Peregrine');
    await t.js(`{ const d = document.querySelector('.ev-row [aria-label=Date]'); d.value = '3 mar 1990'; for (const e of ['input', 'change']) d.dispatchEvent(new Event(e, { bubbles: true })); 0 }`);
    await t.click('Birth'); // there is a row for it already
    assert.deepStrictEqual(await t.js(rows), ['BIRT', 'DEAT', 'BIRT']);
    await t.js(`document.querySelectorAll('[title="Remove this event"]')[2].click(); 0`);
    await t.click('Death');
    assert.deepStrictEqual(await t.js(rows), ['BIRT', 'DEAT']);
    assert.strictEqual(await t.js(`document.activeElement === document.querySelectorAll('.ev-row')[1].querySelector('[aria-label=Date]')`), true);
    await t.click('Add child');
    await t.until(`FT.app.tree.children('${fam}').length === ${before.length + 1}`);
    const kid = `FT.app.tree.children('${fam}').find(c => !${JSON.stringify(before)}.includes(c.id))`;
    assert.deepStrictEqual(await t.js(`${kid}.events.map(e => [e.type, e.date])`), [['BIRT', '3 MAR 1990']], 'the empty death is not kept');
    // "Living: No" does count as a death
    await t.js(`FT.app.addPerson(); 0`);
    await t.until(`document.querySelector('.living input')`);
    await t.type(GIVEN, 'Ottoline');
    await t.js(`document.querySelectorAll('.living input')[1].click(); 0`);
    assert.deepStrictEqual(await t.js(rows), ['BIRT', 'DEAT']);
    await t.click('Add person');
    await t.until(`FT.app.tree.people().some(p => p.names[0].given === 'Ottoline')`);
    assert.deepStrictEqual(await t.js(`FT.app.tree.people().find(p => p.names[0].given === 'Ottoline').events.map(e => e.type)`), ['DEAT']);
  },

  async 'a name typed to look for a relative goes into the form for a new one'(t) {
    await ready(t);
    const box = '.overlay input[placeholder^="Search by name"]', typed = `[...document.querySelectorAll('.names input[placeholder="Given names"], .names input[placeholder=Surname]')].map(x => x.value)`;
    const done = async () => { await t.key('Escape'); await t.click('Discard').catch(() => 0); await t.until(`!document.querySelector('.overlay')`); };
    await t.js(`FT.app.addSpouse('I3'); 0`);
    await t.until(`document.querySelector('${box}')`);
    await t.type(box, 'Helen Zzoak');
    assert.deepStrictEqual(await t.js(`[...document.querySelectorAll('.picker-list .item')].map(x => x.textContent)`), ['No matches', 'Add “Helen Zzoak” as a new person']);
    await t.key('Enter');
    await t.until(`document.querySelector('.names')`);
    assert.deepStrictEqual(await t.js(typed), ['Helen', 'Zzoak']);
    await done();
    for (const [text, parts] of [['Zzoak, Helen', ['Helen', 'Zzoak']], ['Zzanna van der Berg', ['Zzanna', 'van der Berg']]]) {
      await t.js(`FT.app.addSpouse('I3'); 0`);
      await t.until(`document.querySelector('${box}')`);
      await t.type(box, text);
      await t.click('+ New person');
      await t.until(`document.querySelector('.names')`);
      assert.deepStrictEqual(await t.js(typed), parts);
      await done();
    }
    // The highlighted person stays in sight while going down the list
    await t.js(`FT.app.addSpouse('I3'); 0`);
    await t.until(`document.querySelector('${box}')`);
    await t.type(box, 'a');
    for (let i = 0; i < 15; i++) await t.key('ArrowDown');
    assert.strictEqual(await t.js(`{ const l = document.querySelector('.picker-list').getBoundingClientRect(), x = document.querySelector('.picker-list .active').getBoundingClientRect(); x.top >= l.top - 1 && x.bottom <= l.bottom + 1 }`), true);
    await t.key('Escape');
    // Where nobody new can be added, nothing says so
    await t.js(`FT.UI.pickPerson(FT.app, { title: 'Compare with…', allowNew: false }); 0`);
    await t.until(`document.querySelector('${box}')`);
    await t.type(box, 'zzzz');
    assert.strictEqual(await t.js(`document.querySelector('.picker-list').textContent`), 'No matches');
    await t.key('Enter');
    assert.strictEqual((await t.dialogs()).length, 1);
    await t.key('Escape');
    // With nobody else in the tree, the form opens at once, and a parent can still be skipped
    await t.js(`{ const tree = new FT.Tree(), id = tree.addPerson({ sex: 'F', names: [{ type: 'birth', given: 'Alice', surname: 'Maple' }] }); FT.Trees.add(); FT.app.setTree(tree, null); FT.app.go(id); FT.app.addSpouse(id); 0 }`);
    await t.until(`document.querySelector('.names')`);
    assert.deepStrictEqual(await t.dialogs(), ['Add spouse of Alice Maple']);
    await done();
    await t.js(`FT.app.addParents(FT.app.current); 0`);
    await t.until(`document.querySelector('.names')`);
    await t.click('Skip');
    await t.until(`/^Mother/.test(document.querySelector('.dialog header span').textContent)`);
    await t.type(GIVEN, 'Ivy');
    await t.click('Add mother');
    await t.until(`FT.app.tree.count === 2`);
    assert.deepStrictEqual(await t.js(`{ const pf = FT.app.tree.primaryParents(FT.app.current); [pf.father, pf.mother.names[0].given] }`), [null, 'Ivy']);
  },

  async 'with everything twice as large, names stay and the names sidebar makes room'(t) {
    await ready(t);
    const look = `{ const n = document.querySelector('#tabs .names').getBoundingClientRect(), m = document.querySelector('#main'); ({ cut: [...document.querySelectorAll('.fam-top .fam-name')].filter(x => x.scrollWidth > x.clientWidth + 1).length, list: FT.Sidebar.shown(), button: n.left >= 0 && n.right <= innerWidth + 1, sideways: m.scrollWidth > m.clientWidth }) }`;
    for (const [w, h, zoom] of [[1300, 840, 2], [1366, 700, 2], [900, 600, 1.5], [900, 600, 2]]) {
      t.win.setContentSize(w, h);
      t.win.webContents.setZoomFactor(zoom);
      await t.until(`Math.abs(innerWidth - ${w / zoom}) < 3`);
      await t.wait(150);
      await t.js(`FT.app.go('I1', 'family'); 0`);
      assert.deepStrictEqual(await t.js(look), { cut: 0, list: false, button: true, sideways: false }, w + ' at ' + zoom);
    }
    // The button opens it anyway, and closes it again. That isn't remembered as "closed"
    await t.click('◨Names');
    assert.deepStrictEqual(await t.js(`[FT.Sidebar.shown(), document.querySelector('#tabs .names').classList.contains('on')]`), [true, true]);
    await t.click('◨Names');
    assert.deepStrictEqual(await t.js(`[FT.Sidebar.shown(), FT.Sidebar.st.hidden]`), [false, false]);
    // Every tab can be reached with the mouse
    t.win.setContentSize(1280, 720);
    t.win.webContents.setZoomFactor(2);
    await t.wait(450);
    assert.strictEqual(await t.js(`{ const r = document.querySelector('.tab-row'); r.dispatchEvent(new WheelEvent('wheel', { deltaY: 3000, bubbles: true, cancelable: true })); const m = [...document.querySelectorAll('.tab')].pop().getBoundingClientRect(), on = document.elementFromPoint(m.left + m.width / 2, m.top + m.height / 2); !!on && on.closest('.tab') === [...document.querySelectorAll('.tab')].pop() }`), true);
    // The buttons at the top stay in the Name List, whatever the width
    for (const [w, zoom] of [[900, 1.1], [1366, 1.75], [1000, 1], [930, 1], [1366, 1.5]]) {
      t.win.setContentSize(w, 700);
      t.win.webContents.setZoomFactor(zoom);
      await t.wait(400);
      await t.js(`FT.app.setView('namelist'); 0`);
      assert.ok(await t.js(`[...document.querySelectorAll('#topbar .tb')].every(b => b.getBoundingClientRect().right <= innerWidth && b.getBoundingClientRect().left >= 0)`), w + ' at ' + zoom);
    }
    // Back in a large window, the list is there again
    t.win.webContents.setZoomFactor(1);
    t.win.setContentSize(1300, 840);
    await t.wait(450);
    await t.js(`FT.app.setView('family'); 0`);
    assert.strictEqual(await t.js(`FT.Sidebar.shown()`), true);
    // The round picture isn't squashed by a long name
    await t.js(`{ const id = FT.app.tree.addPerson({ sex: 'F', names: [{ type: 'birth', given: 'Wilhelmina Persephone '.repeat(8).trim(), surname: 'Longname' }] }); FT.app.go(id, 'individual'); 0 }`);
    assert.deepStrictEqual(await t.js(`{ const r = document.querySelector('.ind-head .avatar').getBoundingClientRect(); [Math.round(r.width), Math.round(r.height)] }`), [54, 54]);
  },

  async 'one message at a time, which can be closed and is read aloud'(t) {
    await ready(t);
    const now = `[...document.querySelectorAll('.toast')].map(x => [x.textContent, (x.closest('[role]') || { getAttribute: () => null }).getAttribute('role')])`;
    await t.js(`FT.UI.toast('Saved one.pdf'); FT.UI.toast('Saved two.pdf'); 0`);
    assert.deepStrictEqual(await t.js(now), [['Saved two.pdf', 'status']]);
    await t.wait(3500);
    assert.deepStrictEqual(await t.js(now), [['Saved two.pdf', 'status']], 'still there after 3.5 seconds');
    await t.js(`document.querySelector('.toast button').click(); 0`);
    assert.deepStrictEqual(await t.js(now), []);
    // An error goes when the window it is about closes
    await t.js(`FT.app.command('settings'); 0`);
    await t.until(`document.querySelector('.set-dialog')`);
    await t.js(`FT.UI.toast('That did not work', true); 0`);
    assert.deepStrictEqual(await t.js(now), [['That did not work', 'alert']]);
    await t.click('Close');
    assert.deepStrictEqual(await t.js(now), []);
    // ...and when what was wrong in the form on the Individual page is saved
    const f = await editInline(t);
    void f;
    await t.js(`FT.UI.toast('Choose the correct date before saving.', true); 0`);
    await t.type(GIVEN, 'Edith Ann');
    await t.click('Save changes');
    assert.deepStrictEqual(await t.js(now), []);
  },

  async 'on a laptop the names sidebar shows at least ten people'(t) {
    await ready(t);
    const look = `{ const l = document.querySelector('.sb-list'), open = (x) => document.querySelector(x).classList.contains('open'); [l.clientHeight / l.querySelector('.sb-row').offsetHeight >= 10, open('.sb-sum'), open('.sb-day')] }`;
    const head = (x) => t.js(`document.querySelector('${x} .sb-sum-head').click(); 0`);
    t.win.setContentSize(1366, 700);
    await t.wait(400);
    await t.js(`FT.app.go('I1', 'family'); 0`);
    assert.deepStrictEqual(await t.js(look), [true, true, false], 'the day is closed first');
    t.win.webContents.setZoomFactor(1.25);
    await t.until(`!document.querySelector('.sb-sum').classList.contains('open')`); // a slow computer reports the new size late
    assert.deepStrictEqual(await t.js(look), [true, false, false], 'then the summary');
    // They can be opened by hand, and closed
    await head('.sb-sum');
    assert.deepStrictEqual((await t.js(look)).slice(1), [true, false]);
    assert.ok(await t.js(`document.querySelector('.sb-sum-body').offsetHeight > 60 && document.querySelector('.sb-sum-body').textContent.includes('Edith')`));
    await head('.sb-sum');
    assert.deepStrictEqual(await t.js(look), [true, false, false]);
    await head('.sb-day');
    assert.ok(await t.js(`document.querySelector('.sb-day .sb-sum-body').offsetHeight > 30`));
    // On a big screen both are open as before
    t.win.webContents.setZoomFactor(1);
    t.win.setContentSize(1900, 1000);
    await t.until(`innerWidth > 1850 && innerHeight > 950`);
    await t.wait(400);
    await head('.sb-sum');
    assert.deepStrictEqual(await t.js(look), [true, true, true]);
  },

  async 'looking for someone by another name says which, after those with that name'(t) {
    await ready(t);
    await t.js(`FT.app.go('I1', 'family'); 0`);
    await t.type('#sb-search', 'sandywell');
    const names = `[...document.querySelectorAll('.sb-row .nm')].map(x => x.textContent.trim().replace(/^[♂♀]/, ''))`;
    await t.until(`document.querySelectorAll('.sb-row').length < 20`);
    const list = await t.js(names), at = list.findIndex(x => x.startsWith('Lam, Mei-ling'));
    assert.ok(at > 0 && list.slice(0, at).every(x => x.startsWith('Sandywell')), JSON.stringify(list));
    assert.match(list[at], /^Lam, Mei-ling \(.*Sandywell\)/);
    await t.js(`FT.UI.pickPerson(FT.app, {}); 0`);
    await t.type('.overlay input', 'mei sandywell');
    assert.match(await t.js(`document.querySelector('.picker-list .item').textContent`), /\(.*Sandywell\)/);
    await t.key('Escape');
    // Search tree: whose it is comes first
    await t.js(`FT.app.command('findEverywhere'); 0`);
    await t.until(`document.querySelector('.find-dialog')`);
    await t.type('.find-dialog input', 'tailor');
    await t.until(`document.querySelector('[data-group=details] .find-item')`);
    const first = await t.js(`[...document.querySelector('[data-group=details] .find-item').children].map(x => [x.textContent, +getComputedStyle(x).fontWeight >= 600])`);
    assert.ok(first[0][1] && !/tailor/i.test(first[0][0]) && /tailor/i.test(first[1][0]), JSON.stringify(first));
  },

  async 'boxes in the forms have names that are read aloud'(t) {
    await ready(t);
    /** What a screen reader says for each box: its aria-label, or the label connected with it. Not the example in it */
    const unnamed = `[...document.querySelectorAll('.dialog input, .dialog select, .dialog textarea, .dialog [contenteditable]')].filter(x => x.offsetWidth && !x.getAttribute('aria-label') && !(x.labels && x.labels.length)).map(x => x.placeholder || x.outerHTML.slice(0, 80))`;
    await t.js(`FT.app.editPerson('I1'); 0`);
    await t.until(`document.querySelector('.ev-row')`);
    await t.click('+ Add note');
    await t.js(`document.querySelectorAll('[title="More options"]')[0].click(); 0`);
    assert.deepStrictEqual(await t.js(unnamed), []);
    const named = (text) => t.js(`[...document.querySelectorAll('.dialog label')].find(x => x.textContent.trim() === '${text}').control.tagName`);
    assert.deepStrictEqual([await named('ID #'), await named('Sex'), await named('Given names'), await named('Sort as')], ['INPUT', 'SELECT', 'INPUT', 'INPUT']);
    assert.deepStrictEqual(await t.js(`[...document.querySelector('.ev-row').querySelectorAll('input, select')].filter(x => x.offsetWidth).map(x => x.getAttribute('aria-label'))`), ['Event', 'Date', 'Place', 'Details']);
    await t.key('Escape');
    await t.until(`!document.querySelector('.overlay')`);
    await t.js(`FT.app.editFamily(FT.app.tree.spouseFamilies('I1')[0].fam); 0`);
    await t.until(`document.querySelector('.dialog')`);
    assert.deepStrictEqual(await t.js(unnamed), []);
    await t.key('Escape');
    // The tab that is open, and buttons with only a symbol
    await t.js(`FT.app.setView('family'); 0`);
    assert.deepStrictEqual(await t.js(`[...document.querySelectorAll('[aria-current=page]')].map(x => x.lastChild.textContent)`), ['Family']);
    assert.deepStrictEqual(await t.js(`[document.querySelector('.fam-go').getAttribute('aria-label').startsWith('Show '), document.querySelector('.fam-kids .iconbtn').getAttribute('aria-label')]`), [true, 'Move up']);
  },

  async 'the person menu fits on a laptop, with the views in a menu of their own'(t) {
    await ready(t);
    t.win.setContentSize(1366, 700);
    await t.wait(300);
    await t.js(`FT.app.go('I1', 'family'); document.querySelector('.card-tools button').focus(); FT.UI.personMenu(FT.app, 'I3', 100, 300); 0`);
    const items = `[...document.querySelector('.dropdown').children].filter(x => x.matches('.item'))`;
    assert.deepStrictEqual(await t.js(`{ const m = document.querySelector('.dropdown'), r = ${items}.pop().getBoundingClientRect(); [m.scrollHeight <= m.clientHeight, r.bottom <= innerHeight, ${items}.pop().textContent] }`), [true, true, 'Delete person…']);
    // With the keyboard: down to it, right into it, left out of it, and Enter
    const on = `document.activeElement.firstChild.textContent`;
    for (let i = 0; i < 3; i++) await t.key('ArrowDown');
    assert.strictEqual(await t.js(on), 'Show in');
    await t.key('ArrowRight');
    assert.strictEqual(await t.js(on), 'Pedigree');
    await t.key('ArrowLeft');
    assert.deepStrictEqual(await t.js(`[${on}, document.querySelectorAll('.dropdown').length]`), ['Show in', 1]);
    await t.key('Enter');
    await t.key('ArrowDown'); await t.key('ArrowDown');
    assert.strictEqual(await t.js(on), 'Tree');
    await t.key('ArrowUp');
    await t.key('Enter');
    assert.deepStrictEqual(await t.js(`[FT.app.current, FT.app.view, document.querySelectorAll('.dropdown').length]`), ['I3', 'family', 0]);
    // Near the right edge it opens to the left, and stays in the window
    await t.js(`FT.UI.personMenu(FT.app, 'I3', innerWidth - 20, 400); ${items}.find(x => x.textContent.startsWith('Show in')).dispatchEvent(new MouseEvent('mouseenter')); 0`);
    assert.strictEqual(await t.js(`[...document.querySelectorAll('.dropdown')].every(m => { const r = m.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })`), true);
  },

  async 'restoring a backup starts where the backups are, also from the first screen'(t) {
    await ready(t);
    const own = path.join(t.dir, 'tree', 'FamilyTree backups');
    fs.mkdirSync(own, { recursive: true });
    await t.js(`FT.app.command('restore')`);
    assert.strictEqual(t.asked.at(-1).options.defaultPath, own);
    await t.js(`FT.app.command('closeTree')`);
    await t.until(`!FT.app.tree && document.querySelector('#main .empty-state')`);
    // Nothing looks as if it could be used when it can't
    assert.strictEqual(await t.js(`document.querySelector('#quickfind').offsetWidth`), 0);
    const n = t.asked.length;
    await t.js(`[...document.querySelectorAll('#main a')].find(a => a.textContent === 'Restore from backup…').click(); 0`);
    await t.until(() => t.asked.length > n);
    assert.deepStrictEqual([t.asked.at(-1).options.title, t.asked.at(-1).options.defaultPath], ['Restore from backup', own]);
  },

  async 'a new tree goes by the name of its file until it is renamed'(t) {
    await ready(t);
    const file = path.join(t.dir, 'tree', 'Maple_family.ged'), status = `[...document.querySelectorAll('#status span')].slice(-2).map(x => x.textContent)`, title = `FT.Trees.name(FT.Trees.active)`;
    await t.js(`FT.app.command('new'); 0`);
    await t.until(`document.querySelector('.names')`);
    await t.key('Escape');
    await t.until(`!document.querySelector('.overlay')`);
    assert.deepStrictEqual([await t.js(title), await t.js(status)], ['Family Tree', ['Not saved', '']]);
    await t.js(`FT.app.tree.addPerson({ names: [{ type: 'birth', given: 'Alice', surname: 'Maple' }] }); 0`);
    assert.deepStrictEqual(await t.js(status), ['Not saved', 'Unsaved changes']);
    t.answers.push({ filePath: file });
    await t.js(`FT.app.command('save')`);
    await t.until(`FT.app.path`);
    assert.deepStrictEqual([await t.js(title), await t.js(status), t.win.getTitle()], ['Maple family', ['Maple_family.ged', 'All changes saved'], 'Maple family - FamilyTree']);
    assert.strictEqual(await t.js(`FT.Changes.unsaved(FT.app.tree, {}).length`), 0);
    // Renamed, it keeps that name
    await t.js(`FT.app.command('rename'); 0`);
    await t.type('.overlay input', 'The Maples');
    await t.click('OK');
    await t.until(`${title} === 'The Maples'`);
    await t.js(`FT.app.command('save')`);
    assert.match(fs.readFileSync(file, 'utf8'), /^1 _TITLE The Maples/m);
  },

  async 'the buttons for adding people have the same words everywhere'(t) {
    await ready(t);
    const words = `[...document.querySelectorAll('#main button')].map(b => b.textContent).filter(x => /^\\+/.test(x))`;
    await t.js(`FT.app.go('I1', 'family'); 0`);
    assert.deepStrictEqual(await t.js(words), ['+ Add other parents', '+ Add spouse', '+ Add child']);
    await t.js(`FT.app.setView('individual'); 0`);
    assert.deepStrictEqual((await t.js(words)).filter(x => !/source|^\+ Add$/.test(x)), ['+ Add other parents', '+ Add spouse', '+ Add child']);
    // With a parent missing, only the button for that one
    const half = await t.js(`FT.app.tree.personIds().find(id => { const s = FT.app.tree.parentSets(id); return s.length === 1 && !s[0].father !== !s[0].mother; })`);
    await t.js(`FT.app.go('${half}', 'family'); 0`);
    assert.strictEqual((await t.js(words)).filter(x => /parents/.test(x)).length, 0);
    assert.match((await t.js(words))[0], /^\+ Add (father|mother|parent)$/);
    await t.js(`FT.app.setView('individual'); 0`);
    assert.ok((await t.js(words)).includes('+ Add parents'));
    assert.strictEqual(await t.js(`FT.app.el.home.lastChild.textContent`), 'Primary individual');
    // Someone married five times: the rest of the marriages can be reached
    const five = await t.js(`FT.app.tree.people().find(p => (p.tags || []).includes('Test: married five times')).id`);
    await t.js(`FT.app.go('${five}', 'family'); 0`);
    assert.strictEqual(await t.js(`document.querySelector('.fam-more').textContent`), 'and 3 more marriages below');
    await t.js(`document.querySelector('.fam-more').click(); 0`);
    assert.ok(await t.js(`document.querySelector('.fam-spouses').contains(document.activeElement)`));
    const spouse = await t.js(`FT.app.tree.spouseFamilies('${five}')[0].spouse.id`);
    await t.js(`FT.app.go('${spouse}'); document.querySelector('[data-pid="${five}"]').click(); document.querySelector('.fam-more').click(); 0`);
    assert.strictEqual(await t.js(`FT.app.current`), five);
  },

  async 'the keyboard shortcuts are listed under Help'(t) {
    await ready(t);
    const { Menu } = require('electron'), help = Menu.getApplicationMenu().items.find(i => i.label === '&Help').submenu.items;
    help.find(i => i.label === 'Keyboard shortcuts').click();
    await t.until(`document.querySelector('.keys-dialog')`);
    const listed = await t.js(`[...document.querySelectorAll('.keys-dialog kbd')].map(x => x.textContent)`);
    // Every shortcut in the menus is there
    const keys = Menu.getApplicationMenu().items.flatMap(i => i.submenu.items).filter(i => i.accelerator && i.visible && !i.role).map(i => String(i.accelerator).replace('CmdOrCtrl', 'Ctrl').replace('Plus', '+'));
    assert.ok(keys.length > 20);
    for (const k of keys) assert.ok(listed.some(x => x === k || x.split(' / ').includes(k)), k);
    assert.ok(await t.js(`{ const b = document.querySelector('.keys-dialog .body'); b.scrollWidth <= b.clientWidth }`));
    await t.click('Close');
  },

  async 'the Name List: standard columns, sorting of numbers and marriages, and an export without formulas'(t) {
    await ready(t);
    const cols = `FT.app.viewState.namelist.cols.join(' ')`, standard = 'id name sex birthDate birthPlace deathDate deathPlace age';
    // Someone who never changed the columns they had gets the new ones, once
    await t.js(`FT.app.viewState.namelist = { cols: ['id', 'name', 'sex', 'bmdLabel', 'bmdDate', 'bmdPlace', 'age'], marrCols: true }; FT.app.go('I1', 'namelist'); 0`);
    assert.strictEqual(await t.js(cols), standard);
    await t.js(`FT.app.viewState.namelist.cols = ['id', 'name', 'sex', 'bmdLabel', 'bmdDate', 'bmdPlace', 'age']; FT.app.render(); 0`);
    assert.match(await t.js(cols), /bmdDate/, 'chosen again, they stay');
    await t.js(`[...document.querySelectorAll('#main button')].find(b => /^Columns/.test(b.textContent)).click(); 0`);
    await t.click('Restore defaults');
    await t.click('Close');
    assert.strictEqual(await t.js(cols), standard);
    // ID numbers go 2, 9, 10, 100
    await t.js(`{ const ids = FT.app.tree.personIds().filter(id => !FT.app.tree.person(id).refn).slice(0, 4); ['10', '100', '2', '9'].forEach((n, i) => FT.app.tree.updatePerson(ids[i], { refn: n })); Object.assign(FT.app.viewState.namelist, { cols: ['name', 'refn', 'marriages'], sort: [{ col: 'refn', dir: 1 }] }); FT.app.render(); 0 }`);
    const shown = (n) => t.js(`[...document.querySelectorAll('.nl-wrap tbody tr')].map(r => r.cells[${n}].textContent)`);
    assert.deepStrictEqual((await shown(1)).filter(x => ['2', '9', '10', '100'].includes(x)), ['2', '9', '10', '100']);
    // Couples without a date come after those with one, and before people who didn't marry
    for (const dir of [1, -1]) {
      await t.js(`FT.app.viewState.namelist.sort = [{ col: 'marriages', dir: ${dir} }]; FT.app.render(); 0`);
      const filled = (await shown(2)).map(x => !!x.trim()), last = filled.lastIndexOf(true);
      assert.ok(last > 0 && filled.indexOf(false) > last, 'direction ' + dir);
    }
    // A spreadsheet doesn't read what is exported as a formula
    await t.js(`FT.app.tree.updatePerson('I1', { refn: '=1+1' }); FT.app.tree.updatePerson('I3', { refn: '+44 20 7946 0000' }); FT.app.tree.updatePerson('I4', { refn: '@SUM(1,2)' }); FT.app.tree.updatePerson('I5', { refn: '-3' }); 0`);
    const csv = await t.js(`new Promise(done => { FT.Storage.exportText = async (n, text) => { done(text); return null; }; [...document.querySelectorAll('#main button')].find(b => b.textContent === 'Export list (CSV)…').click(); })`);
    for (const x of ["'=1+1", "'+44 20 7946 0000", "\"'@SUM(1,2)\"", "'-3"]) assert.ok(csv.includes(',' + x + ','), x);
  },

  async 'marking a pair as not a duplicate does not look for them all again'(t) {
    await ready(t);
    await t.js(`{ const real = FT.Match.duplicates; window.looked = 0; FT.Match.duplicates = (x) => { window.looked++; return real(x); }; FT.app.command('duplicates'); 0 }`);
    await t.until(`document.querySelectorAll('.dup').length > 2`);
    const n = await t.js(`document.querySelectorAll('.dup').length`);
    for (let i = 0; i < 2; i++) await t.click('Not a duplicate');
    assert.deepStrictEqual(await t.js(`[looked, document.querySelectorAll('.dup').length]`), [1, n - 2]);
  },

  async 'a long title of the Pedigree is used in full where there is room, and seven generations can be read'(t) {
    await ready(t);
    const id = await t.js(`FT.app.tree.addPerson({ sex: 'M', names: [{ type: 'birth', given: 'Barnaby Silas', surname: 'Hartleybridge-Longwood' }] })`);
    for (const [w, h] of [[1300, 840], [900, 600], [1366, 700]]) {
      t.win.setContentSize(w, h);
      await t.wait(400);
      await t.js(`FT.app.viewState.pedigree = { gens: 4 }; FT.app.go('${id}', 'pedigree'); 0`);
      assert.ok(await t.js(`{ const x = document.querySelector('.ped-head h1'); x.scrollWidth <= x.clientWidth + 1 }`), w + ' wide');
      // and it covers nobody
      assert.strictEqual(await t.js(`{ const range = document.createRange(); range.selectNodeContents(document.querySelector('.ped-head h1')); const a = range.getBoundingClientRect(); [...document.querySelectorAll('.pbox')].filter(x => { const b = x.getBoundingClientRect(); return b.left < a.right && b.right > a.left && b.top < a.bottom && b.bottom > a.top; }).length }`), 0);
    }
    // Too many generations: no sizes in pixels in the question
    await t.js(`[...document.querySelectorAll('.ped-head button')].find(b => b.textContent === '7').click(); 0`);
    await t.until(`document.querySelector('.overlay')`);
    const asks = await t.js(`document.querySelector('.overlay .body').textContent`);
    assert.ok(/too small to fit 7 generations/.test(asks) && !/pixels|Size needed|\d{3}/.test(asks), asks);
    await t.click('Show 7 generations');
    await t.js(`FT.app.go('I1', 'pedigree'); 0`);
    assert.ok(await t.js(`Math.min(...[...document.querySelectorAll('.pbox')].map(x => parseFloat(getComputedStyle(x).fontSize))) >= 12`));
  },

  async 'settings are on the tab that says what they are about, and a big screen shows them all'(t) {
    await ready(t);
    t.win.setContentSize(1920, 1009);
    await t.wait(300);
    await t.js(`FT.app.command('settings'); 0`);
    await t.until(`document.querySelector('.set-dialog')`);
    const on = {};
    for (const tab of ['Startup and saving', 'Folders', 'Names and dates', 'Display']) {
      await t.click(tab);
      on[tab] = await t.js(`[...document.querySelectorAll('.set-label')].map(x => x.textContent)`);
      assert.ok(await t.js(`{ const p = document.querySelector('.set-panel'); p.scrollHeight <= p.clientHeight + 1 }`), tab + ' has to be scrolled');
    }
    assert.strictEqual(on.Display[0], 'UI scale');
    assert.strictEqual(on.Display.filter(x => /^Names sidebar/.test(x)).length, 3);
    // Every setting is on one tab, and "Restore defaults" there covers it
    await t.js(`FT.Prefs.set('units', 'in'); FT.Prefs.set('capitals', true); 0`);
    await t.click('Restore defaults…');
    await t.click('Restore defaults');
    await t.until(`FT.Prefs.values.units === 'cm'`);
    assert.strictEqual(await t.js(`FT.Prefs.values.capitals`), true);
    // The form for a person uses the room there is
    await t.click('Close');
    await t.js(`FT.app.editPerson('I1'); 0`);
    await t.until(`document.querySelector('.ev-row')`);
    assert.strictEqual(await t.js(`document.querySelector('.dialog').offsetWidth`), 1100);
  },

  async 'the Descendants view shows everyone within the chosen generations when relatives married'(t) {
    await ready(t);
    const ann = await t.js(`{ const x = FT.app.tree, person = (given, sex) => x.addPerson({ sex, names: [{ type: 'birth', given, surname: 'Zexample' }] });
      const [ann, bob, abe, dot, eli, fay] = [['Ann', 'F'], ['Bob', 'M'], ['Abe', 'M'], ['Dot', 'F'], ['Eli', 'M'], ['Fay', 'F']].map(a => person(...a)), f1 = x.addFamily(null, ann), f2 = x.addFamily(bob, null), f3 = x.addFamily(abe, dot), f4 = x.addFamily(eli, null);
      for (const [f, c] of [[f1, bob], [f1, abe], [f2, dot], [f3, eli], [f4, fay]]) x.addChild(f, c); FT.app.viewState.descendants = { gens: 4 }; FT.app.go(ann, 'descendants'); ann }`);
    assert.ok(ann);
    assert.deepStrictEqual(await t.js(`[/Fay/.test(document.querySelector('.desc').textContent), document.querySelectorAll('.desc .warn').length, document.querySelector('.view-head h1 .muted').textContent]`), [true, 1, '6 people shown']);
  },

  async 'Family shows two children with larger text on a full screen'(t) {
    await ready(t);
    t.win.setContentSize(1920, 1009);
    await t.js(`FT.Prefs.set('textSize', 125); FT.app.go('I1', 'family'); 0`);
    await t.until(`Math.abs(innerWidth - 1920 / 1.25) < 3`);
    await t.wait(200);
    assert.ok(await t.js(`document.querySelectorAll('.fam-kids tr[data-pid]').length`) >= 2);
    const [second, bottom] = await t.js(`[document.querySelectorAll('.fam-kids tr[data-pid]')[1].getBoundingClientRect().bottom, FT.app.el.main.getBoundingClientRect().bottom]`);
    assert.ok(second <= bottom, `the second child ends at ${second}, and the view at ${bottom}`);
  },

  async 'a file that is gone is described in plain words'(t) {
    await ready(t);
    for (const name of ['Gone.ged', 'Gone.gdz']) {
      const file = path.join(t.dir, 'nowhere', name);
      await t.js(`FT.app.command('openPath', ${JSON.stringify(file)}); 0`);
      await t.until(`document.querySelector('.toast')`);
      assert.deepStrictEqual(await toasts(t), [`File not found: ${file}. The file may have been moved, or the drive may be disconnected.`]);
    }
  },

  async 'after saving, the keyboard is back on the button that opened the form'(t) {
    await ready(t);
    const at = () => t.js(`{ const x = document.activeElement; x === document.body ? 'nowhere' : x.dataset.pid || x.textContent }`), dialog = `document.querySelector('.overlay')`;
    const save = async () => { await t.js(`document.querySelector('.overlay footer .primary').click(); 0`); await t.until(`!${dialog}`); await t.wait(50); };
    const button = (box, words, n) => t.js(`{ const b = [...document.querySelectorAll('${box} button')].filter(x => x.textContent === '${words}')[${n || 0}]; b.focus(); b.click(); 0 }`);
    // The details of a person, with a real key
    await t.js(`FT.app.go('I1', 'family'); [...document.querySelectorAll('.fam-info button')].find(x => x.textContent === 'Edit…').focus(); 0`);
    await press(t, 'Enter', '\r');
    await t.until(dialog);
    await t.type(GIVEN, 'Changed');
    await save();
    assert.deepStrictEqual([await t.js(given), await at()], ['Changed', 'Edit…']);
    // A child in the list, with F2
    const child = await t.js(`{ const r = document.querySelector('.fam-kids tr[data-pid]'); r.click(); r.focus(); r.dataset.pid }`);
    await t.key('F2');
    await t.until(dialog);
    await t.type(GIVEN, 'Also');
    await save();
    assert.strictEqual(await at(), child);
    // The second of two marriages
    const twice = await t.js(`FT.app.tree.people().find(p => FT.app.tree.spouseFamilies(p.id).filter(x => x.spouse).length > 1).id`);
    await t.js(`FT.app.go('${twice}', 'family'); 0`);
    await button('.fam-spouses', 'Edit family…', 1);
    await t.until(dialog);
    await t.js(`{ const x = [...document.querySelectorAll('.overlay textarea, .overlay .note-area')].pop(); x.focus(); document.execCommand('insertText', false, 'A note'); 0 }`);
    await save();
    assert.ok(await t.js(`FT.app.tree.canUndo() && document.activeElement === [...document.querySelectorAll('.fam-spouses button')].filter(x => x.textContent === 'Edit family…')[1]`));
    // The form on the Individual page: saved, and cancelled
    for (const [words, sec] of [['Save changes', 'notes'], ['Cancel', 'notes'], ['Cancel', '']]) {
      await t.js(`FT.app.go('I1', 'individual'); { const b = document.querySelector('[data-edit="${sec}"]') || [...document.querySelectorAll('.ind-head button')].find(x => x.textContent === 'Edit'); b.focus(); b.click(); } 0`);
      if (words !== 'Cancel') await t.type(GIVEN, 'Once more');
      await t.click(words);
      await t.until(`!FT.app.inlineForm()`);
      assert.strictEqual(await t.js(`document.activeElement.dataset.edit`), sec, words + ' ' + sec);
    }
    // On another page it doesn't go to a button that happens to look the same
    await t.js(`FT.app.go('I1', 'family'); [...document.querySelectorAll('.fam-info button')].find(x => x.textContent === 'Edit…').focus(); FT.app.go('I2'); 0`);
    assert.strictEqual(await at(), 'nowhere');
  },

  async 'Export says that notes can mention living people, and asks about files from other folders'(t) {
    await ready(t);
    const out = path.join(t.dir, 'out.gdz'), near = path.join(path.dirname(t.tree), 'media'), far = path.join(t.dir, 'elsewhere');
    const says = () => t.js(`/of other people may still mention living people/.test(document.querySelector('.exp-dialog').innerText)`);
    const set = (sel, v) => t.js(`{ const x = document.querySelector('${sel}'); x.value = '${v}'; x.dispatchEvent(new Event('change')); 0 }`), part = (k) => t.js(`document.querySelector('[data-part="${k}"]').click(); 0`);
    fs.mkdirSync(near, { recursive: true }); fs.mkdirSync(far);
    fs.writeFileSync(path.join(near, 'near.txt'), 'x');
    const files = Array.from({ length: 12 }, (x, i) => path.join(far, `private ${i + 1}.txt`));
    for (const f of files) fs.writeFileSync(f, 'x');
    await t.js(`for (const f of ${JSON.stringify(['media/near.txt', ...files.map(f => 'file:///' + encodeURI(f.replace(/\\/g, '/')))])}) FT.app.tree.addPhotos('I1', [{ file: f, title: '' }]); 0`);
    const start = async () => { await t.js(`FT.app.command('exportGedcom'); 0`); await t.until(`document.querySelector('.exp-dialog')`); };
    await start();
    assert.strictEqual(await says(), true);
    await part('notes'); await part('media');
    assert.strictEqual(await says(), false, 'there are none');
    await part('notes'); await part('media');
    await set('#exp-living', 'full');
    assert.strictEqual(await says(), false, 'nobody is hidden');
    await part('bundle');
    await t.click('Export…');
    // All of them are listed, and nothing is written without a yes
    await t.until(`document.querySelector('.exp-outside')`);
    assert.deepStrictEqual(await t.js(`[...document.querySelectorAll('.exp-outside li')].map(x => x.textContent)`), files);
    assert.match(await t.js(`document.querySelector('.overlay .body p').textContent`), /^12 files are outside the folder of this tree\. If you continue, they will be included/);
    assert.strictEqual(await t.js(`document.activeElement.textContent`), 'Cancel');
    await t.click('Cancel');
    await t.wait(200);
    assert.deepStrictEqual([t.asked.filter(a => a.kind === 'showSaveDialog').length, fs.existsSync(out)], [0, false]);
    await start();
    await set('#exp-living', 'full');
    await t.click('Export…');
    await t.until(`document.querySelector('.exp-outside')`);
    t.answers.push({ response: 0 }, { filePath: out }); // (the test tree also has files that are missing)
    await t.click('Continue');
    await t.until(() => fs.existsSync(out));
    // A backup is your own, so it only asks about files that are missing
    await t.js(`FT.Backup.backup(FT.app); 0`);
    await t.until(`document.querySelector('.overlay')`);
    assert.strictEqual(await t.js(`!!document.querySelector('.exp-outside')`), false);
  },

  async 'Name List has a button for surnames that don\'t start with A to Z'(t) {
    await ready(t);
    await t.js(`FT.app.setView('namelist'); 0`); // makes its filters
    await t.js(NL(['id', 'name']));
    const bar = `[...document.querySelectorAll('button')].filter(x => /^[A-Z#]$/.test(x.textContent))`;
    assert.strictEqual(await t.js(`${bar}.map(x => x.textContent).join('')`), 'ABCDEFGHIJKLMNOPQRSTUVWXYZ#');
    const counts = await t.js(`{ const n = {}; for (const L of ${bar}.filter(x => !x.disabled).map(x => x.textContent)) { ${bar}.find(x => x.textContent === L).click(); n[L] = document.querySelectorAll('.nl-wrap tbody tr').length; } n }`);
    const names = await t.js(`FT.app.tree.people().map(p => FT.app.tree.primaryName(p).surname)`);
    assert.strictEqual(counts['#'], names.filter(s => !/^\p{Script=Latin}/u.test(s)).length);
    assert.ok(counts['#'] > 2, 'the test tree has some');
    assert.strictEqual(Object.values(counts).reduce((a, b) => a + b, 0), names.length, 'everyone is under one of them');
  },

  async 'reports can\'t be chosen while the tree is empty'(t) {
    await ready(t);
    const { Menu } = require('electron'), on = () => [...new Set(Menu.getApplicationMenu().items.find(i => i.label === '&Reports').submenu.items.filter(i => i.label).map(i => i.enabled))];
    assert.deepStrictEqual(on(), [true]);
    await open(t, small(t, 'none', []));
    assert.deepStrictEqual([await t.js(`FT.app.tree.count`), on()], [0, [false]]);
    await t.js(`FT.app.tree.addPerson({ sex: 'F', names: [{ type: 'birth', given: 'First', surname: 'Example' }] }); 0`);
    assert.deepStrictEqual(on(), [true]);
    await t.js(`FT.app.tree.undo(); 0`);
    assert.deepStrictEqual(on(), [false]);
    await t.js(`FT.app.command('previousTree'); 0`);
    await t.until(`FT.app.tree.count > 0`);
    assert.deepStrictEqual(on(), [true]);
    menu(t, 'textSize', 100); // the menu is made again for this
    await t.wait(100);
    assert.deepStrictEqual(on(), [true]);
  },

  async 'About has one button'(t) {
    await ready(t);
    await t.js(`FT.app.command('about'); 0`);
    await t.until(`document.querySelector('.overlay')`);
    assert.deepStrictEqual(await t.js(`[...document.querySelectorAll('.overlay footer button')].map(x => x.textContent)`), ['OK']);
    await t.click('OK');
    await t.until(`!document.querySelector('.overlay')`);
  },

  async 'the Timeline has no year 0'(t) {
    await ready(t);
    await t.js(`{ const t = FT.app.tree, id = t.addPerson({ sex: 'M', names: [{ type: 'birth', given: 'Old', surname: 'Example' }], events: [{ type: 'BIRT', date: '30 BCE' }, { type: 'DEAT', date: '35' }] }); FT.app.go(id, 'timeline'); 0 }`);
    const years = await t.js(`[...document.querySelectorAll('svg.tl text.axis')].map(x => x.textContent)`);
    assert.deepStrictEqual(years.slice(years.indexOf('10 BCE'), years.indexOf('10 BCE') + 3), ['10 BCE', '1', '10']);
  },

  async 'every box of the person form, filled in on its own, is saved'(t) {
    await ready(t);
    await t.js(`window.F = (${inPage})(); 0`);
    const r = await t.js(`(async () => {
      // Someone about whom nothing is known, and someone new
      const tree = new FT.Tree(FT.Tree.emptyData('Test')), id = tree.addPerson({ sex: 'U', names: [{ type: 'birth', given: '', surname: '' }] });
      for (const [what, open] of [['a blank person', F.person(id)], ['a new person', F.nobody]]) {
        const all = await F.look(tree, open, (form) => [...F.boxes(form).values()].filter(b => b.shown).map(b => [b.key, F.options(b)]), () => {});
        for (const [key, values] of all) for (const v of values) await F.one(what, F.reopen(tree), open, key, v, (form) => {
          if (key === 'name 1: Order') for (const k of ['Given names', 'Surname']) F.put(F.boxes(form).get('name 1: ' + k), 'Example'); // (there is no order without them)
          if (/: Event$/.test(key)) F.put(F.boxes(form).get(key.replace(/Event$/, 'Place')), 'Exampleton');
        }, (k) => key === 'No' && /^event/.test(k)); // ("Living: No" is kept as a death)
      }
      // Another name, and a note
      for (const key of ['Type of name', 'Given names', 'Surname', 'Suffix', 'Order']) await F.one('another name', F.reopen(tree), F.person(id), 'name 2: ' + key, key === 'Type of name' ? 'married' : 'Wörd', (form) => {
        F.press(form, '+ Other name (married, also known as, phonetic, romanized…)');
        for (const k of /Type|Order/.test(key) ? ['Given names', 'Surname'] : []) F.put(F.boxes(form).get('name 2: ' + k), 'Example');
      });
      await F.one('a note', F.reopen(tree), F.person(id), 'note 1: Note', 'One\\ntwo', (form) => F.press(form, '+ Add note'));
      return { wrong: F.wrong, saves: F.count() };
    })()`);
    assert.deepStrictEqual(r.wrong, []);
    assert.ok(r.saves > 40, r.saves + ' saved');
  },

  async 'every box of every kind of event, filled in on its own, is saved'(t) {
    await ready(t);
    await t.js(`window.F = (${inPage})(); 0`);
    const r = await t.js(`(async () => {
      const tree = new FT.Tree(FT.Tree.emptyData('Test')), add = (given, sex) => tree.addPerson({ sex, names: [{ type: 'birth', given, surname: 'Example' }] });
      const a = add('Ann', 'F'), b = add('Ben', 'M'), fam = tree.addFamily(b, a);
      for (const [open, types] of [[F.person(a), FT.PERSON_EVENT_TYPES], [F.family(fam), FT.FAMILY_EVENT_TYPES]]) for (const type of types) {
        const row = (form) => { F.press(form, 'Other…'); F.put(F.boxes(form).get('event 1: Event'), type); F.unfold(form); };
        const all = await F.look(tree, open, (form) => [...F.boxes(form).values()].filter(x => x.shown && /^event 1: (?!Event$)/.test(x.key)).map(x => [x.key, F.options(x)[0]]), row);
        // A residence, say, with nothing but a place in the order or a tick says nothing, and isn't kept
        for (const [key, v] of all) if (!(/Sort as|Private/.test(key) && FT.isBlankAttribute({ type }))) await F.one(type, F.reopen(tree), open, key, v, row);
      }
      return { wrong: F.wrong, saves: F.count() };
    })()`);
    assert.deepStrictEqual(r.wrong, []);
    assert.ok(r.saves > 180, r.saves + ' saved');
  },

  async 'changing one box of a form that is filled in leaves the others as they were'(t) {
    await ready(t);
    await t.js(`window.F = (${inPage})(); 0`);
    const r = await t.js(`(async () => {
      const tree = new FT.Tree(FT.Tree.emptyData('Test')), add = (given, sex) => tree.addPerson({ sex, names: [{ type: 'birth', given, surname: 'Example' }] });
      const a = add('Ann', 'F'), b = add('Ben', 'M'), fam = tree.addFamily(b, a), seen = [];
      for (const given of ['Cat', 'Dan']) tree.addChild(fam, add(given, 'U'));
      for (const [what, open, events] of [['person', F.person(a), ['BIRT', 'RESI', 'EVEN', 'OCCU', 'DEAT']], ['family', F.family(fam), ['MARR', 'RESI', 'EVEN']]]) {
        // Everything at once
        const full = await F.save(tree, open, (form) => {
          if (what === 'person') for (let i = 0; i < 2; i++) F.press(form, '+ Other name (married, also known as, phonetic, romanized…)');
          for (let i = 0; i < 2; i++) F.press(form, '+ Add note');
          events.forEach((type, i) => { F.press(form, 'Other…'); F.put(F.boxes(form).get('event ' + (i + 1) + ': Event'), type); });
          F.unfold(form);
          for (const key of F.boxes(form).keys()) { // (found again each time: the order of a name draws the names again)
            const b = F.boxes(form).get(key);
            if (b.shown && !b.el.matches('select, [type=radio]')) F.put(b, F.options(b)[0]);
          }
        });
        const base = F.reopen(full.app.tree), now = await F.read(base, open);
        for (const x of F.differ(full.before, now, F.derived)) F.wrong.push(what + ', everything at once: ' + x);
        const all = await F.look(base, open, (form) => [...F.boxes(form).values()].filter(b => b.shown && b.el.type !== 'radio').map(b => { const o = F.options(b); return [b.key, o.length > 6 ? [o[0], o[o.length >> 1], o[o.length - 1]] : o]; }), () => {});
        seen.push(all.length);
        for (const [key, values] of all) for (const v of values) {
          // Only two kinds of event have a type, and a name without given names has no order
          await F.one(what, F.reopen(base), open, key, v, null, (k, value) => (/: Event$/.test(key) && !/^(EVEN|FACT)$/.test(value) && k === key + ' type') || (/: Given names$/.test(key) && !value && k === key.replace('Given names', 'Order')));
        }
      }
      return { wrong: F.wrong, saves: F.count(), seen };
    })()`);
    assert.deepStrictEqual(r.wrong, []);
    assert.ok(r.seen[0] > 60 && r.seen[1] > 25 && r.saves > 150, JSON.stringify(r));
  },

  'changing one box keeps what the form doesn\'t show': (t) => keepsTheRest(t, ['sources, addresses and other kept details', 'every name type', 'prefix, suffix and title', 'date with a phrase', 'notes with bold, italics and a list', 'family with every family event'], 130),
  'changing one box keeps what the form doesn\'t show, with every kind of event': (t) => keepsTheRest(t, ['every event type'], 25),

  async 'nothing about a living person is in what the Export and Reports windows save'(t) {
    await ready(t);
    // Someone living about whom everything there can be is known (see marked.js), and a real photo of them
    const { text, words } = marked(), dir = path.join(t.dir, 'living'), file = path.join(dir, 'family.ged'), out = (name) => path.join(dir, name);
    fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'media', 'Zqphoto.jpg'), 'Zqpicture');
    fs.writeFileSync(file, text.replace(/(0 @M1@ OBJE\n1 FILE ).*/, '$1media/Zqphoto.jpg'));
    await open(t, file);
    for (let i = 0; i < 5 && (await t.dialogs()).length; i++) await t.key('Escape');
    const nothing = (name, allowed) => { const bytes = fs.readFileSync(out(name)), whole = bytes.toString('latin1', 0, 2) === 'PK' ? unzip(bytes) : bytes.toString('utf8'), x = /\.(ged|gdz|md)$/.test(name) ? whole : wordsIn(whole); assert.deepStrictEqual(found(x, words, allowed), [], name); return x; };
    const set = (q, value) => t.js(`{ const x = document.querySelector('${q}'); if (x.type === 'checkbox') { if (x.checked !== ${value}) x.click(); } else { x.value = '${value}'; x.dispatchEvent(new Event('change', { bubbles: true })); } 0 }`);
    for (const [name, version, living, bundle] of [['7.ged', '7', 'hide'], ['551.ged', '551', 'hide'], ['simple.ged', 'simple', 'hide'], ['names.ged', '7', 'names'], ['names-551.ged', '551', 'names'], ['bundle.gdz', '7', 'hide', true], ['names.gdz', '7', 'names', true], ['full.gdz', '7', 'full', true]]) {
      await t.js(`FT.app.command('exportGedcom'); 0`);
      await t.until(`document.querySelector('#exp-version')`);
      assert.strictEqual(await t.js(`document.querySelector('#exp-living').value`), 'hide');
      await set('#exp-version', version);
      await set('#exp-living', living);
      if (version === '7') await t.js(`{ const x = [...document.querySelectorAll('.overlay input[type=checkbox]')].find(b => /\\.gdz|zip|GEDZip/i.test(b.parentElement.textContent)); if (x.checked !== ${!!bundle}) x.click(); 0 }`);
      t.answers.push(...(living === 'full' ? [{ response: 0 }] : []), { filePath: out(name) }); // (asked about the photos that can't be found: no other export has one)
      await t.click('Export…');
      await t.until(() => fs.existsSync(out(name)));
      await t.until(`!document.querySelector('.overlay')`);
      if (living !== 'full') assert.match(nothing(name, living === 'names' ? NAME : []), /Keptjob/);
      else { const x = unzip(fs.readFileSync(out(name))); assert.match(x, /Zqpicture/); assert.ok(found(x, words).length > 1000); } // (the search does find them)
    }
    // Every report but the calendar, which is about living people
    await t.js(`FT.app.go('I1', 'individual'); 0`);
    require('electron').Menu.getApplicationMenu().items.find(i => i.label === '&Reports').submenu.items[0].click();
    await t.until(`document.querySelector('#rep-kind')`);
    const choices = (q) => t.js(`[...document.querySelector('${q}').options].map(o => [o.value, o.textContent])`);
    await set('.rep-format select', 'html');
    await t.js(`{ const x = [...document.querySelectorAll('.rep-dialog footer input')].pop(); if (x.checked) x.click(); 0 }`);
    for (const [kind] of await choices('#rep-kind')) {
      if (kind === 'calendar') continue;
      await set('#rep-kind', kind);
      for (const key of ['hideLiving', 'notes', 'sources']) if (await t.js(`!!document.querySelector('.rep-dialog [data-key="${key}"]')`)) await set(`.rep-dialog [data-key="${key}"]`, true);
      for (const [format] of (await choices('.rep-format select')).filter(f => f[0] !== 'pdf')) { // (a PDF is made from the web page)
        await set('.rep-format select', format);
        const name = `${kind}.${format}`;
        t.answers.push({ filePath: out(name) });
        await t.click('Save…');
        await t.until(() => fs.existsSync(out(name)) && fs.statSync(out(name)).size > 0);
        await t.until(`[...document.querySelectorAll('.toast')].some(x => x.textContent.includes('${name}'))`);
        assert.match(nothing(name), /Example/);
      }
    }
  },
};

module.exports['starting as chosen in the settings'].settings = { prefs: { startView: 'timeline', sideStart: 'bookmarks', namesAtStart: 'closed', sideList: 'left', textSize: 125, capitals: 'nonsense', theme: 'green', contrast: 'high' } };
module.exports['a settings file that is damaged'].settings = '{ "recent": [';
module.exports['the welcome screen is shown once'].settings = { prefs: { openLast: false } };
