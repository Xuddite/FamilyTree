/* reports/narrative.js — a family history in sentences, with numbered sources: someone with their descendants, with their
 * ancestors, or on their own. Everyone has a number and an entry; a name in a list of children leads to that entry. */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const M = isNode ? require('../model.js') : root.FT;
  const Dates = isNode ? require('../dates.js') : root.FT.Dates;
  const D = isNode ? require('./doc.js') : root.FT.Doc;
  const { plural } = isNode ? require('./reports.js') : root.FT.Reports;
  const { bold, listed, plain, pronouns } = D;
  const { eventLabel, happened, lifeEvents, ageText } = M;

  // ---------- dates and places in a sentence ----------
  /** " on 4 May 1850", " in 1850", " between 1850 and 1860", " around 1850"; '' if there is no date */
  function whenText(e) {
    const p = Dates.parse(e.date), one = (d) => Dates.display([d.day, d.month && Dates.MONTHS[d.month - 1], d.year == null ? '' : d.year + (d.dual ? '/' + String(d.dual).slice(-2) : '')].filter(Boolean).join(' '));
    const at = (d) => (d.day ? 'on ' : 'in ') + one(d), words = { ABT: 'around', EST: 'around', CAL: 'around', BEF: 'before', AFT: 'after' };
    const phrase = e.datePhrase ? ' (“' + e.datePhrase + '”)' : '';
    let s = '';
    if (p.kind === 'text') return ' (date given as “' + p.raw + '”)' + phrase;
    if (p.kind === 'simple') s = p.qual ? words[p.qual] + ' ' + one(p.d1) : at(p.d1);
    else if (p.kind === 'range') s = 'between ' + one(p.d1) + ' and ' + one(p.d2);
    else if (p.kind === 'period') s = [p.d1 && 'from ' + one(p.d1), p.d2 && (p.d1 ? 'to ' : 'until ') + one(p.d2)].filter(Boolean).join(' ');
    else if (p.kind === 'other') s = (p.qual ? words[p.qual] : p.days[0] === p.days[1] ? 'on' : 'in') + ' ' + Dates.display(e.date).replace(/^(abt|est|cal|bef|aft) /, '');
    return (s ? ' ' + s : '') + phrase;
  }
  const where = (e) => (e.place ? ' in ' + e.place : '');
  const stop = (runs) => (/[.!?]”?$/.test(plain(runs).trim()) ? runs : [...runs, '.']);

  // What is said of an event: the words after "He was" or "He", with the date and place after them
  const WAS = { BIRT: 'born', CHR: 'christened', BAPM: 'baptised', BURI: 'buried', CREM: 'cremated', CONF: 'confirmed', NATU: 'naturalised', ADOP: 'adopted', ORDN: 'ordained', BLES: 'blessed', CHRA: 'christened as an adult', CENS: 'recorded in a census' };
  const DID = { DEAT: 'died', GRAD: 'graduated', EMIG: 'emigrated', IMMI: 'immigrated', RETI: 'retired', WILL: 'made a will', FCOM: 'received first communion', RESI: 'lived', MILI: 'served in the military' };
  const HAD = { OCCU: 'occupation', RELI: 'religion', NATI: 'nationality', TITL: 'title', EDUC: 'education' };
  const ONCE = new Set(['BIRT', 'CHR', 'BAPM', 'DEAT', 'BURI', 'CREM']); // a second one is another account of the same thing

  /** One event as runs without the full stop, or null if there is nothing to say. who: the name to start with, or null for "He" */
  function sentence(rep, p, e, who, born, second) {
    const { he, his, many } = pronouns(p), value = e.value && e.value !== 'Y' ? e.value : '', when = whenText(e), place = where(e);
    const start = who || [he], was = !who && many ? ' were ' : ' was ', whose = who ? [...who, '’s '] : [his + ' '];
    if (second && ONCE.has(e.type)) return when || place ? ['Another record gives ' + his.toLowerCase() + ' ' + eventLabel(e).toLowerCase() + ' as' + when + place] : null;
    if (e.type === 'DEAT') {
      const age = born ? ageText(born.date, e.date).replace('abt', 'about').replace(/( about)? 0$/, ' under 1') : '';
      if (!when && !place) return [...start, ' died', ...(value ? [' (' + value + ')'] : ['; the date and place are not recorded'])];
      return [...start, ' died' + when + place + (age ? ', ' + age : '') + (value ? ' (' + value + ')' : '')];
    }
    if (HAD[e.type] && value) return [...whose, HAD[e.type] + when + place + ' was ' + value];
    if (e.type === 'RESI') return value || place ? [...start, ' lived' + (value ? ' at ' + value : '') + place + when] : when ? [...start, ' had a residence recorded' + when] : null;
    if (WAS[e.type] && !e.kind) return when || place || value || !['BIRT', 'CHR', 'BAPM'].includes(e.type) ? [...start, was + WAS[e.type] + when + place + (value ? ' (' + value + ')' : '')] : null;
    if (DID[e.type] && !e.kind) return [...start, ' ' + DID[e.type] + when + place + (value ? ' (' + value + ')' : '')];
    return [eventLabel(e) + (value ? ': ' + value : '') + (when || place ? (value ? ',' : '') + when + place : '')];
  }

  /** Put these source marks right after the last words, before the space that follows them */
  function markLast(runs, marks) {
    if (marks.length && runs[runs.length - 1] === ' ') runs.splice(-1, 1, ...marks, ' '); else runs.push(...marks);
    return runs;
  }

  /** The sentences about these events, each with its cause, note and sources */
  function sentences(rep, p, events, who, o) {
    const out = [], seen = new Set(), born = rep.t.birth(p);
    let name = who;
    for (const e of events) {
      if (!happened(e)) continue;
      const says = sentence(rep, p, e, name, born, seen.has(e.type));
      seen.add(e.type);
      if (!says) continue;
      if (name && says[0] === name[0]) name = null; // they have been named: "He" from now on
      out.push(...stop(says), ...rep.cite(e.citations || []), ' ');
      if (e.cause) out.push(...stop(['The cause of death was ' + e.cause]), ' ');
      if (o.notes && e.note) out.push(...stop(rep.noteRuns(e.note, ' ', p.events.includes(e) ? p.id : '')), ' ');
    }
    return out;
  }

  /** "He was the son of John Example and Mary Sample." */
  function parentage(rep, p, he, link) {
    const pf = rep.t.primaryParents(p.id), parents = pf ? [pf.father, pf.mother].filter(Boolean) : [];
    if (!parents.length) return [];
    const child = { M: 'son', F: 'daughter' }[p.sex] || 'child', kind = { adopted: 'adopted ', foster: 'foster ', step: 'step' }[pf.pedi] || '';
    const died = rep.t.dead && rep.t.dead.has(p.id); // also when their death is private and left out
    const is = !died && rep.t.livingStatus(p, rep.year) === 'living' ? (he.many ? 'are' : 'is') : he.many ? 'were' : 'was';
    return [he.he + ` ${is} the ${kind}${child} of `, ...listed(parents.map(x => [link(x)])), '.', ' '];
  }

  const CLOSING = { DIV: 'divorced', SEP: 'separated', ANUL: null };
  /** A marriage or partnership: who, when, how it ended, and what is known of the partner */
  function partnership(rep, p, sf, i, link, o) {
    const t = rep.t, f = sf.family, he = pronouns(p), wed = f.events.filter(e => e.type === 'MARR' && happened(e)), other = sf.spouse;
    const who = other ? [link(other)] : [t.children(sf.fam).length ? 'an unknown partner' : 'someone whose name is not recorded'], out = [];
    if (wed.length || (!f.notMarried && other)) {
      wed.concat(wed.length ? [] : [{}]).forEach((e, n) => {
        out.push(...stop([he.he + (n || (i && !n) ? ' also' : '') + ' married ', ...(n && other ? ['the same person again'] : who), whenText(e) + where(e)]), ...rep.cite(e.citations || []), ' ');
      });
    } else out.push(he.he + (i ? ' also' : '') + ' had ' + (['a relationship', 'a child'][t.children(sf.fam).length] || 'children') + ' with ', ...who, f.notMarried && other ? '; they were not married.' : '.', ' ');
    for (const e of f.events.filter(x => x.type !== 'MARR' && happened(x))) {
      out.push(...stop([CLOSING[e.type] ? 'They ' + CLOSING[e.type] + whenText(e) + where(e) : eventLabel(e) + (e.value && e.value !== 'Y' ? ': ' + e.value + ',' : '') + whenText(e) + where(e)]), ...rep.cite(e.citations || []), ' ');
    }
    markLast(out, rep.cite(f.citations || []));
    if (other && !o.told.has(other.id)) {
      o.told.add(other.id);
      const main = other.events.filter(e => ONCE.has(e.type)), order = lifeEvents(t, other.id).filter(x => x.own && main.includes(x.e)).map(x => x.e);
      out.push(...sentences(rep, other, order, [rep.name(other)], o), ...parentage(rep, other, pronouns(other), link));
    }
    return out;
  }

  const ROMAN = (n) => [[100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']].reduce((s, [v, r]) => { while (n >= v) { s += r; n -= v; } return s; }, '');

  /** Someone's whole entry. entry: { p, no }; numberOf: who else has one; o.kids(family id): list the children here? */
  function entryBlocks(rep, entry, numberOf, o) {
    const t = rep.t, { p, no } = entry, he = pronouns(p), blocks = [];
    const link = (x) => (numberOf.has(x.id) && x.id !== p.id ? { t: rep.name(x), to: 'p' + numberOf.get(x.id) } : rep.name(x));
    const years = t.lifespan(p);
    blocks.push({ k: 'h', level: 3, id: 'p' + no, runs: [(o.numbered ? no + '. ' : '') + rep.name(p) + (years ? ' (' + years + ')' : '')] });
    const name = t.primaryName(p), events = lifeEvents(t, p.id).filter(x => x.own).map(x => x.e);
    const own = sentences(rep, p, events, [bold(rep.name(p))], o), said = [...parentage(rep, p, he, link)];
    const others = [...new Set([...(p.nicks || []), ...p.names.filter(n => n !== name && n.type !== 'married').map(n => M.formatName(n))].map(x => x.trim()).filter(x => x && x !== M.formatName(name)))];
    const married = p.names.filter(n => n !== name && n.type === 'married').map(n => M.formatName(n)).filter(Boolean);
    if (others.length) said.push(...stop([he.he + (he.many ? ' were' : ' was') + ' also known as ', ...listed(others)]), ' ');
    if (married.length) said.push(...stop([he.his + ' married name was ', ...listed(married)]), ' ');
    if (p.neverMarried) said.push(he.he + ' never married.', ' ');
    if (p.description) said.push(...stop(['Description: ' + p.description.replace(/\s*\n\s*/g, ' ')]), ' ');
    const cites = rep.cite(name.citations || [], p.citations || []);
    const all = markLast([...own, ...said], cites);
    blocks.push({ k: 'p', runs: own.length ? all : [...stop([bold(rep.name(p))]), ' ', ...(said.length || cites.length ? all : ['No further details recorded.'])] });

    t.spouseFamilies(p.id).forEach((sf, i) => {
      const kids = rep.kids(p.id, sf.fam);
      blocks.push({ k: 'p', runs: partnership(rep, p, sf, i, link, o) });
      if (o.notes) blocks.push(...rep.noteBlocks(sf.family.notes, sf.family.id));
      if (!kids.length) return;
      if (o.listed.has(sf.fam)) { blocks.push({ k: 'p', cls: 'muted', runs: ['Their children are listed under ', link(sf.spouse), '.'] }); return; }
      o.listed.add(sf.fam);
      blocks.push({ k: 'p', keep: true, runs: [kids.length === 1 ? 'Their child:' : `Their ${kids.length} children:`].map(x => (sf.spouse ? x : x.replace('Their', he.his))) });
      kids.forEach((c, n) => {
        const linkKind = M.pediLabel(t.childPedi(c.id, sf.fam)), y = t.lifespan(c), at = numberOf.get(c.id);
        blocks.push({ k: 'item', level: 1, runs: [ROMAN(n + 1) + '. ', link(c), y ? ' (' + y + ')' : '', linkKind ? ', ' + linkKind : '', at && o.numbered ? ` – no. ${at}` : ''] });
      });
    });
    if (o.notes) blocks.push(...rep.noteBlocks(p.notes, p.id));
    return blocks;
  }

  const GENERATIONS = ['', 'Parents', 'Grandparents', 'Great-grandparents'];
  function ordinalUp(g) { return GENERATIONS[g] || `${g - 2}${['th', 'st', 'nd', 'rd'][(g - 2) % 100 > 10 && (g - 2) % 100 < 14 ? 0 : (g - 2) % 10] || 'th'} great-grandparents`; }

  /** The people to write about, a generation at a time: [[{ p, no }]] */
  function generations(rep, pid, o) {
    const t = rep.t, me = t.person(pid), numberOf = new Map([[pid, 1]]), out = [[{ p: me, no: 1 }]];
    while (o.who !== 'person' && out.length < o.gens) {
      const next = [];
      for (const { p, no } of out[out.length - 1]) {
        if (o.who === 'ancestors') { // numbered so that a father is twice his child's number, and a mother one more
          const pf = t.primaryParents(p.id);
          for (const [x, n] of pf ? [[pf.father, no * 2], [pf.mother, no * 2 + 1]] : []) if (x && !numberOf.has(x.id)) { numberOf.set(x.id, n); next.push({ p: x, no: n }); }
        } else for (const sf of t.spouseFamilies(p.id)) for (const c of rep.kids(p.id, sf.fam)) if (!numberOf.has(c.id)) { numberOf.set(c.id, numberOf.size + 1); next.push({ p: c, no: numberOf.size }); }
      }
      if (!next.length) break;
      out.push(next);
    }
    return { gens: out, numberOf };
  }

  function narrative(rep, pid, o) {
    const t = rep.t, name = rep.name(t.person(pid)), { gens, numberOf } = generations(rep, pid, o), blocks = [];
    rep.year = +rep.opts.today.split(' ').pop();
    const opts = Object.assign({}, o, { told: new Set(numberOf.keys()), listed: new Set(), numbered: numberOf.size > 1 });
    gens.forEach((list, g) => {
      if (gens.length > 1) blocks.push({ k: 'h', level: 2, runs: [o.who === 'ancestors' && g ? ordinalUp(g) : 'Generation ' + (g + 1)] });
      for (const entry of list) blocks.push(...entryBlocks(rep, entry, numberOf, opts));
    });
    if (o.who === 'ancestors' && gens.length > 1) blocks[0].runs = [name];
    blocks.push(...rep.sourceList());
    return { title: { descendants: 'Descendants of ' + name, ancestors: 'Ancestors of ' + name }[o.who] || name, subtitle: o.who === 'person' ? '' : 'Family history', name: 'Narrative - ' + name, blocks,
      info: `${plural(numberOf.size, 'person', 'people')}, ${plural(gens.length, 'generation')}` };
  }

  const api = { narrative, whenText };
  if (isNode) module.exports = api;
  else root.FT.Narrative = api;
})(typeof window !== 'undefined' ? window : globalThis);
