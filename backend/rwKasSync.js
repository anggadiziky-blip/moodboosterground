const { parseInvoiceMirror, saveInvoiceMirror } = require('./rwMirror');
const { createGoogleClient, loadCredentials } = require('./googleClient');

function migrateKasSync(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS rw_kas_sync_status (
    id INTEGER PRIMARY KEY CHECK(id = 1), last_success TEXT, last_error TEXT,
    invoices INTEGER, lines INTEGER, unknown_lines INTEGER)`);
}
async function syncKas(db, env = process.env, clientFactory = createGoogleClient) {
  const id = String(env.FINANCE_SHEET_ID || '').trim();
  const file = String(env.GOOGLE_SERVICE_ACCOUNT_FILE || '').trim();
  if (!id || !file) throw Error('FINANCE_SHEET_ID dan GOOGLE_SERVICE_ACCOUNT_FILE perlu diatur');
  const client = clientFactory({ credentials: loadCredentials(file) });
  const [invoice, detail] = await client.getValues(id, ["'INVOICE'!A:AZ", "'INVOICE DETAIL'!A:AZ"]);
  const parsed = parseInvoiceMirror({ invoice, detail });
  if (!parsed.invoices.length || !parsed.lines.length) throw Error('Sheet kosong, data lama dipertahankan');
  const unknown = parsed.lines.filter(x => x.payment_source === 'unknown').length;
  const result = saveInvoiceMirror(db, parsed);
  db.prepare(`INSERT INTO rw_kas_sync_status(id,last_success,last_error,invoices,lines,unknown_lines)
    VALUES (1,datetime('now'),NULL,?,?,?) ON CONFLICT(id) DO UPDATE SET last_success=excluded.last_success,
    last_error=NULL,invoices=excluded.invoices,lines=excluded.lines,unknown_lines=excluded.unknown_lines`)
    .run(result.invoices, result.lines, unknown);
  return { ...result, unknown_lines: unknown, warnings: parsed.warnings.length };
}
let running = false;
async function runKasSync(db) {
  if (running) throw Error('Sinkronisasi sedang berjalan');
  running = true;
  try { return await syncKas(db); }
  catch (e) {
    db.prepare(`INSERT INTO rw_kas_sync_status(id,last_error) VALUES (1,?)
      ON CONFLICT(id) DO UPDATE SET last_error=excluded.last_error`).run(String(e.message).slice(0, 300));
    throw e;
  } finally { running = false; }
}
function startKasSync(db, env = process.env) {
  if (!env.FINANCE_SHEET_ID || !env.GOOGLE_SERVICE_ACCOUNT_FILE) return () => {};
  const minutes = Math.max(1, Number(env.FINANCE_SYNC_INTERVAL_MIN) || 10);
  const tick = () => runKasSync(db).catch(() => {});
  const first = setTimeout(tick, 30000);
  const timer = setInterval(tick, minutes * 60000);
  first.unref(); timer.unref();
  return () => { clearTimeout(first); clearInterval(timer); };
}
module.exports = { migrateKasSync, syncKas, runKasSync, startKasSync };
