// config/mqtt.js — MQTT Bridge: ESP32 ↔ Dashboard
// ESP32 publish sensor data → server cập nhật → WebSocket → Dashboard
// Dashboard điều khiển thiết bị → server publish → ESP32 nhận lệnh

let mqttClient = null;
let _wss       = null;

const { sensorData, deviceState, addLog } = require('./db');

// ─── Topics ────────────────────────────────────────────────────────
// ESP32 publish lên:   smarthome/sensor/{room}   (JSON)
// Server publish lên:  smarthome/device/{id}     (JSON)
// ESP32 subscribe:     smarthome/device/#
const TOPIC_SENSOR = 'smarthome/sensor/#';
const TOPIC_DEVICE = 'smarthome/device/';

// ─── Start MQTT ────────────────────────────────────────────────────
function startMQTT(wss) {
  _wss = wss;

  const host     = process.env.MQTT_HOST;
  const port     = process.env.MQTT_PORT     || 1883;
  const username = process.env.MQTT_USER     || '';
  const password = process.env.MQTT_PASS     || '';
  const protocol = process.env.MQTT_PROTOCOL || 'mqtt'; // mqtt | mqtts | ws | wss

  // Nếu chưa cấu hình MQTT thì bỏ qua (không crash server)
  if (!host) {
    console.log('⚠️  MQTT_HOST chưa cấu hình → bỏ qua MQTT broker');
    console.log('   ESP32 vẫn có thể gửi dữ liệu qua HTTP: POST /api/devices/esp32');
    return;
  }

  const mqtt = require('mqtt');

  const brokerUrl = `${protocol}://${host}:${port}`;
  console.log(`🔌 Đang kết nối MQTT: ${brokerUrl}`);

  mqttClient = mqtt.connect(brokerUrl, {
    username,
    password,
    clientId:     'smarthome_server_' + Math.random().toString(16).slice(2, 8),
    clean:        true,
    reconnectPeriod: 5000,
    connectTimeout: 10000,
  });

  mqttClient.on('connect', () => {
    console.log('✅ MQTT Broker connected:', brokerUrl);
    mqttClient.subscribe(TOPIC_SENSOR, { qos: 1 }, (err) => {
      if (err) console.error('❌ MQTT subscribe error:', err.message);
      else console.log(`📡 MQTT subscribed: ${TOPIC_SENSOR}`);
    });
  });

  mqttClient.on('message', (topic, payload) => {
    try {
      handleMQTTMessage(topic, JSON.parse(payload.toString()));
    } catch (e) {
      console.error('❌ MQTT parse error:', e.message, payload.toString());
    }
  });

  mqttClient.on('error',       err  => console.error('❌ MQTT error:', err.message));
  mqttClient.on('reconnect',   ()   => console.log('🔄 MQTT đang kết nối lại...'));
  mqttClient.on('offline',     ()   => console.log('⚡ MQTT offline'));
  mqttClient.on('disconnect',  ()   => console.log('🔌 MQTT disconnected'));
}

// ─── Xử lý message từ ESP32 ────────────────────────────────────────
// Topic: smarthome/sensor/living
// Payload: { "temp": 26.5, "humidity": 65, "co2": 420, "light": 350 }
function handleMQTTMessage(topic, data) {
  // Lấy room từ topic: smarthome/sensor/living → living
  const parts = topic.split('/');
  const room  = parts[2];

  if (!room || !sensorData[room]) {
    console.warn('⚠️  MQTT unknown room:', room);
    return;
  }

  // Cập nhật sensor data
  const s = sensorData[room];
  if (data.temp     !== undefined) s.temp     = +parseFloat(data.temp).toFixed(1);
  if (data.humidity !== undefined) s.humidity = +parseFloat(data.humidity).toFixed(1);
  if (data.light    !== undefined) s.light    = Math.round(data.light);
  if (data.co2      !== undefined) s.co2      = Math.round(data.co2);
  if (data.soil     !== undefined) s.soil     = +parseFloat(data.soil).toFixed(1);
  if (data.uv       !== undefined) s.uv       = +parseFloat(data.uv).toFixed(1);
  s.lastUpdate = Date.now();

  console.log(`📡 MQTT sensor [${room}]: temp=${s.temp} hum=${s.humidity}`);

  // Broadcast tới tất cả WebSocket clients (dashboard)
  broadcastWS({ type: 'SENSOR_UPDATE', room, data: s });
}

// ─── Publish lệnh điều khiển tới ESP32 ────────────────────────────
// Gọi hàm này khi dashboard bật/tắt thiết bị
// ESP32 subscribe topic: smarthome/device/living_light
// Payload: { "state": true, "brightness": 80 }
function publishDevice(deviceId, payload) {
  if (!mqttClient || !mqttClient.connected) return false;

  const topic = TOPIC_DEVICE + deviceId;
  const msg   = JSON.stringify(payload);

  mqttClient.publish(topic, msg, { qos: 1, retain: false }, (err) => {
    if (err) console.error('❌ MQTT publish error:', err.message);
    else console.log(`📤 MQTT → ${topic}: ${msg}`);
  });
  return true;
}

// ─── Broadcast WebSocket ───────────────────────────────────────────
function broadcastWS(data) {
  if (!_wss) return;
  const payload = JSON.stringify(data);
  _wss.clients.forEach(c => {
    if (c.readyState === 1) c.send(payload);
  });
}

// ─── Kiểm tra trạng thái ──────────────────────────────────────────
function getMQTTStatus() {
  if (!mqttClient) return { connected: false, reason: 'Chưa cấu hình' };
  return {
    connected: mqttClient.connected,
    broker:    process.env.MQTT_HOST || 'N/A',
    protocol:  process.env.MQTT_PROTOCOL || 'mqtt',
  };
}

module.exports = { startMQTT, publishDevice, getMQTTStatus };
