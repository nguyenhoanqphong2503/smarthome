// public/js/utils.js — Shared utilities

// ─── Toast ────────────────────────────────────────────────────────
function toast(msg, type = 'success', duration = 3000) {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    document.body.appendChild(container);
  }
  const icons = { success: '✅', error: '❌', warning: '⚠️', info: 'ℹ️' };
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `<span>${icons[type] || '•'}</span><span>${msg}</span>`;
  container.appendChild(el);
  setTimeout(() => {
    el.style.animation = 'toast-out .3s ease forwards';
    setTimeout(() => el.remove(), 300);
  }, duration);
}

// ─── API helper ───────────────────────────────────────────────────
async function api(method, url, body) {
  const opts = {
    method,
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include'
  };
  if (body) opts.body = JSON.stringify(body);
  const res = await fetch(url, opts);
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || 'Lỗi server');
  return data;
}

// ─── Auth check ───────────────────────────────────────────────────
async function checkAuth(requiredRole) {
  try {
    const { user } = await api('GET', '/api/auth/me');
    if (requiredRole && user.role !== requiredRole) {
      window.location.href = user.role === 'admin' ? '/dashboard.html' : '/user.html';
      return null;
    }
    return user;
  } catch {
    window.location.href = '/login.html';
    return null;
  }
}

// ─── Logout ───────────────────────────────────────────────────────
async function logout() {
  await api('POST', '/api/auth/logout');
  window.location.href = '/login.html';
}

// ─── Format time ─────────────────────────────────────────────────
function timeAgo(isoStr) {
  const diff = Date.now() - new Date(isoStr).getTime();
  if (diff < 60000) return 'vừa xong';
  if (diff < 3600000) return Math.floor(diff/60000) + ' phút trước';
  if (diff < 86400000) return Math.floor(diff/3600000) + ' giờ trước';
  return new Date(isoStr).toLocaleDateString('vi-VN');
}

function formatTime(isoStr) {
  return new Date(isoStr).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

// ─── WebSocket manager ────────────────────────────────────────────
class WSManager {
  constructor(onMessage) {
    this.onMessage = onMessage;
    this.ws = null;
    this.reconnectDelay = 2000;
    this.connect();
  }

  connect() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    this.ws = new WebSocket(`${proto}://${location.host}/ws`);

    this.ws.onopen = () => {
      console.log('🔌 WebSocket connected');
      document.getElementById('ws-status')?.classList.remove('dot-red');
      document.getElementById('ws-status')?.classList.add('dot-green');
    };

    this.ws.onmessage = (e) => {
      try { this.onMessage(JSON.parse(e.data)); } catch {}
    };

    this.ws.onclose = () => {
      console.log('⚡ WebSocket disconnected, reconnecting...');
      document.getElementById('ws-status')?.classList.remove('dot-green');
      document.getElementById('ws-status')?.classList.add('dot-red');
      setTimeout(() => this.connect(), this.reconnectDelay);
    };
  }

  send(data) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(data));
  }
}
