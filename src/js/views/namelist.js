/* views/namelist.js — everyone in a table. Click any column heading to sort by it
 * (dates sort in true date order); shift-click adds a second sort. Filters by name,
 * soundex, years, place and sex, or by an advanced search. */
(function (root) {
  'use strict';
  const FT = root.FT;
  const { h, fold, soundex, act } = FT.UI;
  const Dates = FT.Dates;

  // How a column writes names and dates. Sorting and exporting use them as they are in the tree; the screen follows the settings.
  const PLAIN = { name: (t, p) => t.displayName(p), full: (n) => FT.formatName(n), surname: (s) => s, date: (d) => Dates.display(d, 'dmy') };
  const SCREEN = { name: FT.UI.nameText, full: FT.UI.otherName, surname: FT.UI.surnameText, date: (d) => Dates.display(d) };

  const byNumber = new Intl.Collator(undefined, { numeric: true }).compare; // 9, 10, 100
  function ev(t, p, type) { return t.event(p, type); }
  function firstMarriage(t, p) {
    const ms = [];
    for (const sf of t.spouseFamilies(p.id)) { const m = t.event(sf.family, 'MARR'); if (m) ms.push({ m, sf }); }
    ms.sort((a, b) => Dates.compare(a.m.date, b.m.date));
    return ms[0] || null;
  }
  // Family events of the given types across all of a person's partnerships, in date order
  const MARR_EVENTS = ['ENGA', 'MARB', 'MARL', 'DIV', 'SEP', 'ANUL'];
  function familyEvents(t, p, types) {
    const out = [];
    for (const sf of t.spouseFamilies(p.id)) for (const e of sf.family.events) if (types.includes(e.type)) out.push({ e, sf });
    out.sort((a, b) => Dates.compare(a.e.date, b.e.date));
    return out;
  }
  /** "Silas Whitmore, 1986, Port Sable": who comes first, so a narrow column still says who. */
  function eventLine(t, { e, sf }, label, say) {
    return [sf.spouse ? say.name(t, sf.spouse) : 'Unknown spouse', label ? FT.eventLabel(e) : '', say.date(e.date), e.place].filter(Boolean).join(', ');
  }
  // A parent whose sex is unknown or other counts by the slot they are in (first slot = father)
  function parentsNamed(t, p, which, say) {
    const pf = t.primaryParents(p.id);
    if (!pf) return '';
    const pick = [[pf.father, 'M'], [pf.mother, 'F']].filter(([x, slotSex]) => x && (x.sex === 'M' || x.sex === 'F' ? x.sex : slotSex) === (which === 'father' ? 'M' : 'F'));
    return pick.map(([x]) => say.name(t, x)).join('; ');
  }

  const yes = (b) => b ? 'Yes' : '';
  const STD_PERSON = ['BIRT', 'CHR', 'DEAT', 'BURI'];
  // The best of these events, if it has a date or a place to show
  function firstOf(t, owner, types) {
    const e = t.firstEvent(owner, types);
    return e && (e.date || e.place) ? e : null;
  }
  // A person's partnerships, the one married first first (undated ones after)
  function partnerships(t, p) {
    return t.spouseFamilies(p.id).map((sf, i) => ({ sf, i, m: t.event(sf.family, 'MARR') }))
      .sort((a, b) => (a.m && b.m ? Dates.compare(a.m.date, b.m.date) : a.m ? -1 : b.m ? 1 : 0) || a.i - b.i).map(x => x.sf);
  }
  const rawLines = (o) => (o.extra || []).concat(...(o.events || []).map(e => e.extra || []));
  const hasNotes = (o) => !!((o.notes && o.notes.length) || (o.events || []).some(e => e.note));
  const hasSources = (o) => [o, ...(o.names || []), ...(o.events || [])].some(x => x.citations && x.citations.length) || rawLines(o).some(l => /^\d+ SOUR\b/.test(l));
  const namesOfType = (p, type, say) => p.names.filter(n => n.type === type).map(say.full).filter(Boolean).join('; ');
  // Birth, else christening, else marriage, else death, else burial
  /** The letter someone is under: that of their surname, or "#" if they have none or it starts with something else */
  function letterOf(t, p) {
    const c = fold(t.primaryName(p).surname).charAt(0).toUpperCase();
    return /^[A-Z]$/.test(c) ? c : '#';
  }

  function bmd(t, p) {
    const b = firstOf(t, p, ['BIRT', 'CHR']);
    if (b) return b;
    const m = firstMarriage(t, p);
    if (m && (m.m.date || m.m.place)) return m.m;
    return firstOf(t, p, ['DEAT', 'BURI']);
  }
  // Contact details: an address, phone, email or web site on the person, or in one of their Residences
  let contactCache = new WeakMap();
  function contact(p) {
    if (contactCache.has(p)) return contactCache.get(p);
    const c = {};
    const groups = [p.extra || []].concat(p.events.filter(e => e.type === 'RESI').map(e => e.extra || []));
    for (const ls of groups) {
      const base = Math.min(...ls.map(l => parseInt(l, 10)).filter(n => !isNaN(n)));
      let addr = null;
      for (const l of ls) {
        const m = /^(\d+) (\S+) ?(.*)$/.exec(l);
        if (!m) continue;
        const lv = +m[1] - base, tag = m[2], val = m[3];
        if (lv === 0) {
          addr = null;
          if (tag === 'ADDR' && !c.addr) addr = c.addr = { lines: val ? [val] : [] };
          else if (tag === 'PHON') c.phone = c.phone || val;
          else if (tag === 'EMAIL' || tag === '_EMAIL') c.email = c.email || val;
          else if (tag === 'WWW' || tag === '_URL') c.url = c.url || val;
        } else if (addr && lv === 1) {
          if (tag === 'CONT') addr.lines.push(val);
          else if (tag === 'CONC' && addr.lines.length) addr.lines[addr.lines.length - 1] += val;
          else addr[tag] = val;
        }
      }
    }
    const a = c.addr || { lines: [] };
    const out = { name: a._NAME || '', street: a.ADR1 || a.lines[0] || '', street2: a.ADR2 || (a.ADR1 ? '' : a.lines[1] || ''),
      city: a.CITY || '', state: a.STAE || '', post: a.POST || '', country: a.CTRY || '', phone: c.phone || '', email: c.email || '', url: c.url || '' };
    contactCache.set(p, out);
    return out;
  }
  function ageAtFirstMarriage(t, p) {
    const m = firstMarriage(t, p), b = t.birth(p);
    const a = m && b ? Dates.ageBetween(b.date, m.m.date) : null;
    return a && a.years >= 0 ? a.years : '';
  }
  function marriageStatus(t, f) {
    const ends = f.events.filter(e => ['DIV', 'ANUL', 'SEP'].includes(e.type)).sort((a, b) => Dates.compare(a.date, b.date));
    if (ends.length) return { DIV: 'Divorced', ANUL: 'Annulled', SEP: 'Separated' }[ends[ends.length - 1].type];
    return f.notMarried ? 'Not married' : t.event(f, 'MARR') ? 'Married' : '';
  }
  const C = (group, label, kind, get, more) => Object.assign({ group, label, kind, get }, more || {});
  const perFamily = (t, p, fn) => partnerships(t, p).map(sf => fn(sf)).filter(Boolean).join('; ');

  // Each column: group (for the Columns… list), label, kind (name|text|date|num|id), get(tree, person, say).
  // Those that write names have `names: true`, and use `say` (PLAIN or SCREEN) for them.
  // The keys are saved in each user's settings, so keep existing ones.
  const COLS = {
    name: C('General', 'Name', 'name'),
    id: C('General', 'ID', 'id', (t, p) => p.id),
    sex: C('General', 'Sex', 'text', (t, p) => p.sex === 'U' ? '' : p.sex),
    bmdLabel: C('General', 'Birth/Mar/Death event', 'text', (t, p) => { const e = bmd(t, p); return e ? FT.eventLabel(e) : ''; }),
    bmdDate: C('General', 'Birth/Mar/Death date', 'date', (t, p) => (bmd(t, p) || {}).date),
    bmdPlace: C('General', 'Birth/Mar/Death place', 'text', (t, p) => (bmd(t, p) || {}).place),
    kids: C('General', 'Children', 'num', (t, p) => t.allChildren(p.id).length || ''),

    surname: C('Names', 'Surname', 'text', (t, p, say) => say.surname(t.primaryName(p).surname), { names: true }),
    surnameSdx: C('Names', 'Soundex (surname)', 'text', (t, p) => soundex(t.primaryName(p).surname)),
    given: C('Names', 'Given names', 'text', (t, p) => t.primaryName(p).given),
    givenSdx: C('Names', 'Soundex (given)', 'text', (t, p) => soundex((t.primaryName(p).given || '').split(/\s+/)[0])),
    nick: C('Names', 'Nicknames', 'text', (t, p) => (p.nicks || []).join(', ')),
    prefix: C('Names', 'Prefix', 'text', (t, p) => t.primaryName(p).prefix),
    suffix: C('Names', 'Suffix', 'text', (t, p) => t.primaryName(p).suffix),
    title: C('Names', 'Title (nobility etc.)', 'text', (t, p) => p.title),
    phonetic: C('Names', 'Name (phonetic)', 'text', (t, p, say) => namesOfType(p, 'phonetic', say), { names: true }),
    romanized: C('Names', 'Name (romanized)', 'text', (t, p, say) => namesOfType(p, 'romanized', say), { names: true }),
    married: C('Names', 'Married name', 'text', (t, p, say) => namesOfType(p, 'married', say), { names: true }),
    aka: C('Names', 'Also known as', 'text', (t, p, say) => namesOfType(p, 'aka', say), { names: true }),

    birthDate: C('Events', 'Birth date', 'date', (t, p) => (ev(t, p, 'BIRT') || {}).date),
    birthPlace: C('Events', 'Birth place', 'text', (t, p) => (ev(t, p, 'BIRT') || {}).place),
    chrDate: C('Events', 'Christening date', 'date', (t, p) => (ev(t, p, 'CHR') || {}).date),
    chrPlace: C('Events', 'Christening place', 'text', (t, p) => (ev(t, p, 'CHR') || {}).place),
    bcDate: C('Events', 'Birth or christening date', 'date', (t, p) => (firstOf(t, p, ['BIRT', 'CHR']) || {}).date),
    bcPlace: C('Events', 'Birth or christening place', 'text', (t, p) => (firstOf(t, p, ['BIRT', 'CHR']) || {}).place),
    deathDate: C('Events', 'Death date', 'date', (t, p) => (ev(t, p, 'DEAT') || {}).date),
    deathPlace: C('Events', 'Death place', 'text', (t, p) => (ev(t, p, 'DEAT') || {}).place),
    cause: C('Events', 'Cause of death', 'text', (t, p) => (ev(t, p, 'DEAT') || {}).cause),
    age: C('Events', 'Age at death/burial', 'num', (t, p) => { const b = t.birth(p), d = t.death(p); const a = b && d ? Dates.ageBetween(b.date, d.date) : null; return a && a.years >= 0 ? a.years : ''; }),
    burialDate: C('Events', 'Burial date', 'date', (t, p) => (ev(t, p, 'BURI') || {}).date),
    burialPlace: C('Events', 'Burial place', 'text', (t, p) => (ev(t, p, 'BURI') || {}).place),
    dbDate: C('Events', 'Death or burial date', 'date', (t, p) => (firstOf(t, p, ['DEAT', 'BURI']) || {}).date),
    dbPlace: C('Events', 'Death or burial place', 'text', (t, p) => (firstOf(t, p, ['DEAT', 'BURI']) || {}).place),
    otherEvents: C('Events', 'Has other events', 'text', (t, p) => yes(p.events.some(e => !STD_PERSON.includes(e.type)))),

    father: C('Family', 'Father', 'text', (t, p, say) => parentsNamed(t, p, 'father', say), { names: true }),
    mother: C('Family', 'Mother', 'text', (t, p, say) => parentsNamed(t, p, 'mother', say), { names: true }),
    nParents: C('Family', 'Number of parents', 'num', (t, p) => new Set(t.parentFamilies(p.id).flatMap(pf => [pf.father, pf.mother]).filter(Boolean).map(x => x.id)).size || ''),
    nFamilies: C('Family', 'Number of families', 'num', (t, p) => t.spouseFamilies(p.id).length || ''),
    neverMarried: C('Family', 'Never married', 'text', (t, p) => yes(p.neverMarried)),

    marriages: C('Marriage', 'Marriages', 'text', (t, p, say) => familyEvents(t, p, ['MARR']).map(x => eventLine(t, x, false, say))
      .concat(t.spouseFamilies(p.id).filter(sf => sf.family.notMarried && !t.event(sf.family, 'MARR')).map(sf => (sf.spouse ? say.name(t, sf.spouse) : 'Unknown partner') + ', not married')).join('; '), { sortBy: 'marrDate', names: true }),
    marrDate: C('Marriage', 'First marriage date', 'date', (t, p) => { const m = firstMarriage(t, p); return m ? m.m.date : ''; }),
    marrPlace: C('Marriage', 'First marriage place', 'text', (t, p) => { const m = firstMarriage(t, p); return m ? m.m.place : ''; }),
    marrAge: C('Marriage', 'Age at first marriage', 'num', ageAtFirstMarriage),
    spouse: C('Marriage', 'Spouse(s)', 'text', (t, p, say) => perFamily(t, p, sf => sf.spouse && say.name(t, sf.spouse)), { names: true }),
    spouseSurname: C('Marriage', 'Spouse surname(s)', 'text', (t, p, say) => perFamily(t, p, sf => sf.spouse && say.surname(t.primaryName(sf.spouse).surname)), { names: true }),
    marrType: C('Marriage', 'Marriage type', 'text', (t, p) => perFamily(t, p, sf => sf.family.notMarried ? 'Not married' : (t.event(sf.family, 'MARR') || {}).value)),
    marrStatus: C('Marriage', 'Marriage status', 'text', (t, p) => perFamily(t, p, sf => marriageStatus(t, sf.family))),
    marrEvents: C('Marriage', 'Marriage events', 'text', (t, p, say) => familyEvents(t, p, MARR_EVENTS).map(x => eventLine(t, x, true, say)).join('; '), { sortBy: 'marrEventDate', names: true }),
    marrEventDate: C('Marriage', 'Marriage event date', 'date', (t, p) => { const x = familyEvents(t, p, MARR_EVENTS)[0]; return x ? x.e.date : ''; }, { hidden: true }),
    marrOther: C('Marriage', 'Has other marriage events', 'text', (t, p) => yes(t.spouseFamilies(p.id).some(sf => sf.family.events.some(e => e.type !== 'MARR')))),
    noKids: C('Marriage', 'Had no children', 'text', (t, p) => yes(t.spouseFamilies(p.id).some(sf => sf.family.events.some(e => e.type === 'NCHI' && String(e.value).trim() === '0')))),
    sameSex: C('Marriage', 'Same-sex couple', 'text', (t, p) => yes(t.spouseFamilies(p.id).some(sf => sf.spouse && p.sex !== 'U' && sf.spouse.sex === p.sex))),
    marrNotes: C('Marriage', 'Has marriage notes', 'text', (t, p) => yes(t.spouseFamilies(p.id).some(sf => hasNotes(sf.family)))),
    marrSources: C('Marriage', 'Has marriage sources', 'text', (t, p) => yes(t.spouseFamilies(p.id).some(sf => hasSources(sf.family)))),

    living: C('Record', 'Living', 'text', (t, p) => ({ living: 'Yes', unknown: 'Unknown' })[t.livingStatus(p)] || ''),
    private: C('Record', 'Private', 'text', (t, p) => yes(p.private)),
    refn: C('Record', 'ID number', 'text', (t, p) => p.refn, { numbers: true }),
    fsid: C('Record', 'FamilySearch ID', 'text', (t, p) => p.fsid),
    hasFsid: C('Record', 'Has FamilySearch ID', 'text', (t, p) => yes(p.fsid)),
    description: C('Record', 'Physical description', 'text', (t, p) => p.description),
    hasNotes: C('Record', 'Has notes', 'text', (t, p) => yes(hasNotes(p))),
    hasSources: C('Record', 'Has sources', 'text', (t, p) => yes(hasSources(p))),
    hasPhotos: C('Record', 'Has photos', 'text', (t, p) => yes(t.mainPhoto(p))),
    hasFiles: C('Record', 'Has documents, sound or video', 'text', (t, p) => yes(t.photos(p).some(x => FT.MediaFiles.kind(x.rec) !== 'photo'))),
    tags: C('Record', 'Tags', 'text', (t, p) => (p.tags || []).join('; ')),
    changed: C('Record', 'Last changed', 'text', (t, p) => FT.Dates.localDay(p.changed)),

    contactName: C('Contact', 'Contact name', 'text', (t, p) => contact(p).name),
    street: C('Contact', 'Street', 'text', (t, p) => contact(p).street),
    street2: C('Contact', 'Street 2', 'text', (t, p) => contact(p).street2),
    city: C('Contact', 'City', 'text', (t, p) => contact(p).city),
    state: C('Contact', 'State/province', 'text', (t, p) => contact(p).state),
    post: C('Contact', 'Postal code', 'text', (t, p) => contact(p).post),
    country: C('Contact', 'Country', 'text', (t, p) => contact(p).country),
    phone: C('Contact', 'Phone', 'text', (t, p) => contact(p).phone),
    email: C('Contact', 'Email', 'text', (t, p) => contact(p).email),
    url: C('Contact', 'Website', 'text', (t, p) => contact(p).url),
  };
  const DEFAULT_COLS = ['id', 'name', 'sex', 'birthDate', 'birthPlace', 'deathDate', 'deathPlace', 'age'];
  // The standard columns up to 2.3.0. Whoever hasn't changed them gets the ones above, once.
  const BMD_DEFAULT_COLS = ['id', 'name', 'sex', 'bmdLabel', 'bmdDate', 'bmdPlace', 'age'];
  // The standard columns up to 1.1.0. Whoever has these keeps them.
  const OLD_DEFAULT_COLS = ['name', 'sex', 'birthDate', 'birthPlace', 'deathDate', 'deathPlace', 'marriages', 'id'];

  function state(app) {
    const st = app.viewState.namelist || (app.viewState.namelist = {});
    if (!st.cols) { st.cols = DEFAULT_COLS.slice(); st.marrCols = st.lifeCols = true; }
    if (!st.lifeCols) { st.lifeCols = true; if (!st.widths && st.cols.join() === BMD_DEFAULT_COLS.join()) st.cols = DEFAULT_COLS.slice(); }
    if (!st.marrCols) { // show the new Marriages column once, even in a saved column layout
      st.marrCols = true;
      if (!st.cols.includes('marriages')) { const i = st.cols.indexOf('id'); st.cols.splice(i < 0 ? st.cols.length : i, 0, 'marriages'); }
    }
    st.cols = st.cols.filter(c => COLS[c] && !COLS[c].hidden);
    if (st.sort) st.sort = st.sort.filter(s => COLS[s.col]);
    if (!st.sort || !st.sort.length) st.sort = [{ col: 'name', dir: 1 }];
    if (!st.f) st.f = { text: '', soundex: false, from: '', to: '', yearOf: 'birth', place: '', sex: '', letter: '' };
    return st;
  }

  /** The filters above the list, as a function that says whether someone passes them */
  function filterFor(t, f) {
    const words = fold(f.text).split(/\s+/).filter(Boolean);
    const sx = f.soundex && words.length ? words.map(soundex) : null;
    const from = parseInt(f.from, 10), to = parseInt(f.to, 10);
    const placeQ = fold(f.place);
    const adv = f.adv && FT.Search.prepare(t, f.adv); // from the Advanced search window
    return (p) => {
      if (f.sex && p.sex !== f.sex) return false;
      if (adv && !adv.test(p)) return false;
      if (f.letter && letterOf(t, p) !== f.letter) return false;
      if (words.length) {
        if (sx) {
          const codes = p.names.flatMap(n => [n.surname, ...(n.given || '').split(/\s+/)]).map(soundex);
          // Soundex only knows A-Z: words in other scripts are looked for as typed
          if (!sx.every((c, i) => c ? codes.includes(c) : fold(p.names.map(n => n.given + ' ' + n.surname + ' ' + FT.formatName(n)).join(' ')).includes(words[i]))) return false;
        } else {
          const txt = FT.UI.fold([p.id, ...(p.nicks || []), ...p.names.flatMap(n => [n.prefix, n.given, n.surname, n.suffix, n.surnameFirst ? FT.formatName(n) : ''])].filter(Boolean).join(' '));
          if (!words.every(w => txt.includes(w))) return false;
        }
      }
      if (!isNaN(from) || !isNaN(to)) {
        const famEvs = () => t.spouseFamilies(p.id).flatMap(sf => sf.family.events);
        const evs = f.yearOf === 'death' ? [t.death(p)] : f.yearOf === 'marr' ? famEvs().filter(e => e.type === 'MARR')
          : f.yearOf === 'any' ? p.events.concat(famEvs()) : [t.birth(p)];
        const ys = evs.filter(Boolean).map(e => Dates.year(e.date)).filter(Boolean);
        if (!ys.some(y => (isNaN(from) || y >= from) && (isNaN(to) || y <= to))) return false;
      }
      if (placeQ) {
        const pl = p.events.map(e => e.place).concat(t.spouseFamilies(p.id).flatMap(sf => sf.family.events.map(e => e.place)));
        if (!pl.some(x => fold(x).includes(placeQ))) return false;
      }
      return true;
    };
  }
  /** The ids of the people the list shows with its filters as they are now */
  function listed(app) { return app.tree.people().filter(filterFor(app.tree, state(app).f)).map(p => p.id); }

  function render(app, el) {
    const t = app.tree;
    const st = state(app);
    const f = st.f;
    const save = () => { app.saveViewState(); app.render(); };
    contactCache = new WeakMap();

    // ---- rows with values for the columns that are shown or sorted by
    const needed = new Set(st.cols);
    for (const s of st.sort) needed.add(s.col);
    for (const c of [...needed]) if (COLS[c].sortBy) needed.add(COLS[c].sortBy);
    const rows = t.people().map(p => {
      const sn = t.sortName(p);
      const r = { p, nameKey: fold(sn.surname) + '\u0000' + fold(sn.given) };
      for (const c of needed) if (COLS[c].get) r[c] = COLS[c].get(t, p, PLAIN) ?? ''; // an age of 0 is not a blank
      return r;
    });

    // ---- filters
    const passes = filterFor(t, f), shown = rows.filter(r => passes(r.p));

    // ---- sort
    const cmp = (col, a, b) => { // always -1, 0 or 1, as ±2 is for blanks
      const c = COLS[col];
      if (c.sortBy) { // those without a date, but with something to show, come before the blanks
        const r = cmp(c.sortBy, a, b), full = (x) => (x[col] === '' || x[col] == null ? 0 : 1);
        return r || Math.sign(full(b) - full(a)) * 2;
      }
      if (c.kind === 'name') return a.nameKey < b.nameKey ? -1 : a.nameKey > b.nameKey ? 1 : 0;
      if (c.kind === 'id') return Math.sign(FT.idNum(a.p.id) - FT.idNum(b.p.id));
      const va = a[col], vb = b[col];
      const ea = va === '' || va == null, eb = vb === '' || vb == null;
      if (ea || eb) return ea && eb ? 0 : ea ? 2 : -2; // blanks always last (marked with ±2)
      if (c.kind === 'date') {
        const ka = Dates.sortKey(va), kb = Dates.sortKey(vb);
        if (ka == null || kb == null) return ka == null && kb == null ? fold(va).localeCompare(fold(vb)) : ka == null ? 2 : -2;
        return Math.sign(ka - kb);
      }
      if (c.kind === 'num') return Math.sign(va - vb);
      return c.numbers ? byNumber(fold(va), fold(vb)) : fold(va).localeCompare(fold(vb));
    };
    shown.sort((a, b) => {
      for (const s of st.sort.concat([{ col: 'name', dir: 1 }])) {
        const c = cmp(s.col, a, b);
        if (c === 2 || c === -2) return c; // blanks last regardless of direction
        if (c) return c * s.dir;
      }
      return FT.UI.byLife(t, a.p, b.p);
    });

    // ---- header and filters
    const letters = new Set(rows.map(r => letterOf(t, r.p)));
    const textIn = h('input', { type: 'text', placeholder: 'Name contains…', value: f.text, style: { width: '200px' } });
    textIn.addEventListener('input', debounce(() => { f.text = textIn.value; save(); restoreFocus(el, 'nl-text'); }, 250));
    textIn.dataset.focusKey = 'nl-text';
    const placeIn = h('input', { type: 'text', placeholder: 'Place contains…', value: f.place, style: { width: '170px' } });
    placeIn.addEventListener('input', debounce(() => { f.place = placeIn.value; save(); restoreFocus(el, 'nl-place'); }, 300));
    placeIn.dataset.focusKey = 'nl-place';
    const yr = (key, ph) => {
      const i = h('input.yr', { type: 'number', placeholder: ph, value: f[key] });
      i.dataset.focusKey = 'nl-' + key;
      i.addEventListener('input', debounce(() => { f[key] = i.value; save(); restoreFocus(el, 'nl-' + key); }, 400));
      return i;
    };

    el.appendChild(h('div.view-head', h('h1', 'Name List ', h('span.muted', { style: { fontSize: '.7em' } }, (shown.length === rows.length ? '' : shown.length + ' of ') + rows.length + (rows.length === 1 ? ' person' : ' people'))),
      h('div.tools',
        h('button.btn.small', { onclick: (e) => columnPicker(app, e.currentTarget, st) }, 'Columns…'),
        h('button.btn.small', { onclick: () => exportCsv(app, st, shown) }, 'Export list (CSV)…'))));

    el.appendChild(h('div.letters',
      h('button' + (f.letter ? '' : '.on'), { onclick: () => { f.letter = ''; save(); } }, 'All'),
      'ABCDEFGHIJKLMNOPQRSTUVWXYZ#'.split('').map(L => h('button' + (f.letter === L ? '.on' : ''), {
        title: L === '#' ? 'No surname, or one that doesn\'t start with A–Z' : null,
        disabled: !letters.has(L), onclick: () => { f.letter = f.letter === L ? '' : L; save(); },
      }, L))));

    el.appendChild(h('div.nl-filters',
      textIn,
      h('label', { title: 'Match names that sound alike (Smith/Smyth)' }, h('input', { type: 'checkbox', checked: f.soundex, onchange: (e) => { f.soundex = e.target.checked; save(); } }), ' Sounds like'),
      h('span.muted', '·'),
      h('select', { onchange: (e) => { f.yearOf = e.target.value; save(); } },
        [['birth', 'Birth'], ['marr', 'Marriage'], ['death', 'Death'], ['any', 'Any event']].map(([v, l]) => h('option', { value: v, selected: f.yearOf === v }, l))),
      yr('from', 'from'), h('span.muted', '–'), yr('to', 'to'),
      h('span.muted', '·'),
      placeIn,
      h('select', { onchange: (e) => { f.sex = e.target.value; save(); } },
        [['', 'Any sex'], ['M', 'Male'], ['F', 'Female'], ['X', 'Intersex / other'], ['U', 'Unknown']].map(([v, l]) => h('option', { value: v, selected: f.sex === v }, l))),
      h('button.btn.small', { title: 'Search using several conditions', onclick: () => FT.Find.advancedDialog(app, f.adv) }, 'Advanced search…'),
      (f.text || f.from || f.to || f.place || f.sex || f.letter || f.adv) ? h('button.btn.small', { onclick: () => { st.f = null; state(app); save(); } }, 'Clear filters') : null));

    if (f.adv) el.appendChild(h('div.nl-adv', h('span', h('b', 'Advanced search: '), FT.Search.describe(f.adv) + (f.adv.maybe ? ' (including possible date matches)' : '')),
      h('button.btn.small', { title: 'Remove the advanced search filter', onclick: () => { delete f.adv; save(); } }, 'Remove')));

    // ---- table
    const sortIdx = (col) => st.sort.findIndex(s => s.col === col);
    let justResized = false;
    const head = h('tr', st.cols.map(col => {
      const i = sortIdx(col);
      const th = h('th', {
        ...act((e) => {
          if (justResized) { justResized = false; return; }
          const cur = st.sort.find(s => s.col === col);
          if (e.shiftKey) {
            if (cur) cur.dir = -cur.dir;
            else st.sort.push({ col, dir: 1 });
            st.sort = st.sort.slice(-3);
          } else {
            st.sort = [{ col, dir: cur && st.sort[0].col === col ? -cur.dir : 1 }];
          }
          save();
          if (e.type === 'keydown') restoreFocus(el, 'th-' + col);
        }),
        role: 'columnheader', 'aria-sort': i < 0 ? null : st.sort[i].dir > 0 ? 'ascending' : 'descending', 'data-focus-key': 'th-' + col,
        title: 'Click to sort by ' + COLS[col].label.toLowerCase() + '. Shift-click to add as a second sort.',
      }, COLS[col].label, i >= 0 ? h('span.arrow', st.sort[i].dir > 0 ? '▲' : '▼', st.sort.length > 1 ? h('sub', String(i + 1)) : null) : null,
        h('span.col-resize', {
          title: 'Drag to resize · double-click to fit contents',
          onmousedown: (e) => startResize(e, col),
          ondblclick: (e) => { e.stopPropagation(); fitColumn(col); },
          onclick: (e) => e.stopPropagation(),
        }));
      return th;
    }));

    // ---- column widths: once any column has been resized, every column gets a fixed width
    const MIN_W = 40, NEW_W = 140;
    const colEls = {};
    const colgroup = h('colgroup', st.cols.map(col => (colEls[col] = h('col'))));
    const table = h('table.grid', colgroup, h('thead', head));
    function applyWidths() {
      if (!st.widths) return;
      let total = 0;
      for (const col of st.cols) {
        const w = st.widths[col] || (st.widths[col] = NEW_W);
        colEls[col].style.width = w + 'px';
        total += w;
      }
      table.classList.add('fixed');
      table.style.width = total + 'px';
    }
    /** Only for the standard columns, until one is resized: if they are a little too wide for the window, take the space
     * from the widest ones (never from IDs, numbers and ordinary dates), so the last one isn't cut off. Anyone who has
     * chosen, moved or resized columns keeps exactly what they set up, and the list scrolls sideways.
     * Measuring a long list is slow, so the answer is kept: moving from person to person uses it again (see reuseFit). */
    const standard = !st.widths && [DEFAULT_COLS, BMD_DEFAULT_COLS, OLD_DEFAULT_COLS].some(c => c.join() === st.cols.join());
    const fitFor = [FT.Prefs.edits, root.innerWidth, st.cols.join(), JSON.stringify([st.sort, f]), rows.length, t.edits].join('|');
    function useFit({ widths, total }) {
      if (!widths) return; // everything fits as it is
      st.cols.forEach((col, i) => { colEls[col].style.width = widths[i] + 'px'; });
      table.classList.add('fixed');
      table.style.width = total + 'px';
    }
    function reuseFit() {
      const fit = app._nlFit;
      if (!standard || !fit || fit.tree !== t || fit.fitFor !== fitFor) return false;
      useFit(fit);
      return true;
    }
    function fitToWindow() {
      if (!standard) return;
      const fit = app._nlFit = { tree: t, fitFor };
      const ths = [...head.children], full = wrap.clientWidth;
      const room = full - ths.length; // widths are rounded up, so a value never loses its last letter to half a pixel
      const natural = ths.map(th => th.getBoundingClientRect().width);
      if (natural.reduce((a, b) => a + b, 0) <= full + 1) return;
      const isDate = (i) => COLS[st.cols[i]].kind === 'date';
      const heading = (th) => { const r = document.createRange(); r.selectNode(th.firstChild); return r.getBoundingClientRect().width + 34; }; // with its padding and sort arrow
      const least = st.cols.map((col, i) => Math.min(natural[i], Math.max(heading(ths[i]), { name: 170, text: 110, date: /long/.test(FT.Prefs.values.dateFormat) ? 160 : 118 }[COLS[col].kind] || natural[i])));
      const widthsAt = (cap) => natural.map((w, i) => Math.max(least[i], Math.min(w, isDate(i) ? cap / 2 : cap)));
      const sum = (ws) => ws.reduce((x, y) => x + y, 0);
      let lo = 0, hi = Math.max(...natural) * 2;
      for (let k = 0; k < 30; k++) { const mid = (lo + hi) / 2; if (sum(widthsAt(mid)) > room) hi = mid; else lo = mid; }
      fit.widths = widthsAt(lo).map(Math.ceil);
      fit.total = Math.max(full, sum(fit.widths));
      useFit(fit);
    }
    function freezeWidths() { // measure the automatic layout so the first drag starts from what you see
      if (st.widths) return;
      st.widths = {};
      head.querySelectorAll('th').forEach((th, k) => { st.widths[st.cols[k]] = Math.round(th.getBoundingClientRect().width); });
      applyWidths();
    }
    function startResize(e, col) {
      if (e.button !== 0) return;
      e.preventDefault(); e.stopPropagation();
      freezeWidths();
      const x0 = e.clientX, w0 = st.widths[col];
      document.body.classList.add('col-resizing');
      const move = (ev) => { st.widths[col] = Math.max(MIN_W, Math.round(w0 + ev.clientX - x0)); applyWidths(); };
      const up = () => {
        document.removeEventListener('mousemove', move);
        document.removeEventListener('mouseup', up);
        document.body.classList.remove('col-resizing');
        justResized = true; setTimeout(() => { justResized = false; }, 0);
        app.saveViewState();
      };
      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
    }
    function fitColumn(col) {
      freezeWidths();
      const k = st.cols.indexOf(col);
      let w = MIN_W;
      for (const row of table.rows) {
        const cell = row.cells[k];
        if (!cell) continue;
        // scrollWidth is the full content width including padding; leave the header room for a sort arrow
        w = Math.max(w, cell.scrollWidth + (cell.tagName === 'TH' ? 14 : 2));
      }
      st.widths[col] = Math.min(600, Math.ceil(w));
      applyWidths();
      app.saveViewState();
    }

    /** "HARTLEY, Thomas": the surname has always been in capitals here, so that setting only decides how ("McDONALD") */
    const nameCell = (p) => {
      const n = t.primaryName(p), name = FT.UI.listName(t, p);
      return !n.surname || FT.Prefs.values.capitals ? name : n.surname.toUpperCase() + name.slice(n.surname.length);
    };
    const focusSelected = () => { const now = app.el.main.querySelector('.nl-wrap tr.sel'); if (now) now.focus({ preventScroll: true }); return now; };
    const body = h('tbody');
    const frag = document.createDocumentFragment();
    for (const r of shown) {
      const sel = r.p.id === app.current;
      const tr = h('tr' + (sel ? '.sel' : ''), {
        tabindex: '-1', 'aria-selected': sel ? 'true' : null, 'data-drag': r.p.id,
        onclick: () => { app.go(r.p.id); if (app.current === r.p.id) focusSelected(); }, // so the arrow keys go on from here
        ondblclick: () => app.go(r.p.id, 'family'),
        oncontextmenu: (e) => { e.preventDefault(); FT.UI.personMenu(app, r.p.id, e.clientX, e.clientY); },
        title: 'Click to select · double-click to open their family · right-click for more',
      });
      for (const col of st.cols) {
        let v;
        if (col === 'name') v = h('span', h('span.sexmark.' + r.p.sex, FT.UI.SEX_MARK[r.p.sex] || ' '), ' ', FT.Alerts.mark(t, r.p), nameCell(r.p), FT.UI.numberMark(r.p, st.cols.includes('id')), t.meta.homePerson === r.p.id ? h('span.home-star', ' ★') : null);
        else if (COLS[col].kind === 'date') v = Dates.display(r[col]);
        else if (COLS[col].names) v = COLS[col].get(t, r.p, SCREEN) || '';
        else v = String(r[col]);
        tr.appendChild(h('td', { title: typeof v === 'string' ? v : null }, v));
      }
      frag.appendChild(tr);
    }
    body.appendChild(frag);
    table.appendChild(body);
    applyWidths();
    const wrap = h('div.nl-wrap', table);
    (body.querySelector('tr.sel') || body.firstChild || wrap).tabIndex = 0; // Tab goes to the selected row; the arrow keys go on from there
    wrap.addEventListener('keydown', (e) => {
      const tr = e.target.closest('tbody tr');
      if (!tr || e.ctrlKey || e.altKey || e.metaKey) return;
      const i = tr.sectionRowIndex, page = Math.max(1, Math.floor(wrap.clientHeight / tr.offsetHeight) - 2);
      if (e.key === 'Enter') { e.preventDefault(); app.go(shown[i].p.id, 'family'); return; }
      const to = { ArrowDown: i + 1, ArrowUp: i - 1, PageDown: i + page, PageUp: i - page, Home: 0, End: shown.length - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      app.go(shown[Math.max(0, Math.min(shown.length - 1, to))].p.id);
      const now = focusSelected();
      if (now) now.scrollIntoView({ block: 'nearest' });
    });
    wrap.addEventListener('scroll', () => { app._nlScroll = wrap.scrollTop; app._nlScrollX = wrap.scrollLeft; });
    const fitted = reuseFit();
    el.appendChild(wrap);
    if (!fitted) fitToWindow();
    const { _nlScroll: down, _nlScrollX: across } = app; // read both first: setting one reports a scroll
    if (down) wrap.scrollTop = down;
    if (across) wrap.scrollLeft = across;
    if (!shown.length) el.appendChild(h('div.empty-state', 'No matches. Try changing the filters.'));
  }

  /* The Columns… window: every available column on the left (tick to show it), and the shown
   * columns on the right in the order they appear in the list, with buttons to move them. */
  function columnPicker(app, btn, st) {
    const apply = () => { app.saveViewState(); app.render(); draw(); };
    const show = (k) => { const end = st.cols[st.cols.length - 1] === 'id' ? st.cols.length - 1 : st.cols.length; st.cols.splice(end, 0, k); }; // new columns go last (before ID)
    const hide = (k) => { st.cols = st.cols.filter(x => x !== k); };
    const move = (k, by) => {
      const i = st.cols.indexOf(k), j = by === -Infinity ? 0 : by === Infinity ? st.cols.length - 1 : i + by;
      if (i < 0 || j < 0 || j >= st.cols.length || i === j) return;
      st.cols.splice(i, 1); st.cols.splice(j, 0, k);
    };
    let selected = null, availScroll = 0, shownScroll = 0;

    const d = FT.UI.dialog({
      title: 'Name List columns',
      buttons: [
        { label: 'Restore defaults', left: true, action: () => { st.cols = DEFAULT_COLS.slice(); st.widths = null; selected = null; apply(); } },
        { label: 'Done', primary: true },
      ],
    });
    d.el.classList.add('colpick-dialog');

    function draw() {
      const oldA = d.body.querySelector('.colpick-avail'), oldS = d.body.querySelector('.colpick-shown');
      if (oldA) availScroll = oldA.scrollTop;
      if (oldS) shownScroll = oldS.scrollTop;
      FT.UI.clear(d.body);
      const groups = [...new Set(Object.values(COLS).map(c => c.group))];
      const avail = h('div.colpick-avail', groups.map(g => h('div.colgroup', h('div.colgroup-h', g),
        Object.entries(COLS).filter(([, c]) => !c.hidden && c.group === g).map(([k, c]) => h('label', h('input', {
          type: 'checkbox', checked: st.cols.includes(k), disabled: k === 'name',
          onchange: (e) => { if (e.target.checked) { show(k); selected = k; } else hide(k); apply(); },
        }), ' ', c.label)))));
      const n = st.cols.length;
      const shown = h('div.colpick-shown', st.cols.map((k, i) => h('div.colrow' + (k === selected ? '.sel' : ''), {
        onclick: () => { selected = k; draw(); },
      },
        h('span.num', String(i + 1)),
        h('span.lbl', COLS[k].label),
        h('button.mini', { title: 'Move to the start', disabled: i === 0, onclick: (e) => { e.stopPropagation(); selected = k; move(k, -Infinity); apply(); } }, '⤒'),
        h('button.mini', { title: 'Move left (up)', disabled: i === 0, onclick: (e) => { e.stopPropagation(); selected = k; move(k, -1); apply(); } }, '▲'),
        h('button.mini', { title: 'Move right (down)', disabled: i === n - 1, onclick: (e) => { e.stopPropagation(); selected = k; move(k, 1); apply(); } }, '▼'),
        h('button.mini', { title: 'Move to the end', disabled: i === n - 1, onclick: (e) => { e.stopPropagation(); selected = k; move(k, Infinity); apply(); } }, '⤓'),
        h('button.mini.x', { title: k === 'name' ? 'The name column is always shown' : 'Remove this column', disabled: k === 'name',
          onclick: (e) => { e.stopPropagation(); hide(k); if (selected === k) selected = null; apply(); } }, '✕'))));
      d.body.appendChild(h('div.colpick2',
        h('div.colpick-pane', h('div.colpick-title', 'Available columns ', h('span.muted', '— select to show')), avail),
        h('div.colpick-pane', h('div.colpick-title', 'Shown columns ', h('span.muted', '— left to right')), shown)));
      avail.scrollTop = availScroll;
      shown.scrollTop = shownScroll;
      const sel = shown.querySelector('.colrow.sel');
      if (sel && (sel.offsetTop < shown.scrollTop || sel.offsetTop + sel.offsetHeight > shown.scrollTop + shown.clientHeight)) sel.scrollIntoView({ block: 'nearest' });
    }
    draw();
  }

  async function exportCsv(app, st, shown) {
    const t = app.tree;
    const safe = (v) => (/^[=+\-@\t\r]/.test(v) ? "'" + v : v); // or a spreadsheet would read it as a formula
    const esc = (x, v = safe(x)) => /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    const lines = [st.cols.map(c => esc(COLS[c].label)).join(',')];
    for (const r of shown) lines.push(st.cols.map(c => esc(c === 'name' ? t.displayName(r.p) : COLS[c].kind === 'date' ? PLAIN.date(r[c]) : String(r[c]))).join(','));
    try {
      const res = await FT.Storage.exportText('Name list.csv', '﻿' + lines.join('\r\n') + '\r\n', 'csv');
      if (res) FT.UI.toast('Exported ' + FT.Storage.baseName(res.path));
    } catch (e) { console.error('Could not export:', e); FT.UI.toast('Could not export: ' + e.message.replace(/^Error invoking remote method '\w+': (Error: )?/, ''), true); }
  }

  function debounce(fn, ms) { let tm; return () => { clearTimeout(tm); tm = setTimeout(fn, ms); }; }
  function restoreFocus(el, key) {
    const i = el.querySelector('[data-focus-key="' + key + '"]');
    if (i) { i.focus(); const v = i.value; if (i.type === 'text') i.setSelectionRange(v.length, v.length); }
  }

  /** Scroll the list to the current person and flash their row. If the filters are hiding them, clear the filters first. */
  function reveal(app) {
    if (!app.tree || !app.tree.person(app.current)) return;
    const find = () => app.el.main.querySelector('.nl-wrap tbody tr.sel');
    let tr = find();
    if (!tr) {
      const st = state(app);
      st.f = null;
      state(app); // puts back the empty filters
      app.saveViewState();
      app.render();
      tr = find();
      if (!tr) return;
      FT.UI.toast('Filters cleared to show ' + FT.UI.nameText(app.tree, app.current));
    }
    const wrap = tr.closest('.nl-wrap');
    const r = tr.getBoundingClientRect(), w = wrap.getBoundingClientRect();
    wrap.scrollTop += (r.top + r.height / 2) - (w.top + w.height / 2);
    tr.classList.add('found');
  }

  /** Show only the people an advanced search finds. The other filters are cleared, so it is exactly them. */
  function showSearch(app, query) {
    state(app).f = null;
    state(app).f.adv = query;
    app.saveViewState();
    app._nlScroll = 0;
    app.setView('namelist');
  }

  FT.Views.namelist = { label: 'Name List', icon: '☰', render, reveal, showSearch, listed };
})(window);
