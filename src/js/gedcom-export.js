/* gedcom-export.js — write the tree as GEDCOM 5.5.1 (UTF-8).
 * Written so Ancestral Quest re-imports it cleanly (see the AQ round-trip notes):
 *  - name suffix goes on the NAME line ("William /Carver/ III"), because AQ drops NSFX on import
 *  - dual dates are written "21 MAR 1692/93"
 *  - with several marriages in one family, the main (first) marriage is written last, because AQ keeps only the last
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
    const hasDetail = ev.date || ev.place || ev.note || (ev.extra && ev.extra.length);
    let value = ev.value || '';
    // AQ writes "1 DIV Y" but a bare "1 MARR" / "1 DEAT" when there are no details
    if (!value && !hasDetail && ev.type === 'DIV') value = 'Y';
    out.push(...textLines(1, ev.type, value));
    if (ev.kind && (ev.type === 'EVEN' || ev.type === 'FACT')) out.push(`2 TYPE ${ev.kind}`);
    if (ev.date) out.push(`2 DATE ${Dates.normalize(ev.date)}`);
    if (ev.place) out.push(...textLines(2, 'PLAC', ev.place));
    if (ev.note) out.push(...textLines(2, 'NOTE', ev.note));
    out.push(...relevel(ev.extra, 0, 2));
    return out;
  }

  function nameValue(n) {
    const given = (n.given || '').trim(), surname = (n.surname || '').trim(), suffix = (n.suffix || '').trim();
    let v = `${given ? given + ' ' : ''}/${surname}/`;
    if (suffix) v += ' ' + suffix;
    return v;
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

    for (const p of tree.people()) {
      if (skip.has(p.id)) continue;
      out.push(`0 ${xi(p.id)} INDI`);
      const names = p.names.length ? p.names : [{ type: 'birth', given: '', surname: '' }];
      const main = names.find(n => n.type === 'birth') || names[0];
      // Main name with nickname, AKAs and married names as AQ writes them
      out.push(`1 NAME ${nameValue(main)}`);
      if (main.prefix) out.push(`2 NPFX ${main.prefix}`);
      if (p.nick) out.push(`2 NICK ${p.nick}`);
      for (const n of names) {
        if (n === main) continue;
        if (opts.aqCompat) out.push(`2 ${n.type === 'married' ? '_MARNM' : '_AKA'} ${[n.given, n.surname, n.suffix].filter(Boolean).join(' ')}`);
      }
      out.push(...relevel(main.extra, 0, 2));
      if (!opts.aqCompat) {
        for (const n of names) {
          if (n === main) continue;
          out.push(`1 NAME ${nameValue(n)}`);
          out.push(`2 TYPE ${n.type === 'married' ? 'married' : 'aka'}`);
        }
      }
      if (p.title) out.push(`1 TITL ${p.title}`);
      if (p.sex === 'M' || p.sex === 'F') out.push(`1 SEX ${p.sex}`);
      for (const ev of p.events) out.push(...eventLines(ev));
      if (p.uid) out.push(`1 _UID ${p.uid}`);
      for (const fid of p.fams) if (d.families[fid]) out.push(`1 FAMS ${xi(fid)}`);
      for (const fc of p.famc) {
        if (!d.families[fc.fam]) continue;
        out.push(`1 FAMC ${xi(fc.fam)}`);
        if (fc.primary) out.push('2 _PRIMARY Y');
        if (fc.pedi && fc.pedi !== 'birth') out.push(`2 PEDI ${fc.pedi}`);
      }
      for (const n of p.notes) out.push(...textLines(1, 'NOTE', n));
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
      for (const n of f.notes) out.push(...textLines(1, 'NOTE', n));
      out.push(...relevel(f.extra, 0, 1));
      out.push(...chanLines(f.changed));
    }

    if (d.meta.gedcomExtra) out.push(...d.meta.gedcomExtra);
    out.push('0 TRLR');
    return out.join('\r\n') + '\r\n';
  }

  const api = { exportGedcom };
  if (isNode) module.exports = api;
  else { root.FT = root.FT || {}; root.FT.Gedcom = Object.assign(root.FT.Gedcom || {}, api); }
})(typeof window !== 'undefined' ? window : globalThis);
