// routes/auth.js
const express  = require('express');
const router   = express.Router();
const bcrypt   = require('bcryptjs');
const jwt      = require('jsonwebtoken');
const passport = require('passport');

const { users, usersByEmail, addLog }                  = require('../config/db');
const { sendOTP }                                      = require('../config/mailer');
const { storeOTP, verifyOTP, recordFail, recordSuccess,
        getStatus, createCaptcha, checkCaptcha }       = require('../config/otpStore');

const JWT_SECRET  = process.env.JWT_SECRET || 'smarthome_secret';

// ── Helpers ───────────────────────────────────────────────────────
function issueToken(user, res) {
  const token = jwt.sign(
    { id:user.id, username:user.username, email:user.email,
      name:user.name, role:user.role, avatar:user.avatar },
    JWT_SECRET, { expiresIn: '7d' }
  );
  res.cookie('token', token, {
    httpOnly:true, secure:process.env.NODE_ENV==='production',
    sameSite:'lax', maxAge:7*24*60*60*1000
  });
  return token;
}
function maskEmail(email) {
  const [u, d] = email.split('@');
  const m = u.length <= 3 ? u[0]+'***' : u.slice(0,2)+'***'+u.slice(-1);
  return `${m}@${d}`;
}

// ═══════════════════════════════════════════════════════════════════
// GET /api/auth/captcha  — Tạo CAPTCHA mới
// ═══════════════════════════════════════════════════════════════════
router.get('/captcha', (req, res) => {
  const { id, svg } = createCaptcha();
  res.json({ success:true, captchaId:id, svg });
});

// ═══════════════════════════════════════════════════════════════════
// POST /api/auth/login
// Body: { username, password, email, captchaId?, captchaInput? }
// Flow: xác thực → (captcha nếu cần) → gửi OTP về gmail
// ═══════════════════════════════════════════════════════════════════
router.post('/login', async (req, res) => {
  const { username, password, email, captchaId, captchaInput } = req.body;

  if (!username || !password || !email)
    return res.status(400).json({ success:false, message:'Vui lòng điền đầy đủ thông tin' });

  const ukey = username.toLowerCase().trim();
  const status = getStatus(ukey);

  // Nếu đang bị khóa
  if (status.locked)
    return res.status(429).json({ success:false, message:status.message, locked:true, remaining:status.remaining });

  // Nếu đã sai >= 3 lần → bắt buộc captcha
  if (status.needCaptcha) {
    if (!captchaId || !captchaInput)
      return res.status(400).json({ success:false, message:'Vui lòng nhập mã CAPTCHA', needCaptcha:true, captchaRequired:true });
    if (!checkCaptcha(captchaId, captchaInput))
      return res.status(400).json({ success:false, message:'Mã CAPTCHA không đúng, vui lòng thử lại', needCaptcha:true, captchaInvalid:true });
  }

  // Tìm user theo username
  const user = users.get(ukey);
  if (!user) {
    const st = recordFail(ukey);
    addLog(ukey, 'LOGIN_FAIL', 'system', 'username not found');
    return res.status(401).json({
      success:false, message:'Tên tài khoản không tồn tại',
      failCount:st.count, needCaptcha:st.needCaptcha
    });
  }

  // Kiểm tra email khớp với tài khoản
  if (user.email.toLowerCase() !== email.toLowerCase().trim()) {
    const st = recordFail(ukey);
    addLog(ukey, 'LOGIN_FAIL', 'system', 'email mismatch');
    return res.status(401).json({
      success:false, message:'Gmail không khớp với tài khoản này',
      failCount:st.count, needCaptcha:st.needCaptcha
    });
  }

  if (!user.active)
    return res.status(403).json({ success:false, message:'Tài khoản chưa được kích hoạt hoặc đã bị khóa' });

  // Kiểm tra mật khẩu
  const isMatch = await bcrypt.compare(password, user.password);
  if (!isMatch) {
    const st = recordFail(ukey);
    addLog(ukey, 'LOGIN_FAIL', 'system', `attempt #${st.count}`);
    if (st.locked)
      return res.status(429).json({ success:false, message:st.message, locked:true, remaining:st.remaining });
    return res.status(401).json({
      success:false,
      message:`Mật khẩu không đúng.${st.count>=2?' ('+st.count+' lần sai)':''}`,
      failCount:st.count, needCaptcha:st.needCaptcha
    });
  }

  // ✅ Đúng → gửi OTP về Gmail
  const otp = storeOTP(user.email);
  let emailSent = false;
  try {
    await sendOTP(user.email, user.name, otp);
    emailSent = true;
  } catch (err) {
    console.error('❌ Gửi email lỗi:', err.message);
    console.log(`📟 [DEV] OTP đăng nhập → ${user.email}: ${otp}`);
  }

  addLog(ukey, 'OTP_SENT', 'system', user.email);
  res.json({
    success:    true,
    message:    emailSent ? `Mã OTP đã gửi đến ${maskEmail(user.email)}` : '[DEV] Xem OTP trong console',
    maskedEmail: maskEmail(user.email),
    emailSent,
    ...(process.env.NODE_ENV !== 'production' && !emailSent ? { devOtp:otp } : {})
  });
});

