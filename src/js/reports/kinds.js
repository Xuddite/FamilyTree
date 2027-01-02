/* reports/kinds.js — every report there is, with the options it has, and the one way to make one: build().
 * The options chosen are remembered on people's computers by the names used here, so keep them. */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const Dates = isNode ? require('../dates.js') : root.FT.Dates;
  const D = isNode ? require('./doc.js') : root.FT.Doc;
  const R = isNode ? require('./reports.js') : root.FT.Reports;
  const { narrative } = isNode ? require('./narrative.js') : root.FT.Narrative;
  const Charts = isNode ? require('./charts.js') : root.FT.Charts;

  // An option: { key, label, std, values: [[value, label], ...] } to choose from, { std: true or false } to switch on or off,
  // { number: [lowest, highest], std }, or { family: true }: one of the person's families. when(o): does it count with these others?
  const gens = (key, most, std, label) => ({ key, label: label || 'Generations', std, values: [...Array.from({ length: most }, (_, i) => [i + 1, String(i + 1)]), [99, 'All']] });
  const NOTES = { key: 'notes', label: 'Include notes', std: false }, SOURCES = { key: 'sources', label: 'Include sources', std: true };
  const turn = (std, auto) => ({ key: 'turn', label: 'Orientation', std, values: [...(auto ? [['auto', 'Automatic']] : []), ['portrait', 'Portrait'], ['landscape', 'Landscape']] });
  const up = (o) => o.type !== 'descendants', down = (o) => o.type === 'descendants' || o.type === 'hourglass';

  const KINDS = [
    { key: 'family', label: 'Family group sheet', make: R.familySheet, options: [{ key: 'family', label: 'Family', family: true }, NOTES, SOURCES, turn('portrait')] },
    { key: 'pedigree', label: 'Pedigree chart', make: Charts.pedigreeChart, options: [gens('gens', 12, 5), { key: 'perPage', label: 'Generations per page', std: 5, values: [[4, '4'], [5, '5']] }, turn('landscape')] },
    { key: 'descendants', label: 'Descendant list', make: R.descendantList, options: [gens('gens', 12, 4), { key: 'spouses', label: 'Include spouses', std: true }, { key: 'places', label: 'Include places', std: true }, SOURCES, turn('portrait')] },
    { key: 'narrative', label: 'Narrative report', make: narrative, options: [{ key: 'who', label: 'Include', std: 'descendants', values: [['descendants', 'Descendants'], ['ancestors', 'Ancestors'], ['person', 'This person only']] },
      Object.assign(gens('gens', 12, 4), { when: (o) => o.who !== 'person' }), NOTES, SOURCES, turn('portrait')] },
    { key: 'timeline', label: 'Timeline', make: R.timeline, options: [{ key: 'chart', label: 'Include lifespan chart', std: true }, { key: 'family', label: 'Include family events', std: true }, NOTES, SOURCES, turn('portrait')] },
    { key: 'calendar', label: 'Calendar', make: R.calendar, showsLiving: true, anyone: (o) => o.who === 'all', options: [{ key: 'year', label: 'Year', number: [1900, 2200], std: (year, month) => (month === 12 ? year + 1 : year) },
      { key: 'who', label: 'People', std: 'all', values: [['all', 'Everyone'], ['relatives', 'Blood relatives and spouses'], ['descendants', 'Descendants and spouses']] },
      { key: 'birthdays', label: 'Include birthdays', std: true }, { key: 'anniversaries', label: 'Include anniversaries', std: true }, { key: 'living', label: 'Living people only', std: true }, { key: 'ages', label: 'Show ages and years', std: true },
      { key: 'weekStart', label: 'Week starts on', std: 'sunday', values: [['sunday', 'Sunday'], ['monday', 'Monday']] }, turn('landscape')] },
    { key: 'wall', label: 'Box, fan and wall charts', make: Charts.wallChart, options: [
      { key: 'type', label: 'Chart type', std: 'ancestors', values: [['ancestors', 'Ancestors'], ['descendants', 'Descendants'], ['hourglass', 'Hourglass'], ['bowtie', 'Bow tie'], ['fan', 'Fan']] },
      Object.assign(gens('up', 12, 5, 'Generations of ancestors'), { when: up }), Object.assign(gens('gens', 12, 4, 'Generations of descendants'), { when: down }),
      { key: 'angle', label: 'Fan angle', std: 180, values: [[180, '180° (half circle)'], [270, '270°'], [360, '360° (full circle)']], when: (o) => o.type === 'fan' },
      { key: 'across', label: 'Direction', std: true, values: [[true, 'Horizontal'], [false, 'Vertical']], when: (o) => !['fan', 'bowtie'].includes(o.type) },
      { key: 'detail', label: 'Details', std: 'years', values: [['names', 'Names only'], ['years', 'Names and years'], ['full', 'Names, dates and places']] },
      { key: 'spouses', label: 'Include spouses', std: true, when: down },
      { key: 'colors', label: 'Colours', std: 'branch', values: [['none', 'None'], ['sex', 'By sex'], ['branch', 'By family branch']] },
      { key: 'fit', label: 'Size', std: 'page', values: [['page', 'Fit to one page'], ['sheets', 'Multiple sheets'], ['single', 'One large page']] },
      { key: 'scale', label: 'Scale (%)', number: [10, 500], std: 100, when: (o) => o.fit !== 'page' }, Object.assign(turn('auto', true), { when: (o) => o.fit !== 'single' })] },
  ];
  // anyone(o): this report isn't about one person. showsLiving: it is mostly about living people, so there is no way to hide them.
  const PAPER = { key: 'paper', label: 'Paper size', std: 'A4', values: Object.keys(D.PAPERS).map(k => [k, k]) };
  // For every report, except where it makes no sense
  const PRIVACY = [{ key: 'hideLiving', label: 'Hide details of living people', std: false }, { key: 'excludePrivate', label: 'Exclude everything marked private', std: true }];

  const kindOf = (key) => KINDS.find(k => k.key === key) || KINDS[0];
  /** The options of a report, those shared by all of them last */
  const optionsOf = (kind) => [...kind.options, PAPER, ...PRIVACY.filter(x => !(kind.showsLiving && x.key === 'hideLiving'))];
  /** Every option, from what was saved: the standard value for any that is missing or not allowed */
  function tidy(kind, saved, now) {
    const from = saved && typeof saved === 'object' ? saved : {}, date = now || new Date(), out = {};
    for (const x of optionsOf(kind)) {
      const v = Object.prototype.hasOwnProperty.call(from, x.key) ? from[x.key] : undefined;
      const good = x.family ? typeof v === 'string' : x.number ? Number.isInteger(v) && v >= x.number[0] && v <= x.number[1] : x.values ? x.values.some(([a]) => a === v) : typeof v === 'boolean';
      out[x.key] = good ? v : typeof x.std === 'function' ? x.std(date.getFullYear(), date.getMonth() + 1) : x.family ? '' : x.std;
    }
    return out;
  }

  /** Make a report. how: { name(tree, person), title: of the tree, units, today, shared(tree, options): the tree without what is to be left out }.
   * An error with forUser says why it can't be made. */
  function build(tree, key, pid, options, how) {
    how = how || {};
    const kind = kindOf(key), o = Object.assign(tidy(kind, options), { units: how.units }), t = (how.shared || D.treeFor)(tree, o);
    if (!t.person(pid) && !(kind.anyone && kind.anyone(o))) throw D.sorry(tree.person(pid) ? 'This person is marked private. Clear "Exclude everything marked private" to include them.' : 'Choose a person.');
    const rep = new D.Report(t, Object.assign({ sources: o.sources !== false }, how.name && { name: how.name }, how.today && { today: how.today }));
    const page = { paper: o.paper, landscape: o.turn === 'landscape' }, doc = kind.make(rep, pid, o, page);
    return Object.assign({ page, name: doc.title, footer: [how.title || t.meta.title, Dates.display(rep.opts.today)].filter(Boolean).join(' · ') }, doc);
  }

  const api = { KINDS, kindOf, optionsOf, tidy, build };
  if (isNode) module.exports = api;
  else root.FT.ReportKinds = api;
})(typeof window !== 'undefined' ? window : globalThis);
