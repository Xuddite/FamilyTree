/* views/pedigree.js — ancestors chart, 3 to 7 generations. Click any box to re-centre on that person; the arrow after
 * the last generation moves the chart one generation along that line. */
(function (root) {
  'use strict';
  const FT = root.FT;
  const { h, act, svg, personLink, nameText, numberMark } = FT.UI;

  const GENS = [3, 4, 5, 6, 7];
  const GAPX = 26;     // between a box and the next generation
  const ARROW = 28;    // room after the last generation for the arrows
  const SIDE = 170;    // room before the first generation for spouses and children
  const STEP = 60;     // the least a generation is set in from the one before
  /** The shortest a row can be and still be read. Seven generations are 64 rows, so they get smaller print. */
  const minRow = (g) => g >= 7 ? 13 : g === 6 ? 20 : 24;

  /** How tall each generation's boxes are, for a chart H high: three lines (name, birth, death), two, or one. */
  function heights(G, H) {
    return Array.from({ length: G }, (_, g) => {
      const slot = H / Math.pow(2, g);
      const most = slot - (slot > 74 ? 12 : slot > 44 ? 6 : slot > 20 ? 3 : 1);
      return most >= 62 ? Math.min(66, most) : most >= 38 ? Math.min(46, most) : Math.min(24, most);
    });
  }

  /** Where each generation starts, and how wide the boxes can be. The first generations are far apart up and down, so a
   * box can reach over the ones after it, as long as it doesn't touch them. That leaves room for longer names. */
  function columns(G, H, hs, left, avail) {
    const clear = (g, k) => H / Math.pow(2, k + 1) >= (hs[g] + hs[k]) / 2 + 6; // boxes of generation k pass above and below those of g
    const place = (bw) => {
      const xs = [left];
      for (let k = 1; k < G; k++) {
        xs[k] = xs[k - 1] + STEP;
        for (let g = 0; g < k; g++) if (!clear(g, k)) xs[k] = Math.max(xs[k], xs[g] + bw + GAPX);
      }
      return xs;
    };
    let lo = 150, hi = 400;
    for (let i = 0; i < 12; i++) { const mid = (lo + hi) / 2; if (place(mid)[G - 1] + mid <= avail) lo = mid; else hi = mid; }
    const BW = Math.floor(lo), xs = place(BW);
    const spare = Math.max(0, avail - xs[G - 1] - BW) / (G - 1); // with few generations: spread them over the window
    const most = BW + GAPX;
    for (let k = 1, add = 0; k < G; k++) { add += Math.min(spare, Math.max(0, most - (place(BW)[k] - place(BW)[k - 1]))); xs[k] = Math.floor(xs[k] + add); }
    return { BW, xs };
  }

  /** The least room a chart needs to be seen without scrolling. */
  function least(G) {
    const H = Math.pow(2, G - 1) * minRow(G), { BW, xs } = columns(G, H, heights(G, H), SIDE, 0);
    return { w: xs[G - 1] + BW + ARROW, h: H };
  }

  /** Seven generations need a big window: say so, and let them choose. */
  async function setGens(app, st, n, room) {
    const need = least(n), narrow = room.w < need.w, low = room.h < need.h;
    if (n >= 7 && (narrow || low)) {
      const ok = await FT.UI.confirm('Show ' + n + ' generations?',
        `This window is too small to fit ${n} generations, so you will need to scroll to see everyone. ` +
        `Try enlarging the window${narrow && FT.Sidebar.shown() ? ' or hiding the names sidebar' : ''}.`, 'Show ' + n + ' generations');
      if (!ok) return;
    }
    st.gens = n;
    app.saveViewState();
    app.render();
  }

  function render(app, el) {
    const t = app.tree;
    const pid = app.current;
    const st = app.viewState.pedigree || (app.viewState.pedigree = { gens: 4 });
    const G = st.gens;

    // The chart fills the window, so more generations fit and there is room for places when there are few.
    const css = getComputedStyle(el), px = (v) => parseFloat(v) || 0;
    const space = { w: (el.clientWidth || 1100) - px(css.paddingLeft) - px(css.paddingRight), h: el.clientHeight - px(css.paddingTop) - px(css.paddingBottom) - 2 };
    const need = least(G), BAR = 17; // a scroll bar takes room from the other direction
    const room = space.h - (need.w > space.w ? BAR : 0);
    const leaves = Math.pow(2, G - 1);
    const rowH = Math.max(minRow(G), Math.min(120, Math.max(360, room) / leaves));
    const H = Math.floor(leaves * rowH);
    const avail = space.w - (H > room ? BAR : 0);
    const left = avail > 1400 ? 210 : SIDE;
    const hs = heights(G, H);
    const { BW, xs } = columns(G, H, hs, left, avail - ARROW);
    const W = xs[G - 1] + BW + ARROW;
    const genOf = (n) => Math.floor(Math.log2(n));

    const wrap = h('div.ped-wrap');
    const box = h('div.ped', { style: { width: W + 'px', height: H + 'px' } });
    const lines = svg('svg', { width: W, height: H });
    box.appendChild(lines);
    // The heading goes in the empty corner above the first generation, so it takes no height from the chart
    const HEAD = 66, TITLE = 32;
    const title = h('h1', { title: 'Pedigree of ' + nameText(t, pid) }, 'Pedigree of ', nameText(t, pid), numberMark(t.person(pid)));
    const head = h('div.ped-head', title,
      h('div', h('span.muted', 'Generations '),
        GENS.map(n => h('button.btn.small' + (n === G ? '.primary' : ''), { title: 'Show ' + n + ' generations', onclick: () => setGens(app, st, n, space) }, String(n)))));
    box.appendChild(head);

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
        pos[n] = { x: xs[g], y: cy - hs[g] / 2, h: hs[g] };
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
        const x1 = c.x + BW, y1 = c.y + c.h / 2, x2 = x, y2 = y + BH / 2, mx = x2 - GAPX / 2; // where the box reaches over this generation, the line comes out of its top or bottom
        const dashed = via[childN] && !FT.Tree.isParentPedi(via[childN].pedi) && linkLabel(child, p, via[childN]);
        lines.appendChild(svg('path', Object.assign({ d: `M${Math.min(x1, mx)},${y1} H${mx} V${y2} H${x2}` }, dashed ? { 'stroke-dasharray': '4 3' } : {})));
      }
      const style = { left: x + 'px', top: y + 'px', width: BW + 'px', height: BH + 'px' };
      if (!p) {
        const role = n % 2 === 0 ? 'husband' : 'wife';
        const cpf = shownParents(child);
        box.appendChild(h('div.pbox.blank' + (BH < 18 ? '.tiny' : ''), { ...act(() => app.addParent(child.id, role, cpf && cpf.fam)), 'data-slot': n, style, title: 'Add this parent of ' + nameText(t, child) },
          '+ Add ' + t.parentLabel({ sex: t.emptySlotSex(cpf && cpf.family, role) }).toLowerCase()));
        continue;
      }
      const last = genOf(n) === G - 1;
      const hasMore = last && t.primaryParents(p.id);
      const npf = t.parentFamilies(p.id).length;
      const lbl = n > 1 ? linkLabel(slots[childN], p, via[childN]) : '';
      const b = h('div.pbox.sex-' + p.sex + (n === 1 ? '.root' : '') + (BH < 38 ? '.one-line' : BH < 62 ? '.two-line' : '') + (BH < 18 ? '.tiny' : ''), {
        ...act((e) => { app.go(p.id); if (e.type === 'keydown') focusSlot(app.el.main, 1); }),
        'data-slot': n, 'data-drag': p.id, style,
        onmouseenter: (e) => showCard(e.currentTarget, p, n > 1 ? via[childN] : null),
        onmouseleave: hideCard,
        onfocus: (e) => { if (e.currentTarget.matches(':focus-visible')) showCard(e.currentTarget, p, n > 1 ? via[childN] : null); },
        onblur: hideCard,
        oncontextmenu: (e) => { e.preventDefault(); FT.UI.personMenu(app, p.id, e.clientX, e.clientY); },
      },
      h('div.n', lbl ? h('span.tagpill.ped-tag', { title: FT.V.pediLabel(via[childN].pedi) + ' parent of ' + nameText(t, slots[childN]) }, lbl) : null,
        FT.Alerts.mark(t, p), nameText(t, p), numberMark(p), t.meta.homePerson === p.id ? h('span.home-star', ' ★') : null),
      boxDetail(t, p, BH),
      FT.Prefs.values.photosPedigree && BH >= 38 ? boxPhoto(app, p, BH) : null,
      npf > 1 && !last ? h('button.ped-switch', {
        title: 'Has ' + npf + ' sets of parents. Showing: ' + parentsName(t, shownParents(p)) + '. Click to switch.',
        onclick: (e) => { e.stopPropagation(); cycleParents(p); },
      }, '⇄ ' + (t.parentFamilies(p.id).findIndex(pf => pf.fam === shownParents(p).fam) + 1) + '/' + npf) : null);
      box.appendChild(b);
      if (hasMore) {
        box.appendChild(h('button.ped-more', { tabindex: '-1', 'data-more': n, title: 'More ancestors. Click to move the chart back one generation on this line.',
          style: { left: (x + BW + 3) + 'px', top: (y + BH / 2 - Math.min(24, BH) / 2) + 'px', height: Math.min(24, BH) + 'px' }, onclick: () => shift(n) }, '▸'));
      }
    }
    // How far the heading can go before it meets a box that is there
    const reach = (low) => Math.min(Math.max(W, space.w), ...[...box.querySelectorAll('.pbox')].map(b => pos[b.dataset.slot]).filter(b => b.y < low).map(b => b.x)) - 14;
    head.style.width = reach(HEAD) + 'px';
    title.style.width = reach(TITLE) + 'px';

    /** Move the chart one generation towards the person in slot n of the last one: to the father or mother on that line. */
    function shift(n) { app.go(slots[n >> (G - 2)].id); }

    // Left column: spouses and children of the root person
    const rootPos = pos[1];
    const side = h('div.ped-side', { style: { left: 0, top: Math.max(HEAD, rootPos.y - 70) + 'px', width: (left - 20) + 'px' } });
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
    fit(box);
    // A long list of children moves up, or makes the chart taller, rather than running off the bottom
    const over = side.offsetTop + side.offsetHeight - H;
    if (over > 0) side.style.top = Math.max(HEAD, side.offsetTop - over) + 'px';
    if (HEAD + side.offsetHeight > H) box.style.height = (HEAD + side.offsetHeight) + 'px';

    // Arrow keys: right to the father (after the last generation, move the chart along), left to the child, up and down within a generation
    box.addEventListener('keydown', (e) => {
      const at = e.target.closest('[data-slot]');
      if (!at || e.ctrlKey || e.altKey || e.metaKey) return;
      const n = +at.dataset.slot;
      if (e.key === 'ArrowRight' && box.querySelector('[data-more="' + n + '"]')) {
        e.preventDefault();
        shift(n);
        focusSlot(app.el.main, (1 << (G - 2)) | (n & ((1 << (G - 2)) - 1))); // the same person, now one generation nearer
        return;
      }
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

    // Hover card: fuller birth / marriage / death details, shown just under the box. It is placed on the window rather than
    // in the chart, so it can never make the chart scroll.
    let card = null, timer = null;
    function showCard(over, p, pf) {
      hideCard();
      timer = setTimeout(() => {
        if (!over.isConnected) return; // the chart has been redrawn
        card = h('div.ped-card', { style: { left: 0, top: 0 } }, cardLines(t, p, pf));
        el.appendChild(card);
        const b = over.getBoundingClientRect(), c = card.getBoundingClientRect(), edge = 6;
        const below = b.bottom - 2, fits = below + c.height + edge <= root.innerHeight;
        card.style.top = (fits ? below : Math.max(edge, b.top - c.height + 2)) + 'px';
        card.style.left = Math.max(edge, Math.min(b.left + 14, root.innerWidth - c.width - edge)) + 'px';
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
    const who = [pf.father, pf.mother].filter(Boolean).map(x => nameText(t, x)).join(' & ') || 'unknown';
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
      const who = sf.spouse ? ' (' + nameText(t, sf.spouse) + ')' : '';
      if (m && (m.date || m.place)) add('M', when(m) + who);
      else if (sf.family.notMarried) add('M', 'not married' + who);
    }
    if (d && (d.date || d.place)) add(SHORT[d.type] || 'D', when(d));
    if (!rows.length) rows.push(h('div.muted', 'No birth, marriage or death details recorded'));
    const pfs = t.parentFamilies(p.id);
    if (pfs.length > 1) add('Parents', pfs.map(x => parentsName(t, x)).join('; '));
    return rows;
  }

  /** Their main photo: under the name and beside the dates, so it takes no room from the name, or at the left of a box of two lines. One that can't be shown leaves no gap: the Individual page says what is wrong with it. */
  function boxPhoto(app, p, BH) {
    const photo = app.tree.mainPhoto(p), img = photo && FT.V.photoImg(app, photo.rec, 'ped-photo');
    if (!img || img.tagName !== 'IMG') return null;
    const under = BH >= 62, size = under ? Math.round(BH) - 30 : 24;
    Object.assign(img, { alt: '', draggable: false, decoding: 'async' });
    img.style.width = img.style.height = size + 'px';
    img.addEventListener('load', () => { const box = img.closest('.pbox'); if (box) { box.classList.add(under ? 'photo-under' : 'photo-left'); fit(box); } });
    return img;
  }

  /** Dates and places too long for their box: whole parts are left out at the end, rather than stopping in the middle of a word.
   * The full text is in the tooltip and the details shown when pointing at the box. */
  function fit(host) {
    for (const el of host.querySelectorAll('.y[data-ways]')) {
      for (const text of JSON.parse(el.dataset.ways)) { el.textContent = text; if (el.scrollWidth <= el.clientWidth) break; }
    }
  }

  function boxDetail(t, p, BH) {
    if (BH < 38) return h('span.y', t.lifespan(p));
    const b = t.birth(p), d = t.death(p);
    const line = (short, e, full) => {
      const text = e ? [FT.Dates.display(e.date), full ? e.place : ''].filter(Boolean).join(' · ') : '';
      return text ? short + ' ' + text : '';
    };
    // ways: the text, and shorter ones to use if it doesn't fit (see fit)
    const row = (ways) => h('div.y', { title: ways[0], 'data-ways': JSON.stringify(ways) }, ways[0]);
    if (BH >= 62) return [['b.', b], ['d.', d]].filter(([short, e]) => line(short, e, true)).map(([short, e]) => {
      const parts = (e.place || '').split(',').map(x => x.trim()).filter(Boolean);
      return row([line(short, e, true), ...parts.slice(1).map((x, i) => line(short, { date: e.date, place: parts.slice(0, parts.length - 1 - i).join(', ') }, true))]);
    });
    const dates = [line('b.', b), line('d.', d)].filter(Boolean).join('  ·  '), years = t.lifespan(p) || '';
    return row([dates || years, years].filter((x, i, all) => x && x !== all[i - 1]).concat(dates || years ? [] : ['']));
  }

  FT.Views.pedigree = { label: 'Pedigree', icon: '🌳', render };
})(window);
