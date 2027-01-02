/* views/common.js — pieces shared by several views. */
(function (root) {
  'use strict';
  const FT = root.FT;
  FT.Views = FT.Views || {};
  const { h, nameText } = FT.UI;
  const { lifeEvents, pediLabel, ageText } = FT;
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
    if (!parts.length) parts.push(h('span.muted', 'no details'));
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

  /** A photo as a picture, or a stand-in saying what it is or why it can't be shown (file missing, or not a picture type). */
  function photoImg(app, rec, cls) {
    const MF = FT.MediaFiles;
    const box = (why) => h('div.photo-missing.' + cls, { title: MF.toPath(rec.file) }, h('span', why), h('small', MF.name(rec.file)));
    const url = FT.Storage.photoUrl(rec.file);
    if (MF.kind(rec) !== 'photo') return fileBox(rec, cls);
    if (!url) return box(FT.Storage.isNative ? 'No file' : 'Photo');
    if (rec.form && !MF.viewable(rec.form)) return box('No preview available');
    const img = h('img.' + cls, { src: url, alt: rec.title || MF.name(rec.file), title: rec.title || '' });
    img.addEventListener('error', () => img.replaceWith(box('File not found')));
    return img;
  }

  const KINDS = { document: 'Document', sound: 'Sound', video: 'Video' };
  /** A document, sound or video among the photos: what sort of file it is, and its name */
  function fileBox(rec, cls) {
    const MF = FT.MediaFiles, kind = MF.kind(rec), name = MF.name(rec.file);
    return h('div.photo-missing.file-box.' + cls, { title: MF.toPath(/^data:/.test(rec.file) ? name : rec.file) },
      h('b', kind === 'document' ? '' : h('span', { 'aria-hidden': 'true' }, '▶ '), MF.ext551(rec.form, rec.file).toUpperCase() || KINDS[kind]), h('span', KINDS[kind]), rec.title === name ? null : h('small', name));
  }
  /** Something to play, or for a document (or a sound or video that can't be played here) its box */
  function player(app, rec) {
    const kind = FT.MediaFiles.kind(rec), url = FT.Storage.photoUrl(rec.file), box = fileBox(rec, 'photo-large');
    if (kind === 'document' || !url) return box;
    const el = h(kind === 'video' ? 'video.photo-large' : 'audio.sound', { src: url, controls: true, preload: 'metadata', 'aria-label': rec.title || FT.MediaFiles.name(rec.file) });
    el.addEventListener('error', () => { box.append(h('span', 'This file wasn\'t found, or can\'t be played here. Try "Open in default app".')); el.replaceWith(box); });
    return el;
  }

  /** For a view with a map or chart (.tree): buttons for what is folded away when there is little height (.tree-pop, see app.css). Returns
   * button(name, label, on), to be made again whenever its heading is. name: options or key; on: something other than usual is chosen there. */
  function folds(host) {
    const draw = () => { for (const b of host.querySelectorAll('.tree-fold')) b.setAttribute('aria-expanded', String(host.dataset.open === b.dataset.fold)); };
    const close = () => { if (!host.dataset.open) return false; delete host.dataset.open; draw(); return true; };
    host.addEventListener('pointerdown', (e) => { if (!e.target.closest('.tree-fold, .tree-pop')) close(); });
    host.addEventListener('keydown', (e) => {
      const b = e.key === 'Escape' && [...host.querySelectorAll('.tree-fold')].find(x => x.dataset.fold === host.dataset.open);
      if (!b || !b.offsetParent || !close()) return; // (not folded now: Escape does what it always does)
      e.stopPropagation(); b.focus();
    });
    return (name, label, on) => h('button.btn.small.tree-fold' + (on ? '.primary' : ''), { type: 'button', 'data-fold': name, 'data-key': 'fold-' + name, 'aria-expanded': String(host.dataset.open === name), onclick: () => { if (host.dataset.open === name) close(); else { host.dataset.open = name; draw(); } } }, label);
  }

  FT.V = { folds, dateText, eventText, lifeEvents, vitalTable, pediLabel, addedParentLabel, childTags, ageText, MAIN_TYPES, photoImg, player };
})(window);
