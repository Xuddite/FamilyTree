/* views/family.js — the family group: a couple, their parents, their marriage and their children. */
(function (root) {
  'use strict';
  const FT = root.FT;
  const { h, personLink } = FT.UI;
  const Dates = FT.Dates;

  function render(app, el) {
    const t = app.tree;
    const pid = app.current;
    const p = t.person(pid);
    const fams = t.spouseFamilies(pid);
    let fid = app.famChoice[pid];
    if (!fams.some(sf => sf.fam === fid)) fid = fams[0] ? fams[0].fam : null;
    const fam = t.family(fid);
    // If we step across to the spouse, keep showing this same marriage rather than their first one.
    if (fam) for (const sid of [fam.husband, fam.wife]) if (sid && sid !== pid && !app.famChoice[sid]) app.famChoice[sid] = fid;

    el.appendChild(h('div.view-head', h('h1', 'Family of ', t.displayName(p)),
      h('div.tools',
        h('button.btn', { onclick: () => app.addSpouse(pid) }, '+ Spouse'),
        h('button.btn', { onclick: () => fam ? app.addChildToFamily(fid) : app.addChildTo(pid) }, '+ Child'),
        h('button.btn', { onclick: () => app.addParents(pid) }, '+ Parents'))));

    if (fams.length > 1) {
      el.appendChild(h('div.spouse-tabs', h('span.muted', 'Spouses:'),
        fams.map((sf, i) => h('button.btn.small' + (sf.fam === fid ? '.on' : ''), {
          onclick: () => { app.famChoice[pid] = sf.fam; app.render(); },
        }, (i + 1) + '. ', sf.spouse ? t.displayName(sf.spouse) : sf.family.children.length && !t.event(sf.family, 'MARR') ? 'Unknown other parent' : 'Unknown spouse'))));
    }

    // The couple: left and right slots. Either can be anyone; labels follow each person's sex.
    let left, right;
    if (fam) { left = t.person(fam.husband); right = t.person(fam.wife); }
    else if (p.sex === 'F') { right = p; } else { left = p; }

    el.appendChild(h('div.fam-grid',
      card(app, left, fam, 'husband', pid),
      card(app, right, fam, 'wife', pid)));

    // Marriage
    if (fam) {
      const marr = t.events(fam, 'MARR');
      const others = fam.events.filter(e => e.type !== 'MARR');
      el.appendChild(h('div.marriage-bar',
        marr.length ? marr.map(m => h('span', h('span.lbl', FT.eventLabel(m) + ' '), FT.V.eventText(m)))
          : fam.notMarried ? h('span', h('span.lbl', 'Not married'))
          : h('span.muted', 'No marriage details'),
        others.map(e => h('span' + (e.type === 'DIV' ? '.div' : ''), h('span.lbl', FT.eventLabel(e) + ' '), FT.V.eventText(e))),
        h('span', { style: { marginLeft: 'auto' } }, h('button.btn.small', { onclick: () => app.editFamily(fid) }, 'Edit family…'))));
      // Notes on the family and on its events, shown in full rather than hidden in a tooltip
      const evNotes = fam.events.filter(e => e.note).map(e => ({ label: FT.eventLabel(e), text: e.note }));
      if (fam.notes.length || evNotes.length) {
        el.appendChild(h('div.fam-notes',
          fam.notes.map(x => h('div.notes-text', x)),
          evNotes.map(x => h('div.notes-text', h('span.lbl', x.label + ' note: '), x.text))));
      }
    }

    // Children
    const kids = fam ? t.children(fid) : [];
    const head = h('div.view-head', { style: { marginTop: '18px', marginBottom: '8px' } }, h('h1', { style: { fontSize: '1.15em' } }, 'Children ', h('span.muted', '(' + kids.length + ')')),
      h('div.tools',
        fam && kids.length > 1 ? h('button.btn.small', { onclick: () => t.sortChildrenByBirth(fid), title: 'Put the children in order of birth' }, 'Sort by birth') : null,
        h('button.btn.small', { onclick: () => fam ? app.addChildToFamily(fid) : app.addChildTo(pid) }, '+ Add child')));
    el.appendChild(head);
    if (!kids.length) { el.appendChild(h('div.muted', { style: { padding: '6px 2px' } }, 'No children recorded.')); return; }

    const rows = kids.map((c, i) => {
      const b = t.birth(c), d = t.death(c);
      const sp = t.spouseFamilies(c.id);
      const grand = sp.reduce((n, sf) => n + sf.family.children.length, 0);
      // A family record with no spouse, or a couple marked not married, isn't a marriage
      const wed = sp.filter(sf => !sf.family.notMarried && (sf.spouse || t.event(sf.family, 'MARR'))).length;
      const famText = [wed ? (wed === 1 ? 'married' : 'married ×' + wed) : sp.some(sf => sf.spouse) ? 'partner' : '', grand ? grand + ' child' + (grand > 1 ? 'ren' : '') : ''];
      return h('tr', { ondblclick: () => app.go(c.id) },
        h('td.num', String(i + 1)),
        h('td', personLink(app, c, { years: false }), FT.V.childTags(app, c, fid, [fam.husband, fam.wife].filter(Boolean))),
        h('td', b ? FT.V.eventText(b) : h('span.muted', '—')),
        h('td', d ? FT.V.eventText(d) : ''),
        h('td.mark', famText.filter(Boolean).join(' · ')),
        h('td', { style: { whiteSpace: 'nowrap', textAlign: 'right' } },
          h('button.iconbtn', { title: 'Move up', disabled: i === 0, onclick: () => t.moveChild(fid, c.id, -1) }, '▲'),
          h('button.iconbtn', { title: 'Move down', disabled: i === kids.length - 1, onclick: () => t.moveChild(fid, c.id, 1) }, '▼')));
    });
    el.appendChild(h('table.grid', h('thead', h('tr', h('th', '#'), h('th', 'Name'), h('th', 'Birth'), h('th', 'Death'), h('th', 'Family'), h('th', ''))), h('tbody', rows)));
  }

  function card(app, person, fam, role, currentId) {
    const t = app.tree;
    if (!person) {
      const roleLabel = 'Spouse';
      return h('div.card.empty',
        h('div', 'No ' + roleLabel.toLowerCase() + ' recorded'),
        h('div', { style: { marginTop: '8px' } }, fam
          ? h('button.btn.small', { onclick: async () => {
            const r = await app.getPerson('Add ' + roleLabel.toLowerCase(), { sex: t.emptySlotSex(fam, role) }, [fam.husband, fam.wife].filter(Boolean));
            if (!r || r.skip) return;
            t.change('Add ' + roleLabel.toLowerCase(), () => t.setSpouse(fam.id, role, r.id || t.addPerson(r.fields)));
          } }, '+ Add ' + roleLabel.toLowerCase())
          : h('button.btn.small', { onclick: () => app.addSpouse(currentId) }, '+ Add spouse')));
    }
    const sets = t.parentSets(person.id), pf = sets[0];
    const isCur = person.id === currentId;
    // Only worth pointing at the other spouse when switching would show something different.
    // Someone married twice to the same person has no "other" spouse.
    const here = fam && (fam.husband === person.id ? fam.wife : fam.husband);
    const otherMarriages = isCur ? 0 : new Set(t.spouseFamilies(person.id).filter(sf => sf.spouse && sf.spouse.id !== here && !sf.family.notMarried).map(sf => sf.spouse.id)).size;
    const pedi = pf ? FT.V.pediLabel(pf.pedi) : '';
    const missing = pf && (!pf.father ? 'husband' : !pf.mother ? 'wife' : null);
    const photo = t.mainPhoto(person);
    return h('div.card.sex-' + person.sex + (isCur ? '.current' : ''), { ondblclick: (e) => { if (!e.target.closest('a,button')) app.editPerson(person.id); } },
      photo ? h('button.card-photo', { title: 'Main photo: click to see it', onclick: () => app.viewPhoto(person.id, photo.id) }, FT.V.photoImg(app, photo.rec, 'avatar-img')) : null,
      h('div.role', t.spouseLabel(person), isCur ? h('span.cur-badge', 'Selected') : null),
      !isCur && otherMarriages ? h('div.switch-hint', 'Also married to ' + otherMarriages + ' other' + (otherMarriages > 1 ? 's' : '') + ' — click name to see') : null,
      h('div.name', personLink(app, person, { years: false, sex: false })),
      h('div.years', [t.lifespan(person), person.id].filter(Boolean).join(' · ')),
      FT.V.vitalTable(app, person, true),
      h('div.parents',
        pf ? [
          h('div', h('span.muted', (pf.father ? t.parentLabel(pf.father) : 'Father') + ': '), personLink(app, pf.father, { blank: 'unknown' }), pedi ? h('span.tagpill', pedi) : null),
          h('div', h('span.muted', (pf.mother ? t.parentLabel(pf.mother) : 'Mother') + ': '), personLink(app, pf.mother, { blank: 'unknown' })),
          missing ? h('button.btn.small', { onclick: () => app.addParent(person.id, missing) }, '+ Add ' + t.parentLabel({ sex: t.emptySlotSex(pf.family, missing) }).toLowerCase()) : null,
          pf.added.map(a => h('div', h('span.muted', FT.V.addedParentLabel(app, a) + ': '), personLink(app, a.parent))),
          sets.length > 1 ? h('div.muted', '+ ' + (sets.length - 1) + ' other set(s) of parents (see Individual)') : null,
        ] : h('div.muted', 'Parents not recorded ', h('button.btn.small', { onclick: () => app.addParents(person.id) }, '+ Add parents'))),
      h('div.card-tools',
        h('button.btn.small', { onclick: () => app.editPerson(person.id) }, 'Edit…'),
        h('button.btn.small', { title: 'More actions', onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); FT.UI.personMenu(app, person.id, r.left, r.bottom + 4); } }, '⋯')));
  }

  FT.Views.family = { label: 'Family', icon: '👪', render };
})(window);
