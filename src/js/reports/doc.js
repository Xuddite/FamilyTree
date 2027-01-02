/* reports/doc.js — what a report is made of, whatever it is saved as, and the wording that all reports share.
 *
 * A report is { title, subtitle, page, blocks, sheets }. Its blocks, in order:
 *   { k: 'h', level: 2 or 3, runs, id }        a heading; cls 'month' for a calendar's
 *   { k: 'p', runs, cls, id }                  a paragraph; cls 'muted' or 'notes' (its line breaks are kept)
 *   { k: 'item', level, runs, id }             one line of a list or outline, level 0 and up; list 'ul' or 'ol' in a note, whose first run is its mark
 *   { k: 'table', cls, cols, head, rows }      cols: how wide each is, next to the others; cls 'facts', 'grid' or 'calendar'.
 *                                              A cell is runs, or { runs, paras: [runs], th, span, cls }
 *   { k: 'chart', w, h, shapes, alt }          a drawing in millimetres (see charts.js); alt: blocks for files that can't hold one
 *   { k: 'notes', items: [{ n, runs }] }       the numbered sources
 *   { k: 'break' }                             a new page
 * Runs are text, or { t: text, b, i, note, to }: bold, italic, the number of a source, a link to the block with that id.
 * page: { paper, landscape, margin }, in millimetres. sheets: a better table for a spreadsheet than the blocks would give:
 *   [{ name, cols: [{ title, width }], rows: [[text or number]] }]
 * reports.js, narrative.js and charts.js make reports; kinds.js lists them with their options; writers.js turns them into files.
 */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const M = isNode ? require('../model.js') : root.FT;
  const Dates = isNode ? require('../dates.js') : root.FT.Dates;
  const RichText = isNode ? require('../richtext.js') : root.FT.RichText;
  const { Tree } = M;

  // Width and height in millimetres
  const PAPERS = { A4: [210, 297], A3: [297, 420], A2: [420, 594], A1: [594, 841], A0: [841, 1189], Letter: [215.9, 279.4], Legal: [215.9, 355.6], Tabloid: [279.4, 431.8] };
  const MARGIN = 14;

  /** { w, h, margin } of a page as it is turned, and the room inside its margins: { pw, ph } */
  function pageSize(page) {
    const [a, b] = Array.isArray(page.paper) ? page.paper : PAPERS[page.paper] || PAPERS.A4, margin = page.margin === undefined ? MARGIN : page.margin;
    const [w, h] = page.landscape ? [b, a] : [a, b];
    return { w, h, margin, pw: w - 2 * margin, ph: h - 2 * margin };
  }

  /** Something the person has to be told instead of being given a report */
  function sorry(text) { return Object.assign(new Error(text), { forUser: true }); }

  /** The tree as a report may show it: without details of living people, or anything marked private. The real tree isn't changed.
   * dead, on a copy without private parts: the ids of those who aren't living. Their death may be one of the things left out. */
  function treeFor(tree, { hideLiving, excludePrivate }) {
    let t = hideLiving ? tree.privatizedCopy() : tree;
    if (!excludePrivate) return t;
    t = t.withoutPrivateParts();
    const withDead = (copy) => (copy === tree ? copy : Object.assign(copy, { dead: new Set(copy.personIds().filter(id => !tree.isLiving(id))) }));
    const hidden = new Set(t.people().filter(p => p.private).map(p => p.id));
    if (!hidden.size) return withDead(t);
    const data = JSON.parse(JSON.stringify(t.data));
    for (const id of hidden) delete data.people[id];
    for (const f of Object.values(data.families)) {
      if (hidden.has(f.husband) || hidden.has(f.wife)) Object.assign(f, { events: [], notes: [], citations: [], notMarried: false }); // as in an export
      for (const slot of ['husband', 'wife']) if (hidden.has(f[slot])) f[slot] = null;
      f.children = f.children.filter(id => !hidden.has(id));
    }
    return withDead(new Tree(data));
  }

  // ---------- runs ----------
  const plain = (runs) => [].concat(runs || []).map(r => (typeof r === 'string' ? r : r.note ? '' : r.t)).join('');
  /** Runs with these words between them: join([a, b], '; ') */
  function join(list, between) { return list.filter(x => x && (!Array.isArray(x) || x.length)).flatMap((x, i) => (i ? [between] : []).concat(x)); }
  /** "a", "a and b", "a, b and c" */
  function listed(list) { return list.flatMap((x, i) => (i ? [i === list.length - 1 ? ' and ' : ', '] : []).concat(x)); }
  const bold = (t) => ({ t, b: true });
  /** A run of a note (see richtext.js) as a report has them */
  const look = (r) => (r.b || r.i ? Object.assign({ t: r.t }, r.b && { b: true }, r.i && { i: true }) : r.t);

  /** "He", "his"... for someone, and whether the verb is as for several ("they were") */
  function pronouns(p) {
    return p.sex === 'M' ? { he: 'He', his: 'His', many: false } : p.sex === 'F' ? { he: 'She', his: 'Her', many: false } : { he: 'They', his: 'Their', many: true };
  }

  /** One report being made: the tree, how names are written, and the sources used so far. */
  class Report {
    /** opts: { name(tree, person): how a name is written, sources: number the sources, today: 'D MMM YYYY' } */
    constructor(tree, opts) {
      this.t = tree;
      this.opts = Object.assign({ name: (t, p) => t.displayName(p), sources: true, today: Dates.today() }, opts);
      this.cited = new Map(); // the words of a source note -> its number
      this.notes = [];
    }

    // ---------- people ----------
    name(p) { return p ? this.opts.name(this.t, p) : ''; }
    /** "Ann Example (1850–1910)" */
    nameYears(p) { const y = this.t.lifespan(p); return this.name(p) + (y ? ' (' + y + ')' : ''); }
    spouseName(sf) { return sf.spouse ? this.name(sf.spouse) : 'unknown spouse'; }
    /** Someone's own children in one of their families: not those who are only the step-children of a later partner */
    kids(pid, fid) { return this.t.children(fid).filter(c => !this.t.addedParents(c.id, pid).some(a => a.fam === fid)); }

    // ---------- events ----------
    /** An event's date, with its original wording if it has one */
    date(e) { return e ? [Dates.display(e.date), e.datePhrase ? '(“' + e.datePhrase + '”)' : ''].filter(Boolean).join(' ') : ''; }
    /** "4 May 1850, Elmsworth" */
    datePlace(e) { return e ? [this.date(e), e.place].filter(Boolean).join(', ') : ''; }
    /** "b. 4 May 1850, Elmsworth; d. 1910": what is known of someone's birth and death, in one line */
    vitals(p, place) {
      const say = (mark, e, main) => { const text = e && (place === false ? this.date(e) : this.datePlace(e)); return text ? (e.type === main ? mark : M.eventLabel(e).toLowerCase()) + ' ' + text : ''; };
      const d = this.t.death(p);
      return [say('b.', this.t.birth(p), 'BIRT'), say('d.', d, 'DEAT') || (d && M.happened(d) ? 'deceased' : '')].filter(Boolean).join('; ');
    }
    marriage(f) { return this.t.event(f, 'MARR'); }
    /** The mark before a partner: "m. 4 May 1875, Elmsworth", or "with" if they weren't married as far as is known */
    marriageMark(sf, short) {
      const e = this.marriage(sf.family), y = e && Dates.year(e.date);
      if (!e && (sf.family.notMarried || !sf.spouse)) return 'with';
      return ['m.', short ? (y ? Dates.yearText(y) : '') : e ? this.datePlace(e) : ''].filter(Boolean).join(' ');
    }

    // ---------- notes ----------
    /** Notes as blocks, with their bold, italics and lists. of: the ID of whoever they are on */
    noteBlocks(list, of) {
      const p = (runs) => ({ k: 'p', cls: 'notes', runs });
      return list.filter(x => x.trim()).flatMap(x => {
        const lines = this.t.noteLines(x, of);
        if (!lines) return [p([x.trim()])];
        const out = [], marks = RichText.marks(lines);
        let para = [];
        const end = () => { while (para.length && !para[para.length - 1].runs.length) para.pop(); if (para.length) out.push(p(para.flatMap((l, i) => (i ? ['\n'] : []).concat(l.runs.map(look))))); para = []; };
        lines.forEach((l, i) => {
          if (l.list) { end(); out.push({ k: 'item', level: 1, list: l.list, runs: [marks[i], ...l.runs.map(look)] }); } else if (l.runs.length || para.length) para.push(l);
        });
        end();
        return out;
      });
    }
    /** A note as runs, to go in the middle of something. between: what goes where a line ends */
    noteRuns(text, between, of) { const lines = this.t.noteLines(text, of); return lines ? RichText.inline(lines, between).map(look) : [text.replace(/\s*\n\s*/g, between).trim()]; }

    // ---------- sources ----------
    /** The marks for these citations, to go after what they are evidence of */
    cite(...lists) {
      if (!this.opts.sources) return [];
      const out = [];
      for (const c of lists.flat()) {
        if (!c || !this.t.source(c.source)) continue;
        const runs = this.sourceNote(c), key = JSON.stringify(runs);
        if (!this.cited.has(key)) { this.cited.set(key, this.notes.length + 1); this.notes.push({ n: this.notes.length + 1, runs }); }
        const n = this.cited.get(key);
        if (!out.some(x => x.note === n)) out.push({ note: n });
      }
      return out;
    }
    /** "Smith, John, Parish register of Elmsworth (Elmsworth, 1850), p. 12. Elmsworth Archive, 4/7." */
    sourceNote(c) {
      const t = this.t, s = t.source(c.source), repo = t.repository(s.repo), out = [];
      if (s.author) out.push(s.author + (/[.,]$/.test(s.author) ? ' ' : ', '));
      out.push({ t: t.sourceTitle(s), i: true });
      if (s.publ) out.push(/^\(.*\)$/.test(s.publ) ? ' ' + s.publ : ' (' + s.publ + ')');
      const at = [c.page, c.refn && 'ref. ' + c.refn, this.date(c)].filter(Boolean).join(', ');
      if (at) out.push(', ' + at);
      const held = [repo && repo.name, s.callno].filter(Boolean).join(', ');
      const end = (x) => (/[.!?]$/.test(plain(x)) ? '' : '.');
      out.push(end(out));
      if (held) out.push(' ' + held + end(held));
      return out;
    }
    /** The numbered list for the end, if any source was used */
    sourceList() { return this.notes.length ? [{ k: 'h', level: 2, runs: ['Sources'] }, { k: 'notes', items: this.notes }] : []; }
  }

  const api = { PAPERS, MARGIN, pageSize, sorry, treeFor, plain, join, listed, bold, pronouns, Report };
  if (isNode) module.exports = api;
  else root.FT.Doc = api;
})(typeof window !== 'undefined' ? window : globalThis);
