/* spelling.js — the parts of spell check (main.js) that don't need a window, kept apart so they can be tested:
 * which languages to check in, and the menu shown when text is right-clicked.
 * The checking itself is done by the spell checker that comes with Windows, with the languages installed there.
 */
'use strict';

/** The languages to check in: a list, empty for none.
 * want: 'off', 'windows' (the person's Windows languages) or one language; usual: the Windows languages; available: those that can be checked. */
function spellLanguages(want, usual, available) {
  if (want === 'off') return [];
  const find = (lang) => {
    const base = lang.split('-')[0].toLowerCase(), same = (x) => x.toLowerCase() === lang.toLowerCase();
    const near = available.filter(x => x.toLowerCase().split('-')[0] === base);
    // "de-AT" has no list of its own: use "de". Most kinds of English are nearer to en-GB than to en-US.
    return available.find(same) || near.find(x => x.toLowerCase() === base) || near.find(x => x === 'en-GB') || near[0];
  };
  return [...new Set((want === 'windows' ? usual : [want]).map(find).filter(Boolean))];
}

/** The menu for right-clicked text, as Electron describes one. p: what was clicked (see webContents 'context-menu').
 * replace(word) and learn(word) are called for a suggestion and for "Add to dictionary". Empty if there is nothing to offer. */
function textMenu(p, { replace, learn }) {
  const can = p.editFlags || {}, line = { type: 'separator' };
  if (!p.isEditable) return p.selectionText && p.selectionText.trim() ? [{ role: 'copy', label: 'Copy' }] : [];
  const word = p.misspelledWord, found = (p.dictionarySuggestions || []).slice(0, 6);
  return [
    ...(word ? [
      ...(found.length ? found.map(s => ({ label: s.replace(/&/g, '&&'), click: () => replace(s) })) : [{ label: 'No suggestions', enabled: false }]),
      line, { label: 'Add to dictionary', click: () => learn(word) }, line] : []),
    { role: 'undo', label: 'Undo', enabled: !!can.canUndo }, { role: 'redo', label: 'Redo', enabled: !!can.canRedo }, line,
    { role: 'cut', label: 'Cut', enabled: !!can.canCut }, { role: 'copy', label: 'Copy', enabled: !!can.canCopy }, { role: 'paste', label: 'Paste', enabled: !!can.canPaste }, line,
    { role: 'selectAll', label: 'Select all' },
  ];
}

module.exports = { spellLanguages, textMenu };
