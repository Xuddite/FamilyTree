/* views/family.js — one person with their parents, spouses and children.
 * Click anyone to highlight them and see their details at the top; nothing else moves. Double-click someone to make
 * the screen about them. */
(function (root) {
  'use strict';
  const FT = root.FT;
  const { h, clear, nameText, numberMark, SEX_MARK } = FT.UI;

  function render(app, el) {
    const t = app.tree;
    const pid = app.current;
    const p = t.person(pid);
    const fams = t.spouseFamilies(pid);
    let fid = app.famChoice[pid];
    if (!fams.some(sf => sf.fam === fid)) fid = fams[0] ? fams[0].fam : null;

    const info = h('div.fam-info');
    const main = h('div.fam-top');
    const wives = h('div.fam-spouses');
    const kids = h('div.fam-kids');
    el.append(info, main, wives, kids);

    /** Highlight someone. Only the details at the top change, so a second click still lands on the same person. */
    const select = (id) => {
      app.highlight = id === pid ? null : { on: pid, id };
      showSelected();
      app.renderStatus();
      FT.Sidebar.drawSummary();
    };
    const showSelected = () => {
      for (const x of el.querySelectorAll('[data-pid]')) {
        const on = x.dataset.pid === app.selected;
        x.classList.toggle('sel', on);
        x.setAttribute('aria-selected', String(on));
      }
      clear(info).appendChild(details(app, t.person(app.selected), pid));
    };
    const show = (id) => {
      if (id === pid) app.editPerson(id); // already the one shown
      else app.go(id);
    };
    /** Attributes for anything that stands for a person */
    const pick = (x) => ({
      'data-pid': x.id, 'data-focus-key': 'fam-' + x.id, tabindex: '0', role: 'option',
      title: x.id === pid ? 'Click for details · double-click to edit' : 'Click for details · double-click to show their family',
      onclick: (e) => { if (!e.target.closest('button')) select(x.id); },
      ondblclick: (e) => { if (!e.target.closest('button')) show(x.id); },
      onkeydown: (e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === ' ') { e.preventDefault(); select(x.id); }
        else if (e.key === 'Enter') { e.preventDefault(); show(x.id); }
      },
      oncontextmenu: (e) => { e.preventDefault(); FT.UI.personMenu(app, x.id, e.clientX, e.clientY); },
    });
    const goBtn = (x, mark) => h('button.fam-go', { title: 'Show ' + nameText(t, x) + ' and their family', onclick: () => app.go(x.id) }, mark);
    const box = (x, more) => h('div.fam-box.sex-' + x.sex, pick(x), nameOf(app, x), h('span.years', t.lifespan(x)), more);

    // ---- the person, and their parents to the right
    const sets = t.parentSets(pid);
    const at = Math.max(0, sets.findIndex(s => s.fam === app.parentChoice[pid]));
    const pf = sets[at] || null;
    const parent = (x, role) => x ? h('div.fam-parent', box(x), goBtn(x, '▸'))
      : h('div.fam-parent', h('button.fam-box.blank', { onclick: () => app.addParent(pid, role, pf && pf.fam) }, '+ Add ' + t.parentLabel({ sex: t.emptySlotSex(pf && pf.family, role) }).toLowerCase()));
    main.append(
      box(p),
      h('div.fam-lines'),
      h('div.fam-parents', parent(pf && pf.father, 'husband'), parent(pf && pf.mother, 'wife')),
      h('div.fam-under',
        pf && FT.V.pediLabel(pf.pedi) ? h('span.tagpill', FT.V.pediLabel(pf.pedi)) : null,
        pf ? pf.added.map(a => h('span.fam-added', pick(a.parent), h('span.muted', FT.V.addedParentLabel(app, a) + ': '), nameText(t, a.parent))) : null,
        sets.length > 1 ? h('button.btn.small', { title: 'Show the other set of parents', onclick: () => { app.parentChoice[pid] = sets[(at + 1) % sets.length].fam; app.render(); } }, `Other parents (${at + 1} of ${sets.length})`) : null,
        pf && pf.father && pf.mother ? h('button.btn.small', { onclick: () => app.addParents(pid) }, '+ Add other parents') : null));

    // ---- spouses
    const drawSpouses = () => {
      clear(wives).appendChild(h('div.view-head', h('h2', fams.length > 1 ? 'Spouses' : 'Spouse'), h('div.tools', h('button.btn.small', { onclick: () => app.addSpouse(pid) }, '+ Add spouse'))));
      if (!fams.length) { wives.appendChild(h('div.muted.fam-none', 'No spouse recorded.')); return; }
      wives.appendChild(h('table.grid', h('thead', h('tr', fams.length > 1 ? h('th', { style: { width: '1%' } }, 'Children of') : null, h('th', { style: { width: '34%' } }, 'Name'), h('th', 'Marriage'), h('th', ''))),
        h('tbody', fams.map(sf => {
          const f = sf.family, marr = t.events(f, 'MARR'), others = f.events.filter(e => e.type !== 'MARR');
          const choose = () => { if (fid !== sf.fam) { fid = sf.fam; keepChoice(); for (const r of wives.querySelectorAll('input[type=radio]')) r.checked = r.value === fid; drawKids(); } };
          const on = sf.spouse ? pick(sf.spouse) : {};
          const click = on.onclick;
          on.onclick = (e) => { if (e.target.closest('button')) return; choose(); if (click) click(e); };
          return h('tr', on,
            fams.length > 1 ? h('td', { style: { textAlign: 'center' } }, h('input', { type: 'radio', name: 'fam-choice', value: sf.fam, checked: sf.fam === fid, onchange: choose, title: 'Show the children of this marriage' })) : null,
            h('td', sf.spouse ? [nameOf(app, sf.spouse), ' ', h('span.years', t.lifespan(sf.spouse))]
              : [h('span.muted', f.children.length && !marr.length ? 'Unknown other parent ' : 'Unknown spouse '), h('button.btn.small', { onclick: () => fillSpouse(app, f) }, '+ Add spouse')]),
            h('td', marr.length ? marr.map(m => h('div', FT.V.eventText(m), ageAt(t, pid, m), m.private ? [' ', h('span.tagpill', 'private')] : null)) : f.notMarried ? 'Not married' : h('span.muted', 'No details'),
              others.map(e => h('div' + (e.type === 'DIV' ? '.div' : ''), h('span.muted', FT.eventLabel(e) + ' '), FT.V.eventText(e), e.private ? [' ', h('span.tagpill', 'private')] : null)),
              f.private ? h('div', h('span.tagpill', 'private family')) : null),
            h('td', { style: { textAlign: 'right', whiteSpace: 'nowrap' } }, h('button.btn.small', { onclick: () => app.editFamily(sf.fam) }, 'Edit family…'), sf.spouse ? [' ', goBtn(sf.spouse, '▸')] : null));
        }))));
    };

    // ---- children of the chosen marriage
    const drawKids = () => {
      const fam = t.family(fid), list = fam ? t.children(fid) : [];
      const spouse = fam && fams.find(sf => sf.fam === fid).spouse;
      clear(kids);
      if (fam) {
        const evNotes = fam.events.filter(e => e.note).map(e => ({ label: FT.eventLabel(e), text: e.note }));
        if (fam.notes.length || evNotes.length) {
          kids.appendChild(h('div.fam-notes', fam.notes.map(x => FT.V.note(t, x, fid)), evNotes.map(x => h('div.notes-text', { 'data-text': x.text }, h('span.lbl', x.label + ' note: '), FT.V.noteText(t, x.text, fid)))));
        }
      }
      kids.appendChild(h('div.view-head', h('h2', 'Children ', h('span.muted', '(' + list.length + ')'), fams.length > 1 ? h('span.muted', ' with ' + (spouse ? nameText(t, spouse) : 'unknown')) : null),
        h('div.tools',
          list.length > 1 ? h('button.btn.small', { onclick: () => t.sortChildrenByBirth(fid), title: 'Sort children by birth date' }, 'Sort by birth') : null,
          h('button.btn.small', { onclick: () => fam ? app.addChildToFamily(fid) : app.addChildTo(pid) }, '+ Add child'))));
      if (!list.length) kids.appendChild(h('div.muted.fam-none', 'No children recorded.'));
      else kids.appendChild(h('table.grid', h('thead', h('tr', h('th', ''), h('th', '#'), h('th', 'Name'), h('th', 'Birth'), h('th', 'Death'), h('th', 'Family'), h('th', ''))), h('tbody', list.map((c, i) => {
        const b = t.birth(c), d = t.death(c);
        const sp = t.spouseFamilies(c.id);
        const grand = sp.reduce((n, sf) => n + sf.family.children.length, 0);
        // A family record with no spouse, or a couple marked not married, isn't a marriage
        const wed = sp.filter(sf => !sf.family.notMarried && (sf.spouse || t.event(sf.family, 'MARR'))).length;
        const famText = [wed ? (wed === 1 ? 'married' : 'married ×' + wed) : sp.some(sf => sf.spouse) ? 'partner' : '', grand ? grand + ' child' + (grand > 1 ? 'ren' : '') : ''];
        return h('tr', pick(c),
          h('td', { style: { width: '1%' } }, sp.length ? goBtn(c, '◂') : null),
          h('td.num', String(i + 1)),
          h('td', nameOf(app, c), FT.V.childTags(app, c, fid, [fam.husband, fam.wife].filter(Boolean))),
          h('td', b ? FT.V.eventText(b) : h('span.muted', '—')),
          h('td', d ? FT.V.eventText(d) : ''),
          h('td.mark', famText.filter(Boolean).join(' · ')),
          h('td', { style: { whiteSpace: 'nowrap', textAlign: 'right' } },
            h('button.iconbtn', { title: 'Move up', disabled: i === 0, onclick: () => t.moveChild(fid, c.id, -1) }, '▲'),
            h('button.iconbtn', { title: 'Move down', disabled: i === list.length - 1, onclick: () => t.moveChild(fid, c.id, 1) }, '▼')));
      }))));
      if (kids.isConnected) showSelected();
    };
    /** Remember which marriage is shown, for the spouse too: going across to them keeps the same one. */
    const keepChoice = () => {
      app.famChoice[pid] = fid;
      const f = t.family(fid);
      if (f) for (const sid of [f.husband, f.wife]) if (sid && sid !== pid && !app.famChoice[sid]) app.famChoice[sid] = fid;
    };

    if (fid) keepChoice();
    drawSpouses();
    drawKids();
    if (!el.querySelector('[data-pid="' + app.selected + '"]')) app.highlight = null; // no longer on this screen
    showSelected();
  }

  function nameOf(app, p) {
    return h('span.fam-name', SEX_MARK[p.sex] ? h('span.sexmark.' + p.sex, SEX_MARK[p.sex] + ' ') : null, FT.Alerts.mark(app.tree, p), nameText(app.tree, p), numberMark(p),
      app.tree.meta.homePerson === p.id ? h('span.home-star', { title: 'Primary individual' }, ' ★') : null);
  }
  function ageAt(t, pid, e) {
    const b = t.birth(t.person(pid)), a = b && FT.V.ageText(b.date, e.date);
    return a ? h('span.muted', ' (' + a + ')') : null;
  }

  async function fillSpouse(app, fam) {
    const t = app.tree, role = fam.husband ? 'wife' : 'husband';
    const r = await app.getPerson('Add spouse', { sex: t.emptySlotSex(fam, role) }, [fam.husband, fam.wife].filter(Boolean), { spouses: [fam.husband, fam.wife].filter(Boolean), children: fam.children }, { button: 'Add spouse' });
    if (!r || r.skip) return;
    app.tryChange('Add spouse', () => t.setSpouse(fam.id, role, r.id || t.addPerson(r.fields)));
  }

  /** The highlighted person's details. Always the same height, so nothing below it moves. */
  function details(app, p, pid) {
    const t = app.tree, photo = FT.Prefs.values.photosFamily && t.mainPhoto(p), b = t.birth(p);
    const line = (label, e, more) => h('tr', h('th', label), h('td', e ? [FT.V.eventText(e), more] : h('span.muted', '—')));
    const age = (e) => { const a = b && e && FT.V.ageText(b.date, e.date); return a ? h('span.muted', ' (' + a + ')') : null; };
    const weddings = t.spouseFamilies(p.id).flatMap(sf => t.events(sf.family, 'MARR').map(m => ({ m, sf })));
    const d = t.death(p), pf = t.parentSets(p.id)[0];
    /** To the marriages there is no room for: they are in the list of spouses below, or on their own family's page */
    const moreWeddings = (n) => h('a.fam-more', { href: '#', onclick: (e) => {
      e.preventDefault();
      if (p.id !== pid) { app.go(p.id); return; }
      const list = app.el.main.querySelector('.fam-spouses');
      list.scrollIntoView({ block: 'nearest' });
      (list.querySelector('tbody tr[tabindex]') || list).focus({ preventScroll: true });
    } }, `and ${n} more ${n === 1 ? 'marriage' : 'marriages'}` + (p.id === pid ? ' below' : ''));
    const shortLabel = (e, word) => (e ? FT.eventLabel(e) : word);
    const nSources = FT.Sources.count(t, p.id);
    return h('div.card.sex-' + p.sex,
      photo ? h('button.card-photo', { title: 'Click to view the main photo', onclick: () => app.viewPhoto(p.id, photo.id) }, FT.V.photoImg(app, photo.rec, 'avatar-img')) : null,
      h('div.name', nameText(t, p), numberMark(p, true), h('span.years', '  ' + [t.lifespan(p), p.id].filter(Boolean).join(' · ')),
        p.private ? h('span.tagpill', 'private') : null),
      h('div.fam-facts',
        h('table.facts', line(shortLabel(b, 'Birth'), b),
          weddings.slice(0, 2).map(({ m, sf }) => line('Marriage', m, [age(m), weddings.length > 1 && sf.spouse ? h('span.muted', ' · ' + nameText(t, sf.spouse)) : null])),
          line(shortLabel(d, 'Death'), d, age(d))),
        h('table.facts',
          h('tr', h('th', 'Father'), h('td', pf && pf.father ? nameText(t, pf.father) : h('span.muted', 'not recorded'))),
          h('tr', h('th', 'Mother'), h('td', pf && pf.mother ? nameText(t, pf.mother) : h('span.muted', 'not recorded'))),
          h('tr', h('th', ''), h('td.muted', [p.notes.length ? p.notes.length + ' note' + (p.notes.length > 1 ? 's' : '') : '', nSources ? nSources + ' source' + (nSources > 1 ? 's' : '') : '', weddings.length > 2 ? moreWeddings(weddings.length - 2) : ''].filter(Boolean).flatMap((x, i) => (i ? [' · ', x] : [x])))))),
      h('div.card-tools',
        h('button.btn.small', { onclick: () => app.editPerson(p.id) }, 'Edit…'),
        h('button.btn.small', { onclick: () => app.go(p.id, 'individual') }, 'Notes and sources'),
        p.id === pid ? null : h('button.btn.small', { onclick: () => app.go(p.id) }, 'Show their family'),
        h('button.btn.small', { title: 'More actions', onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); FT.UI.personMenu(app, p.id, r.left, r.bottom + 4); } }, '⋯')));
  }

  FT.Views.family = { label: 'Family', icon: '👪', render };
})(window);
