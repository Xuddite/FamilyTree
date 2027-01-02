/* views/notebox.js — notes with bold, italics and lists: showing one, and the box for typing one (see js/richtext.js). */
(function (root) {
  'use strict';
  const FT = root.FT;
  const { h } = FT.UI;
  const R = FT.RichText;

  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const linesOf = (tree, text, of) => tree.noteLines(text, of) || R.fromText(text);

  /** A note to show in an element of class notes-text: its text, with any formatting. of: the ID of the person, family or source it is on */
  function noteText(tree, text, of) {
    const lines = tree.noteLines(text, of);
    if (!lines) return [text];
    const out = [], run = (r) => R.FORMATS.reduceRight((x, k) => (r[k] ? h(k, x) : x), r.t);
    let list = null;
    lines.forEach((l, i) => {
      if (l.list) {
        if (!list || lines[i - 1].list !== l.list) out.push(list = h(l.list));
        list.append(h('li', l.runs.map(run)));
        return;
      }
      if (i && !lines[i - 1].list) out.push('\n');
      list = null;
      out.push(...l.runs.map(run));
      if (!l.runs.length && lines[i + 1].list) out.push('\n'); // an empty line just before a list would not show
    });
    return out;
  }
  /** The same, as an element. It remembers its plain text, which Search tree looks for. */
  function note(tree, text, of, cls, ...more) { return h('div.notes-text' + (cls || ''), { 'data-text': text }, noteText(tree, text, of), ...more); }

  const BUTTONS = [['bold', 'B', 'Bold (Ctrl+B)', 'b'], ['italic', 'I', 'Italic (Ctrl+I)', 'i'], ['insertUnorderedList', '•', 'Bulleted list (Ctrl+Shift+8)', 'ul'], ['insertOrderedList', '1.', 'Numbered list (Ctrl+Shift+7)', 'ol']];

  /**
   * A box for typing a note. text: what it has now (its formatting is looked up in the tree); opts: { of, placeholder, label, rows, oninput, typed, lines, was }
   * of: the ID of the person, family or source it is on.
   * lines: its formatting, if it is several notes put together. typed: what was typed in an earlier box, from typed(), to go on with.
   * was: the notes it is made from, if that isn't just `text`: what is known about them (language, sources) goes on with the new text.
   * text(): as plain text; formats(): what to give Tree.setNoteFormats, empty if nothing was changed; set(text): put another note in it.
   */
  function noteBox(tree, text, opts) {
    let was = text || '', first = opts.lines ? R.tidy(opts.lines) : linesOf(tree, was, opts.of), now = opts.typed || first;
    const area = h('div.note-area', { contenteditable: 'true', role: 'textbox', 'aria-multiline': 'true', 'aria-label': opts.label || opts.placeholder || 'Note', 'data-placeholder': opts.placeholder || '', spellcheck: 'true',
      style: { minHeight: ((opts.rows || 3) * 1.4 + 0.8) + 'em' } });
    const buttons = BUTTONS.map(([cmd, label, title, tag]) => h('button.note-btn.' + tag, { type: 'button', title, 'aria-label': title.replace(/ \(.*/, ''), 'aria-pressed': 'false', tabindex: '-1', 'data-cmd': cmd,
      onmousedown: (e) => e.preventDefault(), // the cursor stays in the note
      onclick: () => run(cmd) }, label));
    const wipe = h('button.note-btn.note-x', { type: 'button', title: 'Clear', 'aria-label': 'Clear', tabindex: '-1', onmousedown: (e) => e.preventDefault(), onclick: () => {
      area.focus();
      getSelection().selectAllChildren(area);
      command('delete'); // (Ctrl+Z brings it back)
      if (area.querySelector('li')) command('delete'); // the last item of a list takes another
      read(); state();
    } }, '×');
    const el = h('div.note-box', h('div.note-tools', { role: 'toolbar', 'aria-label': 'Formatting' }, buttons, wipe), area);
    const show = () => { area.innerHTML = R.toEditor(now); blank(); }; // (made by richtext.js: only its own few tags, and text)
    const blank = () => { wipe.hidden = area.classList.toggle('blank', !area.textContent && !area.querySelector('li')); };
    const read = () => { now = R.fromHtml(area.innerHTML, true); blank(); if (opts.oninput) opts.oninput(); };
    /** Which buttons are pressed in, where the cursor is */
    const state = () => { const here = area.contains(document.activeElement) || area === document.activeElement; for (const b of buttons) b.setAttribute('aria-pressed', String(here && document.queryCommandState(b.dataset.cmd))); };
    const command = (cmd, value) => {
      document.execCommand('styleWithCSS', false, false);
      document.execCommand('defaultParagraphSeparator', false, 'div');
      document.execCommand(cmd, false, value);
    };
    const run = (cmd) => { if (document.activeElement !== area) area.focus(); command(cmd); read(); state(); };

    area.addEventListener('input', read);
    area.addEventListener('focus', () => { document.execCommand('defaultParagraphSeparator', false, 'div'); state(); });
    area.addEventListener('blur', state);
    for (const ev of ['keyup', 'mouseup']) area.addEventListener(ev, state);
    area.addEventListener('keydown', (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const cmd = e.shiftKey ? { Digit7: 'insertOrderedList', Digit8: 'insertUnorderedList' }[e.code] : { b: 'bold', i: 'italic' }[e.key.toLowerCase()];
      if (cmd) { e.preventDefault(); e.stopPropagation(); run(cmd); } // (outside a note, Ctrl+B is for the Names sidebar)
      else if (e.key.toLowerCase() === 'u') e.preventDefault();
    });
    // Shift+Enter in a list starts a new item, as Enter does: an item is one line
    area.addEventListener('beforeinput', (e) => {
      if (e.inputType !== 'insertLineBreak' || !['insertUnorderedList', 'insertOrderedList'].some(c => document.queryCommandState(c))) return;
      e.preventDefault();
      command('insertParagraph');
      read();
    });
    // Only the text, bold, italics and lists of what is pasted or dropped are kept
    const insert = (data) => {
      const html = data.getData('text/html'), plain = data.getData('text/plain'), lines = html ? R.fromHtml(html) : R.fromText(plain);
      if (!lines.length) return;
      const made = R.toEditor(lines);
      command('insertHTML', lines.length === 1 && !lines[0].list ? made.slice(5, -6) : made); // one line goes in the middle of a line: without its <div>
      read();
    };
    area.addEventListener('paste', (e) => { e.preventDefault(); insert(e.clipboardData); });
    area.addEventListener('drop', (e) => {
      if (!e.dataTransfer.types.includes('text/plain')) return; // a file: see app.js
      e.preventDefault();
      const at = document.caretRangeFromPoint(e.clientX, e.clientY);
      if (at) { area.focus(); const s = getSelection(); s.removeAllRanges(); s.addRange(at); }
      insert(e.dataTransfer);
    });
    show();

    const changed = () => !same(now, first);
    return { el, area, focus: () => area.focus(),
      text: () => (changed() ? R.toText(now) : was), // (exactly as it was: what else is known about it goes by its words)
      formats: () => (changed() && now.length ? { [R.toText(now)]: { html: R.isPlain(now) ? '' : R.toHtml(now), was: opts.was || was } } : {}),
      typed: () => now, changed,
      set: (other) => { now = linesOf(tree, other || '', opts.of); show(); } };
  }

  Object.assign(FT.V, { noteText, note, noteBox });
})(window);
