/* whereabouts.js — who was where: the events that have a place, and where those are on the map. Nothing here draws, and nothing changes the tree. */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const FT = isNode ? require('./model.js') : root.FT;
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

  /** Points that would overlap on the screen, together. at(spot): [x, y] in pixels; size(people): how large it is drawn (its radius).
   * Returns [{ x, y, r, spots, people }], the largest first. */
  function groups(list, at, size) {
    const out = [];
    for (const s of list.slice().sort((a, b) => b.people.size - a.people.size)) {
      const [x, y] = at(s), r = size(s.people.size), g = out.find(o => Math.hypot(o.x - x, o.y - y) < (o.r + r) * 0.8);
      if (!g) { out.push({ x, y, r, spots: [s], people: new Set(s.people) }); continue; }
      g.spots.push(s);
      for (const id of s.people) g.people.add(id);
      g.r = size(g.people.size);
    }
    return out;
  }

  const api = { everyone, life, where, certain, spots, groups };
  if (isNode) module.exports = api;
  else root.FT.Whereabouts = api;
})(typeof window !== 'undefined' ? window : globalThis);
