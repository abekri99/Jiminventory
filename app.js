// Items copied from the paper sheet: name|unit|qty parts|expiry|unit price|note
const sheet = `Alfacalcidol 0.25mcg|strip|10|2028-04|0|
Piperacillin & Tazobactam inj 4.5g|vial|4,6|2028-08|0|
Magnesium sulphate inj 50%|amp|10|2027-11|0|
Epotin inj|vial|16|2027-05|12|
Caspofungin acetate 50mg inj|vial|3|2027-05|0|
Suxamethonium chloride inj 100mg/2ml|amp|4|2027-02|0|
Mixtard|vial|7|2028-10|0|
Biosulin (N)|vial|3|2027-09|0|
Biosulin (R) / Hepatitis B immunoglobulin inj|vial|2|2029-05|0|
Amphotericin B inj|vial|7,1|2028-02|0|
Anti-D immunoglobulin inj|vial|2|2028-08|0|
Actrapid inj|vial|3|2027-02|0|
Vincristine sulphate inj 1mg|vial|6|2027-06|0|
Hepatitis B vaccine|vial|5|2027-11|0|
Ifosfamide inj|vial|4|2028-02|0|
Acetylcysteine inj|amp|3|2028-11|1000|
Olanzapine tablet 5mg|strip|10||0|
Sodium valproate 200mg|strip|6,20|2027-11|0|
Electrodes|pcs|38,51|2027-03|0|
Ketamine hydrochloride inj|vial|2|2027-06|0|
Cabergoline 0.5mg|strip|2,1|2027-12|0|
Testosterone enanthate|amp|3|2031-02|0|
Amikacin sulphate inj 500mg/2ml|vial|11,3|2028-01|0|
Baclofen 10mg|strip|4,3|2027-05|0|
L-Asparaginase 1000 IU inj|vial|1|2027-01|0|
Sodium chloride 3% inj (NS)|bag|3,4|2028-07|0|
Vaseline gauze 10cm x 10cm|pcs|3|2027-02|0|
Peglec|pcs|5|2028-12|0|
Aciclovir eye ointment|tube|7|2027-05|0|
Pregabalin 75mg|strip|37|2027-10|0|`;
const randomPrice = () => (Math.floor(Math.random() * 91) + 10) * 10;
const seed = () => ({
  items: sheet.split('\n').map((r, i) => {
    const [name, unit, q, exp, , note] = r.split('|');
    return { id: i + 1, name, unit, parts: q.split(',').map(Number), exp, price: randomPrice(), low: 3, note };
  }),
  trades: [], log: [], nextId: 31
});

const need = (ok, msg) => { if (!ok) throw new Error(msg); };
const log = (name, text) => db.log.push({ at: new Date().toISOString(), name, text });
const find = id => { const i = db.items.find(x => x.id === +id); need(i, 'Medicine not found'); return i; };
const whole = n => Number.isInteger(+n) && +n >= 0;

