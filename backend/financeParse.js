// Parsing helpers shared by the INVOICE DETAIL CSV import and the Google Sheet sync.

// Strips a leading Chart-of-Accounts code ("5.104-Beban Transportasi" -> "Beban Transportasi")
// and maps to the category names the rest of the app already recognizes (COGS, Marketing).
function mapAkunToCategory(akunRaw) {
  const raw = (akunRaw || '').trim();
  if (!raw) return 'Lainnya';
  const label = raw.replace(/^[\d.]+\s*-?\s*/, '').trim() || raw;
  if (/persediaan/i.test(label)) return 'COGS';
  if (/marketing/i.test(label)) return 'Marketing';
  return label;
}

// Parses Rupiah-formatted numbers the same way the frontend's cleanNominalInput does
// (Indonesian convention: '.' thousands separator, ',' decimal — both stripped since
// ledger amounts are tracked as whole Rupiah).
function parseIndoNumber(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : NaN;
  if (raw === undefined || raw === null || raw === '') return NaN;
  let cleaned = String(raw).replace(/Rp/gi, '').replace(/\s/g, '').trim();
  if (!cleaned) return NaN;
  // Indonesian convention: '.' is the thousands separator, ',' is the decimal point
  // (e.g. "30.000,00" = thirty thousand) — strip the former, convert the latter.
  cleaned = cleaned.replace(/\./g, '').replace(',', '.');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : NaN;
}

// Accepts 'YYYY-MM-DD', 'DD/MM/YYYY', 'DD/MM/YY', and 'DD Mon YY' (e.g. '01 Jan 26').
function parseFlexibleDate(raw) {
  const s = (raw || '').trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (m) {
    let [, dd, mm, yy] = m;
    if (yy.length === 2) yy = '20' + yy;
    return `${yy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
  }
  const months = { jan:1,feb:2,mar:3,apr:4,mei:5,may:5,jun:6,jul:7,agu:8,aug:8,sep:9,okt:10,oct:10,nov:11,des:12,dec:12 };
  m = s.match(/^(\d{1,2})\s+([A-Za-z]{3,})\s+(\d{2,4})$/);
  if (m) {
    let [, dd, mon, yy] = m;
    const mm = months[mon.toLowerCase().slice(0, 3)];
    if (mm && yy.length === 2) yy = '20' + yy;
    if (mm) return `${yy}-${String(mm).padStart(2, '0')}-${dd.padStart(2, '0')}`;
  }
  return null;
}

// Minimal CSV parser (handles quoted fields with embedded commas) — no external dependency.
function parseCsv(text) {
  const rows = [];
  let row = [], field = '', inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') { inQuotes = false; }
      else field += c;
    } else {
      if (c === '"') inQuotes = true;
      else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\r') { /* skip */ }
      else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
      else field += c;
    }
  }
  if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }
  return rows.filter(r => r.some(cell => cell.trim() !== ''));
}

function findCol(headers, candidates) {
  // Sheet headers can carry line breaks or double spaces (e.g. "Harga" + newline + "Satuan").
  const lower = headers.map(h => String(h ?? '').replace(/\s+/g, ' ').trim().toLowerCase());
  for (const cand of candidates) {
    const idx = lower.indexOf(cand);
    if (idx !== -1) return idx;
  }
  return -1;
}

module.exports = { mapAkunToCategory, parseIndoNumber, parseFlexibleDate, parseCsv, findCol };
