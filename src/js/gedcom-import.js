/* gedcom-import.js — read a GEDCOM file (as written by Ancestral Quest, PAF and most other
 * genealogy programs) into the .ftree data shape.
 * Photo links (OBJE) are skipped on purpose. Unknown lines are kept in `extra`
 * so they are written back out on export.
 */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const M = isNode ? require('./model.js') : root.FT;
  const Dates = isNode ? require('./dates.js') : root.FT.Dates;

  const EVENT_TAGS = new Set(['BIRT', 'CHR', 'BAPM', 'DEAT', 'BURI', 'CREM', 'ADOP', 'CONF', 'EMIG', 'IMMI',
    'NATU', 'CENS', 'PROB', 'WILL', 'GRAD', 'RETI', 'EVEN', 'RESI', 'OCCU', 'EDUC', 'RELI', 'MILI', 'FACT',
    'MARR', 'DIV', 'ENGA', 'MARB', 'MARL', 'ANUL', 'SEP', 'DIVF', 'CHRA', 'BARM', 'BASM', 'BLES', 'FCOM', 'ORDN']);
  const SKIP_TAGS = new Set(['OBJE']); // photos/multimedia: not carried over

  /** Split text into a tree of {level, xref, tag, value, children}. Joins CONC/CONT. */
  function parseLines(text) {
    text = text.replace(/^﻿/, '');
    const lines = text.split(/\r\n|\r|\n/);
    const roots = [];
    const stack = [];
    let lineNo = 0;
    for (const line of lines) {
      lineNo++;
      if (!line.trim()) continue;
      const m = /^\s*(\d+)\s+(?:(@[^@]+@)\s+)?(\S+)(?: (.*))?$/.exec(line);
      if (!m) throw new Error(`Line ${lineNo} is not valid GEDCOM: ${line.slice(0, 60)}`);
      const level = parseInt(m[1], 10);
      const node = { level, xref: m[2] || null, tag: m[3].toUpperCase(), value: m[4] != null ? m[4] : '', children: [], line: lineNo };
      if (node.tag === 'CONC' || node.tag === 'CONT') {
        const parent = stack[level - 1];
        if (parent) { parent.value += (node.tag === 'CONT' ? '\n' : '') + node.value; continue; }
      }
      while (stack.length > level) stack.pop();
      if (level === 0) roots.push(node);
      else if (stack[level - 1]) stack[level - 1].children.push(node);
      else throw new Error(`Line ${lineNo} has level ${level} with no parent`);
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

  function child(node, tag) { return node.children.find(c => c.tag === tag) || null; }
  function childVal(node, tag) { const c = child(node, tag); return c ? c.value : ''; }

  /** "Thomas Edward /Hartley/ Jr" -> {given, surname, suffix} */
  function splitName(v) {
    const m = /^(.*?)\/(.*?)\/(.*)$/.exec(v || '');
    if (!m) return { given: (v || '').trim(), surname: '', suffix: '' };
    return { given: m[1].trim(), surname: m[2].trim(), suffix: m[3].trim() };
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
    const date = childVal(node, 'DATE');
    if (date) ev.date = Dates.normalize(date);
    const plac = childVal(node, 'PLAC');
    if (plac) ev.place = plac.trim();
    if (node.value && node.value !== 'Y') ev.value = node.value;
    if (node.tag === 'EVEN' || node.tag === 'FACT') { const t = childVal(node, 'TYPE'); if (t) ev.kind = t; }
    const notes = node.children.filter(c => c.tag === 'NOTE').map(n => noteText(n, notesByXref)).filter(Boolean);
    if (notes.length) ev.note = notes.join('\n');
    const extra = node.children.filter(c => !['DATE', 'PLAC', 'TYPE', 'NOTE'].includes(c.tag) && !SKIP_TAGS.has(c.tag));
    if (extra.length) ev.extra = extra.flatMap(c => nodeToLines(c, node.level + 1));
    return ev;
  }

  function noteText(n, notesByXref) {
    const m = /^@[^@]+@$/.exec(n.value.trim());
    if (m) return notesByXref.get(n.value.trim()) || '';
    return n.value;
  }

  /**
   * Import GEDCOM text. Returns { data, report } where data is .ftree data
   * and report lists counts and anything that was skipped.
   */
  function importGedcom(text, opts) {
    opts = opts || {};
    const roots = parseLines(text);
    const data = M.Tree.emptyData(opts.title || 'Family Tree');
    const report = { people: 0, families: 0, notes: 0, skipped: {}, warnings: [], source: '' };
    const skip = (tag) => { report.skipped[tag] = (report.skipped[tag] || 0) + 1; };

    const head = roots.find(r => r.tag === 'HEAD');
    if (head) report.source = childVal(child(head, 'SOUR') || { children: [] }, 'NAME') || childVal(head, 'SOUR');

    const notesByXref = new Map();
    for (const r of roots) if (r.tag === 'NOTE' && r.xref) notesByXref.set(r.xref, r.value);

    const pMap = new Map(), fMap = new Map();
    const pUsed = new Set(), fUsed = new Set();
    // Assign IDs first so references can be resolved in any order
    for (const r of roots) {
      if (r.tag === 'INDI' && r.xref) idFromXref(r.xref, 'I', pMap, pUsed);
      if (r.tag === 'FAM' && r.xref) idFromXref(r.xref, 'F', fMap, fUsed);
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
            const n = splitName(c.value);
            const nsfx = childVal(c, 'NSFX'), npfx = childVal(c, 'NPFX');
            const type = (childVal(c, 'TYPE') || '').toLowerCase();
            const nameType = p.names.length === 0 ? 'birth' : (type === 'married' ? 'married' : 'aka');
            const rec = { type: nameType, given: n.given, surname: n.surname, prefix: npfx || '', suffix: n.suffix || nsfx || '' };
            if (!n.given && childVal(c, 'GIVN')) rec.given = childVal(c, 'GIVN');
            if (!n.surname && childVal(c, 'SURN') && !/\//.test(c.value)) rec.surname = childVal(c, 'SURN');
            p.names.push(rec);
            const nick = childVal(c, 'NICK');
            if (nick && !p.nick) p.nick = nick;
            for (const s of c.children) {
              if (s.tag === '_AKA') p.names.push(Object.assign({ type: 'aka' }, splitName(s.value), { prefix: '' }));
              else if (s.tag === '_MARNM') p.names.push(Object.assign({ type: 'married' }, splitName(s.value), { prefix: '' }));
              else if (!['NSFX', 'NPFX', 'NICK', 'TYPE', 'GIVN', 'SURN'].includes(s.tag)) {
                rec.extra = (rec.extra || []).concat(nodeToLines(s, 2));
              }
            }
            break;
          }
          case 'SEX': p.sex = /^[MF]$/i.test(c.value) ? c.value.toUpperCase() : 'U'; break;
          case 'TITL':
            // AQ writes the name suffix twice (NSFX and TITL): only keep TITL if it's different
            if (!p.names.some(n => n.suffix === c.value)) p.title = c.value;
            break;
          case 'FAMS': if (fMap.has(c.value)) p.fams.push(fMap.get(c.value)); else report.warnings.push(`${id}: spouse family ${c.value} not found`); break;
          case 'FAMC': {
            if (!fMap.has(c.value)) { report.warnings.push(`${id}: parent family ${c.value} not found`); break; }
            const fc = { fam: fMap.get(c.value) };
            const pedi = childVal(c, 'PEDI').toLowerCase();
            if (pedi && pedi !== 'birth') fc.pedi = pedi;
            if (/^y/i.test(childVal(c, '_PRIMARY'))) fc.primary = true;
            p.famc.push(fc);
            break;
          }
          case 'NOTE': { const t = noteText(c, notesByXref); if (t) { p.notes.push(t); report.notes++; } break; }
          case '_UID': if (!p.uid) p.uid = c.value; else p.extra.push(...nodeToLines(c, 1)); break;
          case 'CHAN': break;
          default:
            if (SKIP_TAGS.has(c.tag)) skip(c.tag);
            else if (EVENT_TAGS.has(c.tag)) p.events.push(readEvent(c, notesByXref));
            else p.extra.push(...nodeToLines(c, 1));
        }
      }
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
          case 'CHAN': break;
          default:
            if (SKIP_TAGS.has(c.tag)) skip(c.tag);
            else if (EVENT_TAGS.has(c.tag)) f.events.push(readEvent(c, notesByXref));
            else f.extra.push(...nodeToLines(c, 1));
        }
      }
      if (!f.uid) f.uid = M.newUid();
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
    const otherTop = roots.filter(r => !['HEAD', 'TRLR', 'INDI', 'FAM', 'NOTE'].includes(r.tag));
    if (otherTop.length) {
      data.meta.gedcomExtra = otherTop.flatMap(r => nodeToLines(r, 0));
      for (const r of otherTop) skip(r.tag + ' record (kept)');
    }

    // Home person: the first individual (normally the file's owner, I1)
    const ids = Object.keys(data.people).sort((a, b) => M.idNum(a) - M.idNum(b));
    data.meta.homePerson = opts.homePerson && data.people[opts.homePerson] ? opts.homePerson : (ids[0] || null);
    return { data, report };
  }

  const api = { importGedcom, parseLines, splitName };
  if (isNode) module.exports = api;
  else { root.FT = root.FT || {}; root.FT.Gedcom = Object.assign(root.FT.Gedcom || {}, api); }
})(typeof window !== 'undefined' ? window : globalThis);
