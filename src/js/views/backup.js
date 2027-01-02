/* views/backup.js — the windows for File > Back up, Restore from backup and Export.
 * The files themselves are written and read by main.js (see gedzip.js); what is left out of an export is in sharing.js. */
(function (root) {
  'use strict';
  const FT = root.FT;
  const { h, clear, dialog, toast, pickPerson, nameText, numberMark } = FT.UI;
  const { Storage, Sharing } = FT;

  const reason = (e) => e.message.replace(/^Error invoking remote method '\w+': (Error: )?/, '');
  const size = (n) => (n < 1e6 ? Math.max(1, Math.round(n / 1e3)) + ' KB' : n < 1e9 ? (n / 1e6).toFixed(n < 1e7 ? 1 : 0) + ' MB' : (n / 1e9).toFixed(1) + ' GB');
  const files = (n) => n.toLocaleString() + (n === 1 ? ' file' : ' files');
  const tick = (label, checked, more) => { const box = h('input', Object.assign({ type: 'checkbox', checked }, more)); return { box, row: h('label.rep-tick', box, ' ', label) }; };
  /** "14 files, 32 MB", and how many can't be found */
  const about = (info) => (!info ? '' : [info.count ? `${files(info.count)}, ${size(info.bytes)}.` : info.missing ? '' : 'There are no files to include.', info.missing ? `${files(info.missing)} not found.` : ''].filter(Boolean).join(' '));

  /** Do something that can take a while. From when it has started on the files, a window shows how far it is, with a Cancel button.
   * after: only if it takes longer than that many milliseconds */
  async function working(title, run, after) {
    let d = null, bar, text, ended = false, wait = null;
    Storage.onProgress(function show(done, total) {
      if (ended) return;
      if (after && !d) {
        if (wait) clearTimeout(wait.timer); else wait = { from: Date.now() };
        const left = after - (Date.now() - wait.from);
        if (left > 0) { wait.timer = setTimeout(() => show(done, total), left); return; }
      }
      if (!d) {
        bar = h('progress', { max: '100', style: { width: '100%' }, 'aria-label': title });
        text = h('p.muted', { style: { margin: '6px 0 0' } });
        d = dialog({ title, narrow: true, buttons: [{ label: 'Cancel', action: (close) => close() }], onClose: () => { if (!ended) Storage.cancelWork(); } });
        d.body.append(bar, text);
      }
      const part = total ? Math.min(100, Math.floor(done / total * 100)) : 100;
      bar.value = part;
      text.textContent = `${part}% of ${size(total)}`;
    });
    try { return await run(); } finally { ended = true; Storage.onProgress(null); if (d) d.close(); }
  }

  // ---------- back up ----------
  function backup(app) {
    const t = app.tree, text = FT.Gedcom7.exportGedcom7(t), stem = app.suggestedName().replace(/\.(ged|gedcom)$/i, '').replace(/ \(GEDCOM 7\)$/, '');
    const photos = tick('Include photos and files', !!app.viewState.backupPhotos), info = h('p.muted.exp-hint');
    const go = async (close) => {
      app.viewState.backupPhotos = photos.box.checked;
      app.saveViewState();
      close();
      try {
        const r = await working('Backing up…', () => Storage.saveBundle(stem, text, 'backup', photos.box.checked));
        if (r) toast('Backed up to ' + Storage.baseName(r.path) + (photos.box.checked ? ` (${files(r.files)}, ${size(r.bytes)})` : ''));
      } catch (e) { console.error('Could not back up:', e); toast('Could not back up: ' + reason(e), true); }
    };
    const d = dialog({ title: 'Back up tree', narrow: true, buttons: [{ label: 'Cancel' }, { label: 'Back up…', primary: true, action: go }] });
    d.body.append(h('p', { style: { margin: '0 0 12px' } }, 'Saves a copy of your tree, including unsaved changes. To use it, choose File > Restore from backup.'), photos.row, info);
    const say = (found) => { info.textContent = 'Saves the tree and its files together in one file (.gdz). Otherwise, only the tree is backed up. ' + about(found); };
    say(null);
    Storage.bundleInfo(text).then(say).catch(() => {});
    photos.box.focus();
  }

  /** file: a .gdz that was opened, or nothing to ask for one. Any form that was open is finished with before this. */
  async function restore(app, file) {
    try {
      const r = await working('Restoring…', () => Storage.restoreBundle(file || null));
      if (!r) return;
      if (!app.loadFile(r)) return;
      if (!r.missing.length) { toast('Restored to ' + r.path); return; }
      const one = r.missing.length === 1;
      FT.UI.notice('Some files are missing', `The tree was restored to:\n${r.path}\n\n${r.alone ? `This backup has only the tree, without photos and files. ${one ? 'This file' : 'These files'} can't be found from the new folder:\n` : `${one ? 'This file isn\'t' : 'These files aren\'t'} in the backup, or can't be opened by FamilyTree:\n`}` +
        r.missing.slice(0, 10).join('\n') + (r.missing.length > 10 ? `\nand ${r.missing.length - 10} more` : ''));
    } catch (e) { console.error('Could not restore:', e); toast('Could not restore: ' + reason(e), true); }
  }

  // ---------- export ----------
  const VERSIONS = [
    ['7', 'GEDCOM 7.0 (current standard)', 'For current programs and websites. This is the format FamilyTree saves in.'],
    ['551', 'GEDCOM 5.5.1 (older programs)', 'For programs that don\'t support GEDCOM 7. Details that GEDCOM 5.5.1 doesn\'t support are simplified.'],
    ['simple', 'GEDCOM 5.5.1, simplified', 'For best compatibility. Use this if names, photos or marriages are missing after importing the standard 5.5.1 file.'],
  ];
  const LIVING = [
    ['hide', 'Hide names and details', 'Living people are exported as "Living" with their surname, so families stay connected.'],
    ['names', 'Names only', 'Living people keep their name, sex and family links. Everything else is left out.'],
    ['full', 'Include all details', 'Living people are exported with everything you have recorded about them.'],
  ];
  const WHO_LIVES = ' People count as living if they have no death recorded and were born in the last ' + FT.MAX_AGE + ' years, have no dates, or have Living set to Yes.';

  /** The tree as chosen in the window. Living people are worked out from the whole tree, before anyone is left out. */
  function treeFor(app, o) {
    const t = o.living === 'full' ? app.tree : app.tree.privatizedCopy(undefined, o.living === 'names');
    return Sharing.withoutParts(Sharing.onlyPeople(t, o.people), o.parts);
  }

  function exportWindow(app) {
    const t = app.tree, kept = app.viewState.export || {}; // who is in it, living and private people start the same way every time, to be safe
    let pid = app.selected, people = null, seq = 0, submitter = !(kept.without || []).includes('submitter');
    const select = (id, list) => h('select.f', { id }, list.map(([v, l]) => h('option', { value: v }, l)));
    const version = select('exp-version', VERSIONS), who = select('exp-who', Sharing.PEOPLE.map(x => [x.key, x.label])), living = select('exp-living', LIVING);
    if (VERSIONS.some(x => x[0] === kept.version)) version.value = kept.version;
    const versionHint = h('p.muted.exp-hint'), livingHint = h('p.muted.exp-hint'), notesHint = h('p.muted.exp-hint'), person = h('div.rep-who'), count = h('p.muted.exp-hint', { role: 'status' });
    const parts = Object.fromEntries(Sharing.PARTS.map(x => [x.key, tick(x.label, !(kept.without || []).includes(x.key), { 'data-part': x.key })]));
    const priv = tick('Exclude everything marked private', true, { 'data-part': 'private', id: 'exp-private' }), marked = t.people().filter(p => p.private).length;
    const bundle = tick('Include copies of the files (.gdz)', !!kept.bundle, { 'data-part': 'bundle' }), bundleHint = h('p.muted.exp-hint.exp-under');
    bundle.row.classList.add('exp-under');

    const chosen = () => ({ version: version.value, living: living.value, people, excludePrivate: priv.box.checked, bundle: bundle.box.checked && !bundle.box.disabled,
      parts: Object.fromEntries(Object.entries(parts).map(([k, x]) => [k, x.box.checked && !x.box.disabled])) });
    const kind = () => Sharing.PEOPLE.find(x => x.key === who.value);
    const drawPerson = () => {
      const p = t.person(pid);
      clear(person).append(...(kind().about ? [h('div.rep-person', h('span', h('b', nameText(t, p)), numberMark(p), ' ', h('span.years', t.lifespan(p))),
        h('button.btn.small', { type: 'button', onclick: async () => {
          const r = await pickPerson(app, { title: 'Choose a person', allowNew: false });
          if (r && r.id) { pid = r.id; drawPerson(); }
          person.querySelector('button').focus();
        } }, 'Change…'))] : []));
      person.hidden = !kind().about;
      people = Sharing.peopleFor(t, who.value, pid, who.value === 'namelist' ? FT.Views.namelist.listed(app) : []);
      count.textContent = people.size ? `${people.size.toLocaleString()} of ${t.count.toLocaleString()} people` : who.value === 'bookmarks' ? 'No one is bookmarked.' : 'No people to export.';
      d.footer.querySelector('.primary').disabled = !people.size;
      draw();
    };
    const draw = () => {
      versionHint.textContent = VERSIONS.find(x => x[0] === version.value)[2];
      livingHint.textContent = LIVING.find(x => x[0] === living.value)[2] + (living.value === 'full' ? '' : WHO_LIVES);
      const inWords = [parts.notes.box.checked && 'Notes', parts.media.box.checked && 'captions'].filter(Boolean).join(' and ');
      notesHint.textContent = living.value === 'full' || !inWords ? '' : inWords[0].toUpperCase() + inWords.slice(1) + ' of other people may still mention someone living. Please check them before you share the file.';
      notesHint.hidden = !notesHint.textContent;
      // The submitter is often the person making the export, so they are never in one that hides living people
      parts.submitter.box.disabled = living.value !== 'full';
      parts.submitter.box.checked = submitter && !parts.submitter.box.disabled;
      parts.submitter.row.title = parts.submitter.box.disabled ? 'Left out when details of living people are hidden' : 'The name and address of whoever made the file';
      bundle.box.disabled = version.value !== '7' || !parts.media.box.checked;
      const n = ++seq;
      bundleHint.textContent = version.value !== '7' ? 'Only available for GEDCOM 7.0.' : bundle.box.disabled ? '' : 'Saves the tree and its files together. Otherwise, only links to them are exported.';
      if (chosen().bundle && people.size) setTimeout(() => { // after the window has shown the tick
        if (n !== seq) return;
        const o = chosen();
        Storage.bundleInfo(FT.Gedcom7.exportGedcom7(treeFor(app, o), { excludePrivate: o.excludePrivate })).then((x) => { if (n === seq && x) bundleHint.textContent = about(x); }).catch(() => {});
      }, 0);
    };

    const d = dialog({ title: 'Export', buttons: [{ label: 'Cancel' }, { label: 'Export…', primary: true, action: (close) => {
      const o = chosen();
      app.viewState.export = { version: o.version, without: Object.keys(parts).filter(k => !(k === 'submitter' ? submitter : parts[k].box.checked)), bundle: bundle.box.checked };
      app.saveViewState();
      close();
      write(app, o);
    } }] });
    d.el.classList.add('exp-dialog');
    const row = (label, box, ...more) => [h('label.rep-label', { for: box.id }, label), h('div', box, more)];
    d.body.append(h('div.exp-grid', row('People', who, person, count), row('Living people', living, livingHint, notesHint),
      h('div.rep-label', 'Private'), h('div', priv.row, h('p.muted.exp-hint.exp-under', marked ? (marked === 1 ? '1 person is' : marked.toLocaleString() + ' people are') + ' marked private.' : 'No one is marked private.')),
      row('GEDCOM version', version, versionHint), h('div.rep-label', 'Include'), h('div.exp-parts', { role: 'group', 'aria-label': 'Include' },
        parts.notes.row, parts.sources.row, parts.contact.row, parts.submitter.row, parts.media.row, bundle.row, bundleHint)));
    priv.row.title = 'Leaves out private people, families and events, the marriage details of private people, and sources used only for these. Check whether notes on other people mention anyone private.';
    parts.contact.row.title = 'Addresses, phone numbers, email addresses and websites of people. Addresses of repositories are always included with sources.';
    parts.submitter.box.addEventListener('change', () => { submitter = parts.submitter.box.checked; });
    who.addEventListener('change', drawPerson);
    for (const x of [version, living, bundle.box, priv.box, ...Object.values(parts).map(y => y.box)]) x.addEventListener('change', draw);
    drawPerson();
    who.focus();
  }

  /** Files that aren't with the tree may have nothing to do with it, so all of them are shown first. Resolves true to go on. */
  function askOutside(list) {
    return new Promise((resolve) => {
      const one = list.length === 1, d = dialog({ title: 'Export', onClose: (r) => resolve(!!r), buttons: [{ label: 'Cancel' }, { label: 'Continue', primary: true, action: (close) => close(true) }] });
      d.body.append(h('p', { style: { margin: '0 0 10px' } }, one ? '1 file isn\'t in the folder of this tree.' : list.length.toLocaleString() + ' files aren\'t in the folder of this tree.',
        ` If you continue, ${one ? 'it' : 'they'} will be included in the export. Please check that you want to share ${one ? 'it' : 'them'}.`),
        h('ul.exp-outside', { tabindex: '0', 'aria-label': 'Files' }, list.map(x => h('li', x))));
      d.footer.querySelector('.btn').focus();
    });
  }

  async function write(app, o) {
    const stem = app.suggestedName().replace(/\.(ged|gedcom)$/i, '').replace(/ \(GEDCOM 7\)$/, '');
    try {
      // Full paths let other programs find the photos, but they often have the name of whoever uses this computer.
      // (To put the files themselves in a .gdz, main.js needs their paths: it gives them new ones in there)
      const hide = o.living !== 'full', whole = treeFor(app, o), src = hide && !o.bundle ? Sharing.shortPaths(whole) : whole, name = stem + (o.version === '7' ? ' (export)' : o.version === 'simple' ? ' (GEDCOM 5.5.1 simplified)' : ' (GEDCOM 5.5.1)') + '.ged';
      const text = o.version === '7' ? FT.Gedcom7.exportGedcom7(src, { excludePrivate: o.excludePrivate })
        : FT.Gedcom.exportGedcom(src, { excludePrivate: o.excludePrivate, simplified: o.version === 'simple', filename: name,
          baseDir: !hide && /[\\/]/.test(app.path || app.origin || '') ? (app.path || app.origin).replace(/[\\/][^\\/]*$/, '') : '' });
      if (o.bundle) {
        const { outside } = await Storage.bundleInfo(text);
        if (outside.length && !(await askOutside(outside))) return;
      }
      const res = o.bundle ? await working('Exporting…', () => Storage.saveBundle(stem + ' (export)', text, 'export', true)) : await Storage.exportText(name, text, 'ged');
      if (res) toast('Exported ' + Storage.baseName(res.path));
    } catch (e) { console.error('Could not export:', e); toast('Could not export: ' + reason(e), true); }
  }

  FT.Backup = { backup, restore, exportWindow, working };
})(window);
