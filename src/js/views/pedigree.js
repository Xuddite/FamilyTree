/* views/pedigree.js — ancestors chart, 3 to 6 generations, click any box to re-centre. */
(function (root) {
  'use strict';
  const FT = root.FT;
  const { h, svg, personLink } = FT.UI;

  function render(app, el) {
    const t = app.tree;
    const pid = app.current;
    const st = app.viewState.pedigree || (app.viewState.pedigree = { gens: 4 });
    const G = st.gens;

    el.appendChild(h('div.view-head', h('h1', 'Pedigree of ', t.displayName(pid)),
      h('div.tools', h('span.muted', 'Generations'),
        [3, 4, 5, 6].map(n => h('button.btn.small' + (n === G ? '.primary' : ''), { onclick: () => { st.gens = n; app.saveViewState(); app.render(); } }, String(n))))));

    const GAPX = 26, SIDE = 190;
    const avail = Math.max(700, (el.clientWidth || 1100) - 50);
    const BW = Math.max(150, Math.min(240, Math.floor((avail - SIDE) / G) - GAPX));
    const BH = G >= 5 ? 40 : 48;
    const leaves = Math.pow(2, G - 1);
    const rowH = G >= 6 ? BH + 4 : BH + 12;
    const H = Math.max(leaves * rowH, 360);
    const W = SIDE + G * (BW + GAPX);

    const wrap = h('div.ped-wrap');
    const box = h('div.ped', { style: { width: W + 'px', height: H + 'px' } });
    const lines = svg('svg', { width: W, height: H });
    box.appendChild(lines);

    // Build the ancestor slots: slot 1 = root, 2n = father of n, 2n+1 = mother of n
    const slots = { 1: t.person(pid) };
    for (let n = 1; n < Math.pow(2, G); n++) {
      const p = slots[n];
      if (!p) continue;
      const pf = t.primaryParents(p.id);
      if (pf) { slots[2 * n] = pf.father; slots[2 * n + 1] = pf.mother; }
    }

    const pos = {};
    for (let g = 0; g < G; g++) {
      const count = Math.pow(2, g);
      for (let i = 0; i < count; i++) {
        const n = count + i;
        const cy = (i + 0.5) * (H / count);
        pos[n] = { x: SIDE + g * (BW + GAPX), y: cy - BH / 2 };
      }
    }

    for (let n = 1; n < Math.pow(2, G); n++) {
      const childN = Math.floor(n / 2);
      const p = slots[n];
      const child = slots[childN];
      if (n > 1 && !child) continue; // nothing to show beyond an unknown person
      const { x, y } = pos[n];
      if (n > 1) {
        const c = pos[childN];
        const x1 = c.x + BW, y1 = c.y + BH / 2, x2 = x, y2 = y + BH / 2, mx = x1 + GAPX / 2;
        lines.appendChild(svg('path', { d: `M${x1},${y1} H${mx} V${y2} H${x2}`, fill: 'none', stroke: '#b9b3a8', 'stroke-width': 1.3 }));
      }
      const style = { left: x + 'px', top: y + 'px', width: BW + 'px', height: BH + 'px' };
      if (!p) {
        const role = n % 2 === 0 ? 'husband' : 'wife';
        const cpf = t.primaryParents(child.id);
        box.appendChild(h('div.pbox.blank', { style, title: 'Add this parent', onclick: () => app.addParent(child.id, role) },
          '+ Add ' + t.parentLabel({ sex: t.emptySlotSex(cpf && cpf.family, role) }).toLowerCase()));
        continue;
      }
      const last = Math.floor(Math.log2(n)) === G - 1;
      const hasMore = last && t.primaryParents(p.id);
      const b = h('div.pbox.sex-' + p.sex + (n === 1 ? '.root' : ''), {
        style,
        onmouseenter: () => showCard(box, p, slots[childN], x, y + BH),
        onmouseleave: hideCard,
        onclick: () => app.go(p.id),
        ondblclick: () => app.go(p.id, 'family'),
        oncontextmenu: (e) => { e.preventDefault(); FT.UI.personMenu(app, p.id, e.clientX, e.clientY); },
      },
      h('div.n', t.displayName(p), t.meta.homePerson === p.id ? h('span.home-star', ' ★') : null),
      h('div.y', boxDetail(t, p, BH)),
      hasMore ? h('span.more', { title: 'More ancestors' }, '›') : null);
      box.appendChild(b);
    }

    // Left column: spouses and children of the root person
    const rootPos = pos[1];
    const side = h('div.ped-side', { style: { left: 0, top: Math.max(0, rootPos.y - 70) + 'px', width: (SIDE - 24) + 'px' } });
    const fams = t.spouseFamilies(pid);
    side.appendChild(h('h5', 'Spouses'));
    if (!fams.length) side.appendChild(h('div.muted', 'none recorded'));
    for (const sf of fams) side.appendChild(h('div', personLink(app, sf.spouse, { years: false, blank: 'unknown' })));
    const kids = t.allChildren(pid);
    side.appendChild(h('h5', { style: { marginTop: '10px' } }, 'Children'));
    if (!kids.length) side.appendChild(h('div.muted', 'none recorded'));
    for (const c of kids.slice(0, 14)) side.appendChild(h('div', '◂ ', personLink(app, c, { years: false })));
    if (kids.length > 14) side.appendChild(h('div.muted', '+ ' + (kids.length - 14) + ' more'));
    const sibs = t.siblings(pid).concat(t.halfSiblings(pid).map(x => x.person));
    if (sibs.length) side.appendChild(h('div.muted', { style: { marginTop: '10px' } }, sibs.length + ' sibling' + (sibs.length > 1 ? 's' : '')));
    box.appendChild(side);

    wrap.appendChild(box);
    el.appendChild(wrap);

    // Hover card: fuller birth / marriage / death details, shown just under the box
    let card = null, timer = null;
    function showCard(host, p, child, x, y) {
      hideCard();
      timer = setTimeout(() => {
        card = h('div.ped-card', { style: { left: (x + 14) + 'px', top: (y - 2) + 'px' } }, cardLines(t, p, child));
        host.appendChild(card);
        // Keep it inside the chart: slide it left if it would run off the right edge
        const over = card.offsetLeft + card.offsetWidth - host.clientWidth + 4;
        if (over > 0) card.style.left = Math.max(0, card.offsetLeft - over) + 'px';
      }, 180);
    }
    function hideCard() {
      clearTimeout(timer);
      if (card) { card.remove(); card = null; }
    }
  }

  // "3 May 1902 - Bath, Somerset, England"
  function when(e) { return [FT.Dates.display(e.date), e.place].filter(Boolean).join(' - '); }
  const SHORT = { BIRT: 'B', CHR: 'C', BAPM: 'Bp', DEAT: 'D', BURI: 'Bur', CREM: 'Cr' };

  function cardLines(t, p, child) {
    const rows = [];
    const add = (label, text) => rows.push(h('div', h('b', label + ':'), ' ', text));
    const b = t.birth(p), d = t.death(p);
    if (b && (b.date || b.place)) add(SHORT[b.type] || 'B', when(b));
    // In the chart, the marriage that matters is the one that produced the child to the left.
    // For the person at the centre, list each of their marriages.
    let fams;
    if (child) { const pf = t.primaryParents(child.id); fams = pf ? [{ family: pf.family, spouse: null }] : []; }
    else fams = t.spouseFamilies(p.id);
    for (const sf of fams) {
      const m = t.event(sf.family, 'MARR');
      const who = sf.spouse ? ' (' + t.displayName(sf.spouse) + ')' : '';
      if (m && (m.date || m.place)) add('M', when(m) + who);
      else if (sf.family.notMarried) add('M', 'not married' + who);
    }
    if (d && (d.date || d.place)) add(SHORT[d.type] || 'D', when(d));
    if (!rows.length) rows.push(h('div.muted', 'No birth, marriage or death details recorded'));
    rows.push(h('div.hint', 'Click to centre · double-click for family'));
    return rows;
  }

  function boxDetail(t, p, BH) {
    const b = t.birth(p), d = t.death(p);
    const parts = [];
    if (b && b.date) parts.push('b. ' + FT.Dates.display(b.date));
    if (d && d.date) parts.push('d. ' + FT.Dates.display(d.date));
    if (!parts.length) return t.lifespan(p) || '';
    return parts.join('  ');
  }

  FT.Views.pedigree = { label: 'Pedigree', icon: '🌳', render };
})(window);
