# 🔌 Panduan Pairing & Koneksi Hardware ELM327 OBD-II ke MOTEC

Dokumen ini menjelaskan langkah lengkap menghubungkan scanner **ELM327 OBD-II** (USB, Bluetooth Serial, maupun WiFi) dari sepeda motor injeksi ke sistem **MOTEC**.

> **Penting:** Sistem MOTEC **tidak terhubung otomatis** saat alat hanya dicolok ke motor. Anda perlu menyalakan kontak motor ke posisi **ON** lalu menghubungkannya lewat halaman `/elm327.html` di browser atau menjalankan script `IOT/motec_elm327_bridge.py`.

---

## 1. Persiapan Hardware & Kabel Adapter Motor

Sebagian besar sepeda motor injeksi tidak langsung menggunakan soket OBD-II 16-pin standar mobil, sehingga diperlukan **kabel adapter soket diagnostik motor ke OBD-II 16-pin**.

### Panduan Pinout Adapter (`Frontend/elm327.html`)

#### A. Standar Euro 5 (Soket Merah 6-Pin)
*Umumnya pada motor keluaran 2021+ (Yamaha NMAX Connected, Aerox VVA, Honda Vario 160, PCX 160, ZX-25R, dll).*
- **Pin 1** → CAN High → **Pin 6 OBD-II**
- **Pin 2** → CAN Low → **Pin 14 OBD-II**
- **Pin 3** → K-Line → **Pin 7 OBD-II**
- **Pin 4** → Ground / Massa → **Pin 4 & 5 OBD-II**
- **Pin 5** → +12V Baterai → **Pin 16 OBD-II**

#### B. Honda DLC 4-Pin (Soket Merah)
*Umumnya pada motor Honda injeksi pre-Euro 5 (Beat ESP, Vario 125/150, Scoopy, CBR 150R, CB150R, dll).*
- **Oranye/Hitam** → K-Line → **Pin 7 OBD-II**
- **Hijau** → Ground → **Pin 4 & 5 OBD-II**
- **Cokelat/Biru** → SCS Service Check
- **Merah/Kuning** → +12V DC → **Pin 16 OBD-II**

#### C. Yamaha 4-Pin (Soket Putih)
*Umumnya pada motor Yamaha injeksi pre-2021 (NMAX Gen 1, R15 V3, MT-15, MX King, XSR 155).*
- **Biru** → K-Line / Yamaha Comm → **Pin 7 OBD-II**
- **Hitam** → Ground / Massa → **Pin 4 & 5 OBD-II**
- **Merah** → +12V Baterai → **Pin 16 OBD-II**

### Langkah Pemasangan di Motor
1. Pastikan kunci kontak motor dalam posisi **OFF**.
2. Sambungkan kabel adapter ke soket diagnostik motor.
3. Colokkan scanner **ELM327** ke ujung 16-pin OBD-II pada kabel adapter.
4. Putar kunci kontak motor ke posisi **ON** (lampu indikator ELM327 akan menyala karena mendapat suplai 12V dari aki).

---

## 2. Persiapan Server MOTEC

Pastikan **Backend** dan **Frontend** sudah aktif sebelum melakukan pairing:

1. **Terminal 1 — Jalankan Backend REST API**
   ```bash
   cd Backend
   php artisan serve
   ```
   *(Berjalan di `http://127.0.0.1:8000`)*

2. **Terminal 2 — Jalankan Frontend Vite**
   ```bash
   cd Frontend
   npm run dev
   ```
   *(Berjalan di `http://localhost:5173`)*

---

## 3. Cara Pairing & Koneksi Lewat Browser (Direkomendasikan)

Metode ini menggunakan **Web Serial API** pada **Google Chrome**, **Microsoft Edge**, atau **Opera** versi terbaru.

### A. Jika Menggunakan ELM327 Bluetooth Classic
1. Nyalakan kontak motor (**ON**) agar Bluetooth ELM327 aktif.
2. Di Windows, buka **Settings → Bluetooth & devices → Add device → Bluetooth**.
3. Pilih perangkat ELM327 (sering bernama `OBDII` atau `ELM327`).
4. Masukkan PIN pairing jika diminta (umumnya `1234` atau `0000`).
5. Pastikan perangkat terpasang sebagai **Outgoing COM Port** (bisa dicek di **Device Manager → Ports (COM & LPT)**).

