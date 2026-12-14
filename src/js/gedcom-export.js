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

  function textLines(level, tag, text, xref) {
    const out = [];
    const paras = String(text == null ? '' : text).split('\n');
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
        if (i === 0 && first) line = `${level} ${xref ? xref + ' ' : ''}${tag}${chunk !== '' ? ' ' + chunk : ''}`;
        else if (first) line = `${level + 1} CONT${chunk !== '' ? ' ' + chunk : ''}`;
        else line = `${level + 1} CONC ${chunk}`;
        out.push(line);
        first = false;
      } while (rest.length > 0);
    });
    return out;
  }

  /** Re-level stored raw lines (they were saved relative to level 0/1/2 depending on where they came from). */
  function relevel(lines, fromLevel, toLevel) {
    return (lines || []).map(l => {
      const m = /^(\d+) (.*)$/.exec(l);
      if (!m) return null;
      return `${parseInt(m[1], 10) - fromLevel + toLevel} ${m[2]}`;
    }).filter(Boolean);
  }

  function gedDateFromIso(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/.exec(iso || '');
    if (!m) return null;
    return { date: `${parseInt(m[3], 10)} ${Dates.MONTHS[parseInt(m[2], 10) - 1]} ${m[1]}`, time: `${m[4]}:${m[5]}:${m[6]}` };
  }

  function eventLines(ev) {
    const out = [];
    const hasDetail = ev.date || ev.place || ev.cause || ev.note || (ev.extra && ev.extra.length);
    let value = ev.value || '';
    // AQ writes "1 DIV Y" but a bare "1 MARR" / "1 DEAT" when there are no details
    if (!value && !hasDetail && ev.type === 'DIV') value = 'Y';
    out.push(...textLines(1, ev.type, value));
    if (ev.kind && (ev.type === 'EVEN' || ev.type === 'FACT')) out.push(`2 TYPE ${ev.kind}`);
    if (ev.date) out.push(`2 DATE ${Dates.normalize(ev.date)}`);
    if (ev.place) out.push(...textLines(2, 'PLAC', ev.place));
    if (ev.cause) out.push(...textLines(2, 'CAUS', ev.cause));
    if (ev.note) out.push(...textLines(2, 'NOTE', ev.note));
    out.push(...relevel(ev.extra, 0, 2));
    return out;
  }

  function nameValue(n, aqCompat) {
    const given = (n.given || '').trim(), surname = (n.surname || '').trim(), suffix = (n.suffix || '').trim();
    let v = n.surnameFirst && !aqCompat ? `/${surname}/${given ? ' ' + given : ''}` : `${given ? given + ' ' : ''}/${surname}/`;
    if (suffix) v += ' ' + suffix;
    return v;
  }
  /** Lines under a NAME that say which way round it goes */
  function nameOrderLines(n, aqCompat, lvl) {
    if (!n.surnameFirst) return [];
    if (aqCompat) return [`${lvl} _NAMEORDER SURNAME_FIRST`];
    return [n.given ? `${lvl} GIVN ${n.given.trim()}` : null, n.surname ? `${lvl} SURN ${n.surname.trim()}` : null].filter(Boolean);
  }

  function chanLines(iso) {
    const g = gedDateFromIso(iso);
    return g ? ['1 CHAN', `2 DATE ${g.date}`, `3 TIME ${g.time}`] : [];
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
      for (const k of p.nicks || []) out.push(`2 NICK ${k}`);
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
        }
      }
      if (p.title) out.push(`1 TITL ${p.title}`);
      if (p.sex === 'M' || p.sex === 'F') out.push(`1 SEX ${p.sex}`);
      for (const ev of p.events) out.push(...eventLines(ev));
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

    for (const f of tree.familyIds().map(id => d.families[id])) {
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
      for (const ev of events) out.push(...eventLines(ev));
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
    if (d.meta.gedcomExtra) out.push(...d.meta.gedcomExtra);
    out.push('0 TRLR');
    return out.join('\r\n') + '\r\n';
  }

  const api = { exportGedcom };
  if (isNode) module.exports = api;
  else { root.FT = root.FT || {}; root.FT.Gedcom = Object.assign(root.FT.Gedcom || {}, api); }
})(typeof window !== 'undefined' ? window : globalThis);
