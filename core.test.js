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
  a.deepEqual(C.stats(db, '2026-12-22'), { visited: 2, by: { client: 1, no: 1 }, monthVisits: 2, priceLists: 1 });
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
