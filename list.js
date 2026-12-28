// Reads a client list from a file or pasted text. The rules are tested by list.test.js; Excel files need a browser.
(function (root) {
  const { norm } = typeof module !== 'undefined' ? require('./core.js') : root.Core;

  // ---- words people use ----
  // Returns a result from core.js, '' for "visited, but no result given", or undefined when the text says neither.
  function statusOf(text) {
    const t = norm(text), has = re => re.test(t);
    if (!t || has(/\b(not|never) (a |an )?(client|customer|visited)/)) return undefined;
    if (has(/\b(lost|former|ex|past|previous|old|inactive|cancell?ed|perdid[oa]s?|inactiv[oa]s?)\b|no longer/)) return 'lost';
    if (has(/not interested|no interest|declined|rejected|no interesad/)) return 'no';
    if (has(/come back|go back|call back|follow up|regresar|volver/)) return 'back';
    if (has(/\binterested|\binteresad[oa]s?\b/)) return 'yes';
    if (has(/\bmaybe\b|undecided|tal vez/)) return 'maybe';
    if (has(/\bvisit(ed|s)?\b|\bvisitad[oa]s?\b/)) return '';
    if (has(/\b(prospect|prospects|prospective|potential|possible)\b/)) return undefined;
    if (has(/\b(clients?|customers?|active|current|clientes?|activ[oa]s?|actual(es)?)\b/)) return 'client';
    return undefined;
  }
  // A heading such as "Lost clients:" holds only these words, so "The Lost Cafe" stays a place.
  const FILLER = new Set('my the list of all i ive have had at moment right now clients client customers customer accounts places businesses visited visits visit active existing current lost former ex past previous old inactive cancelled canceled not interested maybe undecided come go call back follow up mis clientes cliente visitados visitadas perdidos perdidas actuales activos inactivos interesados no'.split(' '));
  const heading = text => norm(text).split(' ').every(w => FILLER.has(w) || /^\d+$/.test(w)) ? statusOf(text) : undefined;

  const HEADS = {
    name: 'name|business|business name|client|client name|customer|customer name|restaurant|restaurant name|place|place name|company|company name|account|account name|store|nombre|negocio|cliente|restaurante|lugar',
    address: 'address|street|street address|location|direccion|calle|ubicacion',
    city: 'city|town|ciudad',
    result: 'status|result|type|category|client status|estado|estatus|resultado',
    notes: 'notes|note|comments|comment|remarks|details|notas|nota|comentarios',
    at: 'date|visited|visit|visit date|date visited|date of visit|last visit|last visited|visited on|fecha|visitado',
    contact: 'contact|contact name|contact person|person|owner|manager|contacto|dueno',
    phone: 'phone|phone number|telephone|cell|mobile|email|phone or email|contact phone|telefono|correo'
  };
  const headOf = cell => { const t = norm(cell); return Object.keys(HEADS).find(k => HEADS[k].split('|').includes(t)); };

  // ---- dates: Excel day numbers, 2026-12-03, 12/3/2026, 12/3, Dec 3 2026. Unclear or future dates give ''. ----
  function dateOf(text, today, serial) {
    const s = String(text).trim(), year = +today.slice(0, 4);
    const make = (y, m, d) => { const x = new Date(Date.UTC(y, m - 1, d)); return x.getUTCMonth() === m - 1 && x.getUTCDate() === +d ? x.toISOString().slice(0, 10) : ''; };
    let out = '', m;
    if (serial && /^\d{5}(\.\d+)?$/.test(s) && s > 36526 && s < 60000) out = new Date(Math.round((Math.floor(+s) - 25569) * 864e5)).toISOString().slice(0, 10);
    else if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)/.exec(s))) out = make(m[1], m[2], m[3]);
    else if ((m = /^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2}|\d{4}))?( |$)/.exec(s))) {
      out = make(m[3] ? (m[3].length === 2 ? 2000 + +m[3] : m[3]) : year, m[1], m[2]);
      if (!m[3] && out > today) out = make(year - 1, m[1], m[2]);
    } else if (/^([a-z]+ )?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2},? \d{4}$/i.test(s.replace(/^\w+, /, ''))) {
      const d = new Date(s); if (!isNaN(d)) out = make(d.getFullYear(), d.getMonth() + 1, d.getDate());
    }
    return out && out <= today ? out : '';
  }

  // ---- text to cells ----
  function csv(text) {
    const first = text.split(/\r?\n/).find(l => l.trim()) || '', n = c => first.split(c).length;
    const sep = ['\t', ';', ','].reduce((a, b) => n(b) > n(a) ? b : a);
    const rows = []; let row = [], cell = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += c; i++; } else quoted = false; }
      else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; }
      else if (c === sep) { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += c;
    }
    row.push(cell); rows.push(row);
    return rows;
  }
  // Pasted text or a .txt file: a table if it looks like one, else one place per line as "Name, street - notes".
  function fromText(text, today) {
    const table = csv(text), top = table.find(r => r.some(c => c.trim())) || [];
    if (top.length > 1 && (/\t/.test(text) || top.filter(headOf).length > 1)) return readTables([{ name: '', rows: table }], today);
    const out = []; let result = '';
    for (const line of text.split(/\r?\n/)) {
      const s = line.replace(/^[\s\-*•]+|^\s*\d+[.)]\s+/g, '').trim(), part = heading(s);
      if (!s) continue;
      if (part !== undefined) { result = part; continue; }
      const m = /\s+[-–—]+\s+/.exec(s), place = m ? s.slice(0, m.index) : s, i = place.indexOf(',');
      out.push(entry({ name: i > 0 ? place.slice(0, i) : place, address: i > 0 ? place.slice(i + 1) : '', notes: m ? s.slice(m.index + m[0].length) : '', result }));
    }
    return out.filter(x => norm(x.name));
  }

  const entry = x => { const o = { name: '', address: '', contact: '', phone: '', notes: '', at: '', result: '', ...x }; for (const k in o) o[k] = String(o[k]).trim(); return o; };
  const streety = s => /\d/.test(s) || /\b(st|ave|rd|dr|blvd|ln|hwy|street|avenue|road|drive|plaza)\b/.test(norm(s));

  // tables: [{ name, rows: [[cell]] }]. A sheet named "Lost clients" or a heading row sets the result for what is under it.
  function readTables(tables, today = '9999-12-31') {
    const out = [];
    for (const t of tables) {
      let result = heading(t.name) || '', cols = null, top = true; // top: first row of the sheet or under a heading
      const rows = t.rows.map(r => r.map(c => String(c ?? '').trim())).filter(r => r.some(Boolean));
      rows.forEach((r, n) => {
        const full = r.filter(Boolean), part = full.length === 1 ? heading(full[0]) : undefined;
        if (part !== undefined) { result = part; top = true; return; }
        const first = top; top = false;
        const heads = r.map(headOf), lists = r.map(heading), next = rows[n + 1] || [];
        // "Visited | Current clients | Lost clients" side by side, each with its own names below.
        if (!heads.includes('name') && new Set(lists.filter(x => x !== undefined)).size > 1 && !r.some((c, i) => lists[i] !== undefined && next[i] && (dateOf(next[i], today, true) || /^(yes|no|x|si)$/i.test(next[i])))) {
          cols = r.map((c, i) => lists[i] !== undefined ? { key: 'name', list: lists[i] } : { key: heads[i], title: c }); return;
        }
        const known = heads.map((k, i) => k || (/^(clients|customers|clientes|places|restaurants|businesses)$/.test(norm(r[i])) ? 'name' : undefined));
        if (known.includes('name') && (known.filter(Boolean).length > 1 || full.length === 1 || first)) { cols = r.map((c, i) => ({ key: known[i], title: c })); return; }
        out.push(...(cols ? withHeads(r, cols, result, today) : guess(r, result, today)));
      });
    }
    return out.filter(x => norm(x.name));
  }
  function withHeads(r, cols, result, today) {
    const out = []; let x = null, notes = [], city = '';
    const done = () => { if (x) out.push(entry({ ...x, notes: notes.join('\n'), address: [x.address, city].filter(Boolean).join(', ') })); };
    const start = more => { done(); x = { result, ...more }; notes = []; city = ''; };
    if (!cols.some(c => c.list !== undefined)) start({});
    r.forEach((c, i) => {
      const { key, title, list } = cols[i] || {};
      if (list !== undefined) return start({ name: c, result: list });
      if (!c || !x) return;
      if (key === 'notes') notes.push(c);
      else if (key === 'city') city = c;
      else if (key === 'result') { const s = statusOf(c); if (s === undefined) notes.push(`${title}: ${c}`); else x.result = s; }
      else if (key === 'at') { const d = dateOf(c, today, true); if (d) x.at = d > (x.at || '') ? d : x.at; else notes.push(`${title}: ${c}`); }
      else if (key === 'phone' && x.phone) x.phone += ', ' + c;
      else if (key && !x[key]) x[key] = c;
      else notes.push(title ? `${title}: ${c}` : c);
    });
    done(); return out;
  }
  function guess(r, result, today) { // no column names: the first cell is the place, the rest by what they look like
    const x = { name: '', result }, notes = [];
    for (const c of r.filter(Boolean)) {
      if (!x.name) x.name = c;
      else if (heading(c) !== undefined) x.result = heading(c);
      else if (dateOf(c, today)) x.at = dateOf(c, today);
      else if (!x.phone && (/^[+\d][\d\s().-]{8,}$|^\(\d{3}\)[\d\s.-]+$/.test(c) || /^\S+@\S+$/.test(c))) x.phone = c;
      else if (!x.address && c.length < 60 && streety(c)) x.address = c;
      else notes.push(c);
    }
    return [entry({ ...x, notes: notes.join('\n') })];
  }

  // ---- after the match with Google ----
  // Google often answers with some other place when it does not know the one asked for.
  const PLAIN = new Set('the and el la los las de del restaurant restaurante cafe coffee bar grill kitchen mexican food taco tacos taqueria pizza club inc llc of'.split(' '));
  function alike(a, b) {
    const words = s => { const w = norm(s).split(' ').filter(Boolean), k = w.filter(x => !PLAIN.has(x)); return k.length ? k : w; };
    const x = words(a), y = norm(b).split(' '), close = (p, q) => p === q || (p.length > 3 && q.length > 3 && (p.startsWith(q) || q.startsWith(p)));
    return x.some(w => y.some(v => close(w, v))) || norm(a).replace(/ /g, '') === norm(b).replace(/ /g, '');
  }
  const ownId = x => 'own-' + norm(`${x.name} ${x.address}`).replace(/ /g, '-').slice(0, 120);

  // Adds rows to one place. Nothing already there is changed, and the same file twice adds nothing.
  // status: what the app knew before. result and at: the answers for rows that did not say.
  function addRows(r, rows, { status = 'new', result, at, newId }) {
    const said = rows.filter(x => x.result), sure = said.length ? said.at(-1).result : status !== 'new' ? status : result;
    let n = 0;
    for (const x of [...rows].sort((a, b) => (a.result ? 1 : 0) - (b.result ? 1 : 0))) {
      const v = { result: x.result || sure, notes: x.notes, at: x.at || at };
      for (const k of ['contact', 'phone']) if (x[k] && !r[k]) r[k] = x[k];
      if (r.visits.some(o => o.result === v.result && (o.notes || '') === v.notes && (!x.at || o.at === x.at))) continue;
      r.visits.push({ id: newId(), price: false, ...v }); n++;
    }
    return n;
  }

  // ---- files ----
  async function unzip(buf) {
    const b = new Uint8Array(buf), d = new DataView(buf), dec = new TextDecoder(), files = {};
    let e = b.length - 22; while (e >= 0 && d.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('That file could not be opened. Save it again in Excel, then try once more.');
    for (let i = d.getUint16(e + 10, true), p = d.getUint32(e + 16, true); i > 0; i--) {
      const size = d.getUint32(p + 20, true), nl = d.getUint16(p + 28, true), at = d.getUint32(p + 42, true), how = d.getUint16(p + 10, true);
      files[dec.decode(b.subarray(p + 46, p + 46 + nl))] = async () => {
        const from = at + 30 + d.getUint16(at + 26, true) + d.getUint16(at + 28, true), data = b.subarray(from, from + size);
        return how ? new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text() : dec.decode(data);
      };
      p += 46 + nl + d.getUint16(p + 30, true) + d.getUint16(p + 32, true);
    }
    return files;
  }
  async function xlsx(buf) {
    const files = await unzip(buf), all = (x, tag) => [...x.getElementsByTagNameNS('*', tag)];
    const xml = async path => files[path] ? new DOMParser().parseFromString(await files[path](), 'text/xml') : null;
    const words = x => all(x, 't').filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join('');
    const book = await xml('xl/workbook.xml'), rels = await xml('xl/_rels/workbook.xml.rels'), ss = await xml('xl/sharedStrings.xml');
    if (!book || !rels) throw new Error('That file is not an Excel workbook.');
    const shared = ss ? all(ss, 'si').map(words) : [], to = new Map(all(rels, 'Relationship').map(r => [r.getAttribute('Id'), r.getAttribute('Target')])), out = [];
    for (const s of all(book, 'sheet')) {
      if (/hidden/i.test(s.getAttribute('state') || '')) continue;
      const path = to.get([...s.attributes].find(a => a.localName === 'id' && a.name !== 'id').value) || '';
      const sheet = await xml(path.startsWith('/') ? path.slice(1) : 'xl/' + path); if (!sheet) continue;
      out.push({ name: s.getAttribute('name') || '', rows: all(sheet, 'row').map(row => {
        const cells = [];
        for (const c of all(row, 'c')) {
          const ref = /^[A-Z]+/.exec(c.getAttribute('r') || ''), i = ref ? [...ref[0]].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0) - 1 : cells.length;
          const type = c.getAttribute('t'), v = all(c, 'v')[0], raw = v ? v.textContent : '';
          cells[i] = type === 's' ? shared[raw] : type === 'inlineStr' ? words(c) : type === 'e' ? '' : raw;
        }
        return Array.from(cells, x => x ?? '');
      }) });
    }
    return out;
  }
  function decode(buf) { // Excel saves older CSV files in the Windows alphabet, not UTF-8
    const b = new Uint8Array(buf);
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { return new TextDecoder('windows-1252').decode(buf); }
  }
  async function readFile(file, today) {
    const buf = await file.arrayBuffer(), name = file.name.toLowerCase();
    if (/\.xlsx$|\.xlsm$/.test(name)) return readTables(await xlsx(buf), today);
    if (/\.(csv|tsv)$/.test(name)) return readTables([{ name: '', rows: csv(decode(buf)) }], today);
    if (/\.txt$/.test(name)) return fromText(decode(buf), today);
    throw new Error(/\.xls$/.test(name) ? 'This is an old Excel file. In Excel choose Save As, pick .xlsx, then upload that one.' : 'Use an Excel (.xlsx), .csv or .txt file. From Word or a PDF, copy the text and paste it in the box.');
  }

  const api = { statusOf, heading, dateOf, csv, fromText, readTables, alike, ownId, addRows, readFile };
  if (typeof module !== 'undefined') module.exports = api; else root.List = api;
})(typeof window !== 'undefined' ? window : globalThis);
