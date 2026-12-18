// Minimal read-only Google Sheets + Drive client for the Finance sheet sync.
// Auth: a service account's JSON key → RS256 JWT (signed with jsonwebtoken) → OAuth access token.
// No googleapis dependency; fetch is injectable so tests never touch the network.
const fs = require('fs');
const jwt = require('jsonwebtoken');

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/spreadsheets.readonly https://www.googleapis.com/auth/drive.readonly';

class GoogleApiError extends Error {
  constructor(status, detail) {
    const base = status === 403 ? 'Akses ditolak — bagikan file ke email robot (Viewer)'
      : status === 404 ? 'Tidak ditemukan'
      : status === 401 ? 'Login akun robot Google gagal'
      : status === 413 ? 'File terlalu besar'
      : `Google menjawab ${status}`;
    super(detail ? `${base} (${detail})` : base);
    this.status = status;
  }
}

// Reads the service-account key file. Never logs or returns the private key anywhere else.
function loadCredentials(file) {
  if (!file || !fs.existsSync(file)) throw new Error(`File kunci akun robot tidak ditemukan: ${file || '(kosong)'}`);
  let data;
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch { throw new Error('File kunci akun robot bukan JSON yang valid'); }
  if (!data.client_email || !data.private_key) throw new Error('File kunci akun robot tidak berisi client_email / private_key');
  return { client_email: data.client_email, private_key: data.private_key };
}

function createGoogleClient({ credentials, fetchImpl = fetch, now = () => Date.now() }) {
  let cached = null; // { token, expiresAt (ms) }

  async function accessToken() {
    if (cached && now() < cached.expiresAt) return cached.token;
    const iat = Math.floor(now() / 1000);
    const assertion = jwt.sign(
      { iss: credentials.client_email, scope: SCOPE, aud: TOKEN_URL, iat, exp: iat + 3600 },
      credentials.private_key,
      { algorithm: 'RS256' }   // keeps our iat (from the injectable clock) as given
    );
    const res = await fetchImpl(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString()
    });
    if (!res.ok) throw new GoogleApiError(res.status === 400 ? 401 : res.status);
    const body = await res.json();
    cached = { token: body.access_token, expiresAt: now() + Math.max(0, (Number(body.expires_in) || 3600) - 60) * 1000 };
    return cached.token;
  }

  async function call(url) {
    const res = await fetchImpl(url, { headers: { Authorization: `Bearer ${await accessToken()}` } });
    if (!res.ok) {
      let detail = '';
      try { detail = (await res.json())?.error?.message || ''; } catch { /* body not JSON */ }
      throw new GoogleApiError(res.status, detail);
    }
    return res;
  }

  async function getValues(spreadsheetId, ranges) {
    const u = new URL(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchGet`);
    for (const r of ranges) u.searchParams.append('ranges', r);
    u.searchParams.set('valueRenderOption', 'UNFORMATTED_VALUE');
    u.searchParams.set('dateTimeRenderOption', 'FORMATTED_STRING');
    const body = await (await call(u.toString())).json();
    return (body.valueRanges || []).map(v => v.values || []);
  }

  async function getSheetTitles(spreadsheetId) {
    const u = new URL(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}`);
    u.searchParams.set('fields', 'sheets.properties.title');
    const body = await (await call(u.toString())).json();
    return (body.sheets || []).map(x => x.properties.title);
  }

  // maxBytes is checked against the metadata size BEFORE the download, so a large file linked
  // by mistake (e.g. a video) is never pulled into memory.
  async function getDriveFile(fileId, { maxBytes = Infinity } = {}) {
    const base = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`;
    const meta = await (await call(`${base}?fields=name,mimeType,size&supportsAllDrives=true`)).json();
    if (Number(meta.size) > maxBytes) {
      throw new GoogleApiError(413, `${Math.round(Number(meta.size) / 1048576)} MB, maksimal ${Math.round(maxBytes / 1048576)} MB`);
    }
    const data = await (await call(`${base}?alt=media&supportsAllDrives=true`)).arrayBuffer();
    return { name: meta.name, mimeType: meta.mimeType, size: Number(meta.size) || data.byteLength, buffer: Buffer.from(data) };
  }

  return { getValues, getSheetTitles, getDriveFile };
}

module.exports = { createGoogleClient, loadCredentials, GoogleApiError, SCOPE };
