/* What test/app.test.js does in the running program. Each step list starts with a fresh copy of the test tree open. */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const GIVEN = 'input[placeholder="Given names"]';
const given = `FT.app.tree.person('I1').names[0].given`;
const ready = (t) => t.until(`FT.app.tree && FT.app.current`);
const editInline = async (t) => { await t.js(`FT.app.go('I1', 'individual'); 0`); await t.click('Edit'); };
const KEEP = 'Keep what you typed?';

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
      await t.click('Keep editing');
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
    await t.click('Keep changes');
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
    await t.type('.overlay textarea', 'A long note');
    await t.js(`FT.UI.toast('a message on screen'); 0`); // Escape once did nothing while one was showing
    await t.key('Escape');
    assert.deepStrictEqual((await t.dialogs()).slice(1), ['Discard changes?']);
    await t.key('Escape');
    assert.strictEqual(await t.js(`[...document.querySelectorAll('.overlay textarea')].pop().value`), 'A long note');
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
    await t.click('Keep editing');
    assert.strictEqual(await t.js(`document.querySelector('.overlay ${GIVEN}').value`), 'Typed');
    assert.strictEqual(await t.close(), false);
    await t.click('Keep changes');
    await t.until(`[...document.querySelectorAll('.overlay header span')].some(x => x.textContent === 'Unsaved changes')`);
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
    assert.strictEqual(await t.close(), false);
    await t.click("Don't save");
    await t.until(() => t.win.isDestroyed());
    assert.deepStrictEqual(fs.readdirSync(path.join(t.dir, 'user', 'recovery')), []);
  },

  async 'opening something that is not a tree'(t) {
    await ready(t);
    t.answers.push({ filePaths: [path.join(t.dir, 'readme.txt')] });
    await t.js(`FT.app.command('open'); 0`);
    await t.until(`document.querySelector('.toast')`);
    assert.match(await t.js(`document.querySelector('.toast').textContent`), /^Not a family tree file/);
    assert.ok(await t.js(`FT.app.tree.count > 1`));
  },
};
