const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

function daysBetween(dateStr) {
  const today = new Date(); today.setHours(0,0,0,0);
  const target = new Date(dateStr); target.setHours(0,0,0,0);
  return Math.round((target - today) / 86400000);
}

// Computes "deadline approaching" (<=3 days) and "task overdue" notifications live from tasks,
// scoped to what this user is allowed to see (Owner: all, department user: own department).
function computeAutoNotifications(user) {
  const tasks = user.role === 'owner'
    ? db.prepare("SELECT * FROM tasks WHERE deadline IS NOT NULL AND status != 'Completed'").all()
    : db.prepare("SELECT * FROM tasks WHERE deadline IS NOT NULL AND status != 'Completed' AND department = ?").all(user.role);

  const deptLabel = { general_manager: 'General Manager', finance: 'Finance', marketing: 'Marketing' };
  const auto = [];
  for (const t of tasks) {
    const diff = daysBetween(t.deadline);
    if (diff < 0) {
      auto.push({ id: 'auto-overdue-' + t.id, user_id: null, type: 'overdue', is_read: 0,
        message: `Task overdue — "${t.name}" (${deptLabel[t.department] || t.department}) melewati deadline ${t.deadline}.`,
        created_at: t.deadline });
    } else if (diff <= 3) {
      auto.push({ id: 'auto-deadline-' + t.id, user_id: null, type: 'deadline', is_read: 0,
        message: `Deadline approaching — "${t.name}" (${deptLabel[t.department] || t.department}) jatuh tempo ${diff === 0 ? 'hari ini' : 'dalam ' + diff + ' hari'} (${t.deadline}).`,
        created_at: t.deadline });
    }
  }
  return auto;
}

// GET /api/notifications — user's own + broadcast, merged with live deadline/overdue alerts
router.get('/', requireAuth, (req, res) => {
  const stored = req.user.role === 'owner'
    ? db.prepare('SELECT * FROM notifications ORDER BY created_at DESC').all()
    : db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC').all(req.user.id);

  const auto = computeAutoNotifications(req.user);
  const merged = [...auto, ...stored].sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  res.json({ notifications: merged });
});

// PATCH /api/notifications/:id/read
router.patch('/:id/read', requireAuth, (req, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

module.exports = router;
