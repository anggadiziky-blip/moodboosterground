const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
const STEPS = ['draft', 'submitted', 'reviewed', 'approved'];

function logHistory(report_id, action, actor_id, note) {
  db.prepare('INSERT INTO report_history (report_id, action, actor_id, note) VALUES (?,?,?,?)')
    .run(report_id, action, actor_id || null, note || null);
}

// GET /api/reports — Owner sees all, department sees their own
router.get('/', requireAuth, (req, res) => {
  const rows = req.user.role === 'owner'
    ? db.prepare('SELECT * FROM reports ORDER BY updated_at DESC').all()
    : db.prepare('SELECT * FROM reports WHERE department = ? ORDER BY updated_at DESC').all(req.user.role);
  res.json({ reports: rows });
});

// GET /api/reports/:id — includes history
router.get('/:id', requireAuth, (req, res) => {
  const report = db.prepare('SELECT * FROM reports WHERE id = ?').get(req.params.id);
  if (!report) return res.status(404).json({ error: 'Report not found' });
  if (req.user.role !== 'owner' && req.user.role !== report.department) {
    return res.status(403).json({ error: 'Not allowed to view this report' });
  }
  const history = db.prepare('SELECT * FROM report_history WHERE report_id = ? ORDER BY created_at ASC').all(req.params.id);
  res.json({ report, history });
});

// POST /api/reports — create a Draft report (General Manager / Finance / Marketing)
router.post('/', requireAuth, (req, res) => {
  const { report_code, department, title, period, summary } = req.body;
  if (!report_code || !department || !title || !period) {
    return res.status(400).json({ error: 'report_code, department, title, and period are required' });
  }
  if (req.user.role !== 'owner' && req.user.role !== department) {
    return res.status(403).json({ error: 'You can only create reports for your own department' });
  }
  const info = db.prepare(`
    INSERT INTO reports (report_code, department, title, period, pic_id, summary)
    VALUES (?,?,?,?,?,?)
  `).run(report_code, department, title, period, req.user.id, summary || null);
  logHistory(info.lastInsertRowid, 'Draft created', req.user.id);
  res.status(201).json({ ok: true, id: info.lastInsertRowid });
});

// PATCH /api/reports/:id/submit — department PIC moves Draft -> Submitted
router.patch('/:id/submit', requireAuth, (req, res) => {
  const report = db.prepare('SELECT * FROM reports WHERE id = ?').get(req.params.id);
  if (!report) return res.status(404).json({ error: 'Report not found' });
  if (req.user.role !== report.department) {
    return res.status(403).json({ error: 'Only the department that owns this report can submit it' });
  }
  db.prepare("UPDATE reports SET status = 'submitted', updated_at = datetime('now') WHERE id = ?").run(report.id);
  logHistory(report.id, 'Submitted for review', req.user.id);
  res.json({ ok: true });
});

// PATCH /api/reports/:id/decision — Owner: approve | reject | request_revision
router.patch('/:id/decision', requireAuth, (req, res) => {
  const { decision, note } = req.body; // 'approve' | 'reject' | 'request_revision'
  if (req.user.role !== 'owner') return res.status(403).json({ error: 'Only Owner can decide on reports' });

  const report = db.prepare('SELECT * FROM reports WHERE id = ?').get(req.params.id);
  if (!report) return res.status(404).json({ error: 'Report not found' });

  let newStatus, action;
  if (decision === 'approve') { newStatus = 'approved'; action = 'Approved'; }
  else if (decision === 'reject') { newStatus = 'draft'; action = 'Rejected — sent back to Draft'; }
  else if (decision === 'request_revision') { newStatus = 'revision_requested'; action = 'Revision requested'; }
  else return res.status(400).json({ error: "decision must be 'approve', 'reject', or 'request_revision'" });

  db.prepare("UPDATE reports SET status = ?, updated_at = datetime('now') WHERE id = ?").run(newStatus, report.id);
  logHistory(report.id, action, req.user.id, note || null);

  // Notify the department's PIC
  db.prepare('INSERT INTO notifications (user_id, type, message) VALUES (?,?,?)').run(
    report.pic_id, decision === 'approve' ? 'approval' : 'revision',
    `${report.title} (${report.period}) — ${action}`
  );

  res.json({ ok: true, status: newStatus });
});

module.exports = router;
