const test = require('node:test'), a = require('node:assert'), C = require('./core.js');
const O = [31.76, -106.48], ll = (x, y) => [O[0] + y / 111320, O[1] + x / (111320 * Math.cos(O[0] * Math.PI / 180))];
let s = 7; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647;
const city = Array.from({ length: 900 }, (_, i) => { const [lat, lng] = ll(rnd() * 4000 - 500, rnd() * 4000 - 500); return { id: 'p' + i, lat, lng }; });
const google = async q => city.filter(p => C.metres([q.lat, q.lng], [p.lat, p.lng]) <= q.radius).slice(0, 20);

test('area sweep finds every place in the zone despite the 20 limit', async () => {
  const z = { kind: 'area', pts: [ll(0, 0), ll(1500, 0), ll(1800, 1500), ll(0, 1200)] };
  const want = city.filter(p => C.inZone([p.lat, p.lng], z)).map(p => p.id).sort();
  const r = await C.sweep(z, google, { maxCalls: 500 });
  a.ok(want.length > 60); a.deepEqual(r.places.map(p => p.id).sort(), want); console.log('area', want.length, 'places', r.calls, 'calls');
});
test('street sweep finds the places along the line only', async () => {
  const z = { kind: 'street', pts: [ll(0, 0), ll(1500, 700), ll(3000, 800)] };
  const want = city.filter(p => C.inZone([p.lat, p.lng], z)).map(p => p.id).sort();
  const r = await C.sweep(z, google, { maxCalls: 500 });
  a.ok(want.length > 10); a.deepEqual(r.places.map(p => p.id).sort(), want); console.log('street', want.length, 'places', r.calls, 'calls');
});
test('stops at the call limit and can resume', async () => {
  const z = { kind: 'area', pts: [ll(0, 0), ll(3000, 0), ll(3000, 3000), ll(0, 3000)] };
  const r1 = await C.sweep(z, google, { maxCalls: 10 }); a.equal(r1.calls, 10); a.ok(r1.left.length);
  const r2 = await C.sweep(z, google, { maxCalls: 999, tiles: r1.left });
  const got = new Set([...r1.places, ...r2.places].map(p => p.id));
  a.equal(got.size, city.filter(p => C.inZone([p.lat, p.lng], z)).length);
});
test('an error keeps what was found and the unfinished tile', async () => {
  let n = 0; const z = { kind: 'area', pts: [ll(0, 0), ll(3000, 0), ll(3000, 3000), ll(0, 3000)] };
  const r = await C.sweep(z, q => { if (++n > 3) throw new Error('quota'); return google(q); }, {});
  a.equal(r.error.message, 'quota'); a.ok(r.places.length && r.left.length);
});
test('chains', () => {
  for (const n of ["McDonald's", 'Whataburger #221', 'Chili’s Grill & Bar', 'P.F. Chang\'s', 'Domino\'s Pizza', 'Dave & Buster\'s']) a.ok(C.isChain(n), n);
  for (const n of ["Chico's Tacos", 'L & J Cafe', 'Subwayne Diner', 'Café Central', 'Kiki\'s Restaurant']) a.ok(!C.isChain(n), n);
});
test('status, stats, coverage, due', () => {
  const db = C.blank();
  db.places.a = { visits: [{ id: 1, at: '2026-12-01', result: 'yes', price: true }, { id: 2, at: '2026-12-20', result: 'client' }], follow: '2026-12-22' };
  db.places.b = { visits: [{ id: 3, at: '2026-11-20', result: 'no' }], follow: '2026-12-30' };
  db.places.c = { visits: [], hidden: true };
  a.equal(C.status(db.places.a), 'client'); a.equal(C.status(undefined), 'new');
  a.deepEqual(C.stats(db, '2026-12-22'), { visited: 2, by: { client: 1, no: 1 }, monthVisits: 2, monthCalls: 0, priceLists: 1 });
  a.deepEqual(C.coverage({ ids: ['a', 'b', 'c', 'd'] }, db), { total: 3, done: 2 });
  a.deepEqual(C.due(db, '2026-12-22'), ['a']);
  a.equal(C.addDays('2026-12-28', 7), '2027-01-04');
});
test('coordinates expire after 30 days, notes stay', () => {
  const db = C.blank(), now = 1e12; db.places.a = { visits: [{ id: 1 }], pos: { t: now - 31 * 864e5 } }; db.places.b = { visits: [], pos: { t: now - 864e5 } };
  C.expire(db, now); a.ok(!db.places.a.pos && db.places.a.visits.length && db.places.b.pos);
});
test('backup merges without loss or duplicates', () => {
  const db = C.blank(); db.places.a = { visits: [{ id: 1 }], contact: 'Ana' };
  const add = C.blank(); add.places.a = { visits: [{ id: 1 }, { id: 2 }], contact: 'X', phone: '9' }; add.places.b = { visits: [] }; add.zones.push({ id: 'z' });
  C.merge(db, add); C.merge(db, add);
  a.equal(db.places.a.visits.length, 2); a.equal(db.places.a.contact, 'Ana'); a.equal(db.places.a.phone, '9'); a.equal(db.zones.length, 1); a.ok(db.places.b);
  a.throws(() => C.merge(db, { hi: 1 }));
});
test('devices that change different things, in any order, end up identical', () => {
  let seed = 11; const rnd = n => (seed = seed * 16807 % 2147483647) % n;
  for (let run = 0; run < 300; run++) {
    const cloud = new Map(), devs = [0, 1, 2].map(() => { const db = C.blank(); return { db, last: C.copyOf(db) }; });
    let now = 1000;
    const commit = d => { C.stamp(d.db, d.last, now); d.last = C.copyOf(d.db); };
    const meet = d => { for (const [k, t] of cloud) C.takeItem(d.db, k, t); d.last = C.copyOf(d.db); for (const [k, t] of C.toItems(d.db)) cloud.set(k, t); };
    for (let i = 0; i < 25; i++) {
      const d = devs[rnd(3)], db = d.db, id = 'g' + rnd(3); now += rnd(3);
      const r = db.places[id] = db.places[id] || { visits: [] };
      switch (rnd(8)) {
        case 0: case 1: r.visits.push({ id: 'v' + run + '-' + i, at: '2026-12-0' + (1 + rnd(9)), result: 'yes' }); break;
        case 2: if (r.visits.length) r.visits.splice(rnd(r.visits.length), 1); break;
        case 3: if (r.visits.length) r.visits[0].result = ['no', 'client'][rnd(2)]; break;
        case 4: r.contact = 'c' + rnd(9); break;
        case 5: db.zones.push({ id: 'z' + i, name: 'n', pts: [[1, 2]] }); break;
        case 6: if (db.zones.length) db.zones.splice(0, 1); break;
        case 7: db.plan = { date: '2026-12-01', ids: ['g' + rnd(3)] };
      }
      commit(d); if (rnd(2)) meet(d);
    }
    for (let k = 0; k < 3; k++) devs.forEach(meet);
    const [x, y, z] = devs.map(d => JSON.stringify([...C.toItems(d.db)].sort()));
    a.equal(x, y); a.equal(y, z);
  }
});
test('sync keeps both visits, honours deletes and undo, and never uploads coordinates', () => {
  const mk = () => { const db = C.blank(); return { db, last: C.copyOf(db) }; }, A = mk(), B = mk();
  const commit = (d, t) => { C.stamp(d.db, d.last, t); d.last = C.copyOf(d.db); }, send = (f, t) => { for (const [k, v] of C.toItems(f.db)) C.takeItem(t.db, k, v); t.last = C.copyOf(t.db); };
  A.db.places.p = { visits: [{ id: 'a', result: 'yes' }], pos: { lat: 1, lng: 2, t: 3 } }; commit(A, 10);
  B.db.places.p = { visits: [{ id: 'b', result: 'no' }] }; commit(B, 20);
  a.ok(!/"pos"/.test([...C.toItems(A.db).values()].join()));
  send(A, B); send(B, A); a.equal(A.db.places.p.visits.length, 2); a.equal(B.db.places.p.visits.length, 2); a.ok(A.db.places.p.pos);
  const v = A.db.places.p.visits.shift(); commit(A, 30); send(A, B); a.deepEqual(B.db.places.p.visits.map(x => x.id), ['b']);
  send(B, A); a.equal(A.db.places.p.visits.length, 1);
  A.db.places.p.visits.unshift(v); commit(A, 31); send(A, B); a.equal(B.db.places.p.visits.length, 2);
});
test('planned stops carry over until visited', () => {
  const db = C.blank(); db.plan = { date: '2026-12-22', ids: ['a', 'b', 'c'] };
  db.places.a = { visits: [{ id: 1, at: '2026-12-22', result: 'yes' }] }; db.places.b = { visits: [{ id: 2, at: '2026-12-23', result: 'no' }] }; db.places.c = { visits: [] };
  a.deepEqual(C.planIds(db, '2026-12-22'), ['a', 'b', 'c']); a.deepEqual(C.planIds(db, '2026-12-23'), ['b', 'c']); a.deepEqual(C.planIds(db, '2026-12-24'), ['c']);
});
test('map filters', () => {
  const db = C.blank(), t = '2026-12-23', on = f => ['a', 'b', 'x'].filter(id => C.matches(f, id, db, t)).join('');
  db.plan = { date: t, ids: ['x'] };
  db.places.a = { visits: [{ id: 1, at: t, result: 'client', price: true }], follow: '2026-12-30' }; db.places.b = { visits: [{ id: 2, at: t, result: 'yes' }], follow: t };
  a.deepEqual(['all', 'new', 'plan', 'visited', 'client', 'yes', 'due', 'price', 'no'].map(on), ['abx', 'x', 'x', 'ab', 'a', 'b', 'b', 'a', '']);
});
const T = '2026-12-23', V = (days, result, more = {}) => ({ id: result + days, at: C.addDays(T, -days), result, ...more });
test('when to follow up', () => {
  const L = (...visits) => C.lead({ visits }, T);
  a.equal(L(V(4, 'yes', { samples: true })).late, 0); a.equal(L(V(3, 'yes', { samples: true })).late, -1);
  a.equal(L(V(5, 'yes')).late, 0); a.equal(L(V(10, 'maybe')).late, 0); a.match(L(V(4, 'maybe', { samples: true })).why, /samples 4 days ago/);
  a.equal(L(V(60, 'client')), null); a.equal(C.lead({ visits: [V(60, 'client')], follow: T }, T).late, 0);
  a.equal(L(V(40, 'no'), V(80, 'no'), V(120, 'no')), null); a.ok(L(V(40, 'no'), V(80, 'no')).late > 0);
  a.equal(L(V(9, 'yes'), V(6, 'wait', { how: 'call' }), V(5, 'wait', { how: 'text' }), V(4, 'wait', { how: 'call' })), null);
  const one = { visits: [V(9, 'yes'), V(3, 'wait', { how: 'call' })] }; a.equal(C.status(one), 'yes'); a.equal(C.lead(one, T).late, 0); a.ok(C.lead(one, T).tryVisit);
  a.equal(C.status({ visits: [V(1, 'wait', { how: 'call' })] }), 'new');
});
test('kinds of place', () => {
  a.equal(C.kindOf('Lupita', 'mexican_restaurant'), 'mexican'); a.equal(C.kindOf('Tacos El Rey', 'restaurant'), 'mexican'); a.equal(C.kindOf('X', 'sports_bar'), 'bar');
  a.equal(C.kindOf('X', 'juice_bar'), 'cafe'); a.equal(C.kindOf('Barbara', 'restaurant'), 'other'); a.equal(C.kindOf('X', 'barbecue_restaurant'), 'other');
});
test('suggestions: leads, best zone, new area, and learning', () => {
  const db = C.blank(), at = {}, near = (i, k) => { at[i] = { lat: 31.77 + k * .001, lng: -106.38 }; };
  const areas = [{ name: 'Far St', at: [31.9, -106.6] }, { name: 'Near St', at: [31.76, -106.36] }, { name: 'Good', at: [31.79, -106.38] }], open = z => z.ids;
  const go = (skip = 0) => C.suggest({ db, today: T, start: [31.77, -106.38], posOf: i => at[i], open, areas, skip });
  a.deepEqual(go().map(x => x.title), ['Try Near St', 'Try Good']);
  const sq = k => [[31.77 + k, -106.38], [31.771 + k, -106.38], [31.771 + k, -106.379]];
  db.zones = [{ id: 'z1', name: 'Bad', pts: sq(0), ids: ['b1', 'b2', 'b3', 'b4', 'b5'] }, { id: 'z2', name: 'Good', pts: sq(.01), ids: ['g1', 'g2', 'g3', 'g4', 'g5'] }];
  ['b1', 'b2', 'b3'].forEach((i, k) => { near(i, k); db.places[i] = { kind: 'mexican', visits: [V(2, 'no')] }; });
  ['g1', 'g2', 'g3'].forEach((i, k) => { near(i, k + 10); db.places[i] = { kind: 'bar', visits: [V(6, 'yes')] }; });
  const s = go(); a.deepEqual(s.map(x => x.type), ['leads', 'zone', 'area']); a.equal(s[0].ids.length, 3); a.equal(s[1].zoneId, 'z2'); a.equal(s[2].area.name, 'Near St');
  a.equal(go(1)[1].zoneId, 'z1'); a.equal(C.bestKind(C.blank()), 'mexican'); a.equal(C.bestKind(db), 'bar'); a.equal(C.patterns(db)[0].won, 3);
  a.deepEqual(C.suggest({ db: C.blank(), today: T, start: null, posOf: () => null, open, areas }).length, 2);
});
test('starting point syncs', () => {
  const x = C.blank(), y = C.blank(), l = C.copyOf(x); x.prefs = { start: { lat: 1, lng: 2 } }; C.stamp(x, l, 9);
  for (const [k, v] of C.toItems(x)) C.takeItem(y, k, v); a.equal(y.prefs.start.lng, 2);
});
