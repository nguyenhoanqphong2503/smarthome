// config/mailer.js — Gmail SMTP gửi mã OTP
const nodemailer = require('nodemailer');

// Tạo transporter Gmail SMTP
const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.GMAIL_USER,
    pass: process.env.GMAIL_APP_PASSWORD   // App Password 16 ký tự
  }
});

// Xác minh kết nối khi khởi động (không crash nếu chưa cấu hình)
transporter.verify((err) => {
  if (err) {
    console.warn('⚠️  Gmail SMTP chưa cấu hình:', err.message);
    console.warn('   → Điền GMAIL_USER và GMAIL_APP_PASSWORD vào file .env');
  } else {
    console.log('✅ Gmail SMTP sẵn sàng:', process.env.GMAIL_USER);
  }
});

// ─── Template email OTP ─────────────────────────────────────────
function buildOTPEmail(name, otp, expiresMin) {
  return {
    subject: `[Smart Home] Mã xác thực OTP của bạn: ${otp}`,
    html: `
<!DOCTYPE html>
<html lang="vi">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#0d1117;font-family:'Segoe UI',sans-serif;">
  <div style="max-width:480px;margin:40px auto;background:#161b22;border:1px solid #30363d;border-radius:16px;overflow:hidden;">
    <!-- Header -->
    <div style="background:linear-gradient(135deg,#1d72e8,#7c3aed);padding:28px 32px;text-align:center;">
      <div style="font-size:36px;margin-bottom:8px;">🏠</div>
      <h1 style="margin:0;color:#fff;font-size:22px;font-weight:700;letter-spacing:.02em;">Smart Home IoT</h1>
      <p style="margin:4px 0 0;color:rgba(255,255,255,.75);font-size:13px;">Hệ thống nhà thông minh ESP32</p>
    </div>

    <!-- Body -->
    <div style="padding:32px;">
      <p style="color:#8b949e;font-size:14px;margin:0 0 16px;">Xin chào <strong style="color:#e6edf3;">${name}</strong>,</p>
      <p style="color:#8b949e;font-size:14px;margin:0 0 24px;">
        Mã xác thực OTP (One-Time Password) để đăng nhập vào hệ thống Smart Home của bạn là:
      </p>

      <!-- OTP Box -->
      <div style="background:#0d1117;border:2px dashed #1d72e8;border-radius:12px;padding:24px;text-align:center;margin:0 0 24px;">
        <div style="letter-spacing:.35em;font-size:40px;font-weight:700;color:#4d9ef7;font-family:'Courier New',monospace;">
          ${otp}
        </div>
        <div style="color:#8b949e;font-size:12px;margin-top:10px;">
          ⏱ Mã có hiệu lực trong <strong style="color:#fbbf24;">${expiresMin} phút</strong>
        </div>
      </div>

      <!-- Warning -->
      <div style="background:rgba(244,63,94,.08);border:1px solid rgba(244,63,94,.25);border-radius:8px;padding:12px 14px;margin-bottom:24px;">
        <p style="color:#f87171;font-size:12px;margin:0;line-height:1.6;">
          🔒 <strong>Lưu ý bảo mật:</strong> Không chia sẻ mã này với bất kỳ ai. 
          Smart Home sẽ không bao giờ hỏi mã OTP qua điện thoại hoặc tin nhắn.
          Nếu bạn không yêu cầu đăng nhập, hãy bỏ qua email này.
        </p>
      </div>

      <!-- Steps -->
      <p style="color:#8b949e;font-size:13px;margin:0 0 8px;">Các bước tiếp theo:</p>
      <ol style="color:#8b949e;font-size:13px;padding-left:18px;line-height:2;">
        <li>Quay lại trang đăng nhập Smart Home</li>
        <li>Nhập mã OTP <strong style="color:#e6edf3;">${otp}</strong> vào ô xác thực</li>
        <li>Nhấn <strong style="color:#4d9ef7;">Xác nhận</strong> để vào hệ thống</li>
      </ol>
    </div>

    <!-- Footer -->
    <div style="border-top:1px solid #30363d;padding:16px 32px;display:flex;align-items:center;justify-content:space-between;">
      <span style="color:#484f58;font-size:11px;">Smart Home IoT — ESP32 Dashboard</span>
      <span style="color:#484f58;font-size:11px;">${new Date().toLocaleString('vi-VN')}</span>
    </div>
  </div>
</body>
</html>`
  };
}

// ─── Hàm gửi OTP ────────────────────────────────────────────────
async function sendOTP(toEmail, name, otp) {
  const expiresMin = parseInt(process.env.OTP_EXPIRES_MINUTES) || 5;
  const { subject, html } = buildOTPEmail(name, otp, expiresMin);

  const info = await transporter.sendMail({
    from: `"${process.env.GMAIL_FROM_NAME || 'Smart Home IoT'}" <${process.env.GMAIL_USER}>`,
    to: toEmail,
    subject,
    html
  });

  console.log(`📧 OTP sent to ${toEmail} — MessageID: ${info.messageId}`);
  return info;
}

module.exports = { sendOTP };
