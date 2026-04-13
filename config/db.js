// config/db.js — Database in-memory (thay bằng MongoDB/MySQL khi deploy)
const bcrypt = require('bcryptjs');

// ─── USER STORE ───────────────────────────────────────────────────
// Key: username (tên tài khoản tự đặt, lowercase)
const users     = new Map();  // key: username
const usersByEmail = new Map(); // key: email (để lookup nhanh)

async function initDB() {
  // ── Admin mặc định ──
  const adminHash = await bcrypt.hash(process.env.ADMIN_PASSWORD || 'Admin@123456', 12);
  const admin = {
    id:        'usr_admin_001',
    username:  'admin',                          // tên tài khoản tự đặt
    email:     process.env.ADMIN_EMAIL || 'admin@smarthome.local',
    name:      'Quản trị viên',
    password:  adminHash,
    role:      'admin',
    avatar:    null,
    provider:  'local',
    createdAt: new Date().toISOString(),
    lastLogin: null,
    active:    true,
    emailVerified: true
  };
  users.set(admin.username, admin);
  usersByEmail.set(admin.email, admin);

  // ── User demo ──
  const userHash = await bcrypt.hash('User@123456', 12);
  const demo = {
    id:        'usr_user_001',
    username:  'user1',
    email:     'user@smarthome.local',
    name:      'Thành viên Demo',
    password:  userHash,
    role:      'user',
    avatar:    null,
    provider:  'local',
    createdAt: new Date().toISOString(),
    lastLogin: null,
    active:    true,
    emailVerified: true
  };
  users.set(demo.username, demo);
  usersByEmail.set(demo.email, demo);

  console.log('✅ DB initialized');
  console.log('   Admin: username=admin        / Admin@123456');
  console.log('   User:  username=user1        / User@123456');
}

// ─── IOT DEVICE STATE ─────────────────────────────────────────────
const deviceState = {
  'living_light':  { id:'living_light',  name:'Đèn phòng khách',  room:'living',   type:'light',  state:true,  brightness:80,  icon:'💡' },
  'living_fan':    { id:'living_fan',    name:'Quạt phòng khách', room:'living',   type:'fan',    state:false, speed:0,         icon:'🌀' },
  'living_ac':     { id:'living_ac',     name:'Điều hòa PK',      room:'living',   type:'ac',     state:true,  temp:26,         icon:'❄️' },
  'bedroom_light': { id:'bedroom_light', name:'Đèn phòng ngủ',    room:'bedroom',  type:'light',  state:false, brightness:60,   icon:'💡' },
  'bedroom_fan':   { id:'bedroom_fan',   name:'Quạt phòng ngủ',   room:'bedroom',  type:'fan',    state:true,  speed:2,         icon:'🌀' },
  'bedroom_ac':    { id:'bedroom_ac',    name:'Điều hòa ngủ',     room:'bedroom',  type:'ac',     state:false, temp:25,         icon:'❄️' },
  'kitchen_light': { id:'kitchen_light', name:'Đèn phòng bếp',    room:'kitchen',  type:'light',  state:true,  brightness:100,  icon:'💡' },
  'kitchen_fan':   { id:'kitchen_fan',   name:'Quạt hút bếp',     room:'kitchen',  type:'fan',    state:true,  speed:3,         icon:'🌀' },
  'garden_light':  { id:'garden_light',  name:'Đèn sân vườn',     room:'garden',   type:'light',  state:false, brightness:100,  icon:'💡' },
  'garden_pump':   { id:'garden_pump',   name:'Máy bơm tưới cây', room:'garden',   type:'pump',   state:false, duration:0,      icon:'🌱' },
  'garage_light':  { id:'garage_light',  name:'Đèn garage',       room:'garage',   type:'light',  state:false, brightness:100,  icon:'💡' },
  'garage_door':   { id:'garage_door',   name:'Cửa garage',       room:'garage',   type:'door',   state:false,                  icon:'🚪' },
  'main_door':     { id:'main_door',     name:'Khóa cửa chính',   room:'security', type:'lock',   state:false,                  icon:'🔒' },
  'camera_front':  { id:'camera_front',  name:'Camera cổng',      room:'security', type:'camera', state:true,                   icon:'📹' },
  'camera_back':   { id:'camera_back',   name:'Camera sau',       room:'security', type:'camera', state:true,                   icon:'📹' },
};

// ─── SENSOR DATA ──────────────────────────────────────────────────
const sensorData = {
  living:  { temp:26.2, humidity:65, light:350, co2:420,  lastUpdate:Date.now() },
  bedroom: { temp:24.8, humidity:70, light:12,  co2:410,  lastUpdate:Date.now() },
  kitchen: { temp:31.5, humidity:60, light:280, co2:520,  lastUpdate:Date.now() },
  garden:  { temp:33.0, humidity:55, soil:38,   uv:5.2,   lastUpdate:Date.now() },
  garage:  { temp:29.0, humidity:58, light:80,  co2:430,  lastUpdate:Date.now() },
};

// ─── ACTIVITY LOG ─────────────────────────────────────────────────
const activityLog = [];
function addLog(user, action, device, value) {
  const entry = { id:Date.now(), user:user||'system', action, device, value, time:new Date().toISOString() };
  activityLog.unshift(entry);
  if (activityLog.length > 200) activityLog.pop();
  return entry;
}

// Simulate sensor changes every 5s
setInterval(() => {
  ['living','bedroom','kitchen','garden','garage'].forEach(r => {
    const s = sensorData[r];
    s.temp     = +( s.temp     + (Math.random()-.5)*.3 ).toFixed(1);
    s.humidity = +( s.humidity + (Math.random()-.5)*1  ).toFixed(1);
    if (s.co2)  s.co2  = Math.round(s.co2  + (Math.random()-.5)*8);
    if (s.soil) s.soil = +( s.soil + (Math.random()-.5)*.4).toFixed(1);
    s.lastUpdate = Date.now();
  });
}, 5000);

module.exports = { users, usersByEmail, deviceState, sensorData, activityLog, addLog, initDB };