const actions = {
  clearMarks(d) {
    const list = d.id ? [find(d.id)] : db.items;
    list.filter(i => i.parts.length > 1).forEach(i => {
      log(i.name, `Cleared + and - marks (${i.parts.join(' ')}), total stays ${total(i)}`);
      i.parts = [total(i)];
    });
  },
  saveItem(d) {
    need(d.name?.trim(), 'Enter the medicine name');
    need(whole(d.total), 'Quantity must be a whole number, 0 or more');
    need(+d.price >= 0 && whole(d.low), 'Price and low limit cannot be negative');
    const v = { name: d.name.trim(), unit: d.unit, exp: d.exp, price: +d.price, low: +d.low, note: d.note };
    if (!d.id) {
      db.items.push({ id: db.nextId++, ...v, parts: [+d.total] });
      return log(v.name, `Added new medicine, quantity ${d.total}`);
    }
    const i = find(d.id), old = total(i), diff = +d.total - old;
    const changes = Object.keys(v).filter(k => String(i[k]) !== String(v[k])).map(k => `${k}: "${i[k]}" → "${v[k]}"`);
    if (diff) { i.parts.push(diff); changes.push(`quantity ${diff > 0 ? '+' : ''}${diff}, total ${old} → ${d.total}`); }
    Object.assign(i, v);
    if (changes.length) log(i.name, 'Edited ' + changes.join('; '));
  },
  deleteItem(d) {
    const i = find(d.id);
    db.items = db.items.filter(x => x !== i);
    log(i.name, `Deleted (quantity was ${total(i)})`);
  },
  trade(d) {
    const i = find(d.itemId), qty = +d.qty, price = +d.price, buy = d.kind === 'buy', old = total(i);
    need(Number.isInteger(qty) && qty > 0, 'Quantity must be 1 or more');
    need(d.price !== '' && price >= 0, 'Enter the price per unit');
    need(d.party?.trim(), buy ? 'Enter the supplier' : 'Enter the customer');
    need(buy || d.seller?.trim(), 'Enter who sold it');
    need(buy || qty <= old, `Only ${old} in stock`);
    // Keep the earliest expiry while old stock remains
    if (buy && d.exp && (!old || !i.exp || d.exp < i.exp)) i.exp = d.exp;
    // Weighted average cost: only purchases change the unit price
    const prevPrice = i.price || 0;
    if (buy) i.price = old && prevPrice ? Math.round((old * prevPrice + qty * price) / (old + qty) * 100) / 100 : price;
    i.parts.push(buy ? qty : -qty);
    db.trades.push({ id: db.nextId++, kind: buy ? 'buy' : 'sell', itemId: i.id, name: i.name, qty, price, total: qty * price,
      party: d.party.trim(), seller: d.seller?.trim() || '', date: d.date, exp: d.exp || '', ...(buy ? { prevPrice } : { cost: prevPrice }) });
    log(i.name, `${buy ? 'Bought from' : 'Sold to'} ${d.party}${buy ? '' : ' by ' + d.seller}: ${buy ? '+' : '-'}${qty} at ${price}, total ${old} → ${total(i)}${i.price !== prevPrice ? `, unit price ${prevPrice} → ${i.price}` : ''}`);
  },
  editTrade(d) {
    const t = db.trades.find(x => x.id === +d.id); need(t, 'Record not found');
    const i = find(t.itemId), buy = t.kind === 'buy', qty = +d.qty, price = +d.price, have = total(i);
    need(Number.isInteger(qty) && qty > 0, 'Quantity must be 1 or more');
    need(d.price !== '' && price >= 0, 'Enter the price per unit');
    need(d.party?.trim(), buy ? 'Enter the supplier' : 'Enter the customer');
    need(buy || d.seller?.trim(), 'Enter who sold it');
    const change = buy ? qty - t.qty : t.qty - qty, left = have + change, before = i.price;
    need(left >= 0, buy ? 'Cannot reduce: that stock was already sold' : `Only ${have + t.qty} available`);
    // Keep the average price in step (older records never changed it)
    let value = null;
    if (buy && t.prevPrice !== undefined) value = have * i.price - t.total + qty * price;
    if (!buy && t.cost) value = have * i.price + change * t.cost;
    if (value !== null && left) i.price = Math.max(0, Math.round(value / left * 100) / 100);
    if (change) i.parts.push(change);
    const was = `${t.qty} at ${t.price}`;
    Object.assign(t, { qty, price, total: qty * price, party: d.party.trim(), seller: d.seller?.trim() || '', date: d.date });
    log(i.name, `Edited ${t.kind} (${t.party}): ${was} → ${qty} at ${price}, stock ${have} → ${left}${i.price !== before ? `, unit price ${before} → ${i.price}` : ''}`);
  },
  undo(d) {
    const t = db.trades.find(x => x.id === +d.id); need(t, 'Record not found');
    const i = find(t.itemId), change = t.kind === 'buy' ? -t.qty : t.qty;
    need(total(i) + change >= 0, 'Cannot undo: that stock was already sold');
    // Take the undone purchase back out of the average (older records have no prevPrice)
    if (t.kind === 'buy' && t.prevPrice !== undefined) {
      const left = total(i) - t.qty;
      i.price = left && t.prevPrice ? Math.max(0, Math.round((total(i) * i.price - t.total) / left * 100) / 100) : t.prevPrice;
    }
    // A returned sale goes back into the average at the cost it left with
    if (t.kind === 'sell' && t.cost) i.price = Math.round((total(i) * i.price + t.qty * t.cost) / (total(i) + t.qty) * 100) / 100;
    i.parts.push(change);
    db.trades = db.trades.filter(x => x !== t);
    log(i.name, `Deleted ${t.kind} of ${t.qty} (${t.party}), total now ${total(i)}`);
  }
};


