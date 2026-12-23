'use strict';
{
const C = window.Core, $ = id => document.getElementById(id);
const STORE = 'clientfinder.v1', KEY = 'clientfinder.key';

// ---- settings you may want to change ----
const PRODUCTS = ['Produce', 'Prepped produce', 'Juices', 'Spices', 'Dried chile', 'Cooked dishes'];
const STOPS = 6; // visits on a selling day
const TOWNS = [['El Paso', 31.7619, -106.485], ['Socorro', 31.6546, -106.3033], ['Horizon City', 31.6926, -106.2075], ['San Elizario', 31.5851, -106.2728], ['Fabens', 31.5023, -106.1586], ['Canutillo', 31.9115, -106.6003], ['Anthony', 32.004, -106.6055], ['Sunland Park', 31.7965, -106.58], ['Santa Teresa', 31.8559, -106.639], ['Las Cruces', 32.3199, -106.7637]];
const GROUPS = {
  food: ['Restaurants', ['restaurant', 'meal_takeaway']],
  bar: ['Bars and clubs', ['bar', 'night_club']],
  cafe: ['Cafés and bakeries', ['cafe', 'coffee_shop', 'bakery', 'juice_shop']],
  hotel: ['Hotels', ['hotel']],
  event: ['Catering and events', ['catering_service', 'banquet_hall', 'event_venue']]
};
// Stop a little before Google's monthly free amounts (5,000 / 5,000 / 5,000 / 1,000).
const LIMITS = { nearby: 4500, text: 4500, details: 4500, contact: 900 };

const COLORS = { new: '#9e1b1b', client: '#1f6b35', yes: '#3f8f2c', maybe: '#a86400', back: '#3a5fb0', no: '#6f6863' };
const GLYPH = { new: '', client: '★', yes: '✓', maybe: '?', back: '↻', no: '×' };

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
  map.addListener('click', e => drawing && addPoint([e.latLng.lat(), e.latLng.lng()]));
  map.addListener('idle', () => { const c = map.getCenter(); db.opts.view = [c.lat(), c.lng(), map.getZoom()]; save(false); });
  ready = true;
  drawMap(); render(); findPins();
}
const toLive = p => ({ id: p.id, name: p.displayName || 'Unnamed place', address: p.formattedAddress || '', lat: p.location.lat(), lng: p.location.lng(), closed: p.businessStatus && p.businessStatus !== 'OPERATIONAL' });
const FIELDS = ['id', 'displayName', 'location', 'formattedAddress', 'businessStatus'];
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
async function textSearch(textQuery, n) {
  spend('text');
  const { places } = await Place.searchByText({ textQuery, fields: FIELDS, locationBias: { center: { lat: 31.7619, lng: -106.485 }, radius: 45000 }, maxResultCount: n });
  return (places || []).map(toLive);
}
// Saved places without a position (from another device, or older than 30 days) need one to show on the map.
let finding = false;
async function findPins() {
  if (!ready || finding) return;
  finding = true;
  const ids = Object.keys(db.places).filter(id => !posOf(id) && !db.places[id].hidden && (db.places[id].visits.length || todayPlan().includes(id))).slice(0, 150);
  let bad = 0;
  const work = async () => { while (ids.length && bad < 3) { try { await details(ids.shift()); } catch (e) { bad++; } } };
  await Promise.all([work(), work(), work(), work()]);
  finding = false; drawMap(); if (view !== 'places') render();
}
const asking = new Map();
function details(id) { // name and address for a saved place
  if (live.has(id)) return Promise.resolve(live.get(id));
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
      m.addListener('click', () => drawing ? addPoint([p.lat, p.lng]) : openPlace(id));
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
function openPlace(id, edit) {
  current = id;
  const r = db.places[id] || { visits: [] }, l = live.get(id), s = C.status(r), p = posOf(id), inPlan = todayPlan().includes(id);
  const d = edit ? { result: edit.result, price: edit.price, notes: edit.notes, at: edit.at, contact: r.contact, phone: r.phone, wants: r.wants, follow: r.follow }
    : drafts.get(id) || { result: '', price: false, notes: '', at: '', contact: r.contact, phone: r.phone, wants: r.wants, follow: '' };
  d.wants = [...(d.wants || [])];
  const title = h('h1', {}, nameOf(id) || 'Saved place'), addr = h('p', { className: 'soft' }, l ? l.address : '');
  if (!l) details(id).then(x => { if (current === id) { title.textContent = nameOf(id); addr.textContent = x.address; } }).catch(() => { if (!addr.textContent) addr.textContent = 'Name and address will show when Google is reachable.'; });
  const remember = () => { if (!edit) drafts.set(id, d); };
  const field = (k, label, tag = 'input', more = {}) => [h('label', { htmlFor: 'f-' + k }, label), h(tag, { id: 'f-' + k, value: d[k] || '', oninput: e => { d[k] = e.target.value; remember(); }, ...more })];
  const results = h('div', { className: 'pick' });
  const paint = () => results.replaceChildren(...['yes', 'maybe', 'back', 'no', 'client'].map(k => btn(C.RESULTS[k], () => { d.result = k; if (k === 'no') setFollow(''); remember(); paint(); }, '', { 'aria-pressed': String(d.result === k), style: `--c:${COLORS[k]}` }))); 
  const wants = h('div', { className: 'pick' });
  const paintW = () => wants.replaceChildren(...PRODUCTS.map(k => btn(k, () => { d.wants = d.wants.includes(k) ? d.wants.filter(x => x !== k) : [...d.wants, k]; remember(); paintW(); }, '', { 'aria-pressed': String(d.wants.includes(k)) })));
  const follow = h('input', { type: 'date', id: 'f-follow', value: d.follow || '', onchange: e => { d.follow = e.target.value; remember(); } });
  const setFollow = v => { d.follow = follow.value = v; remember(); };
  paint(); paintW();
  const contactBox = h('div', {});
  const nav = p && `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}&destination_place_id=${encodeURIComponent(id)}`;
  openSheet(
    h('div', { style: 'display:flex;gap:12px;align-items:flex-start' }, dot(s), h('div', { style: 'flex:1' }, title, addr), btn('Close', () => closeSheet(), 'plain')),
    h('div', { className: 'row' }, nav && h('a', { className: 'btn main', href: nav, target: '_blank', rel: 'noopener' }, 'Drive there'),
      btn(inPlan ? 'Remove from today' : 'Add to today', () => { togglePlan(id); closeSheet(); toast(inPlan ? 'Removed from today.' : 'Added to today.'); }),
      btn('Phone and hours', async e => { e.target.disabled = true; try { spend('contact'); const g = new Place({ id }); await g.fetchFields({ fields: ['nationalPhoneNumber', 'websiteURI', 'regularOpeningHours'] });
        contactBox.replaceChildren(g.nationalPhoneNumber ? h('p', {}, h('a', { href: 'tel:' + g.nationalPhoneNumber.replace(/[^+\d]/g, '') }, g.nationalPhoneNumber)) : h('p', {}, 'No phone listed.'),
          /^https?:/.test(g.websiteURI || '') ? h('p', {}, h('a', { href: g.websiteURI, target: '_blank', rel: 'noopener' }, 'Website')) : '',
          h('p', { className: 'soft', style: 'white-space:pre-line' }, ((g.regularOpeningHours || {}).weekdayDescriptions || ['No hours listed.']).join('\n')));
      } catch (x) { e.target.disabled = false; toast(ready ? explain(x) : 'Google Maps is not ready yet.'); } })), contactBox,
    h('h2', {}, edit ? 'Edit visit' : 'Log a visit'),
    h('label', { id: 'l-res' }, 'Are they interested?'), results,
    h('label', { className: 'check' }, h('input', { type: 'checkbox', id: 'f-price', checked: !!d.price, onchange: e => { d.price = e.target.checked; remember(); } }), 'I left a price list'),
    field('contact', 'Contact name', 'input', { autocomplete: 'off' }), field('phone', 'Contact phone or email', 'input', { autocomplete: 'off' }),
    h('label', {}, 'What could they buy?'), wants,
    field('notes', 'Notes', 'textarea', { rows: 3 }),
    h('label', { htmlFor: 'f-follow' }, 'Follow up on'), follow,
    h('div', { className: 'row' }, [['Tomorrow', 1], ['1 week', 7], ['2 weeks', 14]].map(([t, n]) => btn(t, () => setFollow(C.addDays(C.day(), n)), 'chip')), btn('None', () => setFollow(''), 'chip')),
    field('at', 'Visit date (blank means today)', 'input', { type: 'date', max: C.day() }),
    h('div', { className: 'row' }, btn(edit ? 'Save changes' : 'Save visit', () => saveVisit(id, d, edit), 'main grow')),
    r.visits.length ? h('h2', {}, 'Past visits') : null,
    [...r.visits].sort((a, b) => a.at < b.at ? 1 : -1).map(v => h('div', { className: 'visit' }, h('b', {}, `${niceDay(v.at)}: ${C.RESULTS[v.result]}`), v.price ? ' (price list left)' : '', v.notes ? h('div', { style: 'white-space:pre-line' }, v.notes) : null,
      h('div', {}, btn('Edit', () => openPlace(id, v), 'plain'), ' ', btn('Delete', () => { const i = r.visits.indexOf(v); if (i < 0) return openPlace(id); r.visits.splice(i, 1); save(); refresh(); openPlace(id); toast('Visit deleted.', 'Undo', () => { r.visits.splice(i, 0, v); save(); refresh(); if (current === id) openPlace(id); }); }, 'plain')))),
    h('h2', {}, 'This place'), h('label', { htmlFor: 'f-label' }, 'Your own name for it (optional)'),
    h('input', { id: 'f-label', value: r.label || '', onchange: e => { const x = own(id); x.label = e.target.value.trim(); save(); title.textContent = nameOf(id); refresh(); } }),
    h('div', { className: 'row' }, btn(r.hidden ? 'Show this place again' : 'Hide: not a fit', () => { const x = own(id), was = x.hidden; x.hidden = !was; save(); closeSheet(); refresh(); toast(was ? 'Showing again.' : 'Hidden.', 'Undo', () => { x.hidden = was; save(); refresh(); }); })),
    h('p', { className: 'soft' }, 'Business details from Google Maps'));
}
function own(id) { const r = rec(id), l = live.get(id); if (l) r.pos = { lat: l.lat, lng: l.lng, t: Date.now() }; return r; }
function saveVisit(id, d, edit) {
  if (!d.result) { toast('Choose if they are interested first.'); $('l-res').scrollIntoView({ block: 'center' }); return; }
  const r = own(id), v = edit || { id: Date.now() + '-' + Math.random().toString(36).slice(2, 7) };
  Object.assign(v, { at: d.at || C.day(), result: d.result, price: !!d.price, notes: (d.notes || '').trim() });
  if (!r.visits.includes(v)) r.visits.push(v);
  Object.assign(r, { contact: (d.contact || '').trim(), phone: (d.phone || '').trim(), wants: d.wants, follow: d.follow || '' });
  if (!save()) return;
  drafts.set(id, null); closeSheet(); refresh(); toast('Visit saved.');
}
function refresh() { drawMap(); render(); }

// ---- today ----
function todayPlan() { return C.planIds(db, C.day()); }
function setPlan(ids) { db.plan = { date: C.day(), ids: [...new Set(ids)] }; save(); refresh(); }
function togglePlan(id) { const p = todayPlan(); if (!p.includes(id)) own(id); setPlan(p.includes(id) ? p.filter(x => x !== id) : [...p, id]); }
async function pickStops(z) {
  const free = visibleIds(z).filter(id => live.has(id) && C.status(db.places[id]) === 'new' && !(db.places[id] || {}).hidden && !todayPlan().includes(id));
  if (!free.length) return toast('No unvisited places left here. Try another zone.');
  const pos = await locate(true), stops = free.map(id => ({ id, ...posOf(id) }));
  const start = pos && C.metres(pos, [stops[0].lat, stops[0].lng]) < 60000 ? pos : z.pts[0];
  const picked = C.order(stops, start).slice(0, Math.max(1, STOPS - todayPlan().length)).map(s => s.id);
  picked.forEach(own); setPlan([...todayPlan(), ...picked]); go('today');
}
function item(id, extra, n) {
  const r = db.places[id] || { visits: [] }, l = live.get(id), s = C.status(r), b = h('b', {}, nameOf(id) || 'Loading name…'), sub = h('span', { className: 'soft' }, [C.RESULTS[s], extra || (l ? l.address.split(',')[0] : ''), r.contact].filter(Boolean).join(' · '));
  if (!nameOf(id)) details(id).then(() => b.textContent = nameOf(id)).catch(() => b.textContent = r.contact ? `Place of ${r.contact}` : 'Name not available offline');
  return h('button', { type: 'button', className: 'item', onclick: () => openPlace(id) }, dot(s, n), h('span', { className: 't' }, b, sub));
}
function renderToday() {
  const t = C.day(), plan = todayPlan(), due = C.due(db, t).filter(id => !plan.includes(id));
  const left = plan.filter(id => !(db.places[id] || { visits: [] }).visits.some(v => v.at === t)), ll = left.map(posOf).filter(Boolean);
  const route = ll.length > 1 && `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${ll.at(-1).lat},${ll.at(-1).lng}&waypoints=${ll.slice(0, -1).slice(0, 9).map(p => p.lat + ',' + p.lng).join('%7C')}`;
  const ic = (label, text, fn, off) => btn(text, fn, 'ic', { disabled: off, 'aria-label': label, title: label });
  $('v-today').replaceChildren(h('header', {}, h('p', { className: 'soft' }, niceDay(t)), h('h1', {}, plan.length ? `${plan.length - left.length} of ${plan.length} stops done` : 'Today')),
    plan.length ? h('div', { className: 'card' }, plan.map((id, i) => h('div', { className: 'stop' }, item(id, '', i + 1), ic('Move up', '↑', () => { const p = [...plan]; p.splice(i - 1, 0, p.splice(i, 1)[0]); setPlan(p); }, !i), ic('Remove from today', '×', () => togglePlan(id)))))
      : h('div', { className: 'empty' }, h('b', {}, 'No stops planned yet'), h('p', {}, `Open a zone on the map and tap Pick ${STOPS} stops, or add places one at a time.`), btn(wide.matches ? 'Choose a zone' : 'Go to the map', () => go('map'), 'main')),
    h('div', { className: 'row' }, route ? h('a', { className: 'btn main', href: route, target: '_blank', rel: 'noopener' }, 'Drive the whole route') : '',
      left.length > 2 ? btn('Shortest order', async () => { const pos = await locate(true), st = left.filter(posOf).map(id => ({ id, lat: posOf(id).lat, lng: posOf(id).lng })); setPlan([...plan.filter(id => !left.includes(id)), ...C.order(st, pos).map(s => s.id), ...left.filter(id => !posOf(id))]); }) : ''),
    left.length ? h('p', { className: 'soft' }, 'Good hours to drop in: 9 to 11 am and 2 to 5 pm, away from meal rushes.') : '',
    h('h2', {}, 'Follow-ups'),
    due.length ? h('div', { className: 'card' }, due.map(id => h('div', { className: 'stop' }, item(id, 'Due ' + niceDay(db.places[id].follow)), btn('Add', () => togglePlan(id))))) : h('p', { className: 'soft' }, 'Nothing due. Follow-up dates you set on a visit show here.'));
}

// ---- places ----
let lf = 'visited', shown = 40;
function renderPlaces() {
  const f = [['visited', 'All visited'], ['client', 'Clients'], ['yes', 'Interested'], ['maybe', 'Maybe'], ['back', 'Come back'], ['no', 'Not interested'], ['new', 'Not visited'], ['hidden', 'Hidden']];
  $('listfilters').replaceChildren(...f.map(([k, t]) => pressed(t, lf === k, () => { lf = k; shown = 40; renderPlaces(); })));
  const q = C.norm($('q').value), ids = [...new Set([...Object.keys(db.places), ...(lf === 'new' ? db.zones.flatMap(z => z.ids || []).filter(id => live.has(id)) : [])])].filter(id => {
    const r = db.places[id] || { visits: [] }, s = C.status(r), l = live.get(id) || {};
    if (!!r.hidden !== (lf === 'hidden')) return false;
    if (lf === 'visited' ? s === 'new' : lf !== 'hidden' && s !== lf) return false;
    if (lf === 'new' && !db.opts.chains && C.isChain(nameOf(id))) return false;
    return !q || C.norm([nameOf(id), l.address, r.contact, r.phone, ...r.visits.map(v => v.notes)].join(' ')).includes(q);
  }).sort((a, b) => { const x = C.latest(db.places[a]), y = C.latest(db.places[b]); return (y ? y.at : '').localeCompare(x ? x.at : '') || nameOf(a).localeCompare(nameOf(b)); });
  listIds = ids; if (wide.matches && view === 'places') drawMap();
  $('list').replaceChildren(...(ids.length ? ids.slice(0, shown).map(id => { const v = C.latest(db.places[id]); return item(id, v ? niceDay(v.at) : ''); }) : [h('p', { className: 'empty' }, q ? 'Nothing matches that search.' : lf === 'new' ? 'Open a zone on the map to load places.' : 'Nothing here yet.')]),
    ids.length > shown ? btn('Show more', () => { shown += 40; renderPlaces(); }) : '', h('div', { className: 'row' }, btn('Add my old list', importList)), h('p', { className: 'soft' }, 'Business details from Google Maps'));
}
let qT; $('q').oninput = () => { clearTimeout(qT); qT = setTimeout(renderPlaces, 200); };

function importList() {
  const t = h('textarea', { id: 'old', rows: 9, placeholder: 'Rosa’s Kitchen, Alameda Ave\nThe Corner Bar, Mesa St' });
  openSheet(h('h1', {}, 'Add my old list'), h('p', {}, 'Paste one place per line. Adding the street helps find the right one. You check every match before it is saved.'), h('label', { htmlFor: 'old' }, 'Your list'), t,
    h('div', { className: 'row' }, btn('Find these places', async e => {
      const rows = [...new Set(t.value.split('\n').map(x => x.replace(/^[\s\-*•]+|^\s*\d+[.)]\s+/g, '').trim()).filter(Boolean))].slice(0, 150);
      if (!rows.length) return toast('Paste your list first.');
      if (!ready) return toast('Google Maps is not ready yet.');
      e.target.disabled = true; const out = [];
      for (const row of rows) {
        e.target.textContent = `Finding ${out.length + 1} of ${rows.length}`;
        try { out.push([row, await textSearch(row, 3)]); } catch (x) { toast(explain(x)); break; }
      }
      if (out.length) reviewList(out, rows.slice(out.length)); else { e.target.disabled = false; e.target.textContent = 'Find these places'; }
    }, 'main'), btn('Cancel', () => closeSheet())));
}
function reviewList(out, rest) {
  const pick = out.map(([, m]) => m[0] ? m[0].id : ''), all = new Map(out.flatMap(([, m]) => m).map(p => [p.id, p]));
  const st = h('select', { id: 'oldres' }, ['maybe', 'yes', 'back', 'no', 'client'].map(k => h('option', { value: k }, C.RESULTS[k]))), at = h('input', { type: 'date', id: 'oldat', value: C.day(), max: C.day() });
  openSheet(h('h1', {}, 'Check the matches'), h('p', {}, 'Fix any wrong match, or choose Skip.'),
    out.map(([row, m], i) => [h('label', { htmlFor: 'm' + i }, row), h('select', { id: 'm' + i, onchange: e => pick[i] = e.target.value }, m.map(p => h('option', { value: p.id }, `${p.name}, ${p.address.split(',').slice(0, 2).join(',')}`)), h('option', { value: '' }, m.length ? 'Skip' : 'Not found: skip'))]).flat(),
    rest.length ? h('p', { className: 'warn' }, `${rest.length} not searched yet. Copy these to try later: ${rest.join('; ')}`) : null,
    h('h2', {}, 'Save them all as'), h('label', { htmlFor: 'oldres' }, 'Result (you can change each one later)'), st, h('label', { htmlFor: 'oldat' }, 'About when did you visit?'), at,
    h('div', { className: 'row' }, btn('Save as visited', () => {
      let n = 0, had = 0;
      for (const id of new Set(pick.filter(Boolean))) {
        live.set(id, all.get(id)); const r = own(id);
        if (r.visits.length) { had++; continue; }
        r.visits.push({ id: 'old-' + id, at: at.value || C.day(), result: st.value, price: false, notes: 'From my old list' }); n++;
      }
      if (save()) { closeSheet(); refresh(); toast(`${n} added.${had ? ` ${had} already had visits.` : ''}`); }
    }, 'main'), btn('Cancel', () => closeSheet())));
}

