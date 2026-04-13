# 🏠 Smart Home IoT Dashboard
**ESP32 + Node.js + MQTT + WebSocket + JWT + OTP Gmail**

---

## 📁 Cấu trúc file

```
smarthome/
├── server.js              # Server chính
├── package.json
├── render.yaml            # Cấu hình deploy Render.com
├── .env.example           # Mẫu biến môi trường
├── .gitignore
├── config/
│   ├── db.js              # Database in-memory
│   ├── mailer.js          # Gmail SMTP gửi OTP
│   ├── mqtt.js            # MQTT bridge cho ESP32
│   ├── otpStore.js        # OTP + CAPTCHA engine
│   ├── passport.js        # Google OAuth2
│   └── automation.js      # Tự động hóa thiết bị
├── middleware/
│   └── auth.js            # JWT + phân quyền
├── routes/
│   ├── auth.js            # Đăng nhập/ký/OTP/robot-check
│   ├── devices.js         # Điều khiển thiết bị + ESP32
│   ├── profile.js         # Tài khoản + đổi mật khẩu
│   └── automation.js      # Quản lý rules
└── public/
    ├── login.html         # Trang đăng nhập 4 bước
    ├── dashboard.html     # Dashboard Admin
    ├── user.html          # Dashboard User
    ├── css/style.css
    └── js/utils.js
```

---

## 🚀 Deploy lên Render.com (miễn phí)

### Bước 1 — Đẩy code lên GitHub

```bash
cd smarthome
git init
git add .
git commit -m "Smart Home IoT v5"
# Tạo repo trên github.com rồi chạy:
git remote add origin https://github.com/TEN_BAN/smarthome-iot.git
git push -u origin main
```

### Bước 2 — Tạo Web Service trên Render

1. Vào **https://render.com** → Sign up bằng GitHub
2. **New** → **Web Service**
3. Kết nối repo GitHub vừa tạo
4. Cấu hình:
   - **Name**: smarthome-iot
   - **Environment**: Node
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
   - **Plan**: Free

### Bước 3 — Điền Environment Variables

Trong Render Dashboard → **Environment** → Thêm từng biến:

| Key | Giá trị |
|-----|---------|
| `NODE_ENV` | `production` |
| `JWT_SECRET` | Chuỗi ngẫu nhiên 32 ký tự |
| `SESSION_SECRET` | Chuỗi ngẫu nhiên 32 ký tự khác |
| `GMAIL_USER` | your@gmail.com |
| `GMAIL_APP_PASSWORD` | App Password 16 ký tự |
| `ALLOWED_ORIGINS` | https://smarthome-xxx.onrender.com |
| `GOOGLE_CLIENT_ID` | (nếu dùng Google Login) |
| `GOOGLE_CLIENT_SECRET` | (nếu dùng Google Login) |
| `GOOGLE_CALLBACK_URL` | https://smarthome-xxx.onrender.com/auth/google/callback |
| `MQTT_HOST` | broker.hivemq.com |
| `MQTT_PORT` | 1883 |
| `ESP32_API_KEY` | chuỗi bí mật cho ESP32 |

### Bước 4 — Deploy!

Nhấn **Create Web Service** → Đợi ~3 phút → Truy cập URL được cấp.

---

## 🔒 Luồng đăng nhập

```
① Tên tài khoản + Mật khẩu + Gmail
       ↓ Sai ≥3 lần → CAPTCHA hình ngẫu nhiên
② Nhập OTP 6 số (gửi về Gmail)
③ ☑ "Tôi không phải robot"
       ↓
   Dashboard (Admin / User)
```

---

## 📡 ESP32 gửi dữ liệu

### Cách 1: MQTT (khuyên dùng)

```cpp
#include <PubSubClient.h>
#include <ArduinoJson.h>

const char* mqtt_server = "broker.hivemq.com"; // hoặc MQTT_HOST của bạn
const char* topic = "smarthome/sensor/living";

void sendSensor() {
  StaticJsonDocument<128> doc;
  doc["temp"]     = 26.5;
  doc["humidity"] = 65;
  doc["co2"]      = 420;
  String payload;
  serializeJson(doc, payload);
  client.publish(topic, payload.c_str());
}

// Subscribe nhận lệnh điều khiển:
// Topic: smarthome/device/living_light
// Payload: {"state": true}
void callback(char* topic, byte* payload, unsigned int length) {
  // Parse JSON → bật/tắt thiết bị
}
```

### Cách 2: HTTP (nếu không dùng MQTT)

```cpp
HTTPClient http;
http.begin("https://your-app.onrender.com/api/devices/esp32");
http.addHeader("Content-Type", "application/json");
http.addHeader("X-API-Key", "esp32_secret_key_change_this");

String body = "{\"room\":\"living\",\"temp\":26.5,\"humidity\":65}";
http.POST(body);
```

### Rooms hợp lệ:
`living` | `bedroom` | `kitchen` | `garden` | `garage`

---

## 👤 Tài khoản mặc định

| Username | Mật khẩu | Quyền |
|----------|----------|-------|
| admin    | Admin@123456 | Admin |
| user1    | User@123456  | User  |

*(Đổi mật khẩu ngay sau khi deploy!)*

---

## ⚠️ Lưu ý khi dùng Render Free

- Server **ngủ** sau 15 phút không có request → lần đầu vào sẽ chậm ~30s
- Để tránh: dùng **UptimeRobot** ping `/health` mỗi 10 phút (miễn phí)
- Data in-memory → **mất khi server restart** → nâng cấp lên MongoDB Atlas (free) nếu cần lưu lâu dài

