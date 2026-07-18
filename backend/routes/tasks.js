const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

// GET /api/tasks — Owner sees all, department users see their own department
router.get('/', requireAuth, (req, res) => {
  const rows = req.user.role === 'owner'
    ? db.prepare('SELECT * FROM tasks ORDER BY deadline ASC').all()
    : db.prepare('SELECT * FROM tasks WHERE department = ? ORDER BY deadline ASC').all(req.user.role);
  res.json({ tasks: rows });
});

// POST /api/tasks — create a task (General Manager / Finance / Marketing / Owner)
router.post('/', requireAuth, (req, res) => {
  const { project_id, department, name, description, pic_id, start_date, deadline, priority, notes } = req.body;
  if (!project_id || !department || !name) {
    return res.status(400).json({ error: 'project_id, department, and name are required' });
  }
  if (req.user.role !== 'owner' && req.user.role !== department) {
    return res.status(403).json({ error: 'You can only create tasks in your own department' });
  }
  db.prepare(`
    INSERT INTO tasks (project_id, department, name, description, pic_id, start_date, deadline, priority, notes)
    VALUES (?,?,?,?,?,?,?,?,?)
  `).run(project_id, department, name, description || null, pic_id || null, start_date || null, deadline || null, priority || 'Medium', notes || null);
  res.status(201).json({ ok: true });
});

// PATCH /api/tasks/:id — update status / progress / approval
router.patch('/:id', requireAuth, (req, res) => {
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(req.params.id);
  if (!task) return res.status(404).json({ error: 'Task not found' });
  if (req.user.role !== 'owner' && req.user.role !== task.department) {
    return res.status(403).json({ error: 'Not allowed to edit this task' });
  }

  const fields = ['status', 'progress', 'approval_status', 'notes', 'attachment_path'];
  const updates = [];
  const values = [];
  for (const f of fields) {
    if (req.body[f] !== undefined) { updates.push(`${f} = ?`); values.push(req.body[f]); }
  }
  if (updates.length === 0) return res.status(400).json({ error: 'Nothing to update' });

  updates.push("updated_at = datetime('now')");
  values.push(req.params.id);
  db.prepare(`UPDATE tasks SET ${updates.join(', ')} WHERE id = ?`).run(...values);
  res.json({ ok: true });
});

// DELETE /api/tasks/:id
router.delete('/:id', requireAuth, (req, res) => {
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(req.params.id);
  if (!task) return res.status(404).json({ error: 'Task not found' });
  if (req.user.role !== 'owner' && req.user.role !== task.department) {
    return res.status(403).json({ error: 'Not allowed to delete this task' });
  }
  db.prepare('DELETE FROM tasks WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

module.exports = router;
