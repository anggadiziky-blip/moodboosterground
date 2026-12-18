// Translate the Finance sheet's account labels without guessing unknown sources.
function paymentSourceOf(value) {
  const s = String(value || '').trim();
  if (s.startsWith('1.110')) return 'kas';
  if (s.startsWith('1.12')) return 'bank';
  return 'unknown';
}
function driveFileId(value) {
  const s = String(value || '');
  if (!/drive\.google\.com|docs\.google\.com/.test(s)) return null;
  const match = s.match(/\/file\/d\/([A-Za-z0-9_-]+)/) || s.match(/[?&]id=([A-Za-z0-9_-]+)/);
  return match ? match[1] : null;
}
module.exports = { paymentSourceOf, driveFileId };
