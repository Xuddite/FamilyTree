/* whereabouts.js — who was where: the events that have a place, and where those are on the map. Nothing here draws, and nothing changes the tree. */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const FT = isNode ? require('./model.js') : root.FT;
  const Dates = isNode ? require('./dates.js') : root.FT.Dates;
  const Position = isNode ? require('./position.js') : root.FT.Position;

  const counts = (e) => !!e.place && FT.happened(e) && !FT.isNotMarriedMarker(e);
  const couple = (f) => [f.husband, f.wife].filter(Boolean);
  const visit = (e, ids) => ({ place: e.place, event: e, ids, own: Position.read(e.placeExtra) });

  /** Every event with a place: [{ place, event, ids: who was there, own: the position saved on this event, or null }] */
  function everyone(t) {
    return [...Object.values(t.data.people).map(p => [p.events, [p.id]]), ...Object.values(t.data.families).map(f => [f.events, couple(f)])]
      .flatMap(([events, ids]) => events.filter(counts).map(e => visit(e, ids)));
  }
  /** The same for one person's life, in order, with their marriages. Each has its number, from 1. */
  function life(t, pid) {
    return FT.lifeEvents(t, pid).filter(x => counts(x.e)).map((x, i) => Object.assign(visit(x.e, x.fam ? couple(x.fam.family) : [pid]), { n: i + 1 }));
  }

  /** Only the visits of one kind (type: as eventLabel says it) and from some years (from, to: numbers), each '' or null for any.
   * Returns { visits, undated: how many were left out because they have no year }. A date like "between 1850 and 1860" counts for all of those years. */
  function only(visits, { type, from, to }) {
    const has = (n) => n !== '' && n != null && Number.isFinite(+n), years = has(from) || has(to);
    const first = has(from) ? Dates.dayNumber(+from, 1, 1) : -Infinity, last = has(to) ? Dates.dayNumber(+to, 12, 31) : Infinity;
    let undated = 0;
    const out = visits.filter(v => {
      if (type && FT.eventLabel(v.event) !== type) return false;
      if (!years) return true;
      const date = FT.sortDate(v.event);
      let days = Dates.span(date);
      if (days && !days.every(Number.isFinite)) { const y = Dates.year(date); days = y == null ? null : [Dates.dayNumber(y, 1, 1), Dates.dayNumber(y, 12, 31)]; } // before or after a year: that year
      if (!days) { undated++; return false; }
      return days[0] <= last && days[1] >= first;
    });
    return { visits: out, undated };
  }

  /** Visits by person: [{ id, visits }], in the order they are first there. id is null for families without a husband or wife. */
  function byPerson(visits) {
    const out = new Map();
    for (const v of visits) for (const id of v.ids.length ? v.ids : [null]) {
      if (!out.has(id)) out.set(id, { id, visits: [] });
      out.get(id).visits.push(v);
    }
    return [...out.values()];
  }

  /** Where one event was: { lat, lon, sure }, where sure is 'saved' or what the place finder said (see find in places.js). null if that isn't known.
   * saved: from placePositions. found(place): what the finder said, if it was asked. */
  function where(v, saved, found) {
    if (v.own) return { ...v.own, sure: 'saved' };
    const x = saved.get(v.place);
    if (x && x.at.length) return { lat: x.at[0].lat, lon: x.at[0].lon, sure: 'saved' }; // from other events there
    const f = found(v.place);
    return f && f.at ? { lat: f.at.lat, lon: f.at.lon, sure: f.sure } : null;
  }
  const certain = (sure) => sure === 'saved' || sure === 'exact';

  /** The points on the map for these visits: { spots: [{ key, lat, lon, certain, visits, places, people }], missing }.
   * missing: the visits that aren't on the map. unsure: also show positions that aren't certain. */
  function spots(visits, saved, found, unsure) {
    const out = new Map(), missing = [];
    for (const v of visits) {
      const p = where(v, saved, found);
      if (!p || (!unsure && !certain(p.sure))) { missing.push(v); continue; }
      const key = Position.text(p);
      if (!out.has(key)) out.set(key, { key, lat: p.lat, lon: p.lon, certain: false, visits: [], places: new Set(), people: new Set() });
      const s = out.get(key);
      s.certain = s.certain || certain(p.sure);
      s.visits.push(v); s.places.add(v.place);
      for (const id of v.ids) s.people.add(id);
    }
    return { spots: [...out.values()], missing };
  }

  /** Points that would overlap on the screen, together. at(spot): [x, y] in pixels; size({ spots, people }): how large it is drawn (its radius).
   * Returns [{ x, y, r, spots, people }], the largest first. A group is where the point with the most people is. */
  function groups(list, at, size) {
    const GAP = 2, out = [];
    for (const s of list.slice().sort((a, b) => b.people.size - a.people.size)) {
      const [x, y] = at(s);
      let g = { x, y, spots: [s], people: new Set(s.people) };
      g.r = size(g);
      // Together it may be larger, and touch another one
      for (let i; (i = out.findIndex(o => Math.hypot(o.x - g.x, o.y - g.y) < o.r + g.r + GAP)) >= 0;) {
        const [o] = out.splice(i, 1), [a, b] = o.people.size >= g.people.size ? [o, g] : [g, o];
        g = { x: a.x, y: a.y, spots: [...a.spots, ...b.spots], people: new Set([...a.people, ...b.people]) };
        g.r = size(g);
      }
      out.push(g);
    }
    return out.sort((a, b) => b.people.size - a.people.size);
  }

  /** The numbers of events, short: "3", "1, 2, 4" or "1–3, 7". most: how many numbers or ranges before "…" */
  function numbers(list, most) {
    const runs = [];
    for (const n of [...new Set(list)].sort((a, b) => a - b)) {
      const last = runs[runs.length - 1];
      if (last && last[1] === n - 1) last[1] = n; else runs.push([n, n]);
    }
    const parts = runs.flatMap(([a, b]) => (b - a > 1 ? [a + '–' + b] : b > a ? [a, b] : [a]));
    return parts.length > most ? parts.slice(0, most).join(', ') + '…' : parts.join(', ');
  }

  /** The trips between these stops, in order: [{ from, to, back }], each only once. back: there is a trip the other way too */
  function trips(stops) {
    const out = [];
    stops.forEach((to, i) => {
      const from = stops[i - 1];
      if (i && from !== to && !out.some(x => x.from === from && x.to === to)) out.push({ from, to });
    });
    for (const x of out) x.back = out.some(y => y.from === x.to && y.to === x.from);
    return out;
  }

  /** Does a line between these longitudes leave at one edge of the map and come back at the other? Only for a short way over the date line,
   * like Fiji to Samoa: a long one, like Australia to Canada, is easier to follow straight across the map. */
  const overEdge = (from, to) => 360 - Math.abs(to - from) < 60;

  const api = { everyone, life, where, certain, spots, groups, numbers, trips, overEdge, only, byPerson };
  if (isNode) module.exports = api;
  else root.FT.Whereabouts = api;
})(typeof window !== 'undefined' ? window : globalThis);
