/* views/individual.js — everything about one person on one page, editable in place. */
(function (root) {
  'use strict';
  const FT = root.FT;
  const { h, personLink, nameText, numberMark, otherName } = FT.UI;
  const Dates = FT.Dates;

  /** Make the edit form shown on this page. It stays open, and keeps its typing, until it's saved or discarded. */
  function openForm(app, pid, sec) {
    const t = app.tree, form = FT.PersonEditor.buildForm(app, t.person(pid));
    const original = JSON.stringify(form.getFields());
    /** Back to the page, with the keyboard on the button that opened the form */
    const back = () => {
      app.render();
      const button = app.el.main.querySelector(`[data-edit="${sec || ''}"]`);
      if (button && document.activeElement === document.body) button.focus();
    };
    const close = () => { app.removeForm(entry); back(); };
    const entry = {
      inline: true, pid, what: nameText(t, pid),
      changed: () => JSON.stringify(form.getFields()) !== original,
      save: () => { if (FT.unansweredDate(form.el)) return; app.removeForm(entry); if (entry.changed()) t.updatePerson(pid, form.getFields()); back(); },
      discard: close,
      focus: (sec) => {
        const s = sec && form.el.querySelector('[data-sec="' + sec + '"]');
        if (!s) { form.focus(); return; }
        s.scrollIntoView({ block: 'start' });
        const f = s.querySelector('input, textarea, select:not([disabled])');
        if (f) f.focus({ preventScroll: true });
      },
    };
    entry.el = h('div.panel', form.el,
      h('div', { style: { display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '10px' } },
        h('button.btn', { onclick: async () => { if (await FT.PersonEditor.okToDiscard(entry)) close(); } }, 'Cancel'),
        h('button.btn.primary', { onclick: () => entry.save() }, 'Save changes')));
    app.addForm(entry);
  }

  function render(app, el) {
    const t = app.tree;
    const pid = app.current;
    const p = t.person(pid);
    const inline = app.inlineForm(), editing = !!inline && inline.pid === pid;
    // Every panel with editable details has the same small Edit button; it opens the
    // edit form at that panel's section (the big Edit at the top opens it from the start).
    const startEdit = (sec) => { openForm(app, pid, sec); app.render(); app.inlineForm().focus(sec); };
    const editBtn = (sec, label) => h('button.btn.small', { 'data-edit': sec, onclick: () => startEdit(sec) }, label || 'Edit');

    // Notes that only say where something was found are better as a source
    const noteToSource = (from) => h('button.src-mark.none', { title: 'Move this note to a source', onclick: () => FT.Sources.moveNote(app, pid, from) }, 'move to source');

    const n = t.primaryName(p);
    const first = (s) => Array.from((s || '').trim())[0] || '';
    const initials = (n.surnameFirst ? first(n.surname) + first(n.given) : first(n.given) + first(n.surname) || '?').toUpperCase() || '?';
    const main = t.mainPhoto(p);
    el.appendChild(h('div.ind-head',
      main ? h('button.avatar-photo', { title: 'Click to view the main photo', onclick: () => app.viewPhoto(pid, main.id) }, FT.V.photoImg(app, main.rec, 'avatar-img'))
        : h('div.avatar.' + p.sex, initials),
      h('div', h('h1', nameText(t, p), numberMark(p, true), t.meta.homePerson === pid ? h('span.home-star', { title: 'Primary individual' }, ' ★') : null,
        p.private ? h('span.tagpill', 'private') : null),
      h('div.muted', [{ M: 'Male', F: 'Female', X: 'Intersex / other' }[p.sex] || 'Sex unknown', t.lifespan(p), 'ID ' + pid].filter(Boolean).join(' · '),
        (p.nicks || []).length ? ' · known as ' + p.nicks.map(x => '“' + x + '”').join(', ') : ''),
        relLine(app, pid),
        FT.Alerts.of(t, pid).map(x => h('div.rel-line.alert-line', '⚠\uFE0E ' + x.text))),
      h('div.tools', { style: { marginLeft: 'auto' } },
        editing ? null : h('button.btn.primary', { 'data-edit': '', onclick: () => startEdit(null) }, 'Edit'),
        h('button.btn', { title: 'More actions', onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); FT.UI.personMenu(app, pid, r.left, r.bottom + 4); } }, '⋯'))));

    if (editing) {
      el.appendChild(inline.el); // the same form each time the page is redrawn, with what's been typed
      return;
    }

    const left = h('div'), right = h('div');
    el.appendChild(h('div.ind-cols', left, right));

    // ---- Events, in date order, with age at each
    const b = t.birth(p);
    const evs = FT.V.lifeEvents(t, pid);
    left.appendChild(h('div.panel', h('h3', 'Events', editBtn('events')),
      evs.length ? h('table.grid', { style: { border: 0 } }, h('tbody', evs.map(({ e, fam, ref }) => h('tr',
        h('td', { style: { fontWeight: 500 } }, FT.eventLabel(e), e.private || (fam && fam.family.private) ? [' ', h('span.tagpill', 'private')] : null),
        h('td', h('span' + (Dates.display(e.date).length > 12 ? '' : '.short-date'), Dates.display(e.date) || h('span.muted', '—')), e.datePhrase ? h('div.muted', { title: 'Original date text' }, '“' + e.datePhrase + '”') : null),
        h('td', e.value && e.value !== 'Y' ? h('div', e.value) : null, e.place ? h('div', e.place) : null,
          FT.happened(e) ? null : h('div.muted', { title: 'The imported file doesn\'t confirm that this event happened. Add a date or place to confirm it.' }, 'Not confirmed'),
          e.cause ? h('div', h('span.muted', 'Cause: '), e.cause) : null,
          fam ? h('div.muted', 'with ', personLink(app, fam.spouse, { years: false, blank: 'unknown spouse' })) : null,
          e.note ? FT.V.note(t, e.note, ref.owner, '.muted', ' ', noteToSource({ ref })) : null),
        h('td.muted', { style: { whiteSpace: 'nowrap' } }, b && e !== b && e.type !== 'BIRT' ? FT.V.ageText(b.date, e.date) : ''),
        h('td', { style: { whiteSpace: 'nowrap', textAlign: 'right' } }, FT.Sources.mark(app, pid, ref)))))) : h('div.muted', 'No events recorded.')));

    // ---- Other names
    const others = p.names.filter(x => x !== n);
    if (others.length || (p.nicks || []).length) {
      left.appendChild(h('div.panel.other-names', h('h3', 'Other names', editBtn('names')),
        (p.nicks || []).length ? h('div.rel', h('span.lbl', p.nicks.length > 1 ? 'Nicknames' : 'Nickname'), p.nicks.join(', ')) : null,
        others.map(o => h('div.rel', h('span.lbl', FT.NAME_TYPES[o.type] || o.type), otherName(o)))));
    }

    // ---- Less important details
    if (p.description || p.neverMarried || p.title) {
      left.appendChild(h('div.panel', h('h3', 'More details', editBtn('more')),
        p.title ? h('div.rel', h('span.lbl', 'Title'), p.title) : null,
        p.neverMarried ? h('div.rel', h('span.lbl', 'Marital status'), 'Never married') : null,
        p.description ? h('div.rel', h('span.lbl', 'Description'), h('span.notes-text', p.description)) : null));
    }

    // ---- Photos and files
    const photos = t.photos(p);
    left.appendChild(h('div.panel', h('h3', 'Photos and files' + (photos.length ? ' (' + photos.length + ')' : ''), h('button.btn.small', { onclick: () => app.addPhotos(pid) }, '+ Add')),
      photos.length ? h('div.photo-grid', photos.map((ph) => h('button.photo-tile', { title: (ph.rec.title || FT.MediaFiles.name(ph.rec.file)) + (ph.id === (main || {}).id ? ' (main photo)' : ''), onclick: () => app.viewPhoto(pid, ph.id) },
        FT.V.photoImg(app, ph.rec, 'thumb'),
        h('div.photo-cap', ph.id === (main || {}).id ? h('span.tagpill', { style: { marginLeft: 0 } }, 'main') : null, ' ', ph.rec.title || '')))) : h('div.muted', 'No photos or files yet.')));

    // ---- Notes
    left.appendChild(h('div.panel', h('h3', 'Notes', editBtn('notes', p.notes.length ? 'Edit' : 'Add')),
      p.notes.length ? p.notes.map((x, i) => FT.V.note(t, x, pid, '.one-note', ' ', noteToSource({ note: i }))) : h('div.muted', 'No notes.')));

    // ---- Sources
    left.appendChild(FT.Sources.panel(app, pid));

    // ---- Parents
    const pfs = t.parentSets(pid);
    right.appendChild(h('div.panel', h('h3', 'Parents', h('button.btn.small', { onclick: () => app.addParents(pid) }, pfs.some(pf => pf.father && pf.mother) ? '+ Add other parents' : '+ Add parents')),
      pfs.length ? pfs.map((pf, i) => h('div', { style: { marginBottom: '6px' } },
        pfs.length > 1 ? h('div.muted', (i === 0 ? 'Main parents' : 'Other parents'), FT.V.pediLabel(pf.pedi) ? ' (' + FT.V.pediLabel(pf.pedi) + ')' : '') : null,
        h('div.rel', h('span.lbl', pf.father ? t.parentLabel(pf.father) : 'Father'), personLink(app, pf.father, { blank: 'unknown' })),
        h('div.rel', h('span.lbl', pf.mother ? t.parentLabel(pf.mother) : 'Mother'), personLink(app, pf.mother, { blank: 'unknown' })),
        pf.added.map(a => h('div.rel', h('span.lbl', FT.V.addedParentLabel(app, a)), personLink(app, a.parent))),
        pfs.length === 1 && FT.V.pediLabel(pf.pedi) ? h('div.muted', 'Relationship: ' + FT.V.pediLabel(pf.pedi)) : null)) : h('div.muted', 'Not recorded.')));

    // ---- Siblings
    const sibs = t.siblingList(pid);
    const sibTip = (x) => x.kind === 'half' ? 'Shares one parent: ' + nameText(t, x.via)
      : (x.kind === 'step' ? 'Step-sibling' : 'Foster sibling') + (x.via ? ': no parent in common, linked through ' + nameText(t, x.via) : ': no parent in common');
    right.appendChild(h('div.panel', h('h3', 'Brothers and sisters (' + sibs.length + ')'),
      sibs.length ? sibs.map(x => h('div.rel', personLink(app, x.person),
        x.kind !== 'full' ? h('span.tagpill', { title: sibTip(x) }, x.kind) : null))
        : h('div.muted', 'None recorded.')));

    // ---- Spouses and children
    const sfs = t.spouseFamilies(pid);
    // This person's own child is listed once, under the birth or adoptive family. A later partner who is the
    // child's step-parent is named beside the child, instead of listing the child again as a "step" child.
    const childRow = (c, fid) => {
      if (t.addedParents(c.id, pid).some(a => a.fam === fid)) return null;
      return h('div.rel', { style: { paddingLeft: '1.2em' } }, '• ', personLink(app, c), FT.V.childTags(app, c, fid, [pid]));
    };
    right.appendChild(h('div.panel', h('h3', 'Spouses and children', h('button.btn.small', { onclick: () => app.addSpouse(pid) }, '+ Add spouse')),
      sfs.length ? sfs.map(sf => h('div', { style: { marginBottom: '10px' } },
        h('div.rel', h('span.lbl', sf.family.notMarried ? 'Partner' : !sf.spouse && sf.family.children.length && !t.event(sf.family, 'MARR') ? 'Other parent' : 'Spouse'), personLink(app, sf.spouse, { blank: 'unknown' }),
          sf.family.notMarried ? h('span.tagpill', 'not married') : null),
        t.children(sf.fam).map(c => childRow(c, sf.fam)),
        h('div', { style: { paddingLeft: '1.2em', marginTop: '3px' } },
          h('button.btn.small', { onclick: () => app.addChildToFamily(sf.fam, pid) }, '+ Add child'), ' ',
          h('button.btn.small', { onclick: () => app.editFamily(sf.fam) }, 'Edit family…')))) : h('div.muted', 'None recorded.')));

    // ---- Record details
    right.appendChild(h('div.panel', h('h3', 'Record'),
      h('div.rel', h('span.lbl', 'ID'), pid),
      p.refn ? h('div.rel', h('span.lbl', 'ID #'), p.refn) : null,
      p.fsid ? h('div.rel', h('span.lbl', 'FamilySearch'), p.fsid) : null,
      p.tags && p.tags.length ? h('div.rel', h('span.lbl', 'Tags'), p.tags.map(x => h('span.tagpill', { style: { marginLeft: 0, marginRight: '4px' } }, x))) : null,
      p.changed ? h('div.rel', h('span.lbl', 'Changed'), /T00:00:00Z?$/.test(p.changed) ? new Date(p.changed.slice(0, 10) + 'T12:00').toLocaleDateString() : new Date(p.changed).toLocaleString()) : null,
      p.uid ? h('div.rel.muted', { style: { fontSize: '.85em', wordBreak: 'break-all' } }, 'UID ' + p.uid) : null,
      p.extra && p.extra.length ? h('details', { style: { marginTop: '6px' } }, h('summary.muted', 'Other imported data (' + p.extra.length + ' lines)'),
        h('pre', { style: { fontSize: '.8em', whiteSpace: 'pre-wrap' } }, p.extra.join('\n'))) : null));
  }

  /** "Relationship to ★ Thomas Hartley: step second cousin": click for the full explanation. */
  function relLine(app, pid) {
    const t = app.tree, home = t.meta.homePerson;
    if (!home || home === pid || !t.person(home)) return null;
    const r = t.relationship(home, pid);
    const go = (e) => { e.preventDefault(); const st = app.viewState.relationship || (app.viewState.relationship = {}); delete st.other; app.saveViewState(); app.go(pid, 'relationship'); };
    if (r.kind === 'none') return h('div.rel-line.muted', h('a', { href: '#', onclick: go, title: 'How are they related?' }, 'No relationship found to ★ ' + nameText(t, home)));
    return h('div.rel-line', h('a', { href: '#', onclick: go, title: 'How are they related? Click for the details' },
      'Relationship to ★ ', nameText(t, home), ': ', h('b', r.term)),
      r.blood ? null : h('span.tagpill.warn', 'not related by blood'));
  }

  FT.Views.individual = { label: 'Individual', icon: '👤', render };
})(window);