// ---- progress, backup, setup ----
function renderProgress() {
  const s = C.stats(db, C.day()), u = db.usage.month === C.day().slice(0, 7) ? db.usage : {};
  const old = sync.state !== 'on' && db.dirty > 0 && Date.now() - (db.lastBackup || 0) > 7 * 864e5 && s.visited > 0;
  $('v-progress').replaceChildren(h('h1', {}, `${s.visited} place${s.visited === 1 ? '' : 's'} visited`),
    old ? h('div', { className: 'warn' }, 'Your visits are saved only in this browser on this device. Save a backup to keep them safe.') : '',
    h('div', { className: 'figs' }, [[s.by.client || 0, 'clients'], [s.by.yes || 0, 'interested'], [s.monthVisits, 'visits this month'], [s.priceLists, 'have your price list']].map(([n, t]) => h('div', {}, h('b', {}, String(n)), t))),
    h('h2', {}, 'Zones'), h('div', {}, db.zones.length ? db.zones.map(z => { const c = C.coverage({ ids: visibleIds(z) }, db); return h('div', { className: 'zone' }, h('b', {}, z.name), h('div', { className: 'bar' }, h('i', { style: `width:${c.total ? 100 * c.done / c.total : 0}%` })), h('span', { className: 'soft' }, `${c.done} of ${c.total} visited `), btn('Open', () => { go('map'); if (z.id !== zoneId) pickZone(z.id); }, 'plain')); }) : h('p', {}, 'No zones yet. Draw one on the map.')),
    h('h2', {}, 'Phone and computer'), syncBox(),
    h('h2', {}, 'Backup'), h('p', {}, db.lastBackup ? `Last backup: ${new Date(db.lastBackup).toLocaleDateString('en-US')}` : 'No backup yet.'),
    h('div', { className: 'row' }, btn('Save a backup', backup, 'main'), h('label', { className: 'btn', style: 'margin:0', htmlFor: 'restore' }, 'Bring back a backup'), h('input', { type: 'file', id: 'restore', accept: '.json,application/json', style: 'position:absolute;opacity:0;width:1px;height:1px;min-height:0;padding:0', onchange: restore }), btn('Export for Excel', exportCsv)),
    h('h2', {}, 'Google use this month'), h('p', { className: 'soft' }, `Zone searches ${u.nearby || 0} of ${LIMITS.nearby}. List searches ${u.text || 0} of ${LIMITS.text}. Place names ${u.details || 0} of ${LIMITS.details}. Phone and hours ${u.contact || 0} of ${LIMITS.contact}. The app stops at these numbers to stay inside Google's free monthly amounts.`),
    h('div', { className: 'row' }, btn('Change Google key', () => setup())));
}
async function give(name, type, text) {
  const file = new File([text], name, { type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file] }); return true; } catch (e) { if (e.name === 'AbortError') return false; } }
  const a = h('a', { href: URL.createObjectURL(file), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); return true;
}
async function backup() {
  const { places, zones, plan } = db;
  if (await give(`client-finder-${C.day()}.json`, 'application/json', JSON.stringify({ v: 1, places, zones, plan }))) { db.lastBackup = Date.now(); db.dirty = 0; save(false); renderProgress(); toast('Backup saved.'); }
}
async function restore(e) {
  const f = e.target.files[0]; if (!f) return;
  try { C.merge(db, JSON.parse(await f.text())); C.expire(db, Date.now()); save(); refresh(); toast('Backup added.'); } catch (x) { toast(x instanceof SyntaxError ? 'That file is not a backup.' : x.message); }
}
function exportCsv() { // only your own notes, not Google's details
  const q = v => { v = String(v ?? ''); if (/^[=+\-@\t]/.test(v)) v = "'" + v; return `"${v.replace(/"/g, '""')}"`; };
  const rows = [['Your name for it', 'Contact', 'Phone or email', 'Date', 'Result', 'Price list left', 'Could buy', 'Notes', 'Follow up', 'Google Maps link']];
  for (const [id, r] of Object.entries(db.places)) for (const v of r.visits) rows.push([r.label, r.contact, r.phone, v.at, C.RESULTS[v.result], v.price ? 'Yes' : 'No', (r.wants || []).join('; '), v.notes, r.follow, `https://www.google.com/maps/place/?q=place_id:${id}`]);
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
