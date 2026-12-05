# 📱 MotecMob — MOTEC Mobile App (Android & iOS)

Aplikasi mobile **MOTEC (Motor Technical Check & IoT OBD-II Telemetry)** berbasis **React Native / Expo (SDK 58 + Expo Router)**, yang terhubung dengan **Backend Laravel REST API** dan **IOT ELM327 Bridge**.

---

## ✨ Fitur Utama
- **Dashboard**: Skor kesehatan MOTEC Index, sub-sistem kendaraan, 8 tile sensor real-time, alert DTC aktif, dan modal tambah motor.
- **Pengecekan Teknis**: Pemindaian 4 tahap, tabel perbandingan sensor vs standar pabrik, temuan/rekomendasi, serta export/print laporan PDF (`expo-print` & `expo-sharing`).
- **Live Cockpit HUD**: Analog Tachometer SVG, LED shift lights, digital speedometer, posisi gear, throttle TPS, aki, suhu, ban, oli, dan bensin.
- **Scanner DTC**: Indikator MIL Check Engine, simulasi injeksi DTC, reset ECU, dan kamus referensi DTC.
- **ELM327 / IOT Bridge**:
  - **IOT Bridge (`http://<IP_PC>:8765`)**: Terhubung ke `IOT/motec_elm327_bridge.py` (USB/Bluetooth COM di PC atau mode Demo), mengirim perintah AT terminal dan Scan/Clear DTC langsung dari HP.
  - **ELM327 WiFi Proxy**: Koneksi adapter ELM327 WiFi (`192.168.0.10:35000`) melalui Backend `/api/elm327/wifi-proxy`.
  - **Mode Demo**: Simulasi aliran OBD-II dari aplikasi mobile.
- **Simulator ECU**: Kontrol slider TPS, RPM, kecepatan, aki, suhu, oli, ban, preset kondisi, dan Auto-Ride.
- **Riwayat Servis**: Catat dan lihat log perawatan bengkel.
- **Pengaturan Server & IOT**: Ubah alamat Backend API dan Python IOT Bridge langsung dari aplikasi.

---

## 🚀 Cara Menjalankan

### 1. Jalankan Backend & IOT Bridge (di PC/Laptop)
Agar HP fisik Android/iOS di jaringan WiFi yang sama bisa mengakses server:
```bash
# Terminal 1: Backend API
cd Backend
php artisan serve --host=0.0.0.0 --port=8000

# Terminal 2: Python IOT Bridge (opsional, pilih salah satu)
cd IOT
python motec_elm327_bridge.py --port COM3 --vehicle 1
# atau mode demo:
python motec_elm327_bridge.py --demo --vehicle 1
```
*(Bridge HTTP Mobile aktif otomatis di port `8765`, dapat diubah lewat `--mobile-port`.)*

### 2. Jalankan Aplikasi Mobile
```bash
cd Mobile/MotecMob
npm install
npx expo start
```
- Tekan `a` untuk Android Emulator (otomatis memakai `http://10.0.2.2:8000` dan `http://10.0.2.2:8765`).
- Tekan `i` untuk iOS Simulator (otomatis memakai `http://127.0.0.1:8000` dan `http://127.0.0.1:8765`).
- Atau scan QR code dengan aplikasi **Expo Go** di Android/iOS, lalu buka ikon **⚙️ Pengaturan** di pojok kanan atas dan masukkan IP LAN PC Anda (misal `http://192.168.1.10:8000` dan `http://192.168.1.10:8765`).

---

## 🧪 Verifikasi Kualitas Kode
```bash
npx expo lint
npx tsc --noEmit
npx expo-doctor
```
