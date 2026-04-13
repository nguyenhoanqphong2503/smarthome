// config/automation.js — Smart automation rules engine
const { deviceState, sensorData, addLog } = require('./db');

// ─── Rules store ─────────────────────────────────────────────────
const rules = [
  {
    id: 'rule_001',
    name: 'Quạt bếp tự động',
    enabled: true,
    trigger: { type: 'sensor', room: 'kitchen', field: 'temp', op: '>', value: 35 },
    action:  { deviceId: 'kitchen_fan', state: true },
    lastTriggered: null, triggerCount: 0
  },
  {
    id: 'rule_002',
    name: 'Đèn sân vườn ban đêm',
    enabled: true,
    trigger: { type: 'time', hour: 18, minute: 0 },
    action:  { deviceId: 'garden_light', state: true },
    lastTriggered: null, triggerCount: 0
  },
  {
    id: 'rule_003',
    name: 'Tắt đèn sân vườn sáng sớm',
    enabled: true,
    trigger: { type: 'time', hour: 6, minute: 0 },
    action:  { deviceId: 'garden_light', state: false },
    lastTriggered: null, triggerCount: 0
  },
  {
    id: 'rule_004',
    name: 'Tưới cây buổi sáng',
    enabled: false,
    trigger: { type: 'time', hour: 7, minute: 0 },
    action:  { deviceId: 'garden_pump', state: true, duration: 600 },
    lastTriggered: null, triggerCount: 0
  },
  {
    id: 'rule_005',
    name: 'Cảnh báo CO₂ cao',
    enabled: true,
    trigger: { type: 'sensor', room: 'living', field: 'co2', op: '>', value: 800 },
    action:  { deviceId: 'living_fan', state: true },
    lastTriggered: null, triggerCount: 0
  }
];

// ─── Evaluate sensor trigger ──────────────────────────────────────
function evalSensorTrigger(trigger) {
  const s = sensorData[trigger.room];
  if (!s) return false;
  const val = s[trigger.field];
  if (val === undefined) return false;
  switch (trigger.op) {
    case '>':  return val >  trigger.value;
    case '<':  return val <  trigger.value;
    case '>=': return val >= trigger.value;
    case '<=': return val <= trigger.value;
    case '==': return val == trigger.value;
    default:   return false;
  }
}

// ─── Evaluate time trigger ────────────────────────────────────────
function evalTimeTrigger(trigger) {
  const now = new Date();
  return now.getHours() === trigger.hour && now.getMinutes() === trigger.minute;
}

// ─── Execute rule action ──────────────────────────────────────────
function executeAction(rule, wss) {
  const { deviceId, state, duration } = rule.action;
  const device = deviceState[deviceId];
  if (!device) return;

  // Avoid re-triggering if already in desired state
  if (device.state === state) return;

  device.state = state;
  rule.lastTriggered = new Date().toISOString();
  rule.triggerCount++;

  addLog('automation', 'AUTO_TRIGGER', device.name, `${rule.name} → ${state ? 'ON' : 'OFF'}`);
  console.log(`🤖 Automation: "${rule.name}" → ${device.name} = ${state ? 'ON' : 'OFF'}`);

  // Broadcast to WebSocket clients
  if (wss) {
    const payload = JSON.stringify({
      type: 'DEVICE_UPDATE',
      device: { id: device.id, state: device.state },
      automation: rule.name
    });
    wss.clients.forEach(c => { if (c.readyState === 1) c.send(payload); });
  }

  // Auto-off after duration (e.g. pump timer)
  if (state && duration) {
    setTimeout(() => {
      device.state = false;
      addLog('automation', 'AUTO_OFF', device.name, `Sau ${duration}s`);
      if (wss) {
        wss.clients.forEach(c => {
          if (c.readyState === 1)
            c.send(JSON.stringify({ type: 'DEVICE_UPDATE', device: { id: device.id, state: false } }));
        });
      }
    }, duration * 1000);
  }
}

// ─── Engine: check all rules every 30s ───────────────────────────
let _wss = null;

function startAutomation(wss) {
  _wss = wss;
  setInterval(() => {
    rules.forEach(rule => {
      if (!rule.enabled) return;
      const triggered =
        rule.trigger.type === 'sensor' ? evalSensorTrigger(rule.trigger) :
        rule.trigger.type === 'time'   ? evalTimeTrigger(rule.trigger)   : false;
      if (triggered) executeAction(rule, _wss);
    });
  }, 30 * 1000);
  console.log('🤖 Automation engine started');
}

// ─── CRUD for rules ───────────────────────────────────────────────
function getRules()              { return rules; }
function getRuleById(id)         { return rules.find(r => r.id === id); }
function toggleRule(id, enabled) {
  const r = getRuleById(id);
  if (r) { r.enabled = enabled; return r; }
  return null;
}
function addRule(data) {
  const r = { id: 'rule_' + Date.now(), triggerCount: 0, lastTriggered: null, ...data };
  rules.push(r);
  return r;
}
function deleteRule(id) {
  const i = rules.findIndex(r => r.id === id);
  if (i !== -1) { rules.splice(i, 1); return true; }
  return false;
}

module.exports = { startAutomation, getRules, getRuleById, toggleRule, addRule, deleteRule };
