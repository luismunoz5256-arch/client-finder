// Pure logic: no page, no Google. Tested by core.test.js.
(function (root) {
  const M = 111320; // metres per degree of latitude

  // ---- geometry: points are [lat, lng]; work in metres around an origin ----
  const toXY = (p, o) => [(p[1] - o[1]) * M * Math.cos(o[0] * Math.PI / 180), (p[0] - o[0]) * M];
  const toLL = (q, o) => [o[0] + q[1] / M, o[1] + q[0] / (M * Math.cos(o[0] * Math.PI / 180))];
  function metres(a, b) { const [x, y] = toXY(b, a); return Math.hypot(x, y); }

  function segDist(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
  }
  function inside(p, poly) {
    let hit = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i], b = poly[j];
      if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) hit = !hit;
    }
    return hit;
  }
  const STREET = 90; // how far from the drawn line still counts as "on the street"

  // Distance in metres from a point to the zone; 0 = in it.
  function zoneDist(xy, zone, o) {
    const pts = zone.pts.map(p => toXY(p, o));
    const street = zone.kind === 'street';
    if (!street && inside(xy, pts)) return 0;
    let d = Infinity;
    const n = street ? pts.length - 1 : pts.length;
    for (let i = 0; i < n; i++) d = Math.min(d, segDist(xy, pts[i], pts[(i + 1) % pts.length]));
    return street ? Math.max(0, d - STREET) : d;
  }
  const inZone = (p, zone) => zoneDist(toXY(p, zone.pts[0]), zone, zone.pts[0]) === 0;

  // Square tiles covering the zone. half = half the side, in metres.
  function firstTiles(zone) {
    const o = zone.pts[0], pts = zone.pts.map(p => toXY(p, o)), pad = zone.kind === 'street' ? STREET : 0;
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const x0 = Math.min(...xs) - pad, x1 = Math.max(...xs) + pad, y0 = Math.min(...ys) - pad, y1 = Math.max(...ys) + pad;
    const max = zone.kind === 'street' ? 500 : 2000;
    const nx = Math.max(1, Math.ceil((x1 - x0) / max)), ny = Math.max(1, Math.ceil((y1 - y0) / max));
    const half = Math.max((x1 - x0) / nx, (y1 - y0) / ny, 60) / 2, out = [];
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++)
      out.push({ x: x0 + (i + .5) * (x1 - x0) / nx, y: y0 + (j + .5) * (y1 - y0) / ny, half });
    return out.filter(t => touches(t, zone, o));
  }
  const touches = (t, zone, o) => zoneDist([t.x, t.y], zone, o) <= t.half * Math.SQRT2;
  const split = t => [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => ({ x: t.x + a * t.half / 2, y: t.y + b * t.half / 2, half: t.half / 2 }));

  // Google returns at most 20 places per search, so a full answer means "there are more":
  // cut that tile in four and ask again. search({lat,lng,radius}) -> [{id,lat,lng,...}]
  async function sweep(zone, search, { tiles, maxCalls = 60, onProgress = () => {} } = {}) {
    const o = zone.pts[0], found = new Map(), queue = tiles ? [...tiles] : firstTiles(zone);
    let calls = 0, crowded = 0;
    while (queue.length && calls < maxCalls) {
      const t = queue.shift(), [lat, lng] = toLL([t.x, t.y], o);
      let got;
      try { got = await search({ lat, lng, radius: t.half * Math.SQRT2 }); }
      catch (error) { return { places: [...found.values()], calls, left: [t, ...queue], crowded, error }; }
      calls++;
      for (const p of got) if (inZone([p.lat, p.lng], zone)) found.set(p.id, p);
      if (got.length >= 20) {
        if (t.half > 30) queue.push(...split(t).filter(s => touches(s, zone, o)));
        else crowded++;
      }
      onProgress({ calls, found: found.size, left: queue.length });
    }
    return { places: [...found.values()], calls, left: queue, crowded };
  }

  // ---- chains ----
  const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/['’`.]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const CHAINS = `McDonald's|Burger King|Wendy's|Whataburger|Jack in the Box|Sonic Drive-In|Carl's Jr|Hardee's|Five Guys|In-N-Out|Dairy Queen|Arby's|Subway|Jimmy John's|Jersey Mike's|Firehouse Subs|Schlotzsky's|Quiznos|Taco Bell|Del Taco|Taco Cabana|Chipotle|Qdoba|Moe's Southwest|KFC|Popeyes|Church's|Chick-fil-A|Raising Cane's|Wingstop|Buffalo Wild Wings|Zaxby's|Wing Daddy's|Pizza Hut|Domino's|Little Caesars|Papa John's|Papa Murphy's|Marco's Pizza|CiCi's|Chuck E Cheese|Peter Piper Pizza|Blaze Pizza|Pieology|Mod Pizza|Starbucks|Dunkin|Dutch Bros|Krispy Kreme|Einstein Bros|Panera|Corner Bakery|Smoothie King|Jamba|Tropical Smoothie|Baskin Robbins|Cold Stone|Marble Slab|Crumbl|Nothing Bundt|Insomnia Cookies|Applebee's|Chili's|TGI Friday|Red Lobster|Olive Garden|LongHorn Steakhouse|Texas Roadhouse|Outback Steakhouse|Cheesecake Factory|Red Robin|Denny's|IHOP|Waffle House|Village Inn|Cracker Barrel|Golden Corral|Luby's|Furr's|BJ's Restaurant|Dave and Buster's|Hooters|Twin Peaks|Cheddar's|Carrabba's|Bonefish Grill|PF Chang's|Panda Express|Pei Wei|Genghis Grill|Freddy's Frozen|Culver's|Shake Shack|Long John Silver's|Captain D's|Dickey's|Rudy's Country Store|Famous Dave's|Pollo Loco|El Pollo Loco|Pluckers|First Watch|Mimi's|Marriott|Courtyard by|Hilton|Hampton Inn|DoubleTree|Embassy Suites|Homewood Suites|Home2 Suites|Tru by|Holiday Inn|Candlewood|Staybridge|Hyatt|Best Western|La Quinta|Days Inn|Super 8|Motel 6|Studio 6|Red Roof|Comfort Inn|Comfort Suites|Quality Inn|Sleep Inn|Econo Lodge|Extended Stay|Wyndham|Microtel|Ramada|Residence Inn|Fairfield|SpringHill|TownePlace|Aloft|Radisson|Baymont|Travelodge|Howard Johnson`.split('|').map(norm);
  const isChain = name => { const n = norm(name); return CHAINS.some(c => n === c || n.startsWith(c + ' ')); };

  // ---- visits ----
  const RESULTS = {
    client: 'Client', lost: 'Lost client', yes: 'Interested', maybe: 'Maybe', no: 'Not interested', back: 'Come back', wait: 'No answer yet', new: 'Not visited'
  };
  const latest = rec => (rec && rec.visits || []).reduce((a, v) => !a || v.at >= a.at ? v : a, null);
  // "No answer yet" to a call or text does not change what we know about a place.
  const status = rec => { const v = latest({ visits: (rec && rec.visits || []).filter(x => x.result !== 'wait') }); return v ? v.result : 'new'; };
  const pad2 = n => String(n).padStart(2, '0');
  const day = (d = new Date()) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const addDays = (s, n) => { const [y, m, d] = s.split('-').map(Number); return day(new Date(y, m - 1, d + n)); };

  function stats(db, today) {
    const recs = Object.values(db.places), all = recs.flatMap(r => r.visits), month = today.slice(0, 7);
    const by = {}; for (const r of recs) if (status(r) !== 'new') by[status(r)] = (by[status(r)] || 0) + 1;
    return {
      visited: recs.filter(r => status(r) !== 'new').length, by,
      monthVisits: all.filter(v => v.at.slice(0, 7) === month && !v.how).length,
      monthCalls: all.filter(v => v.at.slice(0, 7) === month && v.how).length,
      priceLists: recs.filter(r => r.visits.some(v => v.price)).length
    };
  }
  function coverage(zone, db) {
    const ids = (zone.ids || []).filter(i => !(db.places[i] && db.places[i].hidden));
    return { total: ids.length, done: ids.filter(i => status(db.places[i]) !== 'new').length };
  }
  const due = (db, today) => Object.entries(db.places).filter(([, r]) => r.follow && r.follow <= today && !r.hidden)
    .sort((a, b) => a[1].follow < b[1].follow ? -1 : 1).map(([id]) => id);

  // Planned stops stay planned until visited; ones done on an earlier day drop off.
  const planIds = (db, today) => (db.plan.ids || []).filter(id => db.plan.date === today || !((db.places[id] || {}).visits || []).some(v => v.at >= db.plan.date && v.at < today));

  // Which saved or found places match a map filter.
  const FILTERS = { all: 'All', new: 'Not visited', plan: 'Planned', visited: 'Visited', client: 'Clients', lost: 'Lost clients', yes: 'Interested', maybe: 'Maybe', back: 'Come back', due: 'Follow-up due', price: 'Has price list', samples: 'Has samples', no: 'Not interested' };
  function matches(filter, id, db, today) {
    const r = db.places[id], s = status(r);
    if (filter === 'all') return true;
    if (filter === 'plan') return planIds(db, today).includes(id);
    if (filter === 'visited') return s !== 'new';
    if (filter === 'due') { const l = lead(r, today); return !!l && l.late >= 0; }
    if (filter === 'price') return !!(r && r.visits.some(v => v.price));
    if (filter === 'samples') return !!(r && r.visits.some(v => v.samples));
    return s === filter;
  }

  // Short driving order: always the closest next stop.
  // cost(stop) under 1 makes a better prospect feel closer.
  function order(stops, from, cost = () => 1) {
    const rest = [...stops], out = [];
    let at = from || (rest[0] && [rest[0].lat, rest[0].lng]);
    while (rest.length) {
      let k = 0, best = Infinity;
      rest.forEach((s, i) => { const d = (metres(at, [s.lat, s.lng]) + 150) * cost(s); if (d < best) { best = d; k = i; } });
      const [s] = rest.splice(k, 1); out.push(s); at = [s.lat, s.lng];
    }
    return out;
  }

  // ---- suggestions ----
  const RULES = {
    wait: { samples: 4, yes: 5, maybe: 10, back: 3, no: 30 }, // days until the next contact
    giveUp: 3,        // contacts in a row without interest, then stop suggesting
    target: 'mexican' // the kind of place that suits the business best, until the visits say otherwise
  };
  const KINDS = { mexican: 'Mexican restaurant', other: 'Other restaurant', bar: 'Bar or club', cafe: 'Café or bakery', hotel: 'Hotel or events' };
  function kindOf(name, type) {
    const t = String(type || ''), n = ' ' + norm(name) + ' ';
    if (/mexican|taco|burrito/.test(t) || / (tacos?|taqueria|mexican[ao]?s?|burritos?|menudo|gorditas?|birria|tortas?|carnitas|antojitos|mariscos) /.test(n)) return 'mexican';
    if (/(^|_)(bar|pub)$|night_club/.test(t) && !/juice/.test(t)) return 'bar';
    if (/cafe|coffee|bakery|juice|dessert|ice_cream/.test(t)) return 'cafe';
    if (/hotel|motel|lodging|catering|banquet|event/.test(t)) return 'hotel';
    return 'other';
  }
  const daysBetween = (a, b) => { const f = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); }; return Math.round((f(b) - f(a)) / 864e5); };
  const ago = n => n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`;

  // When and why to contact a place again. Clients send their own orders and lost clients are your call, so only a date you set brings them up.
  function lead(r, today) {
    const s = status(r), last = latest(r);
    if (!last || r.hidden) return null;
    if (r.follow) return { due: r.follow, late: daysBetween(r.follow, today), score: 8, why: 'You set this follow-up' };
    if (s === 'client' || s === 'lost') return null;
    const v = [...r.visits].sort((a, b) => a.at < b.at ? 1 : a.at > b.at ? -1 : (b.u || 0) - (a.u || 0));
    let cold = 0; for (const x of v) { if (x.result === 'yes' || x.result === 'maybe') break; cold++; }
    if (cold >= RULES.giveUp) return null;
    const gave = v.find(x => x.samples), fresh = gave && s !== 'no' && daysBetween(gave.at, last.at) <= 14;
    const wait = last.result === 'wait' ? 3 : fresh ? RULES.wait.samples : RULES.wait[s] || 3;
    const due = addDays(last.at, wait), n = daysBetween(last.at, today), did = last.how === 'call' ? 'called' : last.how === 'text' ? 'texted' : 'visited';
    const why = last.result === 'wait' ? `No answer when you ${did} ${ago(n)}` : fresh && last === gave ? `You left samples ${ago(n)}` : `${RESULTS[s] || 'Contacted'}, ${did} ${ago(n)}`;
    return { due, late: daysBetween(due, today), score: ({ yes: 6, maybe: 3, back: 4, no: 0 }[s] ?? 2) + (fresh ? 3 : 0), why, tryVisit: !!last.how };
  }
  const leads = (db, today) => Object.entries(db.places).map(([id, r]) => ({ id, ...lead(r, today) })).filter(l => l.due && l.late >= 0)
    .sort((a, b) => (b.score + Math.min(b.late, 10) / 3) - (a.score + Math.min(a.late, 10) / 3) || (a.id < b.id ? -1 : 1));

  // Share of places that became interested or clients. Starts from a guess, so a few visits do not swing it.
  const won = r => ['yes', 'client'].includes(status(r));
  function rate(recs, guess = .3) { const n = recs.length, w = recs.filter(won).length; return { n, won: w, p: (w + guess * 4) / (n + 4) }; }
  const seen = db => Object.values(db.places).filter(r => status(r) !== 'new' && !r.hidden);
  const kindRate = (db, kind) => rate(seen(db).filter(r => (r.kind || 'other') === kind), kind === RULES.target ? .5 : .25);
  function patterns(db) {
    const out = [];
    for (const k of Object.keys(KINDS)) { const r = kindRate(db, k); if (r.n >= 3) out.push({ label: KINDS[k], ...r }); }
    for (const z of db.zones) { const r = rate((z.ids || []).map(i => db.places[i]).filter(x => x && status(x) !== 'new' && !x.hidden)); if (r.n >= 3) out.push({ label: z.name, ...r }); }
    return out.sort((a, b) => b.p - a.p);
  }

  const middle = pts => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
  const km = (a, b) => metres(a, b) / 1000;
  const miles = k => k * .621 < 1 ? 'under a mile' : `about ${Math.round(k * .621)} mile${Math.round(k * .621) === 1 ? '' : 's'}`;

  // Up to three choices: go back to leads, continue a zone, try somewhere new. skip rotates the ideas.
  function suggest({ db, today, start, posOf, open, areas, stops = 6, skip = 0 }) {
    const out = [], turn = (list, n) => list.length ? list[n % list.length] : null;
    const planned = new Set(planIds(db, today));
    const due = leads(db, today).filter(l => !planned.has(l.id)).map(l => ({ ...l, pos: posOf(l.id) })).filter(l => l.pos);
    if (due.length) {
      const seed = turn(due.slice(0, 5), skip), at = [seed.pos.lat, seed.pos.lng];
      const near = due.filter(l => l !== seed && km(at, [l.pos.lat, l.pos.lng]) < 5).slice(0, stops - 1), ids = [seed.id, ...near.map(l => l.id)];
      out.push({ type: 'leads', ids, at, title: ids.length > 1 ? `Go back to ${ids.length} leads` : 'Go back to a lead', why: [seed.why, ids.length > 1 ? 'They are within a few miles of each other' : '', ids.length < stops ? 'New places nearby fill the other stops' : ''].filter(Boolean) });
    }
    const zones = db.zones.map(z => {
      const ids = open(z), left = ids.filter(i => status(db.places[i]) === 'new' && !planned.has(i)).length, r = rate(ids.map(i => db.places[i]).filter(x => x && status(x) !== 'new'));
      const d = start ? km(start, middle(z.pts)) : 0, back = due.filter(l => ids.includes(l.id)).length;
      return { z, left, r, d, back, score: Math.min(left, 12) / 6 + r.p * 5 + back - d / 8 };
    }).filter(x => x.left > 0 || !(x.z.ids || []).length).sort((a, b) => b.score - a.score || (a.z.id < b.z.id ? -1 : 1));
    const best = turn(zones, skip);
    if (best) out.push({ type: 'zone', zoneId: best.z.id, title: `Continue ${best.z.name}`, why: [best.left ? `${best.left} place${best.left > 1 ? 's' : ''} not visited yet` : 'Not searched yet', best.r.n >= 2 ? `${best.r.won} of ${best.r.n} visited here showed interest` : '', best.back ? `${best.back} lead${best.back > 1 ? 's' : ''} to follow up` : '', start ? `${miles(best.d)} from your start`.replace(/^./, x => x.toUpperCase()) : ''].filter(Boolean) });
    const been = Object.keys(db.places).filter(i => status(db.places[i]) !== 'new').map(posOf).filter(Boolean);
    const from = start || [areas[0].at[0], areas[0].at[1]];
    const fresh = areas.filter(a => !db.zones.some(z => norm(z.name).includes(norm(a.name)) || km(middle(z.pts), a.at) < .8) && been.filter(p => km([p.lat, p.lng], a.at) < 1.2).length < 3)
      .map(a => ({ a, d: km(from, a.at) })).sort((x, y) => x.d - y.d);
    for (let i = 0; out.length < 3 && i < 2 && fresh[i]; i++) {
      const f = turn(fresh, skip * 2 + i);
      out.push({ type: 'area', area: f.a, title: `Try ${f.a.name}`, why: ['You have few or no visits here', `Looks for local places first: ${KINDS[bestKind(db)]}`, start ? `${miles(f.d)} from your start`.replace(/^./, x => x.toUpperCase()) : ''].filter(Boolean) });
    }
    return out;
  }
  const bestKind = db => Object.keys(KINDS).map(k => [k, kindRate(db, k).p]).sort((a, b) => b[1] - a[1])[0][0];

  // Google allows saved coordinates for 30 days; the place ID and the user's own notes stay.
  const DAYS30 = 30 * 864e5;
  function expire(db, now) { for (const r of Object.values(db.places)) if (r.pos && now - r.pos.t > DAYS30) delete r.pos; return db; }

  const blank = () => ({ v: 1, places: {}, zones: [], plan: { date: '', ids: [] }, prefs: {}, usage: {}, opts: { groups: ['food', 'bar', 'cafe'], chains: false }, lastBackup: 0, dirty: 0 });

  // Bring a backup in without losing anything already here.
  function merge(db, add) {
    if (!add || add.v !== 1 || typeof add.places !== 'object' || !add.places || !Array.isArray(add.zones)) throw new Error('This is not a backup from this app.');
    for (const [id, r] of Object.entries(add.places)) {
      if (!r || !Array.isArray(r.visits)) throw new Error('This backup is damaged.');
    }
    for (const [id, r] of Object.entries(add.places)) {
      const mine = db.places[id];
      if (!mine) { db.places[id] = r; continue; }
      const seen = new Set(mine.visits.map(v => v.id));
      mine.visits.push(...r.visits.filter(v => !seen.has(v.id)));
      for (const k of ['label', 'contact', 'phone', 'follow', 'hidden', 'wants', 'kind', 'addr']) if (mine[k] === undefined || mine[k] === '') { if (r[k] !== undefined) mine[k] = r[k]; }
    }
    if (add.prefs && add.prefs.start && !(db.prefs && db.prefs.start)) db.prefs = add.prefs;
    const zs = new Set(db.zones.map(z => z.id));
    db.zones.push(...add.zones.filter(z => !zs.has(z.id)));
    return db;
  }

  // ---- syncing ----
  // Same data gives the same text on every device, whatever order it was written in.
  const canon = v => JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(y => [y, x[y]])) : x);
  const clone = v => JSON.parse(JSON.stringify(v));
  const recBody = r => { const { pos, u, visits, gone, ...rest } = r; return canon(rest); };
  const zoneBody = z => { const { u, ...rest } = z; return canon(rest); };
  const visitBody = zoneBody;
  const copyOf = db => clone({ places: db.places, zones: db.zones, plan: db.plan, prefs: db.prefs || {} });

  // Compare with the last saved copy and mark what changed with the time. Deletions leave a marker.
  function stamp(db, prev, now) {
    for (const [id, r] of Object.entries(db.places)) {
      const old = prev.places[id], was = new Map((old ? old.visits : []).map(v => [v.id, v]));
      const t = Math.max(now, (old && old.u || 0) + 1);
      if (!old || recBody(old) !== recBody(r)) r.u = t;
      for (const v of r.visits) {
        const o = was.get(v.id); was.delete(v.id);
        if (!o || visitBody(o) !== visitBody(v)) { v.u = Math.max(now, (o && o.u || 0) + 1, (r.gone && r.gone[v.id] || 0) + 1); if (r.gone) delete r.gone[v.id]; }
      }
      for (const [vid, v] of was) (r.gone = r.gone || {})[vid] = Math.max(now, (v.u || 0) + 1);
    }
    const zs = new Map(prev.zones.map(z => [z.id, z])); db.goneZones = db.goneZones || {};
    for (const z of db.zones) {
      const o = zs.get(z.id); zs.delete(z.id);
      if (!o || zoneBody(o) !== zoneBody(z)) { z.u = Math.max(now, (o && o.u || 0) + 1, (db.goneZones[z.id] || 0) + 1); delete db.goneZones[z.id]; }
    }
    for (const [id, z] of zs) db.goneZones[id] = Math.max(now, (z.u || 0) + 1);
    if (zoneBody(prev.plan) !== zoneBody(db.plan)) db.plan.u = Math.max(now, (prev.plan.u || 0) + 1);
    db.prefs = db.prefs || {}; if (zoneBody(prev.prefs || {}) !== zoneBody(db.prefs)) db.prefs.u = Math.max(now, ((prev.prefs || {}).u || 0) + 1);
    return db;
  }

  // What the cloud holds: one text per place, zone and plan. Google's coordinates are left out.
  function toItems(db) {
    const out = new Map();
    for (const [id, r] of Object.entries(db.places)) {
      const { pos, ...rest } = r, gone = r.gone && Object.keys(r.gone).length ? r.gone : undefined;
      out.set('p_' + id, canon({ ...rest, gone, visits: [...r.visits].sort((a, b) => a.id < b.id ? -1 : 1) }));
    }
    for (const z of db.zones) out.set('z_' + z.id, canon(z));
    for (const [id, u] of Object.entries(db.goneZones || {})) out.set('z_' + id, canon({ id, del: true, u }));
    if (db.plan.date) out.set('plan', canon(db.plan));
    if (db.prefs && db.prefs.start) out.set('prefs', canon(db.prefs));
    return out;
  }
  const wins = (a, b, body) => (a.u || 0) !== (b.u || 0) ? (a.u || 0) > (b.u || 0) : body(a) > body(b);
  const become = (mine, theirs, keepKeys) => { for (const k of Object.keys(mine)) if (!keepKeys.includes(k)) delete mine[k]; for (const [k, v] of Object.entries(theirs)) if (!keepKeys.includes(k)) mine[k] = v; };

  // Bring one cloud item in. Changes objects in place, because open screens hold on to them.
  function takeItem(db, key, text) {
    const x = JSON.parse(text);
    if (key === 'plan') { if (wins(x, db.plan, zoneBody)) become(db.plan, x, []); return; }
    if (key === 'prefs') { db.prefs = db.prefs || {}; if (wins(x, db.prefs, zoneBody)) become(db.prefs, x, []); return; }
    const id = key.slice(2);
    if (key.startsWith('z_')) {
      const i = db.zones.findIndex(z => z.id === id), mine = db.zones[i]; db.goneZones = db.goneZones || {};
      const goneAt = db.goneZones[id] || 0;
      if (x.del) {
        if (mine && (mine.u || 0) > x.u) return;
        if (mine) db.zones.splice(i, 1);
        db.goneZones[id] = Math.max(goneAt, x.u);
      } else if (goneAt >= (x.u || 0) && goneAt) return;
      else if (!mine) { db.zones.push(x); delete db.goneZones[id]; }
      else if (wins(x, mine, zoneBody)) become(mine, x, []);
      return;
    }
    if (!key.startsWith('p_')) return;
    const mine = db.places[id];
    if (!mine) { db.places[id] = x; return; }
    if (wins(x, mine, recBody)) become(mine, x, ['visits', 'gone', 'pos']);
    const gone = { ...(mine.gone || {}) };
    for (const [v, t] of Object.entries(x.gone || {})) gone[v] = Math.max(gone[v] || 0, t);
    const have = new Map(mine.visits.map(v => [v.id, v]));
    for (const v of x.visits) { const m = have.get(v.id); if (!m) mine.visits.push(v); else if (wins(v, m, visitBody)) become(m, v, []); }
    for (let i = mine.visits.length - 1; i >= 0; i--) {
      const v = mine.visits[i];
      if (gone[v.id] === undefined) continue;
      if (gone[v.id] >= (v.u || 0)) mine.visits.splice(i, 1); else delete gone[v.id];
    }
    if (Object.keys(gone).length) mine.gone = gone; else delete mine.gone;
  }

  const api = { RULES, KINDS, kindOf, kindRate, bestKind, lead, leads, patterns, suggest, planIds, FILTERS, matches, stamp, copyOf, toItems, takeItem, metres, inZone, firstTiles, sweep, norm, isChain, RESULTS, latest, status, day, addDays, stats, coverage, due, order, expire, blank, merge, STREET };
  if (typeof module !== 'undefined') module.exports = api; else root.Core = api;
})(typeof window !== 'undefined' ? window : globalThis);
