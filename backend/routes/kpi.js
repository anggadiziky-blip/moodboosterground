const express = require('express');
const db = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();
const ROLES = ['general_manager', 'finance', 'marketing'];

// GET /api/kpi/:role?period=2025-07  -> definitions with latest value for that period
router.get('/:role', requireAuth, (req, res) => {
  const { role } = req.params;
  const { period } = req.query;
  if (!ROLES.includes(role)) return res.status(400).json({ error: 'Invalid role' });

  // Owner can view any role's KPI; a department user can only view their own
  if (req.user.role !== 'owner' && req.user.role !== role) {
    return res.status(403).json({ error: 'You can only view your own department KPI' });
  }

  const defs = db.prepare('SELECT * FROM kpi_definitions WHERE role = ? ORDER BY category, sort_order').all(role);
  const values = period
    ? db.prepare(`
        SELECT kv.* FROM kpi_monthly_values kv
        JOIN kpi_definitions kd ON kd.id = kv.kpi_definition_id
        WHERE kd.role = ? AND kv.period = ?
      `).all(role, period)
    : [];

  const valueMap = {};
  values.forEach(v => { valueMap[v.kpi_definition_id] = v.value; });

  const result = defs.map(d => ({ ...d, value: valueMap[d.id] ?? null }));
  res.json({ role, period: period || null, kpis: result });
});

// POST /api/kpi/:role/monthly  { kpi_definition_id, period, value }
// Fills a monthly KPI value manually from the web form.
router.post('/:role/monthly', requireAuth, (req, res) => {
  const { role } = req.params;
  const { kpi_definition_id, period, value } = req.body;
  if (!ROLES.includes(role)) return res.status(400).json({ error: 'Invalid role' });
  if (!kpi_definition_id || !period || value === undefined) {
    return res.status(400).json({ error: 'kpi_definition_id, period, and value are required' });
  }

  // Only Owner or the matching department can write its own KPI values
  if (req.user.role !== 'owner' && req.user.role !== role) {
    return res.status(403).json({ error: 'You can only update your own department KPI' });
  }

  const def = db.prepare('SELECT * FROM kpi_definitions WHERE id = ? AND role = ?').get(kpi_definition_id, role);
  if (!def) return res.status(404).json({ error: 'KPI definition not found for this role' });

  db.prepare(`
    INSERT INTO kpi_monthly_values (kpi_definition_id, period, value, updated_by)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(kpi_definition_id, period) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = datetime('now')
  `).run(kpi_definition_id, period, String(value), req.user.id);

  res.json({ ok: true });
});

module.exports = router;
