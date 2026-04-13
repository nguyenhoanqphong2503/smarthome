// config/otpStore.js
const crypto = require('crypto');

const otpStore      = new Map(); // email → { otp, expiresAt, used, wrongAttempts }
const loginAttempts = new Map(); // username → { count, lockedUntil }

const OTP_EXPIRES_MS = (parseInt(process.env.OTP_EXPIRES_MINUTES) || 5) * 60 * 1000;
const MAX_FAIL       = parseInt(process.env.MAX_LOGIN_ATTEMPTS)    || 3;
const LOCKOUT_MS     = (parseInt(process.env.LOCKOUT_MINUTES)      || 15) * 60 * 1000;

// ── Tạo & lưu OTP ────────────────────────────────────────────────
function generateOTP() {
  return String(100000 + crypto.randomInt(900000));
}
function storeOTP(email) {
  const otp = generateOTP();
  otpStore.set(email.toLowerCase(), {
    otp, expiresAt: Date.now() + OTP_EXPIRES_MS,
    used: false, wrongAttempts: 0
  });
  console.log(`🔑 OTP [${email}]: ${otp}`);
  return otp;
}

// ── Xác thực OTP ─────────────────────────────────────────────────
function verifyOTP(email, input) {
  const key = email.toLowerCase();
  const rec = otpStore.get(key);
  if (!rec)       return { ok:false, reason:'Mã OTP không tồn tại. Vui lòng yêu cầu mã mới.' };
  if (rec.used)   return { ok:false, reason:'Mã OTP đã được sử dụng rồi.' };
  if (Date.now() > rec.expiresAt) {
    otpStore.delete(key);
    return { ok:false, reason:'Mã OTP đã hết hạn. Vui lòng yêu cầu mã mới.' };
  }
  rec.wrongAttempts++;
  if (rec.otp !== String(input).trim()) {
    if (rec.wrongAttempts >= 3) {
      otpStore.delete(key);
      return { ok:false, reason:'Nhập sai 3 lần. Mã OTP đã bị hủy, vui lòng yêu cầu mã mới.' };
    }
    return { ok:false, reason:`Mã OTP không đúng. Còn ${3 - rec.wrongAttempts} lần thử.` };
  }
  rec.used = true;
  otpStore.delete(key);
  return { ok:true };
}

// ── Brute-force tracker (theo username) ──────────────────────────
function recordFail(username) {
  const key = username.toLowerCase();
  const now = Date.now();
  let rec = loginAttempts.get(key) || { count:0, lockedUntil:0 };
  if (rec.lockedUntil && now > rec.lockedUntil) rec = { count:0, lockedUntil:0 };
  rec.count++;
  if (rec.count >= MAX_FAIL + 3) rec.lockedUntil = now + LOCKOUT_MS;
  loginAttempts.set(key, rec);
  return getStatus(username);
}
function recordSuccess(username) { loginAttempts.delete(username.toLowerCase()); }

function getStatus(username) {
  const key = username.toLowerCase();
  const rec = loginAttempts.get(key) || { count:0, lockedUntil:0 };
  const now = Date.now();
  if (rec.lockedUntil && now < rec.lockedUntil) {
    const remaining = Math.ceil((rec.lockedUntil - now) / 60000);
    return { locked:true, count:rec.count, remaining,
      needCaptcha:true,
      message:`Tài khoản bị khóa ${remaining} phút nữa.` };
  }
  return {
    locked:      false,
    count:       rec.count,
    remaining:   0,
    needCaptcha: rec.count >= MAX_FAIL,   // sai >= 3 → hiện captcha
    message:     rec.count > 0 ? `Đã sai ${rec.count} lần.` : ''
  };
}

// ── CAPTCHA Engine (SVG số ngẫu nhiên) ───────────────────────────
const captchaStore = new Map(); // id → { text, expiresAt }
setInterval(() => {
  const now = Date.now();
  for (const [id, c] of captchaStore) if (now > c.expiresAt) captchaStore.delete(id);
}, 5 * 60 * 1000);

function createCaptcha() {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let text = '';
  for (let i = 0; i < 6; i++) text += chars[crypto.randomInt(chars.length)];
  const id = crypto.randomBytes(16).toString('hex');
  captchaStore.set(id, { text, expiresAt: Date.now() + 5 * 60 * 1000 });
  return { id, svg: buildSVG(text) };
}

function checkCaptcha(id, input) {
  const rec = captchaStore.get(id);
  if (!rec || Date.now() > rec.expiresAt) { captchaStore.delete(id); return false; }
  captchaStore.delete(id); // dùng 1 lần
  return rec.text.toUpperCase() === input.toUpperCase().trim();
}

function buildSVG(text) {
  const W=200, H=56;
  const rnd=(a,b)=>Math.floor(Math.random()*(b-a+1))+a;
  const bg=`hsl(${rnd(200,250)},${rnd(25,40)}%,${rnd(10,18)}%)`;
  let noise='';
  for(let i=0;i<5;i++){
    const c=`hsla(${rnd(0,360)},60%,65%,0.3)`;
    noise+=`<line x1="${rnd(0,W)}" y1="${rnd(0,H)}" x2="${rnd(0,W)}" y2="${rnd(0,H)}" stroke="${c}" stroke-width="${rnd(1,2)}"/>`;
  }
  for(let i=0;i<25;i++)
    noise+=`<circle cx="${rnd(0,W)}" cy="${rnd(0,H)}" r="${rnd(1,2)}" fill="rgba(255,255,255,.1)"/>`;
  let chars='';
  const cw=(W-20)/6;
  for(let i=0;i<text.length;i++){
    const x=10+i*cw+rnd(2,cw-10), y=rnd(30,42), a=rnd(-18,18), sz=rnd(22,30);
    const fc=`hsl(${rnd(160,220)},80%,72%)`;
    chars+=`<text x="${x}" y="${y}" transform="rotate(${a},${x},${y})"
      font-family="'Courier New',monospace" font-size="${sz}"
      font-weight="${Math.random()>.5?700:600}" fill="${fc}">${text[i]}</text>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <rect width="${W}" height="${H}" rx="8" fill="${bg}"/>${noise}${chars}</svg>`;
}

// Dọn OTP hết hạn mỗi 10 phút
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of otpStore) if (now > v.expiresAt) otpStore.delete(k);
}, 10 * 60 * 1000);

module.exports = { storeOTP, verifyOTP, recordFail, recordSuccess, getStatus, createCaptcha, checkCaptcha };
