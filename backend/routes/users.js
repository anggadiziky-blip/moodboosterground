const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

// GET /api/users — Owner only, for Settings > User Management
router.get('/', requireAuth, requireRole('owner'), (req, res) => {
  const rows = db.prepare('SELECT id, name, email, role, created_at FROM users ORDER BY created_at ASC').all();
  res.json({ users: rows });
});

// GET /api/users/department/:role — list people in a department, used for PIC dropdowns
router.get('/department/:role', requireAuth, (req, res) => {
  const rows = db.prepare('SELECT id, name FROM users WHERE role = ? ORDER BY name ASC').all(req.params.role);
  res.json({ users: rows });
});

// PATCH /api/users/me — update your own name (and email, if not taken by someone else)
router.patch('/me', requireAuth, (req, res) => {
  const { name, email } = req.body;
  if (!name && !email) return res.status(400).json({ error: 'name or email is required' });

  if (email) {
    const taken = db.prepare('SELECT id FROM users WHERE email = ? AND id != ?').get(email, req.user.id);
    if (taken) return res.status(409).json({ error: 'Email already used by another account' });
  }

  const current = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  const newName = name || current.name;
  const newEmail = email || current.email;
  db.prepare('UPDATE users SET name = ?, email = ? WHERE id = ?').run(newName, newEmail, req.user.id);

  const user = { id: req.user.id, name: newName, email: newEmail, role: req.user.role };
  const token = jwt.sign(user, process.env.JWT_SECRET, { expiresIn: '7d' });
  res.json({ user, token }); // fresh token since name/email changed
});

// PATCH /api/users/me/password — change your own password
router.patch('/me/password', requireAuth, (req, res) => {
  const { current_password, new_password } = req.body;
  if (!current_password || !new_password) {
    return res.status(400).json({ error: 'current_password and new_password are required' });
  }
  if (new_password.length < 8) {
    return res.status(400).json({ error: 'New password must be at least 8 characters' });
  }

  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!bcrypt.compareSync(current_password, row.password_hash)) {
    return res.status(401).json({ error: 'Current password is incorrect' });
  }

  const password_hash = bcrypt.hashSync(new_password, 10);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(password_hash, req.user.id);
  res.json({ ok: true });
});

module.exports = router;
