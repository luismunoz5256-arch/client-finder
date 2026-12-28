'use strict';
{
const C = window.Core, L = window.List, $ = id => document.getElementById(id);
const STORE = 'clientfinder.v1', KEY = 'clientfinder.key';

// ---- settings you may want to change ----
const PRODUCTS = ['Produce', 'Prepped produce', 'Juices', 'Spices', 'Dried chile', 'Cooked dishes'];
const STOPS = 6; // visits on a selling day
const TOWNS = [['El Paso', 31.7619, -106.485], ['Socorro', 31.6546, -106.3033], ['Horizon City', 31.6926, -106.2075], ['San Elizario', 31.5851, -106.2728], ['Fabens', 31.5023, -106.1586], ['Canutillo', 31.9115, -106.6003], ['Anthony', 32.004, -106.6055], ['Sunland Park', 31.7965, -106.58], ['Santa Teresa', 31.8559, -106.639], ['Las Cruces', 32.3199, -106.7637]];
// Busy food streets and districts for "somewhere new". The point is only roughly the middle: Google does the search.
const AREAS = [['Alameda Ave', 31.755, -106.40], ['Montana Ave', 31.785, -106.40], ['Dyer St', 31.85, -106.435], ['N Mesa St', 31.80, -106.51], ['Downtown El Paso', 31.758, -106.488], ['Five Points', 31.779, -106.468], ['Lee Trevino Dr', 31.755, -106.325], ['Yarbrough Dr', 31.75, -106.345], ['N Zaragoza Rd', 31.77, -106.27], ['George Dieter Dr', 31.765, -106.30], ['McRae Blvd', 31.765, -106.355], ['Viscount Blvd', 31.775, -106.365], ['Airway Blvd', 31.785, -106.39], ['North Loop Dr', 31.735, -106.35], ['Doniphan Dr', 31.86, -106.575], ['Socorro Rd', 31.69, -106.30], ['Horizon City', 31.6926, -106.2075], ['Canutillo', 31.9115, -106.6003], ['Sunland Park', 31.7965, -106.58], ['San Elizario', 31.5851, -106.2728], ['Anthony', 32.004, -106.6055], ['Fabens', 31.5023, -106.1586]].map(([name, a, b]) => ({ name, at: [a, b] }));
const GROUPS = {
  food: ['Restaurants', ['restaurant', 'meal_takeaway']],
  bar: ['Bars and clubs', ['bar', 'night_club']],
  cafe: ['Cafés and bakeries', ['cafe', 'coffee_shop', 'bakery', 'juice_shop']],
  hotel: ['Hotels', ['hotel']],
  event: ['Catering and events', ['catering_service', 'banquet_hall', 'event_venue']]
};
// Stop a little before Google's monthly free amounts (5,000 / 5,000 / 5,000 / 1,000).
const LIMITS = { nearby: 4500, text: 4500, details: 4500, contact: 900 };

const COLORS = { new: '#9e1b1b', client: '#1f6b35', lost: '#7a3e6d', yes: '#3f8f2c', maybe: '#a86400', back: '#3a5fb0', no: '#6f6863', wait: '#4b4b8f' };
const GLYPH = { new: '', client: '★', lost: '!', yes: '✓', maybe: '?', back: '↻', no: '×' };

// ---- saved data ----
let db, storageBad = false;
try { db = Object.assign(C.blank(), JSON.parse(localStorage.getItem(STORE) || '{}')); }
catch (e) { db = C.blank(); storageBad = true; }
C.expire(db, Date.now());
let lastSaved = C.copyOf(db);
function save(changed = true) {
  if (storageBad) return false;
  if (changed) { db.dirty = (db.dirty || 0) + 1; C.stamp(db, lastSaved, Date.now()); lastSaved = C.copyOf(db); pushSoon(); }
  try { localStorage.setItem(STORE, JSON.stringify(db)); return true; }
  catch (e) { toast('Could not save on this device. Free up storage, then try again.'); return false; }
}
const rec = id => db.places[id] || (db.places[id] = { visits: [] });
const key = () => localStorage.getItem(KEY) || '';

// Google's names and addresses live only in memory while the app is open.
const live = new Map();
const nameOf = id => (db.places[id] && db.places[id].label) || (live.get(id) || {}).name || '';
const isOwn = id => id.startsWith('own-'); // kept without a Google match, so there is no pin
const posOf = id => live.get(id) || (db.places[id] || {}).pos;

// ---- small page helpers ----
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'style') e.style.cssText = v;
    else if (k in e && k !== 'list') e[k] = v; else e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter(k => k !== null && k !== undefined && k !== false));
  return e;
}
const btn = (text, onclick, cls = '', more = {}) => h('button', { type: 'button', className: cls, onclick, ...more }, text);
const pressed = (text, on, onclick, cls = 'chip') => btn(text, onclick, cls, { 'aria-pressed': String(!!on) });
const dot = (s, n) => h('span', { className: 'dot', style: `background:${COLORS[s]}`, 'aria-hidden': 'true' }, n && s === 'new' ? String(n) : GLYPH[s]);
const wide = matchMedia('(min-width:900px)');
const niceDay = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }); };
let toastT;
function toast(text, action, fn) {
  const t = $('toast'); clearTimeout(toastT);
  t.replaceChildren(h('span', {}, text), action ? btn(action, () => { t.hidden = true; fn(); }) : '');
  t.hidden = false; toastT = setTimeout(() => t.hidden = true, action ? 8000 : 4500);
}
function openSheet(...kids) { const s = $('sheet'); s.replaceChildren(...kids.flat().filter(Boolean)); s.hidden = $('shade').hidden = false; s.scrollTop = 0; s.focus(); if (!history.state) history.pushState({ sheet: 1 }, ''); }
function closeSheet(back = true) { if ($('sheet').hidden) return; $('sheet').hidden = $('shade').hidden = true; current = null; if (back && history.state) { selfBack = true; history.back(); } }
$('shade').onclick = () => closeSheet();
let selfBack = false;
addEventListener('popstate', () => { if (selfBack) { selfBack = false; if (!$('sheet').hidden) history.pushState({ sheet: 1 }, ''); } else closeSheet(false); });
addEventListener('keydown', e => e.key === 'Escape' && closeSheet());

// ---- Google ----
let view = 'map';
let map, Place, ready = false, me = null, meDot;
const markers = new Map();
function spend(kind) {
  const m = C.day().slice(0, 7);
  if (db.usage.month !== m) db.usage = { month: m };
  if ((db.usage[kind] || 0) >= LIMITS[kind]) throw new Error('You reached this month\'s free Google limit for this app. It starts again next month.');
  db.usage[kind] = (db.usage[kind] || 0) + 1; save(false);
}
const explain = e => /free Google limit/.test(e.message) ? e.message : navigator.onLine === false ? 'No internet connection. Your notes still work.' : `Google did not answer: ${e.message}`;