### B. Jika Menggunakan ELM327 Kabel USB (FTDI / CH340)
1. Colokkan kabel USB ELM327 ke laptop/PC.
2. Pastikan driver USB-to-Serial (FTDI atau CH340) terpasang sehingga muncul sebagai port `COMx` di **Device Manager**.

### C. Menghubungkan di Halaman `ELM327 OBD-II`
1. Buka `http://localhost:5173/elm327.html` di Chrome/Edge.
2. Pilih motor target pada dropdown **MOTOR** di pojok kanan atas.
3. Pada panel **KONFIGURASI KONEKSI ELM327**, pastikan tab **USB / Bluetooth Serial** aktif.
4. Atur konfigurasi awal:
   - **Baud Rate**: `38400 baud` *(standar ELM327 v1.5)* — coba `115200` atau `9600` jika tidak merespons.
   - **Protokol OBD2**: `Otomatis (ATSP0)` *(atau pilih manual seperti `ATSP6` untuk CAN Euro 5, `ATSP5` untuk K-Line)*.
5. Pastikan centang **"Sinkronkan ke MOTEC Real-Time (Live HUD & Cockpit)"** aktif agar data otomatis masuk ke Dashboard & Live HUD.
6. Klik tombol **"Hubungkan Port Serial ELM327"**, lalu pilih port COM adapter pada popup browser dan klik **Connect**.

### Alur Handshake Otomatis di Browser
Setelah port dipilih, sistem menjalankan 5 tahap handshake:
1. **Pembukaan Port Serial**
2. **Reset Adapter** (`ATZ`, `ATE0`, `ATL0`, `ATS0`)
3. **Negosiasi Protokol ECU** (`ATSP...` dan `ATDP`)
4. **Baca Voltase Aki** (`ATRV`)
5. **Sinkronisasi Data Sensor ECU** (`0100`)

Jika berhasil, status berubah menjadi **`ECU Terhubung (OK)`**, perangkat otomatis didaftarkan ke Backend (`POST /api/elm327/register/{vehicle_id}`), dan polling sensor Mode 01 (`010C` RPM, `010D` Speed, `0105` ECT, `0111` TPS) mulai berjalan serta mengirim data ke `POST /api/telemetry/ingest`.

> **Catatan Tab Lain di Halaman `elm327.html`:**
> - **Bluetooth BLE**: saat ini hanya memindai dan memilih perangkat BLE melalui Web Bluetooth API (`navigator.bluetooth.requestDevice`), belum menjalankan loop polling sensor otomatis.
> - **WiFi (TCP/IP)**: saat ini digunakan untuk tes koneksi `ATZ` melalui `POST /api/elm327/wifi-proxy` (default `192.168.0.10:35000`). Untuk streaming live data via WiFi, gunakan Python Bridge di bawah.
> - **Mode Demo**: menghasilkan data simulasi virtual tanpa hardware fisik.

---

## 4. Cara Koneksi Lewat Python Bridge (`IOT/`)

Gunakan `IOT/motec_elm327_bridge.py` jika ingin menjalankan jembatan telemetri dari terminal (termasuk untuk **ELM327 WiFi**).

### Instalasi Dependensi
```bash
cd IOT
pip install -r requirements.txt
```

### Menjalankan Bridge
- **Via USB / Bluetooth Serial COM** (ganti `COM3` dan `--vehicle 1` sesuai motor Anda):
  ```bash
  python motec_elm327_bridge.py --port COM3 --baud 38400 --vehicle 1
  ```
  *(Jika `--port` tidak diisi, script otomatis memilih port COM pertama yang terdeteksi.)*

- **Via ELM327 WiFi** (sambungkan dulu WiFi laptop/PC ke SSID adapter ELM327):
  ```bash
  python motec_elm327_bridge.py --wifi 192.168.0.10:35000 --vehicle 1
  ```

