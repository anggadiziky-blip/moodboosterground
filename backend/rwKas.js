// Rasaworks-style Kas Kecil (petty cash) reports, one per topup.
// A locked report is a frozen snapshot (rw_kas_rows + its totals); history was copied from
// rasaworks by reading it (Angga, 7 Des: "D. Setuju"). Unlocked reports are computed from the
// INVOICE mirror (rw_invoices / rw_invoice_lines) with the rasaworks rules described in
// docs/superpowers/plans/2026-12-07-finance-rasaworks-phase2-kas-kecil.md. Nothing here writes to
// a sheet or to rasaworks.

function migrateRwKas(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS rw_kas_reports (
      id INTEGER PRIMARY KEY, rw_id INTEGER UNIQUE, source TEXT NOT NULL DEFAULT 'web',
      start_date TEXT NOT NULL, topup REAL NOT NULL DEFAULT 0, opening REAL, start_after TEXT,
      notes TEXT, notes_from TEXT, exclude_refs TEXT, include_refs TEXT,
      locked INTEGER NOT NULL DEFAULT 0, locked_at TEXT, tab_name TEXT, written TEXT,
      period_from TEXT, period_to TEXT, jumlah REAL, sisa REAL, pindah REAL, total REAL, notices TEXT,
      created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS rw_kas_rows (
      id INTEGER PRIMARY KEY, report_id INTEGER NOT NULL, no INTEGER NOT NULL, invoice_no TEXT,
      nota_ref INTEGER, paid_date TEXT, tx_date TEXT, description TEXT, drive_file_id TEXT, amount REAL NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_rw_kas_rows_report ON rw_kas_rows(report_id);
    CREATE INDEX IF NOT EXISTS idx_rw_kas_rows_inv ON rw_kas_rows(invoice_no);
  `);
  // Rasaworks' "Tidak dimasukkan karena dibayar lewat bank" line, kept verbatim for copied reports.
  const cols = db.prepare('PRAGMA table_info(rw_kas_reports)').all().map(c => c.name);
  if (!cols.includes('bank_note')) db.exec('ALTER TABLE rw_kas_reports ADD COLUMN bank_note TEXT');
}

const pad = (n) => String(n).padStart(2, '0');
function addDays(ymd, n) {
  const d = new Date(ymd + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
// INV-DDMMYY-NNN carries the full nota date.
function dateFromInvoice(inv) {
  const m = /^INV-(\d\d)(\d\d)(\d\d)-/.exec(inv || '');
  return m ? `20${m[3]}-${m[2]}-${m[1]}` : null;
}
// "dd/mm" → YYYY-MM-DD in the year that keeps it no more than a month after ref.
function dayMonth(dm, ref) {
  const m = /^(\d\d)\/(\d\d)$/.exec(dm || '');
  if (!m) return null;
  let y = Number(ref.slice(0, 4));
  if (`${y}-${m[2]}-${m[1]}` > addDays(ref, 31)) y -= 1;
  return `${y}-${m[2]}-${m[1]}`;
}
// "07/12 02:11" (when rasaworks wrote the tab) → "YYYY-MM-DD HH:MM".
function lockedAt(written, ref) {
  const m = /^(\d\d)\/(\d\d) (\d\d:\d\d)$/.exec(written || '');
  return m ? `${dayMonth(`${m[1]}/${m[2]}`, ref)} ${m[3]}` : null;
}

// One-time copy of rasaworks history; idempotent on rasaworks' own report id.
function importKasCopy(db, reports) {
  const findReport = db.prepare('SELECT id FROM rw_kas_reports WHERE rw_id = ?');
  const cols = `start_date = @start_date, topup = @topup, opening = @opening, start_after = @start_after, notes = @notes,
    notes_from = @notes_from, exclude_refs = @exclude_refs, include_refs = @include_refs, locked = 1, locked_at = @locked_at,
    tab_name = @tab_name, written = @written, period_from = @period_from, period_to = @period_to, jumlah = @jumlah,
    sisa = @sisa, pindah = @pindah, total = @total, notices = @notices, bank_note = @bank_note, source = 'rasaworks', updated_at = datetime('now')`;
  const ins = db.prepare(`INSERT INTO rw_kas_reports (rw_id, start_date) VALUES (@rw_id, @start_date)`);
  const upd = db.prepare(`UPDATE rw_kas_reports SET ${cols} WHERE id = @id`);
  const delRows = db.prepare('DELETE FROM rw_kas_rows WHERE report_id = ?');
  const insRow = db.prepare(`INSERT INTO rw_kas_rows (report_id, no, invoice_no, nota_ref, paid_date, tx_date, description, drive_file_id, amount)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  let rowCount = 0;
  db.transaction(() => {
    for (const r of reports) {
      const [from, to] = r.periode;
      const rec = {
        rw_id: r.id, start_date: r.start_date, topup: Number(r.topup) || 0, opening: r.opening ?? null,
        start_after: r.start_after || null, notes: r.notes || null, notes_from: r.notes_from || null,
        exclude_refs: r.exclude_refs || null, include_refs: r.include_refs || null,
        locked_at: lockedAt(r.written, to), tab_name: r.tab || null, written: r.written || null,
        period_from: from, period_to: to, jumlah: r.jumlah, sisa: r.sisa, pindah: r.pindah, total: r.total,
        notices: JSON.stringify(r.notices || []), bank_note: r.bank_note ?? null
      };
      const existing = findReport.get(r.id);
      const id = existing ? existing.id : ins.run(rec).lastInsertRowid;
      upd.run({ ...rec, id });
      delRows.run(id);
      r.rows.forEach((row, i) => {
        insRow.run(id, i + 1, row.inv || null, row.nota_id ?? null, row.paid ? dayMonth(row.paid, to) : null,
          dateFromInvoice(row.inv) || dayMonth(row.date, to), row.desc || null, row.drive || null, row.amount);
      });
      rowCount += r.rows.length;
    }
  })();
  return { reports: reports.length, rows: rowCount };
}

// ---- computation -------------------------------------------------------------------------------

class KasError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
const LOW_CASH = 100000; // spec §11.3 (rasaworks' own threshold not known yet)
const validYmd = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s + 'T00:00:00Z'));
const dm = (ymd) => (ymd ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}` : '');
const round2 = (n) => Math.round(n * 100) / 100;
const refsOf = (text) => new Set(String(text || '').split(/[\s,]+/).map(s => s.trim()).filter(Boolean));
const daysApart = (a, b) => Math.abs(new Date(a + 'T00:00:00Z') - new Date(b + 'T00:00:00Z')) / 86400000;

// Rupiah the way rasaworks prints it: 1.000.000 / 27.611,20 / -84.768.
function idr(n) {
  const v = round2(Number(n) || 0);
  const neg = v < 0;
  const [int, frac] = Math.abs(v).toFixed(2).split('.');
  const body = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (frac === '00' ? '' : ',' + frac);
  return (neg ? '-' : '') + body;
}
function parseMoney(v, label) {
  if (v === undefined || v === null || v === '') return 0;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/\s|Rp/gi, '').replace(/\./g, '').replace(',', '.'));
  if (!Number.isFinite(n)) throw new KasError(`${label} harus berupa angka`);
  return n;
}

function keterangan(row) {
  return `${dm(row.tx_date)} ${row.description || ''}`.trim() + (row.paid_date ? ` (dibayar ${dm(row.paid_date)})` : '');
}
const supplierOf = (row) => row.supplier || String(row.description || '').replace(/ - [^-]*$/, '');

// Every report with its rows, period and balance, oldest first. Locked reports are frozen
// snapshots; unlocked ones are recomputed from the mirror, claiming notas in report order.
function buildAll(db) {
  const reps = db.prepare('SELECT * FROM rw_kas_reports ORDER BY start_date, id').all();
  const invoices = new Map(db.prepare('SELECT * FROM rw_invoices').all().map(i => [i.invoice_no, i]));
  const snapRows = db.prepare('SELECT * FROM rw_kas_rows WHERE report_id = ? ORDER BY no');
  const used = new Set();
  const settled = new Set();
  for (const r of reps) {
    if (!r.locked) continue;
    snapRows.all(r.id).forEach(x => x.invoice_no && used.add(x.invoice_no));
    refsOf(r.exclude_refs).forEach(x => settled.add(x));
  }
  const notesFroms = reps.map(r => r.notes_from).filter(Boolean).sort();
  const floor = notesFroms[0] || (reps[0] && reps[0].start_date) || '0000-00-00';
  const candidates = db.prepare(`SELECT invoice_no, MIN(tx_date) AS tx_date,
      SUM(COALESCE(signed_total, total)) AS amount,
      SUM(CASE WHEN payment_source = 'kas' THEN COALESCE(signed_total, total) ELSE 0 END) AS kas_amount,
      SUM(CASE WHEN payment_source = 'kas' THEN 1 ELSE 0 END) AS kas_lines,
      SUM(CASE WHEN payment_source = 'bank' THEN 1 ELSE 0 END) AS bank_lines
    FROM rw_invoice_lines WHERE invoice_no IS NOT NULL AND invoice_no <> ''
    GROUP BY invoice_no ORDER BY MIN(tx_date), invoice_no`).all();
  const invDate = (no) => (invoices.get(no) || {}).tx_date || dateFromInvoice(no);

  const out = [];
  reps.forEach((r, i) => {
    const prev = out[i - 1];
    const next = reps[i + 1];
    const sisaDefault = prev ? prev.summary.total : (r.opening ?? 0);
    if (r.locked) {
      const rows = snapRows.all(r.id).map(x => {
        const iv = invoices.get(x.invoice_no) || {};
        return { ...x, supplier: iv.supplier, drive_file_id: x.drive_file_id || iv.drive_file_id || null };
      });
      const hasFrozen = r.jumlah !== null && r.total !== null;
      const jumlah = hasFrozen ? r.jumlah : round2(rows.reduce((s, x) => s + x.amount, 0));
      const sisa = hasFrozen ? r.sisa : sisaDefault;
      const pindah = hasFrozen ? r.pindah : r.topup;
      out.push({ r, rows, from: r.period_from, to: r.period_to, upper: null,
        summary: { jumlah, sisa, pindah, total: hasFrozen ? r.total : round2(sisa + pindah - jumlah) } });
      return;
    }
    const from = r.start_after ? (invDate(r.start_after) || r.start_date)
      : r.notes_from || (prev ? addDays(prev.to, 1) : r.start_date);
    const nextFrom = !next ? null : next.locked ? next.period_from
      : next.start_after ? (invDate(next.start_after) || next.start_date) : next.start_date;
    const exclude = refsOf(r.exclude_refs);
    const include = refsOf(r.include_refs);
    const rows = [];
    for (const c of candidates) {
      if (used.has(c.invoice_no)) continue;
      const iv = invoices.get(c.invoice_no) || {};
      const drive = iv.drive_file_id || null;
      const forced = include.has(c.invoice_no) || (drive && include.has(drive));
      // Explicit inclusion can resolve an empty payment source. Bank entries remain excluded.
      if (!c.kas_lines && !(forced && !c.bank_lines)) continue;
      if (!forced) {
        if (exclude.has(c.invoice_no) || (drive && exclude.has(drive))) continue;
        if (settled.has(c.invoice_no) || (drive && settled.has(drive))) continue;
        if (c.tx_date < floor) continue;
        if (nextFrom && !(c.tx_date < nextFrom || (next.start_after && c.tx_date === nextFrom && c.invoice_no <= next.start_after))) continue;
        if (r.start_after && c.tx_date === from && c.invoice_no <= r.start_after) continue;
      }
      used.add(c.invoice_no);
      rows.push({ no: rows.length + 1, invoice_no: c.invoice_no, nota_ref: null, paid_date: null, tx_date: c.tx_date,
        description: `${iv.supplier || ''} - ${iv.description || ''}`, supplier: iv.supplier, drive_file_id: drive, amount: round2(c.kas_lines ? c.kas_amount : c.amount) });
    }
    const to = rows.reduce((m, x) => (x.tx_date > m ? x.tx_date : m), from);
    const jumlah = round2(rows.reduce((s, x) => s + x.amount, 0));
    const pindah = r.topup;
    const sisa = sisaDefault;
    out.push({ r, rows, from, to, upper: nextFrom ? addDays(nextFrom, -1) : null,
      summary: { jumlah, sisa, pindah, total: round2(sisa + pindah - jumlah) } });
  });

  // Notices, now that every report's rows are known.
  const noDetail = db.prepare(`SELECT i.* FROM rw_invoices i WHERE i.tx_date BETWEEN ? AND ?
    AND NOT EXISTS (SELECT 1 FROM rw_invoice_lines l WHERE l.invoice_no = i.invoice_no) ORDER BY i.tx_date, i.invoice_no`);
  const allInv = [...invoices.values()];
  out.forEach((o, i) => {
    o.rows.forEach(x => { x.keterangan = keterangan(x); });
    const notices = o.r.source === 'rasaworks' ? JSON.parse(o.r.notices || '[]') : [];
    if (o.r.source !== 'rasaworks') {
      const missing = noDetail.all(o.from, o.upper || '9999-12-31');
      if (missing.length) {
        notices.push(`${missing.length} nota ada di INVOICE tapi belum dirinci di INVOICE DETAIL, jadi belum dihitung: `
          + missing.map(m => `${m.invoice_no} ${m.supplier || ''} (Rp ${idr(m.nominal)})`).join(', '));
      }
      const seen = new Set();
      for (const x of o.rows) {
        const a = invoices.get(x.invoice_no);
        if (!a || !a.nominal) continue;
        const twin = allInv.find(b => b.invoice_no !== a.invoice_no && b.nominal === a.nominal && b.tx_date && a.tx_date
          && String(b.supplier || '').trim().toLowerCase() === String(a.supplier || '').trim().toLowerCase()
          && daysApart(a.tx_date, b.tx_date) <= 3);
        if (!twin) continue;
        const key = [a.invoice_no, twin.invoice_no].sort().join('|');
        if (seen.has(key)) continue;
        seen.add(key);
        notices.push(`Kemungkinan tercatat dobel di sheet INVOICE - cek dulu sebelum laporan dicetak: ${a.invoice_no} ${a.supplier} (${idr(a.nominal)}) dan ${twin.invoice_no}: supplier & nominal sama, tanggal berdekatan`);
      }
    }
    // Notas of later reports whose payment (or nota) date falls inside this report's range. A
    // report's range runs from its own start to the next report's start; on a shared day the
    // "mulai setelah nota" invoice splits it (rasaworks reports 13/14, 10/11 share a day).
    const items = [];
    const nextO = out[i + 1];
    for (const later of out.slice(i + 1)) {
      for (const x of later.rows) {
        if (afterStart(x, o) && !(nextO && afterStart(x, nextO))) {
          items.push({ invoice_no: x.invoice_no, date: dm(x.tx_date), supplier: supplierOf(x), amount: x.amount, tx_date: x.tx_date || '' });
        }
      }
    }
    items.sort((a, b) => a.tx_date.localeCompare(b.tx_date) || String(a.invoice_no).localeCompare(String(b.invoice_no)));
    items.forEach(x => delete x.tx_date);
    const lateAmount = round2(items.reduce((s, x) => s + x.amount, 0));
    o.late = { count: items.length, amount: lateAmount, items };
    if (items.length) {
      notices.push(`${items.length} nota masuk ke sheet setelah laporan ini ditulis (Rp ${idr(lateAmount)}) - laporan yang sudah dicetak tidak diubah, nota ini otomatis dihitung di laporan berikutnya:`);
    }
    o.notices = notices;
    o.badges = {
      dirinci: notices.reduce((n, t) => n + (Number((/^(\d+) nota ada di INVOICE tapi belum dirinci/.exec(t) || [])[1]) || 0), 0),
      dobel: notices.filter(t => t.startsWith('Kemungkinan tercatat dobel')).length,
      dikirim: notices.reduce((n, t) => n + (Number((/^(\d+) nota di periode ini belum dikirim/.exec(t) || [])[1]) || 0), 0)
    };
  });
  return out;
}

// Is nota row x on or after the start of report o (its period start, split by "mulai setelah nota")?
function afterStart(x, o) {
  const eff = x.paid_date || x.tx_date;
  if (eff !== o.from) return eff > o.from;
  const after = o.r.start_after;
  return !after || !!x.paid_date || x.invoice_no > after;
}

function lowCashAlert(newest, withTab) {
  if (!newest || newest.summary.total >= LOW_CASH) return null;
  const tab = withTab && newest.r.tab_name ? ` (laporan ${newest.r.tab_name})` : '';
  return `Saldo kas kecil tinggal sedikit: Rp ${idr(newest.summary.total)}${tab} - segera ajukan topup Rp ${idr(newest.r.topup)} dengan melampirkan laporan ini sebagai pertanggungjawaban.`;
}

// Choices for "Mulai setelah nota": the newest INVOICE rows, like rasaworks' select.
function startAfterOptions(db, current, limit = 60) {
  const rows = db.prepare('SELECT invoice_no, tx_date, supplier, nominal FROM rw_invoices ORDER BY tx_date DESC, invoice_no DESC LIMIT ?').all(limit);
  if (current && !rows.some(r => r.invoice_no === current)) {
    const cur = db.prepare('SELECT invoice_no, tx_date, supplier, nominal FROM rw_invoices WHERE invoice_no = ?').get(current);
    rows.push(cur || { invoice_no: current, tx_date: dateFromInvoice(current), supplier: '', nominal: 0 });
  }
  return rows.map(r => ({ value: r.invoice_no, label: `${r.invoice_no} - ${dm(r.tx_date)} ${r.supplier || ''} - Rp ${idr(r.nominal)}` }));
}
function resolveStartAfter(db, s) {
  if (s.start_after !== '__LAST__') return s;
  const last = db.prepare('SELECT invoice_no FROM rw_invoices ORDER BY tx_date DESC, invoice_no DESC LIMIT 1').get();
  return { ...s, start_after: last ? last.invoice_no : null };
}

function kasList(db, prebuilt) {
  const all = Array.isArray(prebuilt) ? prebuilt : buildAll(db);
  return {
    start_after_options: startAfterOptions(db),
    alert: lowCashAlert(all[all.length - 1], true),
    rows: all.slice().reverse().map(o => ({
      id: o.r.id, rw_id: o.r.rw_id, source: o.r.source, start_date: o.r.start_date, period_from: o.from, period_to: o.to,
      locked: !!o.r.locked, topup: o.summary.pindah, nota_count: o.rows.length, badges: o.badges,
      jumlah: o.summary.jumlah, total: o.summary.total, tab: o.r.tab_name, written: o.r.written
    }))
  };
}

// Dashboard side card "Kas kecil berjalan" (rasaworks): the newest report, its nota date range and balance.
function kasRunning(db, all = buildAll(db)) {
  const o = all[all.length - 1];
  if (!o) return null;
  return {
    id: o.r.id, tab: o.r.tab_name || null, nota_from: o.from, nota_to: o.to, // "Nota yang dihitung" = the report period
    sisa: o.summary.sisa, topup_date: o.r.start_date, topup: o.summary.pindah, nota_count: o.rows.length,
    terpakai: o.summary.jumlah, total: o.summary.total, limit: LOW_CASH, low: o.summary.total < LOW_CASH
  };
}

function kasReport(db, id) {
  const all = buildAll(db);
  const idx = all.findIndex(o => o.r.id === Number(id));
  if (idx === -1) throw new KasError('Laporan kas kecil tidak ditemukan', 404);
  const o = all[idx];
  const isNewest = idx === all.length - 1;
  const r = o.r;
  return {
    report: { id: r.id, rw_id: r.rw_id, source: r.source, start_date: r.start_date, topup: r.topup, opening: r.opening,
      start_after: r.start_after, notes: r.notes, notes_from: r.notes_from, exclude_refs: r.exclude_refs || '',
      include_refs: r.include_refs || '', locked: !!r.locked, locked_at: r.locked_at, tab_name: r.tab_name, written: r.written,
      is_first: idx === 0, is_newest: isNewest },
    period: { from: o.from, to: o.to, locked: !!r.locked },
    rows: o.rows.map(x => ({ no: x.no, invoice_no: x.invoice_no, keterangan: x.keterangan, tx_date: x.tx_date,
      paid_date: x.paid_date, supplier: supplierOf(x), drive_file_id: x.drive_file_id, nota_ref: x.nota_ref, amount: x.amount })),
    summary: o.summary, notices: o.notices, late: o.late, badges: o.badges,
    bank_note: r.source === 'rasaworks' ? (r.bank_note || '') : bankNote(db, o.from, o.to),
    has_next: !isNewest,
    alert: isNewest ? lowCashAlert(o, false) : null,
    start_after_options: startAfterOptions(db, r.start_after)
  };
}

// "Tidak dimasukkan karena dibayar lewat bank" for a report computed here: notas in the period
// whose DETAIL lines are all paid from a bank account. Rasaworks also lists bank notas by the date
// they were paid, which the sheet does not carry, so copied reports keep rasaworks' own text.
function bankNote(db, from, to) {
  if (!from || !to) return '';
  return db.prepare(`SELECT i.tx_date, i.supplier, i.nominal FROM rw_invoices i
    WHERE i.tx_date BETWEEN ? AND ?
      AND EXISTS (SELECT 1 FROM rw_invoice_lines l WHERE l.invoice_no = i.invoice_no AND l.payment_source = 'bank')
      AND NOT EXISTS (SELECT 1 FROM rw_invoice_lines l WHERE l.invoice_no = i.invoice_no AND l.payment_source = 'kas')
    ORDER BY i.tx_date, i.invoice_no`).all(from, to)
    .map(i => `${dm(i.tx_date)} ${i.supplier ? i.supplier + ' ' : ''}(Rp ${idr(i.nominal || 0)})`).join(', ');
}

function settingsFrom(body, { partial = false } = {}) {
  const s = {};
  if (!partial || body.start_date !== undefined) {
    if (!validYmd(body.start_date)) throw new KasError('Tanggal laporan (topup) wajib diisi');
    s.start_date = body.start_date;
  }
  if (!partial || body.topup !== undefined) s.topup = parseMoney(body.topup, 'Pindah buku');
  if (body.opening !== undefined) s.opening = body.opening === '' || body.opening === null ? null : parseMoney(body.opening, 'Sisa awal');
  if (body.notes_from !== undefined && body.notes_from !== '' && body.notes_from !== null && !validYmd(body.notes_from)) {
    throw new KasError('Tanggal "nota mulai tanggal" tidak valid');
  }
  for (const k of ['start_after', 'notes', 'notes_from', 'exclude_refs', 'include_refs']) {
    if (body[k] !== undefined) s[k] = String(body[k] || '').trim() || null;
  }
  return s;
}

function createTopup(db, body) {
  const s = resolveStartAfter(db, settingsFrom(body));
  const cols = Object.keys(s);
  return db.transaction(() => {
    const id = Number(db.prepare(`INSERT INTO rw_kas_reports (source, ${cols.join(', ')}) VALUES ('web', ${cols.map(c => '@' + c).join(', ')})`).run(s).lastInsertRowid);
    // Rasaworks: "Laporan yang sedang berjalan ditutup & dikunci di nota ini" - the report just
    // before the new one stops at the new boundary and is frozen.
    const prev = db.prepare(`SELECT id, locked FROM rw_kas_reports WHERE id <> ? AND (start_date < ? OR (start_date = ? AND id < ?))
      ORDER BY start_date DESC, id DESC LIMIT 1`).get(id, s.start_date, s.start_date, id);
    if (prev && !prev.locked) setLocked(db, prev.id, true);
    return id;
  })();
}

function reportRow(db, id) {
  const r = db.prepare('SELECT * FROM rw_kas_reports WHERE id = ?').get(Number(id));
  if (!r) throw new KasError('Laporan kas kecil tidak ditemukan', 404);
  return r;
}

function saveSettings(db, id, body) {
  const r = reportRow(db, id);
  if (r.locked) throw new KasError('Buka kunci dulu untuk mengubah pengaturan topup ini');
  const s = resolveStartAfter(db, settingsFrom(body, { partial: true }));
  const cols = Object.keys(s);
  if (!cols.length) return;
  db.prepare(`UPDATE rw_kas_reports SET ${cols.map(c => `${c} = @${c}`).join(', ')}, updated_at = datetime('now') WHERE id = @id`)
    .run({ ...s, id: r.id });
}

// Locking freezes what the report shows now (rows, period, totals); unlocking makes it live again.
// An unlocked copy of a rasaworks report becomes a web report ("diubah di web").
function setLocked(db, id, locked, { now = new Date() } = {}) {
  const r = reportRow(db, id);
  if (!!r.locked === !!locked) return;
  db.transaction(() => {
    if (locked) {
      const rep = kasReport(db, r.id);
      const ins = db.prepare(`INSERT INTO rw_kas_rows (report_id, no, invoice_no, nota_ref, paid_date, tx_date, description, drive_file_id, amount)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      db.prepare('DELETE FROM rw_kas_rows WHERE report_id = ?').run(r.id);
      const descs = new Map(buildDescriptions(db, rep.rows));
      rep.rows.forEach(x => ins.run(r.id, x.no, x.invoice_no, x.nota_ref, x.paid_date, x.tx_date, descs.get(x.invoice_no), x.drive_file_id, x.amount));
      const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
      db.prepare(`UPDATE rw_kas_reports SET locked = 1, locked_at = ?, period_from = ?, period_to = ?, jumlah = ?, sisa = ?, pindah = ?,
        total = ?, updated_at = datetime('now') WHERE id = ?`)
        .run(stamp, rep.period.from, rep.period.to, rep.summary.jumlah, rep.summary.sisa, rep.summary.pindah, rep.summary.total, r.id);
    } else {
      db.prepare('DELETE FROM rw_kas_rows WHERE report_id = ?').run(r.id);
      db.prepare(`UPDATE rw_kas_reports SET locked = 0, locked_at = NULL, period_from = NULL, period_to = NULL, jumlah = NULL,
        sisa = NULL, pindah = NULL, total = NULL, notices = NULL, source = 'web', updated_at = datetime('now') WHERE id = ?`).run(r.id);
    }
  })();
}
function buildDescriptions(db, rows) {
  const get = db.prepare('SELECT supplier, description FROM rw_invoices WHERE invoice_no = ?');
  return rows.map(x => { const i = get.get(x.invoice_no) || {}; return [x.invoice_no, `${i.supplier || ''} - ${i.description || ''}`]; });
}

