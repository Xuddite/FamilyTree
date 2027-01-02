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
   * opening: its text joins the note above it, or becomes a note on the same record, and is counted in roots.damaged.
   * older: the file is GEDCOM 5.5.1 or before, where every "@" in text is doubled. In GEDCOM 7 only one that starts a line's value is. */
  function parseLines(text, older) {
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
      let value = m[4] != null ? m[4] : '';
      if (!older && value.startsWith('@@')) value = value.slice(1);
      const node = { level, xref: m[2] || null, tag: m[3].toUpperCase(), value, children: [], line: lineNo };
      if (node.tag === 'CONC' || node.tag === 'CONT') {
        const parent = stack[level - 1];
        if (parent) { parent.value += (node.tag === 'CONT' ? '\n' : '') + node.value; last = parent; continue; }
      }
      if (/^\s*@[^@\s]+@\s*$/.test(node.value)) node.value = node.value.trim(); // a link, with spaces some programs leave after it
      if (level > stack.length) { level = node.level = stack.length; roots.damaged++; } // a level was skipped: put it under the line above
      while (stack.length > level) stack.pop();
      if (level === 0) roots.push(node);
      else stack[level - 1].children.push(node);
      last = node;
      stack[level] = node;
      stack.length = level + 1;
    }
    // Only now that split lines are joined, as a pair may have been split. Text that would then look like a link stays as it is
    const undouble = (n) => {
      if (n.value.includes('@@')) { const v = n.value.replace(/@@/g, '@'); if (!/^@[^@]+@$/.test(v.trim())) n.value = v; }
      n.children.forEach(undouble);
    };
    if (older) roots.forEach(undouble);
    return roots;
  }

  /** Links must be two-way, and files are not always consistent. Someone who says they are a partner in a family that doesn't name them
   * gets the empty place in it, if there is one. What was done is in report.warnings. */
  function linkBothWays(data, report) {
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
      p.fams = p.fams.filter((fid, i, all) => {
        const f = data.families[fid];
        if (!f || all.indexOf(fid) !== i) return false;
        if (f.husband === p.id || f.wife === p.id) return true;
        const role = p.sex === 'F' ? 'wife' : 'husband', slot = [role, role === 'husband' ? 'wife' : 'husband'].find(x => !f[x]);
        if (slot) { f[slot] = p.id; report.warnings.push(`${p.id} added as spouse of ${fid}`); return true; }
        report.warnings.push(`${p.id} removed as spouse of ${fid}`);
        return false;
      });
      if (p.famLinks) { p.famLinks = p.famLinks.filter(x => p.fams.includes(x.fam)); if (!p.famLinks.length) delete p.famLinks; }
      for (const fc of p.famc) {
        const f = data.families[fc.fam];
        if (f && !f.children.includes(p.id)) { f.children.push(p.id); report.warnings.push(`${p.id} added as child of ${fc.fam}`); }
      }
    }
  }
  /** What to tell the person about the links in a file that were put right, or that led nowhere: a list of sentences */
  function linksText(report) {
    const say = (word, match) => { const n = report.warnings.filter(w => match.test(w)).length; return n ? [`${word} ${n} broken ${n === 1 ? 'link' : 'links'} between people.`] : []; };
    return [...say('Repaired', / added as /), ...say('Removed', / not found$| removed as /)];
  }
  const CUT_SHORT = 'This file seems to be incomplete. Some people and families may be missing.'; // it doesn't end with "0 TRLR"
  /** A third partner in a family: there are only places for two, so the others are named in its notes. extra: [{ family, tag, id }] */
  function morePartners(data, extra, report) {
    for (const { family, tag, id } of extra) data.families[family].notes.push((tag === 'HUSB' ? 'Husband: ' : 'Wife: ') + (M.formatName(data.people[id].names[0]) || id));
    const n = new Set(extra.map(x => x.family)).size;
    if (n) report.lost.push(`${n} ${n === 1 ? 'family has' : 'families have'} more than two partners. The others were added to the notes on the family.`);
  }
  /** The words for a child's link to their parents, as the program has them. Anyone else's words stay as they were written */
  const pediWord = (v) => (/^(birth|natural|biological|adopted|foster|sealing|step|other)$/i.test(v.trim()) ? v.trim().toLowerCase() : v.trim());
  /** "1 DEAT N": not dead. It isn't standard, but it is clear */
  const notDead = (node) => node.tag === 'DEAT' && /^no?$/i.test(node.value.trim()) && !node.children.length;
  /** What a photo record's MEDI or TYPE line says it is, the way GEDCOM 7 does: { medi, mediExtra } */
  const MEDIA = ['AUDIO', 'BOOK', 'CARD', 'ELECTRONIC', 'FICHE', 'FILM', 'MAGAZINE', 'MANUSCRIPT', 'MAP', 'NEWSPAPER', 'PHOTO', 'TOMBSTONE', 'VIDEO'];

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

  /** Put each shared note where it is used, with its language, translations and sources: notes are kept with the
   * person or event they are about. Returns { shared: how many were used in several places, unused: the records nobody uses }. */
  function inlineSharedNotes(roots) {
    const notes = new Map(), uses = new Map();
    for (const r of roots) if ((r.tag === 'SNOTE' || r.tag === 'NOTE') && r.xref) notes.set(r.xref, r);
    let copies = 0; // notes with sources that have notes: a few lines could become millions
    const move = (n, by) => Object.assign({}, n, { level: n.level + by, children: n.children.map(c => move(c, by)) });
    const walk = (n, inside) => {
      for (const c of n.children) {
        const x = c.value.trim(), r = (c.tag === 'NOTE' || c.tag === 'SNOTE') && notes.get(x);
        if (!r) { walk(c, inside); continue; }
        uses.set(x, (uses.get(x) || 0) + 1);
        if (inside.length && ++copies > 50000) throw new Error('The notes in this file refer to each other too many times.');
        c.tag = 'NOTE'; c.value = r.value;
        // (a note whose source has that same note under it would go on for ever)
        c.children = inside.includes(x) ? [] : r.children.filter(k => ['MIME', 'LANG', 'TRAN', 'SOUR'].includes(k.tag)).map(k => move(k, c.level));
        walk(c, inside.concat(x));
      }
    };
    for (const r of roots) if (notes.get(r.xref) !== r) walk(r, []);
    const unused = [...notes.values()].filter(r => !uses.has(r.xref));
    for (const r of unused) walk(r, [r.xref]);
    // What a shared note had of its own (its number, when it was changed) has no place in the notes it became: { tag: how many }
    const left = {};
    for (const [x, r] of notes) if (uses.has(x)) for (const c of r.children) if (!['MIME', 'LANG', 'TRAN', 'SOUR'].includes(c.tag)) left[c.tag] = (left[c.tag] || 0) + 1;
    return { shared: [...uses.values()].filter(n => n > 1).length, unused, left };
  }

  /** Two records of one kind with the same number (two files pasted together, say) would become one, and so would all those with
   * none: give each but the first a number of its own. Returns how many. Links go on meaning the first. */
  function numberRecords(roots, text) {
    const PREFIX = { INDI: 'I', FAM: 'F', SOUR: 'S', REPO: 'R', NOTE: 'N', SNOTE: 'N', OBJE: 'M' }, seen = new Set(), next = {};
    let count = 0, taken = null;
    for (const r of roots) {
      const prefix = PREFIX[r.tag], key = prefix + r.xref;
      if (!prefix || (r.xref && !seen.has(key))) { if (prefix) seen.add(key); continue; }
      // (a note or photo record nothing links to may have none: nothing is wrong, and it must not be said at every opening)
      if (r.xref || !['NOTE', 'SNOTE', 'OBJE'].includes(r.tag)) count++;
      // (a photo record nothing links to isn't saved: without a number it is kept as it is instead, like other unknown records)
      if (r.tag === 'OBJE') { r.xref = null; continue; }
      taken = taken || new Set((text.match(/@[^@\s]+@/g) || []).map(x => x.toUpperCase()));
      do { next[prefix] = (next[prefix] || 0) + 1; r.xref = '@' + prefix + next[prefix] + '@'; } while (taken.has(r.xref));
      seen.add(prefix + r.xref);
    }
    return count;
  }
  /** What to say about them */
  const numberedText = (n) => `${n} ${n === 1 ? 'record' : 'records'} had no number, or the same number as another record. ${n === 1 ? 'It was' : 'They were'} kept, but the family links may be wrong.`;

  /** Records that are kept as they are have numbers too, and a link may be to a record that isn't in the file: nothing new may get
   * those numbers. used: { I: Set of 'I1'..., F: ... } */
  function reserveIds(roots, text, used) {
    const isOurs = (r) => ['INDI', 'FAM', 'OBJE', 'SOUR', 'REPO'].includes(r.tag), ours = new Set(roots.filter(isOurs).map(r => r.xref));
    for (const [x, id, prefix] of text.matchAll(/@(([IFMSR])\d+)@/g)) if (!ours.has(x)) used[prefix].add(id);
    for (const r of roots) {
      const m = !isOurs(r) && /^@(([IFMSR])\d+)@$/.exec(r.xref || '');
      if (m) used[m[2]].add(m[1]);
    }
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

  /** When a record was last changed, as "2009-09-04T17:48:49", with "Z" at the end only if the file says the time is UTC.
   * GEDCOM 5.5.1 never does: there it is the time on the clock of whoever made the change. */
  function chanToIso(node) {
    const c = child(node, 'CHAN');
    if (!c) return '';
    const d = Dates.parse(childVal(c, 'DATE'));
    if (!d.d1 || !d.d1.year || !d.d1.month || !d.d1.day) return '';
    const dn = child(c, 'DATE');
    const t = dn ? childVal(dn, 'TIME') : '';
    const tm = /^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(Z)?/i.exec(t) || [0, '0', '00', '00'];
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.d1.year}-${pad(d.d1.month)}-${pad(d.d1.day)}T${pad(tm[1])}:${tm[2]}:${tm[3] || '00'}${tm[4] ? 'Z' : ''}`;
  }
  /** The same for a record just read. '' if its file doesn't say: opening a file isn't a change.
   * (Notes about a change need a date to go with, so if only that is missing it is now.) */
  function changedAt(node) {
    const c = child(node, 'CHAN');
    return chanToIso(node) || (c && c.children.some(x => x.tag !== 'DATE') ? M.nowStamp() : '');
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

  /** Older files may write a source out in full ("2 SOUR Parish register") instead of pointing at a record: make it one.
   * (Also in GEDCOM 7, where earlier versions of this program kept such lines as they were.) */
  function writtenOut(c, data, sMap, sUsed) {
    const v = c.value.trim();
    if (!v || /^@[^@]+@$/.test(v)) return;
    const key = 'text:' + v;
    if (!sMap.has(key)) {
      let n = sUsed.size + 1;
      while (sUsed.has('S' + n)) n++;
      const id = 'S' + n, line = v.split('\n')[0], short = line.length <= 200 ? line : line.slice(0, 200) + '…';
      sUsed.add(id);
      sMap.set(key, id);
      data.sources[id] = Object.assign(M.blankSource(id), { uid: M.newUid(), title: short, text: short === v ? '' : v, changed: '' });
    }
    c.value = key;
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
    s.changed = changedAt(r);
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
      } else if (c.tag === 'REPO' && !s.repo && !s.callno && (!v || v === '@VOID@') && c.children.length === 1 && c.children[0].tag === 'CALN' && c.children[0].value) {
        // A number, without saying where it is kept
        s.callno = c.children[0].value;
        if (c.children[0].children.length) s.callExtra = under(c.children[0]);
      } else if (c.tag === 'OBJE' && maps.mMap.has(v)) s.media.push(Object.assign({ id: maps.mMap.get(v) }, c.children.length ? { extra: under(c) } : {}));
      else if ((c.tag === 'UID' || c.tag === '_UID') && !s.uid) s.uid = v;
      else s.extra.push(...nodeToLines(c, 1));
    }
    if (!s.uid) s.uid = M.newUid();
    return s;
  }
  function readRepository(r, id) {
    const rep = { id, name: '', address: '', extra: [], changed: changedAt(r) };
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
    // (a submitter may have had the same number as a source, say)
    const fix = (l) => l.replace(/^(\d+ (?:@[^@ ]+@ )?(\S+) )(@[^@ ]+@)$/, (all, a, tag, x) => a + (!/^(SUBM|SUBN|ANCI|DESI|NOTE|SNOTE)$/.test(tag) && renum.get(x) || x));
    const walk = (o) => {
      for (const [k, v] of Object.entries(o)) {
        if (Array.isArray(v) && /extra$/i.test(k)) o[k] = v.map(fix);
        else if (v && typeof v === 'object') walk(v);
      }
    };
    walk(data);
  }

  /** For the exports: tree data without what is kept about the people in "skip" on those who stay: an association with them, a
   * note on a marriage to them, or how they came to be their child. A copy, so the open tree is not changed. */
  function leaveOut(data, skip) {
    if (!skip.size) return data;
    const d = JSON.parse(JSON.stringify(data)), gone = new Set(skip);
    for (const f of Object.values(d.families)) {
      const all = [f.husband, f.wife, ...f.children].filter(Boolean);
      if (all.length && all.every(x => skip.has(x))) gone.add(f.id);
      if (f.members) f.members = f.members.filter(x => !skip.has(x.id));
    }
    M.unlinkRaw(d, (l) => M.linksTo(l, gone));
    const theirs = new Set(Object.values(d.families).filter(f => skip.has(f.husband) || skip.has(f.wife)).map(f => f.id));
    for (const p of Object.values(d.people)) {
      if (p.famLinks) p.famLinks = p.famLinks.filter(x => d.families[x.fam] && !theirs.has(x.fam));
      M.plainChild(p, theirs);
    }
    return d;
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
    }
    if (dn && dn.children.length) ev.dateExtra = under(dn);
    const sd = child(node, 'SDATE') || child(node, '_SDATE'); // not in the standard until GEDCOM 7, but several programs write it
    if (sd && sd.value.trim()) {
      ev.sortDate = Dates.from551(sd.value).date;
      if (sd.children.length) ev.sortExtra = under(sd);
    }
    const resn = child(node, 'RESN');
    if (resn) readRestriction(resn, ev);
    if (pn && pn.value.trim()) ev.place = pn.value.trim();
    if (pn && pn.children.length) ev.placeExtra = under(pn); // map coordinates and so on, even with no name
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
    for (const n of node.children) if (n.tag === 'NOTE') cite(n, ev); // a note's source becomes the event's
    const extra = node.children.filter(c => !cited.has(c) && c !== dn && c !== pn && c.tag !== 'NOTE' && (!['DATE', 'PLAC'].includes(c.tag) || c.value || c.children.length) && c !== resn && (c !== sd || !ev.sortDate) && (c.tag !== 'TYPE' || (c === type && keepType)) && c !== caus && !SKIP_TAGS.has(c.tag));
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
    const roots = parseLines(text, true);
    const renumbered = numberRecords(roots, text);
    const sharedNotes = inlineSharedNotes(roots);
    const damaged = roots.damaged;
    const data = M.Tree.emptyData(opts.title || 'Family Tree');
    const report = { people: 0, families: 0, notes: 0, skipped: {}, warnings: [], source: '', damaged, lost: renumbered ? [numberedText(renumbered)] : [] };
    if (!roots.some(r => r.tag === 'TRLR')) report.lost.unshift(CUT_SHORT);
    const skip = (tag) => { report.skipped[tag] = (report.skipped[tag] || 0) + 1; };
    // (the text of a shared note goes where it is used, and there is no place there for its number)
    for (const [tag, n] of Object.entries(sharedNotes.left)) report.skipped['shared note ' + tag] = n;

    const head = roots.find(r => r.tag === 'HEAD');
    if (head) report.source = childVal(child(head, 'SOUR') || { children: [] }, 'NAME') || childVal(head, 'SOUR');

    const notesByXref = new Map();
    for (const r of roots) if (r.tag === 'NOTE' && r.xref) notesByXref.set(r.xref, r.value);

    const pMap = new Map(), fMap = new Map(), mMap = new Map(), sMap = new Map(), rMap = new Map();
    const pUsed = new Set(), fUsed = new Set(), mUsed = new Set(), sUsed = new Set(), rUsed = new Set();
    // Assign IDs first so references can be resolved in any order
    reserveIds(roots, text, { I: pUsed, F: fUsed, M: mUsed, S: sUsed, R: rUsed });
    for (const r of roots) {
      if (r.tag === 'INDI' && r.xref) idFromXref(r.xref, 'I', pMap, pUsed);
      if (r.tag === 'FAM' && r.xref) idFromXref(r.xref, 'F', fMap, fUsed);
      if (r.tag === 'OBJE' && r.xref) idFromXref(r.xref, 'M', mMap, mUsed);
      if (r.tag === 'SOUR' && r.xref) idFromXref(r.xref, 'S', sMap, sUsed);
      if (r.tag === 'REPO' && r.xref) idFromXref(r.xref, 'R', rMap, rUsed);
    }

    const addEvent = (x, ev) => { if (!M.isBlankAttribute(ev)) x.events.push(ev); };
    /** What else some notes had besides their text and sources (their language, say), for the record they are on (see meta.noteDetails) */
    const moreOnNotes = (of, text, notes) => {
      const kept = (n) => n.children.filter(c => /^(_|LANG$|TRAN$|MIME$)/.test(c.tag));
      for (const n of notes) for (const c of n.children) if (c.tag !== 'SOUR' && !kept(n).includes(c)) skip('note ' + c.tag);
      if (!text || !notes.some(n => kept(n).length)) return;
      (data.meta.noteDetails = data.meta.noteDetails || []).push({ of, text, extra: notes.flatMap(n => nodeToLines(Object.assign({}, n, { children: kept(n) }), n.level)) });
    };
    const notesOn = (node) => node.children.filter(c => c.tag === 'NOTE' && noteText(c, notesByXref));

    // ---- sources
    /** Put the citations under a line onto the thing it became. Returns the lines that were used. */
    const cite = (node, thing) => {
      const used = new Set();
      for (const c of node.children) {
        if (c.tag !== 'SOUR') continue;
        writtenOut(c, data, sMap, sUsed);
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
    /** The kind of photo (a card, a map...), and what else is under its file */
    const fileDetails = (m, file, ...forms) => {
      const form = forms.find(f => f && f.children.length), type = form && (child(form, 'MEDI') || child(form, 'TYPE')), v = type ? type.value.trim() : '';
      if (v && MEDIA.includes(v.toUpperCase())) m.medi = v.toUpperCase();
      else if (v) { m.medi = 'OTHER'; if (v.toUpperCase() !== 'OTHER') m.mediExtra = ['0 PHRASE ' + v]; }
      const more = [...(file ? file.children.filter(c => !['FORM', 'TITL'].includes(c.tag)) : []), ...(form ? form.children.filter(c => c !== type) : [])];
      if (more.length) m.fileExtra = more.flatMap(c => nodeToLines(c, c.level));
    };
    for (const r of roots) {
      if (r.tag !== 'OBJE' || !r.xref) continue;
      const id = mMap.get(r.xref);
      const file = child(r, 'FILE');
      const path = file ? file.value : '';
      const m = { id, file: MF.fromPath(path), form: formOf(path, (file && childVal(file, 'FORM')) || childVal(r, 'FORM')),
        title: (file && childVal(file, 'TITL')) || childVal(r, 'TITL'), changed: changedAt(r) };
      // Another file in the same record (the back of a photo, say) is kept, written the way GEDCOM 7 does
      const another = (f) => Object.assign({}, f, { value: MF.fromPath(f.value), children: f.children.map(c => (c.tag === 'FORM' ? Object.assign({}, c, { value: formOf(f.value, c.value) || c.value }) : c)) });
      const extra = r.children.filter(c => c !== file && !['FORM', 'TITL', 'CHAN'].includes(c.tag)).flatMap(c => nodeToLines(c.tag === 'FILE' && c.value ? another(c) : c, 1));
      if (extra.length) m.extra = extra;
      fileDetails(m, file, file && child(file, 'FORM'), child(r, 'FORM'));
      keepChange(r, m);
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
        const line = child(node, 'FILE'), form = child(line, 'FORM') || child(node, 'FORM');
        m = { id: newMediaId(), file, form: formOf(path, form ? form.value : ''), title: childVal(node, 'TITL') || childVal(line, 'TITL'), changed: '' };
        fileDetails(m, line, child(line, 'FORM'), child(node, 'FORM'));
        data.media[m.id] = m;
        byFile.set(file, m);
        report.photos = (report.photos || 0) + 1;
      }
      const l = { id: m.id };
      const extra = node.children.filter(c => c !== child(node, 'FILE') && c.tag !== 'FORM' && !(c.tag === 'TITL' && c.value === m.title))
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
      p.changed = changedAt(r);
      keepChange(r, p);
      for (const c of r.children) {
        switch (c.tag) {
          case 'NAME': {
            const nsfx = childVal(c, 'NSFX'), npfx = childVal(c, 'NPFX'), givn = childVal(c, 'GIVN').trim();
            let n = splitName(c.value, givn);
            // "Dr. John /Smith/" with NPFX Dr.: the title is on the NAME line as well, and isn't part of the given name
            const starts = (s, pre) => s === pre || s.startsWith(pre + ' '), title = npfx.trim().replace(/\//g, '-');
            if (title && starts(n.given, title) && !starts(givn, npfx.trim())) {
              n.given = n.given.slice(title.length).trim();
              if (!n.given && givn) n = splitName(c.value.trim().slice(title.length), givn); // "Dr. /Lam/ Mei-ling"
            }
            const typeNode = child(c, 'TYPE'), type = (typeNode ? typeNode.value : '').trim().toLowerCase();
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
            // A kind of name the program has no word for (immigrant, maiden...) is kept, the way GEDCOM 7 writes it
            if (type && type !== (nameType === 'birth' ? 'birth' : nameType)) {
              const std = ['aka', 'birth', 'immigrant', 'maiden', 'married', 'professional', 'other'].includes(type);
              rec.extra = ['0 TYPE ' + (std ? type.toUpperCase() : 'OTHER'), ...(std ? [] : ['1 PHRASE ' + typeNode.value.trim()]), ...typeNode.children.flatMap(x => nodeToLines(x, 2))];
            }
            // "van der" and "Berg", for as long as the surname is unchanged (see nameLines in gedcom7.js)
            // and so are a fuller given name ("Thomas E." with GIVN Thomas Edward) and a suffix written another way
            const flat = (s) => s.trim().replace(/\//g, '-'), pieces = (of, tags) => { const nodes = tags.flatMap(tag => c.children.filter(s => s.tag === tag && s.value.trim())); return nodes.length ? [{ of, text: rec[of].trim(), extra: nodes.flatMap(s => nodeToLines(s, 2)) }] : []; };
            const split = [...(givn && flat(givn) !== flat(rec.given) ? pieces('given', ['GIVN']) : []),
              ...(childVal(c, 'SPFX').trim() || (childVal(c, 'SURN').trim() && flat(childVal(c, 'SURN')) !== flat(rec.surname)) ? pieces('surname', ['SPFX', 'SURN']) : []),
              ...(nsfx.trim() && flat(nsfx) !== flat(rec.suffix) ? pieces('suffix', ['NSFX']) : [])];
            if (split.length) rec.pieces = split;
            p.names.push(rec);
            // Every nickname, from any of the names, is kept as one of the person's nicknames
            for (const s of c.children) if (s.tag === 'NICK' && s.value.trim() && !p.nicks.includes(s.value.trim())) p.nicks.push(s.value.trim());
            const cited = cite(c, rec);
            for (const s of c.children) {
              if (cited.has(s)) continue;
              if (s.tag === '_AKA' || s.tag === '_MARNM') {
                const other = Object.assign({ type: s.tag === '_AKA' ? 'aka' : 'married' }, splitName(s.value), { prefix: childVal(s, 'NPFX') }), used = cite(s, other);
                // (a name has no date of its own in GEDCOM, so that becomes a note on it)
                const more = s.children.filter(x => !used.has(x) && x.tag !== 'NPFX').map(x => (x.tag === 'DATE' ? Object.assign({}, x, { tag: 'NOTE', value: 'Date: ' + x.value }) : x));
                if (more.length) other.extra = more.flatMap(x => nodeToLines(x, 3));
                p.names.push(other);
              } else if (s.tag === 'FONE' || s.tag === 'ROMN') {
                const fr = Object.assign({ type: s.tag === 'FONE' ? 'phonetic' : 'romanized' }, splitName(s.value, childVal(s, 'GIVN')), { prefix: '' });
                if (/^SURNAME_FIRST$/i.test(childVal(s, '_NAMEORDER'))) fr.surnameFirst = true;
                const used = cite(s, fr), more = s.children.filter(x => !used.has(x) && !['GIVN', 'SURN', '_NAMEORDER'].includes(x.tag));
                if (more.length) fr.extra = more.flatMap(x => nodeToLines(x, 3));
                p.names.push(fr);
              }
              else if (!['NSFX', 'NPFX', 'NICK', 'TYPE', 'GIVN', 'SPFX', 'SURN', '_NAMEORDER'].includes(s.tag)) {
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
          case 'FAMS':
            if (fMap.has(c.value) && c.children.length) p.famLinks = (p.famLinks || []).concat({ fam: fMap.get(c.value), extra: under(c) });
            if (fMap.has(c.value)) p.fams.push(fMap.get(c.value)); else report.warnings.push(`${id}: spouse family ${c.value} not found`); break;
          case 'FAMC': {
            if (!fMap.has(c.value)) { report.warnings.push(`${id}: parent family ${c.value} not found`); break; }
            const fc = { fam: fMap.get(c.value) };
            const pedi = pediWord(childVal(c, 'PEDI'));
            if (pedi && !/^(birth|natural|biological)$/.test(pedi)) fc.pedi = pedi;
            if (/^y/i.test(childVal(c, '_PRIMARY'))) fc.primary = true;
            const more = c.children.filter(x => !['PEDI', '_PRIMARY'].includes(x.tag)); // notes on it, and whether it is proven
            if (more.length) fc.extra = more.flatMap(x => nodeToLines(x, 2));
            p.famc.push(fc);
            break;
          }
          case 'NOTE': {
            const t = noteText(c, notesByXref);
            if (t) { p.notes.push(t); report.notes++; }
            moreOnNotes(id, t, [c]);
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
            else if (notDead(c)) p.living = true;
            else if (EVENT_TAGS.has(c.tag)) { const ev = readEvent(c, notesByXref, cite); addEvent(p, ev); moreOnNotes(id, ev.note, notesOn(c)); }
            else p.extra.push(...nodeToLines(c, 1));
        }
      }
      if (!p.names.length) p.names = M.blankPerson(id).names;
      if (!p.uid) p.uid = M.newUid();
      p.media = primFirst(p.media);
      data.people[id] = p;
      report.people++;
    }

    const others = []; // third partners: see morePartners
    let mixed = 0; // children who aren't related to both parents in the same way
    for (const r of roots) {
      if (r.tag !== 'FAM') continue;
      const id = fMap.get(r.xref);
      const f = M.blankFamily(id);
      f.changed = changedAt(r);
      keepChange(r, f);
      const member = (c, pid, used) => { const more = c.children.filter(x => !(used || []).includes(x.tag)); if (more.length) f.members = (f.members || []).concat({ id: pid, extra: more.flatMap(x => nodeToLines(x, 2)) }); };
      for (const c of r.children) {
        switch (c.tag) {
          // Some programs write a same-sex couple as two HUSB (or two WIFE) lines: use the other slot
          case 'HUSB': case 'WIFE': {
            const pid = pMap.get(c.value) || null;
            if (!pid) { if (c.value.trim()) report.warnings.push(`${id}: partner ${c.value} not found`); break; }
            const want = c.tag === 'HUSB' ? 'husband' : 'wife', other = want === 'husband' ? 'wife' : 'husband';
            if (!f[want]) f[want] = pid;
            else if (!f[other] && f[want] !== pid) f[other] = pid;
            else if (f[want] !== pid && f[other] !== pid) others.push({ family: id, tag: c.tag, id: pid });
            member(c, pid);
            break;
          }
          case 'CHIL': {
            const cid = pMap.get(c.value);
            if (!cid) { if (c.value.trim()) report.warnings.push(`${id}: child ${c.value} not found`); break; }
            if (!f.children.includes(cid)) f.children.push(cid);
            // Some programs put the relationship on the CHIL line instead of FAMC, and it can be different for each parent
            const byBirth = (v) => /^(birth|natural|biological)?$/.test(v), [fa, mo] = ['_FREL', '_MREL'].map(tag => pediWord(childVal(c, tag)));
            const rel = fa === mo || !fa || !mo ? fa || mo : byBirth(fa) && byBirth(mo) ? '' : `Father: ${byBirth(fa) ? 'birth' : fa}, mother: ${byBirth(mo) ? 'birth' : mo}`;
            if (rel.startsWith('Father: ')) mixed++;
            if (!byBirth(rel)) f._rel = Object.assign(f._rel || {}, { [cid]: rel });
            member(c, cid, ['_FREL', '_MREL']);
            break;
          }
          case 'NOTE': { const t = noteText(c, notesByXref); if (t) { f.notes.push(t); report.notes++; } moreOnNotes(id, t, [c]); cite(c, f); break; }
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
            else if (EVENT_TAGS.has(c.tag)) { const ev = readEvent(c, notesByXref, cite); addEvent(f, ev); moreOnNotes(id, ev.note, notesOn(c)); }
            else f.extra.push(...nodeToLines(c, 1));
        }
      }
      if (!f.uid) f.uid = M.newUid();
      M.liftNotMarried(f);
      data.families[id] = f;
      report.families++;
    }

    morePartners(data, others, report);
    if (mixed) report.lost.push(`${mixed} ${mixed === 1 ? 'child is' : 'children are'} related to each parent in a different way. This is shown as, for example, "Father: birth, mother: step".`);
    linkBothWays(data, report);
    for (const f of Object.values(data.families)) {
      for (const [cid, rel] of Object.entries(f._rel || {})) { const fc = data.people[cid].famc.find(x => x.fam === f.id); if (!fc.pedi) fc.pedi = rel; }
      delete f._rel;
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
    for (const r of sharedNotes.unused) r.tag = 'SNOTE'; // what GEDCOM 7 calls a note record. The others are where they were used
    const otherTop = roots.filter(r => !['HEAD', 'TRLR', 'INDI', 'FAM', 'NOTE'].includes(r.tag) && !(r.tag === 'SNOTE' && !sharedNotes.unused.includes(r)) && !(['OBJE', 'SOUR', 'REPO'].includes(r.tag) && r.xref));
    if (otherTop.length) {
      data.meta.gedcomExtra = otherTop.flatMap(r => nodeToLines(r, 0));
      for (const r of otherTop) skip(r.tag + ' record (kept)');
    }

    // The file's copyright, note, submitter and language, and the order its places are written in
    const keptHead = head ? head.children.filter(c => ['COPR', 'NOTE', 'SUBM', 'LANG'].includes(c.tag) || (c.tag === 'PLAC' && c.children.length)) : [];
    if (keptHead.length) data.meta.headExtra = keptHead.flatMap(c => nodeToLines(c, 1));
    fixLinks(data, [pMap, fMap, mMap, sMap, rMap]);
    M.keepUnused(data);

    // Home person: the first individual (normally the file's owner, I1)
    const ids = Object.keys(data.people).sort((a, b) => M.idNum(a) - M.idNum(b));
    data.meta.homePerson = opts.homePerson && data.people[opts.homePerson] ? opts.homePerson : (ids[0] || null);
    return { data, report };
  }

  const api = { linkBothWays, linksText, morePartners, pediWord, notDead, CUT_SHORT, readCitation, readSource, readRepository, fixLinks, inlineSharedNotes, numberRecords, numberedText, reserveIds, writtenOut, leaveOut, importGedcom, parseLines, splitName, nodeToLines, child, childVal, idFromXref, chanToIso, changedAt, EVENT_TAGS, SKIP_TAGS };
  if (isNode) module.exports = api;
  else { root.FT = root.FT || {}; root.FT.Gedcom = Object.assign(root.FT.Gedcom || {}, api); }
})(typeof window !== 'undefined' ? window : globalThis);
