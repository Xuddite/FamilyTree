/* reports/reports.js — the reports that are lists, tables and forms: family group sheet, descendant list, timeline, calendar.
 * Each takes a Report (see doc.js), the person it is about and the chosen options, and gives back { title, subtitle, blocks, sheets, info }. */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const M = isNode ? require('../model.js') : root.FT;
  const Dates = isNode ? require('../dates.js') : root.FT.Dates;
  const D = isNode ? require('./doc.js') : root.FT.Doc;
  const { sorry, join, bold, pageSize, plain } = D;
  const { eventLabel, happened, lifeEvents, ageText, pediLabel } = M;
  const { isParentPedi } = M.Tree;

  const thisYear = (rep) => +rep.opts.today.split(' ').pop();
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's');
  /** Is this child someone's own (or adopted), and not only a step- or foster child? */
  const ownChild = (t, c, id) => c.famc.some(fc => { const f = isParentPedi(fc.pedi) && t.family(fc.fam); return !!f && (f.husband === id || f.wife === id); });
  /** For a spreadsheet: the numbers of these sources, and a sheet with the list of them */
  const sourceNos = (cites) => cites.map(c => c.note).sort((a, b) => a - b).join(', ');
  const sourceSheet = (rep) => (rep.notes.length ? [{ name: 'Sources', cols: [{ title: 'No.', width: 8 }, { title: 'Source', width: 110 }], rows: rep.notes.map(x => [x.n, plain(x.runs)]) }] : []);

  // ---------- family group sheet ----------
  /** The families someone's sheet can be about: [{ fam, label }] */
  function familiesOf(rep, pid) {
    const t = rep.t, couple = (f) => [f.husband, f.wife].map(id => t.person(id)).filter(Boolean).map(p => rep.nameYears(p)).join(' & ');
    return [...t.spouseFamilies(pid).map(sf => ({ fam: sf.fam, label: sf.spouse ? 'With ' + rep.nameYears(sf.spouse) : 'With unknown spouse' })),
      ...t.parentFamilies(pid).map(pf => ({ fam: pf.fam, label: 'As a child: ' + (couple(pf.family) || 'unknown parents') }))];
  }

  function familySheet(rep, pid, o) {
    const t = rep.t, all = familiesOf(rep, pid), chosen = all.find(x => x.fam === o.family) || all[0];
    if (!chosen) throw sorry(rep.name(t.person(pid)) + ' has no spouse, children or parents recorded.');
    const f = t.family(chosen.fam), blocks = [], extra = [];
    const th = (text) => ({ runs: [text], th: true });
    const line = (label, e, more) => [th(label), { runs: [...(more ? [more] : []), rep.date(e), ...(e ? rep.cite(e.citations || []) : [])] }, [(e && e.place) || '']];
    const wide = (label, runs) => [th(label), { runs, span: 2 }];

    for (const slot of ['husband', 'wife']) {
      const p = t.person(f[slot]), sex = p ? p.sex : t.emptySlotSex(f, slot), rows = [];
      if (p) {
        const pf = t.primaryParents(p.id), others = t.spouseFamilies(p.id).filter(sf => sf.fam !== f.id);
        const name = t.primaryName(p), at = t.firstEvent(p, ['CHR', 'BAPM']), end = t.firstEvent(p, ['BURI', 'CREM']);
        rows.push([{ th: true, span: 3, cls: 'who', runs: [t.spouseLabel(p) + ': ', bold(rep.name(p)), ...rep.cite(name.citations || [], p.citations || [])] }]);
        rows.push(line('Birth', t.event(p, 'BIRT')), line(at ? eventLabel(at) : 'Christening', at), line('Death', t.event(p, 'DEAT')), line(end ? eventLabel(end) : 'Burial', end));
        for (const e of t.events(p, 'OCCU')) if (e.value) rows.push(line('Occupation', e, e.value + (e.date ? ', ' : '')));
        for (const [label, x] of [['Father', pf && pf.father], ['Mother', pf && pf.mother]]) rows.push(wide(x ? t.parentLabel(x) : label, [x ? rep.nameYears(x) : '']));
        if (others.length) rows.push(wide(others.length > 1 ? 'Other spouses' : 'Other spouse', join(others.map(sf => [rep.spouseName(sf) + (rep.marriage(sf.family) ? ', ' + rep.marriageMark(sf, true) : '')]), '; ')));
        extra.push(...(o.notes && p.notes.length ? [{ k: 'h', level: 3, runs: ['Notes about ' + rep.name(p)] }, ...rep.noteBlocks(p.notes, p.id)] : []));
      } else {
        rows.push([{ th: true, span: 3, cls: 'who', runs: [t.spouseLabel({ sex }) + ': unknown'] }]);
      }
      blocks.push({ k: 'table', cls: 'facts', cols: [3, 5, 8], rows });
    }

    const wed = f.events.filter(happened), marriages = wed.filter(e => e.type === 'MARR');
    blocks.push({ k: 'table', cls: 'facts', cols: [3, 5, 8], rows: [
      [{ th: true, span: 3, cls: 'who', runs: ['Marriage', ...rep.cite(f.citations || [])] }],
      ...(marriages.length ? marriages.map(e => line('Marriage', e)) : f.notMarried ? [wide('Marriage', ['Not married'])] : [line('Marriage', null)]),
      ...wed.filter(e => e.type !== 'MARR').map(e => line(eventLabel(e), e, e.value && e.value !== 'Y' ? e.value + (e.date ? ', ' : '') : '')),
    ] });

    blocks.push({ k: 'h', level: 2, runs: ['Children'] });
    const kids = t.children(f.id), two = (e) => ({ paras: [[rep.date(e), ...(e ? rep.cite(e.citations || []) : [])], [(e && e.place) || '']] });
    if (kids.length) {
      blocks.push({ k: 'table', cls: 'grid', cols: [1.4, 1.5, 6.6, 6, 6, 7], head: ['No.', 'Sex', 'Name', 'Birth', 'Death', 'Spouse and marriage'].map(th),
        rows: kids.map((c, i) => {
          const link = pediLabel(t.childPedi(c.id, f.id));
          return [[String(i + 1)], [c.sex === 'U' ? '' : c.sex], { runs: [bold(rep.name(c)), link ? ' (' + link + ')' : ''] }, two(t.birth(c)), two(t.death(c)),
            { paras: t.spouseFamilies(c.id).flatMap(sf => [[rep.spouseName(sf), ...rep.cite((rep.marriage(sf.family) || {}).citations || [])], ...(rep.marriage(sf.family) ? [[rep.datePlace(rep.marriage(sf.family))]] : [])]) }];
        }) });
    } else blocks.push({ k: 'p', cls: 'muted', runs: ['No children recorded.'] });

    if (o.notes && f.notes.length) blocks.push({ k: 'h', level: 3, runs: ['Notes about this family'] }, ...rep.noteBlocks(f.notes, f.id));
    blocks.push(...extra, ...rep.sourceList());
    return { title: 'Family Group Sheet', subtitle: t.ownerName(f.id, (id) => rep.nameYears(t.person(id))), name: 'Family group sheet - ' + t.ownerName(f.id, (id) => rep.name(t.person(id))), blocks, info: plural(kids.length, 'child', 'children') };
  }

  // ---------- descendant list ----------
  function descendantList(rep, pid, o) {
    const t = rep.t, blocks = [], rows = [], places = t.descendantPlaces(pid, o.gens);
    let deepest = 1;
    const year = (e) => rep.date(e);
    const visit = (p, number, gen, tag) => {
      const cites = [...rep.cite(p.citations || [], t.primaryName(p).citations || [], ...p.events.filter(e => /^(BIRT|CHR|BAPM|DEAT|BURI|CREM)$/.test(e.type)).map(e => e.citations || []))];
      const own = places.get(p.id).number, again = own !== number && own, fams = t.spouseFamilies(p.id), vitals = rep.vitals(p, o.places);
      const main = [number + ' ', bold(rep.name(p)), tag ? ' (' + tag + ')' : '', vitals ? ', ' + vitals : ''];
      deepest = Math.max(deepest, gen);
      if (again) { // their own children are listed there
        blocks.push({ k: 'item', level: gen - 1, runs: [...main, ' (see ', { t: again, to: 'd' + again }, ')'] });
        rows.push([number, gen, rep.name(p), p.sex, '', '', '', '', 'See ' + again, '']);
        return;
      }
      blocks.push({ k: 'item', level: gen - 1, id: 'd' + number, runs: [...main, ...cites] });
      const b = t.birth(p), d = t.death(p);
      rows.push([number, gen, rep.name(p), p.sex, year(b), (b && b.place) || '', year(d), (d && d.place) || '',
        fams.map(sf => rep.spouseName(sf) + (rep.marriage(sf.family) ? ' (' + rep.marriageMark(sf) + ')' : '')).join('; ')]);
      const row = rows[rows.length - 1], used = [...cites];
      let n = 0;
      for (const sf of fams) {
        const e = rep.marriage(sf.family), own = sf.spouse ? rep.vitals(sf.spouse, o.places) : '', when = o.places ? rep.datePlace(e) : rep.date(e);
        if (o.spouses) {
          const its = rep.cite((e && e.citations) || [], sf.family.citations || []);
          used.push(...its.filter(x => !used.some(y => y.note === x.note)));
          blocks.push({ k: 'item', level: gen - 1, spouse: true, runs: [rep.marriageMark(sf, true).split(' ')[0] + ' ', bold(rep.spouseName(sf)), when ? ' (' + when + ')' : '', own ? ', ' + own : '',
            t.events(sf.family, 'DIV').some(happened) ? '; divorced' : '', ...its] });
        }
        const kids = rep.kids(p.id, sf.fam);
        if (gen < o.gens) for (const c of kids) visit(c, number + '.' + (++n), gen + 1, pediLabel(t.childPedi(c.id, sf.fam)));
        else if (kids.length) blocks.push({ k: 'item', level: gen, runs: [plural(kids.length, 'child', 'children') + ' not shown'], muted: true });
      }
      row.push(sourceNos(used));
    };
    visit(t.person(pid), '1', 1, '');
    blocks.push(...rep.sourceList());
    return { title: 'Descendants of ' + rep.name(t.person(pid)), subtitle: t.lifespan(pid), blocks,
      info: `${plural(places.size, 'person', 'people')}, ${plural(deepest, 'generation')}`,
      sheets: [{ name: 'Descendants', cols: [['No.', 12], ['Generation', 11], ['Name', 34], ['Sex', 6], ['Born', 18], ['Birthplace', 34], ['Died', 18], ['Place of death', 34], ['Spouses', 50], ...(rep.notes.length ? [['Sources', 12]] : [])].map(([title, width]) => ({ title, width })), rows: rep.notes.length ? rows : rows.map(r => r.slice(0, -1)) }, ...sourceSheet(rep)] };
  }

  // ---------- timeline ----------
  const SEXED = { son: ['son', 'daughter', 'child'], brother: ['brother', 'sister', 'sibling'], father: ['father', 'mother', 'parent'], husband: ['husband', 'wife', 'spouse'] };
  const wordFor = (what, p) => SEXED[what][p.sex === 'M' ? 0 : p.sex === 'F' ? 1 : 2];

  /** Bars for the lives of someone and their close family on one scale of years, or null if nobody has a year of birth */
  function lifeBars(rep, pid, width, tall, nowYear) {
    const t = rep.t, rows = [], year = (e) => (e && Dates.year(e.date)) || null;
    const add = (group, p) => { if (p && !rows.some(r => r.p === p)) rows.push({ group, p }); };
    const pf = t.primaryParents(pid);
    add('', t.person(pid));
    if (pf) { add('Parents', pf.father); add('Parents', pf.mother); }
    for (const sf of t.spouseFamilies(pid)) add('Spouses', sf.spouse);
    for (const s of t.siblingList(pid)) add('Brothers and sisters', s.person);
    for (const c of t.allChildren(pid)) add('Children', c);
    for (const r of rows) {
      r.from = year(t.birth(r.p));
      const d = year(t.death(r.p)), open = t.hasDied(r.p) || !t.isLiving(r.p, nowYear);
      // Died, but that is private: only their birth is marked, as neither a bar up to now nor one for a death would be right
      r.to = d || (r.from && !open ? (t.dead && t.dead.has(r.p.id) ? r.from : nowYear) : null);
      r.vague = !!r.from && !r.to; // died, but nobody knows when
      if (r.vague) r.to = r.from + 5;
    }
    const known = rows.filter(r => r.from && r.to >= r.from);
    if (!known.length) return null;
    const first = Math.min(...known.map(r => r.from)), last = Math.max(...known.map(r => r.to)), step = [5, 10, 20, 25, 50, 100, 200, 500].find(s => (last - first) / s <= 9) || 1000;
    const lo = Math.floor(first / step) * step, hi = Math.max(Math.ceil(last / step) * step, lo + step);
    const names = Math.min(58, width * 0.32), heads = rows.filter((r, i) => r.group && r.group !== (rows[i - 1] || {}).group).length;
    const rh = Math.min(5.4, (tall - 12) / (rows.length + heads)), x = (y) => names + (y - lo) / (hi - lo) * (width - names - 4), shapes = [];
    const h = 6 + rh * (rows.length + heads) + 2;
    for (let y = lo; y <= hi; y += step) shapes.push({ k: 'line', x1: x(y), y1: 5, x2: x(y), y2: h - 1, stroke: '#d5d5d5', sw: 0.2 }, { k: 'text', x: x(y), y: 3.6, size: 2.7, text: Dates.yearText(y || 1), anchor: 'middle', fill: '#555' });
    let at = 6, group = '';
    for (const r of rows) {
      if (r.group && r.group !== group) { shapes.push({ k: 'text', x: 0, y: at + rh * 0.75, size: rh * 0.5, text: r.group, fill: '#555', bold: true }); at += rh; group = r.group; }
      shapes.push({ k: 'text', x: 0, y: at + rh * 0.68, size: rh * 0.56, text: rep.name(r.p), max: names - 2, bold: r.p.id === pid });
      if (r.from && r.to >= r.from) {
        shapes.push({ k: 'rect', x: x(r.from), y: at + rh * 0.17, w: Math.max(0.6, x(r.to) - x(r.from)), h: rh * 0.62, fill: r.p.sex === 'M' ? '#7d9fc4' : r.p.sex === 'F' ? '#cc8ba8' : '#a3a7ad', stroke: r.vague ? '#555' : 'none', dash: r.vague });
        const label = t.lifespan(r.p), inside = x(r.to) - x(r.from) > 20;
        shapes.push({ k: 'text', x: inside ? x(r.from) + 1.2 : Math.min(x(r.to) + 1, width - 18), y: at + rh * 0.65, size: rh * 0.48, text: label, fill: '#111' });
      }
      at += rh;
    }
    return { k: 'chart', w: width, h, shapes, label: 'Lifespans of close family' };
  }

  function timeline(rep, pid, o, page) {
    const t = rep.t, p = t.person(pid), birth = t.birth(p), list = lifeEvents(t, pid).filter(x => happened(x.e));
    const said = (e) => [e.value && e.value !== 'Y' ? e.value : '', e.cause ? 'Cause: ' + e.cause : ''].filter(Boolean).join('. ');
    const rows = list.map(x => ({ key: x.k, e: x.e, what: !x.fam ? eventLabel(x.e) : eventLabel(x.e) + (/^(MARR|ENGA)$/.test(x.e.type) ? ` to ${rep.spouseName(x.fam)}` : ` (with ${rep.spouseName(x.fam)})`), own: true, more: said(x.e) }));
    if (o.family) {
      const from = birth ? Dates.sortKey(birth.date) : null, d = t.death(p), to = d ? Dates.sortKey(d.date) : null;
      const add = (who, what, types) => { for (const type of types) for (const e of t.events(who, type)) {
        const key = Dates.sortKey(M.sortDate(e));
        if (key == null || (from != null && key < from) || (to != null && key > to)) continue;
        rows.push({ key, e, what: `${eventLabel(e)} of ${wordFor(what, who)}, ${rep.name(who)}`, more: '' });
      } };
      const pf = t.primaryParents(pid);
      for (const x of pf ? [pf.father, pf.mother] : []) if (x) add(x, 'father', ['DEAT']);
      for (const s of t.siblingList(pid)) if (s.kind === 'full' || s.kind === 'half') add(s.person, 'brother', ['BIRT', 'DEAT']);
      for (const sf of t.spouseFamilies(pid)) if (sf.spouse) add(sf.spouse, 'husband', ['DEAT']);
      for (const c of t.allChildren(pid)) if (ownChild(t, c, pid)) add(c, 'son', ['BIRT', 'DEAT']);
      rows.forEach((x, i) => { x.i = i; });
      rows.sort((a, b) => (a.key === b.key ? a.i - b.i : a.key < b.key ? -1 : 1));
    }
    const age = (e) => (birth && e !== birth && e.type !== 'BIRT' ? ageText(birth.date, e.date).replace('aged ', '') : '');
    // Someone else's birth or death isn't an age of their own, but how old this person was then
    const ageAt = (x) => (x.own ? age(x.e) : birth ? ageText(birth.date, x.e.date).replace('aged ', '') : '');
    const blocks = [], { pw, ph } = pageSize(page), bars = o.chart && lifeBars(rep, pid, pw, ph * 0.8, thisYear(rep));
    if (bars) blocks.push(bars);
    if (rows.length) {
      blocks.push({ k: 'table', cls: 'grid', cols: [5, 2, 8, 8], head: ['Date', 'Age', 'Event', 'Place'].map(x => ({ runs: [x], th: true })),
        rows: rows.map(x => [[rep.date(x.e)], [ageAt(x)], { paras: [[x.own ? bold(x.what) : x.what, ...rep.cite(x.own ? x.e.citations || [] : [])], ...(x.more ? [[x.more]] : []), ...(o.notes && x.own && x.e.note ? [rep.noteRuns(x.e.note, '\n', pid).map(r => ({ t: r.t || r, i: true, b: r.b }))] : [])] }, [x.e.place || '']]) });
    } else blocks.push({ k: 'p', cls: 'muted', runs: ['No events recorded.'] });
    blocks.push(...rep.sourceList());
    const notes = o.notes, cited = rep.notes.length > 0;
    return { title: 'Timeline of ' + rep.name(p), subtitle: t.lifespan(p), blocks, info: plural(rows.length, 'event'),
      sheets: [{ name: 'Timeline', cols: [['Date', 20], ['Age', 8], ['Event', 44], ['Details', 30], ['Place', 40], ...(notes ? [['Notes', 50]] : []), ...(cited ? [['Sources', 12]] : [])].map(([title, width]) => ({ title, width })),
        rows: rows.map(x => [rep.date(x.e), ageAt(x), x.what, x.more, x.e.place || '', ...(notes ? [x.own && x.e.note ? plain(rep.noteRuns(x.e.note, '\n', pid)) : ''] : []), ...(cited ? [x.own ? sourceNos(rep.cite(x.e.citations || [])) : ''] : [])]) }, ...sourceSheet(rep)] };
  }

  // ---------- calendar ----------
  /** Everyone descended from the same people as this person, with those people themselves; or only their own descendants */
  function kin(t, pid, own) {
    const found = new Set(own ? [pid] : t._ancestry(pid, false).keys()), todo = [...found];
    while (todo.length) {
      const id = todo.pop();
      for (const c of t.allChildren(id)) if (!found.has(c.id) && ownChild(t, c, id)) { found.add(c.id); todo.push(c.id); }
    }
    return found;
  }

  /** Birthdays and wedding anniversaries: [{ month, day, year, what: 'birth' or 'marriage', people }] */
  function calendarDates(rep, pid, o) {
    const t = rep.t, out = [], who = o.who === 'all' ? null : kin(t, pid, o.who === 'descendants');
    const day = (e) => e && Dates.monthDay(e.date);
    const wanted = (id) => !who || who.has(id) || t.spouseFamilies(id).some(sf => sf.spouse && who.has(sf.spouse.id));
    const alive = new Map(), living = (p) => { if (!alive.has(p.id)) alive.set(p.id, !(t.dead && t.dead.has(p.id)) && t.isLiving(p, thisYear(rep))); return alive.get(p.id); };
    if (o.birthdays) for (const p of t.people()) {
      const d = day(t.event(p, 'BIRT'));
      if (d && (!o.living || living(p)) && wanted(p.id)) out.push(Object.assign(d, { what: 'birth', people: [p] }));
    }
    if (o.anniversaries) for (const id of t.familyIds()) {
      const f = t.family(id), a = t.person(f.husband), b = t.person(f.wife), d = day(t.event(f, 'MARR'));
      if (!d || !a || !b || ['DIV', 'ANUL', 'SEP'].some(type => t.events(f, type).some(happened)) || (o.living && !(living(a) && living(b))) || !(wanted(a.id) || wanted(b.id))) continue;
      out.push(Object.assign(d, { what: 'marriage', people: [a, b] }));
    }
    return out.filter(x => x.year == null || x.year <= o.year);
  }

  function calendar(rep, pid, o, page) {
    const dates = calendarDates(rep, pid, o), leap = new Date(o.year, 1, 29).getMonth() === 1, first = o.weekStart === 'monday' ? 1 : 0;
    const years = (x) => (o.ages && x.year != null && o.year > x.year ? o.year - x.year : null);
    const says = (x) => {
      const n = years(x), names = x.people.map(p => rep.name(p)).join(' & '), feb = x.month === 2 && x.day === 29 && !leap ? ' (born 29 Feb)' : '';
      return x.what === 'birth' ? names + (n === null ? '' : ` (${n})`) + feb : names + (n === null ? '' : ` (${plural(n, 'year')})`) + feb.replace('born', 'married');
    };
    for (const x of dates) x.on = x.month === 2 && x.day === 29 && !leap ? 28 : x.day; // there is no 29 February that year
    dates.sort((a, b) => a.month - b.month || a.on - b.on || (a.what < b.what ? -1 : a.what > b.what ? 1 : 0) || (a.year || 9999) - (b.year || 9999));
    const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((x, i, all) => all[(i + first) % 7]), blocks = [], { ph } = pageSize(page);
    for (let m = 1; m <= 12; m++) {
      const lead = (new Date(o.year, m - 1, 1).getDay() - first + 7) % 7, days = new Date(o.year, m, 0).getDate(), rows = [];
      for (let d = 1 - lead; d <= days; d += 7) {
        rows.push(Array.from({ length: 7 }, (_, i) => {
          const n = d + i, on = dates.filter(x => x.month === m && x.on === n);
          return n < 1 || n > days ? { runs: [], cls: 'off' } : { paras: [[bold(String(n))], ...on.map(x => [x.what === 'marriage' ? { t: says(x), i: true } : says(x)])] };
        }));
      }
      if (m > 1) blocks.push({ k: 'break' });
      blocks.push({ k: 'h', level: 2, runs: [Dates.MONTH_NAMES[m - 1] + ' ' + o.year], cls: 'month' });
      blocks.push({ k: 'table', cls: 'calendar', cols: [1, 1, 1, 1, 1, 1, 1], head: names.map(x => ({ runs: [x], th: true })), rows, rowHeight: (ph - 24) / rows.length });
    }
    return { title: 'Family Calendar ' + o.year, noTitle: true, blocks, info: `${plural(dates.filter(x => x.what === 'birth').length, 'birthday')}, ${plural(dates.filter(x => x.what === 'marriage').length, 'anniversary', 'anniversaries')}`,
      sheets: [{ name: 'Calendar ' + o.year, cols: [['Month', 12], ['Day', 6], ['Occasion', 14], ['Name', 46], ['Year', 8], ['Years in ' + o.year, 14]].map(([title, width]) => ({ title, width })),
        rows: dates.map(x => [Dates.MONTH_NAMES[x.month - 1], x.day, x.what === 'birth' ? 'Birthday' : 'Anniversary', x.people.map(p => rep.name(p)).join(' & '), x.year == null ? '' : x.year, x.year == null ? '' : o.year - x.year]) }] };
  }

  const api = { plural, familiesOf, familySheet, descendantList, timeline, lifeBars, calendar, calendarDates, kin };
  if (isNode) module.exports = api;
  else root.FT.Reports = api;
})(typeof window !== 'undefined' ? window : globalThis);
