/* gedcom-import.js — read a GEDCOM file (as written by most other
 * genealogy programs) into the program's tree data (see model.js).
 * Photos (OBJE, inline or as records) become media records.
 * Sources and repositories become source records; what cites them becomes citations.
 * Unknown lines are kept in `extra` so they are written back out on export.
 */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const M = isNode ? require('./model.js') : root.FT;
  const Dates = isNode ? require('./dates.js') : root.FT.Dates;

  const EVENT_TAGS = new Set(['BIRT', 'CHR', 'BAPM', 'DEAT', 'BURI', 'CREM', 'ADOP', 'CONF', 'EMIG', 'IMMI',
    'NATU', 'CENS', 'PROB', 'WILL', 'GRAD', 'RETI', 'EVEN', 'RESI', 'OCCU', 'EDUC', 'RELI', 'MILI', 'FACT',
    'MARR', 'DIV', 'ENGA', 'MARB', 'MARL', 'ANUL', 'SEP', 'DIVF', 'CHRA', 'BARM', 'BASM', 'BLES', 'FCOM', 'ORDN',
    'CAST', 'IDNO', 'NATI', 'NCHI', 'NMR', 'PROP', 'SSN', 'MARC', 'MARS']);
  // Attributes: their value is the fact itself. (For the others a TYPE line is what we show as the event's details.)
  const ATTR_TAGS = new Set(['CAST', 'EDUC', 'IDNO', 'NATI', 'NCHI', 'NMR', 'OCCU', 'PROP', 'RELI', 'RESI', 'SSN', 'TITL']);
  const SKIP_TAGS = new Set(); // nothing is dropped any more

  /** Split text into a tree of {level, xref, tag, value, children}. Joins CONC/CONT.
   * A line that isn't GEDCOM (often a note's second line, from a program that didn't mark it) doesn't stop the file
   * opening: its text joins the note above it, or becomes a note on the same record, and is counted in roots.damaged. */
  function parseLines(text) {
    text = text.replace(/^﻿/, '');
    const lines = text.split(/\r\n|\r|\n/);
    const roots = [];
    const stack = [];
    let lineNo = 0, last = null;
    roots.damaged = 0;
    for (const line of lines) {
      lineNo++;
      if (!line.replace(/[\x00-\x1F]/g, '').trim()) continue; // blank, or an old end-of-file mark
      const m = /^\s*(\d+)\s+(?:(@[^@]+@)\s+)?(\S+)(?: (.*))?$/s.exec(line); // "s": text may hold unusual line-break characters
      // A sentence can start with a number too ("1850 was a good year"): no real line goes that much deeper than the last
      if (!m || (+m[1] > stack.length && !/^[A-Z_][A-Z0-9_]*$/.test(m[3]))) {
        roots.damaged++;
        if (last && ['NOTE', 'SNOTE', 'TEXT', 'DSCR'].includes(last.tag)) last.value += '\n' + line;
        else if (stack[0]) {
          last = { level: 1, xref: null, tag: 'NOTE', value: line.trim(), children: [], line: lineNo };
          stack[0].children.push(last);
        }
        continue;
      }
      let level = parseInt(m[1], 10);
      // A line value starting with "@@" is an escaped "@" (both GEDCOM 5.5.1 and 7)
      let value = m[4] != null ? m[4] : '';
      if (value.startsWith('@@')) value = value.slice(1);
      const node = { level, xref: m[2] || null, tag: m[3].toUpperCase(), value, children: [], line: lineNo };
      if (node.tag === 'CONC' || node.tag === 'CONT') {
        const parent = stack[level - 1];
        if (parent) { parent.value += (node.tag === 'CONT' ? '\n' : '') + node.value; last = parent; continue; }
      }
      if (level > stack.length) { level = node.level = stack.length; roots.damaged++; } // a level was skipped: put it under the line above
      while (stack.length > level) stack.pop();
      if (level === 0) roots.push(node);
      else stack[level - 1].children.push(node);
      last = node;
      stack[level] = node;
      stack.length = level + 1;
    }
    return roots;
  }

  /** Turn a node back into raw GEDCOM lines (used to keep unknown data). */
  function nodeToLines(node, baseLevel) {
    const out = [];
    const lvl = node.level - baseLevel;
    const parts = node.value.split('\n');
    out.push(`${lvl} ${node.xref ? node.xref + ' ' : ''}${node.tag}${parts[0] !== '' ? ' ' + parts[0] : ''}`);
    for (let i = 1; i < parts.length; i++) out.push(`${lvl + 1} CONT ${parts[i]}`);
    for (const c of node.children) out.push(...nodeToLines(c, baseLevel));
    return out;
  }

  /** Put the text of shared notes where they are used. Notes are kept as plain text on each person, event,
   * source citation and so on, so nothing is left pointing at a note record. */
  function inlineNotes(roots) {
    const notes = new Map();
    for (const r of roots) if ((r.tag === 'NOTE' || r.tag === 'SNOTE') && r.xref) notes.set(r.xref, r.value);
    if (!notes.size) return;
    const walk = (n) => {
      for (const c of n.children) {
        if ((c.tag === 'NOTE' || c.tag === 'SNOTE') && notes.has(c.value.trim())) { c.value = notes.get(c.value.trim()); c.tag = 'NOTE'; }
        walk(c);
      }
    };
    roots.forEach(walk);
  }

  function child(node, tag) { return node.children.find(c => c.tag === tag) || null; }
  function childVal(node, tag) { const c = child(node, tag); return c ? c.value : ''; }

  const SUFFIX = /^(jr|sr|junior|senior|[ivx]+|\d+(st|nd|rd|th))\.?$/i;
  /**
   * "Thomas Edward /Hartley/ Jr" -> {given, surname, suffix}
   * "/Lam/ Mei-ling" -> {given: 'Mei-ling', surname: 'Lam', surnameFirst: true}; givn (the GIVN line), if known,
   * says where the given name ends, so "/Lam/ Mei-ling Jr" with GIVN Mei-ling keeps "Jr" as the suffix.
   */
  function splitName(v, givn) {
    const m = /^(.*?)\/(.*?)\/(.*)$/.exec(v || '');
    if (!m) return { given: (v || '').trim(), surname: '', suffix: '' };
    const before = m[1].trim(), surname = m[2].trim(), after = m[3].trim();
    if (!before && after) {
      givn = (givn || '').trim().replace(/\//g, '-'); // as it is written on the NAME line
      if (givn && (after === givn || after.startsWith(givn + ' '))) return { given: givn, surname, suffix: after.slice(givn.length).trim(), surnameFirst: true };
      if (!givn && !SUFFIX.test(after)) return { given: after, surname, suffix: '', surnameFirst: true };
    }
    return { given: before, surname, suffix: after };
  }

  function idFromXref(xref, prefix, map, used) {
    if (map.has(xref)) return map.get(xref);
    let id = null;
    const m = /^@([A-Z]*)(\d+)@$/i.exec(xref);
    if (m && (m[1].toUpperCase() === prefix || m[1] === '') && !used.has(prefix + parseInt(m[2], 10))) id = prefix + parseInt(m[2], 10);
    if (!id) { let n = used.size + 1; while (used.has(prefix + n)) n++; id = prefix + n; }
    used.add(id);
    map.set(xref, id);
    return id;
  }

  function chanToIso(node) {
    const c = child(node, 'CHAN');
    if (!c) return '';
    const d = Dates.parse(childVal(c, 'DATE'));
    if (!d.d1 || !d.d1.year || !d.d1.month || !d.d1.day) return '';
    const dn = child(c, 'DATE');
    const t = dn ? childVal(dn, 'TIME') : '';
    const tm = /^(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(t) || [0, '0', '00', '00'];
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.d1.year}-${pad(d.d1.month)}-${pad(d.d1.day)}T${pad(tm[1])}:${tm[2]}:${tm[3] || '00'}Z`;
  }

  // ---------- sources (used for GEDCOM 7 as well: see gedcom7.js) ----------
  const under = (n) => n.children.flatMap(c => nodeToLines(c, n.level + 1));

  /**
   * A SOUR line under a person, name or event -> a citation, or null if it doesn't point at a source in this file.
   * Anything it holds that the program has no box for stays in its `extra`.
   * readDate: turns a DATE line into { date, phrase }. photo: turns an OBJE line into a link { id, extra }, or null. own: { isNote, noteText } for notes with details of their own, and refnTag, this file's tag for our reference number (GEDCOM 7).
   */
  function readCitation(node, sMap, readDate, photo, own) {
    const id = sMap.get(node.value.trim());
    if (!id) return null;
    const c = { source: id }, used = new Set();
    const only = (n, tag) => { const all = n.children.filter(x => x.tag === tag); return all.length === 1 && !all[0].children.length && all[0].value ? all[0] : null; };
    const take = (tag, key, ok) => { const x = only(node, tag); if (x && !(key in c) && (!ok || ok.test(x.value.trim()))) { c[key] = x.value; used.add(x); } };
    take('PAGE', 'page');
    take('REFN', 'refn'); // not standard, but some programs write it
    take(own ? own.refnTag : '_REFN', 'refn'); // the same in our GEDCOM 7 files
    take('QUAY', 'quality', /^[0-3]$/);
    for (const x of node.children) if (x.tag === 'QUAY' && /^U$/i.test(x.value.trim())) used.add(x); // Undetermined: the same as none
    const notes = node.children.filter(x => x.tag === 'NOTE');
    if (own && notes.length === 1 && notes[0].value && own.isNote(notes[0])) { c.note = own.noteText(notes[0]); used.add(notes[0]); } else take('NOTE', 'note');
    const data = node.children.filter(x => x.tag === 'DATA');
    if (data.length === 1) {
      const d = child(data[0], 'DATE'), t = only(data[0], 'TEXT');
      const plain = data[0].children.every(x => x === t || (x === d && x.children.every(y => y.tag === 'PHRASE' && !y.children.length)));
      if (plain) {
        used.add(data[0]);
        if (d) { const r = readDate(d); if (r.date) c.date = r.date; if (r.phrase) c.datePhrase = r.phrase; }
        if (t) c.text = t.value;
      }
    }
    if (!c.text) take('TEXT', 'text');
    if (c.quality) c.quality = c.quality.trim();
    const pictures = node.children.filter(x => x.tag === 'OBJE').map(x => [x, photo(x)]).filter(x => x[1]);
    if (pictures.length) { c.media = pictures.map(x => x[1]); for (const [x] of pictures) used.add(x); }
    const extra = node.children.filter(x => !used.has(x));
    if (extra.length) c.extra = extra.flatMap(x => nodeToLines(x, node.level + 1));
    return c;
  }

  /** What a record's "last changed" lines hold besides the date (notes about the change) */
  function keepChange(r, rec) {
    const c = child(r, 'CHAN'), more = c ? c.children.filter(x => x.tag !== 'DATE') : [];
    if (more.length) rec.changeExtra = more.flatMap(x => nodeToLines(x, 2));
  }

  /** A level 0 SOUR record. maps: { rMap, mMap } from the file's names for repositories and photos to ours;
   * typeTag, otherTag, qualityTag: this file's tags for the kind of source, the rest about it and its quality; isNote, noteText: as for readCitation. */
  function readSource(r, id, maps) {
    const s = M.blankSource(id);
    const tag = (k, usual) => (k in maps ? maps[k] : usual), typeTag = tag('typeTag', '_TYPE'), otherTag = tag('otherTag', '_OTHER'), qualityTag = tag('qualityTag', '_QUAY');
    s.changed = chanToIso(r) || s.changed;
    keepChange(r, s);
    const text = { TITL: 'title', AUTH: 'author', PUBL: 'publ', ABBR: 'abbr', TEXT: 'text' };
    for (const c of r.children) {
      const k = text[c.tag], v = c.value.trim();
      if (c.tag === 'CHAN') continue;
      if (k && !s[k] && !c.children.length) s[k] = c.value;
      else if (c.tag === 'AUTH' && !s.author && c.value) { s.author = c.value; s.authorExtra = under(c); } // some programs put a short form under it
      else if (c.tag === otherTag && !s.other && v && !c.children.length) s.other = c.value;
      else if ((c.tag === 'QUAY' || c.tag === qualityTag) && !s.quality && /^[0-3U]$/i.test(v) && !c.children.length) s.quality = /^U$/i.test(v) ? '' : v;
      else if ([typeTag, 'TYPE'].includes(c.tag) && !s.type && v && !c.children.length) s.type = v;
      else if (c.tag === 'NOTE' && maps.isNote && maps.isNote(c)) { if (c.value) s.notes.push(maps.noteText(c)); }
      else if (c.tag === 'NOTE' && !c.children.length) { if (c.value) s.notes.push(c.value); }
      else if (c.tag === 'REPO' && !s.repo && maps.rMap.has(v)) {
        s.repo = maps.rMap.get(v);
        const caln = child(c, 'CALN');
        if (caln) { s.callno = caln.value; if (caln.children.length) s.callExtra = under(caln); }
        const more = c.children.filter(x => x !== caln).flatMap(x => nodeToLines(x, c.level + 1));
        if (more.length) s.repoExtra = more;
      } else if (c.tag === 'OBJE' && maps.mMap.has(v)) s.media.push(Object.assign({ id: maps.mMap.get(v) }, c.children.length ? { extra: under(c) } : {}));
      else if ((c.tag === 'UID' || c.tag === '_UID') && !s.uid) s.uid = v;
      else s.extra.push(...nodeToLines(c, 1));
    }
    if (!s.uid) s.uid = M.newUid();
    return s;
  }
  function readRepository(r, id) {
    const rep = { id, name: '', address: '', extra: [], changed: chanToIso(r) || M.nowStamp() };
    keepChange(r, rep);
    for (const c of r.children) {
      if (c.tag === 'CHAN') continue;
      if (c.tag === 'NAME' && !rep.name && !c.children.length) rep.name = c.value;
      else if (c.tag === 'ADDR' && !rep.address && !c.children.length) rep.address = c.value;
      else rep.extra.push(...nodeToLines(c, 1));
    }
    return rep;
  }

  /** Kept lines may point at records that were given new IDs here: point them at those. maps: [file's name -> our ID] */
  function fixLinks(data, maps) {
    const renum = new Map();
    for (const map of maps) for (const [x, id] of map) if (x !== `@${id}@`) renum.set(x, `@${id}@`);
    if (!renum.size) return;
    const fix = (l) => l.replace(/^(\d+ (?:@[^@ ]+@ )?\S+ )(@[^@ ]+@)$/, (all, a, x) => a + (renum.get(x) || x));
    const walk = (o) => {
      for (const [k, v] of Object.entries(o)) {
        if (Array.isArray(v) && /extra$/i.test(k)) o[k] = v.map(fix);
        else if (v && typeof v === 'object') walk(v);
      }
    };
    walk(data);
  }

  /** RESN: confidential or privacy is our "private" switch; locked is only kept */
  function readRestriction(c, x) {
    if (/confidential|privacy/i.test(c.value)) x.private = true;
    if (/locked/i.test(c.value)) x.resn = ['LOCKED'];
  }

  function readEvent(node, notesByXref, cite) {
    const ev = { type: node.tag };
    const dn = child(node, 'DATE'), pn = child(node, 'PLAC');
    if (dn && dn.value) {
      const d = Dates.from551(dn.value);
      ev.date = d.date;
      if (d.phrase) ev.datePhrase = d.phrase;
      if (dn.children.length) ev.dateExtra = under(dn);
    }
    const sd = child(node, 'SDATE') || child(node, '_SDATE'); // not in the standard until GEDCOM 7, but several programs write it
    if (sd && sd.value.trim()) {
      ev.sortDate = Dates.from551(sd.value).date;
      if (sd.children.length) ev.sortExtra = under(sd);
    }
    const resn = child(node, 'RESN');
    if (resn) readRestriction(resn, ev);
    if (pn && pn.value.trim()) {
      ev.place = pn.value.trim();
      if (pn.children.length) ev.placeExtra = under(pn); // map coordinates and so on
    }
    if (node.value && node.value !== 'Y') ev.value = node.value;
    const type = child(node, 'TYPE');
    let keepType = false;
    if (type && type.value) {
      if (node.tag === 'EVEN' || node.tag === 'FACT') ev.kind = type.value;
      else if (!ATTR_TAGS.has(node.tag) && !ev.value) ev.value = type.value;
      else keepType = true;
    }
    const notes = node.children.filter(c => c.tag === 'NOTE').map(n => noteText(n, notesByXref)).filter(Boolean);
    if (notes.length) ev.note = notes.join('\n');
    const caus = node.children.find(c => c.tag === 'CAUS' && !c.children.length);
    if (caus && caus.value) ev.cause = caus.value;
    const cited = cite(node, ev);
    const extra = node.children.filter(c => !cited.has(c) && !['DATE', 'PLAC', 'NOTE'].includes(c.tag) && c !== resn && (c !== sd || !ev.sortDate) && (c.tag !== 'TYPE' || (c === type && keepType)) && c !== caus && !SKIP_TAGS.has(c.tag));
    if (extra.length) ev.extra = extra.flatMap(c => nodeToLines(c, node.level + 1));
    return ev;
  }

  function noteText(n, notesByXref) {
    const m = /^@[^@]+@$/.exec(n.value.trim());
    if (m) return notesByXref.get(n.value.trim()) || '';
    return n.value;
  }

  /**
   * Import GEDCOM text. Returns { data, report } where data is tree data
   * and report lists counts and anything that was skipped.
   */
  function importGedcom(text, opts) {
    opts = opts || {};
    const roots = parseLines(text);
    inlineNotes(roots);
    const damaged = roots.damaged;
    const data = M.Tree.emptyData(opts.title || 'Family Tree');
    const report = { people: 0, families: 0, notes: 0, skipped: {}, warnings: [], source: '', damaged };
    const skip = (tag) => { report.skipped[tag] = (report.skipped[tag] || 0) + 1; };

    const head = roots.find(r => r.tag === 'HEAD');
    if (head) report.source = childVal(child(head, 'SOUR') || { children: [] }, 'NAME') || childVal(head, 'SOUR');

    const notesByXref = new Map();
    for (const r of roots) if (r.tag === 'NOTE' && r.xref) notesByXref.set(r.xref, r.value);

    const pMap = new Map(), fMap = new Map(), mMap = new Map(), sMap = new Map(), rMap = new Map();
    const pUsed = new Set(), fUsed = new Set(), mUsed = new Set(), sUsed = new Set(), rUsed = new Set();
    // Assign IDs first so references can be resolved in any order
    for (const r of roots) {
      if (r.tag === 'INDI' && r.xref) idFromXref(r.xref, 'I', pMap, pUsed);
      if (r.tag === 'FAM' && r.xref) idFromXref(r.xref, 'F', fMap, fUsed);
      if (r.tag === 'OBJE' && r.xref) idFromXref(r.xref, 'M', mMap, mUsed);
      if (r.tag === 'SOUR' && r.xref) idFromXref(r.xref, 'S', sMap, sUsed);
      if (r.tag === 'REPO' && r.xref) idFromXref(r.xref, 'R', rMap, rUsed);
    }

    const addEvent = (x, ev) => { if (!M.isBlankAttribute(ev)) x.events.push(ev); };

    // ---- sources
    /** Older files may write a source out in full ("2 SOUR Parish register") instead of pointing at a record: make it one. */
    const writtenOut = (c) => {
      const v = c.value.trim();
      if (!v || /^@[^@]+@$/.test(v)) return;
      const key = 'text:' + v;
      if (!sMap.has(key)) {
        let n = sUsed.size + 1;
        while (sUsed.has('S' + n)) n++;
        const id = 'S' + n, line = v.split('\n')[0], short = line.length <= 200 ? line : line.slice(0, 200) + '…';
        sUsed.add(id);
        sMap.set(key, id);
        data.sources[id] = Object.assign(M.blankSource(id), { uid: M.newUid(), title: short, text: short === v ? '' : v });
      }
      c.value = key;
    };
    /** Put the citations under a line onto the thing it became. Returns the lines that were used. */
    const cite = (node, thing) => {
      const used = new Set();
      for (const c of node.children) {
        if (c.tag !== 'SOUR') continue;
        writtenOut(c);
        const x = readCitation(c, sMap, (d) => Dates.from551(d.value), mediaLink);
        if (x) { used.add(c); thing.citations = (thing.citations || []).concat(x); }
      }
      return used;
    };

    // ---- photos: OBJE records, and OBJE written inline under a person (as some programs do)
    const MF = M.MediaFiles;
    const byFile = new Map();
    const newMediaId = () => { let n = mUsed.size + 1; while (mUsed.has('M' + n)) n++; mUsed.add('M' + n); return 'M' + n; };
    const formOf = (file, form551) => MF.formFor(file) || MF.formFor('x.' + (form551 || '').trim());
    for (const r of roots) {
      if (r.tag !== 'OBJE' || !r.xref) continue;
      const id = mMap.get(r.xref);
      const file = child(r, 'FILE');
      const path = file ? file.value : '';
      const m = { id, file: MF.fromPath(path), form: formOf(path, (file && childVal(file, 'FORM')) || childVal(r, 'FORM')),
        title: (file && childVal(file, 'TITL')) || childVal(r, 'TITL'), changed: chanToIso(r) || M.nowStamp() };
      const extra = r.children.filter(c => !['FILE', 'FORM', 'TITL', 'CHAN'].includes(c.tag)).flatMap(c => nodeToLines(c, 1));
      if (extra.length) m.extra = extra;
      data.media[id] = m;
      if (m.file) byFile.set(m.file, m);
    }
    /** One OBJE under a person, family or citation -> a link { id, extra } (or null) */
    function mediaLink(node) {
      if (node.value && mMap.has(node.value.trim())) {
        const l = { id: mMap.get(node.value.trim()) };
        if (node.children.length) l.extra = node.children.flatMap(c => nodeToLines(c, node.level + 1));
        return l;
      }
      const path = childVal(node, 'FILE');
      if (!path) return null;
      const file = MF.fromPath(path);
      let m = byFile.get(file);
      if (!m) {
        m = { id: newMediaId(), file, form: formOf(path, childVal(node, 'FORM')), title: childVal(node, 'TITL'), changed: M.nowStamp() };
        data.media[m.id] = m;
        byFile.set(file, m);
        report.photos = (report.photos || 0) + 1;
      }
      const l = { id: m.id };
      const extra = node.children.filter(c => !['FILE', 'FORM'].includes(c.tag) && !(c.tag === 'TITL' && c.value === m.title))
        .flatMap(c => nodeToLines(c, node.level + 1));
      if (extra.length) l.extra = extra;
      return l;
    }
    /** Some programs mark the main photo "_PRIM Y": put it first */
    const primFirst = (links) => links.map((l, i) => ({ l, i, y: (l.extra || []).includes('0 _PRIM Y') ? 0 : 1 }))
      .sort((a, b) => a.y - b.y || a.i - b.i).map(x => x.l);

    for (const r of roots) {
      if (r.tag !== 'INDI') continue;
      const id = pMap.get(r.xref);
      const p = M.blankPerson(id);
      p.names = [];
      p.changed = chanToIso(r) || p.changed;
      for (const c of r.children) {
        switch (c.tag) {
          case 'NAME': {
            const n = splitName(c.value, childVal(c, 'GIVN'));
            const nsfx = childVal(c, 'NSFX'), npfx = childVal(c, 'NPFX');
            const type = (childVal(c, 'TYPE') || '').toLowerCase();
            const nameType = p.names.length === 0 ? 'birth' : (type === 'married' ? 'married' : 'aka');
            const rec = { type: nameType, given: n.given, surname: n.surname, prefix: npfx || '', suffix: n.suffix || nsfx || '' };
            if (n.surnameFirst || /^SURNAME_FIRST$/i.test(childVal(c, '_NAMEORDER'))) rec.surnameFirst = true;
            // A "/" inside a name can't go on the NAME line (it marks the surname there): GIVN and SURN have the real spelling
            for (const [k, tag] of [['given', 'GIVN'], ['surname', 'SURN']]) {
              const v = childVal(c, tag).trim();
              if (v.includes('/') && v.replace(/\//g, '-') === rec[k]) rec[k] = v;
            }
            if (nsfx.includes('/') && nsfx.replace(/\//g, '-') === rec.suffix) rec.suffix = nsfx;
            if (!n.given && childVal(c, 'GIVN')) rec.given = childVal(c, 'GIVN');
            if (!n.surname && childVal(c, 'SURN') && !/\//.test(c.value)) rec.surname = childVal(c, 'SURN');
            p.names.push(rec);
            // Every nickname, from any of the names, is kept as one of the person's nicknames
            for (const s of c.children) if (s.tag === 'NICK' && s.value.trim() && !p.nicks.includes(s.value.trim())) p.nicks.push(s.value.trim());
            const cited = cite(c, rec);
            for (const s of c.children) {
              if (cited.has(s)) continue;
              if (s.tag === '_AKA') p.names.push(Object.assign({ type: 'aka' }, splitName(s.value), { prefix: '' }));
              else if (s.tag === '_MARNM') p.names.push(Object.assign({ type: 'married' }, splitName(s.value), { prefix: '' }));
              else if (s.tag === 'FONE' || s.tag === 'ROMN') {
                const fr = Object.assign({ type: s.tag === 'FONE' ? 'phonetic' : 'romanized' }, splitName(s.value, childVal(s, 'GIVN')), { prefix: '' });
                if (/^SURNAME_FIRST$/i.test(childVal(s, '_NAMEORDER'))) fr.surnameFirst = true;
                const more = s.children.filter(x => !['GIVN', 'SURN', '_NAMEORDER'].includes(x.tag));
                if (more.length) fr.extra = more.flatMap(x => nodeToLines(x, 3));
                p.names.push(fr);
              }
              else if (!['NSFX', 'NPFX', 'NICK', 'TYPE', 'GIVN', 'SURN', '_NAMEORDER'].includes(s.tag)) {
                rec.extra = (rec.extra || []).concat(nodeToLines(s, 2));
              }
            }
            break;
          }
          case 'SEX': p.sex = /^[MFX]$/i.test(c.value) ? c.value.toUpperCase() : 'U'; break;
          case 'TITL':
            // Some programs write the name suffix twice (NSFX and TITL): only keep TITL if it's different
            if (p.names.some(n => n.suffix === c.value)) break;
            if (!p.title && !c.children.length) p.title = c.value; else addEvent(p, readEvent(c, notesByXref, cite));
            break;
          case 'RESN': readRestriction(c, p); break;
          case '_TAG': p.tags = (p.tags || []).concat(c.value); break;
          case 'FAMS': if (fMap.has(c.value)) p.fams.push(fMap.get(c.value)); else report.warnings.push(`${id}: spouse family ${c.value} not found`); break;
          case 'FAMC': {
            if (!fMap.has(c.value)) { report.warnings.push(`${id}: parent family ${c.value} not found`); break; }
            const fc = { fam: fMap.get(c.value) };
            const pedi = childVal(c, 'PEDI').toLowerCase();
            if (pedi && !/^(birth|natural|biological)$/.test(pedi)) fc.pedi = pedi;
            if (/^y/i.test(childVal(c, '_PRIMARY'))) fc.primary = true;
            p.famc.push(fc);
            break;
          }
          case 'NOTE': {
            const t = noteText(c, notesByXref);
            if (t) { p.notes.push(t); report.notes++; }
            cite(c, p); // a note's source becomes the person's
            break;
          }
          case 'SOUR': if (!cite({ children: [c] }, p).size) p.extra.push(...nodeToLines(c, 1)); break;
          case '_UID': if (!p.uid) p.uid = c.value; else p.extra.push(...nodeToLines(c, 1)); break;
          case 'CHAN': break;
          case 'OBJE': { const l = mediaLink(c); if (l) p.media.push(l); else p.extra.push(...nodeToLines(c, 1)); break; }
          case 'DSCR':
            if (c.children.length) p.extra.push(...nodeToLines(c, 1));
            else p.description = p.description ? p.description + '\n' + c.value : c.value;
            break;
          case '_STAT':
            if (/^never married$/i.test(c.value.trim()) && !c.children.length) p.neverMarried = true;
            else p.extra.push(...nodeToLines(c, 1));
            break;
          case 'REFN':
            if (!p.refn && !c.children.length) p.refn = c.value.trim();
            else p.extra.push(...nodeToLines(c, 1));
            break;
          case '_FSFTID':
            if (!p.fsid && !c.children.length) p.fsid = c.value.trim();
            else p.extra.push(...nodeToLines(c, 1));
            break;
          default:
            if (SKIP_TAGS.has(c.tag)) skip(c.tag);
            else if (EVENT_TAGS.has(c.tag)) addEvent(p, readEvent(c, notesByXref, cite));
            else p.extra.push(...nodeToLines(c, 1));
        }
      }
      if (!p.names.length) p.names = M.blankPerson(id).names;
      if (!p.uid) p.uid = M.newUid();
      p.media = primFirst(p.media);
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
          // Some programs write a same-sex couple as two HUSB (or two WIFE) lines: use the other slot
          case 'HUSB': case 'WIFE': {
            const pid = pMap.get(c.value) || null;
            if (!pid) break;
            const want = c.tag === 'HUSB' ? 'husband' : 'wife', other = want === 'husband' ? 'wife' : 'husband';
            if (!f[want]) f[want] = pid;
            else if (!f[other] && f[want] !== pid) f[other] = pid;
            break;
          }
          case 'CHIL': {
            const cid = pMap.get(c.value);
            if (cid && !f.children.includes(cid)) f.children.push(cid);
            // Some programs put the relationship on the CHIL line instead of FAMC
            const rel = (childVal(c, '_FREL') || childVal(c, '_MREL')).toLowerCase();
            if (cid && rel && rel !== 'natural' && rel !== 'birth') f._rel = Object.assign(f._rel || {}, { [cid]: rel });
            break;
          }
          case 'NOTE': { const t = noteText(c, notesByXref); if (t) { f.notes.push(t); report.notes++; } break; }
          case 'SOUR': if (!cite({ children: [c] }, f).size) f.extra.push(...nodeToLines(c, 1)); break;
          case 'RESN': readRestriction(c, f); break;
          case '_UID': if (!f.uid) f.uid = c.value; else f.extra.push(...nodeToLines(c, 1)); break;
          case '_STAT':
            if (M.NOT_MARRIED_TEXT.test(c.value) && !c.children.length) f.notMarried = true;
            else f.extra.push(...nodeToLines(c, 1));
            break;
          case 'CHAN': break;
          case 'OBJE': { const l = mediaLink(c); if (l) f.media.push(l); else f.extra.push(...nodeToLines(c, 1)); break; }
          default:
            if (SKIP_TAGS.has(c.tag)) skip(c.tag);
            else if (EVENT_TAGS.has(c.tag)) addEvent(f, readEvent(c, notesByXref, cite));
            else f.extra.push(...nodeToLines(c, 1));
        }
      }
      if (!f.uid) f.uid = M.newUid();
      M.liftNotMarried(f);
      data.families[id] = f;
      report.families++;
    }

    // Make links two-way: GEDCOM files are not always consistent
    for (const f of Object.values(data.families)) {
      for (const role of ['husband', 'wife']) {
        const p = data.people[f[role]];
        if (p && !p.fams.includes(f.id)) { p.fams.push(f.id); report.warnings.push(`${p.id} added as spouse of ${f.id}`); }
      }
      for (const cid of f.children) {
        const p = data.people[cid];
        if (!p) continue;
        let fc = p.famc.find(x => x.fam === f.id);
        if (!fc) { fc = { fam: f.id }; p.famc.push(fc); report.warnings.push(`${cid} added as child of ${f.id}`); }
        if (f._rel && f._rel[cid] && !fc.pedi) fc.pedi = f._rel[cid];
      }
      delete f._rel;
    }
    for (const p of Object.values(data.people)) {
      p.fams = p.fams.filter(fid => {
        const f = data.families[fid];
        const ok = f && (f.husband === p.id || f.wife === p.id);
        if (!ok && f) {
          // Person says they're a spouse but the family doesn't: add them to the empty slot
          const role = p.sex === 'F' ? 'wife' : 'husband';
          const alt = role === 'husband' ? 'wife' : 'husband';
          if (!f[role]) { f[role] = p.id; return true; }
          if (!f[alt]) { f[alt] = p.id; return true; }
          report.warnings.push(`${p.id} removed as spouse of ${fid}`);
        }
        return ok;
      });
      for (const fc of p.famc) {
        const f = data.families[fc.fam];
        if (f && !f.children.includes(p.id)) f.children.push(p.id);
      }
    }

    for (const r of roots) {
      if (r.tag === 'SOUR' && r.xref) {
        // A picture written out under the source (as some programs do) becomes a photo record like any other
        const pics = r.children.filter(c => c.tag === 'OBJE' && !mMap.has(c.value.trim()));
        const links = pics.map(c => [c, mediaLink(c)]).filter(x => x[1]), taken = new Set(links.map(x => x[0]));
        const s = data.sources[sMap.get(r.xref)] = readSource(Object.assign({}, r, { children: r.children.filter(c => !taken.has(c)) }), sMap.get(r.xref), { rMap, mMap });
        s.media.push(...links.map(x => x[1]));
      }
      if (r.tag === 'REPO' && r.xref) data.repositories[rMap.get(r.xref)] = readRepository(r, rMap.get(r.xref));
    }

    // Other top-level records are kept as they are
    report.sources = Object.keys(data.sources).length;
    report.photos = Object.keys(data.media).length;
    const otherTop = roots.filter(r => !['HEAD', 'TRLR', 'INDI', 'FAM', 'NOTE'].includes(r.tag) && !(['OBJE', 'SOUR', 'REPO'].includes(r.tag) && r.xref));
    if (otherTop.length) {
      data.meta.gedcomExtra = otherTop.flatMap(r => nodeToLines(r, 0));
      for (const r of otherTop) skip(r.tag + ' record (kept)');
    }

    // The file's copyright, note and submitter
    const keptHead = head ? head.children.filter(c => ['COPR', 'NOTE', 'SUBM'].includes(c.tag)) : [];
    if (keptHead.length) data.meta.headExtra = keptHead.flatMap(c => nodeToLines(c, 1));
    fixLinks(data, [pMap, fMap, mMap, sMap, rMap]);

    // Home person: the first individual (normally the file's owner, I1)
    const ids = Object.keys(data.people).sort((a, b) => M.idNum(a) - M.idNum(b));
    data.meta.homePerson = opts.homePerson && data.people[opts.homePerson] ? opts.homePerson : (ids[0] || null);
    return { data, report };
  }

  const api = { readCitation, readSource, readRepository, fixLinks, inlineNotes, importGedcom, parseLines, splitName, nodeToLines, child, childVal, idFromXref, chanToIso, EVENT_TAGS, SKIP_TAGS };
  if (isNode) module.exports = api;
  else { root.FT = root.FT || {}; root.FT.Gedcom = Object.assign(root.FT.Gedcom || {}, api); }
})(typeof window !== 'undefined' ? window : globalThis);
