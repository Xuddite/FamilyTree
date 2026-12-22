/* gedcom-import.js — read a GEDCOM file (as written by Ancestral Quest, PAF and most other
 * genealogy programs) into the program's tree data (see model.js).
 * Photos (OBJE, inline as Ancestral Quest writes them or as records) become media records.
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

  function readEvent(node, notesByXref) {
    const ev = { type: node.tag };
    const dn = child(node, 'DATE'), pn = child(node, 'PLAC');
    const under = (n) => n.children.flatMap(c => nodeToLines(c, n.level + 1));
    if (dn && dn.value) {
      const d = Dates.from551(dn.value);
      ev.date = d.date;
      if (d.phrase) ev.datePhrase = d.phrase;
      if (dn.children.length) ev.dateExtra = under(dn);
    }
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
    const extra = node.children.filter(c => !['DATE', 'PLAC', 'NOTE'].includes(c.tag) && (c.tag !== 'TYPE' || (c === type && keepType)) && c !== caus && !SKIP_TAGS.has(c.tag));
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

    const pMap = new Map(), fMap = new Map(), mMap = new Map();
    const pUsed = new Set(), fUsed = new Set(), mUsed = new Set();
    // Assign IDs first so references can be resolved in any order
    for (const r of roots) {
      if (r.tag === 'INDI' && r.xref) idFromXref(r.xref, 'I', pMap, pUsed);
      if (r.tag === 'FAM' && r.xref) idFromXref(r.xref, 'F', fMap, fUsed);
      if (r.tag === 'OBJE' && r.xref) idFromXref(r.xref, 'M', mMap, mUsed);
    }

    // ---- photos: OBJE records, and OBJE written inline under a person (as Ancestral Quest does)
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
    /** One OBJE under a person or family -> a link { id, extra } (or null) */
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
    /** Ancestral Quest marks the main photo "_PRIM Y": put it first */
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
            for (const s of c.children) {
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
            // AQ writes the name suffix twice (NSFX and TITL): only keep TITL if it's different
            if (p.names.some(n => n.suffix === c.value)) break;
            if (!p.title && !c.children.length) p.title = c.value; else p.events.push(readEvent(c, notesByXref));
            break;
          case 'RESN':
            // The program has one "private" switch; "locked" isn't kept
            if (/confidential|privacy/i.test(c.value)) p.private = true;
            else report.warnings.push(`${id}: restriction "${c.value}" was not kept`);
            break;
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
            for (const s of c.children) if (s.tag === 'SOUR') p.extra.push(...nodeToLines(s, 2)); // a note's source becomes the person's
            break;
          }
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
            else if (EVENT_TAGS.has(c.tag)) p.events.push(readEvent(c, notesByXref));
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
          case '_UID': if (!f.uid) f.uid = c.value; else f.extra.push(...nodeToLines(c, 1)); break;
          case '_STAT':
            if (M.NOT_MARRIED_TEXT.test(c.value) && !c.children.length) f.notMarried = true;
            else f.extra.push(...nodeToLines(c, 1));
            break;
          case 'CHAN': break;
          case 'OBJE': { const l = mediaLink(c); if (l) f.media.push(l); else f.extra.push(...nodeToLines(c, 1)); break; }
          default:
            if (SKIP_TAGS.has(c.tag)) skip(c.tag);
            else if (EVENT_TAGS.has(c.tag)) f.events.push(readEvent(c, notesByXref));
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

    // Other top-level records (sources, repositories) are kept raw until those features arrive
    report.photos = Object.keys(data.media).length;
    const otherTop = roots.filter(r => !['HEAD', 'TRLR', 'INDI', 'FAM', 'NOTE'].includes(r.tag) && !(r.tag === 'OBJE' && r.xref));
    if (otherTop.length) {
      data.meta.gedcomExtra = otherTop.flatMap(r => nodeToLines(r, 0));
      for (const r of otherTop) skip(r.tag + ' record (kept)');
    }

    // The file's copyright, note and submitter
    const keptHead = head ? head.children.filter(c => ['COPR', 'NOTE', 'SUBM'].includes(c.tag)) : [];
    if (keptHead.length) data.meta.headExtra = keptHead.flatMap(c => nodeToLines(c, 1));

    // Home person: the first individual (normally the file's owner, I1)
    const ids = Object.keys(data.people).sort((a, b) => M.idNum(a) - M.idNum(b));
    data.meta.homePerson = opts.homePerson && data.people[opts.homePerson] ? opts.homePerson : (ids[0] || null);
    return { data, report };
  }

  const api = { inlineNotes, importGedcom, parseLines, splitName, nodeToLines, child, childVal, idFromXref, chanToIso, EVENT_TAGS, SKIP_TAGS };
  if (isNode) module.exports = api;
  else { root.FT = root.FT || {}; root.FT.Gedcom = Object.assign(root.FT.Gedcom || {}, api); }
})(typeof window !== 'undefined' ? window : globalThis);