// ═══════════════════════════════════════════════════════════════════
// POST /api/auth/verify-otp
// Body: { username, otp }
// Sau khi nhập OTP đúng → phát JWT (dashboard sẽ hiện "Tôi không phải robot")
// ═══════════════════════════════════════════════════════════════════
router.post('/verify-otp', (req, res) => {
  const { username, otp } = req.body;
  if (!username || !otp)
    return res.status(400).json({ success:false, message:'Thiếu thông tin' });

  const user = users.get(username.toLowerCase().trim());
  if (!user)
    return res.status(404).json({ success:false, message:'Tài khoản không tồn tại' });

  const result = verifyOTP(user.email, otp);
  if (!result.ok)
    return res.status(401).json({ success:false, message:result.reason });

  // OTP đúng nhưng chưa phát JWT — cần qua bước "không phải robot"
  // Trả về token tạm (chỉ dùng để xác nhận robot step)
  const tempToken = jwt.sign(
    { id:user.id, username:user.username, email:user.email,
      name:user.name, role:user.role, step:'robot_check' },
    JWT_SECRET, { expiresIn:'10m' }
  );

  res.json({ success:true, message:'OTP hợp lệ! Vui lòng xác nhận bước cuối.', tempToken });
});

// ═══════════════════════════════════════════════════════════════════
// POST /api/auth/confirm-human
// Body: { tempToken } — Xác nhận "Tôi không phải robot" → phát JWT thật
// ═══════════════════════════════════════════════════════════════════
router.post('/confirm-human', (req, res) => {
  const { tempToken } = req.body;
  if (!tempToken)
    return res.status(400).json({ success:false, message:'Thiếu token xác nhận' });

  let payload;
  try {
    payload = jwt.verify(tempToken, JWT_SECRET);
  } catch {
    return res.status(401).json({ success:false, message:'Token hết hạn, vui lòng đăng nhập lại' });
  }

  if (payload.step !== 'robot_check')
    return res.status(400).json({ success:false, message:'Token không hợp lệ' });

  const user = users.get(payload.username);
  if (!user)
    return res.status(404).json({ success:false, message:'Tài khoản không tồn tại' });

  user.lastLogin = new Date().toISOString();
  recordSuccess(payload.username);
  const token = issueToken(user, res);
  addLog(user.username, 'LOGIN_SUCCESS', 'system', 'human confirmed');

  res.json({
    success:true, message:'Đăng nhập thành công!', token,
    user:{ id:user.id, username:user.username, email:user.email,
           name:user.name, role:user.role, avatar:user.avatar }
  });
});

// ═══════════════════════════════════════════════════════════════════
// POST /api/auth/resend-otp
// ═══════════════════════════════════════════════════════════════════
router.post('/resend-otp', async (req, res) => {
  const { username } = req.body;
  const user = users.get(username?.toLowerCase()?.trim());
  if (!user) return res.status(404).json({ success:false, message:'Tài khoản không tồn tại' });

  const otp = storeOTP(user.email);
  let emailSent = false;
  try { await sendOTP(user.email, user.name, otp); emailSent = true; }
  catch { console.log(`📟 [DEV] OTP resend → ${user.email}: ${otp}`); }

  res.json({
    success:true, emailSent,
    message: emailSent ? `Đã gửi OTP mới đến ${maskEmail(user.email)}` : '[DEV] Xem console',
    ...(process.env.NODE_ENV !== 'production' && !emailSent ? { devOtp:otp } : {})
  });
});

