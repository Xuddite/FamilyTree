/* search.js — looking for people by several conditions at once (Advanced search), and for words anywhere in the tree
 * (Find everywhere). It only looks: nothing here changes the tree.
 *
 * An advanced search is { all, maybe, conds: [{ field, op, a, b }] }:
 *   all: true if every condition has to fit, false if any one will do; field: a key of FIELDS; op: a key of OPS[its kind];
 *   a, b: what was typed, as text (b only for "between"); maybe: dates that only might fit count too. */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const M = isNode ? require('./model.js') : root.FT;
  const Dates = isNode ? require('./dates.js') : root.FT.Dates;
  const { fold, soundex } = M;

  const wordsOf = (s) => fold(s).split(/\s+/).filter(Boolean);

  // ---------------- advanced search ----------------
  const BLANK = { blank: 'is blank', filled: 'is not blank' };
  const TEXT = { contains: 'contains', not: 'does not contain', is: 'is exactly', starts: 'starts with' };
  /** What can be asked about each kind of field, in the order it is offered */
  const OPS = {
    name: Object.assign({}, TEXT, { sounds: 'sounds like' }, BLANK),
    text: Object.assign({}, TEXT, BLANK),
    date: Object.assign({ before: 'is before', after: 'is after', in: 'is in or on', between: 'is between' }, BLANK),
    num: Object.assign({ eq: 'is', min: 'is at least', max: 'is at most', between: 'is between' }, BLANK),
    count: { eq: 'is', min: 'is at least', max: 'is at most', between: 'is between' },
    choice: { is: 'is', isnt: 'is not' },
    event: { is: 'include', isnt: 'do not include' },
    yesno: { yes: 'yes', no: 'no' },
  };
  /** How many boxes an op has to fill in */
  const boxes = (op) => (['blank', 'filled', 'yes', 'no'].includes(op) ? 0 : op === 'between' ? 2 : 1);

  const familyEvents = (t, p) => t.spouseFamilies(p.id).flatMap(sf => sf.family.events);
  const allEvents = (t, p) => p.events.concat(familyEvents(t, p));
  const ofType = (list, ...types) => list.filter(e => types.includes(e.type));
  const dates = (list) => list.map(e => e.date || e.datePhrase);
  const places = (list) => list.map(e => e.place);
  // Someone with a birth and a christening goes by the birth, as in the rest of the program
  const first = (t, p, ...types) => [t.firstEvent(p, types)].filter(Boolean);
  const parents = (t, p, sex) => t.parentFamilies(p.id).flatMap(pf => [[pf.father, 'M'], [pf.mother, 'F']])
    .filter(([x, slot]) => x && (x.sex === 'M' || x.sex === 'F' ? x.sex : slot) === sex).map(([x]) => t.displayName(x)); // of unknown sex: by the slot they are in
  function ageAtDeath(t, p) {
    const b = t.birth(p), d = t.death(p), a = b && d ? Dates.ageBetween(b.date, d.date) : null;
    return a && a.years >= 0 ? [a.years] : [];
  }
  const wholeName = (n) => [n.prefix, n.given, n.surname, n.suffix].filter(Boolean).join(' ');

  /** Each field: group, label, kind (see OPS), get(tree, person) -> everything there is to compare.
   * blankOf: what "is blank" goes by, if not all of that. These keys are kept in people's settings. */
  const F = (group, label, kind, get, more) => Object.assign({ group, label, kind, get }, more);
  const FIELDS = {
    name: F('Names', 'Any name', 'name', (t, p) => p.names.flatMap(n => (n.surnameFirst ? [wholeName(n), M.formatName(n)] : [wholeName(n)])).concat(p.nicks || [])),
    given: F('Names', 'Given names', 'name', (t, p) => p.names.map(n => n.given), { blankOf: (t, p) => [t.primaryName(p).given] }),
    surname: F('Names', 'Surname', 'name', (t, p) => p.names.map(n => n.surname), { blankOf: (t, p) => [t.primaryName(p).surname] }),
    nick: F('Names', 'Nickname', 'name', (t, p) => p.nicks || []),

    birthDate: F('Dates', 'Birth date', 'date', (t, p) => dates(ofType(p.events, 'BIRT'))),
    bcDate: F('Dates', 'Birth or christening date', 'date', (t, p) => dates(first(t, p, 'BIRT', 'CHR', 'BAPM'))),
    marrDate: F('Dates', 'Marriage date', 'date', (t, p) => dates(ofType(familyEvents(t, p), 'MARR'))),
    deathDate: F('Dates', 'Death date', 'date', (t, p) => dates(ofType(p.events, 'DEAT'))),
    dbDate: F('Dates', 'Death or burial date', 'date', (t, p) => dates(first(t, p, 'DEAT', 'BURI', 'CREM'))),
    anyDate: F('Dates', 'Date of any event', 'date', (t, p) => dates(allEvents(t, p))),

    birthPlace: F('Places', 'Birth place', 'text', (t, p) => places(ofType(p.events, 'BIRT'))),
    marrPlace: F('Places', 'Marriage place', 'text', (t, p) => places(ofType(familyEvents(t, p), 'MARR'))),
    deathPlace: F('Places', 'Death place', 'text', (t, p) => places(ofType(p.events, 'DEAT'))),
    burialPlace: F('Places', 'Burial place', 'text', (t, p) => places(ofType(p.events, 'BURI'))),
    anyPlace: F('Places', 'Place of any event', 'text', (t, p) => places(allEvents(t, p))),

    event: F('Life', 'Events', 'event', (t, p) => allEvents(t, p).filter(M.happened).map(e => e.type),
      { choices: Object.entries(M.EVENT_LABELS).sort((a, b) => a[1].localeCompare(b[1])) }),
    occupation: F('Life', 'Occupation', 'text', (t, p) => ofType(p.events, 'OCCU').map(e => e.value)),
    cause: F('Life', 'Cause of death', 'text', (t, p) => ofType(p.events, 'DEAT').map(e => e.cause)),
    age: F('Life', 'Age at death', 'num', ageAtDeath),
    living: F('Life', 'Living', 'choice', (t, p) => [t.livingStatus(p)], { choices: [['living', 'Yes'], ['dead', 'No'], ['unknown', 'Unknown']] }),
    sex: F('Life', 'Sex', 'choice', (t, p) => [p.sex], { choices: [['M', 'Male'], ['F', 'Female'], ['X', 'Intersex / other'], ['U', 'Unknown']] }),

    father: F('Family', 'Father\'s name', 'name', (t, p) => parents(t, p, 'M')),
    mother: F('Family', 'Mother\'s name', 'name', (t, p) => parents(t, p, 'F')),
    spouse: F('Family', 'Spouse\'s name', 'name', (t, p) => t.spouseFamilies(p.id).filter(sf => sf.spouse).map(sf => t.displayName(sf.spouse))),
    spouses: F('Family', 'Number of spouses', 'count', (t, p) => [new Set(t.spouseFamilies(p.id).filter(sf => sf.spouse).map(sf => sf.spouse.id)).size]),
    kids: F('Family', 'Number of children', 'count', (t, p) => [t.allChildren(p.id).length]),
    neverMarried: F('Family', 'Never married', 'yesno', (t, p) => [!!p.neverMarried]),

    notes: F('Record', 'Notes', 'text', (t, p) => [p, ...t.spouseFamilies(p.id).map(sf => sf.family)].flatMap(x => x.notes.concat(x.events.map(e => e.note)))),
    sources: F('Record', 'Sources', 'text', (t, p) => [p, ...p.names, ...t.spouseFamilies(p.id).map(sf => sf.family), ...allEvents(t, p)].flatMap(x => x.citations || []).map(c => t.sourceTitle(c.source))),
    photos: F('Record', 'Has photos', 'yesno', (t, p) => [!!t.mainPhoto(p)]),
    files: F('Record', 'Has documents, sound or video', 'yesno', (t, p) => [t.photos(p).some(x => M.MediaFiles.kind(x.rec) !== 'photo')]),
    tags: F('Record', 'Tags', 'text', (t, p) => p.tags || []),
    description: F('Record', 'Physical description', 'text', (t, p) => [p.description]),
    refn: F('Record', 'ID #', 'text', (t, p) => [p.refn]),
    fsid: F('Record', 'FamilySearch ID', 'text', (t, p) => [p.fsid]),
    private: F('Record', 'Private', 'yesno', (t, p) => [!!p.private]),
    changed: F('Record', 'Last changed', 'date', (t, p) => [Dates.localDay(p.changed)]),
  };

  /** What to look for between, as [first, last] day; { problem } if what was typed isn't a date */
  function wantedDays(op, a, b) {
    const either = [a, op === 'between' ? b : a].map(s => Dates.read(s)).find(r => r.ask);
    if (either) return { problem: `Did you mean ${either.ask.map(d => Dates.display(d)).join(' or ')}? ${either.short ? 'Enter the year in full.' : 'Enter the month as a word.'}` };
    const read = (s) => { const d = Dates.span(Dates.read(s).date); return d && isFinite(d[0]) && isFinite(d[1]) ? d : null; };
    const x = read(a), y = op === 'between' ? read(b) : x;
    if (!x || !y) return { problem: 'Enter a year or a date, such as 1850 or ' + Dates.display('5 MAR 1850') };
    return op === 'before' ? [-Infinity, x[0] - 1] : op === 'after' ? [x[1] + 1, Infinity] : [Math.min(x[0], y[0]), Math.max(x[1], y[1])];
  }

  /** One condition made ready: { test(person) }, { empty: true } if it isn't filled in yet, or { problem: 'why not' } */
  function compile(t, c, maybe) {
    const f = Object.prototype.hasOwnProperty.call(FIELDS, c.field) ? FIELDS[c.field] : null, op = c.op;
    if (!f || !Object.prototype.hasOwnProperty.call(OPS[f.kind], op)) return { empty: true };
    const a = String(c.a == null ? '' : c.a).trim(), b = String(c.b == null ? '' : c.b).trim();
    if ((boxes(op) > 0 && !a) || (boxes(op) > 1 && !b)) return { empty: true };
    const some = (fn) => ({ test: (p) => f.get(t, p).some(v => v != null && v !== '' && fn(v)) });
    const none = (fn) => { const x = some(fn); return { test: (p) => !x.test(p) }; };

    if (op === 'blank' || op === 'filled') {
      const get = f.blankOf || f.get;
      return { test: (p) => get(t, p).some(v => v != null && String(v).trim() !== '') === (op === 'filled') };
    }
    if (f.kind === 'yesno') return { test: (p) => f.get(t, p)[0] === (op === 'yes') };
    if (f.kind === 'choice' || f.kind === 'event') return op === 'is' ? some(v => v === a) : none(v => v === a);
    if (f.kind === 'num' || f.kind === 'count') {
      const x = Number(a), y = op === 'between' ? Number(b) : x;
      if (isNaN(x) || isNaN(y)) return { problem: 'Enter a number' };
      return some(v => (op === 'min' ? v >= x : op === 'max' ? v <= x : v >= Math.min(x, y) && v <= Math.max(x, y)));
    }
    if (f.kind === 'date') {
      const want = wantedDays(op, a, b);
      if (want.problem) return want;
      return some(v => {
        const d = maybe ? Dates.possible(v) : Dates.span(v);
        if (!d) return false;
        return maybe ? d[0] <= want[1] && d[1] >= want[0] : d[0] >= want[0] && d[1] <= want[1];
      });
    }
    const words = wordsOf(a), text = words.join(' '), plain = (v) => wordsOf(v).join(' ');
    if (op === 'is') return some(v => plain(v) === text);
    if (op === 'starts') return some(v => plain(v).startsWith(text));
    if (op === 'sounds') {
      const codes = words.map(soundex);
      // Soundex only knows A to Z: words in other scripts are looked for as typed
      return some(v => { const theirs = wordsOf(v).map(soundex), whole = plain(v); return codes.every((code, i) => (code ? theirs.includes(code) : whole.includes(words[i]))); });
    }
    const has = (v) => { const x = plain(v); return words.every(w => x.includes(w)); };
    return op === 'not' ? none(has) : some(has);
  }

  /** A search made ready: { test(person), used, problems }. used: how many conditions are filled in; the others are left out.
   * problems: for each condition, what is wrong with it or ''. Nobody fits a search with a problem, or with nothing filled in. */
  function prepare(t, query) {
    const parts = ((query && query.conds) || []).map(c => compile(t, c, query.maybe)), ready = parts.filter(x => x.test);
    const problems = parts.map(x => x.problem || ''), ok = ready.length > 0 && !problems.some(Boolean);
    return { used: ready.length, problems, test: (p) => ok && (query.all !== false ? ready.every(x => x.test(p)) : ready.some(x => x.test(p))) };
  }
  /** Everyone who fits, in order of ID */
  function people(t, query) { const { test } = prepare(t, query); return t.people().filter(test); }

  /** A search in words: "Birth date is before 1850, and Death date is blank" */
  function describe(query) {
    const parts = ((query && query.conds) || []).filter(c => !compile(null, c).empty).map(c => {
      const f = FIELDS[c.field], say = (v) => (f.choices ? (f.choices.find(([k]) => k === v) || [0, v])[1] : f.kind === 'date' ? Dates.display(Dates.read(v).date) : f.kind === 'name' || f.kind === 'text' ? '“' + v.trim() + '”' : v);
      return f.label + (f.kind === 'yesno' ? ': ' : ' ') + OPS[f.kind][c.op] + (boxes(c.op) ? ' ' + say(c.a) : '') + (boxes(c.op) > 1 ? ' and ' + say(c.b) : '');
    });
    return parts.join(query && query.all === false ? ', or ' : ', and ');
  }

  // ---------------- find everywhere ----------------
  const CONTACT = /^\d+ (?:ADDR|CONT|CONC|ADR[123]|CITY|STAE|POST|CTRY|PHON|_?EMAIL|WWW|_URL|_NAME) (.+)$/;
  /** Addresses and the like, which are kept as lines from another program's file */
  const contact = (extra) => (extra || []).map(l => (CONTACT.exec(l) || [])[1]).filter(Boolean).join(' · ');

  /**
   * Everything written in the tree besides people's names: [{ group, text, ... }], to search with everywhere().
   *   group 'places': { place, uses }
   *   group 'notes', 'details': { owner (a person or family), label, event (true if it is about an event) }
   *   group 'sources': { source }, or for what was taken from it for something: { source, owner, label, ref }
   *   group 'photos': { media, owner (a person, family or source), label }
   */
  function index(t) {
    const out = [];
    const add = (group, text, more) => { if (text && text.trim()) out.push(Object.assign({ group, text, folded: fold(text) }, more)); };
    for (const [place, uses] of [...t.placeUsage()].sort((a, b) => a[0].localeCompare(b[0]))) add('places', place, { place, uses });

    for (const s of t.sources()) {
      const r = t.repository(s.repo), rest = [s.type, s.author, s.publ, s.abbr !== s.title && s.abbr, s.other, r && r.name, r && r.address, s.callno, s.text, ...s.notes];
      add('sources', [t.sourceTitle(s), ...rest].filter(Boolean).join(' · '), { source: s.id });
    }
    const photoOf = new Map(), pictures = (o, owner) => { for (const l of (o && o.media) || []) if (!photoOf.has(l.id)) photoOf.set(l.id, owner); };
    for (const id of [...t.personIds(), ...t.familyIds()]) {
      const o = t.owner(id), person = t.person(id);
      pictures(o, id);
      for (const n of o.notes) add('notes', n, { owner: id, label: person ? 'Note' : 'Family note' });
      if (person) {
        for (const [label, text] of [['Title', o.title], ['Description', o.description], ['ID #', o.refn], ['FamilySearch ID', o.fsid], ['Tags', (o.tags || []).join(' · ')], ['Address', contact(o.extra)]]) add('details', text, { owner: id, label });
      }
      for (const e of o.events) {
        const label = M.eventLabel(e), about = { owner: id, label, event: true };
        add('notes', e.note, about);
        add('details', [(e.type === 'EVEN' || e.type === 'FACT') && e.kind, e.value !== 'Y' && e.value, e.cause && 'Cause: ' + e.cause, e.datePhrase, contact(e.extra)].filter(Boolean).join(' · '), about);
      }
      for (const c of t.citations(id)) {
        const x = c.citation;
        pictures(x, id);
        add('sources', [x.page, x.refn, x.datePhrase, x.text, x.note].filter(Boolean).join(' · '), { source: x.source, owner: id, label: c.label, ref: c.ref });
      }
    }
    for (const s of t.sources()) pictures(s, s.id);
    for (const m of Object.values(t.data.media)) {
      if (photoOf.has(m.id)) add('photos', [m.title, !/^data:/i.test(m.file) && M.MediaFiles.name(m.file)].filter(Boolean).join(' · '), { media: m.id, owner: photoOf.get(m.id) });
    }
    return out;
  }
  /** The things in an index that have every word typed, each in one place: one note, one source, one place... */
  function everywhere(list, query) {
    const words = wordsOf(query);
    return words.length ? list.filter(x => words.every(w => x.folded.includes(w))) : [];
  }

  /**
   * The part of a text where the words are, to show what was found: [{ text, hit }], about `room` letters long.
   * Matches the way everything here does: capitals and accents don't matter.
   */
  function excerpt(text, query, room) {
    const chars = [...text.replace(/\s+/g, ' ').trim()], from = []; // from: which letter each folded one came from ("ß" becomes "ss")
    let folded = '';
    chars.forEach((ch, i) => { for (const c of fold(ch)) { folded += c; for (let k = 0; k < c.length; k++) from.push(i); } });
    const hit = new Array(chars.length).fill(false);
    let start = Infinity;
    for (const w of wordsOf(query)) {
      for (let at = folded.indexOf(w); at >= 0; at = folded.indexOf(w, at + w.length)) {
        for (let k = at; k < at + w.length; k++) hit[from[k]] = true;
        start = Math.min(start, from[at]);
      }
    }
    room = room || 160;
    let a = 0;
    if (chars.length > room && start !== Infinity && start > room / 3) {
      a = Math.min(Math.floor(start - room / 4), chars.length - room);
      const space = chars.indexOf(' ', a);
      if (space >= 0 && space < start && space - a < 20) a = space + 1; // begin with a whole word
    }
    const b = Math.min(chars.length, a + room), out = [];
    const put = (s, h) => { const last = out[out.length - 1]; if (last && last.hit === h) last.text += s; else out.push({ text: s, hit: h }); };
    if (a > 0) put('…', false);
    for (let i = a; i < b; i++) put(chars[i], hit[i]);
    if (b < chars.length) put('…', false);
    return out;
  }

  const api = { FIELDS, OPS, boxes, prepare, people, describe, index, everywhere, excerpt };
  if (isNode) module.exports = api;
  else root.FT.Search = api;
})(typeof window !== 'undefined' ? window : globalThis);
