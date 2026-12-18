const { test } = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const mirror = require('./rwMirror');
const kas = require('./rwKas');
const sync = require('./rwKasSync');

test('mirror and cash report preserve explicit payment sources', () => {
  const db = new Database(':memory:');
  mirror.migrateRwMirror(db); kas.migrateRwKas(db); sync.migrateKasSync(db);
  const invoice = [['No Invoice','Tanggal','Supplier','Deskripsi','Nominal'],
    ['INV-010126-001','15/12/2026','Example','Purchase',200],
    ['INV-020126-001','16/12/2026','Example','Purchase',100],
    ['INV-030126-001','17/12/2026','Example','Purchase',300]];
  const detail = [['No Invoice','Tanggal','Supplier','NAMA ITEM','AKUN','Kas & Bank','Total'],
    ['INV-010126-001','15/12/2026','Example','Item','1.130-Persediaan','1.110-Kas',200],
    ['INV-020126-001','16/12/2026','Example','Item','1.130-Persediaan','',100],
    ['INV-030126-001','17/12/2026','Example','Item','1.130-Persediaan','1.121-BANK',300]];
  mirror.saveInvoiceMirror(db, mirror.parseInvoiceMirror({ invoice, detail }));
  db.prepare('INSERT INTO rw_kas_reports(start_date, notes_from, opening, topup, include_refs) VALUES (?,?,?,?,?)')
    .run('2026-12-15','2026-12-15',1000,500,'INV-020126-001 INV-030126-001');
  const result = kas.buildAll(db)[0];
  assert.deepEqual(result.rows.map(x => x.invoice_no), ['INV-010126-001','INV-020126-001']);
  assert.equal(result.summary.total, 1200);
  db.close();
});