// Every report figure, for both the panels and the Summary file
function stats() {
  const inDates = t => (!from || t.date >= from) && (!to || t.date <= to);
  const list = k => db.trades.filter(t => t.kind === k && inDates(t));
  const sum = (a, f) => a.reduce((n, x) => n + f(x), 0);
  const sold = list('sell'), sales = sum(sold, t => t.total), purchases = sum(list('buy'), t => t.total);
  let cogs = 0, estimated = 0;
  const top = new Map();
  sold.forEach(t => {
    // Older sales have no saved cost: use the current unit price
    const unit = t.cost || db.items.find(i => i.id === t.itemId)?.price || 0;
    if (!t.cost) estimated++;
    cogs += unit * t.qty;
    const m = top.get(t.itemId) || { name: t.name, qty: 0, sales: 0, profit: 0 };
    m.qty += t.qty; m.sales += t.total; m.profit += t.total - unit * t.qty;
    top.set(t.itemId, m);
  });
  const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + 3);
  const soon = d.toLocaleDateString('en-CA').slice(0, 7);
  const value = i => total(i) * (i.price || 0);
  return { sales, cogs, profit: sales - cogs, margin: sales ? (sales - cogs) / sales * 100 : 0, estimated,
    purchases, cash: sales - purchases, stock: sum(db.items, value),
    expiring: sum(db.items.filter(i => i.exp && i.exp <= soon), value),
    low: db.items.filter(i => total(i) <= i.low).length,
    top: [...top.values()].sort((a, b) => b.sales - a.sales).slice(0, 5) };
}

function panels() {
  const s = stats();
  const line = (label, value, cls = '') => `<div class="line ${cls}"><span>${label}</span><b>${value}</b></div>`;
  const sign = n => n < 0 ? 'minus' : 'plus';
  const panel = (cls, title, note, body) => `<section class="panel ${cls}"><h3>${title}<em>${note}</em></h3>${body}</section>`;
  const period = from || to ? 'selected dates' : 'all dates';
  return `<div class="panels">` +
    panel('profit', 'Sales and profit', period,
      line('Total sales', money(s.sales)) + line('Cost of goods sold', money(s.cogs)) +
      line('Net profit from sales', money(s.profit), 'key ' + sign(s.profit)) + line('Profit margin', s.margin.toFixed(1) + '%') +
      (s.estimated ? `<p>Cost is estimated for ${s.estimated} sale(s).</p>` : '')) +
    panel('purchases', 'Purchases', period,
      line('Total purchases', money(s.purchases), 'key') + line('Cash flow (sales − purchases)', money(s.cash), sign(s.cash))) +
    panel('stock', 'Stock', 'today',
      line('Value of remaining stock', money(s.stock), 'key') + line('Expired and expiring (3 months)', money(s.expiring), s.expiring ? 'minus' : '') +
      line('Low stock medicines', s.low)) +
    panel('top', 'Top sellers', period, s.top.length
      ? '<ol>' + s.top.map(m => `<li><span>${esc(m.name)}<i>${m.qty} sold · profit ${money(m.profit)}</i></span><b>${money(m.sales)}</b></li>`).join('') + '</ol>'
      : '<p>No sales in this period.</p>') +
    `</div>`;
}

// Title and subtitle: merged across the table, centred, with room to breathe
function titleBox(ws, last) {
  [[1, 34, 18], [2, 22, 12]].forEach(([n, height, size]) => {
    ws.mergeCells(`A${n}:${last}${n}`);
    ws.getRow(n).height = height;
    const c = ws.getCell(`A${n}`);
    c.alignment = { horizontal: 'center', vertical: 'middle' };
    c.font = { bold: n === 1, size };
  });
}

