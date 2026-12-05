# MOTEC — Modul IoT & ELM327 OBD-II Bridge

Folder ini berisi jembatan telemetri perangkat keras (**ELM327 OBD-II** via USB Serial, Bluetooth Serial COM, atau WiFi TCP/IP) untuk mengirim data sensor ECU sepeda motor langsung ke **Backend REST API MOTEC**.

## Instalasi Dependensi

```bash
cd IOT
pip install -r requirements.txt
```

## Cara Menjalankan

Pastikan server `Backend/` sudah aktif di `http://127.0.0.1:8000` (atau sesuaikan `--url`).

```bash
# 1. Menggunakan port serial USB / Bluetooth COM:
python motec_elm327_bridge.py --port COM3 --baud 38400 --vehicle 1

# 2. Menggunakan adapter ELM327 WiFi:
python motec_elm327_bridge.py --wifi 192.168.0.10:35000 --vehicle 1

# 3. Mode Simulasi Demo (uji coba tanpa hardware fisik):
python motec_elm327_bridge.py --demo --vehicle 1
```

Saat bridge berjalan, **Mobile HTTP Bridge** juga otomatis aktif di `http://0.0.0.0:8765` (`/status`, `/command`, `/dtc/scan`, `/dtc/clear`) sehingga aplikasi **MotecMob** (Android/iOS) dapat terhubung langsung dari HP. Gunakan `--mobile-port 0` bila ingin menonaktifkannya.

Endpoint target Backend default: `POST http://127.0.0.1:8000/api/telemetry/ingest`.

Untuk langkah lengkap pairing kabel adapter motor, Bluetooth/USB COM port, WiFi ELM327, dan troubleshooting, baca [PANDUAN_PAIRING_OBD2.md](./PANDUAN_PAIRING_OBD2.md).
