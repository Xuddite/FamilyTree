/* merge.js — two records of the same person become one.
 *
 * Nothing is lost without being asked about: what only one of them has is kept, lists (notes, photos, sources, events)
 * are put together, and where the two disagree there is a question, whose usual answer keeps both. Questions look like
 *   { key, label, a, b, options: [{ value, side: 'a' | 'b' | 'both', text }], pick }
 * a, b: what each of the two says; pick: the answer unless `choices` has another ({ [key]: value }).
 * The first person keeps their ID and place in the tree; everything that pointed at the other points at them. */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const M = isNode ? require('./model.js') : root.FT;
  const Dates = isNode ? require('./dates.js') : root.FT.Dates;
  const { FAMILYSEARCH } = isNode ? require('./gedcom7.js') : root.FT.Gedcom7;
  const { formatName, rawBlocks, joinRaw, sameContent, eventLabel } = M;

  /** Things that happen once in a life or a marriage. Two that differ are a question; of anything else, both are kept. */
  const ONCE = new Set(['BIRT', 'CHR', 'BAPM', 'DEAT', 'BURI', 'CREM', 'MARR', 'DIV', 'ENGA', 'MARB', 'MARL', 'MARC', 'MARS', 'ANUL', 'SEP', 'DIVF']);
  const copy = (x) => JSON.parse(JSON.stringify(x));
  const uniq = (list) => [...new Set(list)];

  // ---------- small lists ----------
  function addCitations(x, more) {
    const list = x.citations || [];
    for (const c of more || []) if (!list.some(y => sameContent(y, c))) list.push(c);
    if (list.length) x.citations = list;
  }

  // Of these, GEDCOM allows only one in the same place. A second, different one becomes words in a note
  const SINGLE = { TYPE: 'Type', AGNC: 'Agency', RELI: 'Religion', AGE: 'Age', ADDR: 'Address', CAUS: 'Cause', HUSB: 'Husband', WIFE: 'Wife', TIME: 'Time', MAP: 'Map position', LANG: 'Language', FORM: 'Form', CROP: 'Part of the picture', TITL: 'Title' };
  /** Kept raw lines of two things together. Returns { lines, left }, where left is what had no room, in words. */
  function joinLines(a, b) {
    const list = rawBlocks(a, 0), left = [], tag = (x) => x[0].split(' ')[1];
    for (const x of rawBlocks(b, 0)) {
      if (list.some(y => y.join('\n') === x.join('\n'))) continue;
      if (SINGLE[tag(x)] && list.some(y => tag(y) === tag(x))) left.push(inWords(x)); else list.push(x);
    }
    return { lines: list.flat(), left };
  }
  function inWords(block) {
    let text = '';
    for (const l of block) {
      const m = /^\d+ (\S+)(?: (.*))?$/s.exec(l), v = m && m[2] !== '@VOID@' && m[2];
      if (m && m[1] === 'CONT') text += '\n' + (v || '');
      else if (v && !text.includes(v)) text += (text ? ', ' : '') + v;
    }
    return SINGLE[block[0].split(' ')[1]] + ': ' + text;
  }
  function setLines(x, key, lines) { if (lines.length) x[key] = lines; else delete x[key]; }

  let notesOf = ''; // the record whose notes are being put together (see meta.noteDetails)
  /** Two notes that share one box. If either has a language or source of its own, that is still known for the two together. */
  function joinNotes(t, a, b) {
    if (!a || !b || a.trim() === b.trim()) return a || b;
    const list = t.data.meta.noteDetails || [], has = (text) => list.find(n => n.text === text && (!n.of || n.of === notesOf)), within = (x, y) => !has(x) && ('\n' + y + '\n').includes('\n' + x + '\n');
    if (within(b, a)) return a;
    if (within(a, b)) return b;
    if (!has(a) && !has(b)) return a + '\n\n' + b;
    const raw = (text) => (has(text) ? has(text).extra : text.split('\n').map((l, i) => (i ? '1 CONT ' : '0 NOTE ') + l));
    const text = a + '\n' + b;
    if (!has(text)) { list.push({ of: notesOf, text, extra: raw(a).concat(raw(b)) }); list.sort((x, y) => (x.text < y.text ? -1 : 1)); }
    return text;
  }

  // ---------- events ----------
  /** Does date x say the same as y, only more exactly? "12 MAR 1850" for "1850" or "ABT 1850" */
  function finerDate(x, y) {
    const a = Dates.parse(x), b = Dates.parse(y);
    if (a.kind !== 'simple' || a.qual || !a.valid || a.d1.dual || a.d1.year == null) return false;
    if (b.kind === 'range') return !!b.d1 && !!b.d2 && a.d1.year > b.d1.year && a.d1.year < b.d2.year;
    if (b.kind !== 'simple' || !['', 'ABT'].includes(b.qual) || b.d1.dual || b.d1.year !== a.d1.year) return false;
    return (b.d1.month == null || b.d1.month === a.d1.month) && (b.d1.day == null || b.d1.day === a.d1.day);
  }
  /** "Elmsworth, Northshire" for "Elmsworth" (or for "Northshire") */
  function finerPlace(x, y) {
    const a = M.fold(x).replace(/\s*,\s*/g, ','), b = M.fold(y).replace(/\s*,\s*/g, ',');
    return a.startsWith(b + ',') || a.endsWith(',' + b);
  }
  // What an event says, in parts that belong together
  const PARTS = [
    { keys: ['date', 'datePhrase', 'dateExtra'], has: (e) => e.date || e.datePhrase, same: (x, y) => Dates.normalize(x.date) === Dates.normalize(y.date) && (!x.datePhrase || !y.datePhrase || x.datePhrase === y.datePhrase), finer: (x, y) => !y.datePhrase && finerDate(x.date, y.date) },
    { keys: ['place', 'placeExtra'], has: (e) => e.place, same: (x, y) => x.place === y.place, finer: (x, y) => !(y.placeExtra || []).length && finerPlace(x.place, y.place) },
    ...['value', 'cause', 'sortDate'].map(k => ({ keys: k === 'sortDate' ? ['sortDate', 'sortExtra'] : [k], has: (e) => (e[k] || '').trim(), same: (x, y) => x[k].trim() === y[k].trim(), finer: () => false })),
  ];
  /** Where two events disagree: null if they don't, otherwise which to suggest. One that only says it more exactly wins. */
  function disagree(x, y) {
    const differ = PARTS.filter(p => p.has(x) && p.has(y) && !p.same(x, y));
    if (!differ.length) return null;
    return differ.every(p => p.finer(x, y)) ? 'a' : differ.every(p => p.finer(y, x)) ? 'b' : 'both';
  }
  /** Do they say exactly the same, apart from their notes and sources? */
  const alike = (x, y) => x.type === y.type && (x.kind || '') === (y.kind || '') && PARTS.every(p => (p.has(x) ? p.has(y) && p.same(x, y) : !p.has(y)));

  /** Two events as one. Where they disagree, `x` is right. */
  function combine(t, x, y) {
    const out = copy(x), left = [];
    for (const p of PARTS) {
      if (!p.has(y)) continue;
      if (!p.has(x)) for (const k of p.keys) { if (y[k]) out[k] = copy(y[k]); else delete out[k]; }
      else if (p.same(x, y)) for (const k of p.keys) {
        if (/Extra$/.test(k)) { const j = joinLines(out[k], y[k]); setLines(out, k, j.lines); left.push(...j.left); } else if (!out[k] && y[k]) out[k] = y[k];
      }
    }
    if (x.unsure && !y.unsure) delete out.unsure;
    if (y.private) out.private = true;
    const resn = uniq([...(x.resn || []), ...(y.resn || [])]);
    if (resn.length) out.resn = resn;
    // (a cause with details of its own is among the extra lines, and counts as the cause)
    const cause = out.cause ? rawBlocks(y.extra, 0).filter(b => /^0 CAUS\b/.test(b[0])) : [];
    left.push(...cause.map(inWords));
    const j = joinLines(x.extra, cause.length ? M.dropRaw(y.extra, l => /^0 CAUS\b/.test(l)) : y.extra);
    setLines(out, 'extra', j.lines);
    let note = joinNotes(t, x.note, y.note);
    for (const l of left.concat(j.left)) note = joinNotes(t, note, l);
    if (note) out.note = note;
    addCitations(out, copy(y.citations || []));
    return out;
  }

  function eventText(e) {
    return [e.value && e.value !== 'Y' ? e.value : '', Dates.display(e.date), e.datePhrase && '“' + e.datePhrase + '”', e.place, e.cause && 'Cause: ' + e.cause, e.sortDate && 'Sort as ' + Dates.display(e.sortDate)].filter(Boolean).join(' · ') || 'no details';
  }

  /** The events of two records in one list. about: words for the question, when it isn't the person's own event. */
  function joinEvents(t, xs, ys, ask, prefix, about) {
    const out = copy(xs), paired = new Set();
    for (const y of ys) {
      let i = out.findIndex((x, n) => !paired.has(n) && alike(x, y)), first = 'a';
      if (i < 0 && ONCE.has(y.type)) {
        const n = out.findIndex(x => x.type === y.type);
        if (n >= 0 && n < xs.length && !paired.has(n)) {
          const pick = disagree(out[n], y), what = eventLabel(y);
          first = pick ? ask({ key: prefix + y.type, label: what + (about || ''), a: eventText(out[n]), b: eventText(y), pick,
            options: [{ value: 'a', side: 'a' }, { value: 'b', side: 'b' }, { value: 'both', side: 'both', text: 'Keep both' }] }) : 'a';
          if (first !== 'both') i = n; else paired.add(n);
        }
      }
      if (i < 0) { paired.add(out.push(copy(y)) - 1); continue; }
      out[i] = first === 'b' ? combine(t, y, out[i]) : combine(t, out[i], y);
      paired.add(i);
    }
    return out;
  }

  // ---------- names ----------
  const sameName = (x, y) => ['given', 'surname', 'prefix', 'suffix'].every(k => (x[k] || '').trim() === (y[k] || '').trim());
  /** The same name on both: what else is known about it is put together. */
  function combineName(x, y) {
    addCitations(x, y.citations);
    if (!x.pieces && y.pieces && sameName(x, y)) x.pieces = y.pieces;
    if (!x.surnameFirst && y.surnameFirst && sameName(x, y)) x.surnameFirst = true;
    const j = joinLines(x.extra, y.extra);
    setLines(x, 'extra', j.lines.concat(j.left.flatMap(l => l.split('\n').map((s, i) => (i ? '1 CONT ' : '0 NOTE ') + s))));
  }
  function joinNames(t, a, b, ask) {
    const na = copy(t.primaryName(a)), nb = copy(t.primaryName(b)), textA = formatName(na), textB = formatName(nb);
    let main = na, other = nb, spare = false; // spare: the other is a name of its own, to keep as well
    if (!textA && textB) [main, other] = [nb, na];
    else if (textA && textB && !sameName(na, nb)) {
      const r = ask({ key: 'name', label: 'Name', a: textA, b: textB, pick: 'both', options: [{ value: 'a', side: 'a' }, { value: 'b', side: 'b' },
        { value: 'both', side: 'both', text: `${textA}, also known as ${textB}` }, { value: 'both-b', side: 'both', text: `${textB}, also known as ${textA}` }] });
      if (r === 'b' || r === 'both-b') [main, other] = [nb, na];
      spare = r === 'both' || r === 'both-b';
    }
    main.type = 'birth';
    const out = [main, ...copy(a.names.filter(n => n !== t.primaryName(a)))];
    const add = (n) => {
      const same = out.find(x => sameName(x, n) && (x.type === n.type || n.type === 'aka' || (x.type === 'aka' && x !== main)));
      if (!same) { out.push(n); return; }
      if (same.type === 'aka' && same !== main) same.type = n.type;
      combineName(same, n);
    };
    if (spare) add(Object.assign(other, { type: 'aka' })); else combineName(main, other);
    copy(b.names.filter(n => n !== t.primaryName(b))).forEach(add);
    return out;
  }

  // ---------- families ----------
  /** Everything about family `drop` goes into `keep`, and `drop` goes. */
  function joinFamilies(t, keep, drop, ask) {
    const a = t.family(keep), b = t.family(drop), couple = [a.husband, a.wife, b.husband, b.wife].filter(Boolean);
    const names = uniq(couple).map(id => t.displayName(id)).join(' and ');
    const was = notesOf;
    notesOf = keep;
    t._moveNoteDetails(drop, keep);
    a.events = joinEvents(t, a.events, b.events, ask, keep + ':' + drop + ':', names ? ' of ' + names : '');
    notesOf = was;
    for (const n of b.notes) if (!a.notes.includes(n)) a.notes.push(n);
    addMedia(a, b);
    addCitations(a, b.citations);
    const j = joinLines(a.extra, b.extra);
    a.extra = j.lines;
    a.notes.push(...j.left);
    if (b.uid && b.uid !== a.uid) a.extra = joinRaw(a.extra, ['0 UID ' + b.uid]);
    setLines(a, 'changeExtra', joinRaw(a.changeExtra, b.changeExtra));
    if (b.private) a.private = true;
    const resn = uniq([...(a.resn || []), ...(b.resn || [])]);
    if (resn.length) a.resn = resn;
    if ((a.notMarried || b.notMarried) && !t.event(a, 'MARR')) a.notMarried = true; else delete a.notMarried;
    const members = joinAbout(a.members, b.members, 'id');
    if (members.length) a.members = members;

    for (const id of [b.husband, b.wife]) {
      const p = t.person(id);
      if (!p) continue;
      p.fams = uniq(p.fams.map(x => (x === drop ? keep : x)));
      if (p.famLinks) p.famLinks = joinAbout(p.famLinks.filter(x => x.fam !== drop), p.famLinks.filter(x => x.fam === drop).map(x => Object.assign(x, { fam: keep })), 'fam');
      if (a.husband !== id && a.wife !== id) t._linkSpouse(keep, t.slotFor(a, p), id);
      t.touch(p);
    }
    for (const id of b.children) {
      const c = t.person(id), was = c.famc.find(x => x.fam === drop), has = c.famc.find(x => x.fam === keep);
      if (has) {
        const x = has.pedi || 'birth', y = was.pedi || 'birth', main = (t.primaryParents(id) || {}).fam;
        if (x !== y && ask({ key: 'pedi:' + keep + ':' + id, label: 'Link to parents: ' + t.displayName(id), a: x, b: y, pick: y === 'birth' ? 'b' : 'a', options: [{ value: 'a', side: 'a' }, { value: 'b', side: 'b' }] }) === 'b') {
          if (y === 'birth') delete has.pedi; else has.pedi = y;
          setLines(has, 'pediExtra', was.pediExtra || []);
        }
        c.famc = c.famc.filter(x => x !== was);
        joinLink(has, was);
        // Their main parents stay the main ones, also when nothing marked them as that
        for (const x of c.famc) { if (c.famc.length > 1 && x.fam === (main === drop ? keep : main)) x.primary = true; else delete x.primary; }
        M.orderParents(c);
      } else was.fam = keep;
      if (!a.children.includes(id)) { a.children.push(id); t._sortChildren(a); }
      t.touch(c);
    }
    delete t.data.families[drop];
    M.relinkRaw(t.data, '@' + drop + '@', '@' + keep + '@');
    t.touch(a);
    for (const id of a.children) for (const p of [a.husband, a.wife]) {
      if (p && M.Tree.isParentPedi(t.childPedi(id, keep)) && t.isAbove(id, p, keep)) throw Object.assign(new Error(`${t.displayName(id)} would become their own ancestor. Keep the two families separate instead.`), { forUser: true });
    }
  }
  /** Lists of [{ [key]: whose, extra }] together */
  function joinAbout(a, b, key) {
    const out = copy(a || []);
    for (const x of b || []) { const y = out.find(z => z[key] === x[key]); if (y) y.extra = joinRaw(y.extra, x.extra); else out.push(copy(x)); }
    return out;
  }
  function joinLink(a, b) {
    setLines(a, 'extra', joinRaw(a.extra, b.extra));
    if ((a.pedi || 'birth') === (b.pedi || 'birth')) setLines(a, 'pediExtra', joinRaw(a.pediExtra, b.pediExtra));
  }
  function addMedia(a, b) {
    a.media = a.media || [];
    for (const l of b.media || []) {
      const same = a.media.find(x => x.id === l.id);
      if (!same) { a.media.push(copy(l)); continue; }
      const j = joinLines(same.extra, l.extra);
      setLines(same, 'extra', j.lines);
      a.notes.push(...j.left);
    }
  }

  /** Which of their families are the same one twice, once the two people are one? [{ a, b, pick, parents }] */
  function sameFamilies(t, keep, drop) {
    const out = [], used = new Set(), one = (id) => (id === drop ? keep : id);
    const couple = (f) => [f.husband, f.wife].filter(Boolean).map(one).sort();
    const marriages = (f, g) => {
      const x = t.event(f, 'MARR'), y = t.event(g, 'MARR');
      return (x && y && disagree(x, y) === 'both') || (f.notMarried && y) || (g.notMarried && x) ? 'two' : 'one';
    };
    const consider = (fa, fb, parents) => {
      const f = t.family(fa), g = t.family(fb);
      if (!f || !g || fa === fb || used.has(fa) || used.has(fb)) return;
      const x = couple(f), y = couple(g), same = x.join() === y.join();
      let pick;
      if (parents) {
        // Also when one of them only knows some of the parents, unless that would give parents to someone else too
        const [less, more] = x.length <= y.length ? [f, g] : [g, f], lc = couple(less), mc = couple(more);
        if (!lc.every(id => mc.includes(id))) return;
        pick = same && x.length ? marriages(f, g) : less.children.map(one).every(c => more.children.map(one).includes(c)) ? 'one' : 'two';
      } else {
        if (!same) return;
        pick = x.length === 2 ? marriages(f, g) : 'two'; // with two unknown partners, they may not be the same one
      }
      used.add(fa); used.add(fb);
      out.push({ a: fa, b: fb, pick, parents });
    };
    const a = t.person(keep), b = t.person(drop), links = (p) => p.famc.map(fc => [fc.fam, fc.pedi || 'birth']);
    for (const [fa, pa] of links(a)) for (const [fb, pb] of links(b)) if (pa === pb && !b.famc.some(x => x.fam === fa) && !a.famc.some(x => x.fam === fb)) consider(fa, fb, true);
    for (const fa of a.fams) for (const fb of b.fams) consider(fa, fb, false);
    return out;
  }
  function familyText(t, f, parents) {
    const m = t.event(f, 'MARR'), kids = f.children.length, who = [f.husband, f.wife].filter(Boolean).map(id => t.displayName(id)).join(' & ');
    return [parents ? who || 'unknown parents' : '', m ? 'married ' + eventText(m) : f.notMarried ? 'not married' : '', kids + (kids === 1 ? ' child' : ' children')].filter(Boolean).join(' · ');
  }

  // ---------- the person ----------
  /** Why these two can't be the same person, or '' */
  function problem(t, keep, drop) {
    const a = t.person(keep), b = t.person(drop), [A, B] = [keep, drop].map(id => t.displayName(id));
    if (!a || !b || a === b) return 'Choose two different people.';
    // (going through every family is slow in a large tree, and most pairs have none in common)
    const near = [...a.fams, ...b.fams].some(id => { const f = t.family(id); return f && [keep, drop].every(x => f.husband === x || f.wife === x || f.children.includes(x)); });
    if (near) for (const f of Object.values(t.data.families)) {
      const both = [f.husband, f.wife];
      if (both.includes(keep) && both.includes(drop)) return `${A} and ${B} are a couple, so they cannot be the same person.`;
      for (const [x, y] of [[keep, drop], [drop, keep]]) if (both.includes(x) && f.children.includes(y)) return `${t.displayName(x)} is a parent of ${t.displayName(y)}, so they cannot be the same person.`;
    }
    for (const [x, y] of [[keep, drop], [drop, keep]]) if (t.isAbove(x, y)) return `${t.displayName(x)} is an ancestor of ${t.displayName(y)}, so they cannot be the same person.`;
    return '';
  }

  const SEX = { M: 'Male', F: 'Female', X: 'Intersex / other' };
  const CONTACT = /^0 (ADDR|PHON|EMAIL|_EMAIL|FAX|WWW|_URL)\b/;
  const married = (t, id) => t.spouseFamilies(id).some(sf => t.event(sf.family, 'MARR') || (sf.spouse && !sf.family.notMarried));

  /** Do the merge on this tree. ask(question) gives the answer to it. */
  function run(t, keep, drop, ask) {
    const a = t.person(keep), b = t.person(drop), d = t.data;
    const either = [{ value: 'a', side: 'a' }, { value: 'b', side: 'b' }];
    /** One line of text that both may have. join: how to keep both, if that is possible. */
    const text = (key, label, both) => {
      const x = (a[key] || '').trim(), y = (b[key] || '').trim();
      if (!x || !y || x === y) return { r: x ? 'a' : 'b' };
      return { r: ask({ key, label, a: x, b: y, pick: 'both', options: either.concat({ value: 'both', side: 'both', text: both || 'Keep both' }) }), x, y };
    };
    const families = sameFamilies(t, keep, drop);
    const wed = [married(t, keep), married(t, drop)], mainB = (t.primaryParents(drop) || {}).fam, mainA = (t.primaryParents(keep) || {}).fam;

    notesOf = keep;
    t._moveNoteDetails(drop, keep);
    a.names = joinNames(t, a, b, ask);
    if (a.sex === 'U' || !a.sex) a.sex = b.sex;
    else if (b.sex !== 'U' && b.sex && a.sex !== b.sex) a.sex = ask({ key: 'sex', label: 'Sex', a: SEX[a.sex], b: SEX[b.sex], pick: 'a', options: either }) === 'b' ? b.sex : a.sex;
    a.nicks = uniq([...a.nicks, ...b.nicks]);

    const events = joinEvents(t, a.events, b.events, ask, '', '');
    const title = text('title', 'Title');
    if (title.r === 'b') a.title = b.title;
    if (title.r === 'both') events.push({ type: 'TITL', value: title.y }); // someone can have several
    a.events = events;

    const desc = text('description', 'Description');
    if (desc.r === 'both') a.description = desc.x + '\n' + desc.y; else if (desc.r === 'b' && b.description) a.description = b.description;

    // Married or not, dead or alive: a recorded death says more than "living"
    if (!!a.neverMarried !== !!b.neverMarried && (a.neverMarried ? wed[1] : wed[0])) {
      const never = a.neverMarried ? 'a' : 'b', words = { [never]: 'Never married', [never === 'a' ? 'b' : 'a']: 'Married' };
      const r = ask({ key: 'neverMarried', label: 'Marital status', a: words.a, b: words.b, pick: never === 'a' ? 'b' : 'a', options: either });
      if (r === never) a.neverMarried = true; else delete a.neverMarried;
    } else if (b.neverMarried) a.neverMarried = true;
    if ((a.living || b.living) && !t.hasDied(a)) a.living = true; else delete a.living;

    // Numbers: the first keeps its box, and another is kept with the imported data
    let more = copy(b.extra);
    for (const [key, lines] of [['refn', (v) => ['0 REFN ' + v]], ['fsid', (v) => ['0 EXID ' + v, '1 TYPE ' + FAMILYSEARCH]], ['uid', (v) => ['0 UID ' + v]]]) {
      if (!a[key]) { if (b[key]) a[key] = b[key]; } else if (b[key] && b[key] !== a[key]) more.push(...lines(b[key]));
    }
    // Contact details from older files are one address, so the other's becomes a residence
    if ((a.extra || []).some(l => CONTACT.test(l)) && more.some(l => CONTACT.test(l))) {
      const contact = rawBlocks(more, 0).filter(x => CONTACT.test(x[0])), rest = M.dropRaw(more, l => CONTACT.test(l));
      if (contact.some(x => !rawBlocks(a.extra, 0).some(y => y.join('\n') === x.join('\n')))) {
        a.events.push({ type: 'RESI', extra: contact.flat().map(l => l.replace(/^0 _EMAIL\b/, '0 EMAIL').replace(/^0 _URL\b/, '0 WWW')) });
      }
      more = rest;
    }
    a.extra = joinRaw(a.extra, more);
    setLines(a, 'changeExtra', joinRaw(a.changeExtra, b.changeExtra));

    for (const n of b.notes) if (!a.notes.includes(n)) a.notes.push(n);
    addMedia(a, b);
    addCitations(a, b.citations);
    const tags = uniq([...(a.tags || []), ...(b.tags || [])]), resn = uniq([...(a.resn || []), ...(b.resn || [])]);
    if (tags.length) a.tags = tags;
    if (resn.length) a.resn = resn;
    if (b.private) a.private = true;

    // ---- who they belong to
    for (const fid of b.fams) {
      const f = t.family(fid);
      if (!f) continue;
      for (const role of ['husband', 'wife']) if (f[role] === drop) f[role] = keep;
      if (!a.fams.includes(fid)) a.fams.push(fid);
      t.touch(f);
    }
    if (a.famLinks || b.famLinks) a.famLinks = joinAbout(a.famLinks, b.famLinks, 'fam');
    for (const fc of copy(b.famc)) {
      const f = t.family(fc.fam), has = a.famc.find(x => x.fam === fc.fam);
      delete fc.primary;
      if (has) {
        // The same child in the family twice
        const x = has.pedi || 'birth', y = fc.pedi || 'birth';
        if (x !== y && ask({ key: 'pedi:' + fc.fam, label: 'Link to parents', a: x, b: y, pick: 'a', options: either }) === 'b') {
          if (y === 'birth') delete has.pedi; else has.pedi = y;
          setLines(has, 'pediExtra', fc.pediExtra || []);
        }
        joinLink(has, fc);
        if (f) f.children = f.children.filter(id => id !== drop);
      } else {
        a.famc.push(fc);
        if (f) f.children = f.children.map(id => (id === drop ? keep : id));
      }
      if (f) t.touch(f);
    }
    for (const f of Object.values(d.families)) if ((f.members || []).some(x => x.id === drop)) f.members = joinAbout(f.members.filter(x => x.id !== drop), f.members.filter(x => x.id === drop).map(x => Object.assign(x, { id: keep })), 'id');
    delete d.people[drop];
    M.relinkRaw(d, '@' + drop + '@', '@' + keep + '@');
    a.extra = M.dropRaw(a.extra, l => l === `0 ALIA @${keep}@`); // "may be the same person as": now they are
    M.unlinkRaw(a, l => /^\d+ ASSO /.test(l) && l.endsWith(' @' + keep + '@')); // nobody is their own friend or witness

    // ---- families that are now there twice
    const now = new Map(); // where a family that went is now
    for (const x of families) {
      const f = t.family(x.a), g = t.family(x.b), sp = t.person([f.husband, f.wife].find(id => id && id !== keep));
      const r = ask({ key: 'family:' + x.a + ':' + x.b, label: x.parents ? 'Parents' : 'Family with ' + (sp ? t.displayName(sp) : 'unknown spouse'), a: familyText(t, f, x.parents), b: familyText(t, g, x.parents), pick: x.pick,
        options: [{ value: 'one', side: 'both', text: x.parents ? 'Same parents: merge into one family' : 'Same family: merge into one' }, { value: 'two', side: 'both', text: x.parents ? 'Keep both sets of parents' : 'Keep as two separate families' }] });
      if (r !== 'one') continue;
      joinFamilies(t, x.a, x.b, ask);
      now.set(x.b, x.a);
    }

    // ---- the main parents
    let main = mainA;
    const other = now.get(mainB) || mainB;
    if (!mainA) main = other;
    else if (other && other !== mainA) {
      const names = (fid) => familyText(t, t.family(fid), true).split(' · ')[0], pedi = (fid) => t.childPedi(keep, fid);
      const r = ask({ key: 'parents', label: 'Main parents', a: names(mainA), b: names(other), pick: pedi(mainA) !== 'birth' && pedi(other) === 'birth' ? 'b' : 'a', options: either, note: 'Both sets of parents are kept.' });
      if (r === 'b') main = other;
    }
    for (const fc of a.famc) { if (a.famc.length > 1 && fc.fam === main) fc.primary = true; else delete fc.primary; }
    M.orderParents(a);

    if (d.meta.homePerson === drop) d.meta.homePerson = keep;
    d.bookmarks = uniq(d.bookmarks.map(x => (x === drop ? keep : x)));
    t._pruneMedia();
    t.touch(a);
  }

  const answer = (choices, q) => (q.options.some(o => o.value === (choices || {})[q.key]) ? choices[q.key] : q.pick);

  /** What merging would ask, and what would come of it, without changing the tree: { problem, questions, tree, person }. */
  function preview(t, keep, drop, choices) {
    const why = problem(t, keep, drop), questions = [];
    if (why) return { problem: why, questions };
    const scratch = new M.Tree(copy(t.data));
    try { run(scratch, keep, drop, (q) => { questions.push(q); return answer(choices, q); }); }
    catch (e) { if (!e.forUser) throw e; return { problem: e.message, questions }; }
    return { problem: '', questions, tree: scratch, person: scratch.person(keep) };
  }

  /** Make person `drop` part of person `keep`, as one step that can be undone. */
  function people(t, keep, drop, choices) {
    const why = problem(t, keep, drop);
    if (why) throw Object.assign(new Error(why), { forUser: true });
    return t.change('Merge ' + t.displayName(drop) + ' into ' + (t.displayName(keep) === t.displayName(drop) ? 'one person' : t.displayName(keep)), () => run(t, keep, drop, (q) => answer(choices, q)));
  }

  const api = { problem, preview, people, eventText, finerDate, finerPlace };
  if (isNode) module.exports = api;
  else root.FT.Merge = api;
})(typeof window !== 'undefined' ? window : globalThis);
