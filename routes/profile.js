// routes/profile.js — Quản lý tài khoản cá nhân
const express  = require('express');
const router   = express.Router();
const bcrypt   = require('bcryptjs');
const { requireAuth } = require('../middleware/auth');
const { users, addLog } = require('../config/db');

// ── GET /api/profile ──────────────────────────────────────────────
router.get('/', requireAuth, (req, res) => {
  const user = users.get(req.user.email);
  if (!user) return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản' });
  res.json({
    success: true,
    user: {
      id: user.id, email: user.email, name: user.name,
      role: user.role, avatar: user.avatar, provider: user.provider,
      createdAt: user.createdAt, lastLogin: user.lastLogin
    }
  });
});

// ── PATCH /api/profile/name ───────────────────────────────────────
router.patch('/name', requireAuth, (req, res) => {
  const { name } = req.body;
  if (!name || name.trim().length < 2)
    return res.status(400).json({ success: false, message: 'Tên tối thiểu 2 ký tự' });

  const user = users.get(req.user.email);
  if (!user) return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản' });

  user.name = name.trim();
  addLog(user.email, 'UPDATE_NAME', 'profile', name.trim());
  res.json({ success: true, message: 'Đã cập nhật tên', name: user.name });
});

// ── POST /api/profile/change-password ────────────────────────────
router.post('/change-password', requireAuth, async (req, res) => {
  const { currentPassword, newPassword } = req.body;

  if (!currentPassword || !newPassword)
    return res.status(400).json({ success: false, message: 'Vui lòng nhập đầy đủ thông tin' });

  if (newPassword.length < 8)
    return res.status(400).json({ success: false, message: 'Mật khẩu mới tối thiểu 8 ký tự' });

  const user = users.get(req.user.email);
  if (!user) return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản' });

  if (user.provider !== 'local')
    return res.status(400).json({ success: false, message: 'Tài khoản Google không thể đổi mật khẩu tại đây' });

  const isMatch = await bcrypt.compare(currentPassword, user.password);
  if (!isMatch)
    return res.status(401).json({ success: false, message: 'Mật khẩu hiện tại không đúng' });

  user.password = await bcrypt.hash(newPassword, 12);
  addLog(user.email, 'CHANGE_PASSWORD', 'profile', 'success');

  res.json({ success: true, message: 'Đổi mật khẩu thành công! Vui lòng đăng nhập lại.' });
});

// ── POST /api/profile/forgot-password ────────────────────────────
// Gửi OTP để reset mật khẩu (không cần đăng nhập)
router.post('/forgot-password', async (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ success: false, message: 'Thiếu email' });

  const user = users.get(email.toLowerCase().trim());

  // Luôn trả 200 để tránh email enumeration
  if (!user || user.provider !== 'local') {
    return res.json({ success: true, message: 'Nếu email tồn tại, chúng tôi đã gửi OTP đặt lại mật khẩu.' });
  }

  const { storeOTP } = require('../config/otpStore');
  const { sendOTP }  = require('../config/mailer');
  const otp = storeOTP(user.email);

  try {
    await sendOTP(user.email, user.name, otp);
  } catch (e) {
    console.log(`📟 [DEV] Forgot-pw OTP for ${user.email}: ${otp}`);
  }

  addLog(user.email, 'FORGOT_PASSWORD', 'system', user.email);
  res.json({ success: true, message: 'Nếu email tồn tại, chúng tôi đã gửi OTP đặt lại mật khẩu.' });
});

// ── POST /api/profile/reset-password ─────────────────────────────
router.post('/reset-password', async (req, res) => {
  const { email, otp, newPassword } = req.body;
  if (!email || !otp || !newPassword)
    return res.status(400).json({ success: false, message: 'Thiếu thông tin' });
  if (newPassword.length < 8)
    return res.status(400).json({ success: false, message: 'Mật khẩu mới tối thiểu 8 ký tự' });

  const { verifyOTP } = require('../config/otpStore');
  const result = verifyOTP(email, otp);
  if (!result.ok)
    return res.status(401).json({ success: false, message: result.reason });

  const user = users.get(email.toLowerCase().trim());
  if (!user) return res.status(404).json({ success: false, message: 'Người dùng không tồn tại' });

  user.password = await bcrypt.hash(newPassword, 12);
  addLog(user.email, 'RESET_PASSWORD', 'system', 'success');

  res.json({ success: true, message: 'Đặt lại mật khẩu thành công! Vui lòng đăng nhập.' });
});

module.exports = router;
