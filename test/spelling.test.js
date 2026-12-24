/* Spell check: which languages are used, and the menu for right-clicked text. Run with: node --test test/ */
const { test } = require('node:test');
const assert = require('node:assert');
const { spellLanguages, textMenu } = require('../src/spelling.js');

test('spelling is checked in the languages of Windows, or the one chosen', () => {
  const have = ['de', 'en-AU', 'en-US', 'en-GB', 'fr', 'pt-BR', 'pt-PT'];
  assert.deepStrictEqual(spellLanguages('windows', ['en-GB', 'fr-FR'], have), ['en-GB', 'fr']);
  assert.deepStrictEqual(spellLanguages('windows', ['de-AT', 'de-DE', 'en-us'], have), ['de', 'en-US']);
  assert.deepStrictEqual(spellLanguages('windows', ['en-NZ', 'pt-AO', 'xx-YY'], have), ['en-GB', 'pt-BR']);
  assert.deepStrictEqual(spellLanguages('off', ['en-GB'], have), []);
  assert.deepStrictEqual(spellLanguages('fr', ['en-GB'], have), ['fr']);
  assert.deepStrictEqual(spellLanguages('xx', ['en-GB'], have), []);
});

test('the menu for right-clicked text', () => {
  const said = [], on = { replace: (w) => said.push('use ' + w), learn: (w) => said.push('learn ' + w) }, labels = (p) => textMenu(p, on).map(x => x.label || '-');
  const usual = ['Undo', 'Redo', '-', 'Cut', 'Copy', 'Paste', '-', 'Select all'];
  assert.deepStrictEqual(labels({ isEditable: false, selectionText: ' ' }), []);
  assert.deepStrictEqual(labels({ isEditable: false, selectionText: 'born' }), ['Copy']);
  assert.deepStrictEqual(labels({ isEditable: true }), usual);
  assert.deepStrictEqual(labels({ isEditable: true, misspelledWord: 'zzq', dictionarySuggestions: [] }), ['No suggestions', '-', 'Add to dictionary', '-', ...usual]);
  const menu = textMenu({ isEditable: true, misspelledWord: 'Merriage', dictionarySuggestions: ['Marriage', 'A&B'], editFlags: { canPaste: true } }, on);
  assert.deepStrictEqual(menu.slice(0, 2).map(x => x.label), ['Marriage', 'A&&B']);
  menu[1].click(); menu.find(x => x.label === 'Add to dictionary').click();
  assert.deepStrictEqual(said, ['use A&B', 'learn Merriage']);
  assert.deepStrictEqual(menu.filter(x => x.enabled).map(x => x.label), ['Paste']);
});
