/* views/common.js — pieces shared by several views. */
(function (root) {
  'use strict';
  const FT = root.FT;
  FT.Views = FT.Views || {};
  const { h, nameText } = FT.UI;
  const Dates = FT.Dates;

  /** An event's date, with its original wording if it has one: '24 Jun 1852 (“midsummer feast”)' */
  function dateText(ev) { return [Dates.display(ev.date), ev.datePhrase ? '(“' + ev.datePhrase + '”)' : ''].filter(Boolean).join(' '); }

  /** "17 Sep 1947 · Elmsworth, ON" as elements */
  function eventText(ev) {
    if (!ev) return null;
    const parts = [];
    const d = dateText(ev);
    if (d) {
      const p = Dates.parse(ev.date);
      parts.push(h('span', { title: p.kind === 'text' ? 'Not a recognised date' : null, class: p.kind === 'text' || !p.valid ? 'muted' : null }, d));
    }
    if (ev.value && ev.value !== 'Y') parts.push(h('span', (parts.length ? ' · ' : '') + ev.value));
    if (ev.place) parts.push(h('span.place', (parts.length ? ' · ' : '') + ev.place));
    if (!parts.length) parts.push(h('span.muted', 'yes, no details'));
    return parts;
  }

  /** Everything that happened to someone, with their marriages and divorces, in order: [{ e, i, own, fam, ref }].
   * fam: for a family's event, that spouseFamilies entry. An event with no date goes by what it is. */
  function lifeEvents(t, pid) {
    const p = t.person(pid), b = t.birth(p), dEv = t.event(p, 'DEAT');
    const evs = p.events.map((e, i) => ({ e, i, own: true, ref: { owner: pid, part: 'event', index: i } }));
    for (const sf of t.spouseFamilies(pid)) {
      sf.family.events.forEach((e, i) => evs.push({ e, fam: sf, own: false, ref: { owner: sf.fam, part: 'event', index: i } }));
    }
    const bKey = b ? Dates.sortKey(FT.sortDate(b)) : null, dKey = dEv ? Dates.sortKey(FT.sortDate(dEv)) : null;
    // "Buried 1954" with a death on 18 Sep 1954: the less exact date fits after it, though it sorts to the start of the year
    const fitsAfter = (e, main) => {
      const x = Dates.parse(FT.sortDate(e)), y = Dates.parse(FT.sortDate(main)), a = x.kind === 'simple' && /^(ABT)?$/.test(x.qual) && x.d1, b2 = y.kind === 'simple' && y.d1;
      return !!a && !!b2 && !a.day && a.year === b2.year && (!a.month || a.month === b2.month);
    };
    const keyOf = (e) => {
      const k = Dates.sortKey(FT.sortDate(e));
      if (['CHR', 'BAPM'].includes(e.type) && bKey != null && (k == null || (k < bKey && fitsAfter(e, b)))) return bKey + 0.001;
      if (['BURI', 'CREM'].includes(e.type) && dKey != null && (k == null || (k < dKey && fitsAfter(e, dEv)))) return dKey + 0.001;
      if (k != null) return k;
      if (e.type === 'BIRT' && bKey != null) return bKey + 0.001;
      if (e.type === 'DEAT' && dKey != null) return dKey + 0.001;
      if (e.type === 'BIRT') return -Infinity;
      return Infinity;
    };
    evs.forEach(x => { x.k = keyOf(x.e); });
    return evs.sort((a, b2) => (a.k === b2.k ? 0 : a.k < b2.k ? -1 : 1) || (a.own === b2.own ? (a.i || 0) - (b2.i || 0) : a.own ? -1 : 1));
  }

  // Labels come from FT.eventLabel so every screen names events the same way (Birth, Marriage, Separation...).
  const MAIN_TYPES = ['BIRT', 'CHR', 'BAPM', 'DEAT', 'BURI', 'CREM'].map(type => [type, FT.eventLabel({ type })]);

  /** Small table of birth/christening/death/burial. */
  function vitalTable(app, p, all) {
    const t = app.tree;
    const rows = [];
    for (const [type, label] of MAIN_TYPES) {
      const ev = t.event(p, type);
      if (ev) rows.push(h('tr', h('th', label), h('td', eventText(ev))));
      else if (all && (type === 'BIRT' || type === 'DEAT')) rows.push(h('tr', h('th', label), h('td.muted', '—')));
    }
    return h('table.facts', rows);
  }

  function pediLabel(pedi) {
    if (!pedi || pedi === 'birth') return '';
    return { adopted: 'adopted', foster: 'foster', sealing: 'sealed', step: 'step' }[pedi] || pedi;
  }

  /** "Step-father", "Foster mother", "Father (guardian)": a parent who isn't a birth or adoptive one */
  function addedParentLabel(app, a) {
    const word = app.tree.parentLabel(a.parent);
    return a.pedi === 'step' ? 'Step-' + word.toLowerCase() : a.pedi === 'foster' ? 'Foster ' + word.toLowerCase() : word + ' (' + pediLabel(a.pedi) + ')';
  }

  /** Tags beside a child listed in family fid, seen from parentIds: how the child is linked, and any step or foster
   * parent. A child of one of these parents gets "Step-father: ..." rather than a bare "step", which reads as if
   * they were that parent's step-child. */
  function childTags(app, c, fid, parentIds) {
    const t = app.tree, added = [];
    for (const id of parentIds) for (const a of t.addedParents(c.id, id)) if (!added.some(x => x.fam === a.fam)) added.push(a);
    const pedi = added.some(a => a.fam === fid) ? '' : pediLabel(t.childPedi(c.id, fid));
    return [pedi ? h('span.tagpill', pedi) : null,
      added.map(a => h('span.tagpill', addedParentLabel(app, a) + ': ' + nameText(t, a.parent)))];
  }

  /** Age text like "aged 72" or "aged abt 72" */
  function ageText(from, to) {
    const a = Dates.ageBetween(from, to);
    if (!a || a.years < 0) return '';
    return 'aged ' + (a.approx ? 'abt ' : '') + a.years;
  }

  /** A photo as a picture, or a stand-in saying why it can't be shown (file missing, or not a picture type). */
  function photoImg(app, rec, cls) {
    const MF = FT.MediaFiles;
    const box = (why) => h('div.photo-missing.' + cls, { title: MF.toPath(rec.file) }, h('span', why), h('small', MF.name(rec.file)));
    const url = FT.Storage.photoUrl(rec.file);
    if (!url) return box(FT.Storage.isNative ? 'No file' : 'Photo');
    if (rec.form && !MF.viewable(rec.form)) return box('Can\'t show this kind of file here');
    const img = h('img.' + cls, { src: url, alt: rec.title || MF.name(rec.file), title: rec.title || '' });
    img.addEventListener('error', () => img.replaceWith(box('File not found')));
    return img;
  }

  FT.V = { dateText, eventText, lifeEvents, vitalTable, pediLabel, addedParentLabel, childTags, ageText, MAIN_TYPES, photoImg };
})(window);
