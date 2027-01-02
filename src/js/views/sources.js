/* views/sources.js — where information came from: the list of sources, the forms for a source and for what it is
 * evidence of, and the Sources panel on the Individual page.
 * A source (a register, a certificate, a book, someone's memories) is entered once and can be used for any number of
 * people and events. Each use says where in the source it is, and what it says. */
(function (root) {
  'use strict';
  const FT = root.FT;
  const { h, clear, dialog, toast, personLink, nameText, ownerText, oneLine, given, lineBox, typed } = FT.UI;
  const { Dates, Templates } = FT;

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
    ['2', '2 = Secondary evidence / recorded after event'], ['3', '3 = Direct / primary evidence'], ['', 'Not assessed']];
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
    type: () => 'The type of source. If you\'re not sure, leave it as Unspecified.',
    quality: () => 'How reliable this source is overall. A record made at the time by someone who was there is primary evidence. You can also rate each use of it separately.',
    title: (sort) => 'A short, recognisable name. Sources are sorted by title. ' + ({
      record: 'For a single record, include who, what, when and where it is held: "Ann Example, birth, 10 Dec 1892, Elmsworth Register Office".',
      told: 'Include who it came from and when: "Letter from Ann Example to her sister, 3 May 1921".',
      online: 'Use the name of the website or collection: "Elmsworth parish registers online".',
    }[sort] || 'Use the title it was published under, or describe it: "Example and Hartley marriage, 22 Dec 1916, Elmsworth".'),
    author: (sort) => ({
      record: 'The church, office or court that created the record. Leave blank if it\'s already in the title.',
      told: 'The full name of the person who wrote it or told you.',
    })[sort] || 'The author\'s full name. For a compiler, editor or translator, add the role after the name: "Ann Example, comp.", "ed." or "transl."',
    other: () => 'Additional title details, such as a subtitle, translator, or volume and series.',
    publ: (sort) => ({
      record: 'The year of the entry, or a few words about the original: "original volume, no page numbers, in date order".',
      told: 'The year, or a few words about what it is: "handwritten, 4 pages". Leave blank if there\'s nothing to add.',
      online: 'The web address of the page, and the date you accessed it.',
    }[sort] || 'Place, publisher and year, with the edition or volume first if it matters: "2nd ed., Elmsworth: Example Press, 1862".') + ' Brackets are added automatically.',
    repoName: () => 'Where the source is held: an archive, library, church, website or family member. Suggestions appear as you type.',
    callno: () => 'The reference used to find it there, such as a shelf mark, film number or certificate number.',
    repoAddress: () => 'The postal or web address of the repository.',
    text: () => 'An exact transcription of the source. Best for text that applies to several people or events. For text about one person, enter it where you use the source instead.',
    notes: () => 'Your own notes about the source, such as missing or illegible parts, how reliable it is, or how you obtained it.',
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
  /** For a noteBox: a click on a button in it, or on its label, must not press its first button */
  const noteRow = (label, box, help) => h('div.src-row', { 'data-help': help }, h('span.lab', { onclick: () => box.focus() }, label), box.el);
  const textBox = (value, placeholder) => lineBox(value, { placeholder: placeholder || '' });
  const bigBox = (value, placeholder, rows) => given(h('textarea.f', { spellcheck: 'true', rows: rows || 3, placeholder: placeholder || '' }, value || ''), value);

  /** A dialog whose typing is protected like every other form's. read(): what would be saved; save(value): return false to stay open.
   * existing: it changes something in the tree already, so with nothing typed there is nothing to save.
   * edited(): is there anything typed in it, if that isn't every difference from how it started?
   * help(key): what to say about the box the cursor is in, for the rows that were given a key. */
  function formDialog(app, { title, what, okLabel, body, read, save, focus, extra, help, existing, edited }) {
    const original = JSON.stringify(read());
    const finish = () => { if (FT.unansweredDate(d.body)) return; if ((existing && !entry.changed()) || save(read()) !== false) d.close(); };
    const entry = app.addForm({ what, changed: edited || (() => JSON.stringify(read()) !== original), save: finish, discard: () => d.close() });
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
    return Object.assign(d, { finish });
  }

  const qualityBox = (value) => h('select.f', QUALITY.map(([v, l]) => h('option', { value: v, selected: v === (value || '') }, l)));

  // ---------------- templates ----------------
  let templateValues = {}; // what was typed, by field, so it is still there after changing to another template or coming back

  /** Choose a template and fill it in (see js/templates.js). done(boxes) is given what to put in the boxes of the source form.
   * about: who and what the source is for, if that is known (see Templates.known) */
  function templateForm(app, start, about, done) {
    templateValues = Object.assign({}, start.values);
    let filledIn = Object.assign({}, start.known); // what wasn't typed but came from the tree, for the template shown
    let tpl = Templates.TEMPLATES.find(x => x.key === start.key) || null;
    const find = h('input.f', { type: 'search', placeholder: 'Search templates…', 'aria-label': 'Search templates' });
    const list = h('div.tpl-list', { role: 'listbox', 'aria-label': 'Templates' }), side = h('div.tpl-side'), preview = h('div.tpl-preview', { 'aria-live': 'polite' });
    const drawList = () => {
      const found = Templates.search(find.value, FT.UI.fold);
      let group = '';
      clear(list);
      for (const x of found) {
        if (x.group !== group) list.append(h('div.tpl-group', { role: 'presentation' }, group = x.group));
        list.append(h('div.item' + (x === tpl ? '.sel' : ''), { ...FT.UI.act(() => choose(x)), role: 'option', 'aria-selected': String(x === tpl), 'data-key': x.key }, x.name));
      }
      if (!found.length) list.append(h('div.item.muted', 'No matches'));
    };
    const drawPreview = () => {
      const s = Object.assign(FT.blankSource(''), Templates.apply(tpl, templateValues)), held = [s.repoName, s.callno].filter(Boolean).join(', ');
      clear(preview).append(h('div.lab', 'Preview'), s.title && Templates.started(tpl, templateValues) ? h('div', footnote({ sourceTitle: (x) => x.title }, s), '.', held ? ' ' + held + '.' : '') : h('div.muted', 'Fill in the fields to see the reference.'));
    };
    const drawSide = () => {
      clear(side);
      if (!tpl) { side.append(h('p.muted', 'Choose the type of source you have. If nothing fits, cancel and fill in the source form yourself.')); return; }
      side.append(h('h4', tpl.name), h('p.muted', tpl.use), ...tpl.fields.map(([key, label, example, must]) => {
        const box = textBox(templateValues[key], 'e.g. ' + example);
        box.dataset.field = key;
        if (must) box.setAttribute('aria-required', 'true');
        box.addEventListener('input', () => { templateValues[key] = box.value; drawPreview(); });
        return row(must ? label + ' *' : label, box);
      }), h('div.muted.tpl-must', '* Required'), preview);
      drawPreview();
    };
    const choose = (x) => {
      // Another template has other uses for the same fields, such as the date
      for (const [k, v] of Object.entries(filledIn)) if (templateValues[k] === v) delete templateValues[k];
      filledIn = Templates.known(x, about);
      for (const [k, v] of Object.entries(filledIn)) if (!(templateValues[k] || '').trim()) templateValues[k] = v;
      tpl = x; drawList(); drawSide(); side.scrollTop = 0; side.querySelector('.f').focus(); };
    find.addEventListener('input', drawList);
    find.addEventListener('keydown', (e) => { const f = Templates.search(find.value, FT.UI.fold); if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && f.length) { e.preventDefault(); choose(f[0]); } });
    drawList(); drawSide();
    const d = formDialog(app, {
      title: 'Source templates', what: 'the template', okLabel: 'Use template', focus: tpl ? side.querySelector('.f') : find,
      body: [h('div.tpl-cols', h('div.tpl-pick', find, list), side)],
      edited: () => !!tpl && (tpl.key !== start.key || tpl.fields.some(([k]) => (templateValues[k] || '') !== ((start.values || {})[k] || ''))) && tpl.fields.some(([k]) => (templateValues[k] || '').trim() && templateValues[k] !== filledIn[k]),
      read: () => (tpl ? Object.fromEntries(tpl.fields.map(([key]) => [key, (templateValues[key] || '').trim()]).filter(([, v]) => v)) : {}),
      save: (values) => {
        if (!tpl) { toast('Choose a template first', true); find.focus(); return false; }
        const empty = Templates.missing(tpl, values);
        if (empty) { toast('Enter: ' + empty, true); side.querySelector(`[data-field="${tpl.fields.find(f => f[1] === empty)[0]}"]`).focus(); return false; }
        done(Templates.apply(tpl, values), { key: tpl.key, values: Object.assign({}, templateValues), known: filledIn });
      },
    });
    d.el.classList.add('tpl-dialog');
  }

  /** Where in the source an entry is: either the one box `page` it is kept in, or a box for each of its parts (page, line...) where those of this type
   * of source are known and nothing else is written in it. A button goes from one to the other. */
  function entryParts(page) {
    const boxes = h('div.src-parts'), one = row('Volume / page / film number', page), swap = h('button.btn.small', { type: 'button', onclick: () => { parts = !parts; draw(); first().focus(); } });
    const el = h('div.src-entry', one, boxes, swap);
    let labels = [], parts = false;
    const fits = () => labels.length > 0 && Templates.onlyParts(page.value, labels);
    const first = () => (parts ? boxes.querySelector('input') : page);
    const draw = () => {
      for (const x of boxes.querySelectorAll('input')) x.value = Templates.partOf(page.value, x.dataset.part);
      one.hidden = parts; boxes.hidden = !parts;
      swap.hidden = !fits();
      swap.textContent = parts ? 'Use one box' : 'Use separate boxes';
    };
    const show = () => { parts = fits(); draw(); };
    page.addEventListener('input', draw);
    return { el, show, first, setType: (type) => {
      labels = Templates.partsFor(type);
      clear(boxes).append(...labels.map(label => h('label', h('span.lab', label), h('input.f', { type: 'text', 'data-part': label, oninput: (e) => { page.value = Templates.setPart(page.value, label, e.target.value, labels); } }))));
      show();
    } };
  }

  // ---------------- a source ----------------
  /** Edit a source (sid), or describe a new one (sid null). done(fields) is given what was typed. defaults: { title: the words that were searched for, about: see templateForm } */
  function sourceForm(app, sid, defaults, done) {
    const t = app.tree, s = sid ? t.source(sid) : FT.blankSource('');
    const repo = t.repository(s.repo) || { name: '', address: '' };
    const from = Object.assign({}, defaults);
    const title = textBox(s.title || from.title, 'e.g. Parish register of Elmsworth, 1840–1862');
    // A type from another program's file that isn't in the list is offered too, so it isn't lost
    const type = h('select.f', [''].concat(TYPES, s.type && !TYPES.includes(s.type) ? [s.type] : []).map(x => h('option', { value: x, selected: x === s.type }, x || 'Unspecified')));
    const author = textBox(s.author, 'Author or creator');
    const publ = textBox(s.publ, 'Publisher, place and year, or website name');
    const names = h('datalist#ft-repos', Object.values(t.data.repositories).map(r => h('option', { value: r.name })));
    const repoName = textBox(repo.name, 'Archive, library, website or person');
    repoName.setAttribute('list', 'ft-repos');
    const repoAddress = textBox(repo.address, 'Address (optional)');
    // The one in the tree with this name; two may have the same, and then the source stays with its own
    const repoCalled = (name) => { const called = (r) => !!r && FT.sameLine(r.name, name), own = t.repository(s.repo); return !name ? null : called(own) ? own : Object.values(t.data.repositories).find(called); };
    repoName.addEventListener('change', () => { const r = repoCalled(v(repoName)); if (r) repoAddress.value = oneLine(r.address); });
    const callno = textBox(s.callno, 'Reference number, shelf mark or film number');
    const text = bigBox(s.text, 'Full text, if short', 3);
    const other = textBox(s.other, 'Subtitle, translator, volume or series');
    const quality = qualityBox(s.quality);
    const notes = FT.V.noteBox(t, s.notes.length > 1 ? s.notes.join('\n\n') : s.notes[0], { of: sid, label: 'Comments about the source', placeholder: 'Reliability, missing parts, how you obtained it…', rows: 2, was: s.notes,
      lines: s.notes.length > 1 ? s.notes.flatMap((x, i) => [...(i ? [{ list: '', runs: [] }] : []), ...(t.noteLines(x, sid) || FT.RichText.fromText(x))]) : null });
    const v = typed;
    // A template fills in these boxes. What was typed in it is there again if it is opened again from this form
    const filled = { title, author, publ, other, repoName, repoAddress, callno };
    let used = { key: '', values: {} };
    const useTemplate = () => templateForm(app, used, from.about, async (boxes, now) => {
      const held = repoCalled((boxes.repoName || '').trim());
      if (held && !boxes.repoAddress) boxes.repoAddress = oneLine(held.address); // as the box shows it: a template doesn't ask for the address, and leaving it empty would remove it
      const over = Object.keys(filled).filter(k => v(filled[k]) && v(filled[k]) !== boxes[k] && v(filled[k]) !== (used.boxes || {})[k] && !(k === 'title' && !sid && v(title) === from.title)); // (the title may be only what was searched for)
      if (over.length && !(await FT.UI.confirm('Replace what is in the form?', 'The type, title, author, publisher and repository will be replaced. The quality, text and comments are kept.', 'Replace'))) return;
      type.value = boxes.type;
      for (const k of Object.keys(filled)) filled[k].value = boxes[k];
      used = Object.assign({ boxes }, now);
      title.focus();
    });
    /** A change to a repository that other sources may share is asked about first. Returns false to stay open until that is answered. */
    let agreed = null;
    const askRepository = (f) => {
      const had = t.repository(s.repo), name = f.repoName.trim(), held = repoCalled(name), key = JSON.stringify([f.repoName, f.repoAddress]);
      if (agreed && agreed.key === key) { Object.assign(f, agreed.fields); return true; }
      const ask = (title, message, choices) => {
        FT.UI.choose(title, message, [{ key: 'cancel', label: 'Cancel' }, ...choices]).then((r) => {
          const c = choices.find(x => x.key === r);
          if (c) { agreed = { key, fields: c.fields }; form.finish(); } else repoName.focus();
        });
        return false;
      };
      const others = (r) => Object.values(t.data.sources).filter(x => x.repo === r.id && x !== s).length, n = (k) => (k === 1 ? '1 other source' : k + ' other sources');
      if (held && f.repoAddress && held.address && !FT.sameLine(held.address, f.repoAddress) && others(held)) {
        return ask('Change the repository\'s address?', `"${oneLine(held.name)}" already has the address:\n${held.address}\n\n${n(others(held))} ${others(held) === 1 ? 'uses' : 'use'} this repository, so changing the address changes it there too.`,
          [{ key: 'keep', label: 'Keep the address', fields: { repoAddress: held.address }, primary: true }, { key: 'change', label: 'Change the address', fields: {} }]);
      }
      if (had && name && !held && ((had.extra || []).length || (had.changeExtra || []).length)) {
        return ask('Rename the repository?', `"${oneLine(had.name)}" has other details, such as a phone number or notes.\n\nDo you want to rename it to "${name}" and keep them, or use a different repository?` + (others(had) ? `\n\n${n(others(had))} ${others(had) === 1 ? 'uses' : 'use'} it too.` : ''),
          [{ key: 'new', label: 'Use a different repository', fields: {} }, { key: 'rename', label: 'Rename', fields: { repoRename: true }, primary: true }]);
      }
      return true;
    };
    const form = formDialog(app, {
      title: sid ? 'Edit source' : 'New source', what: sid ? 'this source' : 'the new source', okLabel: sid ? 'Save' : 'Create source', focus: title, existing: !!sid,
      help: (key) => HELP[key](sortOfSource(type.value)),
      body: [names,
        h('div.src-tpl', h('button.btn', { type: 'button', onclick: useTemplate }, 'Use a template…'), h('span.muted', 'Fills in the boxes below for a census, certificate, headstone, book and so on.')),
        h('div.src-two', row('Type', type, 'type'), row('Quality', quality, 'quality')), row('Title', title, 'title'), row('Author', author, 'author'), row('Other details', other, 'other'), row('Publisher', publ, 'publ'),
        h('div.src-two', row('Repository', repoName, 'repoName'), row('Call number', callno, 'callno')), row('Repository address', repoAddress, 'repoAddress'),
        row('Text from the source', text, 'text'), noteRow('Comments about the source', notes, 'notes')],
      read: () => ({ type: type.value, quality: quality.value, title: v(title), author: v(author), publ: v(publ), repoName: v(repoName), repoAddress: v(repoAddress), callno: v(callno), other: v(other), text: v(text),
        notes: !notes.changed() ? s.notes : [notes.text()].filter(Boolean), noteFormats: notes.formats() }),
      save: (f) => {
        if (!f.title && !f.author && !f.text) { toast('Enter a title for the source', true); title.focus(); return false; }
        if (f.repoAddress && !f.repoName.trim()) { toast('Enter a repository name for this address', true); repoName.focus(); return false; }
        return askRepository(f) && done(f);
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
  /** What the tree knows about what a source is for, to fill in a template with (see Templates.known) */
  function aboutPart(t, pid, ref) {
    const name = (p) => (p ? FT.formatName(t.primaryName(p)) : ''), shown = (e) => e && { type: e.type, date: Dates.display(e.date || ''), year: Dates.year(e.date) ? String(Dates.year(e.date)) : '', place: e.place || '' };
    const fam = t.family(ref.owner) || (t.spouseFamilies(pid).length === 1 ? t.spouseFamilies(pid)[0].family : null), two = fam ? [fam.husband, fam.wife].map(id => name(t.person(id))).filter(Boolean) : [];
    return { name: name(t.person(pid)), couple: two.length === 2 ? two.join(' and ') : '', event: ref.part === 'event' ? shown(t.citedPart(ref)) : null,
      own: (type) => shown((type === 'MARR' ? (fam ? fam.events : []) : t.person(pid).events).find(e => e.type === type)) };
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
    const page = textBox(c.page, 'e.g. page 12, entry 4'), entry = entryParts(page);
    const refn = textBox(c.refn, 'Your own number for it');
    const date = FT.dateInput(c.date, false, 'Date it was recorded');
    const quality = qualityBox(c.quality);
    let given = ''; // the quality filled in from the chosen source, until someone picks another
    const text = bigBox(opts.note ? opts.note.text : c.text, 'Relevant text from the source', opts.note ? 6 : 3);
    const note = FT.V.noteBox(t, c.note, { of: opts.ref && opts.ref.owner, label: 'Comments', placeholder: 'Your notes about this evidence', rows: 2 });
    const pictures = pictureBox(app, c.media);
    const rest = opts.note ? bigBox('', 'Leave blank to remove the note completely', 2) : null;

    // ---- choosing the source: type to search, or describe a new one
    const pickWrap = h('div.src-pick');
    const find = h('input.f', { type: 'text', placeholder: 'Type part of the title or author…' });
    const list = h('div.picker-list');
    const matches = () => searchSources(t, find.value);
    const drawList = () => {
      const found = matches();
      clear(list).append(...found.slice(0, 50).map(s => h('div.item', { ...FT.UI.act(() => choose({ id: s.id })) }, h('span', footnote(t, s)))));
      if (!found.length) list.appendChild(h('div.item.muted', Object.keys(t.data.sources).length ? 'No matches. Use "New source…" to add one.' : 'No sources yet. Use "New source…" to add one.'));
    };
    find.addEventListener('input', drawList);
    find.addEventListener('keydown', (e) => { const f = matches(); if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && f.length) { e.preventDefault(); choose({ id: f[0].id }); } });
    const newSource = () => sourceForm(app, null, { title: find.value.trim(), about: aboutPart(t, pid, parts[+target.value].ref) }, (fields) => { choose({ fields }); });
    const last = app.lastCitation && t.source(app.lastCitation.source) ? app.lastCitation : null;
    const useLast = () => {
      choose({ id: last.source });
      page.value = last.page || ''; entry.show(); refn.value = last.refn || ''; date.set(last.date); quality.value = last.quality || '';
      if (!opts.note) text.value = last.text || '';
      note.set(last.note);
      pictures.set(app.lastPictures || []);
    };
    const drawPick = () => {
      clear(pickWrap);
      const s = chosen && (chosen.id ? t.source(chosen.id) : chosen.fields);
      entry.setType(s ? s.type : '');
      if (chosen) {
        pickWrap.appendChild(h('div.src-chosen', h('span', footnote(t, s), chosen.id ? null : h('span.tagpill', 'new')), h('button.btn.small', { type: 'button', onclick: () => { chosen = null; drawPick(); find.focus(); } }, 'Change…')));
        return;
      }
      pickWrap.append(h('div.form-row', find, h('button.btn', { type: 'button', onclick: newSource }, 'New source…'),
        last ? h('button.btn', { type: 'button', title: 'Use the same source and details as last time: ' + t.sourceTitle(last.source), onclick: useLast }, 'Use last source') : null), list);
      drawList();
    };
    const choose = (x) => {
      chosen = x;
      if (quality.value === given) quality.value = given = (x.id ? t.source(x.id) : x.fields).quality || '';
      drawPick(); entry.first().focus();
    };
    drawPick();

    const v = typed;
    const read = () => {
      const when = date.get();
      const out = Object.assign({}, c, { source: chosen && chosen.id, page: v(page), refn: v(refn), date: when, quality: quality.value, text: v(text), note: note.text() });
      if (when !== Dates.normalize(c.date || '')) delete out.datePhrase;
      return { cite: out, to: +target.value, fields: chosen && chosen.fields, rest: rest ? v(rest) : '', pictures: pictures.list(), formats: note.formats() };
    };
    formDialog(app, {
      title: opts.note ? 'Move note to a source' : changing ? 'Edit source details' : 'Add a source for ' + ownerText(t, pid),
      what: 'this source', okLabel: opts.note ? 'Move to source' : changing ? 'Save' : 'Add source', focus: chosen ? entry.first() : find, existing: changing,
      body: [row('Source for', target), h('div.src-row', h('span.lab', 'Source'), pickWrap),
        entry.el, h('div.src-three', row('Entry date', date.el), row('Quality', quality), row('Reference', refn)),
        row(opts.note ? 'Text from the source (from the note)' : 'Text from the source', text), noteRow('Comments', note),
        h('div.src-row', h('span.lab', 'Photos and files'), pictures.el), rest ? row('Text to keep as a note', rest) : null].filter(Boolean),
      read,
      save: ({ cite, to, fields, rest: keep, pictures: pics, formats }) => {
        if (!chosen) { toast('Choose a source or add a new one', true); find.focus(); return false; }
        if (pictures.copying()) { toast('Wait until the files have been copied', true); return false; }
        const ref = parts[to].ref;
        t.change(opts.note ? 'Move note to a source' : changing ? 'Edit source details' : 'Add source', () => {
          if (fields) cite.source = t.addSource(fields);
          t.setNoteFormats(formats, changing ? opts.ref.owner : ref.owner);
          if (changing) t.updateCitation(opts.ref, opts.index, cite, ref, pics); else t.addCitation(ref, cite, pics);
          if (opts.note) opts.note.put(keep);
        });
        const { extra, media, ...plain } = cite;
        app.lastCitation = plain;
        app.lastPictures = pictures.files();
      },
    });
  }

  /** The pictures and other files in the form for one use of a source. Nothing in the tree changes until the form is saved.
   * list(): for tree.addCitation; files(): the same as plain files, to use again elsewhere. */
  function pictureBox(app, links) {
    const t = app.tree;
    let pics = (links || []).filter(l => t.data.media[l.id]).map(l => ({ id: l.id, extra: l.extra }));
    let copying = false;
    const rec = (x) => (x.id ? t.data.media[x.id] : x), el = h('div');
    const draw = () => clear(el).append(
      ...(pics.length ? [h('div.photo-grid', pics.map(x => h('div.photo-tile.src-pic', FT.V.photoImg(app, rec(x), 'thumb'),
        h('div.photo-cap', rec(x).title || FT.MediaFiles.name(rec(x).file)),
        h('button.src-pic-off', { type: 'button', title: 'Remove this file', 'aria-label': 'Remove this file', onclick: () => { pics = pics.filter(y => y !== x); draw(); } }, '×'))))] : []),
      h('button.btn.small', { type: 'button', disabled: copying, onclick: async () => {
        copying = true; draw();
        let files = null;
        try { files = await app.pickPictures(); } finally { copying = false; }
        if (files) pics = pics.concat(files.filter(f => !pics.some(x => rec(x).file === f.file)));
        draw();
      } }, copying ? 'Copying files…' : '+ Add file…'), h('span.muted', ' For example, a picture of one line of a register. Add scans of the full source to the source itself.'));
    draw();
    return { el, copying: () => copying, set: (files) => { pics = files.slice(); draw(); }, list: () => pics, files: () => pics.map(rec).map(({ file, form, title }) => ({ file, form, title })) };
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
        return h('label.src-copy-row' + (has ? '.muted' : ''), box, h('span', x.label, has || other ? h('span.muted', has ? ' · already added' : ' · has this source with different details') : null));
      });
      const group = h('details.src-copy', { open: !!open }, h('summary', h('b', nameText(t, id)), h('span.muted', [' ', t.lifespan(id), what ? ' · ' + what : ''].join(''))), rows.length ? rows : h('div.muted', 'Nothing else available.'));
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
      title: 'Copy this source to…', what: 'your selection', okLabel: 'Copy',
      body: [h('div.src-chosen', h('span', footnote(t, t.source(c.source), c.page))),
        h('p.muted', 'Select everything else this source is evidence for. The page, text, comments and files are also copied, and each copy can be edited separately.'), groups, someone],
      read: () => boxes.filter(x => x.box.checked).map(x => x.ref),
      save: (refs) => {
        if (!refs.length) { toast('Select at least one item', true); return false; }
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
      if (!found.length) list.appendChild(h('div.item.muted', 'No matches.'));
    };
    find.addEventListener('input', drawList);
    const shown = (key, v) => (key === 'quality' ? QUALITY[+v][1].replace(/^\d = /, '') : v);
    const draw = () => {
      if (!other) { clear(area).append(h('div.src-row', h('span.lab', 'Choose the duplicate source. The closest matches are listed first.'), find, list)); drawList(); return; }
      const diffs = t.sourceDifferences(sid, other), n = used(other);
      const option = (d, value, text) => h('label.src-option', h('input', { type: 'radio', name: 'merge-' + d.key, checked: choices[d.key] === value, onchange: () => { choices[d.key] = value; } }), h('span', text));
      for (const d of diffs) if (!choices[d.key]) choices[d.key] = d.both ? 'both' : 'a';
      clear(area).append(
        h('div.src-row', h('span.lab', 'Merge and remove'), h('div.src-chosen', h('span', footnote(t, t.source(other)), h('span.muted', ' · ' + times(n))),
          h('button.btn.small', { type: 'button', onclick: () => { other = null; choices = {}; draw(); find.focus(); } }, 'Change…'))),
        diffs.length ? h('p', 'These details are different. Choose which to keep:') : h('p', 'There are no conflicting details.'),
        ...diffs.map(d => h('fieldset.src-diff', { 'data-key': d.key }, h('legend', d.label), option(d, 'a', shown(d.key, d.a)), option(d, 'b', shown(d.key, d.b)), d.both ? option(d, 'both', h('i', 'Keep both')) : null)),
        h('p.muted', 'Comments and files from both are kept, along with details found in only one.' + (n ? ` ${n === 1 ? 'The person or event' : 'All ' + n + ' people and events'} using it will use the merged source.` : '')));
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
        c.note ? FT.V.note(t, c.note, ref.owner, '.muted') : null,
        t.photos(c).length ? h('div.photo-grid.src-pics', t.photos(c).map(ph => h('button.photo-tile', { title: ph.rec.title || FT.MediaFiles.name(ph.rec.file), onclick: () => app.viewPhoto({ ref, index }, ph.id) },
          FT.V.photoImg(app, ph.rec, 'thumb'), h('div.photo-cap', ph.rec.title || '')))) : null,
        h('div.src-tools',
          h('button.btn.small', { onclick: () => citeForm(app, pid, { ref, index }) }, 'Edit…'), ' ',
          h('button.btn.small', { title: 'Copy this source and its details to other events or people', onclick: () => copyForm(app, pid, ref, index) }, 'Copy to…'), ' ',
          h('button.btn.small', { onclick: () => open(app, c.source) }, 'View source'), ' ',
          h('button.btn.small', { title: 'Remove this source from here. It stays in the list of sources.', onclick: () => { t.removeCitation(ref, index); toast('Source removed — Ctrl+Z to undo'); } }, 'Remove'))))
        : h('div.muted', 'No sources yet. Add one to record where you found this information.'));
  }

  /** The small mark beside an event that says it has sources, or offers to add one. */
  function mark(app, pid, ref) {
    const n = (app.tree.citedPart(ref).citations || []).length;
    if (!n) return h('button.src-mark.none', { title: 'Add a source for this', onclick: () => citeForm(app, pid, { ref }) }, '+ source');
    return h('button.src-mark', { title: 'View ' + (n === 1 ? 'the source' : 'the sources') + ' for this', onclick: () => {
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
        h('p', 'A source is where information came from, such as a register, certificate, book, letter or interview.'),
        h('p', 'Add one here, or use "+ source" next to an event on the Individual page.')));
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
        Object.keys(t.data.sources).length > 1 ? h('button.btn.small', { style: { marginLeft: '6px' }, title: 'Merge with a duplicate source', onclick: () => mergeForm(app, s.id) }, 'Merge…') : null,
        h('button.btn.small.danger', { style: { marginLeft: '6px' }, onclick: async () => {
        const n = used.length;
        if (await FT.UI.confirm('Delete source', `Delete "${t.sourceTitle(s)}"?` + (n ? `\n\nIt is used in ${n} place${n > 1 ? 's' : ''} and will be removed from ${n > 1 ? 'all of them' : 'it'}, along with the details entered there.` : '') + '\n\nYou can undo this with Ctrl+Z.', 'Delete', true)) t.deleteSource(s.id);
      } }, 'Delete…')),
      h('div.src-title', t.sourceTitle(s)),
      h('table.facts', fact('Type', s.type), fact('Quality', s.quality && QUALITY[+s.quality][1].slice(4)), fact('Author', s.author), fact('Other details', s.other), fact('Publisher', s.publ), fact('Repository', repo && [repo.name, repo.address].filter(Boolean).join('\n')), fact('Call number', s.callno),
        fact('Short title', s.abbr !== s.title && s.abbr), fact('Text from the source', s.text), s.notes.length ? h('tr', h('th', 'Comments'), h('td', s.notes.map(x => FT.V.note(t, x, s.id)))) : null)),
    h('div.panel', h('h3', 'Photos and files', h('button.btn.small', { onclick: () => app.addPhotos(s.id) }, '+ Add')),
      photos.length ? h('div.photo-grid', photos.map(ph => h('button.photo-tile', { title: ph.rec.title || FT.MediaFiles.name(ph.rec.file), onclick: () => app.viewPhoto(s.id, ph.id) }, FT.V.photoImg(app, ph.rec, 'thumb'), h('div.photo-cap', ph.rec.title || ''))))
        : h('div.muted', 'No photos or files yet.')),
    h('div.panel', h('h3', 'Used for (' + used.length + ')'),
      used.length ? used.map(u => h('div.rel', owner(u), h('span.muted', ' · ' + u.label + (u.citation.page ? ', ' + u.citation.page : '') + (t.photos(u.citation).length ? ', with a file' : '')))) : h('div.muted', 'Not used yet. You can add it from a person\'s Individual page.'))];
  }

  FT.Sources = { panel, mark, moveNote, citeForm, open, count: (t, pid) => usesFor(t, pid).length, formDialog };
  FT.Views.sources = { label: 'Sources', icon: '📖', render };
})(window);
