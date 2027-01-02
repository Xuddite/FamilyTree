/* views/tidy.js — keeping the tree tidy: merging two records of one person, finding people who may be in the tree
 * twice, and places: correcting their spelling, and where they are (see placemap.js). */
(function (root) {
  'use strict';
  const FT = root.FT;
  const { h, clear, dialog, toast, act, fold, nameText, numberMark, SEX_MARK } = FT.UI;
  const { Merge, Match } = FT;
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's');
  const who = (t, id) => { const p = t.person(id); return [h('span.sexmark.' + p.sex, SEX_MARK[p.sex] || '·'), ' ', nameText(t, p), numberMark(p, true), ' ', h('span.years', [t.lifespan(p), id].filter(Boolean).join(' · '))]; };

  // ---------------- merging two people ----------------
  /** What there is to see about both, side by side. Names are as they are in the tree, whatever the settings say, so differences show.
   * [{ label, a, b, keys }]. a, b: lists of text; keys: the questions about it. */
  function sideBySide(t, ids, questions) {
    const people = ids.map(id => t.person(id)), rows = [], placed = new Set(), about = new Map(questions.map(q => [q.key, q]));
    const add = (label, get, key) => {
      const q = about.get(key), [a, b] = people.map(p => [].concat(get(p)).filter(Boolean));
      if (q) placed.add(key);
      if (q || a.length || b.length) rows.push({ label, a, b, q });
    };
    const events = (type) => (p) => t.events(p, type).map(Merge.eventText);
    add('Name', p => t.displayName(p), 'name');
    add('Other names', p => p.names.filter(n => n !== t.primaryName(p)).map(FT.formatName).concat(p.nicks));
    add('Sex', p => ({ M: 'Male', F: 'Female', X: 'Intersex / other' }[p.sex]), 'sex');
    add('Title', p => p.title, 'title');
    const once = ['BIRT', 'CHR', 'BAPM', 'DEAT', 'BURI', 'CREM'];
    for (const type of once) add(FT.eventLabel({ type }), events(type), type);
    add('Living', p => p.living && 'Yes');
    for (const q of questions) if (q.key.includes(':') === false && !placed.has(q.key) && FT.EVENT_LABELS[q.key]) add(q.label, events(q.key), q.key);
    add('Other events', p => p.events.filter(e => !once.includes(e.type) && !about.has(e.type)).map(e => FT.eventLabel(e) + ': ' + Merge.eventText(e)));
    add('Marital status', p => p.neverMarried && 'Never married', 'neverMarried');
    const parents = questions.some(q => q.key === 'parents' || q.label === 'Parents');
    if (!parents) add('Parents', p => t.parentFamilies(p.id).map(pf => [pf.father, pf.mother].filter(Boolean).map(x => t.displayName(x)).join(' & ') || 'unknown'));
    for (const q of questions) if (q.key === 'parents' || q.label === 'Parents' || q.key.startsWith('pedi:')) { placed.add(q.key); rows.push({ label: q.label, a: [q.a], b: [q.b], q }); }
    add('Spouses and children', p => t.spouseFamilies(p.id).map(sf => (sf.spouse ? t.displayName(sf.spouse) : 'unknown spouse') + (sf.family.children.length ? ': ' + t.children(sf.fam).map(c => t.primaryName(c).given || t.displayName(c)).join(', ') : '')));
    for (const q of questions) if (q.key.includes(':') && !placed.has(q.key)) { placed.add(q.key); rows.push({ label: q.label, a: [q.a], b: [q.b], q }); }
    add('Description', p => p.description, 'description');
    add('Notes', p => p.notes);
    add('Sources', p => { const n = t.citations(p.id).length; return n ? 'used ' + (n === 1 ? 'once' : n + ' times') : ''; });
    add('Photos and files', p => FT.MediaFiles.count(t.photos(p)));
    add('ID #', p => p.refn);
    add('FamilySearch', p => p.fsid);
    add('Private', p => p.private && 'Yes');
    add('Tags', p => (p.tags || []).join(', '));
    return rows;
  }

  /** Compare two people and make them one. drop: the other person, or null to choose. done(id): after merging. */
  function mergeForm(app, keep, drop, done) {
    const t = app.tree;
    let choices = {}, result = null;
    const area = h('div');

    // ---- choosing who
    const find = h('input.f', { type: 'search', placeholder: 'Search by name, year or ID…', style: { width: '100%' } });
    const list = h('div.picker-list');
    let matches = null;
    const drawList = () => {
      matches = matches || Match.matchesFor(t, keep);
      const typed = find.value.trim(), like = new Map(matches.map(m => [m.id, m]));
      const ids = typed ? FT.UI.findPeople(t, typed, 100).map(p => p.id).filter(id => id !== keep) : matches.slice(0, 20).map(m => m.id);
      clear(list).append(...ids.map(id => h('div.item', act(() => choose(id)), h('span', who(t, id)), h('span.sub', like.has(id) ? like.get(id).reasons.join(', ') : ''))));
      if (!ids.length) list.appendChild(h('div.item.muted', typed ? 'No matches.' : 'No likely duplicates found. Search for a person instead.'));
    };
    find.addEventListener('input', drawList);

    // ---- comparing
    const draw = () => {
      if (!drop) {
        clear(area).append(h('div.src-row', h('span.lab', 'Keep'), h('div.src-chosen', h('span', who(t, keep)))), h('div.src-row', h('span.lab', 'Choose the duplicate person. The closest matches are listed first.'), find, list));
        drawList();
        return;
      }
      result = Merge.preview(t, keep, drop, choices);
      const at = document.activeElement && area.contains(document.activeElement) ? document.activeElement.dataset.at : null;
      const picked = (q) => (q.options.some(o => o.value === choices[q.key]) ? choices[q.key] : q.pick);
      const option = (q, o, body) => h('label.src-option', h('input', { type: 'radio', name: 'merge-' + q.key, checked: picked(q) === o.value, 'data-at': q.key + '=' + o.value, onchange: () => { choices[q.key] = o.value; draw(); } }), h('span', body));
      const lines = (list) => list.map(x => h('div.merge-line', x));
      const cell = (r, side) => {
        const o = r.q && r.q.options.find(x => x.side === side), text = r.q ? [r.q[side]] : r[side];
        return h('td', o ? option(r.q, o, lines(text)) : text.length ? lines(text) : h('span.muted', '—'));
      };
      const row = (r) => h('tr' + (r.q ? '.ask' : ''), { 'data-key': r.q ? r.q.key : null }, h('th', r.label), cell(r, 'a'), cell(r, 'b'),
        h('td', r.q ? [r.q.options.filter(o => o.side === 'both').map(o => option(r.q, o, o.text)), r.q.note ? h('div.muted', r.q.note) : null]
          : h('span.muted', r.a.length && r.b.length ? (r.a.join('\n') === r.b.join('\n') ? 'same' : 'both kept') : 'kept')));
      const rows = result.problem && !result.questions.length ? [] : sideBySide(t, [keep, drop], result.questions), n = result.questions.length;
      clear(area).append(
        result.problem ? h('div.warnlist', { style: { margin: '0 0 10px' } }, result.problem)
          : h('p.merge-say', n ? [h('b', plural(n, 'difference') + ' found.'), ' Choose which to keep in the highlighted rows. All other details from both people are kept.'] : 'There are no conflicting details. Everything from both people will be kept.'),
        h('table.grid.merge', h('thead', h('tr', h('th', ''), h('th', h('div.muted', 'Keep'), who(t, keep)), h('th', h('div.muted', 'Merge and remove'), who(t, drop)),
          h('th', h('button.btn.small', { type: 'button', title: 'Keep the other person and their ID instead', 'data-at': 'swap', onclick: () => { [keep, drop] = [drop, keep]; choices = {}; matches = null; draw(); } }, '⇄ Swap'), ' ',
            h('button.btn.small', { type: 'button', onclick: () => { drop = null; choices = {}; draw(); find.focus(); } }, 'Someone else…')))),
        h('tbody', rows.map(row))));
      const again = at && [...area.querySelectorAll('[data-at]')].find(x => x.dataset.at === at);
      if (again) again.focus({ preventScroll: true });
    };
    const choose = (id) => { drop = id; choices = {}; draw(); d.el.focus(); };
    draw();
    const d = FT.Sources.formDialog(app, {
      title: 'Merge two people', what: 'this merge', okLabel: 'Merge', focus: drop ? null : find, body: [area],
      read: () => Object.assign({}, choices),
      save: () => {
        if (!drop) { toast('Choose the duplicate person', true); find.focus(); return false; }
        if (result.problem) { toast(result.problem, true); return false; }
        app.mergePeople(keep, drop, choices);
        if (done) done(keep); else toast('People merged — Ctrl+Z to undo');
      },
    });
    d.el.classList.add('merge-dialog');
  }

  // ---------------- people who may be in the tree twice ----------------
  /* Pairs marked as two different people are remembered on this computer, by the people's unique IDs. They aren't put in the
   * tree: GEDCOM has no standard place for it. */
  const DIFFERENT = 'ft.notDuplicates';
  function different() { try { const x = JSON.parse(localStorage.getItem(DIFFERENT) || '[]'); return new Set(Array.isArray(x) ? x : []); } catch (e) { return new Set(); } }
  function setDifferent(key, on) {
    const set = different();
    if (on) set.add(key); else set.delete(key);
    try { localStorage.setItem(DIFFERENT, JSON.stringify([...set].slice(-5000))); } catch (e) { toast('This could not be saved on your computer', true); }
  }

  /** A line saying what was just done, with a way to undo it while the window is open (Ctrl+Z only works on the tree itself). */
  function doneLine(t, text, redraw) {
    const steps = t.undoStack.length;
    return () => (text && t.undoStack.length === steps ? h('div.tidy-done', h('span', text), h('button.btn.small', { type: 'button', onclick: () => { t.undo(); redraw(); } }, 'Undo')) : null);
  }

  function duplicatesDialog(app) {
    const t = app.tree, area = h('div');
    let showAll = false, last = () => null, all = [], from = -1; // from: the state of the tree they were looked for in
    const draw = () => {
      if (from !== t.edits) { all = Match.duplicates(t); from = t.edits; }
      const marked = different(), open = all.filter(d => !marked.has(d.key)), shown = showAll ? all : open, hidden = all.length - open.length;
      const top = d.body.scrollTop;
      clear(area).append(...[last(),
        h('p.muted', { style: { marginTop: 0 } }, open.length ? `${plural(open.length, 'possible duplicate')} found, most likely first. Nothing is merged until you review and confirm it.` : 'No duplicates found.'),
        ...shown.slice(0, 200).map(x => h('div.dup' + (marked.has(x.key) ? '.off' : ''), { 'data-pair': x.a + ' ' + x.b },
          h('div.dup-who', h('div', who(t, x.a)), h('div', who(t, x.b)), h('div.muted', h('b', x.level), ': ' + x.reasons.join(', '))),
          h('div.dup-do', h('button.btn.primary.small', { type: 'button', onclick: () => mergeForm(app, x.a, x.b, (id) => { last = doneLine(t, 'Merged: ' + nameText(t, id) + '.', draw); draw(); }) }, 'Compare…'),
            marked.has(x.key) ? h('button.btn.small', { type: 'button', onclick: () => { setDifferent(x.key, false); draw(); } }, 'Restore')
              : h('button.btn.small', { type: 'button', title: 'Don\'t suggest this pair again', onclick: () => { setDifferent(x.key, true); draw(); } }, 'Not a duplicate')))),
        shown.length > 200 ? h('p.muted', `Showing the first 200 of ${shown.length}.`) : null,
        hidden || showAll ? h('label', h('input', { type: 'checkbox', checked: showAll, onchange: (e) => { showAll = e.target.checked; draw(); } }), ` Show ${hidden} marked as not a duplicate`) : null].filter(Boolean));
      d.body.scrollTop = top;
    };
    const d = dialog({ title: 'Possible duplicates', buttons: [{ label: 'Close', primary: true }] });
    d.el.classList.add('dup-dialog');
    d.body.append(area);
    draw();
  }

  /** Before a new person is added: those already in the tree who may be the same one (from Match.matchesForNew).
   * answer is called with { add: true }, { id } to use one of them instead, or null to go back to the form.
   * linked: IDs of those who can't be chosen, because they are in that family already. relative: the person is added to a family. */
  function newPersonDialog(app, matches, { linked, relative, answer }) {
    const t = app.tree, shown = matches.slice(0, 5);
    const d = dialog({ title: matches.length > 1 ? 'Possible duplicates' : 'Possible duplicate', onClose: (r) => answer(r || null),
      // (no main button: it would have the focus, and holding Ctrl+Enter in the form would press it)
      buttons: [{ label: 'Keep editing' }, { label: 'Add anyway', action: (close) => close({ add: true }) }] });
    d.el.classList.add('dup-dialog');
    d.body.append(h('p.muted', { style: { marginTop: 0 } }, 'This person may already be in your tree. If you choose someone below, the details you typed won\'t be saved.'),
      ...shown.map(x => h('div.dup', { 'data-id': x.id },
        h('div.dup-who', h('div', who(t, x.id)), h('div.muted', h('b', x.level), ': ' + x.reasons.join(', '))),
        h('div.dup-do', linked.includes(x.id) ? h('span.muted', 'Already in this family')
          : h('button.btn.small', { type: 'button', onclick: () => d.close({ id: x.id }) }, relative ? 'Use this person' : 'Go to this person')))),
      ...matches.length > shown.length ? [h('p.muted', `Showing the first ${shown.length} of ${matches.length}.`)] : []);
    return d;
  }

  // ---------------- places ----------------
  /* Which places the list shows, by how sure their position is. A position that is saved has been confirmed: until then it is only what was found. */
  const SHOW = { all: 'All places', unsaved: 'Not saved', exact: 'Not saved: exact match', check: 'Not saved: needs checking', part: 'Not saved: town or area only', none: 'Not saved: not found', differs: 'Partly saved or different positions', saved: 'Saved' };
  const SORT = { name: 'Name', area: 'Country and county', position: 'Position', used: 'Most used' };
  const GROUP = { exact: 'exact', choose: 'check', check: 'check', in: 'part', near: 'part', area: 'part', none: 'none', partly: 'differs', differs: 'differs', saved: 'saved' };
  const listing = { show: 'all', sort: 'name' }; // as it was left, until the program is closed

  function placesDialog(app, start) {
    const t = app.tree;
    if (start) listing.show = 'all'; // it has to be in the list
    let place = start || null, last = () => null, usage, alike, saved, shown = [], open = true;
    const find = h('input.f', { type: 'search', placeholder: 'Search places…' });
    const only = h('input', { type: 'checkbox' }), onlyText = h('span'), choice = (label, names, key) => h('select', { 'aria-label': label, onchange: (e) => { listing[key] = e.target.value; drawList(); } }, Object.entries(names).map(([k, text]) => h('option', { value: k }, text))), show = choice('Show', SHOW, 'show'), sort = choice('Sort by', SORT, 'sort'), wrong = h('input', { type: 'checkbox' }), wrongText = h('span'), wrongRow = h('label', { hidden: true }, wrong, wrongText), body = h('tbody'), side = h('div.src-detail');

    const did = h('div.place-did', { 'aria-live': 'polite' });
    const { status, found, lookUp } = FT.PlaceMap, groupOf = (p) => GROUP[status(p, saved.get(p)).key] || '', isSaved = (p) => groupOf(p) === 'saved', fits = (p) => listing.show === 'all' || (listing.show === 'unsaved' ? !isSaved(p) : groupOf(p) === listing.show);
    const savePositions = (list) => {
      const n = t.setPlacePositions(list), p = list[0][1];
      last = doneLine(t, list.length > 1 ? `Saved the position of ${plural(list.length, 'place')} (${plural(n, 'event')}).` : `${p ? 'Saved' : 'Removed'} the position of "${list[0][0]}" (${plural(n, 'event')}).`, refresh);
      refresh();
    };
    /** The next place in the list that isn't saved yet, after the one shown and then from the top */
    const nextUnsaved = () => { const i = shown.indexOf(place); return shown.slice(i + 1).concat(shown.slice(0, Math.max(0, i))).find(p => !isSaved(p)); };
    const panel = FT.PlaceMap.panel({
      save: (p, at) => savePositions([[p, at]]),
      saveNext: (p, at) => {
        place = nextUnsaved() || p;
        const ended = place === p;
        savePositions([[p, at]]);
        toRow();
        if (ended) toast('Every place in this list has a saved position'); else panel.focus();
      },
    });
    const step = (by) => { const p = shown[shown.indexOf(place) + by]; if (!p) return; choose(p); toRow(); };
    const choose = (p) => { place = p; for (const r of body.children) r.classList.toggle('sel', r.dataset.place === p); drawSide(); };
    const toRow = () => { const row = body.querySelector('tr.sel'); if (row) row.scrollIntoView({ block: 'nearest' }); };
    // Those the list is certain about can be saved together
    const exact = () => [...usage.keys()].filter(p => !saved.get(p).at.length && found(p) && found(p).sure === 'exact').map(p => [p, { lat: found(p).at.lat, lon: found(p).at.lon }]);
    const allButton = h('button.btn', { type: 'button', title: 'Saves them without checking each one. You can undo it.', onclick: () => { const list = exact(); if (list.length) savePositions(list); } }), progress = h('span.muted'), bar = h('progress', { 'aria-hidden': 'true' }), count = h('span');
    /** What is known about where each place is, in the list */
    const mark = () => {
      for (const r of body.children) if (r.dataset.place) { const s = status(r.dataset.place, saved.get(r.dataset.place)); r.children[1].textContent = s.text; r.children[1].classList.toggle('saved', !!s.done); }
      const left = [...usage.keys()].filter(p => found(p) === undefined).length, n = exact().length;
      progress.textContent = left ? `Looking up places… ${usage.size - left} of ${usage.size}` : '';
      allButton.textContent = `Save all exact matches (${n})`; allButton.disabled = !n || !!left;
      const groups = [...usage.keys()].map(groupOf), many = { all: groups.length, unsaved: groups.filter(g => g !== 'saved').length };
      for (const g of groups) many[g] = (many[g] || 0) + 1;
      for (const o of show.options) { o.textContent = `${SHOW[o.value]} (${many[o.value] || 0})`; o.hidden = !many[o.value] && !['all', 'unsaved', 'saved', listing.show].includes(o.value); }
      bar.max = Math.max(1, groups.length); bar.value = many.saved || 0;
      count.textContent = `${many.saved || 0} of ${plural(groups.length, 'place')} saved`;
    };
    // The county check, if it is on in the settings: place => what it says. An event's date counts only if no event there is later.
    let county = new Map(), countyFor = -1;
    const checkCounties = async () => {
      if (!FT.Prefs.values.countyCheck || countyFor === t.edits) return;
      countyFor = t.edits;
      const edits = t.edits, last = new Map(), all = [...usage.keys()], out = new Map();
      for (const id of [...t.personIds(), ...t.familyIds()]) for (const e of t.owner(id).events) if (e.place) last.set(e.place, Math.max(last.get(e.place) || 0, FT.Dates.year(e.date) || 0));
      for (let i = 0; i < all.length; i += 20) {
        const some = all.slice(i, i + 20), says = await FT.PlaceBox.check(app, some.map(p => [p, last.get(p) || 0]));
        if (!open || t.edits !== edits) return;
        some.forEach((p, j) => { if (says[j]) out.set(p, says[j]); });
      }
      county = out;
      wrongRow.hidden = !out.size && !wrong.checked;
      wrongText.textContent = ` Only show places with a county to check (${out.size})`;
      if (wrong.checked) drawList();
      else { for (const r of body.children) markCounty(r); if (sayCounty) sayCounty(); }
    };
    let sayCounty = null;
    const markCounty = (r) => { const on = county.has(r.dataset.place), pill = r.querySelector('.county'); if (on && !pill) r.children[0].append(h('span.tagpill.county', 'check county')); else if (!on && pill) pill.remove(); };
    const lookUpAll = () => lookUp([...usage.keys()], () => { if (open) { if (listing.show === 'all' && listing.sort !== 'position') mark(); else drawList(true); } return open; }).catch(e => { console.error(e); progress.textContent = 'The place list could not be opened.'; });

    const refresh = () => { usage = t.placeUsage(); saved = t.placePositions(); alike = Match.alikePlaces([...usage.keys()]); if (!usage.has(place)) place = null; drawList(); lookUpAll(); checkCounties().catch(e => console.error(e)); };
    const parts = (p) => p.split(',').map(x => x.trim()).reverse().join(', '); // the country first, then the county
    const RANK = ['check', 'differs', 'part', 'none', 'exact', '', 'saved']; // those that need the most attention first
    const ORDER = { name: () => 0, area: (a, b) => parts(a).localeCompare(parts(b)), position: (a, b) => RANK.indexOf(groupOf(a)) - RANK.indexOf(groupOf(b)), used: (a, b) => usage.get(b) - usage.get(a) };
    /** stay: what is shown beside it stays as it is, with anything typed there, if it is still about the same place */
    const drawList = (stay) => {
      const words = fold(find.value).split(/\s+/).filter(Boolean);
      const list = [...usage.keys()].filter(p => (!only.checked || alike.has(p)) && fits(p) && (!wrong.checked || county.has(p)) && words.every(w => fold(p).includes(w))).sort((a, b) => ORDER[listing.sort](a, b) || a.localeCompare(b)), was = place;
      onlyText.textContent = ` Only show similar places (${alike.size})`;
      if (!list.includes(place)) place = list[Math.min(Math.max(0, shown.indexOf(place)), list.length - 1)] || null; // the one after it, if it is no longer in the list
      shown = list;
      clear(body).append(...list.map(p => h('tr' + (p === place ? '.sel' : ''), { ...act(() => choose(p)), role: 'row', 'data-place': p },
        h('td', p, alike.has(p) ? h('span.tagpill', 'similar') : null), h('td.muted'), h('td', { style: { textAlign: 'right' } }, String(usage.get(p))))));
      if (!list.length) body.appendChild(h('tr', h('td.muted', { colspan: '3' }, !usage.size ? 'No places in this tree yet.' : listing.show === 'unsaved' && !only.checked && !wrong.checked && !words.length ? 'All places have a saved position.' : only.checked && listing.show === 'all' && !words.length ? 'No similar places found.' : 'No matches.')));
      for (const r of body.children) if (r.dataset.place) markCounty(r);
      show.value = listing.show; sort.value = listing.sort;
      mark();
      if (stay !== true || place !== was) drawSide();
    };
    const drawSide = () => {
      clear(side);
      const line = last();
      clear(did).append(line || '');
      if (!place) return;
      const box = h('input.f', { type: 'text', value: place, 'aria-label': 'Rename to' }), hint = h('div.muted.tidy-hint');
      const also = (alike.get(place) || []).map(p => ({ p, box: h('input', { type: 'checkbox', onchange: () => update() }) }));
      const from = () => [place, ...also.filter(x => x.box.checked).map(x => x.p)].filter(p => p !== box.value.trim());
      const btn = h('button.btn.primary', { type: 'button', onclick: () => change() }, 'Rename everywhere');
      const update = () => {
        const to = box.value.trim(), list = from(), n = list.reduce((sum, p) => sum + usage.get(p), 0);
        btn.disabled = !to || !list.length;
        hint.textContent = btn.disabled ? 'Edit the name above, or select similar places below to rename them to match.'
          : `This will update ${plural(n, 'event')}.` + (usage.has(to) && to !== place ? ` ${plural(usage.get(to), 'event')} already ${usage.get(to) === 1 ? 'uses' : 'use'} this name, so the places will be merged.` : '');
      };
      const change = () => {
        const to = box.value.trim(), list = from();
        if (!to || !list.length) return;
        const n = t.renamePlaces(list, to);
        last = doneLine(t, `Updated ${plural(n, 'event')} to "${to}".`, refresh);
        place = to;
        // Look at the corrected place, even if it no longer fits what was searched for
        if (!words(find.value).every(w => fold(to).includes(w))) find.value = '';
        refresh();
        const row = body.querySelector('tr.sel');
        if (row) row.scrollIntoView({ block: 'nearest' });
      };
      const words = (s) => fold(s).split(/\s+/).filter(Boolean);
      box.addEventListener('input', update);
      FT.PlaceBox.suggest(box, app);
      const says = h('div.place-county');
      sayCounty = () => {
        const x = county.get(place);
        clear(says);
        if (x) says.append(FT.PlaceBox.words(x), ...x.use.map(p => h('div.tidy-alike', h('span', p), h('button.btn.small', { type: 'button', title: 'Copy this name to the box above', onclick: () => { box.value = p; update(); box.focus(); } }, 'Use this name'))));
      };
      sayCounty();
      box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.ctrlKey) { e.preventDefault(); change(); } });
      const at = t.placeEvents(place), link = (id) => { const a = FT.UI.personLink(app, id, { view: 'individual', years: false }); a.addEventListener('click', () => d.close(), true); return a; };
      const i = shown.indexOf(place), arrow = (by, text, title) => h('button.btn.small', { type: 'button', title, 'aria-label': title, disabled: !shown[i + by], onclick: () => { step(by); const b = side.querySelector('.place-nav')?.children[by < 0 ? 0 : 2]; if (b) (b.disabled ? side.querySelector('.place-nav .btn:not(:disabled)') : b)?.focus(); } }, text);
      const rename = [h('h4.tidy-head', 'Name'), h('div.src-row', h('span.lab', 'Rename to'), h('div.place-rename', box, btn)), hint, says,
        also.length ? h('div.src-row', h('span.lab', 'Similar places. Select any that are the same place to rename them too.'), also.map(x => h('div.tidy-alike', h('label', x.box, ' ', x.p, h('span.muted', ' · ' + plural(usage.get(x.p), 'event'))),
          h('button.btn.small', { type: 'button', title: 'Copy this name to the box above', onclick: () => { box.value = x.p; x.box.checked = false; update(); box.focus(); } }, 'Use this name')))) : null];
      const naming = only.checked || wrong.checked; // when looking for names to correct, that comes first
      side.append(...[h('div.place-top', h('h3', place), h('div.place-nav', arrow(-1, '‹', 'Previous place'), h('span.muted', `${i + 1} of ${shown.length}`), arrow(1, '›', 'Next place'))),
        ...(naming ? rename : []),
        panel.el,
        h('h4.tidy-head', 'Used for (' + at.length + ')'),
        ...at.slice(0, 100).map(({ owner, event }) => {
          const f = t.family(owner), ids = f ? [f.husband, f.wife].filter(Boolean) : [owner], date = FT.V.dateText(event);
          return h('div.rel', ids.length ? ids.map((id, i) => [i ? ' & ' : '', link(id)]) : 'A family', h('span.muted', ' · ' + FT.eventLabel(event) + (date ? ', ' + date : '')));
        }),
        at.length > 100 ? h('div.muted', `and ${at.length - 100} more`) : null,
        ...(naming ? [] : rename)].filter(Boolean));
      update();
      panel.show(place, saved.get(place));
    };
    find.addEventListener('input', () => drawList());
    only.addEventListener('change', () => drawList());
    wrong.addEventListener('change', () => drawList());
    const d = dialog({ title: 'Places', buttons: [{ label: 'Close' }], onClose: () => { open = false; } });
    d.el.classList.add('places-dialog');
    d.body.append(h('div.src-cols', h('div.src-listing', find, h('div.place-pick', h('label', 'Show ', show), h('label', 'Sort by ', sort)), h('label', only, onlyText), wrongRow, h('div.nl-wrap', h('table.grid', h('thead', h('tr', h('th', 'Place'), h('th', 'Position'), h('th', { style: { textAlign: 'right' } }, 'Used'))), body)), did, h('div.place-all', allButton, progress, h('div.place-count', bar, count))), side));
    refresh();
    const at = start && body.querySelector('tr.sel');
    if (at) at.scrollIntoView({ block: 'center' });
    setTimeout(() => find.focus(), 0);
  }

  FT.Tidy = { different, mergeForm, duplicatesDialog, newPersonDialog, placesDialog };
})(window);