// Purchases, sales and summary files. They follow the From and To dates on the Reports tab.
async function report(kind) {
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet(kind);
  const list = k => db.trades.filter(t => t.kind === k && (!from || t.date >= from) && (!to || t.date <= to));
  const sum = k => list(k).reduce((a, t) => a + t.total, 0);
  ws.addRow([`JEMAL ${kind.toUpperCase()}`]);
  ws.addRow([from || to ? `From ${from || 'start'} to ${to || 'today'}` : 'All dates']);
  if (kind === 'Summary') {
    const s = stats();
    ws.addRows([['Total sales', s.sales], ['Cost of goods sold', s.cogs], ['Net profit from sales', s.profit],
      ['Profit margin %', Math.round(s.margin * 10) / 10], ['Total purchases', s.purchases], ['Cash flow', s.cash],
      ['Stock value now', s.stock], ['Expired and expiring value', s.expiring], ['Low stock medicines', s.low]]);
    if (s.estimated) ws.addRow([`Cost estimated for ${s.estimated} sale(s)`]);
    ws.addRows([[], ['Top sellers', 'Sales'], ...s.top.map(m => [m.name, m.sales])]);
    [44, 16].forEach((w, k) => ws.getColumn(k + 1).width = w);
    ws.getColumn(2).numFmt = '#,##0.##';
  } else {
    const buy = kind === 'Purchases', k = buy ? 'buy' : 'sell';
    ws.addRow(['Date', 'Medicine', buy ? 'Supplier' : 'Customer', ...(buy ? [] : ['Sold by']), 'Qty', 'Price', 'Total']);
    list(k).forEach(t => ws.addRow([t.date, t.name, t.party, ...(buy ? [] : [t.seller]), t.qty, t.price, t.total]));
    ws.addRow(['Total', ...Array(buy ? 4 : 5).fill(null), sum(k)]).font = { bold: true };
    (buy ? [12, 44, 22, 8, 11, 13] : [12, 44, 22, 18, 8, 11, 13]).forEach((w, n) => ws.getColumn(n + 1).width = w);
    ws.getRow(3).font = { bold: true };
  }
  titleBox(ws, kind === 'Summary' ? 'B' : kind === 'Purchases' ? 'F' : 'G');
  await saveFile(`jemal-${kind.toLowerCase()}.xlsx`, await wb.xlsx.writeBuffer());
}

async function excel() {
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('Inventory', { pageSetup: { fitToPage: true, fitToHeight: 0, paperSize: 9 } });
  ws.addRows([['JEMAL INVENTORY'], ['Annual inventory'], ['No', 'Medicine', 'Unit', 'Qty', 'Total Qty', 'Exp Date', 'Unit Price', 'Total Price']]);
  db.items.forEach((i, n) => {
    const r = n + 4, qty = i.parts.map((p, k) => k && p > 0 ? '+' + p : p).join(' ');
    ws.addRow([n + 1, i.name, i.unit, qty, total(i), i.exp ? i.exp.slice(5) + '/' + i.exp.slice(2, 4) : '',
      i.price || null, i.price ? { formula: `E${r}*G${r}`, result: total(i) * i.price } : null]);
  });
  [6, 44, 8, 14, 10, 10, 11, 13].forEach((w, k) => ws.getColumn(k + 1).width = w);
  titleBox(ws, 'H');
  ws.eachRow((row, n) => { if (n > 2) row.eachCell({ includeEmpty: true }, c => {
    c.border = { top: { style: 'thin' }, bottom: { style: 'thin' }, left: { style: 'thin' }, right: { style: 'thin' } };
    if (n === 3) c.font = { bold: true };
  }); });
  const stockValue = db.items.reduce((sum, i) => sum + total(i) * (i.price || 0), 0);
  ws.addRow([]);
  [['Total stock value', stockValue]].forEach(([label, value]) => {
    const row = ws.addRow([null, label, null, null, null, null, null, value]);
    ['B', 'H'].forEach(c => row.getCell(c).font = { bold: true });
    row.getCell('H').numFmt = '#,##0.##';
  });
  await saveFile('jemal-inventory.xlsx', await wb.xlsx.writeBuffer());
}

