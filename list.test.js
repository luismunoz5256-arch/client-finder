const test = require('node:test'), a = require('node:assert'), C = require('./core.js'), L = require('./list.js');
const T = '2026-12-28', brief = rows => rows.map(x => [x.name, x.result, x.at, x.notes].join('|'));
const sheet = (text, name = '') => L.readTables([{ name, rows: L.csv(text) }], T);

test('status words', () => {
  const want = { 'Current client': 'client', Active: 'client', 'Lost client': 'lost', 'Former customer': 'lost', 'no longer a client': 'lost', Visited: '', "clients I've visited": '', Interested: 'yes', 'Not interested': 'no', Maybe: 'maybe', 'Come back': 'back', 'potential client': undefined, 'not a client': undefined, blue: undefined };
  for (const [k, v] of Object.entries(want)) a.equal(L.statusOf(k), v, k);
  a.equal(L.heading('Clients I have at the moment (12):'), 'client'); a.equal(L.heading('The Lost Cafe'), undefined); a.equal(L.heading('Old Mesa Bar'), undefined);
});
test('dates', () => {
  const want = { '2026-12-03': '2026-12-03', '12/3/2026': '2026-12-03', '12/3/26': '2026-12-03', '12/30': '2025-12-30', '12/3': '2026-12-03', 'Dec 3, 2026': '2026-12-03', 'Dec 3 2026': '2026-12-03', '13/45/2026': '', '2027-01-01': '', soon: '', 46359: '2026-12-03', '2026-12-03 10:00': '2026-12-03' };
  for (const [k, v] of Object.entries(want)) a.equal(L.dateOf(k, T, true), v, k);
  a.equal(L.dateOf('46359', T), '');
});
test('table with column names keeps every column', () => {
  const r = sheet('Client,Address,City,Status,Last visit,Notes,Phone,Reason lost\n"Rosa\'s, Inc",12 Alameda,El Paso,Active,12/3/2026,"likes ""juice""\nMondays",915 555 0100,\nBar X,,,Lost,,,,Price\nCafe Y,,,Pending,no,,,\n');
  a.deepEqual(brief(r), ['Rosa\'s, Inc|client|2026-12-03|likes "juice"\nMondays', 'Bar X|lost||Reason lost: Price', 'Cafe Y|||Status: Pending\nLast visit: no']);
  a.equal(r[0].address, '12 Alameda, El Paso'); a.equal(r[0].phone, '915 555 0100');
});
test('sheets, headings and side by side lists set the status', () => {
  const r = L.readTables([{ name: 'Lost clients', rows: [['Name', 'Notes'], ['A', 'x']] }, { name: 'Sheet2', rows: [['Current clients'], ['Name', 'Notes'], ['B', 'y'], [''], ['Visited'], ['D', 'z']] }], T);
  a.deepEqual(brief(r), ['A|lost||x', 'B|client||y', 'D|||z']);
  a.deepEqual(brief(sheet('Visited,Notes,Current clients,Lost clients\nA,n1,B,C\nD,,,E\n')), ['A|||n1', 'B|client||', 'C|lost||', 'D|||', 'E|lost||']);
  a.deepEqual(brief(sheet('Clients,Visited,Notes\nA,12/3/2026,n\n')), ['A||2026-12-03|n']);
});
test('a header with one known column is not a place', () => {
  a.deepEqual(brief(sheet('Name,Reason\nGhost Bar,Closed\n', 'Lost clients')), ['Ghost Bar|lost||Reason: Closed']);
});
test('no column names, semicolons', () => {
  const r = sheet('Rosa;Alameda Ave;Lost client;wants juice;(915) 555-0100;12/1/2026');
  a.deepEqual(brief(r), ['Rosa|lost|2026-12-01|wants juice']); a.equal(r[0].address, 'Alameda Ave'); a.equal(r[0].phone, '(915) 555-0100');
});
test('plain text', () => {
  const r = L.fromText("Current clients:\n1. Rosa's Kitchen, Alameda Ave - juices\n\nLost clients\n• The Lost Cafe\nVisited\nL & J Cafe, Missouri Ave", T);
  a.deepEqual(brief(r), ["Rosa's Kitchen|client||juices", 'The Lost Cafe|lost||', 'L & J Cafe|||']); a.equal(r[2].address, 'Missouri Ave');
  a.deepEqual(brief(L.fromText('Name\tStatus\tDate\nA\tLost\t12/3/2026', T)), ['A|lost|2026-12-03|']);
  a.deepEqual(L.fromText('', T), []);
});
test('wrong Google answers are noticed', () => {
  a.ok(L.alike("Rosa's Kitchen", 'Rosas Kitchen & Grill')); a.ok(L.alike('Tacos', 'Tacos El Rey')); a.ok(L.alike('Taco Tote', 'TacoTote')); a.ok(!L.alike("Rosa's Kitchen", 'Maria\'s Kitchen'));
});
test('adding rows: no duplicates, nothing lost, clear status wins', () => {
  let n = 0; const o = { result: 'maybe', at: T, newId: () => 'i' + ++n }, x = (result, notes = '', at = '') => ({ result, notes, at, contact: 'Ana', phone: '' });
  const r = { visits: [], contact: 'Eva' }, rows = [x('client'), x('', 'came by', '2026-12-28')];
  a.equal(L.addRows(r, rows, o), 2); a.equal(C.status(r), 'client'); a.equal(r.contact, 'Eva');
  a.equal(L.addRows(r, rows, { ...o, status: C.status(r) }), 0);
  a.equal(L.addRows(r, [x('', 'again')], { ...o, status: 'client' }), 1); a.equal(C.status(r), 'client');
  L.addRows(r, [x('lost')], { ...o, status: 'client' }); a.equal(C.status(r), 'lost');
  a.equal(C.lead(r, '2027-12-01'), null);
  const q = { visits: [] }; L.addRows(q, [x('')], o); a.equal(C.status(q), 'maybe');
});
