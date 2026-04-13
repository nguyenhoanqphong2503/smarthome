// routes/devices.js
const express = require('express');
const router  = express.Router();
const { requireAuth, requireAdmin, requireDevicePermission } = require('../middleware/auth');
const { deviceState, sensorData, activityLog, addLog }       = require('../config/db');
const { publishDevice, getMQTTStatus }                        = require('../config/mqtt');

// GET /api/devices
router.get('/', requireAuth, (req, res) => {
  const devices = Object.values(deviceState);
  if (req.user.role !== 'admin')
    return res.json({ success:true, devices: devices.filter(d => ['light','fan'].includes(d.type)) });
  res.json({ success:true, devices });
});

// GET /api/devices/sensors
router.get('/sensors', requireAuth, (req, res) => {
  res.json({ success:true, sensors: sensorData });
});

// GET /api/devices/mqtt-status
router.get('/mqtt-status', requireAuth, (req, res) => {
  res.json({ success:true, mqtt: getMQTTStatus() });
});

// POST /api/devices/toggle
router.post('/toggle', requireAuth, requireDevicePermission, (req, res) => {
  const { id, state } = req.body;
  const device = deviceState[id];
  if (!device) return res.status(404).json({ success:false, message:'Thiết bị không tồn tại' });

  device.state = state !== undefined ? !!state : !device.state;

  // Publish lệnh tới ESP32 qua MQTT
  const mqttSent = publishDevice(id, { state: device.state, id });

  const log = addLog(req.user.username || req.user.email, 'TOGGLE', device.name, device.state ? 'ON' : 'OFF');

  // Broadcast WebSocket
  if (req.wss) req.wss.clients.forEach(c => {
    if (c.readyState === 1) c.send(JSON.stringify({ type:'DEVICE_UPDATE', device:{ id, state:device.state }, log }));
  });

  res.json({ success:true, device, log, mqttSent });
});

// POST /api/devices/control (độ sáng, nhiệt độ AC, tốc độ quạt...)
router.post('/control', requireAuth, requireDevicePermission, (req, res) => {
  const { id, key, value } = req.body;
  const device = deviceState[id];
  if (!device) return res.status(404).json({ success:false, message:'Thiết bị không tồn tại' });

  device[key] = value;

  // Publish tới ESP32
  const mqttSent = publishDevice(id, { [key]: value, id });

  const log = addLog(req.user.username || req.user.email, 'CONTROL', device.name, `${key}=${value}`);
  if (req.wss) req.wss.clients.forEach(c => {
    if (c.readyState === 1) c.send(JSON.stringify({ type:'DEVICE_UPDATE', device, log }));
  });
  res.json({ success:true, device, log, mqttSent });
});

// GET /api/devices/log
router.get('/log', requireAuth, (req, res) => {
  const limit = Math.min(parseInt(req.query.limit) || 30, 100);
  res.json({ success:true, log: activityLog.slice(0, limit) });
});

// ─── ESP32 HTTP endpoint ──────────────────────────────────────────
// ESP32 gửi sensor data qua HTTP nếu không dùng MQTT
// Header: X-API-Key: <ESP32_API_KEY>
router.post('/esp32', (req, res) => {
  const key = req.headers['x-api-key'];
  if (key !== (process.env.ESP32_API_KEY || 'esp32_secret_key'))
    return res.status(401).json({ success:false, message:'Invalid API key' });

  const { room, temp, humidity, light, co2, soil, uv } = req.body;
  if (!room || !sensorData[room])
    return res.status(400).json({ success:false, message:`Room "${room}" không tồn tại` });

  const s = sensorData[room];
  if (temp     !== undefined) s.temp     = +parseFloat(temp).toFixed(1);
  if (humidity !== undefined) s.humidity = +parseFloat(humidity).toFixed(1);
  if (light    !== undefined) s.light    = Math.round(light);
  if (co2      !== undefined) s.co2      = Math.round(co2);
  if (soil     !== undefined) s.soil     = +parseFloat(soil).toFixed(1);
  if (uv       !== undefined) s.uv       = +parseFloat(uv).toFixed(1);
  s.lastUpdate = Date.now();

  // Broadcast tới dashboard
  if (req.wss) req.wss.clients.forEach(c => {
    if (c.readyState === 1)
      c.send(JSON.stringify({ type:'SENSOR_UPDATE', room, data: s }));
  });

  res.json({ success:true, message:'Data received', room, sensors: s });
});

// ─── Admin: quản lý users ─────────────────────────────────────────
router.get('/users', requireAuth, requireAdmin, (req, res) => {
  const { users } = require('../config/db');
  const list = [...users.values()].map(u => ({
    id:u.id, username:u.username, email:u.email, name:u.name,
    role:u.role, provider:u.provider, createdAt:u.createdAt,
    lastLogin:u.lastLogin, active:u.active
  }));
  res.json({ success:true, users: list });
});

router.patch('/users/:id/role', requireAuth, requireAdmin, (req, res) => {
  const { users } = require('../config/db');
  const { role } = req.body;
  for (const u of users.values()) {
    if (u.id === req.params.id) {
      u.role = role;
      addLog(req.user.username, 'CHANGE_ROLE', u.username, role);
      return res.json({ success:true, message:`Đã đổi quyền ${u.username} thành ${role}` });
    }
  }
  res.status(404).json({ success:false, message:'Người dùng không tồn tại' });
});

module.exports = router;
