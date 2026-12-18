const express = require('express');
const db = require('./db');
const { requireAuth } = require('./middleware/auth');
const kas = require('./rwKas');
const { migrateRwMirror } = require('./rwMirror');
const sync = require('./rwKasSync');

migrateRwMirror(db); kas.migrateRwKas(db); sync.migrateKasSync(db);
const router = express.Router();
router.use(requireAuth, (req, res, next) => {
  if (!['finance','owner','admin'].includes(String(req.user.role).toLowerCase())) return res.sendStatus(403);
  next();
});
const handle = fn => (req,res) => {
  try { res.json(fn(req)); } catch (e) { res.status(e.status || 400).json({ error: e.message }); }
};
router.get('/', handle(() => kas.kasList(db)));
router.get('/running', handle(() => kas.kasRunning(db)));
router.get('/sync-status', handle(() => db.prepare('SELECT * FROM rw_kas_sync_status WHERE id=1').get() || {}));
router.post('/sync', async (req,res) => {
  try { res.json(await sync.runKasSync(db)); } catch (e) { res.status(400).json({ error: e.message }); }
});
router.post('/', handle(req => kas.kasReport(db, kas.createTopup(db, req.body))));
router.get('/:id', handle(req => kas.kasReport(db, req.params.id)));
router.put('/:id', handle(req => { kas.saveSettings(db, req.params.id, req.body); return kas.kasReport(db, req.params.id); }));
module.exports = router;
