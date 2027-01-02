/* views/descendants.js — everyone descended from the current person, as a collapsible outline. */
(function (root) {
  'use strict';
  const FT = root.FT;
  const { h, personLink, nameText, numberMark } = FT.UI;

  function render(app, el) {
    const t = app.tree;
    const pid = app.current;
    const st = app.viewState.descendants || (app.viewState.descendants = { gens: 4 });
    const collapsed = app._descCollapsed || (app._descCollapsed = new Set());
    const places = t.descendantPlaces(pid, st.gens), seen = new Set(); // each person has their children shown once, where they are nearest

    const tools = h('div.tools', h('span.muted', 'Generations'),
      [2, 3, 4, 6, 10, 99].map(n => h('button.btn.small' + (n === st.gens ? '.primary' : ''), { onclick: () => { st.gens = n; collapsed.clear(); app.saveViewState(); app.render(); } }, n === 99 ? 'All' : String(n))),
      h('button.btn.small', { onclick: () => { collapsed.clear(); app.render(); } }, 'Expand all'));
    el.appendChild(h('div.view-head', h('h1', 'Descendants of ', nameText(t, pid), numberMark(t.person(pid))), tools));

    function node(p, gen, via, tags, from) {
      const loop = places.get(p.id).from !== (from || '');
      seen.add(p.id);
      const fams = t.spouseFamilies(p.id);
      // p's own child is listed once, under the birth or adoptive family, not again under a step-parent p married
      const kidsOf = (sf) => t.ownChildren(p.id, sf.fam);
      const hasKids = fams.some(sf => kidsOf(sf).length);
      const key = (via || '') + '>' + p.id;
      const isCollapsed = collapsed.has(key);
      const canGo = gen < st.gens && hasKids && !loop;
      const li = h('li');
      li.appendChild(h('div.row',
        canGo ? h('button.tog', { title: isCollapsed ? 'Show children' : 'Hide children', onclick: () => { isCollapsed ? collapsed.delete(key) : collapsed.add(key); app.render(); } }, isCollapsed ? '▶' : '▼') : h('span.tog', ''),
        h('span.gen', String(gen)),
        personLink(app, p),
        tags,
        loop ? h('span.tagpill.warn', 'appears more than once') : null,
        !canGo && hasKids && !loop ? h('span.muted', ' … more') : null));
      for (const sf of fams) {
        li.appendChild(h('div.sp', !t.event(sf.family, 'MARR') && (sf.family.notMarried || !sf.spouse) ? 'with ' : 'm. ' + marriageYear(t, sf.family), personLink(app, sf.spouse, { blank: sf.family.children.length && !t.event(sf.family, 'MARR') ? 'unknown other parent' : 'unknown spouse' }), marriageEnd(t, sf.family)));
        if (canGo && !isCollapsed && kidsOf(sf).length) {
          const ul = h('ul');
          for (const c of kidsOf(sf)) ul.appendChild(node(c, gen + 1, key, FT.V.childTags(app, c, sf.fam, [p.id]), p.id + '|' + sf.fam));
          li.appendChild(ul);
        }
      }
      return li;
    }

    const tree = h('div.desc.panel', h('ul', node(t.person(pid), 1, '')));
    el.appendChild(tree);
    el.querySelector('.view-head h1').appendChild(h('span.muted', { style: { fontSize: '.7em', marginLeft: '10px' } }, seen.size + (seen.size === 1 ? ' person' : ' people') + ' shown'));
  }

  function marriageYear(t, f) {
    const m = t.event(f, 'MARR'), y = m ? FT.Dates.year(m.date) : null;
    return y ? FT.Dates.yearText(y) + ' ' : '';
  }

  function marriageEnd(t, f) {
    return h('span.years', (f.notMarried && !t.event(f, 'MARR') ? ' (not married)' : '') + (t.event(f, 'DIV') ? ' (divorced)' : ''));
  }

  FT.Views.descendants = { label: 'Descendants', icon: '⤵', render };
})(window);
