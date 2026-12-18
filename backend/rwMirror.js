// Full-history, read-only mirror of the Finance sheet's INVOICE / INVOICE DETAIL tabs.
// It feeds the rasaworks-style Finance dashboard and Kas Kecil reports. Unlike the P&L ledger sync
// (which only keeps rows from its 29 Nov window), the mirror keeps every date and is replaced as a
// whole on each sync. Nothing here ever writes to the sheet.
const { parseIndoNumber, parseFlexibleDate, findCol } = require('./financeParse');

const text = (v) => (v === undefined || v === null ? '' : String(v).trim());
const amountOf = (v) => (typeof v === 'number' ? v : parseIndoNumber(v));

function migrateRwMirror(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS rw_invoices (
      invoice_no TEXT PRIMARY KEY, tx_date TEXT, supplier TEXT, description TEXT,
      nominal REAL, detail_total REAL, selisih REAL, drive_file_id TEXT);
    CREATE TABLE IF NOT EXISTS rw_invoice_lines (
      id INTEGER PRIMARY KEY, invoice_no TEXT, line_no INTEGER, tx_date TEXT, supplier TEXT, item TEXT,
      akun TEXT, category TEXT, kas_bank TEXT, payment_source TEXT, qty REAL, unit_price REAL, total REAL);
    CREATE INDEX IF NOT EXISTS idx_rw_lines_date ON rw_invoice_lines(tx_date);
    CREATE INDEX IF NOT EXISTS idx_rw_lines_inv ON rw_invoice_lines(invoice_no);
  `);
  // Kas Kecil reports sum the signed amount (a refund lowers the report); the dashboard uses abs(total).
  const cols = db.prepare('PRAGMA table_info(rw_invoice_lines)').all().map(c => c.name);
  if (!cols.includes('signed_total')) db.exec('ALTER TABLE rw_invoice_lines ADD COLUMN signed_total REAL');
}

// "1.130-Persediaan" → "Persediaan"; the account text without its leading code.
function categoryOf(akun) {
  const s = text(akun).replace(/^\s*[\d.]+\s*-\s*/, '').trim();
  return s || 'Lainnya';
}

// Same rule as the ledger sync: the header row is the first row with a "No Invoice" cell.
function headerAndData(values, tabName) {
  const idx = (values || []).findIndex(r => (r || []).some(c => text(c).replace(/\s+/g, ' ').toLowerCase() === 'no invoice'));
  if (idx === -1) throw new Error(`Tab ${tabName}: baris judul kolom "No Invoice" tidak ditemukan`);
  return [values[idx].map(text), values.slice(idx + 1)];
}
function cols(headers, tabName, wanted) {
  const out = {};
  for (const [key, label, candidates] of wanted) {
    out[key] = findCol(headers, candidates);
    if (out[key] === -1 && label) throw new Error(`Tab ${tabName}: kolom "${label}" tidak ditemukan`);
  }
  return out;
}

function parseInvoiceMirror({ invoice, detail }) {
  const { driveFileId, paymentSourceOf } = require('./rwSource');
  const warnings = [];

  const invoices = [];
  if (invoice && invoice.length) {
    const [h, data] = headerAndData(invoice, 'INVOICE');
    const c = cols(h, 'INVOICE', [
      ['inv', 'No Invoice', ['no invoice']], ['date', null, ['tanggal', 'date']], ['supplier', null, ['supplier', 'vendor']],
      ['desc', null, ['deskripsi', 'description']], ['nominal', null, ['nominal']], ['detail', null, ['detail invoice']],
      ['selisih', null, ['cek selisih', 'selisih']], ['ev', null, ['evidence']]
    ]);
    const get = (r, k) => (c[k] >= 0 ? r[c[k]] : '');
    const seen = new Set();
    for (const r of data) {
      const inv = text(get(r, 'inv'));
      if (!inv || seen.has(inv)) continue;
      seen.add(inv);
      const num = (k) => { const n = amountOf(get(r, k)); return Number.isFinite(n) ? n : null; };
      invoices.push({
        invoice_no: inv, tx_date: parseFlexibleDate(text(get(r, 'date'))), supplier: text(get(r, 'supplier')),
        description: text(get(r, 'desc')), nominal: num('nominal'), detail_total: num('detail'), selisih: num('selisih'),
        drive_file_id: c.ev >= 0 ? (driveFileId(r[c.ev]) || driveFileId(r[c.ev + 1])) : null
      });
    }
  }

  const [h, data] = headerAndData(detail, 'INVOICE DETAIL');
  const c = cols(h, 'INVOICE DETAIL', [
    ['inv', 'No Invoice', ['no invoice']], ['date', 'Tanggal', ['tanggal', 'date']], ['total', 'Total', ['total', 'nominal', 'jumlah']],
    ['akun', 'AKUN', ['akun', 'account']], ['source', null, ['kas & bank', 'kas dan bank']], ['supplier', null, ['supplier', 'vendor']],
    ['item', null, ['nama item', 'deskripsi', 'description']], ['qty', null, ['qty']], ['price', null, ['harga satuan']]
  ]);
  const get = (r, k) => (c[k] >= 0 ? r[c[k]] : '');
  const lines = [];
  const lineNo = new Map();
  for (const r of data) {
    const inv = text(get(r, 'inv'));
    const dateRaw = text(get(r, 'date'));
    const item = text(get(r, 'item'));
    const supplier = text(get(r, 'supplier'));
    if (!inv && !dateRaw && !item && !supplier) continue;
    const n = (lineNo.get(inv) || 0) + 1;
    lineNo.set(inv, n);
    // Rasaworks counts a negative line (diskon, refund) by its size, as spending. We match it
    // exactly (Sep 2026: Beban Administrasi dan Umum Rp 952.765 includes the −23.765 and −90.000 rows).
    const signed_total = amountOf(get(r, 'total'));
    const total = Math.abs(signed_total);
    if (!Number.isFinite(total) || total === 0) continue;
    const tx_date = parseFlexibleDate(dateRaw);
    if (!tx_date) { warnings.push(`${inv || 'Baris tanpa No Invoice'}: tanggal "${dateRaw}" tidak dikenali, dilewati`); continue; }
    const akun = text(get(r, 'akun'));
    const kas_bank = text(get(r, 'source'));
    const qty = amountOf(get(r, 'qty'));
    const price = amountOf(get(r, 'price'));
    lines.push({
      invoice_no: inv, line_no: n, tx_date, supplier, item, akun, category: categoryOf(akun), kas_bank,
      payment_source: paymentSourceOf(kas_bank), qty: Number.isFinite(qty) ? qty : null,
      unit_price: Number.isFinite(price) ? price : null, total, signed_total
    });
  }
  return { invoices, lines, warnings };
}

function saveInvoiceMirror(db, parsed) {
  const insInv = db.prepare(`INSERT OR REPLACE INTO rw_invoices (invoice_no, tx_date, supplier, description, nominal, detail_total, selisih, drive_file_id)
    VALUES (@invoice_no, @tx_date, @supplier, @description, @nominal, @detail_total, @selisih, @drive_file_id)`);
  const insLine = db.prepare(`INSERT INTO rw_invoice_lines (invoice_no, line_no, tx_date, supplier, item, akun, category, kas_bank, payment_source, qty, unit_price, total, signed_total)
    VALUES (@invoice_no, @line_no, @tx_date, @supplier, @item, @akun, @category, @kas_bank, @payment_source, @qty, @unit_price, @total, @signed_total)`);
  db.transaction(() => {
    db.prepare('DELETE FROM rw_invoices').run();
    db.prepare('DELETE FROM rw_invoice_lines').run();
    for (const i of parsed.invoices) insInv.run(i);
    for (const l of parsed.lines) insLine.run(l);
  })();
  return { invoices: parsed.invoices.length, lines: parsed.lines.length };
}

module.exports = { migrateRwMirror, categoryOf, parseInvoiceMirror, saveInvoiceMirror };