function deleteTopup(db, id) {
  const r = reportRow(db, id);
  const newest = db.prepare('SELECT id FROM rw_kas_reports ORDER BY start_date DESC, id DESC LIMIT 1').get();
  if (newest.id !== r.id) throw new KasError('Hanya topup terbaru yang bisa dihapus');
  if (r.locked) throw new KasError('Buka kunci dulu sebelum menghapus topup ini');
  db.transaction(() => {
    db.prepare('DELETE FROM rw_kas_rows WHERE report_id = ?').run(r.id);
    db.prepare('DELETE FROM rw_kas_reports WHERE id = ?').run(r.id);
  })();
}

// "Gabung dengan laporan berikutnya": the next report takes over this one's start, its topup and
// its peralihan settings, and this report goes away. The merged report is live (unlocked) so its
// rows are counted again from the sheet.
function mergeWithNext(db, id) {
  const r = reportRow(db, id);
  const next = db.prepare(`SELECT * FROM rw_kas_reports WHERE start_date > ? OR (start_date = ? AND id > ?)
    ORDER BY start_date, id LIMIT 1`).get(r.start_date, r.start_date, r.id);
  if (!next) throw new KasError('Tidak ada laporan berikutnya untuk digabung');
  const join = (a, b) => [a, b].filter(Boolean).join('\n') || null;
  const isFirst = !db.prepare(`SELECT 1 FROM rw_kas_reports WHERE start_date < ? OR (start_date = ? AND id < ?) LIMIT 1`)
    .get(r.start_date, r.start_date, r.id);
  db.transaction(() => {
    db.prepare(`UPDATE rw_kas_reports SET topup = ?, start_after = ?, notes_from = ?, opening = ?, exclude_refs = ?, include_refs = ?,
      locked = 0, locked_at = NULL, period_from = NULL, period_to = NULL, jumlah = NULL, sisa = NULL, pindah = NULL, total = NULL,
      source = 'web', updated_at = datetime('now') WHERE id = ?`)
      .run(round2((r.topup || 0) + (next.topup || 0)), r.start_after, r.notes_from || next.notes_from,
        isFirst ? r.opening : next.opening, join(r.exclude_refs, next.exclude_refs), join(r.include_refs, next.include_refs), next.id);
    db.prepare('DELETE FROM rw_kas_rows WHERE report_id IN (?, ?)').run(r.id, next.id);
    db.prepare('DELETE FROM rw_kas_reports WHERE id = ?').run(r.id);
  })();
  return next.id;
}

