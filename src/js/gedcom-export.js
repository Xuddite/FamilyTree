/* gedcom-export.js — write the tree as GEDCOM 5.5.1 (UTF-8).
 * Written so Ancestral Quest re-imports it cleanly (see the AQ round-trip notes):
 *  - name suffix goes on the NAME line ("William /Carver/ III"), because AQ drops NSFX on import
 *  - a surname-first name keeps the usual "Mei-ling /Lam/" NAME line for AQ, marked with "2 _NAMEORDER SURNAME_FIRST";
 *    without aqCompat it is written the standard GEDCOM way, "/Lam/ Mei-ling" with GIVN and SURN
 *  - dual dates are written "11 FEB 1680/81"
 *  - with several marriages in one family, the main (first) marriage is written last, because AQ keeps only the last
 *  - photos are written inline under the person (FORM, FILE with a full Windows path, TITL, _PRIM Y for the main one);
 *    without aqCompat they are OBJE records. opts.baseDir turns "media/x.jpg" into a full path.
 */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const M = isNode ? require('./model.js') : root.FT;
  const Dates = isNode ? require('./dates.js') : root.FT.Dates;

  const MAX = 200; // split long values with CONC well under GEDCOM's 255-character limit

  /** GEDCOM doubles an "@" that starts a value, so it isn't taken for a link to a record */
  const escAt = (s) => (s.startsWith('@') ? '@' + s : s);

  function textLines(level, tag, text, xref) {
    const out = [];
    const paras = String(text == null ? '' : text).split(/\r\n|\r|\n/);
    paras.forEach((para, i) => {
      let first = true;
      let rest = para;
      do {
        let chunk = rest.slice(0, MAX);
        // don't split just before or after a space (some readers trim CONC values)
        if (rest.length > MAX) {
          while (chunk.length > 1 && (chunk.endsWith(' ') || rest[chunk.length] === ' ')) chunk = chunk.slice(0, -1);
        }
        rest = rest.slice(chunk.length);
        let line;
        if (i === 0 && first) line = `${level} ${xref ? xref + ' ' : ''}${tag}${chunk !== '' ? ' ' + escAt(chunk) : ''}`;
        else if (first) line = `${level + 1} CONT${chunk !== '' ? ' ' + escAt(chunk) : ''}`;
        else line = `${level + 1} CONC ${escAt(chunk)}`;
        out.push(line);
        first = false;
      } while (rest.length > 0);
    });
    return out;
  }

  /** Re-level stored raw lines (they were saved relative to level 0/1/2 depending on where they came from). */
  function relevel(lines, fromLevel, toLevel) {
    return (lines || []).map(l => {
      const m = /^(\d+) ((?:@[^@ ]+@ )?\S+)(?: (.*))?$/s.exec(l);
      if (!m) return null;
      const v = m[3] || '';
      return `${parseInt(m[1], 10) - fromLevel + toLevel} ${m[2]}${v ? ' ' + (/^@[^@ ]+@$/.test(v) ? v : escAt(v)) : ''}`;
    }).filter(Boolean);
  }

  function gedDateFromIso(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/.exec(iso || '');
    if (!m) return null;
    return { date: `${parseInt(m[3], 10)} ${Dates.MONTHS[parseInt(m[2], 10) - 1]} ${m[1]}`, time: `${m[4]}:${m[5]}:${m[6]}` };
  }

  // Attributes: what they are about goes on the line itself. Other events say it with a TYPE line.
  const ATTRS = new Set(['CAST', 'EDUC', 'IDNO', 'NATI', 'NCHI', 'NMR', 'OCCU', 'PROP', 'RELI', 'RESI', 'SSN', 'TITL', 'EVEN', 'FACT']);

  function eventLines(ev, aqCompat) {
    const out = [];
    const hasDetail = ev.date || ev.place || ev.cause || ev.note || (ev.extra && ev.extra.length);
    let value = ev.value || '';
    // AQ writes "1 DIV Y" but a bare "1 MARR" / "1 DEAT" when there are no details
    if (!value && !hasDetail && ev.type === 'DIV') value = 'Y';
    const asType = !aqCompat && ev.value && ev.value !== 'Y' && !ATTRS.has(ev.type);
    out.push(...textLines(1, ev.type, asType ? '' : value));
    if (asType) out.push(...textLines(2, 'TYPE', ev.value));
    if (ev.kind && (ev.type === 'EVEN' || ev.type === 'FACT')) out.push(...textLines(2, 'TYPE', ev.kind));
    // Ancestral Quest doesn't know "INT date (wording)": it gets the wording as a note
    if (ev.date) out.push(`2 DATE ${Dates.to551(ev.date, aqCompat ? '' : ev.datePhrase)}`, ...relevel(ev.dateExtra, 0, 3));
    if (ev.place) out.push(...textLines(2, 'PLAC', ev.place), ...relevel(ev.placeExtra, 0, 3));
    if (ev.cause) out.push(...textLines(2, 'CAUS', ev.cause));
    const note = [aqCompat && ev.datePhrase ? 'Date: ' + ev.datePhrase : '', ev.note].filter(Boolean).join('\n');
    if (note) out.push(...textLines(2, 'NOTE', note));
    out.push(...relevel(ev.extra, 0, 2));
    return out;
  }

  function nameValue(n, aqCompat) {
    // "/" only marks the surname here, so one inside a name is written "-" (GIVN and SURN keep it: see nameOrderLines)
    const [given, surname, suffix] = [n.given, n.surname, n.suffix].map(x => (x || '').trim().replace(/\//g, '-'));
    let v = n.surnameFirst && !aqCompat ? `/${surname}/${given ? ' ' + given : ''}` : `${given ? given + ' ' : ''}/${surname}/`;
    if (suffix) v += ' ' + suffix;
    return v;
  }
  /** Lines under a NAME that say which way round it goes */
  function nameOrderLines(n, aqCompat, lvl) {
    const slash = /\//.test((n.given || '') + (n.surname || '') + (n.suffix || ''));
    if (n.surnameFirst && aqCompat && !slash) return [`${lvl} _NAMEORDER SURNAME_FIRST`];
    if (!n.surnameFirst && !slash) return [];
    const sfx = (n.suffix || '').trim();
    return [n.surnameFirst && aqCompat ? `${lvl} _NAMEORDER SURNAME_FIRST` : null, n.given ? `${lvl} GIVN ${n.given.trim()}` : null, n.surname ? `${lvl} SURN ${n.surname.trim()}` : null, sfx.includes('/') ? `${lvl} NSFX ${sfx}` : null].filter(Boolean);
  }

  function chanLines(iso) {
    const g = gedDateFromIso(iso);
    return g ? ['1 CHAN', `2 DATE ${g.date}`, `3 TIME ${g.time}`] : [];
  }

  /** Take out kept lines (an association, say) that point at people who were left out, with everything under them. */
  function dropLinksTo(lines, ids) {
    let under = Infinity;
    return lines.filter(l => {
      const m = /^(\d+) \S+(?: @([^@ ]+)@)?/.exec(l);
      if (+m[1] > under) return false;
      under = m[2] && /^\d+ [^@\s]+ @[^@ ]+@$/.test(l) && ids.has(m[2]) ? +m[1] : Infinity;
      return under === Infinity;
    });
  }

  /**
   * opts.excludePrivate: leave out people marked private
   * opts.aqCompat (default true): Ancestral Quest friendly output
   */
  function exportGedcom(tree, opts) {
    opts = Object.assign({ aqCompat: true, excludePrivate: false, filename: 'export.ged' }, opts || {});
    const d = tree.data;
    const skip = new Set(opts.excludePrivate ? Object.values(d.people).filter(p => p.private).map(p => p.id) : []);
    const xi = (id) => `@${id}@`;
    const now = new Date();
    const out = [
      '0 HEAD',
      '1 SOUR FamilyTree',
      '2 NAME FamilyTree',
      '2 VERS 1.0',
      `1 DATE ${now.getDate()} ${Dates.MONTHS[now.getMonth()]} ${now.getFullYear()}`,
      `2 TIME ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`,
      `1 FILE ${opts.filename}`,
      '1 GEDC', '2 VERS 5.5.1', '2 FORM LINEAGE-LINKED',
      '1 CHAR UTF-8',
    ];
    if (!opts.aqCompat) out.push(...relevel((d.meta.headExtra || []), 0, 1).filter((l, i, all) => { let j = i; while (!/^1 /.test(all[j])) j--; return /^1 (COPR|NOTE|SUBM)\b/.test(all[j]); }));

    const usedMedia = new Set();
    /** A person's or family's photos: inline for Ancestral Quest, else pointers to OBJE records */
    function photoLinks(owner, isPerson) {
      const res = [];
      (owner.media || []).filter(l => d.media[l.id]).forEach((l, i) => {
        const m = d.media[l.id];
        usedMedia.add(l.id);
        if (!opts.aqCompat) { res.push(`1 OBJE ${xi(l.id)}`, ...relevel(l.extra, 0, 2)); return; }
        res.push('1 OBJE', `2 FORM ${M.MediaFiles.ext551(m.form, m.file)}`);
        res.push(...textLines(2, 'FILE', M.MediaFiles.toPath(m.file, opts.baseDir)));
        if (m.title && !(l.extra || []).some(x => /^0 TITL\b/.test(x))) res.push(...textLines(2, 'TITL', m.title));
        if (l.extra && l.extra.length) res.push(...relevel(l.extra, 0, 2));
        else res.push('2 _SCBK Y', `2 _PRIM ${isPerson && i === 0 ? 'Y' : 'N'}`, '2 _TYPE PHOTO');
      });
      return res;
    }

    for (const p of tree.people()) {
      if (skip.has(p.id)) continue;
      out.push(`0 ${xi(p.id)} INDI`);
      const names = p.names.length ? p.names : [{ type: 'birth', given: '', surname: '' }];
      const main = names.find(n => n.type === 'birth') || names[0];
      // Main name with nickname, AKAs and married names as AQ writes them
      out.push(`1 NAME ${nameValue(main, opts.aqCompat)}`);
      out.push(...nameOrderLines(main, opts.aqCompat, 2));
      if (main.prefix) out.push(`2 NPFX ${main.prefix}`);
      for (const k of p.nicks || []) out.push(...textLines(2, 'NICK', k));
      const sounds = names.filter(n => n !== main && (n.type === 'phonetic' || n.type === 'romanized'));
      const plain = (n) => n.surnameFirst ? M.formatName(Object.assign({}, n, { prefix: '' })) : [n.given, n.surname, n.suffix].filter(Boolean).join(' ');
      // Other names, in their own order. Phonetic and romanized forms always go under the main name;
      // AQ writes them, and its AKA and married names, as plain text ("2 FONE Lam Mei-ling")
      for (const n of names) {
        if (n === main) continue;
        if (sounds.includes(n)) {
          out.push(`2 ${n.type === 'phonetic' ? 'FONE' : 'ROMN'} ${opts.aqCompat ? plain(n) : nameValue(n, false)}`);
          if (!opts.aqCompat) out.push(...nameOrderLines(n, false, 3));
          out.push(...relevel(n.extra, 0, 3));
        } else if (opts.aqCompat) out.push(`2 ${n.type === 'married' ? '_MARNM' : '_AKA'} ${plain(n)}`);
      }
      out.push(...relevel(main.extra, 0, 2));
      if (!opts.aqCompat) {
        for (const n of names) {
          if (n === main || sounds.includes(n)) continue;
          out.push(`1 NAME ${nameValue(n, false)}`);
          out.push(`2 TYPE ${n.type === 'married' ? 'married' : 'aka'}`);
          out.push(...nameOrderLines(n, false, 2));
          if (n.prefix) out.push(`2 NPFX ${n.prefix}`);
          out.push(...relevel((n.extra || []).filter((l, i, all) => !/^0 TYPE\b/.test(l)), 0, 2));
        }
        if (p.private) out.push('1 RESN confidential');
        for (const x of p.tags || []) out.push(...textLines(1, '_TAG', x));
      }
      if (p.title) out.push(...textLines(1, 'TITL', p.title));
      if (p.sex === 'M' || p.sex === 'F' || (p.sex === 'X' && !opts.aqCompat)) out.push(`1 SEX ${p.sex}`);
      for (const ev of p.events) out.push(...eventLines(ev, opts.aqCompat));
      if (p.description) out.push(...textLines(1, 'DSCR', p.description));
      if (p.neverMarried) out.push('1 _STAT Never Married');
      if (p.refn) out.push(`1 REFN ${p.refn}`);
      if (p.fsid) out.push(`1 _FSFTID ${p.fsid}`);
      if (p.uid) out.push(`1 _UID ${p.uid}`);
      for (const fid of p.fams) if (d.families[fid]) out.push(`1 FAMS ${xi(fid)}`);
      for (const fc of p.famc) {
        if (!d.families[fc.fam]) continue;
        out.push(`1 FAMC ${xi(fc.fam)}`);
        if (fc.primary) out.push('2 _PRIMARY Y');
        if (fc.pedi && fc.pedi !== 'birth') out.push(`2 PEDI ${fc.pedi}`);
      }
      for (const n of p.notes) out.push(...textLines(1, 'NOTE', n));
      out.push(...photoLinks(p, true));
      out.push(...relevel(p.extra, 0, 1));
      out.push(...chanLines(p.changed));
    }

    for (const f of tree.familyIds().map(id => M.sharedFamily(d.families[id], skip))) {
      const husband = f.husband && !skip.has(f.husband) ? f.husband : null;
      const wife = f.wife && !skip.has(f.wife) ? f.wife : null;
      const kids = f.children.filter(c => !skip.has(c) && d.people[c]);
      if (!husband && !wife && !kids.length) continue;
      out.push(`0 ${xi(f.id)} FAM`);
      if (husband) out.push(`1 HUSB ${xi(husband)}`);
      if (wife) out.push(`1 WIFE ${xi(wife)}`);
      if (f.uid) out.push(`1 _UID ${f.uid}`);
      for (const c of kids) out.push(`1 CHIL ${xi(c)}`);
      let events = f.events.slice();
      if (opts.aqCompat) {
        const marrs = events.filter(e => e.type === 'MARR');
        if (marrs.length > 1) {
          // AQ keeps only the last MARR: put the main (first) one last
          events = events.filter(e => e.type !== 'MARR').concat(marrs.slice(1), [marrs[0]]);
        }
      }
      for (const ev of events) out.push(...eventLines(ev, opts.aqCompat));
      // A couple who didn't marry: AQ shows it as a marriage dated NOT MARRIED; otherwise the common _STAT tag
      if (f.notMarried) out.push(...(opts.aqCompat ? ['1 MARR', '2 DATE NOT MARRIED'] : ['1 _STAT NOT MARRIED']));
      for (const n of f.notes) out.push(...textLines(1, 'NOTE', n));
      out.push(...photoLinks(f, false));
      out.push(...relevel(f.extra, 0, 1));
      out.push(...chanLines(f.changed));
    }

    if (!opts.aqCompat) {
      for (const id of Object.keys(d.media || {}).sort((a, b) => M.idNum(a) - M.idNum(b))) {
        const m = d.media[id];
        if (!usedMedia.has(id)) continue;
        out.push(`0 ${xi(id)} OBJE`);
        out.push(...textLines(1, 'FILE', M.MediaFiles.toPath(m.file, opts.baseDir)));
        out.push(`2 FORM ${M.MediaFiles.ext551(m.form, m.file)}`);
        if (m.title) out.push(...textLines(2, 'TITL', m.title));
        out.push(...relevel(m.extra, 0, 1));
      }
    }
    if (d.meta.gedcomExtra) out.push(...relevel(d.meta.gedcomExtra, 0, 0));
    out.push('0 TRLR');
    return (skip.size ? dropLinksTo(out, skip) : out).join('\r\n') + '\r\n';
  }

  const api = { exportGedcom };
  if (isNode) module.exports = api;
  else { root.FT = root.FT || {}; root.FT.Gedcom = Object.assign(root.FT.Gedcom || {}, api); }
})(typeof window !== 'undefined' ? window : globalThis);
