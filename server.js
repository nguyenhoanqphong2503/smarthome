// server.js — Smart Home IoT v5 (Production-ready + MQTT)
require('dotenv').config();

const express      = require('express');
const session      = require('express-session');
const helmet       = require('helmet');
const cors         = require('cors');
const rateLimit    = require('express-rate-limit');
const morgan       = require('morgan');
const http         = require('http');
const WebSocket    = require('ws');
const path         = require('path');
const cookieParser = require('cookie-parser');

const passport         = require('./config/passport');
const { initDB, sensorData, deviceState } = require('./config/db');
const { startAutomation }                 = require('./config/automation');
const { startMQTT, getMQTTStatus }        = require('./config/mqtt');

const app    = express();
const server = http.createServer(app);

// ─── Production: Trust proxy (Render/Heroku dùng reverse proxy) ──
app.set('trust proxy', 1);

// ─── WebSocket ────────────────────────────────────────────────────
const wss = new WebSocket.Server({ server, path: '/ws' });

wss.on('connection', (ws, req) => {
  console.log('🔌 WS client connected from', req.socket.remoteAddress);
  ws.send(JSON.stringify({
    type:    'INIT',
    devices: Object.values(deviceState),
    sensors: sensorData,
    mqtt:    getMQTTStatus()
  }));
  ws.on('close', () => console.log('🔌 WS disconnected'));
  ws.on('error', err => console.error('WS error:', err.message));
});

// Broadcast sensor + device updates mỗi 5s (giữ dashboard live)
setInterval(() => {
  if (!wss.clients.size) return;
  const payload = JSON.stringify({ type: 'SENSOR_UPDATE', sensors: sensorData });
  wss.clients.forEach(c => { if (c.readyState === WebSocket.OPEN) c.send(payload); });
}, 5000);

// ─── CORS ─────────────────────────────────────────────────────────
const ALLOWED_ORIGINS = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(',').map(s => s.trim())
  : ['http://localhost:3000', 'http://127.0.0.1:3000'];

app.use(cors({
  origin: (origin, cb) => {
    // Cho phép requests không có origin (mobile app, Postman, ESP32)
    if (!origin) return cb(null, true);
    if (ALLOWED_ORIGINS.includes(origin) || ALLOWED_ORIGINS.includes('*'))
      return cb(null, true);
    cb(new Error('CORS blocked: ' + origin));
  },
  credentials: true
}));

// ─── Security Headers ─────────────────────────────────────────────
app.use(helmet({
  contentSecurityPolicy: false, // Tắt CSP vì dùng inline scripts
  crossOriginEmbedderPolicy: false
}));

// ─── Logging ──────────────────────────────────────────────────────
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));
app.use(cookieParser());
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// ─── Session ──────────────────────────────────────────────────────
app.use(session({
  secret:            process.env.SESSION_SECRET || 'change_this_in_production',
  resave:            false,
  saveUninitialized: false,
  cookie: {
    secure:   process.env.NODE_ENV === 'production', // HTTPS on Render
    httpOnly: true,
    sameSite: 'lax',
    maxAge:   7 * 24 * 60 * 60 * 1000
  }
}));
app.use(passport.initialize());
app.use(passport.session());

// ─── Rate Limiters ────────────────────────────────────────────────
const makeLimit = (windowMin, max, msg) => rateLimit({
  windowMs: windowMin * 60 * 1000, max,
  standardHeaders: true, legacyHeaders: false,
  message: { success: false, message: msg }
});

app.use('/api/',                        makeLimit(1,   150, 'Rate limit exceeded'));
app.use('/api/auth/login',              makeLimit(15,  20,  'Quá nhiều lần đăng nhập, thử lại sau 15 phút'));
app.use('/api/auth/register',           makeLimit(60,  5,   'Quá nhiều lần đăng ký'));
app.use('/api/auth/resend-otp',         makeLimit(10,  5,   'Quá nhiều lần gửi OTP'));
app.use('/api/auth/verify-otp',         makeLimit(10,  15,  'Quá nhiều lần thử OTP'));
app.use('/api/auth/verify-register',    makeLimit(10,  10,  'Quá nhiều lần xác minh'));
app.use('/api/profile/forgot-password', makeLimit(60,  3,   'Quá nhiều lần quên mật khẩu'));

// ─── Attach wss đến request ───────────────────────────────────────
app.use((req, res, next) => { req.wss = wss; next(); });

// ─── Static files ─────────────────────────────────────────────────
app.use(express.static(path.join(__dirname, 'public')));

// ─── Routes ───────────────────────────────────────────────────────
app.use('/api/auth',       require('./routes/auth'));
app.use('/api/devices',    require('./routes/devices'));
app.use('/api/profile',    require('./routes/profile'));
app.use('/api/automation', require('./routes/automation'));
app.use('/auth',           require('./routes/auth'));  // Google OAuth callback

// Health check (Render ping mỗi 15 phút)
app.get('/health', (req, res) => {
  res.json({
    status:    'ok',
    uptime:    process.uptime(),
    timestamp: new Date().toISOString(),
    mqtt:      getMQTTStatus(),
    clients:   wss.clients.size
  });
});

// Default → login
app.get('/', (req, res) => res.redirect('/login.html'));

// ─── 404 / Error handlers ─────────────────────────────────────────
app.use('/api/', (req, res) =>
  res.status(404).json({ success: false, message: `${req.method} ${req.path} không tồn tại` }));

app.use((err, req, res, next) => {
  console.error('❌', err.message);
  res.status(500).json({ success: false, message: 'Lỗi server nội bộ' });
});

// ─── Khởi động ────────────────────────────────────────────────────
const PORT = parseInt(process.env.PORT) || 3000;

initDB().then(() => {
  startMQTT(wss);        // MQTT bridge (tự bỏ qua nếu chưa cấu hình)
  startAutomation(wss);  // Automation engine

  server.listen(PORT, '0.0.0.0', () => {
    console.log('\n🏠 Smart Home IoT — Production Server');
    console.log('════════════════════════════════════════');
    console.log(`🌐  Port     : ${PORT}`);
    console.log(`🔒  Env      : ${process.env.NODE_ENV || 'development'}`);
    console.log(`📡  MQTT     : ${getMQTTStatus().connected ? '✅ Connected' : '⚠️  ' + getMQTTStatus().reason}`);
    console.log('════════════════════════════════════════\n');
  });
});