let db, tab = 'Inventory', query = '', sort = 'no', from = '', to = '', submit;
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const total = i => i.parts.reduce((a, b) => a + b, 0);
const money = n => n.toLocaleString(undefined, { maximumFractionDigits: 2 });
const today = () => new Date().toLocaleDateString('en-CA');
const month = d => d ? d.slice(5) + '/' + d.slice(2, 4) : '';

const KEY = 'hayat-db';
function send(data) {
  const before = JSON.stringify(db);
  try { actions[data.type](data); localStorage.setItem(KEY, JSON.stringify(db)); }
  catch (e) { db = JSON.parse(before); return Promise.reject(e); }
  render(); return Promise.resolve();
}
async function saveFile(filename, data) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data])); a.download = filename; a.click();
}
const field = (label, name, value = '', type = 'text', extra = '') =>
  `<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
function open(title, html, onSave) {
  $('#form h2').textContent = title; $('#fields').innerHTML = html; $('#error').textContent = '';
  submit = onSave; $('dialog').showModal();
}
$('#form').onsubmit = async e => {
  e.preventDefault();
  try { await submit(Object.fromEntries(new FormData(e.target))); $('dialog').close(); }
  catch (err) { $('#error').textContent = err.message; }
};
$('#cancel').onclick = () => $('dialog').close();

function editItem(id) {
  const i = db.items.find(x => x.id === id) || { name: '', unit: 'vial', parts: [], price: 0, low: 3 };
  open(id ? 'Edit medicine' : 'Add medicine',
    field('Medicine', 'name', i.name, 'text', 'required') + field('Unit', 'unit', i.unit) +
    field('Total quantity', 'total', total(i), 'number', 'min="0" required') +
    field('Expiry month', 'exp', i.exp, 'month') +
    field('Unit price', 'price', i.price, 'number', 'min="0" step="any"') +
    field('Low stock limit', 'low', i.low, 'number', 'min="0"') + field('Note', 'note', i.note),
    d => send({ ...d, type: 'saveItem', id }));
}
function trade(kind, id) {
  const buy = kind === 'buy';
  const options = db.items.map(i => `<option value="${i.id}" ${i.id === id ? 'selected' : ''}>${esc(i.name)} (${total(i)} in stock)</option>`).join('');
  open(buy ? 'Buy medicine' : 'Sell medicine',
    `<label>Medicine<select name="itemId">${options}</select></label>` +
    (buy ? field('Bought from (supplier)', 'party', '', 'text', 'required')
      : field('Sold by', 'seller', '', 'text', 'required') + field('Sold to (customer)', 'party', '', 'text', 'required')) +
    field('Quantity', 'qty', '', 'number', 'min="1" required') +
    field('Price per unit', 'price', '', 'number', 'min="0" step="any" required') +
    (buy ? field('Expiry month of this batch', 'exp', '', 'month') : '') +
    field('Date', 'date', today(), 'date', 'required'),
    d => send({ ...d, type: 'trade', kind }));
}
function editTrade(id) {
  const t = db.trades.find(x => x.id === id), buy = t.kind === 'buy';
  open(`Edit ${buy ? 'purchase' : 'sale'}: ${t.name}`,
    (buy ? field('Bought from (supplier)', 'party', t.party, 'text', 'required')
      : field('Sold by', 'seller', t.seller, 'text', 'required') + field('Sold to (customer)', 'party', t.party, 'text', 'required')) +
    field('Quantity', 'qty', t.qty, 'number', 'min="1" required') +
    field('Price per unit', 'price', t.price, 'number', 'min="0" step="any" required') +
    field('Date', 'date', t.date, 'date', 'required'),
    d => send({ ...d, type: 'editTrade', id }));
}
function act(type, id, question) { open(question, '', () => send({ type, id })); }
const mark = p => `<span class="${p > 0 ? 'plus' : 'minus'}">${p > 0 ? '+' : ''}${p}</span>`;
const head = cols => '<tr>' + cols.map(c => `<th>${c}</th>`).join('') + '</tr>';
function rows() {
  const match = x => x.name.toLowerCase().includes(query.toLowerCase());
  if (tab === 'Inventory') {
    const now = today().slice(0, 7), d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + 3);
    const soon = d.toLocaleDateString('en-CA').slice(0, 7);
    const list = db.items.map((i, n) => ({ ...i, no: n + 1 })).filter(match);
    const updated = new Map();
    db.log.forEach(l => {
      if (!updated.has(l.name) || l.at > updated.get(l.name)) updated.set(l.name, l.at);
    });
    if (sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
    if (sort === 'qty') list.sort((a, b) => total(a) - total(b));
    if (sort === 'exp') list.sort((a, b) => (a.exp || '9999').localeCompare(b.exp || '9999'));
    if (sort === 'updated') list.sort((a, b) =>
      (updated.get(b.name) || '').localeCompare(updated.get(a.name) || '') || a.no - b.no);
    return head(['No', 'Medicine', 'Unit', 'Qty', 'Total Qty', 'Exp Date', 'Unit Price', 'Total Price', 'Actions']) + list.map(i =>
      `<tr class="${!i.exp ? '' : i.exp < now ? 'expired' : i.exp <= soon ? 'soon' : ''}"><td>${i.no}</td><td>${esc(i.name)}<small>${esc(i.note)}</small></td><td>${esc(i.unit)}</td>
      <td class="num">${i.parts.map((p, k) => k ? mark(p) : p).join(' ')}</td><td class="num ${total(i) <= i.low ? 'low' : ''}">${total(i)}</td>
      <td>${month(i.exp)}</td><td>${i.price ? money(i.price) : ''}</td><td>${i.price ? money(i.price * total(i)) : ''}</td>
      <td><details class="menu"><summary aria-label="Actions">☰</summary><div class="drop">
      <button class="buy" onclick="trade('buy',${i.id})">Buy</button> <button class="sell" onclick="trade('sell',${i.id})">Sell</button>
      <button class="plain wide" onclick="act('clearMarks',${i.id},'Clear the + and - for this medicine?')">Clear + and -</button> <button class="plain" aria-label="Edit" title="Edit" onclick="editItem(${i.id})">✏️</button> <button class="plain" aria-label="Delete" title="Delete" onclick="act('deleteItem',${i.id},'Delete this medicine?')">🗑️</button></div></details></td></tr>`).join('');
  }
  if (tab === 'History') return head(['Date and time', 'Medicine', 'Change']) + db.log.filter(match).reverse()
    .map(l => `<tr><td>${new Date(l.at).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' })}</td><td>${esc(l.name)}</td><td>${esc(l.text).replace(/(^|\s)([+-]\d+)/g, (m, gap, n) => gap + mark(+n))}</td></tr>`).join('');
  const list = db.trades.filter(t => tab === 'Reports' ? (!from || t.date >= from) && (!to || t.date <= to) : t.kind === tab.toLowerCase() && match(t)).reverse();
  return head(['Date', 'Type', 'Medicine', 'Supplier / Customer', 'Sold by', 'Qty', 'Price', 'Total', '']) + list.map(t =>
    `<tr><td>${esc(t.date.split('-').reverse().join('/').replace(/\/20(\d\d)$/, '/$1'))}</td><td class="${t.kind === 'buy' ? 'plus' : 'minus'}">${t.kind}</td><td>${esc(t.name)}</td><td>${esc(t.party)}</td><td>${esc(t.seller)}</td><td>${mark(t.kind === 'buy' ? t.qty : -t.qty)}</td><td>${money(t.price)}</td><td>${money(t.total)}</td>
    <td><details class="menu"><summary aria-label="Actions">☰</summary><div class="drop">
    <button class="plain" aria-label="Edit" onclick="editTrade(${t.id})">✏️ Edit</button> <button class="plain" aria-label="Delete" onclick="act('undo',${t.id},'Delete this record and reverse its stock?')">🗑️ Delete</button></div></details></td></tr>`).join('');
}
function tools() {
  if (tab === 'Reports') {
    const date = (label, name, value) => `<label class="date">${label}<input type="date" value="${value}" onchange="${name}=this.value;render()"></label>`;
    return date('From', 'from', from) + date('To', 'to', to) + panels();
  }
  const add = { Inventory: `<button onclick="editItem()">Add medicine</button>`, Buy: `<button class="buy" onclick="trade('buy')">New purchase</button>`, Sell: `<button class="sell" onclick="trade('sell')">New sale</button>` }[tab] || '';
  const order = tab === 'Inventory' ? `<select onchange="sort=this.value;render()">${[['no', 'Sheet order'], ['name', 'By name'], ['qty', 'Lowest quantity'], ['exp', 'Earliest expiry'], ['updated', 'Recently updated']]
    .map(([v, l]) => `<option value="${v}" ${v === sort ? 'selected' : ''}>${l}</option>`).join('')}</select>` : '';
  return `${add}<input type="search" placeholder="Search medicine" value="${esc(query)}" oninput="query=this.value;$('#table').innerHTML=rows()">${order}`;
}
function render() {
  $('nav').innerHTML = ['Inventory', 'Buy', 'Sell', 'History', 'Reports'].map(t =>
    `<button class="${t === tab ? 'on' : ''}" onclick="tab='${t}';query='';render()">${t}</button>`).join('');
  $('#tools').innerHTML = tools(); $('#table').className = tab.toLowerCase(); $('#table').innerHTML = rows();
}
$('#excel').onclick = () => open('Export to Excel',
  `<div class="choices">${[['Inventory', '📦', 'Stock list with prices'], ['Purchases', '🛒', 'What you bought, from whom'],
    ['Sales', '💵', 'What you sold, and to whom'], ['Summary', '📊', 'Profit, stock and top sellers']]
    .map(([k, icon, text], n) => `<label class="choice"><input type="radio" name="kind" value="${k}" ${n ? '' : 'checked'}><span>${icon}</span><div><b>${k}</b><i>${text}</i></div></label>`).join('')}</div>`,
  d => d.kind === 'Inventory' ? excel() : report(d.kind));