// ═══════════════════════════════════════════════════════════════════
// POST /api/auth/register
// Body: { name, username, password, confirmPassword, email }
// → Kiểm tra → Lưu user (chưa active) → Gửi OTP về Gmail
// ═══════════════════════════════════════════════════════════════════
router.post('/register', async (req, res) => {
  const { name, username, password, confirmPassword, email } = req.body;

  // Validate
  if (!name || !username || !password || !confirmPassword || !email)
    return res.status(400).json({ success:false, message:'Vui lòng điền đầy đủ tất cả các trường' });

  if (username.length < 3 || username.length > 30)
    return res.status(400).json({ success:false, message:'Tên tài khoản từ 3-30 ký tự' });

  if (!/^[a-zA-Z0-9_.]+$/.test(username))
    return res.status(400).json({ success:false, message:'Tên tài khoản chỉ gồm chữ cái, số, dấu _ và .' });

  if (password.length < 8)
    return res.status(400).json({ success:false, message:'Mật khẩu tối thiểu 8 ký tự' });

  if (password !== confirmPassword)
    return res.status(400).json({ success:false, message:'Mật khẩu xác nhận không khớp' });

  if (!email.includes('@'))
    return res.status(400).json({ success:false, message:'Email không hợp lệ' });

  const ukey = username.toLowerCase().trim();
  const ekey = email.toLowerCase().trim();

  if (users.has(ukey))
    return res.status(409).json({ success:false, message:'Tên tài khoản đã được sử dụng' });

  if (usersByEmail.has(ekey))
    return res.status(409).json({ success:false, message:'Email này đã được đăng ký' });

  // Tạo user (chưa active)
  const hash = await bcrypt.hash(password, 12);
  const newUser = {
    id:        'usr_' + Date.now(),
    username:  ukey,
    email:     ekey,
    name:      name.trim(),
    password:  hash,
    role:      'user',
    avatar:    null,
    provider:  'local',
    createdAt: new Date().toISOString(),
    lastLogin: null,
    active:    false,         // ← chờ xác minh OTP
    emailVerified: false
  };
  users.set(ukey, newUser);
  usersByEmail.set(ekey, newUser);

  // Gửi OTP về Gmail người dùng
  const otp = storeOTP(ekey);
  let emailSent = false;
  try {
    await sendOTP(newUser.email, newUser.name, otp);
    emailSent = true;
    console.log(`📧 OTP đăng ký → ${newUser.email}`);
  } catch (err) {
    console.error('❌ Gửi email lỗi:', err.message);
    console.log(`📟 [DEV] OTP đăng ký → ${newUser.email}: ${otp}`);
  }

  addLog(ukey, 'REGISTER_PENDING', 'system', 'awaiting email OTP');
  res.status(201).json({
    success:     true,
    message:     emailSent
      ? `Mã OTP xác minh đã gửi đến ${maskEmail(ekey)}. Vui lòng kiểm tra hộp thư Gmail!`
      : '[DEV] Xem OTP trong console server',
    username:    ukey,
    maskedEmail: maskEmail(ekey),
    emailSent,
    ...(process.env.NODE_ENV !== 'production' && !emailSent ? { devOtp:otp } : {})
  });
});

// ═══════════════════════════════════════════════════════════════════
// POST /api/auth/verify-register
// Body: { username, otp } → Kích hoạt tài khoản → phát JWT
// ═══════════════════════════════════════════════════════════════════
router.post('/verify-register', (req, res) => {
  const { username, otp } = req.body;
  if (!username || !otp)
    return res.status(400).json({ success:false, message:'Thiếu thông tin' });

  const user = users.get(username.toLowerCase().trim());
  if (!user)
    return res.status(404).json({ success:false, message:'Tài khoản không tồn tại' });

  const result = verifyOTP(user.email, otp);
  if (!result.ok)
    return res.status(401).json({ success:false, message:result.reason });

  // Kích hoạt tài khoản
  user.active = true;
  user.emailVerified = true;
  user.lastLogin = new Date().toISOString();
  const token = issueToken(user, res);
  addLog(user.username, 'REGISTER_VERIFIED', 'system', 'email confirmed');

  res.json({
    success:true, message:'Đăng ký thành công! Tài khoản đã được kích hoạt.',
    token, user:{ id:user.id, username:user.username, email:user.email, name:user.name, role:user.role }
  });
});

// ── Google OAuth ──────────────────────────────────────────────────
router.get('/google', passport.authenticate('google', { scope:['profile','email'] }));
router.get('/google/callback',
  passport.authenticate('google', { failureRedirect:'/login.html?error=google' }),
  (req, res) => {
    issueToken(req.user, res);
    addLog(req.user.username||req.user.email, 'LOGIN_SUCCESS', 'system', 'google-oauth');
    res.redirect(req.user.role==='admin' ? '/dashboard.html' : '/user.html');
  }
);

// ── Logout / Me ───────────────────────────────────────────────────
router.post('/logout', (req, res) => {
  res.clearCookie('token');
  res.json({ success:true });
});
router.get('/me', require('../middleware/auth').requireAuth, (req, res) => {
  res.json({ success:true, user:req.user });
});
router.get('/recaptcha-key', (req, res) => {
  res.json({ siteKey:process.env.RECAPTCHA_SITE_KEY||'' });
});

module.exports = router;
