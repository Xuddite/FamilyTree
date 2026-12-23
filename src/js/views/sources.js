/* views/sources.js — where information came from: the list of sources, the forms for a source and for what it is
 * evidence of, and the Sources panel on the Individual page.
 * A source (a register, a certificate, a book, someone's memories) is entered once and can be used for any number of
 * people and events. Each use says where in the source it is, and what it says. */
(function (root) {
  'use strict';
  const FT = root.FT;
  const { h, clear, dialog, toast, personLink, nameText, ownerText } = FT.UI;
  const Dates = FT.Dates;

  // These words are what other programs' files use, so they must stay exactly as they are
  const TYPES = [
    'Adoption Record', 'Ancestral File', 'Archive', 'Article', 'Baptismal Record', 'Bible Record', 'Birth Certificate', 'Birth Record',
    'Birth Registration', 'Book', 'Bounty-Land File', 'Burial Record', 'CD-ROM', 'Cemetery Marker', 'Cemetery Marker (Publ.)', 'Cemetery Record',
    'Census', 'Census Compendium', 'Census Index', 'Church Minute', 'Church Record', 'Citizenship Record', 'Civic Service', 'Compiled Genealogy',
    'Court Record', 'Death Certificate', 'Death Notice', 'Death Record', 'Death Registration', 'Deed', 'Diary/Journal (Manu.)',
    'Diary/Journal (Publ.)', 'Directory (City/County)', 'Dissertation/Thesis', 'Draft Registration', 'Electronic Databases', 'Electronic File',
    'Electronically Publ. Book', 'Email', 'Emigration Record', 'Employment Record', 'Enlistment Papers', 'Eulogy', 'Family Group Sheet', 'Funeral',
    'Gazetteer', 'Government Doc. (Publ.)', 'Guardianship Record', 'IGI', 'Immigration Record', 'Internet', 'Interview', 'Land Record',
    'Law, Federal/State', 'Lecture', 'Legal Case', 'Letter', 'Lineage Application', 'Lineage Society', 'Manuscript', 'Manuscript (Publ.)', 'Map',
    'Marriage Certificate', 'Marriage Record', 'Marriage Registration', 'Medical Record', 'Membership Record', 'Memorabilia', 'Military Record',
    'Monument', 'Mortuary Record', 'National Archives', 'Naturalization Record', 'Newspaper Clipping (Identified)',
    'Newspaper Clipping (Not Identified)', 'Obituary', 'Passport', 'Pedigree Chart', 'Pension File', 'Periodical/Syllabus', 'Personal Knowledge',
    'Photo', 'Prisoner Record', 'Probate File', 'School Record', 'Social Security Death Index', 'Tax Roll', 'Town Record', 'Verbal Communication',
    'Video/Audio (Home)', 'Video/Audio (Publ.)', 'Vital Record', 'Vital Record (Publ.)', 'Voter Roll', 'Will', 'Written Correspondence',
  ];
  const QUALITY = [['0', '0 = Unreliable evidence / estimated data'], ['1', '1 = Questionable (interview, autobiography)'],
    ['2', '2 = Secondary evidence / recorded after event'], ['3', '3 = Direct / primary evidence'], ['', 'U = Undetermined']];
  const QUALITY_SHORT = { 3: 'primary evidence', 2: 'secondary evidence', 1: 'questionable', 0: 'unreliable' };

  /** "Smith, John. Parish register of Elmsworth (Elmsworth, 1850), p. 12." as elements */
  function footnote(t, s, page) {
    if (!s) return [h('span.muted', '(missing source)')];
    const out = [];
    if (s.author) out.push(s.author + (/[.,]$/.test(s.author) ? ' ' : ', '));
    out.push(h('i', t.sourceTitle(s)));
    if (s.publ) out.push(s.publ.startsWith('(') ? ' ' + s.publ : ' (' + s.publ + ')');
    if (page) out.push(', ' + page);
    return out;
  }

  // What to enter in each box of a source, shown at the bottom of the form for the box the cursor is in.
  // Where it depends on the type of source, a function is given which sort it is.
  const HELP = {
    type: () => 'What kind of source this is. If you are not sure, leave it as Unspecified.',
    quality: () => 'How far this source can be trusted in general. Something written down at the time by someone who was there is primary evidence. You can judge it again each time you use it.',
    title: (sort) => 'A name that tells you at a glance what it is. The list of sources is sorted by it. ' + ({
      record: 'For one record, say who, what, when and where it is kept: "Ann Example, birth, 10 Dec 1892, Elmsworth Register Office".',
      told: 'Say who it came from, and when: "Letter from Ann Example to her sister, 3 May 1921".',
      online: 'Use the name of the website or collection: "Elmsworth parish registers online".',
    }[sort] || 'Use the title it was published under, or describe it: "Example and Hartley marriage, 22 Dec 1916, Elmsworth".'),
    author: (sort) => ({
      record: 'The church, office or court that made the record. Leave it empty if the title already says so.',
      told: 'The full name of the person who wrote it or told you.',
    })[sort] || 'The full name of whoever wrote it. If they only put it together, edited or translated it, say so after the name: "Ann Example, comp.", "ed." or "transl."',
    other: () => 'Anything else that belongs with the title: a subtitle, a translator, or which volume of which series it is.',
    publ: (sort) => ({
      record: 'The year of the entry, or a few words about the original: "original volume, no page numbers, in date order".',
      told: 'The year, or a few words about what it is: "handwritten, 4 pages". Leave it empty if there is nothing to add.',
      online: 'Who runs the website or made the file, and when you looked at it.',
    }[sort] || 'Place, publisher and year, with the edition or volume first if it matters: "2nd ed., Elmsworth: Example Press, 1862".') + ' Brackets are added around it for you.',
    repoName: () => 'Who has the source: an archive, library, church, website, or someone in the family. Ones you have used before are offered as you type.',
    callno: () => 'The number they file it under, so it can be found again: a shelf mark, film number or certificate number.',
    repoAddress: () => 'Where they are, or their web address.',
    text: () => 'The exact words of the source. Only fill this in if you would otherwise copy the same words for several people or events. Words about one person are better entered where you use the source.',
    notes: () => 'Your own remarks about the source as a whole: what is missing or hard to read, how far you trust it, or how you came by it.',
  };
  /** Which sort of source a type is: 'online', 'told' (by a person), 'published' or 'record'; '' if not said */
  function sortOfSource(type) {
    if (!type) return '';
    if (/^(Internet|Electronic (Databases|File)|Ancestral File|IGI|Social Security Death Index)$/.test(type)) return 'online';
    if (/^(Letter|Email|Interview|Eulogy|Lecture|Verbal Communication|Personal Knowledge|Written Correspondence|Diary\/Journal \(Manu\.\))$/.test(type)) return 'told';
    if (/Publ\.|Book|Article|Newspaper|Obituary|Death Notice|Periodical|Genealogy|Gazetteer|Directory|Dissertation|CD-ROM|Compendium|Index|^Map$/.test(type)) return 'published';
    return 'record';
  }

  const row = (label, input, help) => h('div.src-row', { 'data-help': help }, h('label', h('span.lab', label), input));
  const textBox = (value, placeholder) => h('input.f', { type: 'text', value: value || '', placeholder: placeholder || '' });
  const bigBox = (value, placeholder, rows) => h('textarea.f', { rows: rows || 3, placeholder: placeholder || '' }, value || '');

  /** A dialog whose typing is protected like every other form's. read(): what would be saved; save(value): return false to stay open.
   * help(key): what to say about the box the cursor is in, for the rows that were given a key. */
  function formDialog(app, { title, what, okLabel, body, read, save, focus, extra, help }) {
    const original = JSON.stringify(read());
    const finish = () => { if (FT.unansweredDate(d.body)) return; if (save(read()) !== false) d.close(); };
    const entry = app.addForm({ what, changed: () => JSON.stringify(read()) !== original, save: finish, discard: () => d.close() });
    const cancel = async (close) => { if (await FT.PersonEditor.okToDiscard(entry)) close(); };
    const d = dialog({ title, cancel, onEnter: finish, onClose: () => app.removeForm(entry),
      buttons: [...(extra || []), { label: 'Cancel', action: cancel }, { label: okLabel || 'Save', primary: true, action: finish }] });
    d.el.classList.add('src-dialog');
    d.body.append(...body);
    if (help) {
      // Always there and always the same height, so nothing moves when going from box to box
      const tip = h('div.src-help', { 'aria-live': 'polite' });
      d.body.after(tip);
      const show = (box) => { const r = box.closest('[data-help]'); if (r) tip.textContent = help(r.dataset.help); };
      for (const ev of ['focusin', 'change']) d.body.addEventListener(ev, (e) => show(e.target));
      if (focus) show(focus);
    }
    setTimeout(() => { if (focus) focus.focus(); }, 0);
    return d;
  }

  const qualityBox = (value) => h('select.f', QUALITY.map(([v, l]) => h('option', { value: v, selected: v === (value || '') }, l)));

  // ---------------- a source ----------------
  /** Edit a source (sid), or describe a new one (sid null). done(fields) is given what was typed. */
  function sourceForm(app, sid, defaults, done) {
    const t = app.tree, s = sid ? t.source(sid) : FT.blankSource('');
    const repo = t.repository(s.repo) || { name: '', address: '' };
    const from = Object.assign({}, defaults);
    const title = textBox(s.title || from.title, 'e.g. Parish register of Elmsworth, 1840–1862');
    // A type from another program's file that isn't in the list is offered too, so it isn't lost
    const type = h('select.f', [''].concat(TYPES, s.type && !TYPES.includes(s.type) ? [s.type] : []).map(x => h('option', { value: x, selected: x === s.type }, x || 'Unspecified')));
    const author = textBox(s.author, 'Who wrote or made it');
    const publ = textBox(s.publ, 'Publisher, place and year, or a website\'s name');
    const names = h('datalist#ft-repos', Object.values(t.data.repositories).map(r => h('option', { value: r.name })));
    const repoName = textBox(repo.name, 'Archive, library, website or person');
    repoName.setAttribute('list', 'ft-repos');
    const repoAddress = textBox(repo.address, 'Address (optional)');
    repoName.addEventListener('change', () => { const r = Object.values(t.data.repositories).find(x => x.name === repoName.value.trim()); if (r) repoAddress.value = r.address || ''; });
    const callno = textBox(s.callno, 'Their reference number, shelf mark or film number');
    const text = bigBox(s.text, 'What the whole source says, if it is short', 3);
    const other = textBox(s.other, 'Anything that has no box of its own');
    const quality = qualityBox(s.quality);
    const notes = bigBox(s.notes.join('\n\n'), 'How good it is, what is missing, how you came by it…', 2);
    const v = (x) => x.value.trim();
    formDialog(app, {
      title: sid ? 'Edit source' : 'New source', what: sid ? 'this source' : 'the new source', okLabel: sid ? 'Save' : 'Add source', focus: title,
      help: (key) => HELP[key](sortOfSource(type.value)),
      body: [names,
        h('div.src-two', row('Type', type, 'type'), row('Quality', quality, 'quality')), row('Title', title, 'title'), row('Author', author, 'author'), row('Additional info', other, 'other'), row('Publisher / facts', publ, 'publ'),
        h('div.src-two', row('Repository', repoName, 'repoName'), row('Call number', callno, 'callno')), row('Repository address', repoAddress, 'repoAddress'),
        row('Actual text of the source', text, 'text'), row('Comments about the source', notes, 'notes')],
      read: () => ({ type: type.value, quality: quality.value, title: v(title), author: v(author), publ: v(publ), repoName: v(repoName), repoAddress: v(repoAddress), callno: v(callno), other: v(other), text: v(text),
        notes: notes.value === s.notes.join('\n\n') ? s.notes : v(notes) ? [v(notes)] : [] }),
      save: (f) => {
        if (!f.title && !f.author && !f.text) { toast('Give the source a title', true); title.focus(); return false; }
        return done(f);
      },
    });
  }

  // ---------------- what a source is evidence of ----------------
  /** Everything about a person that a source can be given for, with their marriages: [{ ref, label }] */
  function partsFor(t, pid) {
    const own = t.citableParts(pid);
    const fams = t.person(pid) ? t.spouseFamilies(pid).flatMap(sf => t.citableParts(sf.fam).map(x => Object.assign({}, x, {
      label: (x.ref.part === 'record' ? 'The family' : x.label) + ' with ' + (sf.spouse ? nameText(t, sf.spouse) : 'unknown spouse') }))) : [];
    return own.concat(fams);
  }
  const sameRef = (a, b) => a.owner === b.owner && a.part === b.part && a.index === b.index;

  /**
   * Add a source to a person, or change how one is used.
   * opts: ref (what it is evidence of, to start with), index (which citation there is being changed; missing to add one),
   *       note: { text, put(rest) } a note to move into the source: put is given what should stay in the notes
   */
  function citeForm(app, pid, opts) {
    const t = app.tree, parts = partsFor(t, pid), changing = opts.index != null;
    const c = changing ? t.citedPart(opts.ref).citations[opts.index] : {};
    let chosen = changing ? { id: c.source } : null; // { id } or, for one not in the tree yet, { fields }

    const target = h('select.f', parts.map((x, i) => h('option', { value: String(i), selected: sameRef(x.ref, opts.ref) }, x.label)));
    const page = textBox(c.page, 'e.g. page 12, entry 4');
    const refn = textBox(c.refn, 'Such as a certificate or film number');
    const date = FT.dateInput(c.date, false, 'When it was written down');
    const quality = qualityBox(c.quality);
    let given = ''; // the quality filled in from the chosen source, until someone picks another
    const text = bigBox(opts.note ? opts.note.text : c.text, 'Copy the words that matter here', opts.note ? 6 : 3);
    const note = bigBox(c.note, 'Your own remarks about this evidence', 2);
    const pictures = pictureBox(app, c.media);
    const rest = opts.note ? bigBox('', 'Leave empty to take the whole note out of the notes', 2) : null;

    // ---- choosing the source: type to search, or describe a new one
    const pickWrap = h('div.src-pick');
    const find = h('input.f', { type: 'text', placeholder: 'Type part of the title or author…' });
    const list = h('div.picker-list');
    const matches = () => searchSources(t, find.value);
    const drawList = () => {
      const found = matches();
      clear(list).append(...found.slice(0, 50).map(s => h('div.item', { ...FT.UI.act(() => choose({ id: s.id })) }, h('span', footnote(t, s)))));
      if (!found.length) list.appendChild(h('div.item.muted', Object.keys(t.data.sources).length ? 'No source matches. Use "New source…" to add it.' : 'There are no sources yet. Use "New source…" to add the first.'));
    };
    find.addEventListener('input', drawList);
    find.addEventListener('keydown', (e) => { const f = matches(); if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && f.length) { e.preventDefault(); choose({ id: f[0].id }); } });
    const newSource = () => sourceForm(app, null, { title: find.value.trim() }, (fields) => { choose({ fields }); });
    const last = app.lastCitation && t.source(app.lastCitation.source) ? app.lastCitation : null;
    const useLast = () => {
      choose({ id: last.source });
      page.value = last.page || ''; refn.value = last.refn || ''; date.set(last.date); quality.value = last.quality || '';
      if (!opts.note) text.value = last.text || '';
      note.value = last.note || '';
      pictures.set(app.lastPictures || []);
    };
    const drawPick = () => {
      clear(pickWrap);
      if (chosen) {
        const s = chosen.id ? t.source(chosen.id) : chosen.fields;
        pickWrap.appendChild(h('div.src-chosen', h('span', footnote(t, s), chosen.id ? null : h('span.tagpill', 'new')), h('button.btn.small', { type: 'button', onclick: () => { chosen = null; drawPick(); find.focus(); } }, 'Change…')));
        return;
      }
      pickWrap.append(h('div.form-row', find, h('button.btn', { type: 'button', onclick: newSource }, 'New source…'),
        last ? h('button.btn', { type: 'button', title: 'Fill in the same source and details as last time: ' + t.sourceTitle(last.source), onclick: useLast }, 'Same as last time') : null), list);
      drawList();
    };
    const choose = (x) => {
      chosen = x;
      if (quality.value === given) quality.value = given = (x.id ? t.source(x.id) : x.fields).quality || '';
      drawPick(); page.focus();
    };
    drawPick();

    const v = (x) => x.value.trim();
    const read = () => {
      const when = date.get();
      const out = Object.assign({}, c, { source: chosen && chosen.id, page: v(page), refn: v(refn), date: when, quality: quality.value, text: v(text), note: v(note) });
      if (when !== Dates.normalize(c.date || '')) delete out.datePhrase;
      return { cite: out, to: +target.value, fields: chosen && chosen.fields, rest: rest ? v(rest) : '', pictures: pictures.list() };
    };
    formDialog(app, {
      title: opts.note ? 'Move this note into a source' : changing ? 'Edit source details' : 'Add a source for ' + ownerText(t, pid),
      what: 'this source', okLabel: opts.note ? 'Move to source' : changing ? 'Save' : 'Add source', focus: chosen ? page : find,
      body: [row('Evidence for', target), h('div.src-row', h('span.lab', 'Source'), pickWrap),
        h('div.src-two', row('Volume / page / film number', page), row('Reference', refn)), h('div.src-two', row('Entry date', date.el), row('Quality', quality)),
        row(opts.note ? 'Actual text (from the note)' : 'Actual text', text), row('Comments', note),
        h('div.src-row', h('span.lab', 'Pictures of this entry'), pictures.el), rest ? row('Keep in the notes', rest) : null].filter(Boolean),
      read,
      save: ({ cite, to, fields, rest: keep, pictures: pics }) => {
        if (!chosen) { toast('Choose a source, or add a new one', true); find.focus(); return false; }
        const ref = parts[to].ref;
        t.change(opts.note ? 'Move note to a source' : changing ? 'Edit source details' : 'Add source', () => {
          if (fields) cite.source = t.addSource(fields);
          if (changing) t.updateCitation(opts.ref, opts.index, cite, ref, pics); else t.addCitation(ref, cite, pics);
          if (opts.note) opts.note.put(keep);
        });
        const { extra, media, ...plain } = cite;
        app.lastCitation = plain;
        app.lastPictures = pictures.files();
      },
    });
  }

  /** The pictures in the form for one use of a source. Nothing in the tree changes until the form is saved.
   * list(): for tree.addCitation; files(): the same as plain files, to use again elsewhere. */
  function pictureBox(app, links) {
    const t = app.tree;
    let pics = (links || []).filter(l => t.data.media[l.id]).map(l => ({ id: l.id, extra: l.extra }));
    const rec = (x) => (x.id ? t.data.media[x.id] : x), el = h('div');
    const draw = () => clear(el).append(
      ...(pics.length ? [h('div.photo-grid', pics.map(x => h('div.photo-tile.src-pic', FT.V.photoImg(app, rec(x), 'thumb'),
        h('div.photo-cap', rec(x).title || FT.MediaFiles.name(rec(x).file)),
        h('button.src-pic-off', { type: 'button', title: 'Take this picture off', 'aria-label': 'Take this picture off', onclick: () => { pics = pics.filter(y => y !== x); draw(); } }, '×'))))] : []),
      h('button.btn.small', { type: 'button', onclick: async () => {
        const files = await app.pickPictures();
        if (files) { pics = pics.concat(files.filter(f => !pics.some(x => rec(x).file === f.file))); draw(); }
      } }, '+ Add picture…'), h('span.muted', ' Such as the one line of a register. A scan of the whole source goes with the source itself.'));
    draw();
    return { el, set: (files) => { pics = files.slice(); draw(); }, list: () => pics, files: () => pics.map(rec).map(({ file, form, title }) => ({ file, form, title })) };
  }

  // ---------------- copying to several things at once ----------------
  /** Choose what else a source is evidence for: anything about this person, their close family, or someone else. */
  function copyForm(app, pid, ref, index) {
    const t = app.tree, c = t.citedPart(ref).citations[index], key = (r) => [r.owner, r.part, r.index].join(':');
    const seen = new Set([key(ref)]), people = [], boxes = [], groups = h('div');
    const addGroup = (id, what, open) => {
      if (people.includes(id)) return null;
      people.push(id);
      const parts = partsFor(t, id).filter(x => !seen.has(key(x.ref))); // a marriage is listed once, not for both of them
      const rows = parts.map(x => {
        seen.add(key(x.ref));
        const has = t.hasCitation(x.ref, c), other = !has && (x.part.citations || []).some(y => y.source === c.source);
        const box = h('input', { type: 'checkbox', checked: has, disabled: has });
        if (!has) boxes.push({ box, ref: x.ref });
        return h('label.src-copy-row' + (has ? '.muted' : ''), box, h('span', x.label, has || other ? h('span.muted', has ? ' · already has this' : ' · has this source, with other details') : null));
      });
      const group = h('details.src-copy', { open: !!open }, h('summary', h('b', nameText(t, id)), h('span.muted', [' ', t.lifespan(id), what ? ' · ' + what : ''].join(''))), rows.length ? rows : h('div.muted', 'Nothing else to choose.'));
      groups.appendChild(group);
      return group;
    };
    addGroup(pid, '', true);
    for (const pf of t.parentSets(pid)) for (const x of [pf.father, pf.mother]) if (x) addGroup(x.id, t.parentLabel(x).toLowerCase());
    for (const sf of t.spouseFamilies(pid)) if (sf.spouse) addGroup(sf.spouse.id, sf.family.notMarried ? 'partner' : t.spouseLabel(sf.spouse).toLowerCase());
    for (const x of t.allChildren(pid)) addGroup(x.id, x.sex === 'M' ? 'son' : x.sex === 'F' ? 'daughter' : 'child');
    const someone = h('button.btn.small', { type: 'button', onclick: async () => {
      const r = await FT.UI.pickPerson(app, { title: 'Copy to someone else', allowNew: false, exclude: people });
      const group = r && r.id && addGroup(r.id, '', true);
      if (group) { group.scrollIntoView({ block: 'nearest' }); group.querySelector('summary').focus(); }
    } }, '+ Someone else…');
    formDialog(app, {
      title: 'Copy this source to…', what: 'what you ticked', okLabel: 'Copy',
      body: [h('div.src-chosen', h('span', footnote(t, t.source(c.source), c.page))),
        h('p.muted', 'Tick everything this is also evidence for. The page, text, comments and pictures are copied too, and each copy can be changed afterwards.'), groups, someone],
      read: () => boxes.filter(x => x.box.checked).map(x => x.ref),
      save: (refs) => {
        if (!refs.length) { toast('Tick at least one thing to copy it to', true); return false; }
        const n = t.copyCitation(ref, index, refs);
        toast('Copied to ' + n + (n === 1 ? ' place' : ' places') + ' — Ctrl+Z to undo');
      },
    });
  }

  // ---------------- merging two that are the same ----------------
  /** How alike two sources look, from 0 to 1, by the words in their titles and authors. */
  function likeness(a, b) {
    const words = (s) => new Set(FT.UI.fold([s.title || s.abbr, s.author].filter(Boolean).join(' ')).split(/[^\p{L}\p{N}]+/u).filter(Boolean));
    const x = words(a), y = words(b), both = [...x].filter(w => y.has(w)).length;
    return both ? both / (x.size + y.size - both) : 0;
  }

  /** Merge another source into this one: choose it, then choose what to keep where the two differ. */
  function mergeForm(app, sid) {
    const t = app.tree, s = t.source(sid), uses = t.sourceUses(), used = (id) => (uses.get(id) || []).length;
    const times = (n) => (n ? 'used in ' + n + (n === 1 ? ' place' : ' places') : 'not used');
    let other = null, choices = {};
    const others = t.sources().filter(x => x.id !== sid).map(x => ({ x, like: likeness(s, x) })).sort((a, b) => b.like - a.like).map(o => o.x);
    const find = h('input.f', { type: 'search', placeholder: 'Type part of the title or author…' });
    const list = h('div.picker-list'), area = h('div');
    const same = (x) => FT.UI.fold(t.sourceTitle(x)).trim() === FT.UI.fold(t.sourceTitle(s)).trim();
    const drawList = () => {
      const hits = new Set(searchSources(t, find.value).map(x => x.id)), found = others.filter(x => hits.has(x.id));
      clear(list).append(...found.slice(0, 50).map(x => h('div.item', { ...FT.UI.act(() => choose(x.id)) }, h('span', footnote(t, x), same(x) ? h('span.tagpill', 'same title') : null), h('span.sub', times(used(x.id))))));
      if (!found.length) list.appendChild(h('div.item.muted', 'No other source matches.'));
    };
    find.addEventListener('input', drawList);
    const shown = (key, v) => (key === 'quality' ? QUALITY[+v][1].slice(4) : v);
    const draw = () => {
      if (!other) { clear(area).append(h('div.src-row', h('span.lab', 'Which source is the same as this one? The most alike come first.'), find, list)); drawList(); return; }
      const diffs = t.sourceDifferences(sid, other), n = used(other);
      const option = (d, value, text) => h('label.src-option', h('input', { type: 'radio', name: 'merge-' + d.key, checked: choices[d.key] === value, onchange: () => { choices[d.key] = value; } }), h('span', text));
      for (const d of diffs) if (!choices[d.key]) choices[d.key] = d.both ? 'both' : 'a';
      clear(area).append(
        h('div.src-row', h('span.lab', 'Merge into it, and then remove'), h('div.src-chosen', h('span', footnote(t, t.source(other)), h('span.muted', ' · ' + times(n))),
          h('button.btn.small', { type: 'button', onclick: () => { other = null; choices = {}; draw(); find.focus(); } }, 'Change…'))),
        diffs.length ? h('p', 'They differ here. Choose what to keep:') : h('p', 'They say nothing different, so there is nothing to choose.'),
        ...diffs.map(d => h('fieldset.src-diff', { 'data-key': d.key }, h('legend', d.label), option(d, 'a', shown(d.key, d.a)), option(d, 'b', shown(d.key, d.b)), d.both ? option(d, 'both', h('i', 'Keep both')) : null)),
        h('p.muted', 'Comments and pictures from both are kept, and so is anything only one of them has.' + (n ? ` The ${n === 1 ? 'place' : n + ' places'} it is used will use the merged source.` : '')));
    };
    const choose = (id) => { other = id; choices = {}; draw(); area.querySelector('input, button').focus(); };
    draw();
    formDialog(app, {
      title: 'Merge two sources', what: 'this merge', okLabel: 'Merge', focus: find,
      body: [h('div.src-row', h('span.lab', 'Keep'), h('div.src-chosen', h('span', footnote(t, s), h('span.muted', ' · ' + times(used(sid)))))), area],
      read: () => ({ other, choices: Object.assign({}, choices) }),
      save: () => {
        if (!other) { toast('Choose the source to merge', true); find.focus(); return false; }
        if (app.lastCitation && app.lastCitation.source === other) app.lastCitation.source = sid;
        app.sourceShown = sid;
        t.mergeSources(sid, other, choices);
        toast('Sources merged — Ctrl+Z to undo');
      },
    });
  }

  /** Move one of a person's notes, or the note on an event, into a source. */
  function moveNote(app, pid, from) {
    const t = app.tree, p = t.person(pid);
    if (from.ref) {
      const e = t.citedPart(from.ref);
      citeForm(app, pid, { ref: from.ref, note: { text: e.note, put: (rest) => { const x = t.citedPart(from.ref); if (rest) x.note = rest; else delete x.note; } } });
    } else {
      citeForm(app, pid, { ref: { owner: pid, part: 'record', index: 0 },
        note: { text: p.notes[from.note], put: (rest) => { const q = t.person(pid); if (rest) q.notes[from.note] = rest; else q.notes.splice(from.note, 1); t.touch(q); } } });
    }
  }

  // ---------------- on the Individual page ----------------
  /** Every use of a source for this person and their marriages: [{ ref, label, index, citation }] */
  function usesFor(t, pid) {
    return partsFor(t, pid).flatMap(x => (x.part.citations || []).map((citation, index) => ({ ref: x.ref, label: x.label, index, citation })));
  }

  function panel(app, pid) {
    const t = app.tree, uses = usesFor(t, pid);
    const add = (ref) => citeForm(app, pid, { ref: ref || { owner: pid, part: 'record', index: 0 } });
    return h('div.panel', { id: 'ind-sources' }, h('h3', 'Sources' + (uses.length ? ' (' + uses.length + ')' : ''), h('button.btn.small', { onclick: () => add() }, '+ Add')),
      uses.length ? uses.map(({ ref, label, index, citation: c }) => h('div.src-use', { 'data-ref': [ref.owner, ref.part, ref.index].join(':') },
        h('div', h('b', label), ' — ', footnote(t, t.source(c.source), [c.page, c.refn && 'ref. ' + c.refn].filter(Boolean).join(', ')), c.quality ? h('span.tagpill', QUALITY_SHORT[c.quality]) : null),
        c.text ? h('div.notes-text.src-text', c.text) : null,
        c.note ? h('div.notes-text.muted', c.note) : null,
        t.photos(c).length ? h('div.photo-grid.src-pics', t.photos(c).map(ph => h('button.photo-tile', { title: ph.rec.title || FT.MediaFiles.name(ph.rec.file), onclick: () => app.viewPhoto({ ref, index }, ph.id) },
          FT.V.photoImg(app, ph.rec, 'thumb'), h('div.photo-cap', ph.rec.title || '')))) : null,
        h('div.src-tools',
          h('button.btn.small', { onclick: () => citeForm(app, pid, { ref, index }) }, 'Edit…'), ' ',
          h('button.btn.small', { title: 'Use it for other events and people too, with the same details', onclick: () => copyForm(app, pid, ref, index) }, 'Copy to…'), ' ',
          h('button.btn.small', { onclick: () => open(app, c.source) }, 'See source'), ' ',
          h('button.btn.small', { title: 'Take this source off. The source itself stays in the list.', onclick: () => { t.removeCitation(ref, index); toast('Source taken off — Ctrl+Z to undo'); } }, 'Remove'))))
        : h('div.muted', 'No sources yet. Add where you found this information, so it can be checked later.'));
  }

  /** The small mark beside an event that says it has sources, or offers to add one. */
  function mark(app, pid, ref) {
    const n = (app.tree.citedPart(ref).citations || []).length;
    if (!n) return h('button.src-mark.none', { title: 'Add a source for this', onclick: () => citeForm(app, pid, { ref }) }, '+ source');
    return h('button.src-mark', { title: 'See ' + (n === 1 ? 'the source' : 'the sources') + ' for this', onclick: () => {
      const at = document.querySelector('[data-ref="' + [ref.owner, ref.part, ref.index].join(':') + '"]');
      if (at) { at.scrollIntoView({ block: 'center' }); at.classList.remove('found'); void at.offsetWidth; at.classList.add('found'); }
    } }, n === 1 ? '1 source' : n + ' sources');
  }

  // ---------------- the Sources screen ----------------
  function searchSources(t, query) {
    const words = FT.UI.fold(query).split(/\s+/).filter(Boolean);
    return t.sources().filter(s => {
      const r = t.repository(s.repo);
      const txt = FT.UI.fold([s.title, s.type, s.author, s.publ, s.abbr, s.text, s.callno, s.other, r && r.name, ...s.notes].filter(Boolean).join(' '));
      return words.every(w => txt.includes(w));
    });
  }

  function open(app, sid) { app.sourceShown = sid; app.setView('sources'); }

  function render(app, el) {
    const t = app.tree, uses = t.sourceUses(), total = Object.keys(t.data.sources).length;
    const add = () => sourceForm(app, null, {}, (f) => { app.sourceShown = t.addSource(f); app.render(); });
    el.appendChild(h('div.view-head', h('h1', 'Sources ', h('span.muted', { style: { fontSize: '.7em' } }, String(total))),
      h('div.tools', h('button.btn.primary', { onclick: add }, '+ New source'))));
    if (!total) {
      el.appendChild(h('div.empty-state', h('div.big', 'No sources yet'),
        h('p', 'A source is where you found something out: a register, a certificate, a book, a letter, or what someone told you.'),
        h('p', 'Add one here, or use "+ source" beside an event on someone\'s Individual page.')));
      return;
    }
    const find = h('input.f', { type: 'search', placeholder: 'Search sources…', value: app.sourceFind || '' });
    const body = h('tbody'), side = h('div.src-detail');
    const drawList = () => {
      const list = searchSources(t, find.value);
      if (!list.some(s => s.id === app.sourceShown)) app.sourceShown = list[0] ? list[0].id : null;
      clear(body).append(...list.map(s => h('tr' + (s.id === app.sourceShown ? '.sel' : ''), { ...FT.UI.act(() => { app.sourceShown = s.id; for (const r of body.children) r.classList.toggle('sel', r.dataset.id === s.id); drawSide(); }), role: 'row', 'data-id': s.id,
        ondblclick: () => editSource(app, s.id) },
        h('td', t.sourceTitle(s)), h('td', s.type), h('td', s.author), h('td', { style: { textAlign: 'right' } }, String((uses.get(s.id) || []).length)))));
      if (!list.length) body.appendChild(h('tr', h('td.muted', { colspan: '4' }, 'No source matches.')));
      drawSide();
    };
    const drawSide = () => clear(side).append(...detail(app, t.source(app.sourceShown), uses));
    find.addEventListener('input', () => { app.sourceFind = find.value; drawList(); });
    el.appendChild(h('div.src-cols',
      h('div.src-listing', find, h('div.nl-wrap', h('table.grid', h('thead', h('tr', h('th', 'Title'), h('th', 'Type'), h('th', 'Author'), h('th', { style: { textAlign: 'right' } }, 'Used'))), body))), side));
    drawList();
  }

  function editSource(app, sid) { sourceForm(app, sid, {}, (f) => { app.tree.updateSource(sid, f); }); }

  function detail(app, s, uses) {
    const t = app.tree;
    if (!s) return [];
    const used = uses.get(s.id) || [], repo = t.repository(s.repo), photos = t.photos(s);
    const fact = (label, v) => v ? h('tr', h('th', label), h('td.notes-text', v)) : null;
    const owner = (u) => {
      if (t.person(u.owner)) return personLink(app, u.owner, { view: 'individual' });
      const f = t.family(u.owner), pair = [f.husband, f.wife].filter(Boolean);
      return h('span', pair.map((id, i) => [i ? ' & ' : '', personLink(app, id, { view: 'individual', years: false })]));
    };
    return [h('div.panel',
      h('h3', 'Source', h('button.btn.small', { onclick: () => editSource(app, s.id) }, 'Edit…'),
        Object.keys(t.data.sources).length > 1 ? h('button.btn.small', { style: { marginLeft: '6px' }, title: 'If another source in the list is the same one, make the two into one', onclick: () => mergeForm(app, s.id) }, 'Merge…') : null,
        h('button.btn.small.danger', { style: { marginLeft: '6px' }, onclick: async () => {
        const n = used.length;
        if (await FT.UI.confirm('Delete source', `Delete "${t.sourceTitle(s)}"?` + (n ? `\n\nIt is used in ${n} place${n > 1 ? 's' : ''}, and will be taken off ${n > 1 ? 'all of them' : 'it'}, with anything you copied from it there.` : '') + '\n\nYou can undo this with Ctrl+Z.', 'Delete', true)) t.deleteSource(s.id);
      } }, 'Delete…')),
      h('div.src-title', t.sourceTitle(s)),
      h('table.facts', fact('Type', s.type), fact('Quality', s.quality && QUALITY[+s.quality][1].slice(4)), fact('Author', s.author), fact('Additional info', s.other), fact('Publisher / facts', s.publ), fact('Repository', repo && [repo.name, repo.address].filter(Boolean).join('\n')), fact('Call number', s.callno),
        fact('Short title', s.abbr !== s.title && s.abbr), fact('Actual text', s.text), fact('Comments', s.notes.join('\n\n')))),
    h('div.panel', h('h3', 'Pictures of it', h('button.btn.small', { onclick: () => app.addPhotos(s.id) }, '+ Add')),
      photos.length ? h('div.photo-grid', photos.map(ph => h('button.photo-tile', { title: ph.rec.title || FT.MediaFiles.name(ph.rec.file), onclick: () => app.viewPhoto(s.id, ph.id) }, FT.V.photoImg(app, ph.rec, 'thumb'), h('div.photo-cap', ph.rec.title || ''))))
        : h('div.muted', 'No scans or photos yet.')),
    h('div.panel', h('h3', 'Used for (' + used.length + ')'),
      used.length ? used.map(u => h('div.rel', owner(u), h('span.muted', ' · ' + u.label + (u.citation.page ? ', ' + u.citation.page : '') + (t.photos(u.citation).length ? ', with a picture' : '')))) : h('div.muted', 'Not used for anyone yet. Add it from someone\'s Individual page.'))];
  }

  FT.Sources = { panel, mark, moveNote, citeForm, open, count: (t, pid) => usesFor(t, pid).length, formDialog };
  FT.Views.sources = { label: 'Sources', icon: '📖', render };
})(window);
