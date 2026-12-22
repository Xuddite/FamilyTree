/* views/pedigree.js — ancestors chart, 3 to 6 generations, click any box to re-centre. */
(function (root) {
  'use strict';
  const FT = root.FT;
  const { h, act, svg, personLink } = FT.UI;

  function render(app, el) {
    const t = app.tree;
    const pid = app.current;
    const st = app.viewState.pedigree || (app.viewState.pedigree = { gens: 4 });
    const G = st.gens;

    el.appendChild(h('div.view-head', h('h1', 'Pedigree of ', t.displayName(pid)),
      h('div.tools', h('span.muted', 'Generations'),
        [3, 4, 5, 6].map(n => h('button.btn.small' + (n === G ? '.primary' : ''), { onclick: () => { st.gens = n; app.saveViewState(); app.render(); } }, String(n))))));

    // The chart fills the window, so more generations fit and there is room for places when there are few.
    // Boxes get as tall as their generation allows: three lines (name, birth, death), two, or one.
    const GAPX = 26;
    const css = getComputedStyle(el), px = (v) => parseFloat(v) || 0;
    const head = el.lastChild;
    const room = el.clientHeight - px(css.paddingTop) - px(css.paddingBottom) - head.offsetHeight - px(getComputedStyle(head).marginBottom) - 2;
    const leaves = Math.pow(2, G - 1);
    const rowH = Math.max(24, Math.min(120, Math.max(360, room) / leaves));
    const H = Math.floor(leaves * rowH);
    const bar = H > room ? 17 : 0; // the page will scroll: leave room for the scroll bar
    const avail = Math.max(700, (el.clientWidth || 1100) - px(css.paddingLeft) - px(css.paddingRight) - bar);
    const SIDE = avail > 1400 ? 220 : 190;
    const BW = Math.max(150, Math.min(400, Math.floor((avail - SIDE + GAPX) / G) - GAPX));
    const W = SIDE + G * (BW + GAPX) - GAPX;
    const heightAt = (g) => {
      const slot = H / Math.pow(2, g);
      const most = slot - (slot > 74 ? 12 : slot > 44 ? 6 : 3);
      return most >= 62 ? Math.min(66, most) : most >= 38 ? Math.min(46, most) : Math.min(24, most);
    };
    const genOf = (n) => Math.floor(Math.log2(n));

    const wrap = h('div.ped-wrap');
    const box = h('div.ped', { style: { width: W + 'px', height: H + 'px' } });
    const lines = svg('svg', { width: W, height: H });
    box.appendChild(lines);

    // Which set of parents each person shows: the main ones unless switched with the ⇄ button
    // (someone raised by a step-parent can follow that line instead).
    const alt = st.alt || (st.alt = {});
    const shownParents = (p) => {
      const pfs = t.parentFamilies(p.id);
      return pfs.find(pf => pf.fam === alt[p.id]) || pfs[0] || null;
    };
    const cycleParents = (p) => {
      const pfs = t.parentFamilies(p.id);
      const cur = shownParents(p);
      const i = pfs.findIndex(pf => pf.fam === cur.fam);
      const next = pfs[(i + 1) % pfs.length];
      if (next === pfs[0]) delete alt[p.id]; else alt[p.id] = next.fam;
      app.saveViewState(); app.render();
    };

    // Build the ancestor slots: slot 1 = root, 2n = father of n, 2n+1 = mother of n
    const slots = { 1: t.person(pid) };
    const via = {};   // slot -> the parent family that slot's parents came from
    for (let n = 1; n < Math.pow(2, G); n++) {
      const p = slots[n];
      if (!p) continue;
      const pf = shownParents(p);
      if (pf) { slots[2 * n] = pf.father; slots[2 * n + 1] = pf.mother; via[n] = pf; }
    }
    // A step / foster parent: shown in this family, but not a parent of the child in any birth or adoptive family
    const linkLabel = (child, parent, pf) => {
      if (!pf || FT.Tree.isParentPedi(pf.pedi)) return '';
      const real = t.parentFamilies(child.id).some(o => FT.Tree.isParentPedi(o.pedi) && (o.father === parent || o.mother === parent));
      return real ? '' : FT.V.pediLabel(pf.pedi);
    };

    const pos = {};
    for (let g = 0; g < G; g++) {
      const count = Math.pow(2, g);
      for (let i = 0; i < count; i++) {
        const n = count + i;
        const cy = (i + 0.5) * (H / count);
        pos[n] = { x: SIDE + g * (BW + GAPX), y: cy - heightAt(g) / 2, h: heightAt(g) };
      }
    }

    for (let n = 1; n < Math.pow(2, G); n++) {
      const childN = Math.floor(n / 2);
      const p = slots[n];
      const child = slots[childN];
      if (n > 1 && !child) continue; // nothing to show beyond an unknown person
      const { x, y, h: BH } = pos[n];
      if (n > 1) {
        const c = pos[childN];
        const x1 = c.x + BW, y1 = c.y + c.h / 2, x2 = x, y2 = y + BH / 2, mx = x1 + GAPX / 2;
        const dashed = via[childN] && !FT.Tree.isParentPedi(via[childN].pedi) && linkLabel(child, p, via[childN]);
        lines.appendChild(svg('path', Object.assign({ d: `M${x1},${y1} H${mx} V${y2} H${x2}`, fill: 'none', stroke: '#b9b3a8', 'stroke-width': 1.3 }, dashed ? { 'stroke-dasharray': '4 3' } : {})));
      }
      const style = { left: x + 'px', top: y + 'px', width: BW + 'px', height: BH + 'px' };
      if (!p) {
        const role = n % 2 === 0 ? 'husband' : 'wife';
        const cpf = shownParents(child);
        box.appendChild(h('div.pbox.blank', { ...act(() => app.addParent(child.id, role, cpf && cpf.fam)), 'data-slot': n, style, title: 'Add this parent of ' + t.displayName(child) },
          '+ Add ' + t.parentLabel({ sex: t.emptySlotSex(cpf && cpf.family, role) }).toLowerCase()));
        continue;
      }
      const last = genOf(n) === G - 1;
      const hasMore = last && t.primaryParents(p.id);
      const npf = t.parentFamilies(p.id).length;
      const lbl = n > 1 ? linkLabel(slots[childN], p, via[childN]) : '';
      const b = h('div.pbox.sex-' + p.sex + (n === 1 ? '.root' : '') + (BH < 38 ? '.one-line' : ''), {
        ...act((e) => { app.go(p.id); if (e.type === 'keydown') focusSlot(app.el.main, 1); }),
        'data-slot': n, style,
        onmouseenter: () => showCard(box, p, n > 1 ? via[childN] : null, x, y, BH),
        onmouseleave: hideCard,
        onfocus: (e) => { if (e.currentTarget.matches(':focus-visible')) showCard(box, p, n > 1 ? via[childN] : null, x, y, BH); },
        onblur: hideCard,
        oncontextmenu: (e) => { e.preventDefault(); FT.UI.personMenu(app, p.id, e.clientX, e.clientY); },
      },
      h('div.n', lbl ? h('span.tagpill.ped-tag', { title: FT.V.pediLabel(via[childN].pedi) + ' parent of ' + t.displayName(slots[childN]) }, lbl) : null,
        t.displayName(p), t.meta.homePerson === p.id ? h('span.home-star', ' ★') : null),
      boxDetail(t, p, BH),
      hasMore ? h('span.more', { title: 'More ancestors' }, '›') : null,
      npf > 1 && !last ? h('button.ped-switch', {
        title: 'Has ' + npf + ' sets of parents. Showing: ' + parentsName(t, shownParents(p)) + '. Click to switch.',
        onclick: (e) => { e.stopPropagation(); cycleParents(p); },
      }, '⇄ ' + (t.parentFamilies(p.id).findIndex(pf => pf.fam === shownParents(p).fam) + 1) + '/' + npf) : null);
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
    const sibs = t.siblingList(pid);
    const nStep = sibs.filter(x => x.kind === 'step' || x.kind === 'foster').length, nSib = sibs.length - nStep;
    const sibText = [nSib ? nSib + ' sibling' + (nSib > 1 ? 's' : '') : '', nStep ? nStep + ' step-sibling' + (nStep > 1 ? 's' : '') : ''].filter(Boolean).join(', ');
    if (sibs.length) side.appendChild(h('div.muted', { style: { marginTop: '10px' } }, sibText));
    box.appendChild(side);

    wrap.appendChild(box);
    el.appendChild(wrap);
    // A long list of children moves up, or makes the chart taller, rather than running off the bottom
    const over = side.offsetTop + side.offsetHeight - H;
    if (over > 0) side.style.top = Math.max(0, side.offsetTop - over) + 'px';
    if (side.offsetHeight > H) box.style.height = side.offsetHeight + 'px';

    // Arrow keys: right to the father, left to the child, up and down within a generation
    box.addEventListener('keydown', (e) => {
      const at = e.target.closest('[data-slot]');
      if (!at || e.ctrlKey || e.altKey || e.metaKey) return;
      const n = +at.dataset.slot;
      let to = { ArrowRight: 2 * n, ArrowLeft: Math.floor(n / 2) }[e.key];
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        const by = e.key === 'ArrowUp' ? -1 : 1;
        to = n + by;
        while (genOf(to) === genOf(n) && !box.querySelector('[data-slot="' + to + '"]')) to += by;
        if (genOf(to) !== genOf(n)) to = n;
      }
      if (to === undefined) return;
      e.preventDefault();
      focusSlot(box, to);
    });

    // Hover card: fuller birth / marriage / death details, shown just under the box
    let card = null, timer = null;
    function showCard(host, p, pf, x, top, height) {
      hideCard();
      timer = setTimeout(() => {
        card = h('div.ped-card', { style: { left: (x + 14) + 'px', top: (top + height - 2) + 'px' } }, cardLines(t, p, pf));
        host.appendChild(card);
        // Above the box instead, if it would run off the bottom
        if (top + height + card.offsetHeight > host.clientHeight) card.style.top = Math.max(0, top - card.offsetHeight + 2) + 'px';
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

  function focusSlot(host, n) { const b = host.querySelector('[data-slot="' + n + '"]'); if (b) b.focus(); }

  // "3 May 1902 - Bath, Somerset, England"
  function when(e) { return [FT.Dates.display(e.date), e.place].filter(Boolean).join(' - '); }
  const SHORT = { BIRT: 'B', CHR: 'C', BAPM: 'Bp', DEAT: 'D', BURI: 'Bur', CREM: 'Cr' };

  function parentsName(t, pf) {
    if (!pf) return 'none';
    const who = [pf.father, pf.mother].filter(Boolean).map(x => t.displayName(x)).join(' & ') || 'unknown';
    return who + (FT.V.pediLabel(pf.pedi) ? ' (' + FT.V.pediLabel(pf.pedi).toLowerCase() + ')' : '');
  }

  function cardLines(t, p, pf) {
    const rows = [];
    const add = (label, text) => rows.push(h('div', h('b', label + ':'), ' ', text));
    const b = t.birth(p), d = t.death(p);
    if (b && (b.date || b.place)) add(SHORT[b.type] || 'B', when(b));
    // In the chart, the marriage that matters is the one that produced the child to the left.
    // For the person at the centre, list each of their marriages.
    let fams;
    if (pf) fams = [{ family: pf.family, spouse: null }];
    else fams = t.spouseFamilies(p.id);
    for (const sf of fams) {
      const m = t.event(sf.family, 'MARR');
      const who = sf.spouse ? ' (' + t.displayName(sf.spouse) + ')' : '';
      if (m && (m.date || m.place)) add('M', when(m) + who);
      else if (sf.family.notMarried) add('M', 'not married' + who);
    }
    if (d && (d.date || d.place)) add(SHORT[d.type] || 'D', when(d));
    if (!rows.length) rows.push(h('div.muted', 'No birth, marriage or death details recorded'));
    const pfs = t.parentFamilies(p.id);
    if (pfs.length > 1) add('Parents', pfs.map(x => parentsName(t, x)).join('; '));
    return rows;
  }

  function boxDetail(t, p, BH) {
    if (BH < 38) return h('span.y', t.lifespan(p));
    const b = t.birth(p), d = t.death(p);
    const line = (short, e, full) => {
      const text = e ? [FT.Dates.display(e.date), full ? e.place : ''].filter(Boolean).join(' · ') : '';
      return text ? short + ' ' + text : '';
    };
    if (BH >= 62) return [line('b.', b, true), line('d.', d, true)].filter(Boolean).map(x => h('div.y', { title: x }, x));
    return h('div.y', [line('b.', b), line('d.', d)].filter(Boolean).join('  ·  ') || t.lifespan(p) || '');
  }

  FT.Views.pedigree = { label: 'Pedigree', icon: '🌳', render };
})(window);
