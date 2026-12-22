/* views/relationship.js — "How are we related?": how the current person is related to someone else
 * (the primary individual unless another is chosen), and the line of people that connects them.
 * Step, foster and in-law relationships are named as such and marked "not a blood relation". */
(function (root) {
  'use strict';
  const FT = root.FT;
  const { h, personLink } = FT.UI;

  const cap = (s) => s ? s.charAt(0).toUpperCase() + s.slice(1) : s;

  function render(app, el) {
    const t = app.tree;
    const st = app.viewState.relationship || (app.viewState.relationship = {});
    const bId = app.current;
    let aId = st.other && t.person(st.other) ? st.other : t.meta.homePerson;
    if (!t.person(aId) || aId === bId) aId = null; // nobody to compare with yet

    const changeA = async () => {
      const r = await FT.UI.pickPerson(app, { title: 'Compare with…', allowNew: false });
      if (r && r.id) { st.other = r.id; app.saveViewState(); app.render(); }
    };
    const changeB = async () => {
      const r = await FT.UI.pickPerson(app, { title: 'Choose a person', allowNew: false });
      if (r && r.id) app.go(r.id);
    };
    const swap = () => { if (!aId) return; st.other = bId; app.saveViewState(); app.go(aId); };

    el.appendChild(h('div.view-head', h('h1', 'How are they related?')));

    const who = (id, label, change) => h('div.rel-who',
      h('div.muted', label),
      h('div.rel-who-name', id ? personLink(app, id) : h('span.muted', 'nobody chosen')),
      h('button.btn.small', { onclick: change }, 'Change…'));
    el.appendChild(h('div.rel-pick',
      who(bId, 'How is', changeB),
      h('button.btn.small.rel-swap', { title: 'Swap the two people', onclick: swap, disabled: !aId }, '⇄'),
      who(aId, 'related to', changeA),
      aId && aId !== t.meta.homePerson && bId !== t.meta.homePerson && t.person(t.meta.homePerson)
        ? h('button.btn.small', { onclick: () => { delete st.other; app.saveViewState(); app.render(); } }, 'Back to ★ ' + t.displayName(t.meta.homePerson)) : null));

    if (!aId) {
      const recent = (app.recentPeople || []).filter(id => id !== bId && t.person(id)).slice(0, 6);
      el.appendChild(h('div.panel',
        h('p', { style: { marginTop: 0 } }, 'Choose someone to see how ', h('b', t.displayName(bId)), ' is related to them.'),
        h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' } },
          h('button.btn.primary', { onclick: changeA }, 'Choose a person…'),
          recent.length ? h('span.muted', { style: { marginLeft: '8px' } }, 'or') : null,
          recent.map(id => h('button.btn', { onclick: () => { st.other = id; app.saveViewState(); app.render(); } }, t.displayName(id))))));
      return;
    }

    const r = t.relationship(aId, bId);
    const A = t.displayName(aId), B = t.displayName(bId);
    const panel = h('div.panel.rel-result');
    el.appendChild(panel);

    if (r.kind === 'none') {
      panel.append(h('div.rel-sentence', 'No relationship found between ', B, ' and ', A, '.'),
        h('p.muted', 'They aren\'t connected by blood, by a step or foster link, or by one marriage. ' +
          'They may be connected more distantly, or some of the people in between haven\'t been entered yet.'));
      return;
    }

    panel.append(
      h('div.rel-sentence', B, ' is ', A, '’s ', h('b', r.term), '.'),
      h('div', r.blood
        ? h('span.rel-badge.blood', 'Blood relative')
        : h('span.rel-badge.notblood', 'Not a blood relation'),
        r.kind === 'blood' && r.half ? h('span.muted', '  · shares only one ancestor in that generation, not a couple') : null));
    panel.append(...explain(app, r, aId, bId));

    if (r.up) el.appendChild(chart(app, r, aId, null));
    else if (r.kind === 'in-law') el.appendChild(chart(app, r.base, r.side === 'a' ? r.spouse.id : aId, r));
  }

  /** Plain-words notes under the headline. */
  function explain(app, r, aId, bId) {
    const t = app.tree;
    const out = [];
    const name = (p) => t.displayName(p);
    const names = (list) => list.map(name).join(' and ');
    const parentWord = (p) => t.parentLabel(p).toLowerCase();
    if (r.kind === 'blood' && r.gA > 0 && r.gB > 0) {
      out.push(h('p', 'Closest common ancestor' + (r.ancestors.length > 1 ? 's' : '') + ': ', h('b', names(r.ancestors)), '.'));
    }
    if (r.kind === 'step' || r.kind === 'foster') {
      out.push(h('p', 'The line between them goes through a ' + r.kind + ' link rather than a birth parent:'));
      out.push(h('ul.rel-steps', r.steps.map(s => h('li', stepText(t, s)))));
      if (r.ancestors && r.gA > 0 && r.gB > 0) out.push(h('p.muted', 'Counted from ' + names(r.ancestors) + ', as if that link were a parent.'));
    }
    if (r.kind === 'spouse') out.push(h('p.muted', 'Related by marriage only.'));
    if (r.kind === 'in-law') {
      const base = r.base;
      out.push(h('p', 'Related by marriage: ',
        r.side === 'a'
          ? [name(r.spouse), ' (', name(aId), '’s ', t.spouseLabel(r.spouse).toLowerCase(), ') is ', name(bId) + '’s ', relBack(t, r.spouse.id, bId), '.']
          : [name(r.spouse), ' (', name(bId), '’s ', t.spouseLabel(r.spouse).toLowerCase(), ') is ', name(aId), '’s ', base.term, '.']));
      if (base.steps) out.push(h('ul.rel-steps', base.steps.map(s => h('li', stepText(t, s)))));
    }
    return out;

    function relBack(t2, x, y) { const k = t2.relationship(y, x); return k.term || 'relative'; }
    function stepText(t2, s) {
      if (s.link === 'marriage') return [h('b', name(s.parent)), ' married ', name(s.through), ', ', name(s.child), '’s ', parentWord(s.through), ' (so is ', name(s.child), '’s step-', parentWord(s.parent), ')'];
      return [h('b', name(s.parent)), ' is ', name(s.child), '’s ', s.link + '-' + parentWord(s.parent)];
    }
  }

  /**
   * The two lines of descent from the common ancestor(s), side by side: the compared person's line
   * on the left, the current person's on the right. r is a blood/step result; leftEnd is the person
   * the left line ends at (the compared person, or their spouse for an in-law). inlaw adds the marriage.
   */
  function chart(app, r, leftEnd, inlaw) {
    const t = app.tree;
    const aId = app.viewState.relationship && app.viewState.relationship.other && t.person(app.viewState.relationship.other) ? app.viewState.relationship.other : t.meta.homePerson;
    const box = (p, end) => {
      const rel = p.id === aId ? null : t.relationship(aId, p.id);
      return h('div.rel-box.sex-' + p.sex + (end ? '.end' : ''),
        h('div', personLink(app, p, { view: 'relationship', years: false })),
        h('div.muted.small', [t.lifespan(p), rel && rel.term ? cap(rel.term) : p.id === aId ? '(compared with)' : ''].filter(Boolean).join(' · ')));
    };
    const link = (entry) => {
      // entry is the parent end of the link; its .link says how it is a parent of the one below
      const kind = entry.link;
      if (!kind || kind === 'blood') return h('div.rel-link');
      const label = kind === 'marriage' ? 'step (married ' + t.displayName(entry.through) + ')' : kind;
      return h('div.rel-link.step', h('span.tagpill.warn', label));
    };

    const top = r.ancestors;
    const left = r.up.slice(0, -1).reverse();      // from just below the ancestor down to the left end
    const right = r.down.slice(1);                  // from just below the ancestor down to the right end
    const col = (items, parentOf) => h('div.rel-col', items.map((x, i) => [link(parentOf(i)), box(x.person, i === items.length - 1)]));

    const wrap = h('div.panel.rel-chart');
    wrap.appendChild(h('h3', 'How they connect'));
    const topBoxes = top.map(p => box(p, top.length === 1 && (p.id === leftEnd || p.id === app.current)));
    // A couple at the top is drawn as one family unit: a marriage line between the two, from whose
    // middle a single line drops and then forks to both lines of descent.
    const topRow = topBoxes.length === 2
      ? h('div.rel-top.couple', topBoxes[0], h('div.rel-wed', { title: 'A couple: the parents of both lines' }, h('span', '⚭')), topBoxes[1])
      : h('div.rel-top', topBoxes);
    const leftCol = col(left, (i) => i === 0 ? r.up[r.up.length - 1] : left[i - 1]);
    const rightCol = col(right, (i) => i === 0 ? r.down[0] : right[i - 1]);
    if (inlaw) {
      const m = h('div.rel-marr', h('span.tagpill', 'married'));
      if (inlaw.side === 'a') leftCol.append(m, box(t.person(aId), true));
      else rightCol.append(m, box(t.person(app.current), true));
    }
    const cols = [leftCol, rightCol].filter(c => c.childElementCount);
    // With two lines, a short drop meets a bar joining the two columns' centres; each column's own
    // first link then carries on down. With one line, that column's first link is the drop.
    wrap.appendChild(h('div.rel-tree' + (cols.length === 2 ? '.two' : ''),
      topRow,
      cols.length === 2 ? [h('div.rel-link.rel-drop'), h('div.rel-fork')] : null,
      cols));
    return wrap;
  }

  FT.Views.relationship = { label: 'Relationship', icon: '🔗', render };
})(window);
