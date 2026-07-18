// Shared API helper for MoodBooster Ground frontend
const API_BASE = '/api';

function saveToken(token) { localStorage.setItem('mbg_token', token); }
function getToken() { return localStorage.getItem('mbg_token'); }
function saveUser(user) { localStorage.setItem('mbg_user', JSON.stringify(user)); }
function getUser() { const u = localStorage.getItem('mbg_user'); return u ? JSON.parse(u) : null; }
function logout() { localStorage.removeItem('mbg_token'); localStorage.removeItem('mbg_user'); window.location.href = 'login.html'; }

async function apiFetch(path, options = {}) {
  const headers = Object.assign({ 'Content-Type': 'application/json' }, options.headers || {});
  const token = getToken();
  if (token) headers['Authorization'] = 'Bearer ' + token;
  const res = await fetch(API_BASE + path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

// Redirects to login.html if there is no valid token. Call at the top of protected pages.
function requireLogin() {
  if (!getToken()) { window.location.href = 'login.html'; }
}

// Which sidebar/page keys each role is allowed to open.
const ROLE_ACCESS = {
  owner: ['dashboard','tracker','marketing','finance','gm','reports','notif','calendar','settings'],
  general_manager: ['gm','reports','notif','calendar','settings'],
  finance: ['finance','reports','notif','calendar','settings'],
  marketing: ['marketing','reports','notif','calendar','settings'],
};

// Call with this page's key (e.g. 'finance') at the top of every protected page.
// Redirects to login if not authenticated, or to the user's own dashboard if the role isn't allowed here.
function requirePageAccess(pageKey) {
  requireLogin();
  const u = getUser();
  if (!u) return;
  const allowed = ROLE_ACCESS[u.role] || [];
  if (!allowed.includes(pageKey)) {
    const home = { owner: 'owner-dashboard.html', general_manager: 'gm.html', finance: 'finance.html', marketing: 'marketing.html' };
    window.location.href = home[u.role] || 'login.html';
  }
}

// Hides sidebar links the current user's role isn't allowed to see.
function applySidebarAccess() {
  const u = getUser();
  if (!u) return;
  const allowed = ROLE_ACCESS[u.role] || [];
  document.querySelectorAll('.nav-item[data-nav]').forEach(el => {
    if (!allowed.includes(el.getAttribute('data-nav'))) el.style.display = 'none';
  });
}