- **Via Mode Demo (Tanpa Hardware Fisik)**:
  ```bash
  python motec_elm327_bridge.py --demo --vehicle 1
  ```

- **Custom URL Backend** (jika Backend tidak berjalan di `127.0.0.1:8000`):
  ```bash
  python motec_elm327_bridge.py --port COM3 --vehicle 1 --url http://127.0.0.1:8000/api/telemetry/ingest
  ```

Bridge akan melakukan inisialisasi ELM327 lalu membaca RPM (`010C`), Speed (`010D`), suhu mesin ECT (`0105`), bukaan gas TPS (`0111`), serta memeriksa DTC (`03`) tiap 30 detik dan mengirimkannya ke Backend secara real-time.

---

## 4B. Menghubungkan Aplikasi Mobile (`Mobile/MotecMob`) ke OBD-II / IOT

Saat `IOT/motec_elm327_bridge.py` dijalankan, HTTP Bridge untuk mobile otomatis aktif di port `8765` (`http://0.0.0.0:8765`).

1. Jalankan Backend agar bisa diakses HP di jaringan WiFi yang sama:
   ```bash
   cd Backend
   php artisan serve --host=0.0.0.0 --port=8000
   ```
2. Jalankan Python Bridge di PC/laptop yang tersambung ke ELM327:
   ```bash
   cd IOT
   python motec_elm327_bridge.py --port COM3 --vehicle 1
   ```
3. Buka aplikasi **MotecMob** di Android/iOS, tekan ikon **⚙️ Pengaturan**, lalu isi URL Backend (`http://IP_PC:8000`) dan URL IOT Bridge (`http://IP_PC:8765`). *(Untuk Emulator Android gunakan `10.0.2.2`, untuk iOS Simulator gunakan `127.0.0.1`.)*
4. Buka tab **ELM327/IOT** lalu pilih:
   - **🐍 IOT Bridge** untuk terhubung ke `motec_elm327_bridge.py` dan mengirim AT Command / Scan DTC langsung dari HP, atau
   - **🌐 WiFi** untuk menghubungkan adapter ELM327 WiFi via proxy Backend.

---

## 5. Membaca & Menghapus Kode Gangguan (DTC)

Di halaman `/elm327.html` setelah adapter terhubung:
- Klik **"Scan DTC ECU (Mode 03)"** untuk membaca kode kerusakan dari memori ECU (didekode lewat `POST /api/elm327/decode` dan disimpan ke MOTEC).
- Klik **"Reset MIL / Clear DTC (Mode 04)"** untuk mengirim perintah `04` ke ECU dan membersihkan DTC aktif di Backend (`POST /api/dtc/clear/{vehicle_id}`).

---

## 6. Troubleshooting Cepat

| Masalah | Penyebab Umum | Solusi |
| :--- | :--- | :--- |
| Status `Kontak OFF / Menunggu` | Kunci kontak motor masih OFF atau jalur K-Line/CAN adapter tidak cocok | Putar kontak ke **ON**, cek ulang pinout kabel adapter motor, atau coba ubah protokol (`ATSP5` / `ATSP6` / `ATSP3`) |
| `Browser Anda belum mendukung Web Serial API` | Dibuka lewat Firefox/Safari atau browser versi lama | Gunakan **Google Chrome** atau **Microsoft Edge** terbaru |
| Port COM tidak muncul di popup browser | Bluetooth belum di-pair, driver USB CH340/FTDI belum terpasang, atau port sedang dipakai aplikasi lain | Pair ulang Bluetooth, cek **Device Manager → Ports**, pastikan tidak ada script Python/aplikasi lain yang sedang membuka COM port yang sama |
| Respons `TIMEOUT` atau karakter acak di terminal ELM327 | Baud rate adapter berbeda dari `38400` | Coba ganti Baud Rate ke `115200` atau `9600` lalu hubungkan ulang |
| Data tidak muncul di Dashboard / Live HUD | Backend belum jalan atau centang sinkronisasi mati | Pastikan `php artisan serve` aktif di port `8000` dan opsi **"Sinkronkan ke MOTEC Real-Time"** tercentang |