$('#backup').onclick = () => saveFile('jemal-inventory-backup.json', JSON.stringify(db)).catch(() => {});
$('#restore').onchange = async e => {
  const text = await e.target.files[0].text(); e.target.value = '';
  open('Replace all data with this backup?', '', async () => {
    const d = JSON.parse(text);
    if (!Array.isArray(d.items) || !Array.isArray(d.trades) || !Array.isArray(d.log)) throw new Error('This is not a Jemal inventory backup file');
    localStorage.setItem(KEY, text); db = d; render();
  });
};
try { db = JSON.parse(localStorage.getItem(KEY)); } catch {}
db ||= seed();
render();

// Show the open menu on top of the table, next to its burger button
const closeMenus = keep => document.querySelectorAll('.menu[open]').forEach(m => { if (m !== keep) m.open = false; });
document.addEventListener('toggle', e => {
  const m = e.target;
  if (!m.matches('.menu') || !m.open) return;
  closeMenus(m);
  const at = m.querySelector('summary').getBoundingClientRect(), drop = m.querySelector('.drop');
  const below = at.bottom + drop.offsetHeight <= innerHeight;
  drop.style.top = Math.max(4, below ? at.bottom : at.top - drop.offsetHeight) + 'px';
  drop.style.left = Math.max(4, Math.min(at.right - drop.offsetWidth, innerWidth - drop.offsetWidth - 4)) + 'px';
}, true);
document.addEventListener('click', e => closeMenus(e.target.closest('button') ? null : e.target.closest('.menu')));
document.addEventListener('scroll', () => closeMenus(), true);

// Label each cell with its column name, for the card layout on phones
new MutationObserver(() => {
  const names = [...document.querySelectorAll('#table th')].map(th => th.textContent);
  document.querySelectorAll('#table tr').forEach(tr => [...tr.cells].forEach((td, i) => {
    if (td.tagName === 'TD') td.dataset.label = names[i];
  }));
}).observe($('#table'), { childList: true, subtree: true });
render();

// Remove the "Check ..." reminders, including ones already saved on this phone
db.items.forEach(i => { if (/^Check\b/.test(i.note || '')) i.note = ''; });
render();