// Google names the exact problem only in the browser console, so read it from there.
const REASONS = {
  ApiNotActivatedMapError: 'Maps JavaScript API is not turned on in the project this key belongs to. Turn it on, wait a few minutes, then reload.',
  BillingNotEnabledMapError: 'Billing is not turned on for the project this key belongs to. Link a billing account, then reload.',
  RefererNotAllowedMapError: `This website is not allowed for the key. In the key's website restrictions, add exactly ${location.origin}/* then wait a few minutes and reload.`,
  InvalidKeyMapError: 'Google does not recognize this key. Copy it again with the copy button and paste it here.',
  ApiTargetBlockedMapError: 'The key is not allowed to use Maps JavaScript API. Add that API in the key\'s API restrictions.',
  ExpiredKeyMapError: 'This key has expired or is too new. Wait five minutes and reload, or create another key.',
  DeletedApiProjectMapError: 'The Google project for this key was deleted. Create a key in another project.'
};
let mapError = '';
const logError = console.error;
console.error = (...a) => { const m = /Google Maps JavaScript API error: (\w+)/.exec(a.map(String).join(' ')); if (m) mapError = m[1]; logError.apply(console, a); };
window.gm_authFailure = () => { ready = false; setTimeout(() => setup((REASONS[mapError] || 'Google refused this key. Check that billing is on and that this web address is allowed for it.') + (mapError ? ` (Google code: ${mapError})` : '')), 300); };
function loadGoogle() {
  if (!key()) return setup();
  if (window.google && window.google.maps) return;
  window.__gm = startMap;
  const s = h('script', { src: `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key())}&v=quarterly&libraries=places&loading=async&callback=__gm`, async: true });
  s.onerror = () => { s.remove(); $('mapfoot').replaceChildren(h('div', {}, h('p', {}, 'The map could not load. Check your internet connection.'), btn('Try again', loadGoogle, 'main'))); };
  document.head.append(s);
}
async function startMap() {
  const [{ Map: GMap }, places] = await Promise.all([google.maps.importLibrary('maps'), google.maps.importLibrary('places'), google.maps.importLibrary('marker')]);
  Place = places.Place;
  const last = db.opts.view || [31.7619, -106.485, 13];
  map = new GMap($('map'), {
    center: { lat: last[0], lng: last[1] }, zoom: last[2], disableDefaultUI: true, zoomControl: true, gestureHandling: 'greedy', clickableIcons: false,
    styles: [{ featureType: 'poi', elementType: 'labels', stylers: [{ visibility: 'off' }] }, { featureType: 'poi.business', stylers: [{ visibility: 'off' }] }, { featureType: 'transit', stylers: [{ visibility: 'off' }] }]
  });
  map.addListener('click', e => { const p = [e.latLng.lat(), e.latLng.lng()]; if (picking) { picking = false; setStart(p); go('today'); } else if (drawing) addPoint(p); });
  map.addListener('idle', () => { const c = map.getCenter(); db.opts.view = [c.lat(), c.lng(), map.getZoom()]; save(false); });
  ready = true;
  drawMap(); render(); findPins();
}
const toLive = p => ({ id: p.id, name: p.displayName || 'Unnamed place', address: p.formattedAddress || '', lat: p.location.lat(), lng: p.location.lng(), type: p.primaryType || '', closed: p.businessStatus && p.businessStatus !== 'OPERATIONAL' });
const FIELDS = ['id', 'displayName', 'location', 'formattedAddress', 'businessStatus', 'primaryType'];
function keep(p) {
  live.set(p.id, p);
  if (db.places[p.id]) db.places[p.id].pos = { lat: p.lat, lng: p.lng, t: Date.now() };
  return p;
}
async function nearby(q) {
  spend('nearby');
  const types = db.opts.groups.flatMap(g => GROUPS[g][1]);
  const { places } = await Place.searchNearby({ fields: FIELDS, locationRestriction: { center: { lat: q.lat, lng: q.lng }, radius: q.radius }, includedTypes: types, maxResultCount: 20 });
  return places.map(toLive);
}
async function textSearch(textQuery, n, near) {
  spend('text');
  const { places } = await Place.searchByText({ textQuery, fields: FIELDS, locationBias: near ? { center: { lat: near[0], lng: near[1] }, radius: 3000 } : { center: { lat: 31.7619, lng: -106.485 }, radius: 45000 }, maxResultCount: n });
  return (places || []).map(toLive);
}
// Saved places without a position (from another device, or older than 30 days) need one to show on the map.
let finding = false;
async function findPins() {
  if (!ready || finding) return;
  finding = true;
  const ids = Object.keys(db.places).filter(id => !posOf(id) && !isOwn(id) && !db.places[id].hidden && (db.places[id].visits.length || todayPlan().includes(id))).slice(0, 150);
  let bad = 0;
  const work = async () => { while (ids.length && bad < 3) { try { await details(ids.shift()); } catch (e) { bad++; } } };
  await Promise.all([work(), work(), work(), work()]);
  finding = false; drawMap(); if (view !== 'places') render();
}
const asking = new Map();
function details(id) { // name and address for a saved place
  if (live.has(id)) return Promise.resolve(live.get(id));
  if (isOwn(id)) return Promise.reject(new Error('not on Google'));
  if (!ready) return Promise.reject(new Error('map not ready'));
  if (!asking.has(id)) asking.set(id, (async () => {
    try { spend('details'); const p = new Place({ id }); await p.fetchFields({ fields: FIELDS }); const l = keep({ ...toLive(p), id }); save(false); return l; }
    finally { asking.delete(id); }
  })());
  return asking.get(id);
}
function locate(quiet) {
  return new Promise(ok => {
    if (!navigator.geolocation) return ok(null);
    navigator.geolocation.getCurrentPosition(p => {
      me = [p.coords.latitude, p.coords.longitude];
      if (map) {
        meDot = meDot || new google.maps.Marker({ map, zIndex: 999, title: 'You are here', icon: { path: 0, scale: 8, fillColor: '#2a6df4', fillOpacity: 1, strokeColor: '#fff', strokeWeight: 3 } });
        meDot.setPosition({ lat: me[0], lng: me[1] });
      }
      ok(me);
    }, () => { if (!quiet) toast('Location is off. Allow it for this app in your browser settings.'); ok(null); }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
  });
}

// ---- map ----
let zoneId = null, busy = null, drawing = null, leftover = null, shape, lines = [];
const zone = () => db.zones.find(z => z.id === zoneId);
let show = 'all', listIds = [];
const usable = id => { const r = db.places[id]; return !(r && r.hidden) && (db.opts.chains || C.status(r) !== 'new' || todayPlan().includes(id) || !C.isChain(nameOf(id))); };
// The open zone's places, or with no zone open only places you visited or planned.
function inScope() {
  const z = zone(), saved = Object.keys(db.places).filter(id => db.places[id].visits.length || todayPlan().includes(id));
  if (!z) return saved.filter(usable);
  return [...new Set([...z.ids || [], ...saved.filter(id => { const p = posOf(id); return p && C.inZone([p.lat, p.lng], z); })])].filter(usable);
}
function onMap() {
  if (wide.matches && view === 'today') return todayPlan();
  if (wide.matches && view === 'places') return listIds;
  return inScope().filter(id => C.matches(show, id, db, C.day()));
}
function drawMap() {
  if (!map) return;
  const ids = new Set(onMap().filter(posOf));
  for (const [id, m] of markers) if (!ids.has(id)) { m.setMap(null); markers.delete(id); }
  const plan = new Map(todayPlan().map((id, i) => [id, i + 1]));
  for (const id of ids) {
    const s = C.status(db.places[id]), p = posOf(id), big = plan.has(id), look = s + (plan.get(id) || '');
    let m = markers.get(id);
    if (!m) {
      m = new google.maps.Marker({ map, position: { lat: p.lat, lng: p.lng } });
      m.addListener('click', () => picking ? (picking = false, setStart([p.lat, p.lng]), go('today')) : drawing ? addPoint([p.lat, p.lng]) : openPlace(id));
      markers.set(id, m);
    }
    m.setTitle(`${nameOf(id)} (${C.RESULTS[s]})`);
    if (m.look !== look) {
      m.look = look;
      m.setIcon({ path: 0, scale: s === 'new' ? (big ? 14 : 8) : (big ? 15 : 12), fillColor: COLORS[s], fillOpacity: 1, strokeColor: big ? '#d3e27a' : '#fff', strokeWeight: big ? 4 : 2 });
      const mark = GLYPH[s] || (big ? String(plan.get(id)) : '');
      m.setLabel(mark ? { text: mark, color: '#fff', fontWeight: '800', fontSize: '14px' } : null);
    }
  }
  if (shape) { shape.setMap(null); shape = null; }
  const z = !wide.matches || view === 'map' ? zone() : null;
  if (z) shape = outline(z.pts, z.kind);
}
function outline(pts, kind) {
  const path = pts.map(p => ({ lat: p[0], lng: p[1] }));
  return kind === 'street' ? new google.maps.Polyline({ map, path, strokeColor: '#9e1b1b', strokeOpacity: .45, strokeWeight: 12, clickable: false })
    : new google.maps.Polygon({ map, paths: path, strokeColor: '#9e1b1b', strokeWeight: 3, fillColor: '#9e1b1b', fillOpacity: .06, clickable: false });
}
function fit(pts) { const b = new google.maps.LatLngBounds(); pts.forEach(p => b.extend({ lat: p[0], lng: p[1] })); map.fitBounds(b, 50); }

function fitPlaces(at) { if (at.length === 1) { map.setCenter({ lat: at[0].lat, lng: at[0].lng }); map.setZoom(15); } else fit(at.map(p => [p.lat, p.lng])); }

function renderMap() {
  const town = h('select', { id: 'town', 'aria-label': 'Go to a town', style: 'width:auto;border-radius:22px', onchange: e => { const t = TOWNS[e.target.value]; e.target.value = ''; if (t && map) { map.setCenter({ lat: t[1], lng: t[2] }); map.setZoom(14); } } },
    h('option', { value: '' }, 'Go to town'), TOWNS.map((t, i) => h('option', { value: i }, t[0])));
  $('zonechips').replaceChildren(btn('+ Zone', () => ready ? chooseDraw() : loadGoogle(), 'chip main'), btn('Near me', async () => { const p = await locate(); if (p && map) { map.setCenter({ lat: p[0], lng: p[1] }); map.setZoom(16); } }, 'chip'), town,
    ...db.zones.map(z => pressed(z.name, z.id === zoneId, () => pickZone(z.id === zoneId ? null : z.id))));
  const scope = inScope(), always = ['all', 'new', 'plan', 'visited', 'client'];
  const count = Object.fromEntries(Object.keys(C.FILTERS).map(k => [k, scope.filter(id => C.matches(k, id, db, C.day())).length]));
  $('filters').replaceChildren(...Object.keys(C.FILTERS).filter(k => count[k] || show === k || always.includes(k)).map(k => pressed(`${C.FILTERS[k]} ${count[k]}`, show === k, () => {
    show = k; drawMap(); renderMap();
    const at = onMap().map(posOf).filter(Boolean); if (ready && !zone() && at.length) fitPlaces(at);
  })), btn('Business types', typesSheet, 'chip'));
  renderFoot();
}
function renderFoot() {
  const f = $('mapfoot'), z = zone();
  if (!ready) return key() ? f.replaceChildren(h('div', {}, 'Loading the map…')) : f.replaceChildren(h('div', {}, btn('Set up Google Maps', () => setup(), 'main')));
  if (drawing) return f.replaceChildren(h('div', {}, h('b', {}, drawing.kind === 'street' ? 'Tap along the street' : 'Tap the corners of the zone'),
    h('div', { className: 'soft' }, drawing.kind === 'street' ? 'Start at one end. Add a point at each bend.' : 'Three or more corners. You can move the map between taps.'),
    h('div', { className: 'row' }, btn('Save', nameZone, 'main', { disabled: drawing.pts.length < (drawing.kind === 'street' ? 2 : 3) }), btn('Undo', () => { drawing.pts.pop(); paintDraw(); }, '', { disabled: !drawing.pts.length }), btn('Cancel', () => { drawing = null; paintDraw(); }))));
  if (picking) return f.replaceChildren(h('div', {}, h('b', {}, 'Tap your starting point'), h('div', { className: 'soft' }, 'Move and zoom the map, then tap the exact spot.'), h('div', { className: 'row' }, btn('Cancel', () => { picking = false; renderFoot(); }))));
  if (busy) return f.replaceChildren(h('div', {}, h('b', {}, `Finding places: ${busy.found}`), h('div', { className: 'soft' }, `${busy.calls} searches done`)));
  if (!z) {
    const n = onMap().length;
    if (n) return f.replaceChildren();
    return f.replaceChildren(h('div', {}, h('b', {}, !db.zones.length ? 'Start with one zone' : show === 'new' ? 'Choose a zone' : 'Nothing to show'), h('div', { className: 'soft' }, !db.zones.length ? 'Tap + Zone, then draw a street or an area to see every place in it.' : show === 'new' ? 'Places you have not visited show when a zone is open.' : show === 'all' ? 'Open a zone above to see its places.' : 'No places match this filter yet.')));
  }
  const c = C.coverage({ ids: visibleIds(z) }, db);
  f.replaceChildren(h('div', {}, h('b', {}, `${c.done} of ${c.total} visited`), h('div', { className: 'soft' }, z.name + (leftover ? '. Not finished: this zone has more places.' : '')),
    h('div', { className: 'row' }, leftover ? btn('Keep searching', () => loadZone(true), 'main') : !c.total ? btn('Find places', () => loadZone(), 'main') : btn(`Pick ${STOPS} stops`, () => pickStops(z), 'main'), btn('Edit zone', () => editZone(z)))));
}
const visibleIds = z => (z.ids || []).filter(id => db.opts.chains || !(z.chains || []).includes(id) || C.status(db.places[id]) !== 'new');

function pickZone(id) {
  zoneId = id; leftover = null; renderMap(); drawMap();
  const z = zone(); if (!z || !ready) return;
  fit(z.pts);
  if (!z.ids || !z.ids.length || !z.ids.some(i => live.has(i))) loadZone();
}
async function loadZone(more) {
  const z = zone(); if (!z || busy) return;
  busy = { calls: 0, found: 0 }; renderFoot();
  const r = await C.sweep(z, nearby, { tiles: more && leftover ? leftover : undefined, onProgress: p => { busy = p; renderFoot(); } });
  busy = null;
  const good = r.places.filter(p => !p.closed);
  good.forEach(keep);
  const ids = new Set(more || r.error || r.left.length ? z.ids || [] : (z.ids || []).filter(i => db.places[i] && db.places[i].visits.length));
  good.forEach(p => ids.add(p.id));
  z.ids = [...ids];
  z.chains = z.ids.filter(i => live.has(i) ? C.isChain(live.get(i).name) : (z.chains || []).includes(i));
  z.at = C.day();
  if (zoneId === z.id) leftover = r.left.length ? r.left : null;
  save(); drawMap(); renderFoot();
  if (r.error) toast(explain(r.error));
}

// ---- zones ----
function chooseDraw() {
  openSheet(h('h1', {}, 'New zone'), h('p', {}, 'Move the map to the right place first, then choose.'),
    h('div', { className: 'pick' }, btn('Draw a street', () => startDraw('street'), 'main'), btn('Draw an area', () => startDraw('area'), 'main'), btn('Use what I see now', () => {
      const b = map.getBounds(), n = b.getNorthEast(), s = b.getSouthWest();
      closeSheet(); drawing = { kind: 'area', pts: [[s.lat(), s.lng()], [n.lat(), s.lng()], [n.lat(), n.lng()], [s.lat(), n.lng()]] };
      if (C.metres(drawing.pts[0], drawing.pts[2]) > 12000) { drawing = null; toast('Zoom in first. That area is too big to visit as one zone.'); return; }
      paintDraw(); setTimeout(nameZone, 60);
    })));
}
function startDraw(kind) { closeSheet(); zoneId = null; drawMap(); renderMap(); drawing = { kind, pts: [] }; paintDraw(); }
function addPoint(p) { drawing.pts.push(p); paintDraw(); }
function paintDraw() {
  lines.forEach(l => l.setMap(null)); lines = [];
  if (drawing) {
    if (drawing.pts.length > 1) lines.push(outline(drawing.pts, drawing.kind));
    for (const p of drawing.pts) lines.push(new google.maps.Marker({ map, clickable: false, position: { lat: p[0], lng: p[1] }, icon: { path: 0, scale: 6, fillColor: '#fff', fillOpacity: 1, strokeColor: '#9e1b1b', strokeWeight: 3 } }));
  }
  renderFoot();
}
function nameZone() {
  if (!drawing) return;
  const i = h('input', { id: 'zname', autocomplete: 'off', placeholder: drawing.kind === 'street' ? 'Mesa St' : 'Downtown' });
  openSheet(h('h1', {}, 'Name this zone'), h('label', { htmlFor: 'zname' }, 'Name'), i, h('div', { className: 'row' }, btn('Save and find places', () => {
    const z = { id: 'z' + Date.now(), name: i.value.trim() || `Zone ${db.zones.length + 1}`, kind: drawing.kind, pts: drawing.pts, ids: [] };
    db.zones.push(z); save(); drawing = null; paintDraw(); closeSheet(); pickZone(z.id);
  }, 'main'))); i.focus();
}
function editZone(z) {
  const i = h('input', { id: 'zedit', value: z.name });
  openSheet(h('h1', {}, 'Edit zone'), h('label', { htmlFor: 'zedit' }, 'Name'), i,
    h('div', { className: 'row' }, btn('Save', () => { z.name = i.value.trim() || z.name; save(); closeSheet(); render(); }, 'main'), btn('Search again for new places', () => { closeSheet(); leftover = null; loadZone(); }),
      btn('Delete zone', () => {
        const at = db.zones.indexOf(z); if (at < 0) return closeSheet();
        const before = todayPlan(); db.zones.splice(at, 1);
        // Unvisited stops that came only from this zone leave the plan with it.
        const drop = before.filter(id => (z.ids || []).includes(id) && C.status(db.places[id]) === 'new' && !db.zones.some(o => (o.ids || []).includes(id)));
        zoneId = null; leftover = null;
        if (drop.length) db.plan = { ...db.plan, date: C.day(), ids: before.filter(id => !drop.includes(id)) };
        save(); closeSheet(); refresh();
        toast(drop.length ? `Zone deleted, with ${drop.length} planned stop${drop.length > 1 ? 's' : ''}. Visits are kept.` : 'Zone deleted. Visits are kept.', 'Undo', () => { db.zones.splice(at, 0, z); if (drop.length) db.plan = { ...db.plan, ids: before }; save(); refresh(); });
      })));
}
function typesSheet() {
  const draw = () => {
    openSheet(h('h1', {}, 'Business types'), h('p', { className: 'soft' }, 'Applies the next time a zone is searched.'),
      Object.entries(GROUPS).map(([k, [t]]) => h('label', { className: 'check' }, h('input', { type: 'checkbox', id: 'g-' + k, checked: db.opts.groups.includes(k), onchange: e => { db.opts.groups = Object.keys(GROUPS).filter(x => $('g-' + x).checked); if (!db.opts.groups.length) { db.opts.groups = [k]; e.target.checked = true; } save(); } }), t)),
      h('h2', {}, 'Local first'),
      h('label', { className: 'check' }, h('input', { type: 'checkbox', id: 'chains', checked: db.opts.chains, onchange: e => { db.opts.chains = e.target.checked; save(); drawMap(); renderMap(); } }), 'Show big chains too'),
      h('div', { className: 'row' }, zone() && btn('Search this zone again', () => { closeSheet(); leftover = null; loadZone(); }, 'main'), btn('Done', () => closeSheet())));
  }; draw();
}

// ---- one place: details and visit form ----
let current = null;
const drafts = { get: id => { try { return JSON.parse(localStorage.getItem(STORE + '.draft') || '{}')[id]; } catch (e) { } }, set: (id, d) => { try { localStorage.setItem(STORE + '.draft', JSON.stringify(d ? { [id]: d } : {})); } catch (e) { } } };
function openPlace(id, edit, how) {
  current = id;
  const r = db.places[id] || { visits: [] }, l = live.get(id), s = C.status(r), p = posOf(id), inPlan = todayPlan().includes(id);
  const d = edit ? { result: edit.result, how: edit.how || '', samples: edit.samples, kind: r.kind, price: edit.price, notes: edit.notes, at: edit.at, contact: r.contact, phone: r.phone, wants: r.wants, follow: r.follow }
    : drafts.get(id) || { result: '', how: '', samples: false, kind: r.kind, price: false, notes: '', at: '', contact: r.contact, phone: r.phone, wants: r.wants, follow: '' };
  d.wants = [...(d.wants || [])];
  if (how) d.how = how;
  if (!d.kind && l) d.kind = C.kindOf(l.name, l.type);
  const title = h('h1', {}, nameOf(id) || 'Saved place'), addr = h('p', { className: 'soft' }, l ? l.address : isOwn(id) ? [r.addr, 'Not matched on Google Maps'].filter(Boolean).join(' · ') : '');
  if (!l && !isOwn(id)) details(id).then(x => { if (current === id) { title.textContent = nameOf(id); addr.textContent = x.address; } }).catch(() => { if (!addr.textContent) addr.textContent = 'Name and address will show when Google is reachable.'; });
  const remember = () => { if (!edit) drafts.set(id, d); };
  const field = (k, label, tag = 'input', more = {}) => [h('label', { htmlFor: 'f-' + k }, label), h(tag, { id: 'f-' + k, value: d[k] || '', oninput: e => { d[k] = e.target.value; remember(); }, ...more })];
  const results = h('div', { className: 'pick' });
  const paint = () => results.replaceChildren(...['yes', 'maybe', 'back', 'no', 'client', 'lost', ...(d.how ? ['wait'] : [])].map(k => btn(C.RESULTS[k], () => { d.result = k; if (k === 'no' || k === 'lost') setFollow(''); remember(); paint(); }, '', { 'aria-pressed': String(d.result === k), style: `--c:${COLORS[k]}` }))); 
  const hows = h('div', { className: 'pick' }), kinds = h('div', { className: 'pick' });
  const paintH = () => hows.replaceChildren(...[['', 'Visit'], ['call', 'Call'], ['text', 'Text']].map(([k, t]) => btn(t, () => { d.how = k; if (!k && d.result === 'wait') d.result = ''; remember(); paintH(); paint(); }, '', { 'aria-pressed': String((d.how || '') === k) })));
  const paintK = () => kinds.replaceChildren(...Object.entries(C.KINDS).map(([k, t]) => btn(t, () => { d.kind = k; remember(); paintK(); }, '', { 'aria-pressed': String(d.kind === k) })));
  const wants = h('div', { className: 'pick' });
  const paintW = () => wants.replaceChildren(...PRODUCTS.map(k => btn(k, () => { d.wants = d.wants.includes(k) ? d.wants.filter(x => x !== k) : [...d.wants, k]; remember(); paintW(); }, '', { 'aria-pressed': String(d.wants.includes(k)) })));
  const follow = h('input', { type: 'date', id: 'f-follow', value: d.follow || '', onchange: e => { d.follow = e.target.value; remember(); } });
  const setFollow = v => { d.follow = follow.value = v; remember(); };
  paint(); paintW(); paintH(); paintK();
  const contactBox = h('div', {});
  const nav = p && `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}&destination_place_id=${encodeURIComponent(id)}`;
  openSheet(
    h('div', { style: 'display:flex;gap:12px;align-items:flex-start' }, dot(s), h('div', { style: 'flex:1' }, title, addr), btn('Close', () => closeSheet(), 'plain')),
    h('div', { className: 'row' }, nav && h('a', { className: 'btn main', href: nav, target: '_blank', rel: 'noopener' }, 'Drive there'),
      btn(inPlan ? 'Remove from today' : 'Add to today', () => { togglePlan(id); closeSheet(); toast(inPlan ? 'Removed from today.' : 'Added to today.'); }),
      !isOwn(id) && btn('Phone and hours', async e => { e.target.disabled = true; try { spend('contact'); const g = new Place({ id }); await g.fetchFields({ fields: ['nationalPhoneNumber', 'websiteURI', 'regularOpeningHours'] });
        contactBox.replaceChildren(g.nationalPhoneNumber ? h('p', {}, h('a', { href: 'tel:' + g.nationalPhoneNumber.replace(/[^+\d]/g, '') }, g.nationalPhoneNumber)) : h('p', {}, 'No phone listed.'),
          /^https?:/.test(g.websiteURI || '') ? h('p', {}, h('a', { href: g.websiteURI, target: '_blank', rel: 'noopener' }, 'Website')) : '',
          h('p', { className: 'soft', style: 'white-space:pre-line' }, ((g.regularOpeningHours || {}).weekdayDescriptions || ['No hours listed.']).join('\n')));
      } catch (x) { e.target.disabled = false; toast(ready ? explain(x) : 'Google Maps is not ready yet.'); } })), contactBox,
    reachRow(id), h('h2', {}, edit ? 'Edit entry' : 'Log a visit, call or text'), hows,
    h('label', { id: 'l-res' }, 'Are they interested?'), results,
    h('label', { className: 'check' }, h('input', { type: 'checkbox', id: 'f-price', checked: !!d.price, onchange: e => { d.price = e.target.checked; remember(); } }), 'I left or sent a price list'),
    h('label', { className: 'check' }, h('input', { type: 'checkbox', id: 'f-samples', checked: !!d.samples, onchange: e => { d.samples = e.target.checked; remember(); } }), 'I left samples'),
    field('contact', 'Contact name', 'input', { autocomplete: 'off' }), field('phone', 'Contact phone or email', 'input', { autocomplete: 'off' }),
    h('label', {}, 'Kind of place'), kinds,
    h('label', {}, 'What could they buy?'), wants,
    field('notes', 'Notes', 'textarea', { rows: 3 }),
    h('label', { htmlFor: 'f-follow' }, 'Follow up on (blank: the app suggests when)'), follow,
    h('div', { className: 'row' }, [['Tomorrow', 1], ['1 week', 7], ['2 weeks', 14]].map(([t, n]) => btn(t, () => setFollow(C.addDays(C.day(), n)), 'chip')), btn('None', () => setFollow(''), 'chip')),
    field('at', 'Date (blank means today)', 'input', { type: 'date', max: C.day() }),
    h('div', { className: 'row' }, btn(edit ? 'Save changes' : 'Save', () => saveVisit(id, d, edit), 'main grow')),
    r.visits.length ? h('h2', {}, 'History') : null,
    [...r.visits].sort((a, b) => a.at < b.at ? 1 : -1).map(v => h('div', { className: 'visit' }, h('b', {}, `${niceDay(v.at)}, ${v.how || 'visit'}: ${C.RESULTS[v.result]}`), v.price || v.samples ? ` (${[v.price && 'price list', v.samples && 'samples'].filter(Boolean).join(' and ')})` : '', v.notes ? h('div', { style: 'white-space:pre-line' }, v.notes) : null,
      h('div', {}, btn('Edit', () => openPlace(id, v), 'plain'), ' ', btn('Delete', () => { const i = r.visits.indexOf(v); if (i < 0) return openPlace(id); r.visits.splice(i, 1); save(); refresh(); openPlace(id); toast('Entry deleted.', 'Undo', () => { r.visits.splice(i, 0, v); save(); refresh(); if (current === id) openPlace(id); }); }, 'plain')))),
    h('h2', {}, 'This place'), h('label', { htmlFor: 'f-label' }, 'Your own name for it (optional)'),
    h('input', { id: 'f-label', value: r.label || '', onchange: e => { const x = own(id); x.label = e.target.value.trim() || (isOwn(id) ? x.label : ''); save(); title.textContent = nameOf(id); refresh(); } }),
    h('div', { className: 'row' }, btn(r.hidden ? 'Show this place again' : 'Hide: not a fit', () => { const x = own(id), was = x.hidden; x.hidden = !was; save(); closeSheet(); refresh(); toast(was ? 'Showing again.' : 'Hidden.', 'Undo', () => { x.hidden = was; save(); refresh(); }); })),
    h('p', { className: 'soft' }, 'Business details from Google Maps'));
}
function own(id) { const r = rec(id), l = live.get(id); if (l) r.pos = { lat: l.lat, lng: l.lng, t: Date.now() }; return r; }
function saveVisit(id, d, edit) {
  if (!d.result) { toast('Choose if they are interested first.'); $('l-res').scrollIntoView({ block: 'center' }); return; }
  if (d.result === 'wait' && !d.how) d.result = '';
  const r = own(id), v = edit || { id: Date.now() + '-' + Math.random().toString(36).slice(2, 7) };
  Object.assign(v, { at: d.at || C.day(), result: d.result, price: !!d.price, notes: (d.notes || '').trim() });
  for (const [k, x] of [['how', d.how], ['samples', d.samples]]) if (x) v[k] = x; else delete v[k];
  if (d.kind) r.kind = d.kind;
  if (!r.visits.includes(v)) r.visits.push(v);
  Object.assign(r, { contact: (d.contact || '').trim(), phone: (d.phone || '').trim(), wants: d.wants, follow: d.follow || '' });
  if (!save()) return;
  drafts.set(id, null); closeSheet(); refresh(); toast('Saved.');
}
function refresh() { drawMap(); render(); }

// ---- suggestions ----
const home = () => { const s = (db.prefs || {}).start; return s ? [s.lat, s.lng] : null; };
const prospect = s => 1.4 - C.kindRate(db, C.kindOf(nameOf(s.id), (live.get(s.id) || {}).type)).p;
const phoneOf = r => { const m = String(r && r.phone || '').replace(/[^+\d]/g, ''); return m.replace(/\D/g, '').length >= 10 && !/@/.test(r.phone) ? m : ''; };
function reachRow(id) { // call or text, then come back to a form ready to log it
  const r = db.places[id], num = phoneOf(r); if (!num) return null;
  const gave = r.visits.some(v => v.samples), hi = `Hi${r.contact ? ' ' + r.contact.split(' ')[0] : ''}, thank you for your time. ${gave ? 'What did you think of the samples?' : 'Would you like to try some samples of our products?'}`;
  const log = how => () => setTimeout(() => openPlace(id, null, how), 300);
  return h('div', { className: 'row' }, h('a', { className: 'btn', href: 'tel:' + num, onclick: log('call') }, 'Call'), h('a', { className: 'btn', href: `sms:${num}?body=${encodeURIComponent(hi)}`, onclick: log('text') }, 'Text'));
}
let skip = 0, showIdeas = false;
const ideas = () => C.suggest({ db, today: C.day(), start: home(), posOf, open: z => visibleIds(z).filter(id => !(db.places[id] || {}).hidden), areas: AREAS, stops: STOPS, skip });
async function newNear(area, at, n, taken) { // local places not visited yet, best kind first
  const kind = C.bestKind(db), found = await textSearch(`${C.KINDS[kind]}${area ? ` on ${area}` : ''}, El Paso area, Texas`, 20, at);
  const ok = found.filter(p => !p.closed && !C.isChain(p.name) && !taken.has(p.id) && C.status(db.places[p.id]) === 'new' && !(db.places[p.id] || {}).hidden && C.metres(at, [p.lat, p.lng]) < 12000);
  ok.forEach(p => live.set(p.id, p));
  return C.order(ok, home() || at, prospect).slice(0, n).map(p => p.id);
}
async function useIdea(i, b) {
  if (!ready) return toast('Google Maps is not ready yet.');
  b.disabled = true; b.textContent = 'Planning…';
  try {
    if (i.type === 'zone') {
      const z = db.zones.find(x => x.id === i.zoneId); if (!z) return renderToday();
      zoneId = z.id; leftover = null;
      if (!(z.ids || []).some(x => live.has(x))) await loadZone();
      const backs = C.leads(db, C.day()).map(l => l.id).filter(id => (z.ids || []).includes(id) && !todayPlan().includes(id)).slice(0, 3);
      if (backs.length) setPlan([...todayPlan(), ...backs]);
      if (todayPlan().length < STOPS || !backs.length) await pickStops(z);
    } else {
      const old = todayPlan(), base = i.type === 'leads' ? i.ids : [], room = STOPS - base.length;
      const more = room > 0 ? await newNear(i.type === 'area' ? i.area.name : '', i.type === 'area' ? i.area.at : i.at, room, new Set([...old, ...base])) : [];
      const all = [...base, ...more];
      if (!all.length) { toast('No new places found there. Try another idea.'); return; }
      all.forEach(own);
      const st = all.filter(posOf).map(id => ({ id, lat: posOf(id).lat, lng: posOf(id).lng }));
      setPlan([...old, ...C.order(st, home() || undefined).map(x => x.id)]);
    }
    showIdeas = false; go('today');
  } catch (e) { toast(explain(e)); }
  finally { b.disabled = false; b.textContent = 'Use this plan'; }
}
function ideasBox() {
  const list = ideas();
  return h('div', {}, h('h2', {}, 'Ideas for today'),
    !home() ? h('div', { className: 'empty', style: 'margin-bottom:12px' }, h('b', {}, 'Where do you start from?'), h('p', {}, 'Set your starting point so ideas consider the drive.'), startButtons()) : '',
    list.map(i => h('div', { className: 'idea' }, h('b', {}, i.title), h('ul', {}, i.why.map(w => h('li', {}, w))), btn('Use this plan', e => useIdea(i, e.target), 'main'))),
    h('div', { className: 'row' }, btn('Show other ideas', () => { skip++; renderToday(); })));
}
function setStart(p) { db.prefs = { ...db.prefs, start: { lat: p[0], lng: p[1] } }; save(); closeSheet(); render(); toast('Starting point saved.'); }
function startButtons() {
  return h('div', { className: 'row' }, btn('I am there now', async () => { const p = await locate(); if (p) setStart(p); }, 'main'),
    btn('Choose on the map', () => { zoneId = null; go('map'); picking = true; renderFoot(); }));
}
let picking = false;

// ---- today ----
function todayPlan() { return C.planIds(db, C.day()); }
function setPlan(ids) { db.plan = { date: C.day(), ids: [...new Set(ids)] }; save(); refresh(); }
function togglePlan(id) { const p = todayPlan(); if (!p.includes(id)) own(id); setPlan(p.includes(id) ? p.filter(x => x !== id) : [...p, id]); }
async function pickStops(z) {
  const free = visibleIds(z).filter(id => live.has(id) && C.status(db.places[id]) === 'new' && !(db.places[id] || {}).hidden && !todayPlan().includes(id));
  if (!free.length) return toast('No unvisited places left here. Try another zone.');
  const pos = await locate(true), stops = free.map(id => ({ id, ...posOf(id) }));
  const start = pos && C.metres(pos, [stops[0].lat, stops[0].lng]) < 60000 ? pos : home() || z.pts[0];
  const picked = C.order(stops, start, prospect).slice(0, Math.max(1, STOPS - todayPlan().length)).map(s => s.id);
  picked.forEach(own); setPlan([...todayPlan(), ...picked]); go('today');
}
function item(id, extra, n) {
  const r = db.places[id] || { visits: [] }, l = live.get(id), s = C.status(r), b = h('b', {}, nameOf(id) || 'Loading name…'), sub = h('span', { className: 'soft' }, [C.RESULTS[s], extra || (l ? l.address.split(',')[0] : r.addr), r.contact].filter(Boolean).join(' · '));
  if (!nameOf(id)) details(id).then(() => b.textContent = nameOf(id)).catch(() => b.textContent = r.contact ? `Place of ${r.contact}` : 'Name not available offline');
  return h('button', { type: 'button', className: 'item', onclick: () => openPlace(id) }, dot(s, n), h('span', { className: 't' }, b, sub));
}
function renderToday() {
  const t = C.day(), plan = todayPlan(), due = C.leads(db, t).filter(l => !plan.includes(l.id)).slice(0, 12);
  const left = plan.filter(id => !(db.places[id] || { visits: [] }).visits.some(v => v.at === t)), ll = left.map(posOf).filter(Boolean);
  const route = ll.length > 1 && `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${ll.at(-1).lat},${ll.at(-1).lng}&waypoints=${ll.slice(0, -1).slice(0, 9).map(p => p.lat + ',' + p.lng).join('%7C')}`;
  const ic = (label, text, fn, off) => btn(text, fn, 'ic', { disabled: off, 'aria-label': label, title: label });
  $('v-today').replaceChildren(h('header', {}, h('p', { className: 'soft' }, niceDay(t)), h('h1', {}, plan.length ? `${plan.length - left.length} of ${plan.length} stops done` : 'Today')),
    plan.length ? h('div', { className: 'card' }, plan.map((id, i) => h('div', { className: 'stop' }, item(id, '', i + 1), ic('Move up', '↑', () => { const p = [...plan]; p.splice(i - 1, 0, p.splice(i, 1)[0]); setPlan(p); }, !i), ic('Remove from today', '×', () => togglePlan(id)))))
      : '',
    !plan.length || showIdeas ? ideasBox() : '',
    h('div', { className: 'row' }, route ? h('a', { className: 'btn main', href: route, target: '_blank', rel: 'noopener' }, 'Drive the whole route') : '',
      left.length > 2 ? btn('Shortest order', async () => { const pos = await locate(true), st = left.filter(posOf).map(id => ({ id, lat: posOf(id).lat, lng: posOf(id).lng })); setPlan([...plan.filter(id => !left.includes(id)), ...C.order(st, pos).map(s => s.id), ...left.filter(id => !posOf(id))]); }) : ''),
    plan.length && !showIdeas ? h('div', { className: 'row' }, btn('Suggest more stops', () => { showIdeas = true; renderToday(); })) : '',
    left.length ? h('p', { className: 'soft' }, 'Good hours to drop in: 9 to 11 am and 2 to 5 pm, away from meal rushes.') : '',
    h('h2', {}, 'Follow-ups'),
    due.length ? h('div', { className: 'card' }, due.map(l => h('div', { className: 'follow' }, item(l.id, l.why + (l.tryVisit ? '. Try a visit' : '')),
      h('div', { className: 'row' }, [...(reachRow(l.id) || { childNodes: [] }).childNodes], btn('Add stop', () => togglePlan(l.id)), btn('Later', () => { const r = db.places[l.id], was = r.follow; r.follow = C.addDays(t, 3); save(); refresh(); toast('Moved 3 days ahead.', 'Undo', () => { r.follow = was || ''; save(); refresh(); }); }, 'plain')))))
      : h('p', { className: 'soft' }, 'Nothing due. Interested places and samples come back here after a few days.'));
}

// ---- places ----
let lf = 'visited', shown = 40;
function renderPlaces() {
  const f = [['visited', 'All visited'], ['client', 'Clients'], ['lost', 'Lost clients'], ['yes', 'Interested'], ['maybe', 'Maybe'], ['back', 'Come back'], ['no', 'Not interested'], ['new', 'Not visited'], ['hidden', 'Hidden']];
  $('listfilters').replaceChildren(...f.map(([k, t]) => pressed(t, lf === k, () => { lf = k; shown = 40; renderPlaces(); })));
  const q = C.norm($('q').value), ids = [...new Set([...Object.keys(db.places), ...(lf === 'new' ? db.zones.flatMap(z => z.ids || []).filter(id => live.has(id)) : [])])].filter(id => {
    const r = db.places[id] || { visits: [] }, s = C.status(r), l = live.get(id) || {};
    if (!!r.hidden !== (lf === 'hidden')) return false;
    if (lf === 'visited' ? s === 'new' : lf !== 'hidden' && s !== lf) return false;
    if (lf === 'new' && !db.opts.chains && C.isChain(nameOf(id))) return false;
    return !q || C.norm([nameOf(id), l.address, r.addr, r.contact, r.phone, ...r.visits.map(v => v.notes)].join(' ')).includes(q);
  }).sort((a, b) => { const x = C.latest(db.places[a]), y = C.latest(db.places[b]); return (y ? y.at : '').localeCompare(x ? x.at : '') || nameOf(a).localeCompare(nameOf(b)); });
  listIds = ids; if (wide.matches && view === 'places') drawMap();
  $('list').replaceChildren(...(ids.length ? ids.slice(0, shown).map(id => { const v = C.latest(db.places[id]); return item(id, v ? niceDay(v.at) : ''); }) : [h('p', { className: 'empty' }, q ? 'Nothing matches that search.' : lf === 'new' ? 'Open a zone on the map to load places.' : 'Nothing here yet.')]),
    ids.length > shown ? btn('Show more', () => { shown += 40; renderPlaces(); }) : '', h('p', { className: 'soft' }, 'Business details from Google Maps'));
}
let qT; $('q').oninput = () => { clearTimeout(qT); qT = setTimeout(renderPlaces, 200); };

// ---- a client list from a file or pasted text ----
const BATCH = 40; // places to check at a time
$('upload').onclick = () => importList();
function importList() {
  const t = h('textarea', { id: 'old', rows: 7, placeholder: 'Current clients\nRosa’s Kitchen, Alameda Ave - juices every Monday\n\nLost clients\nThe Corner Bar, Mesa St - changed owner' });
  const read = (rows, b) => { if (!rows.length) return toast('No places found in that list.'); if (!ready) return toast('Google Maps is not ready yet.'); findRows(rows, {}, b); };
  const file = h('input', { type: 'file', id: 'listfile', className: 'sr', accept: '.xlsx,.xlsm,.csv,.tsv,.txt', onchange: async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try { read(await L.readFile(f, C.day()), pickFile); } catch (x) { toast(x.message); }
  } });
  const pickFile = btn('Choose a file', () => file.click(), 'main');
  openSheet(h('h1', {}, 'Upload my client list'), h('p', {}, 'Use an Excel, CSV or text file with your visited places, current clients and lost clients. You check everything before it is saved.'),
    h('p', { className: 'soft' }, 'Columns the app understands: Name, Address, Status, Date, Notes, Contact, Phone. Only Name is needed. Separate sheets or headings such as “Lost clients” work too.'),
    file, h('div', { className: 'row' }, pickFile, btn('Get an example file', () => give('client-list-example.csv', 'text/csv', '\ufeffName,Address,Status,Date,Notes,Contact,Phone\r\nExample Kitchen,100 Example Ave,Current client,,Orders juices every Monday,Ana,\r\nExample Bar,200 Example St,Lost client,,Changed supplier,,\r\nExample Cafe,300 Example Rd,Visited,,Asked for a price list,,\r\n'))),
    h('label', { htmlFor: 'old' }, 'Or paste your list'), t,
    h('div', { className: 'row' }, btn('Use this text', e => read(L.fromText(t.value, C.day()), e.target)), btn('Cancel', () => closeSheet())));
}
// Looks up one batch, then shows it. Rows about the same place share one search. keep = answers from the batch before.
async function findRows(rows, keep, b) {
  const groups = new Map();
  for (const x of rows) { const q = [x.name, x.address].filter(Boolean).join(', '), k = C.norm(q); if (!groups.has(k)) groups.set(k, { q, rows: [] }); groups.get(k).rows.push(x); }
  const all = [...groups.values()], now = all.slice(0, BATCH), done = [], was = b.textContent;
  b.disabled = true;
  for (const g of now) {
    b.textContent = `Finding ${done.length + 1} of ${all.length}`;
    try { g.found = await textSearch(g.q, 3); } catch (x) { toast(explain(x)); break; }
    if (!b.isConnected || $('sheet').hidden) return; // closed while searching
    done.push(g);
  }
  if (done.length) reviewList(done, all.slice(done.length).flatMap(g => g.rows), keep); else { b.disabled = false; b.textContent = was; }
}
function reviewList(groups, rest, keep) {
  const some = groups.flatMap(g => g.rows), undecided = some.some(x => !x.result), undated = some.some(x => !x.at);
  const pick = groups.map(g => { const m = g.found.find(p => L.alike(g.rows[0].name, p.name)); return m ? m.id : 'own'; });
  const st = h('select', { id: 'oldres' }, ['maybe', 'yes', 'back', 'no', 'client', 'lost'].map(k => h('option', { value: k, selected: k === (keep.result || 'maybe') }, C.RESULTS[k])));
  const at = h('input', { type: 'date', id: 'oldat', value: keep.at || C.day(), max: C.day() });
  const rowBox = (x, i, k) => h('div', { style: 'margin-top:6px' },
    h('select', { 'aria-label': `Status of ${x.name}`, id: `s${i}-${k}`, onchange: e => { x.result = e.target.value; } }, [['', 'Visited, no result given'], ...['client', 'lost', 'yes', 'maybe', 'back', 'no'].map(r => [r, C.RESULTS[r]])].map(([v, t]) => h('option', { value: v, selected: v === x.result }, t))),
    x.at || x.notes ? h('p', { className: 'soft', style: 'white-space:pre-line;margin:4px 0 0' }, [x.at && niceDay(x.at), x.notes].filter(Boolean).join(': ')) : null);
  openSheet(h('h1', {}, 'Check the matches'), h('p', {}, 'Fix any wrong match or status. Places without a match are saved, but have no pin on the map.'),
    groups.map((g, i) => h('div', { className: 'zone' }, h('label', { htmlFor: 'm' + i, style: 'margin-top:4px' }, g.q),
      h('select', { id: 'm' + i, onchange: e => { pick[i] = e.target.value; } }, [...g.found.map(p => [p.id, `${p.name}, ${p.address.split(',').slice(0, 2).join(',')}${p.closed ? ' (closed)' : ''}`]), ['own', 'No match: save without a pin'], ['', 'Skip: do not save']].map(([v, t]) => h('option', { value: v, selected: v === pick[i] }, t))),
      g.rows.map((x, k) => rowBox(x, i, k)))),
    undecided || undated ? h('h2', {}, 'For the ones your list does not say') : null,
    undecided ? [h('label', { htmlFor: 'oldres' }, 'Visited, no result given: save as'), st] : null,
    undated ? [h('label', { htmlFor: 'oldat' }, 'No date: about when was it?'), at] : null,
    rest.length ? h('p', { className: 'soft', style: 'margin-top:14px' }, `${rest.length} more to check after this. Save first, then they come next.`) : null,
    h('div', { className: 'row' }, btn(rest.length ? 'Save and continue' : 'Save my list', e => {
      const byId = new Map();
      groups.forEach((g, i) => {
        if (!pick[i]) return;
        const id = pick[i] === 'own' ? L.ownId(g.rows[0]) : pick[i], p = g.found.find(x => x.id === id);
        if (p) live.set(id, p);
        byId.set(id, [...byId.get(id) || [], ...g.rows]);
      });
      let n = 0;
      for (const [id, rows] of byId) {
        const r = own(id), l = live.get(id);
        if (isOwn(id)) { r.label = r.label || rows[0].name; if (rows[0].address) r.addr = rows[0].address; }
        if (!r.kind) r.kind = C.kindOf(l ? l.name : rows[0].name, l && l.type);
        if (L.addRows(r, rows, { status: C.status(r), result: st.value, at: at.value || C.day(), newId: () => 'list-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7) })) { n++; if (r.hidden) r.hidden = false; }
      }
      if (!save()) return;
      refresh(); const same = byId.size - n;
      toast(`${n} place${n === 1 ? '' : 's'} saved.${same ? ` ${same} already had the same entry.` : ''}`);
      if (rest.length) findRows(rest, { result: st.value, at: at.value }, e.target); else closeSheet();
    }, 'main'), btn('Cancel', () => closeSheet())));
}

// ---- progress, backup, setup ----
function renderProgress() {
  const s = C.stats(db, C.day()), u = db.usage.month === C.day().slice(0, 7) ? db.usage : {};
  const old = sync.state !== 'on' && db.dirty > 0 && Date.now() - (db.lastBackup || 0) > 7 * 864e5 && s.visited > 0;
  $('v-progress').replaceChildren(h('h1', {}, `${s.visited} place${s.visited === 1 ? '' : 's'} visited`),
    old ? h('div', { className: 'warn' }, 'Your visits are saved only in this browser on this device. Save a backup to keep them safe.') : '',
    h('div', { className: 'figs' }, [[s.by.client || 0, 'clients'], [s.by.lost || 0, 'lost clients'], [s.by.yes || 0, 'interested'], [s.monthVisits, 'visits this month'], [s.priceLists, 'have your price list'], [s.monthCalls, 'calls and texts this month'], [Object.values(db.places).filter(r => r.visits.some(v => v.samples)).length, 'got samples']].map(([n, t]) => h('div', {}, h('b', {}, String(n)), t))),
    h('h2', {}, 'What works best'), C.patterns(db).length ? h('div', {}, C.patterns(db).slice(0, 6).map(p => h('div', { className: 'zone' }, h('b', {}, p.label), h('div', { className: 'bar' }, h('i', { style: `width:${100 * p.won / p.n}%` })), h('span', { className: 'soft' }, `${p.won} of ${p.n} interested or clients`)))) : h('p', { className: 'soft' }, 'After 3 visits to one kind of place or zone, this shows where you win the most interest.'),
    h('h2', {}, 'Zones'), h('div', {}, db.zones.length ? db.zones.map(z => { const c = C.coverage({ ids: visibleIds(z) }, db); return h('div', { className: 'zone' }, h('b', {}, z.name), h('div', { className: 'bar' }, h('i', { style: `width:${c.total ? 100 * c.done / c.total : 0}%` })), h('span', { className: 'soft' }, `${c.done} of ${c.total} visited `), btn('Open', () => { go('map'); if (z.id !== zoneId) pickZone(z.id); }, 'plain')); }) : h('p', {}, 'No zones yet. Draw one on the map.')),
    h('h2', {}, 'Phone and computer'), syncBox(),
    h('h2', {}, 'Backup'), h('p', {}, db.lastBackup ? `Last backup: ${new Date(db.lastBackup).toLocaleDateString('en-US')}` : 'No backup yet.'),
    h('div', { className: 'row' }, btn('Save a backup', backup, 'main'), h('label', { className: 'btn', style: 'margin:0', htmlFor: 'restore' }, 'Bring back a backup'), h('input', { type: 'file', id: 'restore', accept: '.json,application/json', style: 'position:absolute;opacity:0;width:1px;height:1px;min-height:0;padding:0', onchange: restore }), btn('Export for Excel', exportCsv)),
    h('h2', {}, 'Starting point'), h('p', {}, home() ? 'Saved. Ideas consider the drive from there.' : 'Not set yet.'), startButtons(),
    h('h2', {}, 'Google use this month'), h('p', { className: 'soft' }, `Zone searches ${u.nearby || 0} of ${LIMITS.nearby}. List searches ${u.text || 0} of ${LIMITS.text}. Place names ${u.details || 0} of ${LIMITS.details}. Phone and hours ${u.contact || 0} of ${LIMITS.contact}. The app stops at these numbers to stay inside Google's free monthly amounts.`),
    h('div', { className: 'row' }, btn('Change Google key', () => setup())));
}
async function give(name, type, text) {
  const file = new File([text], name, { type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file] }); return true; } catch (e) { if (e.name === 'AbortError') return false; } }
  const a = h('a', { href: URL.createObjectURL(file), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); return true;
}
async function backup() {
  const { places, zones, plan, prefs } = db;
  if (await give(`client-finder-${C.day()}.json`, 'application/json', JSON.stringify({ v: 1, places, zones, plan, prefs }))) { db.lastBackup = Date.now(); db.dirty = 0; save(false); renderProgress(); toast('Backup saved.'); }
}
async function restore(e) {
  const f = e.target.files[0]; if (!f) return;
  try { C.merge(db, JSON.parse(await f.text())); C.expire(db, Date.now()); save(); refresh(); toast('Backup added.'); } catch (x) { toast(x instanceof SyntaxError ? 'That file is not a backup.' : x.message); }
}
function exportCsv() { // only your own notes, not Google's details
  const q = v => { v = String(v ?? ''); if (/^[=+\-@\t]/.test(v)) v = "'" + v; return `"${v.replace(/"/g, '""')}"`; };
  const rows = [['Your name for it', 'Contact', 'Phone or email', 'Date', 'How', 'Result', 'Price list left', 'Samples left', 'Kind of place', 'Could buy', 'Notes', 'Follow up', 'Google Maps link']];
  for (const [id, r] of Object.entries(db.places)) for (const v of r.visits) rows.push([r.label, r.contact, r.phone, v.at, v.how || 'visit', C.RESULTS[v.result], v.price ? 'Yes' : 'No', v.samples ? 'Yes' : 'No', C.KINDS[r.kind] || '', (r.wants || []).join('; '), v.notes, r.follow, isOwn(id) ? '' : `https://www.google.com/maps/place/?q=place_id:${id}`]);
  give(`visits-${C.day()}.csv`, 'text/csv', '\ufeff' + rows.map(r => r.map(q).join(',')).join('\r\n'));
}
function setup(problem) {
  const i = h('input', { id: 'gkey', autocomplete: 'off', placeholder: key() ? `Saved key ends in ${key().slice(-4)}` : '' });
  openSheet(h('h1', {}, 'Connect Google Maps'), problem ? h('p', { className: 'warn' }, problem) : null,
    h('p', {}, 'The app needs your own Google Maps key. You do this once.'),
    h('ol', {}, h('li', {}, 'Open ', h('a', { href: 'https://console.cloud.google.com/google/maps-apis', target: '_blank', rel: 'noopener' }, 'Google Maps Platform'), ' and create a project with billing.'), h('li', {}, 'Turn on Maps JavaScript API and Places API (New).'), h('li', {}, 'Create an API key. Limit it to those two APIs and to this website: ', h('b', { style: 'overflow-wrap:anywhere' }, location.origin + '/*')), h('li', {}, 'Paste the key here.')),
    h('label', { htmlFor: 'gkey' }, 'Google Maps key'), i,
    h('div', { className: 'row' }, btn(key() ? 'Save and try again' : 'Save key', () => { const v = i.value.trim() || key(); if (!v) return toast('Paste your key first.'); try { localStorage.setItem(KEY, v); } catch (e) { return toast('This browser is blocking storage.'); } location.reload(); }, 'main'), btn('Later', () => closeSheet())),
    h('p', { className: 'soft' }, 'The key stays on this device and is not in your backups.'));
}

// ---- syncing between devices (Firebase) ----
const FB = 'https://www.gstatic.com/firebasejs/13.5.1/firebase-';
const sync = { state: 'off', user: null, cloud: new Map(), seen: false, stop: null, error: '' };
const sending = new Map();
let fb, pushT;
async function firebase() {
  if (fb) return fb;
  const [a, b, c] = await Promise.all(['app', 'auth', 'firestore'].map(x => import(`${FB}${x}.js`)));
  const app = a.initializeApp(window.FIREBASE_CONFIG), auth = b.getAuth(app), store = c.getFirestore(app);
  const emu = window.FIREBASE_CONFIG.emulator; // tests only
  if (emu) { b.connectAuthEmulator(auth, `http://127.0.0.1:${emu.auth}`, { disableWarnings: true }); c.connectFirestoreEmulator(store, '127.0.0.1', emu.store); }
  fb = { ...b, ...c, auth, store };
  b.onAuthStateChanged(auth, onUser);
  return fb;
}
function syncState(state, error = '') { sync.state = state; sync.error = error; if (view === 'progress') renderProgress(); }
async function startSync(ask) {
  if (!window.FIREBASE_CONFIG || storageBad) return;
  syncState('starting');
  try { await firebase(); } catch (e) { return syncState('error', 'Could not reach the sync service. Check your internet, then try again.'); }
  if (ask && !fb.auth.currentUser) syncState('off'); // a second tap opens the sign-in window at once
}
async function signIn() {
  try { const p = new fb.GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' }); await fb.signInWithPopup(fb.auth, p); }
  catch (e) {
    const why = { 'auth/popup-closed-by-user': '', 'auth/cancelled-popup-request': '', 'auth/popup-blocked': 'Your browser blocked the sign-in window. Allow pop-ups for this site, then try again.', 'auth/unauthorized-domain': `Firebase does not allow this website yet. Add ${location.hostname} under Authentication, Settings, Authorized domains.`, 'auth/operation-not-allowed': 'Google sign-in is not turned on in Firebase Authentication.' }[e.code];
    syncState(why === '' ? 'off' : 'error', why === undefined ? `Sign-in did not work (${e.code || e.message}).` : why);
  }
}
function onUser(user) {
  if (sync.stop) sync.stop();
  Object.assign(sync, { user, cloud: new Map(), seen: false, stop: null }); sending.clear();
  if (!user) return syncState('off');
  if (db.syncUid && db.syncUid !== user.uid) { fb.signOut(fb.auth).then(() => syncState('error', 'This device already syncs with a different Google account. Sign in with that one.')); return; }
  db.syncUid = user.uid; save(false); syncState('starting');
  sync.stop = fb.onSnapshot(fb.collection(fb.store, 'users', user.uid, 'items'), { includeMetadataChanges: true }, snap => {
    let took = false;
    for (const ch of snap.docChanges()) {
      const text = ch.doc.data().j;
      if (ch.type === 'removed' || typeof text !== 'string') { sync.cloud.delete(ch.doc.id); continue; }
      sync.cloud.set(ch.doc.id, text);
      if (ch.doc.metadata.hasPendingWrites) continue;
      try { C.takeItem(db, ch.doc.id, text); took = true; } catch (e) { console.warn('Skipped a damaged sync item', ch.doc.id); }
    }
    if (took) { lastSaved = C.copyOf(db); save(false); refresh(); findPins(); }
    if (!snap.metadata.fromCache) { sync.seen = true; push(); }
  }, e => syncState('error', e.code === 'permission-denied' ? 'Firebase refused access. Check that the Firestore rules are published.' : `Syncing stopped (${e.code}).`));
}
const pushSoon = () => { clearTimeout(pushT); pushT = setTimeout(push, 400); };
function push() { // send only what the cloud does not have; never before its data has arrived
  if (!sync.user || !sync.seen) return;
  for (const [id, text] of C.toItems(db)) {
    if (sync.cloud.get(id) === text || sending.get(id) === text) continue;
    sending.set(id, text);
    fb.setDoc(fb.doc(fb.store, 'users', sync.user.uid, 'items', id), { j: text })
      .then(() => { if (sending.get(id) === text) sending.delete(id); if (!sending.size && sync.state === 'saving') syncState('on'); })
      .catch(e => { if (sending.get(id) === text) sending.delete(id); syncState('error', e.code === 'resource-exhausted' ? 'The free daily sync limit was reached. It continues tomorrow. Your visits are safe on this device.' : `A change was not synced (${e.code}). It is safe on this device.`); });
  }
  if (sync.state !== 'error' || !sending.size) { const s = sending.size ? 'saving' : 'on'; if (sync.state !== s) syncState(s); }
}
function syncBox() {
  if (!window.FIREBASE_CONFIG) return h('p', { className: 'soft' }, 'Syncing is not set up yet. Visits stay on this device.');
  const stop = () => btn('Stop syncing here', async () => { await fb.signOut(fb.auth); delete db.syncUid; save(false); syncState('off'); toast('Stopped. Your visits stay on this device.'); });
  const who = sync.user && sync.user.email;
  if (sync.state === 'on') return h('div', {}, h('p', {}, `Synced with ${who || 'your account'}.`), h('div', { className: 'row' }, stop()));
  if (sync.state === 'saving') return h('p', {}, navigator.onLine === false ? 'Offline. Changes will sync when you are back online.' : 'Syncing…');
  if (sync.state === 'starting') return h('p', {}, 'Connecting…');
  return h('div', {}, sync.error ? h('p', { className: 'warn' }, sync.error) : h('p', {}, 'Sign in with the same Google account on each device to see the same visits, zones and plan.'),
    h('div', { className: 'row' }, sync.user ? btn('Try again', () => onUser(sync.user), 'main') : fb ? btn('Sign in with Google', signIn, 'main') : btn('Try again', () => startSync(true), 'main'), sync.user ? stop() : ''));
}

// ---- tabs ----
function render() { ({ map: renderMap, today: renderToday, places: renderPlaces, progress: renderProgress })[view](); }
function go(v) {
  view = v; document.body.dataset.view = v;
  for (const x of ['today', 'places', 'progress']) $('v-' + x).hidden = x !== v;
  for (const b of $('tabs').querySelectorAll('[data-v]')) b.dataset.v === v ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
  drawMap(); render();
  const stops = v === 'today' && wide.matches && ready ? todayPlan().map(posOf).filter(Boolean) : [];
  if (stops.length) setTimeout(() => fitPlaces(stops), 250);
}
$('tabs').onclick = e => { const b = e.target.closest('[data-v]'); if (b) go(b.dataset.v); };
if (history.state) history.replaceState(null, '');
go('map');
if (storageBad) toast('Saved data could not be read, so nothing will be overwritten. Please ask for help before using the app.');
if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
loadGoogle();
startSync(true);
}
