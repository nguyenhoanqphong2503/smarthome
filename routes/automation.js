// routes/automation.js
const express = require('express');
const router  = express.Router();
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { getRules, getRuleById, toggleRule, addRule, deleteRule } = require('../config/automation');

// GET  /api/automation          — lấy tất cả rules
router.get('/', requireAuth, (req, res) => {
  res.json({ success: true, rules: getRules() });
});

// POST /api/automation          — tạo rule mới (admin only)
router.post('/', requireAuth, requireAdmin, (req, res) => {
  const { name, enabled, trigger, action } = req.body;
  if (!name || !trigger || !action)
    return res.status(400).json({ success: false, message: 'Thiếu thông tin rule' });
  const rule = addRule({ name, enabled: enabled !== false, trigger, action });
  res.status(201).json({ success: true, rule });
});

// PATCH /api/automation/:id/toggle — bật/tắt rule
router.patch('/:id/toggle', requireAuth, requireAdmin, (req, res) => {
  const rule = toggleRule(req.params.id, req.body.enabled);
  if (!rule) return res.status(404).json({ success: false, message: 'Rule không tồn tại' });
  res.json({ success: true, rule });
});

// DELETE /api/automation/:id
router.delete('/:id', requireAuth, requireAdmin, (req, res) => {
  const ok = deleteRule(req.params.id);
  if (!ok) return res.status(404).json({ success: false, message: 'Rule không tồn tại' });
  res.json({ success: true, message: 'Đã xóa rule' });
});

module.exports = router;
