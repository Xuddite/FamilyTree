/* views/changes.js — the window that lists what will change in the file when the tree is saved.
 * What the changes are is worked out in js/changes.js. */
(function (root) {
  'use strict';
  const FT = root.FT;
  const { h, dialog, personLink, nameText } = FT.UI;

  const HOW = { deleted: 'Deleted', changed: 'Changed', added: 'Added' };
  const KIND = { person: 'Person', family: 'Family', source: 'Source', repository: 'Repository', media: 'Photo or file', tree: '' };
  const MOST = 200;

  /** asking: opened from the question about saving, which comes back afterwards. Then there is nothing to do here but look.
   * Resolves once it is closed. */
  function open(app, asking) {
    return new Promise((resolve) => {
      const t = app.tree, list = FT.Changes.unsaved(t, nameText);
      const d = dialog({ title: 'Review changes', onClose: () => resolve(),
        buttons: asking ? [{ label: 'Back', primary: true }]
          : [{ label: 'Close', primary: !t.dirty }, t.dirty ? { label: 'Save', primary: true, action: (close) => { close(); app.command('save'); } } : null].filter(Boolean) });
      d.el.classList.add('change-dialog');
      const title = (x) => {
        if (asking || x.kind !== 'person' || x.how === 'deleted') return h('b', x.name);
        const a = personLink(app, x.id, { view: 'individual', alert: false, sex: false, star: false });
        a.addEventListener('click', (e) => { if (e.target.closest('a')) d.close(); }, true);
        return h('b', a);
      };
      const cell = (text) => h('td', text || h('span.muted', '—'));
      const row = (x) => h('div.change', { 'data-change': x.how },
        h('div.change-head', title(x), h('span.muted', [KIND[x.kind], x.kind === 'person' ? x.id : ''].filter(Boolean).map(s => ' · ' + s).join(''))),
        x.lines.length ? h('table.grid', h('thead', h('tr', h('th', 'Detail'), h('th', 'Before'), h('th', 'After'))),
          h('tbody', x.lines.map(l => h('tr', h('th', l.label), cell(l.was), cell(l.now))))) : null);

      d.body.append(h('div.muted', !app.path ? 'This tree hasn\'t been saved to a file yet.' : 'These changes haven\'t been saved to ' + FT.Storage.baseName(app.path) + ' yet.'));
      if (!list.length) { d.body.firstChild.textContent = 'No changes to review.'; return; }
      const shown = list.slice(0, MOST);
      for (const how of Object.keys(HOW)) {
        const some = shown.filter(x => x.how === how);
        if (some.length) d.body.append(h('h4', `${HOW[how]} (${list.filter(x => x.how === how).length})`), ...some.map(row));
      }
      if (list.length > MOST) d.body.append(h('p.muted', `Showing the first ${MOST} of ${list.length}.`));
    });
  }

  FT.ChangeList = { open };
})(window);
