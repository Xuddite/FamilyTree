/* gedcom-export.js — write the tree as GEDCOM 5.5.1 (UTF-8).
 * With opts.simplified it is written so that older programs with an incomplete reader take it in cleanly:
 *  - name suffix goes on the NAME line ("William /Carver/ III"), because some drop NSFX
 *  - a surname-first name keeps the usual "Mei-ling /Lam/" NAME line, marked with "2 _NAMEORDER SURNAME_FIRST";
 *    without simplified it is written the standard GEDCOM way, "/Lam/ Mei-ling" with GIVN and SURN
 *  - dual dates are written "11 FEB 1680/81"
 *  - with several marriages in one family, the main (first) marriage is written last, because some keep only the last
 *  - photos are written inline under the person (FORM, FILE with a full Windows path, TITL, _PRIM Y for the main one);
 *    without simplified they are OBJE records. opts.baseDir turns "media/x.jpg" into a full path.
 */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const M = isNode ? require('./model.js') : root.FT;
  const Dates = isNode ? require('./dates.js') : root.FT.Dates;
  const G = isNode ? require('./gedcom-import.js') : root.FT.Gedcom;

  const MAX = 200; // split long values with CONC well under GEDCOM's 255-character limit

  /** GEDCOM doubles an "@" that starts a value, so it isn't taken for a link to a record. Two together are doubled too, or they
   * would be read as one. (Any other is left single: not every program turns "ann@@example.com" back.) */
  const escAt = (s) => s.replace(/@{2,}|^@/g, (x) => x + x);

  function textLines(level, tag, text, xref) {
    const out = [];
    const paras = String(text == null ? '' : text).split(/\r\n|[\r\n\x0B\x0C\x85]/);
    paras.forEach((para, i) => {
      let first = true;
      let rest = para;
      do {
        let chunk = rest.slice(0, MAX);
        // don't split just before or after a space (some readers trim CONC values)
        if (rest.length > MAX) {
          // or in the middle of an emoji, which is two characters here
          while (chunk.length > 1 && (chunk.endsWith(' ') || rest[chunk.length] === ' ' || /[\uD800-\uDBFF]$/.test(chunk))) chunk = chunk.slice(0, -1);
          if (/[\uD800-\uDBFF]$/.test(chunk)) chunk = rest.slice(0, 2);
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

  /** GEDCOM 5.5.1 has no way to say a time is UTC, so times are written as on this computer's clock */
  function gedDateFromIso(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/.exec(Dates.localTime(iso));
    if (!m) return null;
    return { date: `${parseInt(m[3], 10)} ${Dates.MONTHS[parseInt(m[2], 10) - 1]} ${m[1]}`, time: `${m[4]}:${m[5]}:${m[6]}` };
  }

  // Attributes: what they are about goes on the line itself. Other events say it with a TYPE line.
  const ATTRS = new Set(['CAST', 'EDUC', 'IDNO', 'NATI', 'NCHI', 'NMR', 'OCCU', 'PROP', 'RELI', 'RESI', 'SSN', 'TITL', 'EVEN', 'FACT']);

  /** The evidence given for a person, family, name or event. photos: writes the pictures of one (see photoLinks) */
  function citationLines(level, thing, photos) {
    return (thing.citations || []).flatMap(c => {
      const out = [`${level} SOUR @${c.source}@`];
      if (c.page) out.push(...textLines(level + 1, 'PAGE', c.page));
      if (c.refn) out.push(...textLines(level + 1, 'REFN', c.refn));
      if (c.date || c.datePhrase || c.text) out.push(`${level + 1} DATA`);
      if (c.date || c.datePhrase) out.push(`${level + 2} DATE ${Dates.to551(c.date || '', c.datePhrase)}`);
      if (c.text) out.push(...textLines(level + 2, 'TEXT', c.text));
      if (c.quality) out.push(`${level + 1} QUAY ${c.quality}`);
      out.push(...photos(c, false, level + 1));
      if (c.note) out.push(...textLines(level + 1, 'NOTE', c.note));
      return out.concat(relevel(c.extra, 0, level + 1));
    });
  }

  /** What else is kept about a name. GEDCOM 7's "TYPE OTHER" with the words under it is just the words here */
  function nameExtra(n) {
    const isType = (l) => /^0 TYPE\b/.test(l), type = M.rawBlocks(n.extra || [], 0).find(b => isType(b[0]));
    if (!type) return relevel(n.extra, 0, 2);
    const words = type.find(l => l.startsWith('1 PHRASE '));
    return [`2 TYPE ${words ? words.slice(9) : type[0].slice(7).toLowerCase()}`, ...relevel(M.dropRaw(n.extra, isType), 0, 2)];
  }

  /** "en" -> "English", as 5.5.1 says it (the code itself if there is no name for it) */
  function languageName(tag) {
    if (!/^[a-z]{2,3}(-|$)/i.test(tag)) return tag; // it is a name already
    try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(tag) || tag; } catch (e) { return tag; }
  }
  /** RESN: 5.5.1 has room for one word */
  const restriction = (level, x) => (x.private ? [`${level} RESN confidential`] : (x.resn || []).includes('LOCKED') ? [`${level} RESN locked`] : []);

  /** GEDCOM 7's codes for how an associated person is related, in words (that ROLES in gedcom7.js knows) */
  const ROLE_WORDS = { CHIL: 'Child', FATH: 'Father', GODP: 'Godparent', HUSB: 'Husband', MOTH: 'Mother', MULTIPLE: 'Multiple birth', NGHBR: 'Neighbour', SPOU: 'Spouse', WITN: 'Witness' };

  /** Structures GEDCOM 7 has instead of GEDCOM 5.5.1's, turned back (see modernise in gedcom7.js) */
  function older(list) {
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const l = list[i], next = list[i + 1] || '', level = parseInt(l, 10);
      const id = /^\d+ EXID (.+)$/.exec(l), type = id && next.startsWith(`${level + 1} `) && /^\d+ TYPE https:\/\/gedcom\.io\/terms\/v7\/(AFN|RFN|RIN)(?:#(.+))?$/.exec(next);
      if (type) { out.push(`${level} ${type[1]} ${type[1] === 'RFN' && type[2] ? type[2] + ':' : ''}${id[1]}`); i++; continue; }
      const role = /^\d+ ROLE (\S+)$/.exec(l);
      let up = out.length - 1;
      if (role) while (up >= 0 && parseInt(out[up], 10) >= level) up--;
      if (role && up >= 0 && / ASSO @/.test(out[up])) {
        const words = next.startsWith(`${level + 1} PHRASE `) ? next.slice(`${level + 1} PHRASE `.length) : '';
        out.push(`${level} RELA ${words || ROLE_WORDS[role[1]] || role[1].charAt(0) + role[1].slice(1).toLowerCase()}`);
        if (words) i++;
        continue;
      }
      out.push(l);
    }
    return out;
  }

  function eventLines(ev, simplified, photos) {
    const out = [];
    if (M.isBlankAttribute(ev)) return out;
    // (a place can have map coordinates and no name, and a date only a time)
    const hasDate = ev.date || (ev.dateExtra || []).length, hasPlace = ev.place || (ev.placeExtra || []).length;
    const hasDetail = hasDate || hasPlace || ev.cause || ev.note || (ev.citations && ev.citations.length) || (ev.extra && ev.extra.length);
    let value = ev.value || '';
    // Older programs write "1 DIV Y" but a bare "1 MARR" / "1 DEAT" when there are no details
    if (!value && !hasDetail && ev.type === 'DIV') value = 'Y';
    const asType = !simplified && ev.value && ev.value !== 'Y' && !ATTRS.has(ev.type);
    // An event with no date or place needs a "Y" to say it happened
    const yes = !simplified && !ATTRS.has(ev.type) && !hasDate && !hasPlace && !ev.unsure && !M.isNotMarriedMarker(ev);
    out.push(...textLines(1, ev.type, asType || !value ? (yes ? 'Y' : '') : value));
    if (asType) out.push(...textLines(2, 'TYPE', ev.value));
    if (ev.kind && (ev.type === 'EVEN' || ev.type === 'FACT')) out.push(...textLines(2, 'TYPE', ev.kind));
    // Not every program knows "INT date (wording)": the simplified form has the wording as a note
    if (hasDate) out.push(`2 DATE ${ev.date ? Dates.to551(ev.date, simplified ? '' : ev.datePhrase) : ''}`.trimEnd(), ...relevel(ev.dateExtra, 0, 3));
    if (ev.sortDate) out.push(`2 SDATE ${Dates.to551(ev.sortDate)}`, ...relevel(ev.sortExtra, 0, 3));
    out.push(...restriction(2, ev));
    if (hasPlace) out.push(...textLines(2, 'PLAC', ev.place), ...relevel(ev.placeExtra, 0, 3));
    if (ev.cause) out.push(...textLines(2, 'CAUS', ev.cause));
    const note = [simplified && ev.datePhrase ? 'Date: ' + ev.datePhrase : '', ev.note].filter(Boolean).join('\n');
    if (note) out.push(...textLines(2, 'NOTE', note));
    out.push(...citationLines(2, ev, photos));
    out.push(...relevel(ev.extra, 0, 2));
    return out;
  }

  function nameValue(n, simplified) {
    // "/" only marks the surname here, so one inside a name is written "-" (GIVN and SURN keep it: see nameOrderLines)
    const [given, surname, suffix] = [n.given, n.surname, n.suffix].map(x => (x || '').trim().replace(/\//g, '-'));
    let v = n.surnameFirst && !simplified ? `/${surname}/${given ? ' ' + given : ''}` : `${given ? given + ' ' : ''}/${surname}/`;
    if (suffix) v += ' ' + suffix;
    return v;
  }
  /** Lines under a NAME that say which way round it goes */
  function nameOrderLines(n, simplified, lvl) {
    const slash = /\//.test((n.given || '') + (n.surname || '') + (n.suffix || ''));
    if (n.surnameFirst && simplified && !slash) return [`${lvl} _NAMEORDER SURNAME_FIRST`];
    if (!n.surnameFirst && !slash) return [];
    const sfx = (n.suffix || '').trim();
    return [n.surnameFirst && simplified ? `${lvl} _NAMEORDER SURNAME_FIRST` : null, n.given ? `${lvl} GIVN ${n.given.trim()}` : null, n.surname ? `${lvl} SURN ${n.surname.trim()}` : null, sfx.includes('/') ? `${lvl} NSFX ${sfx}` : null].filter(Boolean);
  }

  /** "van der", a fuller given name and so on, where another program split the name and it hasn't changed since */
  function pieceLines(n, lvl) {
    const own = nameOrderLines(n, false, lvl).map(l => l.split(' ')[1]); // (these are there already)
    return (n.pieces || []).filter(y => y.text === (n[y.of] || '').trim()).flatMap(y => relevel(M.dropRaw(y.extra, l => own.includes(l.split(' ')[1]) || (/^0 SURN /.test(l) && l.slice(7).trim() === y.text)), 0, lvl));
  }

  function chanLines(iso) {
    const g = gedDateFromIso(iso);
    return g ? ['1 CHAN', `2 DATE ${g.date}`, `3 TIME ${g.time}`] : [];
  }

  /**
   * opts.excludePrivate: leave out people, families and events marked private
   * opts.simplified (default true): the plainest form, for programs with an incomplete reader
   */
  function exportGedcom(tree, opts) {
    opts = Object.assign({ simplified: true, excludePrivate: false, filename: 'export.ged' }, opts || {});
    const all = tree.data;
    if (opts.excludePrivate) tree = tree.withoutPrivateParts();
    const whole = tree.data, skip = new Set(opts.excludePrivate ? Object.values(whole.people).filter(p => p.private).map(p => p.id) : []);
    if (skip.size) tree = new M.Tree(G.leaveOut(whole, skip));
    const d = tree.data;
    const gone = [...Object.keys(all.families).filter(id => !d.families[id]), ...Object.keys(all.media || {}).filter(id => !d.media[id])];
    const xi = (id) => `@${id}@`;
    const now = new Date();
    const out = [
      '0 HEAD',
      '1 SOUR FamilyTree',
      '2 NAME FamilyTree',
      ...(M.program.version ? [`2 VERS ${M.program.version}`] : []),
      `1 DATE ${now.getDate()} ${Dates.MONTHS[now.getMonth()]} ${now.getFullYear()}`,
      `2 TIME ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`,
      `1 FILE ${opts.filename}`,
      '1 GEDC', '2 VERS 5.5.1', '2 FORM LINEAGE-LINKED',
      '1 CHAR UTF-8',
    ];
    if (!opts.simplified) out.push(...relevel((d.meta.headExtra || []), 0, 1).filter((l, i, all) => { let j = i; while (!/^1 /.test(all[j])) j--; return /^1 (COPR|NOTE|SUBM|LANG|PLAC)\b/.test(all[j]); }).map(l => (/^1 LANG /.test(l) ? '1 LANG ' + languageName(l.slice(7)) : l)));

    const usedMedia = new Set();
    /** The photos of a person, family, source or citation (which is at a deeper level): inline in the simplified form, else pointers to OBJE records */
    function photoLinks(owner, isPerson, level = 1) {
      const res = [], links = (owner.media || []).filter(l => d.media[l.id]), isPhoto = (l) => M.MediaFiles.kind(d.media[l.id]) === 'photo', main = links.find(isPhoto);
      links.forEach((l) => {
        const m = d.media[l.id];
        usedMedia.add(l.id);
        if (!opts.simplified) { res.push(`${level} OBJE ${xi(l.id)}`, ...relevel(l.extra, 0, level + 1)); return; }
        res.push(`${level} OBJE`, `${level + 1} FORM ${M.MediaFiles.ext551(m.form, m.file)}`);
        res.push(...textLines(level + 1, 'FILE', M.MediaFiles.toPath(m.file, opts.baseDir)));
        if (m.title && !(l.extra || []).some(x => /^0 TITL\b/.test(x))) res.push(...textLines(level + 1, 'TITL', m.title));
        if (l.extra && l.extra.length) res.push(...relevel(l.extra, 0, level + 1));
        else if (level === 1 && isPhoto(l)) res.push('2 _SCBK Y', `2 _PRIM ${isPerson && l === main ? 'Y' : 'N'}`, '2 _TYPE PHOTO');
      });
      return res;
    }

    for (const p of tree.people()) {
      if (skip.has(p.id)) continue;
      out.push(`0 ${xi(p.id)} INDI`);
      const names = p.names.length ? p.names : [{ type: 'birth', given: '', surname: '' }];
      const main = names.find(n => n.type === 'birth') || names[0];
      // Main name with nickname, AKAs and married names, all under the one NAME
      out.push(`1 NAME ${nameValue(main, opts.simplified)}`);
      out.push(...nameOrderLines(main, opts.simplified, 2));
      if (main.prefix) out.push(`2 NPFX ${main.prefix}`);
      for (const k of p.nicks || []) out.push(...textLines(2, 'NICK', k));
      const sounds = names.filter(n => n !== main && (n.type === 'phonetic' || n.type === 'romanized'));
      const plain = (n) => n.surnameFirst ? M.formatName(Object.assign({}, n, { prefix: '' })) : [n.given, n.surname, n.suffix].filter(Boolean).join(' ');
      // Other names, in their own order. Phonetic and romanized forms always go under the main name;
      // the simplified form has them, and AKA and married names, as plain text ("2 FONE Lam Mei-ling")
      for (const n of names) {
        if (n === main) continue;
        if (sounds.includes(n)) {
          out.push(`2 ${n.type === 'phonetic' ? 'FONE' : 'ROMN'} ${opts.simplified ? plain(n) : nameValue(n, false)}`);
          if (!opts.simplified) out.push(...nameOrderLines(n, false, 3));
          out.push(...citationLines(3, n, photoLinks), ...relevel(n.extra, 0, 3));
        } else if (opts.simplified) out.push(`2 ${n.type === 'married' ? '_MARNM' : '_AKA'} ${plain(n)}`);
      }
      out.push(...citationLines(2, main, photoLinks));
      out.push(...pieceLines(main, 2), ...nameExtra(main));
      if (!opts.simplified) {
        for (const n of names) {
          if (n === main || sounds.includes(n)) continue;
          out.push(`1 NAME ${nameValue(n, false)}`);
          out.push(`2 TYPE ${n.type === 'married' ? 'married' : 'aka'}`);
          out.push(...nameOrderLines(n, false, 2));
          if (n.prefix) out.push(`2 NPFX ${n.prefix}`);
          out.push(...citationLines(2, n, photoLinks));
          out.push(...pieceLines(n, 2), ...relevel(M.keptNameType(n).rest, 0, 2));
        }
        out.push(...restriction(1, p));
        for (const x of p.tags || []) out.push(...textLines(1, '_TAG', x));
      }
      if (p.title) out.push(...textLines(1, 'TITL', p.title));
      if (p.sex === 'M' || p.sex === 'F' || (p.sex === 'X' && !opts.simplified)) out.push(`1 SEX ${p.sex}`);
      for (const ev of p.events) out.push(...eventLines(ev, opts.simplified, photoLinks));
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
        // Notes on it, and whether it is proven. 5.5.1 has no words beside the kind of link, so those are a note too
        for (const b of M.rawBlocks(fc.pediExtra, 0)) if (/^0 PHRASE ./.test(b[0])) out.push(...textLines(2, 'NOTE', [b[0].slice(9), ...b.slice(1).map(l => l.replace(/^1 CONT ?/, ''))].join('\n')));
        out.push(...relevel(fc.extra, 0, 2).map(l => (/^2 STAT /.test(l) ? l.toLowerCase().replace('stat', 'STAT') : l)));
      }
      for (const n of p.notes) out.push(...textLines(1, 'NOTE', n));
      out.push(...citationLines(1, p, photoLinks));
      out.push(...photoLinks(p, true));
      // (5.5.1 has no links to a family with no record: only what is said about it is written)
      out.push(...M.rawBlocks(p.extra, 0).flatMap(b => (/^0 FAM[CS] @VOID@$/.test(b[0]) ? relevel(M.rawBlocks(b.slice(1), 1).filter(x => /^1 NOTE /.test(x[0])).flat(), 1, 1) : relevel(b, 0, 1))));
      out.push(...chanLines(p.changed));
    }

    for (const f of tree.familyIds().map(id => M.sharedFamily(d.families[id], skip))) {
      const husband = f.husband && !skip.has(f.husband) ? f.husband : null;
      const wife = f.wife && !skip.has(f.wife) ? f.wife : null;
      const kids = f.children.filter(c => !skip.has(c) && d.people[c]);
      if (!husband && !wife && !kids.length) continue;
      out.push(`0 ${xi(f.id)} FAM`, ...(opts.simplified ? [] : restriction(1, f)));
      if (husband) out.push(`1 HUSB ${xi(husband)}`);
      if (wife) out.push(`1 WIFE ${xi(wife)}`);
      if (f.uid) out.push(`1 _UID ${f.uid}`);
      for (const c of kids) out.push(`1 CHIL ${xi(c)}`);
      let events = f.events.slice();
      if (opts.simplified) {
        const marrs = events.filter(e => e.type === 'MARR');
        if (marrs.length > 1) {
          // some programs keep only the last MARR: put the main (first) one last
          events = events.filter(e => e.type !== 'MARR').concat(marrs.slice(1), [marrs[0]]);
        }
      }
      for (const ev of events) out.push(...eventLines(ev, opts.simplified, photoLinks));
      // A couple who didn't marry: the simplified form has a marriage dated NOT MARRIED; otherwise the common _STAT tag
      if (f.notMarried) out.push(...(opts.simplified ? ['1 MARR', '2 DATE NOT MARRIED'] : ['1 _STAT NOT MARRIED']));
      for (const n of f.notes) out.push(...textLines(1, 'NOTE', n));
      out.push(...citationLines(1, f, photoLinks));
      out.push(...photoLinks(f, false));
      // GEDCOM 5.5.1 can't name someone with no record of their own: that becomes a note
      const only = M.namedOnly(f, () => true);
      out.push(...only.notes.flatMap(n => textLines(1, 'NOTE', n)), ...relevel(only.extra, 0, 1));
      out.push(...chanLines(f.changed));
    }

    // Sources that are only about people left out go with them
    const src = { sources: Object.assign({}, d.sources), repositories: Object.assign({}, d.repositories) };
    if (skip.size) {
      M.dropSources(src, M.sourcesOnlyFor(whole, [...Object.values(d.people).filter(p => !skip.has(p.id)), ...Object.values(d.families)
        .filter(f => [f.husband, f.wife, ...f.children].some(x => x && !skip.has(x))).map(f => M.sharedFamily(f, skip))]));
    }
    const inOrder = (coll) => Object.values(coll).sort((a, b) => M.idNum(a.id) - M.idNum(b.id));
    for (const s of inOrder(src.sources)) {
      out.push(`0 ${xi(s.id)} SOUR`);
      for (const [k, tag] of [['title', 'TITL'], ['author', 'AUTH'], ['publ', 'PUBL'], ['abbr', 'ABBR'], ['text', 'TEXT']]) if (s[k]) out.push(...textLines(1, tag, s[k]), ...(k === 'author' ? relevel(s.authorExtra, 0, 2) : []));
      if (s.type) out.push(...textLines(1, '_TYPE', s.type));
      if (s.other) out.push(...textLines(1, '_OTHER', s.other));
      if (s.quality) out.push(`1 QUAY ${s.quality}`);
      if (s.repo && src.repositories[s.repo]) {
        out.push(`1 REPO ${xi(s.repo)}`);
        if (s.callno) out.push(...textLines(2, 'CALN', s.callno), ...relevel(s.callExtra, 0, 3));
        out.push(...relevel(s.repoExtra, 0, 2));
      } else if (s.callno) out.push('1 REPO', ...textLines(2, 'CALN', s.callno), ...relevel(s.callExtra, 0, 3)); // a number, but not where it is kept
      for (const n of s.notes) out.push(...textLines(1, 'NOTE', n));
      out.push(...photoLinks(s, false), ...relevel(s.extra, 0, 1), ...chanLines(s.changed));
    }
    for (const r of inOrder(src.repositories)) {
      out.push(`0 ${xi(r.id)} REPO`, ...textLines(1, 'NAME', r.name || 'Unknown'));
      if (r.address) out.push(...textLines(1, 'ADDR', r.address));
      out.push(...relevel(r.extra, 0, 1), ...chanLines(r.changed));
    }

    if (!opts.simplified) {
      for (const id of Object.keys(d.media || {}).sort((a, b) => M.idNum(a) - M.idNum(b))) {
        const m = d.media[id];
        if (!usedMedia.has(id) && (!m.keep || opts.excludePrivate)) continue; // (keep: nothing used it in the file it came from either)
        out.push(`0 ${xi(id)} OBJE`);
        out.push(...textLines(1, 'FILE', M.MediaFiles.toPath(m.file, opts.baseDir)));
        out.push(`2 FORM ${M.MediaFiles.ext551(m.form, m.file)}`);
        const kind = m.medi === 'OTHER' ? ((m.mediExtra || []).find(l => l.startsWith('0 PHRASE ')) || '').slice(9) : (m.medi || '').toLowerCase();
        if (kind) out.push(...textLines(3, 'TYPE', kind));
        if (m.title) out.push(...textLines(2, 'TITL', m.title));
        out.push(...relevel(M.dropRaw(m.fileExtra, l => /^0 TRAN\b/.test(l)), 0, 2), ...relevel(m.extra, 0, 1));
      }
    }
    if (d.meta.gedcomExtra) out.push(...relevel(d.meta.gedcomExtra.map(l => l.replace(/^(0 @[^@ ]+@) SNOTE\b/, '$1 NOTE')), 0, 0));
    out.push('0 TRLR');
    const left = new Set([...skip, ...gone]);
    return M.allowedText(older(left.size ? M.dropLinksTo(out, left) : out).join('\r\n')) + '\r\n';
  }

  const api = { exportGedcom };
  if (isNode) module.exports = api;
  else { root.FT = root.FT || {}; root.FT.Gedcom = Object.assign(root.FT.Gedcom || {}, api); }
})(typeof window !== 'undefined' ? window : globalThis);
