/* views/common.js — pieces shared by several views. */
(function (root) {
  'use strict';
  const FT = root.FT;
  FT.Views = FT.Views || {};
  const { h } = FT.UI;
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

  FT.V = { dateText, eventText, vitalTable, pediLabel, ageText, MAIN_TYPES, photoImg };
})(window);
