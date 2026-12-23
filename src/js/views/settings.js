/* views/settings.js — the Settings window (File > Settings, Ctrl+comma). What can be chosen is listed in js/settings.js.
 * Every change counts straight away. Only the primary individual is part of the tree; the rest belongs to this computer. */
(function (root) {
  'use strict';
  const FT = root.FT;
  const { h, clear, dialog, toast, confirm, pickPerson, nameText } = FT.UI;
  const { Prefs, Settings, Storage, Dates } = FT;

  const TABS = [['program', 'Program'], ['folders', 'Folders'], ['general', 'General'], ['display', 'Display']];
  // The settings on each tab, for "Restore defaults"
  const ON_TAB = {
    program: ['openLast', 'keepBackups', 'namesAtStart', 'typedDates'],
    general: ['startWith', 'startView', 'sideStart', 'capitals', 'nicknames', 'number', 'dateFormat'],
    display: ['sideList', 'textSize'],
  };
  const FOLDER_ROWS = [
    ['trees', 'Trees', 'Default (last tree\'s folder)', 'Default location for Open and Save as.'],
    ['backup', 'Second backup folder', 'Not set', 'Saves an extra backup here each time you save. Use another drive, a USB stick or a cloud folder such as OneDrive to protect your tree if this computer\'s disk fails.'],
    ['pictures', 'Pictures', 'Default (Pictures)', 'Default location when adding photos. Photos are still copied to the tree\'s media folder.'],
    ['exports', 'Exports', 'Default (last tree\'s folder)', 'Default location for exported files.'],
    ['reports', 'Reports and PDFs', 'Default (last tree\'s folder)', 'Default location for saved PDFs.'],
  ];

  let tab = 'program', redraw = null; // redraw: set while the window is open

  function open(app) {
    if (redraw) return;
    const tabs = h('div.set-tabs', { role: 'tablist', 'aria-label': 'Settings' }), panel = h('div.set-panel', { role: 'tabpanel', id: 'set-panel' });
    const again = () => { if (app.tree) app.render(); };

    // ---------- rows ----------
    let rows = 0;
    const row = (label, control, hint) => {
      const id = 'set-' + (++rows);
      const box = control.matches('input, select') ? control : null;
      if (box) { box.id = id; if (hint) box.setAttribute('aria-describedby', id + '-hint'); }
      return h('div.set-row', box ? h('label.set-label', { for: id }, label) : h('div.set-label', label), h('div.set-control', control), hint ? h('div.set-hint', { id: id + '-hint' }, hint) : null);
    };
    const set = async (key, value) => {
      const problem = await Prefs.set(key, value);
      again();
      if (problem) toast(problem, true);
    };
    const tick = (key, label, hint) => row(label, h('input', { type: 'checkbox', 'data-key': key, checked: Prefs.values[key], onchange: (e) => set(key, e.target.checked) }), hint);
    /** say(value): the words for one of the choices. ok(value): asks first, if a change needs it */
    const choice = (key, label, say, hint, ok) => {
      const now = Prefs.values[key], values = Settings.LIST[key].values;
      const all = values.includes(now) ? values : values.concat(now).sort((a, b) => a - b); // a zoom from before there were settings
      const box = h('select.f', { 'data-key': key, onchange: async () => {
        const v = all[box.selectedIndex];
        if (ok && !(await ok(v))) { box.selectedIndex = all.indexOf(Prefs.values[key]); return; }
        await set(key, v);
      } }, all.map(v => h('option', { selected: v === now }, typeof say === 'function' ? say(v) : say[v])));
      return row(label, box, hint);
    };

    // ---------- the tabs ----------
    const fewer = (n) => n >= Prefs.values.keepBackups || confirm('Keep fewer backups?', `The next time you save a tree, all but its ${n} most recent backups will be permanently deleted from both backup folders.`, 'Keep ' + n, true);
    const draw = {
      program: () => {
        const as = { dmy: Dates.display('5 OCT 1959') + ' (day first)', mdy: Dates.display('10 MAY 1959') + ' (month first)' };
        return [
          tick('openLast', 'Open last tree on startup', 'When off, FamilyTree opens to the list of recent files.'),
          choice('keepBackups', 'Backups to keep per tree', String, 'A backup is created each time you save. Once the limit is reached, the oldest is deleted.', fewer),
          choice('namesAtStart', 'Names sidebar on startup', { last: 'Same as last time', open: 'Open', closed: 'Closed' }),
          choice('typedDates', 'Interpret 5/10/1959 as', { ask: 'Ask each time', dmy: as.dmy, mdy: as.mdy, windows: 'Windows default: ' + as[Prefs.windowsDates] },
            'Applies to dates you type. Existing dates in your tree aren\'t changed.'),
        ];
      },
      folders: () => FOLDER_ROWS.map(([kind, label, usual, hint]) => {
        const f = Prefs.folders[kind];
        const change = async (fn, key) => {
          const r = await fn(kind);
          if (!r) return;
          Prefs.folders = r.folders;
          drawPanel();
          const b = panel.querySelector(`[data-folder="${kind}"] [data-do="${key}"]`);
          if (b) b.focus();
          if (r.problem) toast(r.problem, true);
        };
        const button = (key, text, fn) => h('button.btn.small', { type: 'button', 'data-do': key, disabled: !Storage.isNative, 'aria-label': text.replace('…', '') + ': ' + label, onclick: fn }, text);
        const r = row(label, h('div.set-folder', h('div.set-path' + (f ? '' : '.muted'), f ? f.path : usual),
          button('choose', 'Browse…', () => change(Storage.chooseFolder, 'choose')),
          f ? button('open', 'Open', async () => { const problem = await Storage.openFolder(kind); if (problem) toast(problem, true); }) : null,
          f ? button('clear', 'Clear', () => change(Storage.clearFolder, 'choose')) : null),
        [f && !f.found ? h('div.set-gone', kind === 'backup' ? 'Folder not found. Extra backups may not be saved.' : 'Folder not found. The default location will be used.') : null, hint]);
        r.dataset.folder = kind;
        return r;
      }),
      general: () => {
        const t = app.tree, home = t && t.person(t.meta.homePerson);
        const change = h('button.btn.small', { type: 'button', disabled: !t || !t.count, onclick: async () => {
          const r = await pickPerson(app, { title: 'Choose primary individual', allowNew: false });
          if (r && r.id && r.id !== t.meta.homePerson) { app.setHome(r.id); drawPanel(); }
          const b = panel.querySelector('.set-home button');
          if (b) b.focus();
        } }, 'Change…');
        return [
          row('Primary individual', h('div.set-home', home ? h('b', nameText(t, home)) : h('span.muted', t ? 'Not set' : 'Open a tree to change this'), ' ', change), 'Saved in the tree file.'),
          choice('startWith', 'Open trees to', { home: 'Primary individual', last: 'Last viewed person' }),
          choice('startView', 'Startup view', (v) => (v === 'last' ? 'Last used' : FT.Views[v].label)),
          choice('sideStart', 'Names sidebar tab on startup', { last: 'Last used', all: 'Everyone', recent: 'Recent', bookmarks: 'Bookmarks' }),
          tick('capitals', 'Show surnames in capitals', 'For example, HARTLEY or McDONALD. The Name List always uses capitals.'),
          choice('nicknames', 'Nicknames', { none: 'Don\'t show', brackets: 'John (Jack) Example', quotes: 'John “Jack” Example' }),
          choice('number', 'Show ID after names', { none: 'None', id: 'Person ID (e.g. I12)', refn: 'ID #', fsid: 'FamilySearch ID' }),
          choice('dateFormat', 'Date format', (v) => Dates.display('10 JAN 1959', v)),
          h('p.set-note', 'These settings only affect how names and dates are displayed, not what is saved or exported.'),
        ];
      },
      display: () => [
        choice('sideList', 'Names sidebar position', { right: 'Right', left: 'Left' }),
        choice('textSize', 'UI scale', (v) => v + '%', 'Also available as Zoom in the View menu.'),
      ],
    };

    const drawPanel = () => { clear(panel).append(...draw[tab]()); };
    const drawAll = () => {
      for (const b of tabs.children) { const on = b.dataset.tab === tab; b.setAttribute('aria-selected', String(on)); if (on) panel.setAttribute('aria-labelledby', b.id); }
      drawPanel();
      panel.scrollTop = 0;
    };
    tabs.append(...TABS.map(([key, label]) => h('button', { type: 'button', role: 'tab', id: 'set-tab-' + key, 'data-tab': key, 'aria-controls': 'set-panel', onclick: () => { tab = key; drawAll(); } }, label)));
    tabs.addEventListener('keydown', (e) => {
      const i = [...tabs.children].indexOf(e.target), n = tabs.children.length, to = { ArrowRight: (i + 1) % n, ArrowLeft: (i + n - 1) % n, Home: 0, End: n - 1 }[e.key];
      if (i >= 0 && to !== undefined) { e.preventDefault(); tabs.children[to].focus(); tabs.children[to].click(); }
    });

    const standard = async () => {
      const name = TABS.find(([k]) => k === tab)[1];
      const extra = tab === 'folders' ? '\n\nThis also turns off your second backup folder, if you have one. No files will be deleted.'
        : tab === 'general' ? '\n\nThe primary individual won\'t change.'
        : tab === 'program' && Prefs.values.keepBackups > Settings.LIST.keepBackups.std ? `\n\nThe next time you save a tree, all but its ${Settings.LIST.keepBackups.std} most recent backups will be permanently deleted.` : '';
      if (!(await confirm('Restore defaults?', `All settings on the ${name} tab will be reset to their defaults.${extra}`, 'Restore defaults'))) return;
      const problems = [];
      if (tab === 'folders') {
        for (const kind of Settings.FOLDERS) if (Prefs.folders[kind]) { const r = await Storage.clearFolder(kind); if (r) { Prefs.folders = r.folders; problems.push(r.problem); } }
      } else for (const key of ON_TAB[tab]) if (Prefs.values[key] !== Settings.LIST[key].std) problems.push(await Prefs.set(key, Settings.LIST[key].std));
      again();
      drawPanel();
      const problem = problems.find(Boolean);
      toast(problem || 'Defaults restored', !!problem);
    };

    const d = dialog({ title: 'Settings', onClose: () => { redraw = null; app.relayout(); },
      buttons: [{ label: 'Restore defaults…', left: true, action: standard }, { label: 'Done', primary: true }] });
    d.el.classList.add('set-dialog');
    d.body.append(tabs, panel);
    redraw = drawPanel;
    drawAll();
    tabs.querySelector('[aria-selected=true]').focus();
    // A drive may have been unplugged, or the text made larger, since the settings were last read
    Prefs.load().then(() => { if (redraw === drawPanel && !panel.contains(document.activeElement)) drawPanel(); }, (e) => console.error(e));
  }

  FT.SettingsWindow = { open, refresh: () => { if (redraw) redraw(); } };
})(window);
