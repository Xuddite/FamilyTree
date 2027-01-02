/* gedcom7.js — the tree as a FamilySearch GEDCOM 7.0 file. This is the program's own file format:
 * every save writes one of these, and opening one gives back exactly the tree that was saved.
 *
 * How the program's data maps onto GEDCOM 7 (standard structures wherever one exists):
 *   names            NAME written as spoken ("Mei-ling /Lam/", or "/Lam/ Mei-ling" for surname-first),
 *                    with NPFX/GIVN/SURN/NSFX pieces where the payload alone would be ambiguous;
 *                    TYPE AKA / MARRIED; phonetic and romanized names are TYPE OTHER + PHRASE
 *   nicknames        NICK under the first NAME (one line each)
 *   private          RESN CONFIDENTIAL (on a person, a family or an event)
 *   sort date        SDATE: where an event goes in the order, when its date doesn't say
 *   never married    NO MARR (on the person)
 *   still living     NO DEAT (on the person), when someone said so; that they have died is DEAT Y
 *   couple not married  NO MARR (on the family: they had children together but did not marry)
 *   ID #             REFN;   FamilySearch ID: EXID with the TYPE registered for it
 *   description      DSCR;   cause of death: CAUS
 *   main parents     listed first among the FAMC lines (GEDCOM 7: the first is the preferred one)
 *   photos           OBJE records (FILE "media/x.jpg" beside the tree file, FORM image/jpeg, TITL caption),
 *                    linked from people, families, sources and citations with OBJE pointers; a person's first photo is their main photo
 *   sources          SOUR records (TITL, AUTH, PUBL, ABBR, TEXT, NOTE, REPO + CALN) and REPO records, cited with
 *                    SOUR pointers (PAGE, DATA.DATE, DATA.TEXT, QUAY, NOTE) under people, families, names and events
 *   bold, italics and lists in a note   the note as plain text, with a TRAN of it whose MIME is text/html
 *   dates            GEDCOM 7 dates; anything GEDCOM 7 can't express ("1680/81", "27 AUG", free text)
 *                    keeps its original wording in a PHRASE
 *   events GEDCOM 7 doesn't have for that record (e.g. Military service, a family's Separation)
 *                    EVEN with TYPE set to the event's name
 * Extensions, declared in the header's SCHMA, only for things GEDCOM 7 has no place for:
 *   _TITLE (tree title), _HOME (primary individual), _BOOKMARK, _CREATED (when the tree was started), _TAG,
 *   _TYPE (what kind of source: Census, Letter...), _OTHER (anything else about it), _REFN (a reference number for one use of it),
 *   _QUAY (how good the source is in general)
 * An event with no date or place says it happened with a "Y" ("1 DEAT Y"). One from another program without it is only
 * a note that it may have happened, and is marked `unsure`.
 * Anything else read from a file that the program doesn't use is kept and written back unchanged.
 */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const M = isNode ? require('./model.js') : root.FT;
  const Dates = isNode ? require('./dates.js') : root.FT.Dates;
  const G = isNode ? require('./gedcom-import.js') : root.FT.Gedcom;
  const RichText = isNode ? require('./richtext.js') : root.FT.RichText;
  const { parseLines, nodeToLines, child, childVal, idFromXref, inlineSharedNotes, chanToIso, changedAt } = G;

  const EXT_BASE = 'https://familytree.invalid/gedcom7/';
  const EXT = { _TITLE: 'tree-title', _HOME: 'home-person', _BOOKMARK: 'bookmark', _CREATED: 'tree-created', _TAG: 'tag', _TYPE: 'source-type', _OTHER: 'source-other', _REFN: 'citation-number', _QUAY: 'source-quality' };
  /** FamilyTree's own names for its extension tags in the file being written. Another program's file may use one of them
   * for something else ("_TAG"), and those lines are kept too, so then ours gets a different name (see exportGedcom7). */
  let own = {};
  const FAMILYSEARCH = 'https://gedcom.io/exid-type/FamilySearch-PersonId';
  const FAMILYSEARCH_OLD = 'https://www.familysearch.org/tree/person/'; // what FamilyTree wrote before

  const INDI_EVENTS = new Set(['ADOP', 'BAPM', 'BARM', 'BASM', 'BIRT', 'BLES', 'BURI', 'CENS', 'CHR', 'CHRA', 'CONF', 'CREM',
    'DEAT', 'EMIG', 'FCOM', 'GRAD', 'IMMI', 'NATU', 'ORDN', 'PROB', 'RETI', 'WILL']);
  const INDI_ATTRS = new Set(['CAST', 'DSCR', 'EDUC', 'IDNO', 'NATI', 'NCHI', 'NMR', 'OCCU', 'PROP', 'RELI', 'RESI', 'SSN', 'TITL']);
  const FAM_EVENTS = new Set(['ANUL', 'CENS', 'DIV', 'DIVF', 'ENGA', 'MARB', 'MARC', 'MARL', 'MARR', 'MARS']);
  const FAM_ATTRS = new Set(['NCHI', 'RESI']);
  const COUNTS = new Set(['NCHI', 'NMR']);
  const OLD_ID = 'https://gedcom.io/terms/v7/'; // for GEDCOM 5.5.1's AFN, RFN and RIN
  const PEDI_STD = { adopted: 'ADOPTED', foster: 'FOSTER', sealing: 'SEALING' };
  const NAME_TYPE_STD = { aka: 'AKA', married: 'MARRIED', birth: 'BIRTH' };
  const NAME_TYPE_PHRASE = { phonetic: 'Phonetic', romanized: 'Romanized' };
  const CONTACT = new Set(['ADDR', 'PHON', 'EMAIL', '_EMAIL', 'FAX', 'WWW', '_URL']);

  const isEvent = (owner, t) => (owner === 'INDI' ? INDI_EVENTS : FAM_EVENTS).has(t);
  const isAttr = (owner, t) => (owner === 'INDI' ? INDI_ATTRS : FAM_ATTRS).has(t);
  /** Event types the program knows that GEDCOM 7 doesn't allow on this record: name -> type */
  function nonStandardByLabel(owner) {
    const out = Object.create(null); // (so that an event called "Constructor" isn't found in it)
    for (const [t, label] of Object.entries(M.EVENT_LABELS)) {
      if (t !== 'EVEN' && t !== 'FACT' && !isEvent(owner, t) && !isAttr(owner, t)) out[label.toLowerCase()] = t;
    }
    return out;
  }

  // ======================================================================================
  // Writing
  // ======================================================================================

  /** One structure as lines: multi-line text uses CONT; a leading "@" is doubled (GEDCOM 7 §1.3). */
  function lines(level, tag, value, xref) {
    // (a line can also be broken by a vertical tab, form feed or "next line" character: GEDCOM 7 allows none of those)
    const esc = (s) => (s.startsWith('@') ? '@' + s : s);
    const parts = value == null || value === '' ? [''] : String(value).split(/\r\n|[\r\n\x0B\x0C\x85]/);
    const out = [`${level} ${xref ? xref + ' ' : ''}${tag}${parts[0] !== '' ? ' ' + esc(parts[0]) : ''}`];
    for (let i = 1; i < parts.length; i++) out.push(`${level + 1} CONT${parts[i] !== '' ? ' ' + esc(parts[i]) : ''}`);
    return out;
  }
  const ptr = (id) => `@${id}@`;
  /** For values that must stay on one line, like an ID number */
  const oneLine = (s) => String(s).replace(/\s+/g, ' ').trim();

  function gedDate(iso) { // "Z" (UTC) is only written if we know that is what the time is
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(Z?)/.exec(iso || '');
    if (!m) return null;
    return { date: `${+m[3]} ${Dates.MONTHS[+m[2] - 1]} ${m[1]}`, time: `${m[4]}:${m[5]}:${m[6]}${m[7]}` };
  }

  /** Raw kept lines ("0 TAG value", relative levels) at a new base level; pointers to records that
   * aren't in this file become @VOID@, and a leading "@" in a text value is doubled. */
  function rawLines(list, base, known) {
    return (list || []).map(l => {
      const m = /^(\d+) (@[^@ ]+@ )?(\S+)(?: (.*))?$/s.exec(l);
      if (!m) return null;
      let v = m[4];
      if (v != null && v.startsWith('@')) {
        if (/^@[^@ ]+@$/.test(v)) { if (known && !known.has(v) && v !== '@VOID@') v = '@VOID@'; }
        else if (!v.startsWith('@@')) v = '@' + v;
      }
      return `${+m[1] + base} ${m[2] || ''}${m[3]}${v != null && v !== '' ? ' ' + v : ''}`;
    }).filter(Boolean);
  }

  /** In a NAME payload "/" only marks the surname, so a "/" inside a name ("Ann/Anna") is written there as "-".
   * The name pieces (GIVN, SURN...) keep it exactly as typed, and are what we read back. */
  const noSlash = (s) => (s || '').trim().replace(/\//g, '-');

  /** The NAME payload, written the way the name is spoken. */
  function namePayload(n) {
    const given = noSlash(n.given), surname = noSlash(n.surname);
    let core;
    if (n.surnameFirst && given) {
      const tight = M.isCjk(surname.slice(-2)) && M.isCjk(given.slice(0, 2));
      core = `/${surname}/${tight ? '' : ' '}${given}`;
    } else core = `${given ? given + ' ' : ''}/${surname}/`;
    return [noSlash(n.prefix), core, noSlash(n.suffix)].filter(Boolean).join(' ');
  }

  function nameLines(n, isMain, nicks, known, noteLines) {
    const out = [...lines(1, 'NAME', namePayload(n))];
    // Another program's own split of the name ("van der" + "Berg") holds for as long as that part of the name is unchanged
    const split = (of) => { const x = (n.pieces || []).find(y => y.of === of && y.text === (n[of] || '').trim()); return x ? rawLines(x.extra, 2, known) : null; };
    const given = split('given'), surname = split('surname'), suffix = split('suffix');
    const { type: kept, rest } = M.keptNameType(n), sound = NAME_TYPE_PHRASE[n.type];
    if (isMain || (kept && !sound)) { /* as it came, with the rest below */ }
    else if (NAME_TYPE_STD[n.type]) out.push(`2 TYPE ${NAME_TYPE_STD[n.type]}`);
    else {
      // How a name sounds, and in which writing: "Phonetic (hiragana)"
      const system = sound && kept ? kept[0].replace(/^0 TYPE ?/, '') : '';
      out.push('2 TYPE OTHER', ...lines(3, 'PHRASE', (sound || n.type) + (system ? ` (${system})` : '')), ...(sound && kept ? rawLines(kept.slice(1), 2, known) : []));
    }
    // Name pieces, where the payload alone would be ambiguous
    if (n.prefix) out.push(...lines(2, 'NPFX', n.prefix.trim()));
    const pieces = n.surnameFirst && n.given;
    if (given) out.push(...given);
    else if (n.given && (pieces || n.given.includes('/'))) out.push(...lines(2, 'GIVN', n.given.trim()));
    if (surname) out.push(...surname);
    else if (n.surname && (pieces || n.surname.includes('/'))) out.push(...lines(2, 'SURN', n.surname.trim()));
    if (suffix) out.push(...suffix);
    else if (n.suffix) out.push(...lines(2, 'NSFX', n.suffix.trim()));
    for (const k of nicks || []) out.push(...lines(2, 'NICK', k));
    out.push(...citationLines(2, n, known, noteLines));
    out.push(...rawLines(isMain || (kept && !sound) ? n.extra : rest, 2, known));
    return out;
  }

  /** The evidence given for a person, family, name or event. */
  function citationLines(level, thing, known, noteLines) {
    const out = [];
    for (const c of thing.citations || []) {
      if (!known.has(ptr(c.source))) continue;
      out.push(`${level} SOUR ${ptr(c.source)}`);
      if (c.page) out.push(...lines(level + 1, 'PAGE', c.page));
      if (c.refn) out.push(...lines(level + 1, own._REFN, c.refn));
      if (c.date || c.datePhrase || c.text) {
        out.push(`${level + 1} DATA`);
        const d = c.date ? Dates.toGed7(c.date) : { date: '', phrase: '' }, phrase = c.datePhrase || d.phrase;
        if (d.date || phrase) out.push(...lines(level + 2, 'DATE', d.date));
        if (phrase) out.push(...lines(level + 3, 'PHRASE', phrase));
        if (c.text) out.push(...lines(level + 2, 'TEXT', c.text));
      }
      if (c.quality) out.push(`${level + 1} QUAY ${c.quality}`);
      for (const l of c.media || []) if (known.has(ptr(l.id))) out.push(`${level + 1} OBJE ${ptr(l.id)}`, ...rawLines(l.extra, level + 2, known));
      if (c.note) out.push(...noteLines(level + 1, c.note));
      out.push(...rawLines(c.extra, level + 1, known));
    }
    return out;
  }

  /** RESN: our "private" mark, and what else another program put there */
  function restriction(level, x) {
    const resn = (x.private ? ['CONFIDENTIAL'] : []).concat((x.resn || []).filter(v => v !== 'PRIVACY'));
    if (x.private && (x.resn || []).includes('PRIVACY')) resn[0] = 'PRIVACY';
    return resn.length ? [`${level} RESN ${resn.join(', ')}`] : [];
  }

  function eventLines(owner, ev, known, noteLines) {
    const out = [];
    if (M.isBlankAttribute(ev)) return out; // "Occupation" with nothing filled in says nothing
    const t = ev.type;
    const value = (ev.value || '').trim();
    const date = ev.date ? Dates.toGed7(ev.date) : null;
    // (a place can have map coordinates and no name, and a date only a time)
    const hasDate = date || ev.datePhrase || (ev.dateExtra || []).length, hasPlace = ev.place || (ev.placeExtra || []).length;
    const happened = !hasDate && !hasPlace && !ev.unsure && !M.isNotMarriedMarker(ev); // a date or place says so by itself
    if (t === 'EVEN' || t === 'FACT') {
      out.push(...lines(1, t, value));
      out.push(...lines(2, 'TYPE', (ev.kind || '').trim() || M.EVENT_LABELS[t]));
    } else if (isAttr(owner, t) && COUNTS.has(t) && !/^\d+$/.test(value)) {
      // "Number of children: three or four": GEDCOM 7 only takes a whole number there, so it is a fact with that name
      out.push(...lines(1, 'FACT', value), ...lines(2, 'TYPE', M.EVENT_LABELS[t]));
    } else if (isAttr(owner, t)) {
      out.push(...lines(1, t, value));
      // An ID number has to say what kind it is
      if (t === 'IDNO' && !(ev.extra || []).some(l => /^0 TYPE\b/.test(l))) out.push(...lines(2, 'TYPE', M.EVENT_LABELS[t]));
    } else if (isEvent(owner, t)) {
      out.push(`1 ${t}${happened ? ' Y' : ''}`);
      // The program's "details" for an event (e.g. "Cremation: ashes scattered at sea") is its TYPE
      if (value) out.push(...lines(2, 'TYPE', value));
    } else {
      // Not a GEDCOM 7 event for this kind of record: a generic event named after it
      out.push(...lines(1, 'EVEN', value));
      out.push(...lines(2, 'TYPE', M.EVENT_LABELS[t] || t));
    }
    if (hasDate) {
      const phrase = ev.datePhrase || (date && date.phrase) || '';
      out.push(...lines(2, 'DATE', date ? date.date : ''));
      if (phrase) out.push(...lines(3, 'PHRASE', phrase));
      out.push(...rawLines(ev.dateExtra, 3, known));
    }
    if (ev.sortDate) {
      const s = Dates.toGed7(ev.sortDate) || { date: '', phrase: '' };
      out.push(...lines(2, 'SDATE', s.date));
      if (s.phrase) out.push(...lines(3, 'PHRASE', s.phrase));
      out.push(...rawLines(ev.sortExtra, 3, known));
    }
    out.push(...restriction(2, ev));
    if (hasPlace) { out.push(...lines(2, 'PLAC', ev.place)); out.push(...rawLines(ev.placeExtra, 3, known)); }
    if (ev.cause) out.push(...lines(2, 'CAUS', ev.cause));
    if (ev.note) out.push(...noteLines(2, ev.note));
    out.push(...citationLines(2, ev, known, noteLines));
    out.push(...rawLines(ev.extra, 2, known));
    return out;
  }

  /** Contact details kept from an older file (ADDR, PHON, _EMAIL, _URL directly on the person)
   * aren't allowed there in GEDCOM 7: they go in a Residence. */
  function contactAsResidence(extra, known) {
    const kept = [], contact = [];
    let cur = null;
    for (const l of extra || []) {
      if (/^0 /.test(l)) cur = CONTACT.has(l.split(' ')[1]) ? contact : kept;
      (cur || kept).push(l);
    }
    if (!contact.length) return { kept, lines: [] };
    const nodes = parseLines(contact.join('\n'));
    const out = ['1 RESI'];
    for (const n of nodes) {
      if (n.tag === 'ADDR') {
        let label = n.value;
        if (!label) {
          const v = (t) => childVal(n, t);
          label = [v('_NAME'), v('ADR1'), v('ADR2'), v('ADR3'), [[v('CITY'), v('STAE')].filter(Boolean).join(', '), v('POST')].filter(Boolean).join(' '), v('CTRY')].filter(Boolean).join('\n');
        }
        out.push(...lines(2, 'ADDR', label));
        for (const c of n.children) out.push(...rawLines(nodeToLines(c, 1), 3, known));
      } else {
        const tag = { _EMAIL: 'EMAIL', _URL: 'WWW' }[n.tag] || n.tag;
        out.push(...lines(2, tag, n.value));
        for (const c of n.children) out.push(...rawLines(nodeToLines(c, 1), 3, known));
      }
    }
    return { kept, lines: out };
  }

  // ---------- what GEDCOM 5.5.1 wrote differently ----------
  const words = (list) => Object.assign(Object.create(null), list); // looked up by what someone typed: nothing but these is in them
  const LANGUAGES = words();
  /** "English" -> "en" (null if we don't know it) */
  function languageTag(name) {
    if (!LANGUAGES.english && typeof Intl !== 'undefined' && Intl.DisplayNames) {
      const names = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' }), az = 'abcdefghijklmnopqrstuvwxyz';
      for (const a of az) for (const b of az) { const n = names.of(a + b); if (n && !(n.toLowerCase() in LANGUAGES)) LANGUAGES[n.toLowerCase()] = a + b; }
    }
    return LANGUAGES[name.trim().toLowerCase()] || null;
  }
  const ROLES = words({ child: 'CHIL', clergy: 'CLERGY', father: 'FATH', friend: 'FRIEND', godparent: 'GODP', godfather: 'GODP', godmother: 'GODP', husband: 'HUSB', mother: 'MOTH', 'multiple birth': 'MULTIPLE',
    neighbour: 'NGHBR', neighbor: 'NGHBR', officiator: 'OFFICIATOR', parent: 'PARENT', spouse: 'SPOU', wife: 'WIFE', witness: 'WITN' });
  const isAge = (v) => /^([<>] )?(?=\d)(\d+y ?)?(\d+m ?)?(\d+w ?)?(\d+d)?$/.test(v) && !/ $|[a-z]\d/.test(v);
  const AGE_WORDS = words({ child: '< 8y', infant: '< 1y', stillborn: '0y' });
  function age7(v) {
    const s = v.trim().toLowerCase();
    if (s in AGE_WORDS) return AGE_WORDS[s];
    const t = s.replace(/^([<>])\s*/, '$1 ').replace(/([a-z])\s*(?=\d)/g, '$1 ').replace(/^((?:[<>] )?\d+)$/, '$1y');
    return isAge(t) ? t : '';
  }
  /**
   * Lines kept from a GEDCOM 5.5.1 file, turned into what GEDCOM 7 has instead (https://gedcom.io/migrate/): record numbers,
   * ages in words, how an associated person is related, languages by name, and record names with letters GEDCOM 7 doesn't allow.
   * Other programs' own structures ("_TAG" and all under it) are left as they are.
   */
  function modernise(list) {
    const xrefs = list.map(l => /^0 (@[^@ ]+@) /.exec(l)).filter(Boolean).map(m => m[1]), taken = new Set(xrefs), renamed = new Map();
    for (const x of xrefs) {
      if (/^@[A-Z0-9_]+@$/.test(x)) continue;
      const base = x.slice(1, -1).toUpperCase().replace(/[^A-Z0-9_]/g, '_');
      let to = `@${base}@`;
      for (let n = 2; taken.has(to) || to === '@VOID@'; n++) to = `@${base}_${n}@`;
      taken.add(to);
      renamed.set(x, to);
    }
    const out = [], path = [];
    let drop = Infinity, deeper = Infinity;
    for (const line of list) {
      const m = /^(\d+) (@[^@ ]+@ )?(\S+)(?: (.*))?$/s.exec(line);
      if (!m) { out.push(line); continue; }
      const level = +m[1], tag = m[3], v = m[4] || '';
      if (level > drop) continue;
      drop = Infinity;
      if (level <= deeper) deeper = Infinity;
      const at = level + (deeper < Infinity ? 1 : 0);
      path.length = level;
      const parent = path[level - 1] || '';
      path[level] = tag;
      const put = (t, value) => out.push(`${at} ${m[2] ? (renamed.get(m[2].trim()) || m[2].trim()) + ' ' : ''}${t}${value ? ' ' + value : ''}`);
      if (path.some(t => t && t[0] === '_')) put(tag, renamed.get(v) || v);
      else if (tag === 'SUBN') drop = level; // for a church system that is no longer used
      else if ((tag === 'AFN' || tag === 'RFN' || tag === 'RIN') && v) {
        const r = tag === 'RFN' && /^([^:\s]+):(.+)$/.exec(v);
        put('EXID', r ? r[2] : v);
        out.push(`${at + 1} TYPE ${OLD_ID}${tag}${r ? '#' + r[1] : ''}`);
      } else if (tag === 'RELA' && parent === 'ASSO') {
        const role = ROLES[v.trim().toLowerCase()];
        put('ROLE', role || 'OTHER');
        if (v) { out.push(`${at + 1} PHRASE ${v}`); deeper = level; }
      } else if (tag === 'AGE' && v && !isAge(v)) {
        put('AGE', age7(v));
        if (!/^[<>\d\s]+[a-z\d\s]*$/i.test(v) || !age7(v)) out.push(`${at + 1} PHRASE ${v}`);
      } else if (tag === 'LANG' && !/^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/.test(v)) put('LANG', languageTag(v) || v);
      else if (tag === 'RESN') put('RESN', v.toUpperCase());
      else if (tag === 'STAT' && parent === 'FAMC') put('STAT', v.toUpperCase()); // proven, disproven or challenged
      else if (tag === 'STAT' && /^(DNS\/CAN|PRE-1970)$/.test(v)) put('STAT', v.replace(/[/-]/, '_'));
      else put(tag, renamed.get(v) || v);
    }
    // An association has to say what it is
    for (let i = out.length - 1; i >= 0; i--) {
      const m = /^(\d+) ASSO @/.exec(out[i]);
      if (!m) continue;
      let role = false;
      for (let j = i + 1; j < out.length && parseInt(out[j], 10) > +m[1]; j++) if (out[j].startsWith(`${+m[1] + 1} ROLE`)) role = true;
      if (!role) out.splice(i + 1, 0, `${+m[1] + 1} ROLE OTHER`);
    }
    return out;
  }

  /**
   * Write the tree as GEDCOM 7.0 text.
   * opts.excludePrivate: leave out people, families and events marked private (for sharing)
   */
  function exportGedcom7(tree, opts) {
    opts = Object.assign({ excludePrivate: false }, opts || {});
    if (opts.excludePrivate) tree = tree.withoutPrivateParts();
    const whole = tree.data, skip = new Set(opts.excludePrivate ? Object.values(whole.people).filter(p => p.private).map(p => p.id) : []);
    if (skip.size) tree = new M.Tree(G.leaveOut(whole, skip));
    const d = tree.data;
    // Our tags, renamed where lines kept from another program use the same name
    const theirs = new Set([...JSON.stringify(d).matchAll(/"\d+ (?:@[^@ ]+@ )?(_[A-Z0-9_]+)(?=[ "])/g)].map(m => m[1]).concat((d.meta.schema || []).map(l => l.split(' ')[0])));
    own = Object.fromEntries(Object.keys(EXT).map(t => { let n = t; while (theirs.has(n)) n = '_FT' + n; return [t, n]; }));
    // A family with nobody left in it goes too
    const famIds = tree.familyIds().filter(id => { const f = d.families[id], all = [f.husband, f.wife, ...f.children].filter(Boolean); return !skip.size || !all.length || !all.every(x => skip.has(x)); });
    const known = new Set();
    for (const id of Object.keys(d.people)) if (!skip.has(id)) known.add(ptr(id));
    for (const id of famIds) known.add(ptr(id));
    for (const id of Object.keys(d.media || {})) known.add(ptr(id));
    // Sources that are only about people left out go with them
    const shared = (id) => M.sharedFamily(d.families[id], skip);
    const src = { sources: Object.assign({}, d.sources), repositories: Object.assign({}, d.repositories) };
    if (skip.size) M.dropSources(src, M.sourcesOnlyFor(whole, [...Object.values(d.people).filter(p => !skip.has(p.id)), ...famIds.map(shared)]));
    for (const id of [...Object.keys(src.sources), ...Object.keys(src.repositories)]) known.add(ptr(id));
    const mediaLinks = (owner) => (owner.media || []).filter(l => d.media[l.id]).flatMap(l => [`1 OBJE ${ptr(l.id)}`, ...rawLines(l.extra, 2, known)]);
    for (const l of d.meta.gedcomExtra || []) { const m = /^0 (@[^@ ]+@) /.exec(l); if (m) known.add(m[1]); }
    const okPerson = (id) => id && d.people[id] && !skip.has(id);
    // A note that came with more than its text (its language, a translation, its source) is written as it was, if the text is still the same
    let on = ''; // the record being written: what is kept about a note goes by that and its text
    const detailed = new Map((d.meta.noteDetails || []).map(x => [(x.of || '') + '\n' + x.text, x.extra]));
    const noteLines = (level, text) => { const kept = detailed.get(on + '\n' + text) || detailed.get('\n' + text); return kept ? rawLines(kept, level, known) : lines(level, 'NOTE', text); };
    const chan = (rec) => { const ch = gedDate(rec.changed); return ch ? ['1 CHAN', `2 DATE ${ch.date}`, `3 TIME ${ch.time}`, ...rawLines(rec.changeExtra, 2, known)] : []; };
    const kept = (list, id, key) => { const x = (list || []).find(y => y[key] === id); return x ? rawLines(x.extra, 2, known) : []; };

    const out = ['0 HEAD', '1 GEDC', '2 VERS 7.0', '1 SCHMA'];
    for (const [tag, name] of Object.entries(EXT)) out.push(`2 TAG ${own[tag]} ${EXT_BASE}${name}`);
    for (const l of d.meta.schema || []) out.push(`2 TAG ${l}`); // other programs' own tags, so they stay understood
    out.push('1 SOUR FamilyTree', ...(M.program.version ? [`2 VERS ${M.program.version}`] : []), '2 NAME FamilyTree');
    const hd = gedDate(d.meta.modified) || gedDate(M.nowStamp());
    out.push(`1 DATE ${hd.date}`, `2 TIME ${hd.time}`);
    if (d.meta.title) out.push(...lines(1, own._TITLE, d.meta.title));
    if (d.meta.created) out.push(`1 ${own._CREATED} ${oneLine(d.meta.created)}`);
    if (okPerson(d.meta.homePerson)) out.push(`1 ${own._HOME} ${ptr(d.meta.homePerson)}`);
    for (const b of d.bookmarks || []) if (okPerson(b)) out.push(`1 ${own._BOOKMARK} ${ptr(b)}`);
    out.push(...rawLines(d.meta.headExtra, 1, known));

    for (const p of tree.people()) {
      if (skip.has(p.id)) continue;
      on = p.id;
      out.push(`0 ${ptr(p.id)} INDI`);
      out.push(...restriction(1, p));
      const names = p.names.length ? p.names : M.blankPerson(p.id).names;
      const main = names.find(n => n.type === 'birth') || names[0];
      out.push(...nameLines(main, true, p.nicks, known, noteLines));
      for (const n of names) if (n !== main) out.push(...nameLines(n, false, null, known, noteLines));
      if (['M', 'F', 'X'].includes(p.sex)) out.push(`1 SEX ${p.sex}`);
      if (p.title) out.push(...lines(1, 'TITL', p.title));
      if (p.description) out.push(...lines(1, 'DSCR', p.description));
      for (const ev of p.events) out.push(...eventLines('INDI', ev, known, noteLines));
      if (p.neverMarried) out.push('1 NO MARR');
      if (p.living) out.push('1 NO DEAT');
      // The main parents first: in GEDCOM 7 the first FAMC is the preferred one
      const sorted = { famc: p.famc.filter(fc => d.families[fc.fam]).map(fc => Object.assign({}, fc)) };
      M.orderParents(sorted);
      for (const fc of sorted.famc) {
        out.push(`1 FAMC ${ptr(fc.fam)}`);
        if (fc.pedi && fc.pedi !== 'birth') {
          if (PEDI_STD[fc.pedi]) out.push(`2 PEDI ${PEDI_STD[fc.pedi]}`);
          else { out.push('2 PEDI OTHER'); out.push(...lines(3, 'PHRASE', fc.pedi)); }
        } else if (fc.pediExtra) out.push('2 PEDI BIRTH');
        out.push(...rawLines(fc.pediExtra, 3, known), ...rawLines(fc.extra, 2, known));
      }
      for (const fid of p.fams) if (d.families[fid]) out.push(`1 FAMS ${ptr(fid)}`, ...kept(p.famLinks, fid, 'fam'));
      if (p.refn) out.push(...lines(1, 'REFN', p.refn));
      if (p.uid) out.push(`1 UID ${oneLine(p.uid)}`);
      if (p.fsid) { out.push(`1 EXID ${oneLine(p.fsid)}`); out.push(`2 TYPE ${FAMILYSEARCH}`); }
      for (const n of p.notes) out.push(...noteLines(1, n));
      for (const tg of p.tags || []) out.push(...lines(1, own._TAG, tg));
      out.push(...citationLines(1, p, known, noteLines));
      out.push(...mediaLinks(p));
      const c = contactAsResidence(p.extra, known);
      out.push(...c.lines);
      out.push(...rawLines(c.kept, 1, known), ...chan(p));
    }

    for (const f of famIds.map(shared)) {
      on = f.id;
      out.push(`0 ${ptr(f.id)} FAM`, ...restriction(1, f));
      for (const ev of f.events) out.push(...eventLines('FAM', ev, known, noteLines));
      if (f.notMarried) out.push('1 NO MARR');
      if (okPerson(f.husband)) out.push(`1 HUSB ${ptr(f.husband)}`, ...kept(f.members, f.husband, 'id'));
      if (okPerson(f.wife)) out.push(`1 WIFE ${ptr(f.wife)}`, ...kept(f.members, f.wife, 'id'));
      for (const c of f.children) if (okPerson(c)) out.push(`1 CHIL ${ptr(c)}`, ...kept(f.members, c, 'id'));
      if (f.uid) out.push(`1 UID ${oneLine(f.uid)}`);
      for (const n of f.notes) out.push(...noteLines(1, n));
      out.push(...citationLines(1, f, known, noteLines));
      out.push(...mediaLinks(f));
      // Someone known only by name keeps their place, unless a person has since been put there
      const only = M.namedOnly(f, (tag) => !!(tag === 'HUSB' ? f.husband : tag === 'WIFE' ? f.wife : null));
      out.push(...only.notes.flatMap(n => lines(1, 'NOTE', n)), ...rawLines(only.extra, 1, known), ...chan(f));
    }

    const inOrder = (coll) => Object.values(coll).sort((a, b) => M.idNum(a.id) - M.idNum(b.id));
    for (const s of inOrder(src.sources)) {
      on = s.id;
      out.push(`0 ${ptr(s.id)} SOUR`);
      for (const [k, tag] of [['title', 'TITL'], ['author', 'AUTH'], ['publ', 'PUBL'], ['abbr', 'ABBR'], ['text', 'TEXT']]) if (s[k]) out.push(...lines(1, tag, s[k]), ...(k === 'author' ? rawLines(s.authorExtra, 2, known) : []));
      if (s.type) out.push(...lines(1, own._TYPE, s.type));
      if (s.other) out.push(...lines(1, own._OTHER, s.other));
      if (s.quality) out.push(`1 ${own._QUAY} ${s.quality}`);
      if (s.repo && known.has(ptr(s.repo))) {
        out.push(`1 REPO ${ptr(s.repo)}`);
        if (s.callno) out.push(...lines(2, 'CALN', s.callno), ...rawLines(s.callExtra, 3, known));
        out.push(...rawLines(s.repoExtra, 2, known));
      } else if (s.callno) out.push('1 REPO @VOID@', ...lines(2, 'CALN', s.callno), ...rawLines(s.callExtra, 3, known)); // a number, but not where it is kept
      if (s.uid) out.push(`1 UID ${oneLine(s.uid)}`);
      for (const n of s.notes) out.push(...noteLines(1, n));
      out.push(...mediaLinks(s), ...rawLines(s.extra, 1, known), ...chan(s));
    }
    for (const r of inOrder(src.repositories)) {
      out.push(`0 ${ptr(r.id)} REPO`, ...lines(1, 'NAME', r.name || 'Unknown'));
      if (r.address) out.push(...lines(1, 'ADDR', r.address));
      out.push(...rawLines(r.extra, 1, known), ...chan(r));
    }

    // Photos (only those something in this file links to, so not those of private people when they're left out)
    const used = new Set(out.map(l => /^\d+ OBJE @([^@ ]+)@$/.exec(l)).filter(Boolean).map(m => m[1]));
    for (const id of Object.keys(d.media || {}).sort((a, b) => M.idNum(a) - M.idNum(b))) {
      const m = d.media[id];
      if (!used.has(id) && (!m.keep || opts.excludePrivate)) continue; // (keep: nothing used it in the file it came from either)
      out.push(`0 ${ptr(id)} OBJE`);
      out.push(...lines(1, 'FILE', m.file || 'media/missing'));
      out.push(`2 FORM ${oneLine(m.form || '') || M.MediaFiles.formFor(m.file) || 'application/octet-stream'}`);
      if (m.medi) out.push(`3 MEDI ${oneLine(m.medi)}`, ...rawLines(m.mediExtra, 4, known));
      if (m.title) out.push(...lines(2, 'TITL', m.title));
      out.push(...rawLines(m.fileExtra, 2, known), ...rawLines(m.extra, 1, known));
      if (m.uid) out.push(`1 UID ${oneLine(m.uid)}`);
      out.push(...chan(m));
    }

    if (d.meta.gedcomExtra) out.push(...rawLines(d.meta.gedcomExtra, 0, known));
    out.push('0 TRLR');
    // The mark at the start says the file is UTF-8 (GEDCOM 7 asks for it)
    return '\uFEFF' + M.allowedText(modernise(out).join('\r\n')) + '\r\n';
  }

  // ======================================================================================
  // Reading
  // ======================================================================================

  /** Which GEDCOM version a file says it is: '7.0', '5.5.1', ... ('' if it doesn't say). */
  function gedcomVersion(text) {
    const m = /^﻿?0 HEAD[\s\S]*?\n1 GEDC\s*\r?\n2 VERS (\S+)/.exec(text.slice(0, 5000));
    return m ? m[1] : '';
  }

  /** NAME payload + pieces -> our name record. */
  function readName(node) {
    const all = (t) => node.children.filter(c => c.tag === t && c.value.trim());
    const piece = (t) => all(t).map(c => c.value.trim()).join(' '); // a part may be on several lines ("SURN García", "SURN López")
    const npfx = piece('NPFX'), surn = piece('SURN'), nsfx = piece('NSFX');
    let givn = piece('GIVN'), v = node.value.trim();
    if (npfx && v.startsWith(noSlash(npfx) + ' ')) v = v.slice(npfx.length + 1);
    const ends = !!nsfx && v.endsWith(' ' + noSlash(nsfx));
    if (ends) v = v.slice(0, -nsfx.length - 1);
    const m = /^(.*?)\/(.*?)\/(.*)$/.exec(v);
    const rec = { given: '', surname: '', prefix: npfx, suffix: nsfx };
    // The whole name is what the NAME line says. If its parts say more, or are split another way, they are kept beside it
    const pieces = () => {
      const list = [];
      for (const [of, tags, main] of [['given', ['GIVN'], 'GIVN'], ['surname', ['SPFX', 'SURN'], 'SURN'], ['suffix', ['NSFX'], 'NSFX']]) {
        const nodes = tags.flatMap(all), plain = nodes.length === 1 && nodes[0].tag === main && noSlash(nodes[0].value) === noSlash(rec[of]);
        if (nodes.length && !plain) list.push({ of, text: rec[of], extra: nodes.flatMap(c => nodeToLines(c, node.level + 1)) });
      }
      if (list.length) rec.pieces = list;
      return rec;
    };
    if (!m) { rec.given = givn || v; rec.surname = surn; return pieces(); }
    const before = m[1].trim(), after = m[3].trim();
    // A GIVN with only some of the given names doesn't replace the ones on the NAME line
    if (before ? noSlash(givn) !== before : !after.startsWith(noSlash(givn))) { if (before || after) givn = ''; }
    rec.surname = surn && noSlash(surn) === m[2].trim() ? surn : m[2].trim() || surn;
    if (!before && after) {
      // Surname written first: "/Lam/ Mei-ling"
      if (givn) { rec.given = givn; rec.surnameFirst = true; const rest = after.slice(givn.length).trim(); if (!nsfx && after.startsWith(noSlash(givn)) && rest) rec.suffix = rest; }
      else { const s = G.splitName(m[0]); rec.given = s.given; if (s.surnameFirst) rec.surnameFirst = true; else if (!nsfx) rec.suffix = s.suffix; }
    } else {
      rec.given = givn || before;
      // (a suffix that is written another way after the name is kept beside it too)
      if (after && noSlash(nsfx) !== after) rec.suffix = after + (ends ? ' ' + nsfx : '');
    }
    return pieces();
  }

  /** A note written as HTML becomes its plain text, with the HTML as a translation of it (see Tree.noteLines). GEDCOM 7 gives both the
   * same meaning, and this way the text can be searched and edited. Nothing under another program's own tags is changed. */
  function plainNotes(node) {
    for (const c of node.children) {
      if (c.tag.startsWith('_')) continue;
      const mime = c.tag === 'NOTE' && c.children.find(x => x.tag === 'MIME' && x.value.trim().toLowerCase() === 'text/html');
      const words = mime && RichText.toText(RichText.fromHtml(c.value, false, true));
      if (words) {
        const under = c.level + 1;
        c.children[c.children.indexOf(mime)] = Object.assign({}, mime, { tag: 'TRAN', value: c.value, level: under, children: [Object.assign({}, mime, { level: under + 1, value: 'text/html' })] });
        c.value = words;
      }
      plainNotes(c);
    }
  }

  function importGedcom7(text, opts) {
    opts = opts || {};
    const roots = parseLines(text);
    const renumbered = G.numberRecords(roots, text);
    const sharedNotes = inlineSharedNotes(roots);
    roots.forEach(plainNotes);
    const from = child(roots.find(r => r.tag === 'HEAD') || { children: [] }, 'SOUR') || { value: '', children: [] };
    const ours = from.value.trim() === 'FamilyTree', oldWriter = ours && childVal(from, 'VERS').trim() === '1.0';
    // lost: what the person should know can't be kept as it was
    const report = { people: 0, families: 0, notes: 0, skipped: {}, warnings: [], source: '', version: '7.0', damaged: roots.damaged, lost: [] };
    if (!roots.some(r => r.tag === 'TRLR')) report.lost.push(G.CUT_SHORT);
    if (sharedNotes.shared && !ours) report.lost.push('Shared notes have been copied to each place they were used. Editing one copy won\'t change the others.');
    if (Object.keys(sharedNotes.left).length) report.lost.push(`Shared notes had details of their own, which were not imported: ${Object.entries(sharedNotes.left).map(([tag, n]) => `${n} ${tag}`).join(', ')}.`);
    if (renumbered) report.lost.push(G.numberedText(renumbered));
    const skipped = (what) => { report.skipped[what] = (report.skipped[what] || 0) + 1; };
    const head = roots.find(r => r.tag === 'HEAD') || { children: [] };
    report.source = childVal(child(head, 'SOUR') || { children: [] }, 'NAME') || childVal(head, 'SOUR');

    // Extension tags are known by their URI: find what this file calls ours
    const schema = {};
    const schma = child(head, 'SCHMA');
    for (const t of schma ? schma.children.filter(c => c.tag === 'TAG') : []) {
      const [tag, uri] = t.value.split(/\s+/);
      schema[uri] = tag;
    }
    // (In a file from another program that doesn't say so, "_TAG" isn't ours.)
    const tagFor = (name) => schema[EXT_BASE + EXT[name]] || (ours ? name : null);
    const T = { title: tagFor('_TITLE'), home: tagFor('_HOME'), bookmark: tagFor('_BOOKMARK'), created: tagFor('_CREATED'), tag: tagFor('_TAG'), type: tagFor('_TYPE'), other: tagFor('_OTHER'), refn: tagFor('_REFN'), quality: tagFor('_QUAY') };

    const data = M.Tree.emptyData(childVal(head, T.title) || opts.title || 'Family Tree');
    const created = childVal(head, T.created);
    if (created) data.meta.created = created;
    const hdDate = child(head, 'DATE');
    if (hdDate) { const iso = chanToIso({ children: [{ tag: 'CHAN', children: [hdDate] }] }); if (iso) data.meta.modified = iso; }

    // The rest of the header (copyright, language, note, submitter...) is kept as it is
    const OWN_HEAD = new Set(['GEDC', 'SCHMA', 'SOUR', 'DATE', 'CHAR', ...Object.values(T)]);
    const keptHead = head.children.filter(c => !OWN_HEAD.has(c.tag));
    if (keptHead.length) data.meta.headExtra = keptHead.flatMap(c => nodeToLines(c, 1));
    const otherTags = (schma ? schma.children.filter(c => c.tag === 'TAG') : []).map(c => c.value.trim())
      .filter(v => { const uri = v.split(/\s+/)[1]; return uri && !uri.startsWith(EXT_BASE); });
    if (otherTags.length) data.meta.schema = otherTags;

    // What else a note has (its language, its source) is remembered by the record it is on and its text, so that only works if no
    // other note on that record has the same text and different details
    let wordings = new Map(), owner = '';
    const collect = (n) => { for (const c of n.children) { if (c.tag === 'NOTE') wordings.set(c.value, (wordings.get(c.value) || new Set()).add(nodeToLines(c, c.level).join('\n'))); else collect(c); } };
    /** Before reading the notes of a record */
    const startOn = (r, id) => { owner = id; wordings = new Map(); collect(r); };
    /** Can this note go in one of the program's own note boxes? If not, it is kept as it is, with the other imported data. */
    const isNote = (n) => n.tag === 'NOTE' && (!n.children.length || wordings.get(n.value).size === 1);
    /** The text of notes that go in one box. What else they had is remembered with the text, to be written back. */
    const noteText = (...notes) => {
      const text = notes.map(n => n.value).filter(Boolean).join('\n');
      if (text && notes.some(n => n.children.length)) {
        const list = data.meta.noteDetails = data.meta.noteDetails || [];
        if (!list.some(x => x.of === owner && x.text === text)) list.push({ of: owner, text, extra: notes.flatMap(n => nodeToLines(n, n.level)) });
      }
      return text;
    };
    const changeExtra = (r) => { const c = child(r, 'CHAN'), x = c ? c.children.filter(k => k.tag !== 'DATE').flatMap(k => nodeToLines(k, 2)) : []; return x.length ? { changeExtra: x } : {}; };

    const pMap = new Map(), fMap = new Map(), mMap = new Map(), sMap = new Map(), rMap = new Map();
    const pUsed = new Set(), fUsed = new Set(), mUsed = new Set(), sUsed = new Set(), rUsed = new Set();
    G.reserveIds(roots, text, { I: pUsed, F: fUsed, M: mUsed, S: sUsed, R: rUsed });
    for (const r of roots) {
      if (r.tag === 'INDI' && r.xref) idFromXref(r.xref, 'I', pMap, pUsed);
      if (r.tag === 'FAM' && r.xref) idFromXref(r.xref, 'F', fMap, fUsed);
      if (r.tag === 'OBJE' && r.xref) idFromXref(r.xref, 'M', mMap, mUsed);
      if (r.tag === 'SOUR' && r.xref) idFromXref(r.xref, 'S', sMap, sUsed);
      if (r.tag === 'REPO' && r.xref) idFromXref(r.xref, 'R', rMap, rUsed);
    }
    const keep = (node, base) => nodeToLines(node, base);
    /** Put a SOUR line onto the person, family, name or event it is under. False if it isn't a citation we can use. */
    const cite = (c, thing) => {
      if (c.tag === 'SOUR') G.writtenOut(c, data, sMap, sUsed);
      const x = c.tag === 'SOUR' && G.readCitation(c, sMap, (d) => Dates.fromGed7(d.value, childVal(d, 'PHRASE')),
        (o) => (mMap.has(o.value.trim()) ? M.clean({ id: mMap.get(o.value.trim()), extra: o.children.flatMap(k => keep(k, o.level + 1)) }) : null), { noteText, isNote, refnTag: T.refn });
      if (x) thing.citations = (thing.citations || []).concat(x);
      return !!x;
    };

    /** RESN: the program has one "private" switch. The rest, and which word was used, is only kept */
    function readRestriction(c, x) {
      const vals = c.value.split(',').map(v => v.trim().toUpperCase());
      if (vals.includes('CONFIDENTIAL') || vals.includes('PRIVACY')) x.private = true;
      const other = vals.filter(v => v === 'LOCKED' || v === 'PRIVACY' || /^_[A-Z0-9_]+$/.test(v));
      if (other.length) x.resn = other;
    }
    const addEvent = (x, ev) => { if (!M.isBlankAttribute(ev)) x.events.push(ev); };

    function readEvent(owner, node) {
      const byLabel = nonStandardByLabel(owner);
      const ev = { type: node.tag };
      const used = new Set();
      const typeNode = child(node, 'TYPE'), kind = typeNode ? typeNode.value.trim() : '';
      if (node.tag === 'EVEN' || node.tag === 'FACT') {
        used.add(typeNode);
        if (node.tag === 'EVEN' && byLabel[kind.toLowerCase()]) ev.type = byLabel[kind.toLowerCase()];
        else if (node.tag === 'FACT' && !/^\d+$/.test(node.value.trim()) && [...COUNTS].some(t => isAttr(owner, t) && M.EVENT_LABELS[t] === kind)) ev.type = [...COUNTS].find(t => M.EVENT_LABELS[t] === kind);
        else if (kind && kind !== M.EVENT_LABELS[node.tag]) ev.kind = kind;
        if (node.value) ev.value = node.value;
      } else if (isEvent(owner, node.tag)) {
        const words = /^y?$/i.test(node.value.trim()) ? '' : node.value.trim(); // "1 BURI at sea" isn't standard, but it says something
        if (typeNode) used.add(typeNode);
        if (typeNode || words) ev.value = [typeNode && typeNode.value, words].filter(Boolean).join(': ');
        // No "Y", date or place: only a note that it may have happened. (Our own older files left the "Y" out.)
        if (!node.value.trim() && node.children.length && !child(node, 'DATE') && !child(node, 'PLAC') && !oldWriter) ev.unsure = true;
      } else {
        // (FamilyTree used to write an empty "Occupation" as if that was the occupation)
        if (node.value && !(ours && node.value === M.EVENT_LABELS[node.tag] && !node.children.length)) ev.value = node.value;
        if (ours && node.tag === 'IDNO' && typeNode && typeNode.value === M.EVENT_LABELS.IDNO && !typeNode.children.length) used.add(typeNode);
      }
      const dn = child(node, 'DATE');
      if (dn) {
        used.add(dn);
        const ph = child(dn, 'PHRASE');
        const r = Dates.fromGed7(dn.value, ph ? ph.value : '');
        if (r.date) ev.date = r.date;
        if (r.phrase) ev.datePhrase = r.phrase;
        const more = dn.children.filter(c => c !== ph);
        if (more.length) ev.dateExtra = more.flatMap(c => keep(c, dn.level + 1));
      }
      const sd = child(node, 'SDATE');
      if (sd) {
        used.add(sd);
        const ph = child(sd, 'PHRASE'), r = Dates.fromGed7(sd.value, ph ? ph.value : ''), more = sd.children.filter(c => c !== ph || r.phrase);
        if (r.date) { ev.sortDate = r.date; if (more.length) ev.sortExtra = more.flatMap(c => keep(c, sd.level + 1)); }
      }
      const resn = child(node, 'RESN');
      if (resn) { used.add(resn); readRestriction(resn, ev); }
      const pl = child(node, 'PLAC');
      if (pl) {
        used.add(pl);
        if (pl.value.trim()) ev.place = pl.value.trim();
        if (pl.children.length) ev.placeExtra = pl.children.flatMap(c => keep(c, pl.level + 1));
      }
      const caus = child(node, 'CAUS');
      if (caus && !caus.children.length) { used.add(caus); ev.cause = caus.value; }
      const notes = node.children.filter(isNote);
      if (notes.length) { notes.forEach(n => used.add(n)); ev.note = noteText(...notes); }
      const extra = node.children.filter(c => !used.has(c) && !cite(c, ev));
      if (extra.length) ev.extra = extra.flatMap(c => keep(c, node.level + 1));
      // An event someone called "Property", with nothing else filled in, is that and not a built-in fact that is empty
      if (ev.type !== node.tag && M.isBlankAttribute(ev)) { ev.type = node.tag; ev.kind = kind; }
      return ev;
    }

    for (const r of roots) {
      if (r.tag !== 'INDI') continue;
      const id = pMap.get(r.xref);
      startOn(r, id);
      const p = M.blankPerson(id);
      p.names = [];
      p.changed = changedAt(r);
      Object.assign(p, changeExtra(r));
      for (const c of r.children) {
        switch (c.tag) {
          case 'NAME': {
            const rec = readName(c);
            const typ = child(c, 'TYPE');
            const tv = typ ? typ.value.trim().toUpperCase() : '';
            const phrase = typ ? childVal(typ, 'PHRASE').trim() : '';
            let type = null;
            if (p.names.length === 0) type = 'birth';
            else if (tv === 'AKA') type = 'aka';
            else if (tv === 'MARRIED') type = 'married';
            const sound = type ? null : /^(phonetic|romanized)(?: \((.+)\))?$/i.exec(tv === 'OTHER' ? phrase : ''), system = type ? '' : M.soundOf(typ ? typ.value : '');
            const extra = [];
            if (sound) {
              type = sound[1].toLowerCase();
              const more = typ.children.filter(x => x.tag !== 'PHRASE').flatMap(x => keep(x, c.level + 1));
              if (sound[2] || more.length) extra.push('0 TYPE' + (sound[2] ? ' ' + sound[2] : ''), ...more);
            } else if (system) { type = system; extra.push(...keep(typ, c.level + 1)); } // "TYPE hiragana", which versions up to 2.3 wrote
            // A TYPE we can't show exactly (BIRTH, MAIDEN, IMMIGRANT...), or with more about it, is kept as it was
            else if (typ && (type === 'birth' || !type || typ.children.length)) extra.push(...keep(typ, c.level + 1));
            rec.type = type || 'aka';
            for (const s of c.children) {
              if (s === typ || ['NPFX', 'GIVN', 'SPFX', 'SURN', 'NSFX'].includes(s.tag)) continue;
              // Nicknames from any of the names are kept together, as the person's nicknames
              if (s.tag === 'NICK' && s.value.trim() && !s.children.length) { if (!p.nicks.includes(s.value)) p.nicks.push(s.value); continue; }
              if (cite(s, rec)) continue;
              extra.push(...keep(s, c.level + 1));
            }
            if (extra.length) rec.extra = extra;
            if (!rec.surnameFirst) delete rec.surnameFirst;
            p.names.push(rec);
            break;
          }
          case 'SEX': p.sex = /^[MFX]$/i.test(c.value) ? c.value.toUpperCase() : 'U'; break;
          case 'RESN': readRestriction(c, p); break;
          case 'TITL':
            if (!p.title && !c.children.length) p.title = c.value; else addEvent(p, readEvent('INDI', c));
            break;
          case 'DSCR':
            if (!c.children.length) p.description = p.description ? p.description + '\n' + c.value : c.value;
            else p.extra.push(...keep(c, 1));
            break;
          case 'NO':
            if (c.value.trim() === 'MARR' && !c.children.length) p.neverMarried = true;
            else if (c.value.trim() === 'DEAT' && !c.children.length) p.living = true;
            else p.extra.push(...keep(c, 1));
            break;
          case 'FAMS':
            if (fMap.has(c.value) && c.children.length) p.famLinks = (p.famLinks || []).concat({ fam: fMap.get(c.value), extra: c.children.flatMap(x => keep(x, 2)) });
            if (fMap.has(c.value)) { p.fams.push(fMap.get(c.value)); break; }
            if (c.value !== '@VOID@') report.warnings.push(`${id}: spouse family ${c.value} not found`);
            if (c.children.length) p.extra.push('0 FAMS @VOID@', ...c.children.flatMap(x => keep(x, 1)));
            break;
          case 'FAMC': {
            if (!fMap.has(c.value)) {
              // Parents with no record of their own can still have something said about them
              if (c.value !== '@VOID@') report.warnings.push(`${id}: parent family ${c.value} not found`);
              if (c.children.length) p.extra.push('0 FAMC @VOID@', ...c.children.flatMap(x => keep(x, 1)));
              break;
            }
            const fc = { fam: fMap.get(c.value) };
            const pedi = child(c, 'PEDI');
            if (pedi) {
              const v = pedi.value.trim().toUpperCase();
              const std = Object.keys(PEDI_STD).find(k => PEDI_STD[k] === v);
              if (std) fc.pedi = std;
              else if (v === 'OTHER') fc.pedi = G.pediWord(childVal(pedi, 'PHRASE')) || 'other';
            }
            // Wording beside the kind of link (for OTHER, that is the kind itself), and notes on it
            const words = pedi && pedi.value.trim().toUpperCase() !== 'OTHER' ? pedi.children : [];
            if (words.length) fc.pediExtra = words.flatMap(x => keep(x, 3));
            const more = c.children.filter(x => x !== pedi);
            if (more.length) fc.extra = more.flatMap(x => keep(x, 2));
            p.famc.push(fc);
            break;
          }
          case 'REFN': if (!p.refn && !c.children.length) p.refn = c.value.trim(); else p.extra.push(...keep(c, 1)); break;
          case 'UID': if (!p.uid) p.uid = c.value.trim(); else p.extra.push(...keep(c, 1)); break;
          case 'EXID':
            if (!p.fsid && [FAMILYSEARCH, FAMILYSEARCH_OLD].includes(childVal(c, 'TYPE').trim()) && c.children.length === 1) p.fsid = c.value.trim();
            else p.extra.push(...keep(c, 1));
            break;
          case 'NOTE': case 'SNOTE': {
            if (!isNote(c)) { p.extra.push(...keep(c, 1)); break; }
            const t = noteText(c); if (t) { p.notes.push(t); report.notes++; }
            break;
          }
          case 'CHAN': break;
          case 'OBJE': if (mMap.has(c.value)) p.media.push(Object.assign({ id: mMap.get(c.value) }, c.children.length ? { extra: c.children.flatMap(x => keep(x, 2)) } : {})); else p.extra.push(...keep(c, 1)); break;
          default:
            if (cite(c, p)) break;
            if (c.tag === T.tag && !c.children.length) { p.tags = (p.tags || []).concat(c.value); break; }
            if (G.notDead(c)) { p.living = true; break; }
            if (c.tag === 'EVEN' || c.tag === 'FACT' || INDI_EVENTS.has(c.tag) || INDI_ATTRS.has(c.tag)) addEvent(p, readEvent('INDI', c));
            else p.extra.push(...keep(c, 1));
        }
      }
      // In GEDCOM 7 the first FAMC is the preferred one
      if (p.famc.length > 1) p.famc[0].primary = true;
      if (!p.names.length) p.names = M.blankPerson(id).names;
      if (!p.uid) p.uid = M.newUid();
      data.people[id] = p;
      report.people++;
    }

    const others = []; // third partners: see morePartners
    for (const r of roots) {
      if (r.tag !== 'FAM') continue;
      const id = fMap.get(r.xref);
      startOn(r, id);
      const f = M.blankFamily(id);
      f.changed = changedAt(r);
      Object.assign(f, changeExtra(r));
      const member = (c, pid) => { if (c.children.length) f.members = (f.members || []).concat({ id: pid, extra: c.children.flatMap(x => keep(x, 2)) }); };
      const missing = (c) => { if (c.value.trim() && c.value !== '@VOID@') report.warnings.push(`${id}: ${c.tag === 'CHIL' ? 'child' : 'partner'} ${c.value} not found`); };
      /** A partner or child with no record of their own, only described in words: "1 WIFE @VOID@", "2 PHRASE Jane" */
      const nameOnly = (c) => { if (c.children.length) f.extra.push(`0 ${c.tag} @VOID@`, ...c.children.flatMap(x => keep(x, 1))); };
      for (const c of r.children) {
        switch (c.tag) {
          case 'HUSB': case 'WIFE': {
            const pid = pMap.get(c.value) || null;
            if (!pid) { missing(c); nameOnly(c); break; }
            const want = c.tag === 'HUSB' ? 'husband' : 'wife', other = want === 'husband' ? 'wife' : 'husband';
            if (!f[want]) f[want] = pid;
            else if (!f[other] && f[want] !== pid) f[other] = pid;
            else if (f[want] !== pid && f[other] !== pid) others.push({ family: id, tag: c.tag, id: pid });
            member(c, pid);
            break;
          }
          case 'CHIL': { const cid = pMap.get(c.value); if (!cid) { missing(c); nameOnly(c); } else { if (!f.children.includes(cid)) f.children.push(cid); member(c, cid); } break; }
          case 'RESN': readRestriction(c, f); break;
          case 'NO': if (c.value.trim() === 'MARR' && !c.children.length) f.notMarried = true; else f.extra.push(...keep(c, 1)); break;
          case 'UID': if (!f.uid) f.uid = c.value.trim(); else f.extra.push(...keep(c, 1)); break;
          case 'NOTE': case 'SNOTE': {
            if (!isNote(c)) { f.extra.push(...keep(c, 1)); break; }
            const t = noteText(c); if (t) { f.notes.push(t); report.notes++; }
            break;
          }
          case 'CHAN': break;
          case 'OBJE': if (mMap.has(c.value)) f.media.push(Object.assign({ id: mMap.get(c.value) }, c.children.length ? { extra: c.children.flatMap(x => keep(x, 2)) } : {})); else f.extra.push(...keep(c, 1)); break;
          default:
            if (cite(c, f)) break;
            if (c.tag === 'EVEN' || c.tag === 'FACT' || FAM_EVENTS.has(c.tag) || FAM_ATTRS.has(c.tag)) addEvent(f, readEvent('FAM', c));
            else f.extra.push(...keep(c, 1));
        }
      }
      if (!f.uid) f.uid = M.newUid();
      if (M.liftNotMarried(f)) report.warnings.push(`${id}: a "not married" marriage became Not married`);
      data.families[id] = f;
      report.families++;
    }

    G.morePartners(data, others, report);
    G.linkBothWays(data, report);

    // Our own header fields
    const ptrId = (v) => pMap.get((v || '').trim()) || null;
    const home = ptrId(childVal(head, T.home));
    const ids = Object.keys(data.people).sort((a, b) => M.idNum(a) - M.idNum(b));
    data.meta.homePerson = home || ids[0] || null;
    data.bookmarks = head.children.filter(c => c.tag === T.bookmark).map(c => ptrId(c.value)).filter(Boolean);

    for (const r of roots) {
      if (r.tag === 'SOUR' && r.xref) startOn(r, sMap.get(r.xref));
      if (r.tag === 'SOUR' && r.xref) data.sources[sMap.get(r.xref)] = G.readSource(r, sMap.get(r.xref), { rMap, mMap, typeTag: T.type, otherTag: T.other, qualityTag: T.quality, noteText, isNote });
      if (r.tag === 'REPO' && r.xref) data.repositories[rMap.get(r.xref)] = G.readRepository(r, rMap.get(r.xref));
    }
    // Photos and other files
    for (const r of roots) {
      if (r.tag !== 'OBJE' || !r.xref) continue;
      const id = mMap.get(r.xref);
      const m = { id, file: '', form: '', title: '' };
      const file = child(r, 'FILE');
      const extra = [];
      if (file) {
        m.file = file.value.trim();
        const form = child(file, 'FORM');
        if (form) {
          m.form = form.value.trim();
          const medi = child(form, 'MEDI');
          if (medi) { m.medi = medi.value.trim(); if (medi.children.length) m.mediExtra = medi.children.flatMap(c => keep(c, 4)); }
        }
        const titl = child(file, 'TITL');
        if (titl) m.title = titl.value;
        const more = file.children.filter(c => c !== form && c !== titl); // e.g. the same thing in another format
        if (more.length) m.fileExtra = more.flatMap(c => keep(c, 2));
      }
      for (const c of r.children) {
        if (c === file || c.tag === 'CHAN') continue;
        if (c.tag === 'UID' && !m.uid) { m.uid = c.value.trim(); continue; }
        extra.push(...keep(c, 1));
      }
      if (extra.length) m.extra = extra;
      m.changed = changedAt(r);
      Object.assign(m, changeExtra(r));
      data.media[id] = m;
    }

    // Records other than those above are kept as they are
    const otherTop = roots.filter(r => !['HEAD', 'TRLR', 'INDI', 'FAM'].includes(r.tag) && !(['SNOTE', 'NOTE'].includes(r.tag) && r.xref && !sharedNotes.unused.includes(r)) && !(['OBJE', 'SOUR', 'REPO'].includes(r.tag) && r.xref));
    if (otherTop.length) {
      data.meta.gedcomExtra = otherTop.flatMap(r => nodeToLines(r, 0));
      for (const r of otherTop) skipped(r.tag + ' record (kept)');
    }
    if (data.meta.noteDetails) data.meta.noteDetails.sort((a, b) => (a.text + '\n' + a.of < b.text + '\n' + b.of ? -1 : 1)); // the same order however the file is laid out
    G.fixLinks(data, [pMap, fMap, mMap, sMap, rMap]);
    M.keepUnused(data);
    return { data, report };
  }

  /** Open any family tree file: GEDCOM 7 (our own format) or an older GEDCOM (5.5.1, say).
   * Returns { data, report, kind: 'ged7' | 'gedcom' }. */
  function readTreeFile(text, opts) {
    const t = text.replace(/^\uFEFF?\s*/, ''); // some files start with a blank line
    if (!/^0 HEAD\b/.test(t)) throw new Error('This is not a GEDCOM file.');
    const v = gedcomVersion(t);
    if (/^7\./.test(v)) return Object.assign(importGedcom7(t, opts), { kind: 'ged7' });
    const r = G.importGedcom(t, opts);
    r.report.version = v || 'unknown';
    return Object.assign(r, { kind: 'gedcom' });
  }

  const api = { exportGedcom7, importGedcom7, readTreeFile, gedcomVersion, namePayload, EXT, EXT_BASE, FAMILYSEARCH };
  if (isNode) module.exports = api;
  else { root.FT = root.FT || {}; root.FT.Gedcom7 = api; }
})(typeof window !== 'undefined' ? window : globalThis);
