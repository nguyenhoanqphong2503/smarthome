// middleware/auth.js
const jwt = require('jsonwebtoken');

function requireAuth(req, res, next) {
  const token = req.cookies?.token || req.headers.authorization?.split(' ')[1];
  if (!token) {
    if (req.path.startsWith('/api/')) return res.status(401).json({ success:false, message:'Chưa đăng nhập' });
    return res.redirect('/login.html');
  }
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'smarthome_secret');
    if (decoded.step === 'robot_check')
      return res.status(401).json({ success:false, message:'Chưa hoàn tất xác nhận' });
    req.user = decoded;
    next();
  } catch {
    res.clearCookie('token');
    if (req.path.startsWith('/api/')) return res.status(401).json({ success:false, message:'Token hết hạn' });
    return res.redirect('/login.html');
  }
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    if (req.path.startsWith('/api/')) return res.status(403).json({ success:false, message:'Cần quyền Admin' });
    return res.redirect('/login.html');
  }
  next();
}

function requireDevicePermission(req, res, next) {
  if (req.user.role === 'admin') return next();
  const { id } = req.body;
  const { deviceState } = require('../config/db');
  const device = deviceState[id];
  if (!device || !['light','fan'].includes(device.type))
    return res.status(403).json({ success:false, message:'Không có quyền điều khiển thiết bị này' });
  next();
}

module.exports = { requireAuth, requireAdmin, requireDevicePermission };
