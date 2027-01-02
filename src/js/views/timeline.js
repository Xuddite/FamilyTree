/* views/timeline.js — lifespans of a person and their close family on one time axis,
 * with the person's own events marked, and warnings for dates that don't fit together. */
(function (root) {
  'use strict';
  const FT = root.FT;
  const { h, svg, act, nameText, numberText, numberMark } = FT.UI;
  const Dates = FT.Dates;

  const NOW = new Date().getFullYear();

  function span(t, p) {
    const b = t.birth(p), d = t.death(p);
    const by = b ? Dates.year(b.date) : null;
    let dy = d ? Dates.year(d.date) : null;
    let endKind = 'known';
    if (by && !dy) {
      if (d && FT.happened(d)) endKind = 'dead-unknown';
      else if (t.isLiving(p, NOW)) { dy = NOW; endKind = 'living'; }
      else endKind = 'unknown';
    }
    return { by, dy, endKind, b, d };
  }

  function render(app, el) {
    const t = app.tree;
    const pid = app.current;
    const me = t.person(pid);
    const st = app.viewState.timeline || (app.viewState.timeline = { ages: true });

    el.appendChild(h('div.view-head', h('h1', 'Timeline of ', nameText(t, me), numberMark(me)),
      h('div.tools', h('label', h('input', { type: 'checkbox', checked: st.ages, onchange: (e) => { st.ages = e.target.checked; app.saveViewState(); app.render(); } }), ' Show ages'))));

    // Rows
    const rows = [];
    const add = (group, p, extra) => { if (p && !rows.some(r => r.p.id === p.id && r.group === group)) rows.push(Object.assign({ group, p }, extra || {})); };
    const pf = t.primaryParents(pid);
    if (pf) { add('Parents', pf.father); add('Parents', pf.mother); }
    add('', me, { self: true });
    for (const sf of t.spouseFamilies(pid)) add('Spouses', sf.spouse, { fam: sf.family });
    t.siblingList(pid).forEach(s => add('Brothers and sisters', s.person));
    const kids = [];
    for (const sf of t.spouseFamilies(pid)) for (const c of t.children(sf.fam)) kids.push({ c, sf });
    kids.sort((a, b) => Dates.compare(FT.sortDate(t.birth(a.c)), FT.sortDate(t.birth(b.c))));
    kids.forEach(k => add('Children', k.c, { sf: k.sf }));

    rows.forEach(r => Object.assign(r, span(t, r.p)));

    // Years shown
    const yrs = [];
    rows.forEach(r => { if (r.by) yrs.push(r.by); if (r.dy) yrs.push(r.dy); });
    me.events.forEach(e => { const y = Dates.year(e.date); if (y) yrs.push(y); });
    if (!yrs.length) {
      el.appendChild(h('div.empty-state', h('div.big', 'No dates to show'), 'Add birth or death dates to see a timeline.'));
      return;
    }
    let y0 = Math.floor((Math.min(...yrs) - 5) / 10) * 10;
    let y1 = Math.ceil((Math.max(...yrs) + 5) / 10) * 10;
    y1 = Math.min(y1, Math.max(NOW + 1, Math.max(...yrs))); // no empty decades after today
    if (y1 - y0 < 40) y0 = y1 - 40;

    const LABEL = 240, ROW = 26, TOP = 30;
    const availW = Math.max(500, (el.clientWidth || 1000) - LABEL - 98);
    const pxPerYear = Math.max(3, Math.min(14, availW / (y1 - y0)));
    const W = LABEL + (y1 - y0) * pxPerYear + 30;
    const X = (y) => LABEL + (y - y0) * pxPerYear;

    // The selected person's own events, each with a short label under their bar where there is room
    const evs = me.events.slice();
    for (const sf of t.spouseFamilies(pid)) for (const e of sf.family.events) evs.push(Object.assign({ _with: sf.spouse }, e));
    const labels = [], ends = []; // ends: how far each line of labels reaches so far
    for (const e of evs.filter(x => Dates.year(x.date)).sort((a, b) => Dates.compare(a.date, b.date))) {
      const text = FT.eventLabel(e) + ' ' + Dates.yearText(Dates.year(e.date));
      const w = text.length * 5.7 + 10, at = Math.max(LABEL, Math.min(X(Dates.year(e.date)) - w / 2, W - w));
      let line = ends.findIndex(end => end <= at);
      if (line < 0 && ends.length < 4) line = ends.length;
      if (line < 0) continue; // too crowded: its dot still shows the details
      ends[line] = at + w;
      labels.push({ text, x: at + 5, line });
    }

    // Group headings take a row each
    let y = TOP;
    let lastGroup = null;
    const layout = [];
    for (const r of rows) {
      if (r.group !== lastGroup) { if (r.group) { layout.push({ heading: r.group, y }); y += 20; } lastGroup = r.group; }
      layout.push({ r, y }); y += ROW + (r.self ? ends.length * 13 + (ends.length ? 3 : 0) : 0);
    }
    const H = y + 10;

    const s = svg('svg', { class: 'tl', width: W, height: H, oncontextmenu: (e) => { // on a name, a bar, or what is drawn on a bar
      const on = e.target.closest('[data-pid]');
      if (on) { e.preventDefault(); FT.UI.personMenu(app, on.dataset.pid, e.clientX, e.clientY); }
    } });
    // axis and grid
    const step = (y1 - y0) > 200 ? 25 : 10;
    for (let at = y0; at <= y1; at += step) {
      const yr = at || 1; // 1 BCE is followed by the year 1
      s.appendChild(svg('line', { class: 'gridline', x1: X(yr), x2: X(yr), y1: TOP - 8, y2: H }));
      s.appendChild(svg('text', { class: 'axis', x: X(yr), y: 16, 'text-anchor': 'middle' }, Dates.yearText(yr)));
    }
    if (NOW >= y0 && NOW <= y1) s.appendChild(svg('line', { class: 'now', x1: X(NOW), x2: X(NOW), y1: TOP - 8, y2: H }));

    const warnings = [];
    const meSpan = span(t, me);
    const marks = []; // drawn last so they sit on top

    for (const item of layout) {
      if (item.heading) {
        s.appendChild(svg('text', { class: 'grp', x: 6, y: item.y + 13 }, item.heading));
        continue;
      }
      const r = item.r, yy = item.y;
      const name = nameText(t, r.p);
      const label = svg('text', { class: 'lbl', 'data-pid': r.p.id, x: 14, y: yy + 16, ...act(() => app.go(r.p.id)) },
        name.length > 30 ? name.slice(0, 29) + '…' : name, numberText(r.p));
      label.appendChild(svg('title', {}, name + (t.lifespan(r.p) ? ' (' + t.lifespan(r.p) + ')' : '')));
      s.appendChild(label);
      if (!r.by) {
        s.appendChild(svg('text', { class: 'agetxt', x: LABEL + 4, y: yy + 16 }, r.dy ? 'died ' + Dates.yearText(r.dy) + ' (birth unknown)' : 'no dates'));
        if (r.dy) marks.push(svg('circle', { class: 'ev', 'data-pid': r.p.id, cx: X(r.dy), cy: yy + 12, r: 4 }));
        continue;
      }
      const x1 = X(r.by);
      const end = r.dy || (r.by + 20);
      const x2 = Math.max(X(end), x1 + 4);
      const cls = 'bar-' + (r.p.sex || 'U') + (r.self ? ' bar-me' : '');
      const bar = svg('rect', { class: cls, 'data-pid': r.p.id, x: x1, y: yy + 5, width: x2 - x1, height: 14, rx: 4, opacity: r.self ? 1 : 0.8,
        'fill-opacity': r.endKind === 'known' || r.endKind === 'living' ? 1 : 0.35, style: 'cursor:pointer', onclick: () => app.go(r.p.id) });
      bar.appendChild(svg('title', {}, name + ': ' + (Dates.display(r.b.date) || Dates.yearText(r.by)) + ' – ' +
        (r.endKind === 'living' ? 'no death recorded' : r.d && r.d.date ? Dates.display(r.d.date) : 'death date unknown')));
      s.appendChild(bar);
      if (r.endKind === 'unknown' || r.endKind === 'dead-unknown') s.appendChild(svg('text', { class: 'agetxt', x: x2 + 4, y: yy + 16 }, '?'));
      if (st.ages && r.dy && r.endKind === 'known' && x2 - x1 > 26) {
        const a = Dates.ageBetween(r.b.date, r.d.date);
        if (a) s.appendChild(svg('text', { 'data-pid': r.p.id, x: x2 - 5, y: yy + 16, fill: '#fff', 'font-size': 10, 'text-anchor': 'end' }, (a.approx ? '~' : '') + a.years));
      }

      // Warnings for this person's dates
      const warn = checkRow(t, r, me, meSpan, pf);
      if (warn.length) {
        warnings.push(...warn.map(w => name + ': ' + w));
        marks.push(svg('circle', { class: 'ev warn', 'data-pid': r.p.id, cx: x1, cy: yy + 12, r: 5 }, svg('title', {}, warn.join('\n'))));
      }

      // Children: mark the parent's age at the birth
      if (r.group === 'Children' && st.ages && meSpan.b) {
        const a = Dates.ageBetween(meSpan.b.date, r.b.date);
        if (a && a.years >= 0) s.appendChild(svg('text', { class: 'agetxt', x: x1 - 4, y: yy + 16, 'text-anchor': 'end' }, (a.approx ? '~' : '') + a.years, svg('title', {}, nameText(t, me) + ' was ' + (a.approx ? 'about ' : '') + a.years + ' at this birth')));
      }

      // The selected person's own events
      if (r.self) {
        for (const l of labels) s.appendChild(svg('text', { class: 'evtxt', x: l.x, y: yy + 31 + l.line * 13 }, l.text));
        for (const e of evs) {
          const ey = Dates.year(e.date);
          if (!ey) continue;
          const c = svg('circle', { class: 'ev', 'data-pid': r.p.id, cx: X(ey), cy: yy + 12, r: 4 });
          const age = meSpan.b && e !== meSpan.b ? FT.V.ageText(meSpan.b.date, e.date) : '';
          c.appendChild(svg('title', {}, FT.eventLabel(e) + ': ' + Dates.display(e.date) + (e.place ? '\n' + e.place : '') +
            (e._with ? '\nwith ' + nameText(t, e._with) : '') + (age ? '\n' + age : '')));
          marks.push(c);
        }
      }
    }
    marks.forEach(m => s.appendChild(m));

    el.appendChild(h('div.tl-wrap', s));
    el.appendChild(h('div.tl-legend',
      h('span', h('span', { style: { color: 'var(--male)' } }, '■'), ' male'),
      h('span', h('span', { style: { color: 'var(--female)' } }, '■'), ' female'),
      h('span', '○ events of ', nameText(t, me)),
      st.ages && kids.length ? h('span', 'number before a child\'s bar = age of ', nameText(t, me), ' at the birth') : null,
      h('span', 'faded bar = death date unknown'),
      h('span', 'hover for details, click a name or bar to go to that person')));
    if (warnings.length) el.appendChild(h('div.warnlist', h('strong', 'Possible date errors'), warnings.map(w => h('div', '• ' + w))));
  }

  /** Simple sanity checks between a person and the selected person / their parents. Only what no date that fits could make right is an error:
   * someone born on 5 May 1850 can have died in "1850". */
  function checkRow(t, r, me, meSpan, pf) {
    const out = [];
    const days = (e) => (e ? Dates.possible(e.date) : null);
    const born = days(r.b), died = days(r.d), myBirth = days(meSpan.b), myDeath = days(meSpan.d);
    const least = (from, to) => Dates.wholeYears(from[1], to[0]), most = (from, to) => Dates.wholeYears(from[0], to[1]);
    if (born && died && died[1] < born[0]) out.push('died before birth');
    if (born && died && r.endKind === 'known' && least(born, died) > 110) out.push('lived more than 110 years');
    if (r.group === 'Children' && born && t.childPedi(r.p.id, r.sf.fam) === 'birth') {
      if (myBirth) {
        const from = least(myBirth, born), to = most(myBirth, born);
        if (to < 13) out.push('born when parent was ' + to);
        if (me.sex === 'F' && from > 55) out.push('born when mother was ' + from);
        else if (from > 80) out.push('born when parent was ' + from);
      }
      if (myDeath && meSpan.d.type !== 'BURI') {
        if (me.sex === 'F' && born[0] > myDeath[1] + 1) out.push('born after mother died');
        if (me.sex !== 'F' && born[0] > myDeath[1] + 300) out.push('born more than 9 months after father died');
      }
    }
    if (r.group === 'Parents' && born && myBirth && pf && pf.pedi === 'birth' && most(born, myBirth) < 13) out.push('was ' + most(born, myBirth) + ' when ' + nameText(t, me) + ' was born');
    return out;
  }

  FT.Views.timeline = { label: 'Timeline', icon: '📅', render };
})(window);