// Nota photos live in Finance's Drive folder. Only ids that belong to a nota may be fetched, so the
// endpoint cannot be used to read any other file the robot can see.
function isKnownDriveId(db, fileId) {
  if (!/^[\w-]{3,200}$/.test(String(fileId || ''))) return false;
  return !!db.prepare(`SELECT 1 FROM rw_invoices WHERE drive_file_id = ? UNION ALL
    SELECT 1 FROM rw_kas_rows WHERE drive_file_id = ? LIMIT 1`).get(fileId, fileId);
}
async function cachedDriveFile(fileId, { dir, client, maxBytes = 15 * 1048576 }) {
  const fs = require('fs');
  const path = require('path');
  fs.mkdirSync(dir, { recursive: true });
  const data = path.join(dir, `${fileId}.bin`);
  const meta = path.join(dir, `${fileId}.json`);
  if (fs.existsSync(data) && fs.existsSync(meta)) return { path: data, ...JSON.parse(fs.readFileSync(meta, 'utf8')) };
  const f = await client.getDriveFile(fileId, { maxBytes });
  fs.writeFileSync(data, f.buffer);
  fs.writeFileSync(meta, JSON.stringify({ name: f.name, mimeType: f.mimeType }));
  return { path: data, name: f.name, mimeType: f.mimeType };
}

