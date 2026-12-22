/* gedcom7.js — the tree as a FamilySearch GEDCOM 7.0 file. This is the program's own file format:
 * every save writes one of these, and opening one gives back exactly the tree that was saved.
 *
 * How the program's data maps onto GEDCOM 7 (standard structures wherever one exists):
 *   names            NAME written as spoken ("Mei-ling /Lam/", or "/Lam/ Mei-ling" for surname-first),
 *                    with NPFX/GIVN/SURN/NSFX pieces where the payload alone would be ambiguous;
 *                    TYPE AKA / MARRIED; phonetic and romanized names are TYPE OTHER + PHRASE
 *   nicknames        NICK under the first NAME (one line each)
 *   private          RESN CONFIDENTIAL
 *   never married    NO MARR (on the person)
 *   couple not married  NO MARR (on the family: they had children together but did not marry)
 *   ID #             REFN;   FamilySearch ID: EXID with TYPE https://www.familysearch.org/tree/person/
 *   description      DSCR;   cause of death: CAUS
 *   main parents     listed first among the FAMC lines (GEDCOM 7: the first is the preferred one)
 *   photos           OBJE records (FILE "media/x.jpg" beside the tree file, FORM image/jpeg, TITL caption),
 *                    linked from people with OBJE pointers; a person's first photo is their main photo
 *   dates            GEDCOM 7 dates; anything GEDCOM 7 can't express ("1680/81", "27 AUG", free text)
 *                    keeps its original wording in a PHRASE
 *   events GEDCOM 7 doesn't have for that record (e.g. Military service, a family's Separation)
 *                    EVEN with TYPE set to the event's name
 * Extensions, declared in the header's SCHMA, only for things GEDCOM 7 has no place for:
 *   _TITLE (tree title), _HOME (primary individual), _BOOKMARK, _CREATED (when the tree was started), _TAG
 * Anything else read from a file that the program doesn't use is kept and written back unchanged.
 */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const M = isNode ? require('./model.js') : root.FT;
  const Dates = isNode ? require('./dates.js') : root.FT.Dates;
  const G = isNode ? require('./gedcom-import.js') : root.FT.Gedcom;
  const { parseLines, nodeToLines, child, childVal, idFromXref } = G;

  const EXT_BASE = 'https://familytree.invalid/gedcom7/';
  const EXT = { _TITLE: 'tree-title', _HOME: 'home-person', _BOOKMARK: 'bookmark', _CREATED: 'tree-created', _TAG: 'tag' };
  const FAMILYSEARCH = 'https://www.familysearch.org/tree/person/';

  const INDI_EVENTS = new Set(['ADOP', 'BAPM', 'BARM', 'BASM', 'BIRT', 'BLES', 'BURI', 'CENS', 'CHR', 'CHRA', 'CONF', 'CREM',
    'DEAT', 'EMIG', 'FCOM', 'GRAD', 'IMMI', 'NATU', 'ORDN', 'PROB', 'RETI', 'WILL']);
  const INDI_ATTRS = new Set(['CAST', 'DSCR', 'EDUC', 'IDNO', 'NATI', 'NCHI', 'NMR', 'OCCU', 'PROP', 'RELI', 'RESI', 'SSN', 'TITL']);
  const FAM_EVENTS = new Set(['ANUL', 'CENS', 'DIV', 'DIVF', 'ENGA', 'MARB', 'MARC', 'MARL', 'MARR', 'MARS']);
  const FAM_ATTRS = new Set(['NCHI', 'RESI']);
  const PEDI_STD = { adopted: 'ADOPTED', foster: 'FOSTER', sealing: 'SEALING' };
  const NAME_TYPE_STD = { aka: 'AKA', married: 'MARRIED' };
  const NAME_TYPE_PHRASE = { phonetic: 'Phonetic', romanized: 'Romanized' };
  const CONTACT = new Set(['ADDR', 'PHON', 'EMAIL', '_EMAIL', 'FAX', 'WWW', '_URL']);

  const isEvent = (owner, t) => (owner === 'INDI' ? INDI_EVENTS : FAM_EVENTS).has(t);
  const isAttr = (owner, t) => (owner === 'INDI' ? INDI_ATTRS : FAM_ATTRS).has(t);
  /** Event types the program knows that GEDCOM 7 doesn't allow on this record: name -> type */
  function nonStandardByLabel(owner) {
    const out = {};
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
    const esc = (s) => (s.startsWith('@') ? '@' + s : s);
    const parts = value == null || value === '' ? [''] : String(value).split(/\r\n|\r|\n/);
    const out = [`${level} ${xref ? xref + ' ' : ''}${tag}${parts[0] !== '' ? ' ' + esc(parts[0]) : ''}`];
    for (let i = 1; i < parts.length; i++) out.push(`${level + 1} CONT${parts[i] !== '' ? ' ' + esc(parts[i]) : ''}`);
    return out;
  }
  const ptr = (id) => `@${id}@`;

  function gedDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/.exec(iso || '');
    if (!m) return null;
    return { date: `${+m[3]} ${Dates.MONTHS[+m[2] - 1]} ${m[1]}`, time: `${m[4]}:${m[5]}:${m[6]}Z` };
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

  function nameLines(n, isMain, nicks, known) {
    const out = [...lines(1, 'NAME', namePayload(n))];
    const keptType = (n.extra || []).some(l => /^0 TYPE\b/.test(l));
    if (!keptType && !isMain) {
      if (NAME_TYPE_STD[n.type]) out.push(`2 TYPE ${NAME_TYPE_STD[n.type]}`);
      else { out.push('2 TYPE OTHER'); out.push(...lines(3, 'PHRASE', NAME_TYPE_PHRASE[n.type] || n.type)); }
    }
    // Name pieces, where the payload alone would be ambiguous
    if (n.prefix) out.push(...lines(2, 'NPFX', n.prefix.trim()));
    const pieces = n.surnameFirst && n.given;
    if (n.given && (pieces || n.given.includes('/'))) out.push(...lines(2, 'GIVN', n.given.trim()));
    if (n.surname && (pieces || n.surname.includes('/'))) out.push(...lines(2, 'SURN', n.surname.trim()));
    if (n.suffix) out.push(...lines(2, 'NSFX', n.suffix.trim()));
    for (const k of nicks || []) out.push(...lines(2, 'NICK', k));
    out.push(...rawLines(n.extra, 2, known));
    return out;
  }

  function eventLines(owner, ev, known) {
    const out = [];
    const t = ev.type;
    const value = (ev.value || '').trim();
    const date = ev.date ? Dates.toGed7(ev.date) : null;
    const hasSub = !!(date || ev.datePhrase || ev.place || ev.cause || ev.note || (ev.extra && ev.extra.length));
    if (t === 'EVEN' || t === 'FACT') {
      out.push(...lines(1, t, value));
      out.push(...lines(2, 'TYPE', (ev.kind || '').trim() || M.EVENT_LABELS[t]));
    } else if (isAttr(owner, t)) {
      out.push(...lines(1, t, value));
    } else if (isEvent(owner, t)) {
      out.push(`1 ${t}${hasSub || value ? '' : ' Y'}`);
      // The program's "details" for an event (e.g. "Cremation: ashes scattered at sea") is its TYPE
      if (value) out.push(...lines(2, 'TYPE', value));
    } else {
      // Not a GEDCOM 7 event for this kind of record: a generic event named after it
      out.push(...lines(1, 'EVEN', value));
      out.push(...lines(2, 'TYPE', M.EVENT_LABELS[t] || t));
    }
    if (date || ev.datePhrase) {
      const phrase = ev.datePhrase || (date && date.phrase) || '';
      out.push(...lines(2, 'DATE', date ? date.date : ''));
      if (phrase) out.push(...lines(3, 'PHRASE', phrase));
      out.push(...rawLines(ev.dateExtra, 3, known));
    }
    if (ev.place) { out.push(...lines(2, 'PLAC', ev.place)); out.push(...rawLines(ev.placeExtra, 3, known)); }
    if (ev.cause) out.push(...lines(2, 'CAUS', ev.cause));
    if (ev.note) out.push(...lines(2, 'NOTE', ev.note));
    out.push(...rawLines(ev.extra, 2, known));
    // An empty attribute ("Residence" with nothing filled in) still needs a payload in GEDCOM 7
    if (out.length === 1 && isAttr(owner, t) && !value) out[0] = `1 ${t} ${M.EVENT_LABELS[t] || t}`;
    return out;
  }

  /** Contact details kept from an Ancestral Quest file (ADDR, PHON, _EMAIL, _URL directly on the person)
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

  /**
   * Write the tree as GEDCOM 7.0 text.
   * opts.excludePrivate: leave out people marked private (for sharing)
   */
  function exportGedcom7(tree, opts) {
    opts = Object.assign({ excludePrivate: false }, opts || {});
    const d = tree.data;
    const skip = new Set(opts.excludePrivate ? Object.values(d.people).filter(p => p.private).map(p => p.id) : []);
    // A family with nobody left in it goes too
    const famIds = tree.familyIds().filter(id => { const f = d.families[id], all = [f.husband, f.wife, ...f.children].filter(Boolean); return !skip.size || !all.length || !all.every(x => skip.has(x)); });
    const known = new Set();
    for (const id of Object.keys(d.people)) if (!skip.has(id)) known.add(ptr(id));
    for (const id of famIds) known.add(ptr(id));
    for (const id of Object.keys(d.media || {})) known.add(ptr(id));
    const mediaLinks = (owner) => (owner.media || []).filter(l => d.media[l.id]).flatMap(l => [`1 OBJE ${ptr(l.id)}`, ...rawLines(l.extra, 2, known)]);
    for (const l of d.meta.gedcomExtra || []) { const m = /^0 (@[^@ ]+@) /.exec(l); if (m) known.add(m[1]); }
    const okPerson = (id) => id && d.people[id] && !skip.has(id);

    const out = ['0 HEAD', '1 GEDC', '2 VERS 7.0', '1 SCHMA'];
    for (const [tag, name] of Object.entries(EXT)) out.push(`2 TAG ${tag} ${EXT_BASE}${name}`);
    for (const l of d.meta.schema || []) out.push(`2 TAG ${l}`); // other programs' own tags, so they stay understood
    out.push('1 SOUR FamilyTree', '2 VERS 1.0', '2 NAME FamilyTree');
    const hd = gedDate(d.meta.modified) || gedDate(M.nowStamp());
    out.push(`1 DATE ${hd.date}`, `2 TIME ${hd.time}`);
    if (d.meta.title) out.push(...lines(1, '_TITLE', d.meta.title));
    if (d.meta.created) out.push(`1 _CREATED ${d.meta.created}`);
    if (okPerson(d.meta.homePerson)) out.push(`1 _HOME ${ptr(d.meta.homePerson)}`);
    for (const b of d.bookmarks || []) if (okPerson(b)) out.push(`1 _BOOKMARK ${ptr(b)}`);
    out.push(...rawLines(d.meta.headExtra, 1, known));

    for (const p of tree.people()) {
      if (skip.has(p.id)) continue;
      out.push(`0 ${ptr(p.id)} INDI`);
      if (p.private) out.push('1 RESN CONFIDENTIAL');
      const names = p.names.length ? p.names : M.blankPerson(p.id).names;
      const main = names.find(n => n.type === 'birth') || names[0];
      out.push(...nameLines(main, true, p.nicks, known));
      for (const n of names) if (n !== main) out.push(...nameLines(n, false, null, known));
      if (['M', 'F', 'X'].includes(p.sex)) out.push(`1 SEX ${p.sex}`);
      if (p.title) out.push(...lines(1, 'TITL', p.title));
      if (p.description) out.push(...lines(1, 'DSCR', p.description));
      for (const ev of p.events) out.push(...eventLines('INDI', ev, known));
      if (p.neverMarried) out.push('1 NO MARR');
      // The main parents first: in GEDCOM 7 the first FAMC is the preferred one
      const sorted = { famc: p.famc.filter(fc => d.families[fc.fam]).map(fc => Object.assign({}, fc)) };
      M.orderParents(sorted);
      for (const fc of sorted.famc) {
        out.push(`1 FAMC ${ptr(fc.fam)}`);
        if (fc.pedi && fc.pedi !== 'birth') {
          if (PEDI_STD[fc.pedi]) out.push(`2 PEDI ${PEDI_STD[fc.pedi]}`);
          else { out.push('2 PEDI OTHER'); out.push(...lines(3, 'PHRASE', fc.pedi)); }
        }
      }
      for (const fid of p.fams) if (d.families[fid]) out.push(`1 FAMS ${ptr(fid)}`);
      if (p.refn) out.push(...lines(1, 'REFN', p.refn));
      if (p.uid) out.push(`1 UID ${p.uid}`);
      if (p.fsid) { out.push(`1 EXID ${p.fsid}`); out.push(`2 TYPE ${FAMILYSEARCH}`); }
      for (const n of p.notes) out.push(...lines(1, 'NOTE', n));
      for (const tg of p.tags || []) out.push(...lines(1, '_TAG', tg));
      out.push(...mediaLinks(p));
      const c = contactAsResidence(p.extra, known);
      out.push(...c.lines);
      out.push(...rawLines(c.kept, 1, known));
      const ch = gedDate(p.changed);
      if (ch) out.push('1 CHAN', `2 DATE ${ch.date}`, `3 TIME ${ch.time}`);
    }

    const shared = (id) => M.sharedFamily(d.families[id], skip);
    for (const f of famIds.map(shared)) {
      out.push(`0 ${ptr(f.id)} FAM`);
      for (const ev of f.events) out.push(...eventLines('FAM', ev, known));
      if (f.notMarried) out.push('1 NO MARR');
      if (okPerson(f.husband)) out.push(`1 HUSB ${ptr(f.husband)}`);
      if (okPerson(f.wife)) out.push(`1 WIFE ${ptr(f.wife)}`);
      for (const c of f.children) if (okPerson(c)) out.push(`1 CHIL ${ptr(c)}`);
      if (f.uid) out.push(`1 UID ${f.uid}`);
      for (const n of f.notes) out.push(...lines(1, 'NOTE', n));
      out.push(...mediaLinks(f));
      out.push(...rawLines(f.extra, 1, known));
      const ch = gedDate(f.changed);
      if (ch) out.push('1 CHAN', `2 DATE ${ch.date}`, `3 TIME ${ch.time}`);
    }

    // Photos (only those someone uses, and not only private people when they're left out)
    const used = new Set();
    for (const p of Object.values(d.people)) if (!skip.has(p.id)) for (const l of p.media || []) used.add(l.id);
    for (const id of famIds) for (const l of shared(id).media || []) used.add(l.id);
    for (const id of Object.keys(d.media || {}).sort((a, b) => M.idNum(a) - M.idNum(b))) {
      const m = d.media[id];
      if (!used.has(id)) continue;
      out.push(`0 ${ptr(id)} OBJE`);
      out.push(...lines(1, 'FILE', m.file || 'media/missing'));
      out.push(`2 FORM ${m.form || M.MediaFiles.formFor(m.file) || 'application/octet-stream'}`);
      if (m.medi) out.push(`3 MEDI ${m.medi}`);
      if (m.title) out.push(...lines(2, 'TITL', m.title));
      out.push(...rawLines(m.extra, 1, known));
      if (m.uid) out.push(`1 UID ${m.uid}`);
      const ch = gedDate(m.changed);
      if (ch) out.push('1 CHAN', `2 DATE ${ch.date}`, `3 TIME ${ch.time}`);
    }

    if (d.meta.gedcomExtra) out.push(...rawLines(d.meta.gedcomExtra, 0, known));
    out.push('0 TRLR');
    return out.join('\r\n') + '\r\n';
  }

  // ======================================================================================
  // Reading
  // ======================================================================================

  /** Which GEDCOM version a file says it is: '7.0', '5.5.1', ... ('' if it doesn't say). */
  function gedcomVersion(text) {
    const m = /^﻿?0 HEAD[\s\S]*?\n1 GEDC\s*\r?\n2 VERS (\S+)/.exec(text.slice(0, 5000));
    return m ? m[1] : '';
  }

  function chanToIso(node) {
    const c = child(node, 'CHAN');
    if (!c) return '';
    const dn = child(c, 'DATE');
    const p = Dates.parse(dn ? dn.value : '');
    if (!p.d1 || !p.d1.year || !p.d1.month || !p.d1.day) return '';
    const tm = /^(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(dn ? childVal(dn, 'TIME') : '') || [0, '0', '00', '00'];
    const pad = (n) => String(n).padStart(2, '0');
    return `${p.d1.year}-${pad(p.d1.month)}-${pad(p.d1.day)}T${pad(tm[1])}:${tm[2]}:${tm[3] || '00'}Z`;
  }

  /** NAME payload + pieces -> our name record. */
  function readName(node) {
    const piece = (t) => childVal(node, t).trim();
    const npfx = piece('NPFX'), givn = piece('GIVN'), surn = piece('SURN'), nsfx = piece('NSFX');
    let v = node.value.trim();
    if (npfx && v.startsWith(noSlash(npfx) + ' ')) v = v.slice(npfx.length + 1);
    if (nsfx && v.endsWith(' ' + noSlash(nsfx))) v = v.slice(0, -nsfx.length - 1);
    const m = /^(.*?)\/(.*?)\/(.*)$/.exec(v);
    const rec = { given: '', surname: '', prefix: npfx, suffix: nsfx };
    if (!m) { rec.given = givn || v; rec.surname = surn; return rec; }
    const before = m[1].trim(), after = m[3].trim();
    rec.surname = surn && noSlash(surn) === m[2].trim() ? surn : m[2].trim() || surn;
    if (!before && after) {
      // Surname written first: "/Lam/ Mei-ling"
      if (givn) { rec.given = givn; rec.surnameFirst = true; const rest = after.slice(givn.length).trim(); if (!nsfx && after.startsWith(noSlash(givn)) && rest) rec.suffix = rest; }
      else { const s = G.splitName(m[0]); rec.given = s.given; if (s.surnameFirst) rec.surnameFirst = true; else if (!nsfx) rec.suffix = s.suffix; }
    } else {
      rec.given = givn || before;
      if (!nsfx && after) rec.suffix = after;
    }
    return rec;
  }

  function importGedcom7(text, opts) {
    opts = opts || {};
    const roots = parseLines(text);
    G.inlineNotes(roots);
    const report = { people: 0, families: 0, notes: 0, skipped: {}, warnings: [], source: '', version: '7.0', damaged: roots.damaged };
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
    const tagFor = (name) => schema[EXT_BASE + EXT[name]] || name;
    const T = { title: tagFor('_TITLE'), home: tagFor('_HOME'), bookmark: tagFor('_BOOKMARK'), created: tagFor('_CREATED'), tag: tagFor('_TAG') };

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
      .filter(v => { const [tag, uri] = v.split(/\s+/); return uri && !uri.startsWith(EXT_BASE) && !EXT[tag]; });
    if (otherTags.length) data.meta.schema = otherTags;

    const notesById = new Map();
    for (const r of roots) if ((r.tag === 'SNOTE' || r.tag === 'NOTE') && r.xref) notesById.set(r.xref, r.value);
    const noteText = (n) => (n.tag === 'SNOTE' ? notesById.get(n.value.trim()) || '' : n.value);

    const pMap = new Map(), fMap = new Map(), mMap = new Map(), pUsed = new Set(), fUsed = new Set(), mUsed = new Set();
    for (const r of roots) {
      if (r.tag === 'INDI' && r.xref) idFromXref(r.xref, 'I', pMap, pUsed);
      if (r.tag === 'FAM' && r.xref) idFromXref(r.xref, 'F', fMap, fUsed);
      if (r.tag === 'OBJE' && r.xref) idFromXref(r.xref, 'M', mMap, mUsed);
    }
    const keep = (node, base) => nodeToLines(node, base);

    function readEvent(owner, node) {
      const byLabel = nonStandardByLabel(owner);
      const ev = { type: node.tag };
      const used = new Set();
      const typeNode = child(node, 'TYPE');
      if (node.tag === 'EVEN' || node.tag === 'FACT') {
        used.add(typeNode);
        const kind = typeNode ? typeNode.value.trim() : '';
        if (node.tag === 'EVEN' && byLabel[kind.toLowerCase()]) ev.type = byLabel[kind.toLowerCase()];
        else if (kind && kind !== M.EVENT_LABELS[node.tag]) ev.kind = kind;
        if (node.value) ev.value = node.value;
      } else if (isEvent(owner, node.tag)) {
        if (typeNode) { used.add(typeNode); ev.value = typeNode.value; }
      } else if (node.value && !(node.value === M.EVENT_LABELS[node.tag] && !node.children.length)) ev.value = node.value;
      // (an attribute whose only content is its own name was an empty one: see eventLines)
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
      const pl = child(node, 'PLAC');
      if (pl) {
        used.add(pl);
        if (pl.value.trim()) ev.place = pl.value.trim();
        if (pl.children.length) ev.placeExtra = pl.children.flatMap(c => keep(c, pl.level + 1));
      }
      const caus = child(node, 'CAUS');
      if (caus && !caus.children.length) { used.add(caus); ev.cause = caus.value; }
      const notes = node.children.filter(c => (c.tag === 'NOTE' && !c.children.length) || c.tag === 'SNOTE');
      if (notes.length) { notes.forEach(n => used.add(n)); ev.note = notes.map(noteText).filter(Boolean).join('\n'); }
      const extra = node.children.filter(c => !used.has(c));
      if (extra.length) ev.extra = extra.flatMap(c => keep(c, node.level + 1));
      return ev;
    }

    for (const r of roots) {
      if (r.tag !== 'INDI') continue;
      const id = pMap.get(r.xref);
      const p = M.blankPerson(id);
      p.names = [];
      p.changed = chanToIso(r) || p.changed;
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
            else if (tv === 'OTHER' && /^phonetic$/i.test(phrase)) type = 'phonetic';
            else if (tv === 'OTHER' && /^romanized$/i.test(phrase)) type = 'romanized';
            const extra = [];
            // A TYPE we can't show exactly (BIRTH, MAIDEN, IMMIGRANT...) is kept as it was
            if (typ && (type === 'birth' || !type)) extra.push(...keep(typ, c.level + 1));
            rec.type = type || 'aka';
            for (const s of c.children) {
              if (s === typ || ['NPFX', 'GIVN', 'SURN', 'NSFX'].includes(s.tag)) continue;
              // Nicknames from any of the names are kept together, as the person's nicknames
              if (s.tag === 'NICK' && s.value.trim() && !s.children.length) { if (!p.nicks.includes(s.value)) p.nicks.push(s.value); continue; }
              extra.push(...keep(s, c.level + 1));
            }
            if (extra.length) rec.extra = extra;
            if (!rec.surnameFirst) delete rec.surnameFirst;
            p.names.push(rec);
            break;
          }
          case 'SEX': p.sex = /^[MFX]$/i.test(c.value) ? c.value.toUpperCase() : 'U'; break;
          case 'RESN': {
            const vals = c.value.split(',').map(x => x.trim().toUpperCase());
            // The program has one "private" switch; LOCKED and other restrictions aren't kept
            if (vals.includes('CONFIDENTIAL') || vals.includes('PRIVACY')) p.private = true;
            if (vals.some(v => v !== 'CONFIDENTIAL' && v !== 'PRIVACY')) report.warnings.push(`${id}: restriction "${c.value}" was not kept`);
            break;
          }
          case 'TITL':
            if (!p.title && !c.children.length) p.title = c.value; else p.events.push(readEvent('INDI', c));
            break;
          case 'DSCR':
            if (!c.children.length) p.description = p.description ? p.description + '\n' + c.value : c.value;
            else p.extra.push(...keep(c, 1));
            break;
          case 'NO':
            if (c.value.trim() === 'MARR' && !c.children.length) p.neverMarried = true; else p.extra.push(...keep(c, 1));
            break;
          case 'FAMS': if (fMap.has(c.value)) p.fams.push(fMap.get(c.value)); else report.warnings.push(`${id}: spouse family ${c.value} not found`); break;
          case 'FAMC': {
            if (!fMap.has(c.value)) { report.warnings.push(`${id}: parent family ${c.value} not found`); break; }
            const fc = { fam: fMap.get(c.value) };
            const pedi = child(c, 'PEDI');
            if (pedi) {
              const v = pedi.value.trim().toUpperCase();
              const std = Object.keys(PEDI_STD).find(k => PEDI_STD[k] === v);
              if (std) fc.pedi = std;
              else if (v === 'OTHER') fc.pedi = (childVal(pedi, 'PHRASE').trim() || 'other').toLowerCase();
            }
            if (c.children.some(x => x.tag !== 'PEDI')) report.warnings.push(`${id}: details on the link to ${c.value} were not kept`);
            p.famc.push(fc);
            break;
          }
          case 'REFN': if (!p.refn && !c.children.length) p.refn = c.value.trim(); else p.extra.push(...keep(c, 1)); break;
          case 'UID': if (!p.uid) p.uid = c.value.trim(); else p.extra.push(...keep(c, 1)); break;
          case 'EXID':
            if (!p.fsid && childVal(c, 'TYPE').trim() === FAMILYSEARCH && c.children.length === 1) p.fsid = c.value.trim();
            else p.extra.push(...keep(c, 1));
            break;
          case 'NOTE': case 'SNOTE': {
            if (c.tag === 'NOTE' && c.children.length) { p.extra.push(...keep(c, 1)); break; }
            const t = noteText(c); if (t) { p.notes.push(t); report.notes++; }
            break;
          }
          case 'CHAN': break;
          case 'OBJE': if (mMap.has(c.value)) p.media.push(Object.assign({ id: mMap.get(c.value) }, c.children.length ? { extra: c.children.flatMap(x => keep(x, 2)) } : {})); else p.extra.push(...keep(c, 1)); break;
          default:
            if (c.tag === T.tag && !c.children.length) { p.tags = (p.tags || []).concat(c.value); break; }
            if (c.tag === 'EVEN' || c.tag === 'FACT' || INDI_EVENTS.has(c.tag) || INDI_ATTRS.has(c.tag)) p.events.push(readEvent('INDI', c));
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

    for (const r of roots) {
      if (r.tag !== 'FAM') continue;
      const id = fMap.get(r.xref);
      const f = M.blankFamily(id);
      f.changed = chanToIso(r) || f.changed;
      for (const c of r.children) {
        switch (c.tag) {
          case 'HUSB': case 'WIFE': {
            const pid = pMap.get(c.value) || null;
            if (!pid) break;
            const want = c.tag === 'HUSB' ? 'husband' : 'wife', other = want === 'husband' ? 'wife' : 'husband';
            if (!f[want]) f[want] = pid; else if (!f[other] && f[want] !== pid) f[other] = pid;
            break;
          }
          case 'CHIL': { const cid = pMap.get(c.value); if (cid && !f.children.includes(cid)) f.children.push(cid); break; }
          case 'NO': if (c.value.trim() === 'MARR' && !c.children.length) f.notMarried = true; else f.extra.push(...keep(c, 1)); break;
          case 'UID': if (!f.uid) f.uid = c.value.trim(); else f.extra.push(...keep(c, 1)); break;
          case 'NOTE': case 'SNOTE': {
            if (c.tag === 'NOTE' && c.children.length) { f.extra.push(...keep(c, 1)); break; }
            const t = noteText(c); if (t) { f.notes.push(t); report.notes++; }
            break;
          }
          case 'CHAN': break;
          case 'OBJE': if (mMap.has(c.value)) f.media.push(Object.assign({ id: mMap.get(c.value) }, c.children.length ? { extra: c.children.flatMap(x => keep(x, 2)) } : {})); else f.extra.push(...keep(c, 1)); break;
          default:
            if (c.tag === 'EVEN' || c.tag === 'FACT' || FAM_EVENTS.has(c.tag) || FAM_ATTRS.has(c.tag)) f.events.push(readEvent('FAM', c));
            else f.extra.push(...keep(c, 1));
        }
      }
      if (!f.uid) f.uid = M.newUid();
      if (M.liftNotMarried(f)) report.warnings.push(`${id}: a "not married" marriage became Not married`);
      data.families[id] = f;
      report.families++;
    }

    // Links must be two-way
    for (const f of Object.values(data.families)) {
      for (const role of ['husband', 'wife']) {
        const p = data.people[f[role]];
        if (p && !p.fams.includes(f.id)) { p.fams.push(f.id); report.warnings.push(`${p.id} added as spouse of ${f.id}`); }
      }
      for (const cid of f.children) {
        const p = data.people[cid];
        if (p && !p.famc.some(x => x.fam === f.id)) { p.famc.push({ fam: f.id }); report.warnings.push(`${cid} added as child of ${f.id}`); }
      }
    }
    for (const p of Object.values(data.people)) {
      p.fams = p.fams.filter(fid => { const f = data.families[fid]; return f && (f.husband === p.id || f.wife === p.id); });
      for (const fc of p.famc) { const f = data.families[fc.fam]; if (f && !f.children.includes(p.id)) f.children.push(p.id); }
    }

    // Our own header fields
    const ptrId = (v) => pMap.get((v || '').trim()) || null;
    const home = ptrId(childVal(head, T.home));
    const ids = Object.keys(data.people).sort((a, b) => M.idNum(a) - M.idNum(b));
    data.meta.homePerson = home || ids[0] || null;
    data.bookmarks = head.children.filter(c => c.tag === T.bookmark).map(c => ptrId(c.value)).filter(Boolean);

    // Other records (sources, repositories, shared notes...) are kept as they are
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
        if (form) { m.form = form.value.trim(); const medi = child(form, 'MEDI'); if (medi && !medi.children.length) m.medi = medi.value.trim(); }
        const titl = child(file, 'TITL');
        if (titl) m.title = titl.value;
        if (file.children.some(c => c !== form && c !== titl) || (form && form.children.some(c => c.tag !== 'MEDI' || c.children.length))) {
          report.warnings.push(`${id}: some details of the file ${m.file} were not kept`);
        }
      }
      for (const c of r.children) {
        if (c === file || c.tag === 'CHAN') continue;
        if (c.tag === 'UID' && !m.uid) { m.uid = c.value.trim(); continue; }
        extra.push(...keep(c, 1));
      }
      if (extra.length) m.extra = extra;
      m.changed = chanToIso(r) || M.nowStamp();
      data.media[id] = m;
    }

    // Kept lines may point at records whose IDs were renumbered: point them at the new IDs
    const renum = new Map();
    for (const [map, p] of [[pMap, 'I'], [fMap, 'F'], [mMap, 'M']]) for (const [x, id] of map) if (x !== ptr(id)) renum.set(x, ptr(id));
    const fix = (list) => list && list.map(l => l.replace(/^(\d+ (?:@[^@ ]+@ )?\S+ )(@[^@ ]+@)$/, (all, a, x) => a + (renum.get(x) || x)));
    if (renum.size) {
      for (const o of [...Object.values(data.people), ...Object.values(data.families), ...Object.values(data.media)]) {
        o.extra = fix(o.extra);
        for (const e of o.events || []) e.extra = fix(e.extra);
        for (const n of o.names || []) n.extra = fix(n.extra);
        for (const l of o.media || []) l.extra = fix(l.extra);
      }
    }

    const otherTop = roots.filter(r => !['HEAD', 'TRLR', 'INDI', 'FAM'].includes(r.tag) && !(r.tag === 'SNOTE' && r.xref) && !(r.tag === 'OBJE' && r.xref));
    if (otherTop.length) {
      data.meta.gedcomExtra = otherTop.flatMap(r => nodeToLines(r, 0));
      if (renum.size) data.meta.gedcomExtra = fix(data.meta.gedcomExtra);
      for (const r of otherTop) skipped(r.tag + ' record (kept)');
    }
    return { data, report };
  }

  /** Open any family tree file: GEDCOM 7 (our own format) or an older GEDCOM (e.g. from Ancestral Quest).
   * Returns { data, report, kind: 'ged7' | 'gedcom' }. */
  function readTreeFile(text, opts) {
    const t = text.replace(/^﻿/, '');
    if (!/^0 HEAD\b/.test(t)) throw new Error('This is not a family tree file (GEDCOM).');
    const v = gedcomVersion(t);
    if (/^7\./.test(v)) return Object.assign(importGedcom7(t, opts), { kind: 'ged7' });
    const r = G.importGedcom(t, opts);
    r.report.version = v || 'unknown';
    return Object.assign(r, { kind: 'gedcom' });
  }

  const api = { exportGedcom7, importGedcom7, readTreeFile, gedcomVersion, namePayload, EXT, EXT_BASE };
  if (isNode) module.exports = api;
  else { root.FT = root.FT || {}; root.FT.Gedcom7 = api; }
})(typeof window !== 'undefined' ? window : globalThis);
