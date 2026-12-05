
# 🏍️ MOTEC — Motor Technical Check & IoT OBD-II Telemetry

Sistem pengecekan teknis dan telemetri sepeda motor injeksi mandiri terintegrasi sensor ECU real-time dan scanner **ELM327 OBD-II**.

Proyek ini dipisahkan menjadi tiga komponen utama (`Backend`, `Frontend`, dan `IOT`):

```text
motec/
├── Backend/    # Laravel 12 Pure REST API, SSE Stream & Diagnostic Engine
├── Frontend/   # Standalone Vite Web App (HTML/CSS/ES Modules)
├── Mobile/     # Aplikasi Mobile Android/iOS React Native / Expo (MotecMob)
└── IOT/        # Python Bridge untuk hardware ELM327 OBD-II & Mobile HTTP Bridge
```

---

## 🚀 Panduan Memulai Cepat (Untuk Tim / Kolaborator)

### 1. Prasyarat Sistem
Pastikan komputer Anda sudah terpasang:
- **PHP** >= 8.2 (disarankan menggunakan [Laragon](https://laragon.org/) atau XAMPP)
- **Composer** ([getcomposer.org](https://getcomposer.org/))
- **Node.js** >= 18 & **npm** ([nodejs.org](https://nodejs.org/))
- **MySQL Server** / SQLite
- **Python** >= 3.10 (untuk modul `IOT/`)

---

### 2. Langkah Instalasi & Menjalankan Proyek

#### A. Clone Repository
```bash
git clone https://github.com/hfdh12/motec.git
cd motec
```

#### B. Setup Backend (Laravel REST API)
```bash
cd Backend

# 1. Pasang dependensi PHP
composer install

# 2. Buat file konfigurasi environment
copy .env.example .env
# (Di Linux / macOS: cp .env.example .env)

# 3. Generate Application Encryption Key
php artisan key:generate

# 4. Konfigurasi Database di Backend/.env
# DB_CONNECTION=mysql
# DB_HOST=127.0.0.1
# DB_PORT=3306
# DB_DATABASE=db_motec
# DB_USERNAME=root
# DB_PASSWORD=

# 5. Jalankan Migrasi + Data Awal (Seeder)
php artisan migrate --seed

# 6. Jalankan Server REST API (port 8000)
php artisan serve
```
API berjalan di: `http://127.0.0.1:8000` (endpoint API: `http://127.0.0.1:8000/api/...`).

#### C. Setup Frontend (Standalone Vite)
Buka terminal baru:
```bash
cd Frontend

# 1. Pasang dependensi Frontend
npm install

# 2. Jalankan server development Vite (port 5173, otomatis mem-proxy /api ke Backend)
npm run dev
```
Aplikasi web siap dibuka di browser: `http://localhost:5173`

> Untuk build produksi: jalankan `npm run build` di folder `Frontend/`, lalu atur `Frontend/.env` (`VITE_API_BASE_URL=http://127.0.0.1:8000`) bila di-host terpisah dari proxy.

#### D. Setup Mobile App Android & iOS (`Mobile/MotecMob`)
Buka terminal baru:
```bash
cd Mobile/MotecMob

# 1. Pasang dependensi Expo / React Native
npm install

# 2. Jalankan Expo dev server
npx expo start
```
Lihat detail konfigurasi IP LAN, Android Emulator, iOS Simulator, dan koneksi IOT Bridge di [Mobile/MotecMob/README.md](Mobile/MotecMob/README.md).

---

## 🔄 Cara Auto-Update Ketika Ada Perubahan Kodingan

Cukup jalankan file `update.bat` di root proyek, atau jalankan manual:
```bash
git pull origin main
cd Backend && composer install && php artisan migrate
cd ../Frontend && npm install && npm run build
```

---

## 🔌 Halaman Frontend & Fitur Utama

- **Dashboard:** `http://localhost:5173/index.html` — Ringkasan kondisi motor, skor kesehatan, status aki, dan riwayat servis.
- **Pengecekan Teknis:** `http://localhost:5173/diagnostics.html` — Lembar uji kelaikan & diagnosis sensor otomatis.
- **Live Cockpit HUD:** `http://localhost:5173/live-hud.html` — Tachometer gauge, speedometer, dan indikator shift light real-time.
- **Scanner DTC:** `http://localhost:5173/dtc-scanner.html` — Pemindaian memori kerusakan sensor ECU dan reset lampu MIL.
- **Konektor ELM327 OBD-II:** `http://localhost:5173/elm327.html` — Koneksi langsung ke scanner hardware ELM327 via Web Serial (USB/Bluetooth) & WiFi.
- **Simulator Virtual ECU:** `http://localhost:5173/simulator.html` — Alat uji coba injeksi sensor telemetri tanpa motor fisik.
- **Riwayat Servis:** `http://localhost:5173/maintenance.html` — Buku catatan servis berkala dan penggantian suku cadang.

---

## 🛠️ Modul IOT (Hardware ELM327 OBD-II)

### Opsi 1: Lewat Browser Langsung (Web Serial)
1. Pasang scanner ELM327 ke soket OBD2 motor.
2. Putar kontak motor ke posisi **ON**.
3. Buka halaman `/elm327.html` di Google Chrome atau Microsoft Edge.
4. Klik tombol **"Hubungkan Port Serial ELM327"** dan pilih port COM adapter Anda.

### Opsi 2: Menggunakan Script Python Bridge (`IOT/`)
```bash
cd IOT
pip install -r requirements.txt

# Menggunakan USB / Bluetooth Serial COM:
python motec_elm327_bridge.py --port COM3 --baud 38400 --vehicle 1

# Mode Simulasi Demo (Uji coba tanpa motor):
python motec_elm327_bridge.py --demo --vehicle 1
```

Lihat panduan pairing lengkap (pinout kabel motor, Bluetooth COM port, WiFi ELM327, dan troubleshooting) di [IOT/PANDUAN_PAIRING_OBD2.md](IOT/PANDUAN_PAIRING_OBD2.md).

---

## 👤 Akun Sampel (Seeder)
- **Email:** `rian.adi@motec.id`
- **Password:** `secret123`