// --- Following rasaworks' report tabs in "PERINCIAN CAFE MBG MINGGUAN" (read-only) -------------
// Each topup rasaworks writes gets a tab: TANGGAL = the topup date, PINDAH BUKU = the topup.
const ID_MONTHS = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MEI: 5, JUN: 6, JUL: 7, AGU: 8, AGS: 8, SEP: 9, OKT: 10, NOV: 11, DES: 12 };

function parsePerincianTab(values) {
  let start_date = null, topup = null;
  for (const row of values || []) {
    const cells = row.map(c => String(c ?? '').trim());
    const label = cells.findIndex(c => c !== '');
    if (label < 0) continue;
    if (cells[label] === 'TANGGAL' && !start_date) {
      const m = /^(\d{1,2})\s+([A-Z]+)\s+(\d{4})$/.exec(cells.slice(label + 1).filter(c => c && c !== ':')[0] || '');
      const mon = m && ID_MONTHS[m[2].slice(0, 3)];
      if (mon) start_date = `${m[3]}-${pad(mon)}-${pad(Number(m[1]))}`;
    }
    if (cells[label] === 'PINDAH BUKU DARI BANK KE KAS KECIL' && topup === null) {
      const v = Number(row[label + 1]);
      if (Number.isFinite(v)) topup = v;
    }
  }
  return start_date && topup !== null ? { start_date, topup } : null;
}

// tabs: [{ title, values }]. A tab dated after the newest report becomes a new topup (as if made
// here: the running report is closed & locked); a tab for a report we already have only names it.
// Older tabs with no report (stray copies such as "26 - 27 NOV 2026") are left alone.
function followPerincianTabs(db, tabs) {
  const out = { created: 0, named: 0 };
  const known = new Set(db.prepare('SELECT tab_name FROM rw_kas_reports WHERE tab_name IS NOT NULL').all().map(r => r.tab_name));
  const parsed = tabs.filter(t => !known.has(t.title)).map(t => ({ title: t.title, p: parsePerincianTab(t.values) }))
    .filter(t => t.p).sort((a, b) => a.p.start_date.localeCompare(b.p.start_date));
  for (const t of parsed) {
    const same = db.prepare('SELECT id, tab_name FROM rw_kas_reports WHERE start_date = ? ORDER BY id DESC LIMIT 1').get(t.p.start_date);
    if (same) {
      if (!same.tab_name) { db.prepare('UPDATE rw_kas_reports SET tab_name = ? WHERE id = ?').run(t.title, same.id); out.named++; }
      continue;
    }
    const newest = db.prepare('SELECT MAX(start_date) d FROM rw_kas_reports').get().d;
    if (newest && t.p.start_date <= newest) continue;
    const id = createTopup(db, { start_date: t.p.start_date, topup: t.p.topup });
    db.prepare('UPDATE rw_kas_reports SET tab_name = ? WHERE id = ?').run(t.title, id);
    out.created++;
  }
  return out;
}

module.exports = {
  parsePerincianTab, followPerincianTabs,
  migrateRwKas, importKasCopy, dateFromInvoice, addDays, pad, idr, kasList, kasRunning, kasReport, buildAll, createTopup, settingsFrom,
  saveSettings, setLocked, deleteTopup, mergeWithNext, isKnownDriveId, cachedDriveFile, KasError, LOW_CASH
};
