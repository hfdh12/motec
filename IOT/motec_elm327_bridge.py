#!/usr/bin/env python3
"""
==============================================================================
MOTEC (Motor Technical Check) - ELM327 OBD-II Telemetry Bridge
==============================================================================
Script jembatan telemetri Python mandiri untuk menghubungkan adapter ELM327
(USB, Bluetooth Serial COM, atau WiFi TCP/IP) ke sistem MOTEC (Backend API
dan aplikasi Mobile MotecMob).

Penggunaan:
    # 1. Menggunakan port serial USB / Bluetooth:
    python motec_elm327_bridge.py --port COM3 --baud 38400 --vehicle 1

    # 2. Menggunakan adapter ELM327 WiFi:
    python motec_elm327_bridge.py --wifi 192.168.0.10:35000 --vehicle 1

    # 3. Mode Uji Coba Virtual (Demo Tanpa Hardware Fisik):
    python motec_elm327_bridge.py --demo --vehicle 1
==============================================================================
"""

import argparse
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import math
import re
import socket
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

# Coba import pyserial jika tersedia
try:
    import serial
    import serial.tools.list_ports

    HAS_SERIAL = True
except ImportError:
    HAS_SERIAL = False


class Elm327Connection:
    """Kelas abstraksi komunikasi serial atau socket TCP untuk ELM327."""

    def __init__(self, port=None, baud=38400, wifi=None, demo=False):
        self.port = port
        self.baud = baud
        self.wifi = wifi
        self.demo = demo
        self.ser = None
        self.sock = None
        self.protocol = "Unknown"
        self.battery_v = 12.6
        self._cmd_lock = threading.Lock()

    def connect(self):
        if self.demo:
            print("[INFO] Berjalan dalam mode DEMO SIMULASI (tanpa hardware fisik).")
            return True

        if self.wifi:
            parts = self.wifi.split(":")
            host = parts[0]
            port = int(parts[1]) if len(parts) > 1 else 35000
            print(f"[INFO] Menghubungkan ke ELM327 WiFi di {host}:{port}...")
            self.sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
            self.sock.settimeout(3.0)
            self.sock.connect((host, port))
            print("[OK] Terhubung ke socket TCP ELM327.")
            return True

        if not HAS_SERIAL:
            print("[ERROR] Modul 'pyserial' belum terpasang.")
            print("        Silakan jalankan: pip install pyserial")
            return False

        if not self.port:
            ports = list(serial.tools.list_ports.comports())
            if not ports:
                print("[ERROR] Tidak ada port COM / serial yang terdeteksi.")
                return False
            self.port = ports[0].device
            print(f"[INFO] Menggunakan port serial otomatis: {self.port}")

        print(f"[INFO] Membuka port serial {self.port} pada {self.baud} baud...")
        self.ser = serial.Serial(self.port, self.baud, timeout=1.5)
        time.sleep(0.5)
        print("[OK] Port serial terbuka.")
        return True

    def send_cmd(self, cmd, timeout=2.0):
        with self._cmd_lock:
            if self.demo:
                return self._demo_response(cmd)

            clean_cmd = cmd.strip() + "\r"
            if self.ser:
                self.ser.reset_input_buffer()
                self.ser.write(clean_cmd.encode("latin-1"))
                raw = self._read_until_prompt(self.ser, timeout)
                return raw.decode("latin-1", errors="ignore").strip()

            if self.sock:
                self.sock.sendall(clean_cmd.encode("latin-1"))
                raw = b""
                start = time.time()
                while time.time() - start < timeout:
                    chunk = self.sock.recv(64)
                    if not chunk:
                        break
                    raw += chunk
                    if b">" in raw:
                        break
                return raw.decode("latin-1", errors="ignore").strip()

            return ""

    def _read_until_prompt(self, ser, timeout):
        res = bytearray()
        start = time.time()
        while time.time() - start < timeout:
            if ser.in_waiting:
                c = ser.read(1)
                if not c:
                    break
                res.extend(c)
                if c == b">":
                    break
            else:
                time.sleep(0.02)
        return bytes(res)

    def init_elm327(self):
        """Inisialisasi handshake standar ELM327 AT Commands."""
        print("[1/5] Mengirim ATZ (Reset adapter)...")
        r = self.send_cmd("ATZ")
        print(f"      Respons: {r}")
        time.sleep(0.5)

        print("[2/5] Mengatur opsi ATE0 (Echo off) & ATL0 (Linefeed off)...")
        self.send_cmd("ATE0")
        self.send_cmd("ATL0")
        self.send_cmd("ATS0")  # Spaces off

        print("[3/5] Mengatur protokol ATSP0 (Auto Protocol)...")
        self.send_cmd("ATSP0")
        dp = self.send_cmd("ATDP")
        self.protocol = dp.replace("OK", "").replace("SEARCHING", "").strip() or "ISO 15765-4 CAN"
        print(f"      Protokol terdeteksi: {self.protocol}")

        print("[4/5] Membaca voltase sistem baterai (ATRV)...")
        rv = self.send_cmd("ATRV")
        m = re.search(r"([0-9]+\.?[0-9]*)", rv)
        if m:
            self.battery_v = float(m.group(1))
        print(f"      Voltase Aki Motor: {self.battery_v} V")

        print("[5/5] Menguji komunikasi ECU dengan PID 0100...")
        p0100 = self.send_cmd("0100")
        print(f"      Respons 0100: {p0100}")
        if "UNABLE" in p0100 or "NO DATA" in p0100:
            print("[WARN] ECU belum merespon. Pastikan kunci kontak motor dalam posisi ON!")
        else:
            print("[OK] Komunikasi ECU motor aktif dan siap membaca sensor!")

    def _demo_response(self, cmd):
        cmd = cmd.strip().upper()
        t = time.time()
        if cmd == "ATZ":
            return "ELM327 v1.5"
        if cmd == "ATI":
            return "ELM327 v1.5 OBDII"
        if cmd in ("ATE0", "ATL0", "ATS0", "ATSP0"):
            return "OK"
        if cmd == "ATDP":
            return "ISO 15765-4 (CAN 11/500)"
        if cmd == "ATRV":
            return "14.2V"
        if cmd == "0100":
            return "4100BE3FB811"
        if cmd == "010C":  # RPM
            rpm = int(1800 + math.sin(t) * 1000 + 40)
            raw = rpm * 4
            a = (raw >> 8) & 0xFF
            b = raw & 0xFF
            return f"410C{a:02X}{b:02X}"
        if cmd == "010D":  # Speed
            spd = max(0, int((math.sin(t) + 1) * 35))
            return f"410D{spd:02X}"
        if cmd == "0105":  # Coolant ECT
            ect = 84 + int(math.sin(t * 0.1) * 3)
            return f"4105{(ect + 40):02X}"
        if cmd == "0111":  # Throttle TPS
            tps = max(0, int((math.sin(t) + 1) * 30))
            raw = int((tps * 255) / 100)
            return f"4111{raw:02X}"
        if cmd == "03":  # DTC
            return "4301150562"
        if cmd == "04":  # Clear DTC
            return "44"
        return "NO DATA"


def decode_dtc_response(raw_resp):
    """Parse Mode 03 (43 xx xx ...) hex response into DTC codes."""
    clean_dtc = re.sub(r"[^0-9A-Fa-f]", "", raw_resp).upper()
    if "43" not in clean_dtc or len(clean_dtc) <= 2:
        return []

    sub = clean_dtc[clean_dtc.index("43") + 2 :]
    dtcs = []
    for i in range(0, len(sub) - 3, 4):
        pair = sub[i : i + 4]
        if pair == "0000":
            continue
        b1 = int(pair[0:2], 16)
        prefix = ["P", "C", "B", "U"][(b1 & 0xC0) >> 6]
        code = f"{prefix}{(b1 & 0x30) >> 4}{hex(b1 & 0x0F)[2:].upper()}{pair[2:4]}"
        if code not in dtcs:
            dtcs.append(code)
    return dtcs


def decode_pid(raw_resp, cmd_hint=""):
    """Decode string respons hex OBD-II ke angka metrik."""
    res = {}

    if cmd_hint.strip().upper() == "ATRV" or "V" in raw_resp.upper():
        m = re.search(r"([0-9]+\.?[0-9]*)", raw_resp)
        if m:
            res["battery_voltage_v"] = float(m.group(1))

    clean = re.sub(r"[^0-9A-Fa-f]", "", raw_resp).upper()

    if "410C" in clean:
        idx = clean.index("410C") + 4
        hex_data = clean[idx : idx + 4]
        if len(hex_data) == 4:
            a = int(hex_data[0:2], 16)
            b = int(hex_data[2:4], 16)
            res["engine_rpm"] = round(((a * 256) + b) / 4)

    if "410D" in clean:
        idx = clean.index("410D") + 4
        hex_data = clean[idx : idx + 2]
        if len(hex_data) == 2:
            res["speed_kmh"] = float(int(hex_data, 16))

    if "4105" in clean:
        idx = clean.index("4105") + 4
        hex_data = clean[idx : idx + 2]
        if len(hex_data) == 2:
            res["engine_temp_c"] = float(int(hex_data, 16) - 40)

    if "4111" in clean:
        idx = clean.index("4111") + 4
        hex_data = clean[idx : idx + 2]
        if len(hex_data) == 2:
            res["tps_throttle_percent"] = round((int(hex_data, 16) * 100.0) / 255.0, 1)

    if "410B" in clean:
        idx = clean.index("410B") + 4
        hex_data = clean[idx : idx + 2]
        if len(hex_data) == 2:
            res["map_sensor_kpa"] = float(int(hex_data, 16))

    if "410F" in clean:
        idx = clean.index("410F") + 4
        hex_data = clean[idx : idx + 2]
        if len(hex_data) == 2:
            res["ambient_temp_c"] = float(int(hex_data, 16) - 40)

    if "4114" in clean:
        idx = clean.index("4114") + 4
        hex_data = clean[idx : idx + 2]
        if len(hex_data) == 2:
            res["o2_sensor_v"] = round(int(hex_data, 16) / 200.0, 2)

    if "412F" in clean:
        idx = clean.index("412F") + 4
        hex_data = clean[idx : idx + 2]
        if len(hex_data) == 2:
            res["fuel_level_percent"] = round((int(hex_data, 16) * 100.0) / 255.0, 1)

    if "415C" in clean:
        idx = clean.index("415C") + 4
        hex_data = clean[idx : idx + 2]
        if len(hex_data) == 2:
            res["engine_temp_c"] = float(int(hex_data, 16) - 40)

    if "4146" in clean:
        idx = clean.index("4146") + 4
        hex_data = clean[idx : idx + 2]
        if len(hex_data) == 2:
            res["ambient_temp_c"] = float(int(hex_data, 16) - 40)

    if "4142" in clean:
        idx = clean.index("4142") + 4
        hex_data = clean[idx : idx + 4]
        if len(hex_data) == 4:
            a = int(hex_data[0:2], 16)
            b = int(hex_data[2:4], 16)
            res["battery_voltage_v"] = round(((a * 256) + b) / 1000.0, 2)

    if "41A6" in clean:
        idx = clean.index("41A6") + 4
        hex_data = clean[idx : idx + 8]
        if len(hex_data) == 8:
            a = int(hex_data[0:2], 16)
            b = int(hex_data[2:4], 16)
            c = int(hex_data[4:6], 16)
            d = int(hex_data[6:8], 16)
            res["odometer_km"] = round(((a << 24) + (b << 16) + (c << 8) + d) / 10.0, 1)

    dtcs = decode_dtc_response(raw_resp)
    if dtcs:
        res["dtc_codes"] = dtcs

    return res


def post_json(url, payload, timeout=1.5):
    """Kirim JSON POST request ke target endpoint."""
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=data,
        headers={"Content-Type": "application/json", "Accept": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return 200 <= resp.status < 300
    except Exception:
        return False


def get_json(url, timeout=2.0):
    """Ambil JSON GET request dari Backend API."""
    req = urllib.request.Request(url, headers={"Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            if 200 <= resp.status < 300:
                return json.loads(resp.read().decode("utf-8"))
    except Exception:
        return None
    return None


def fetch_vehicle_odometer(backend_base, vehicle_id):
    """Ambil odometer terakhir kendaraan dari Backend sebagai baseline awal."""
    detail = get_json(f"{backend_base}/api/vehicles/{vehicle_id}")
    if isinstance(detail, dict):
        vehicle = detail.get("vehicle") or {}
        if "current_odometer_km" in vehicle and vehicle["current_odometer_km"] is not None:
            try:
                return float(vehicle["current_odometer_km"])
            except (TypeError, ValueError):
                pass
    return 0.0


def derive_backend_base(ingest_url):
    """Ekstrak base URL Backend dari endpoint ingest."""
    parsed = urllib.parse.urlparse(ingest_url)
    return f"{parsed.scheme}://{parsed.netloc}"


def start_mobile_http_server(host, port, elm, state, state_lock, ingest_url, default_vehicle_id):
    """Jalankan HTTP server ringan agar aplikasi Mobile (MotecMob) bisa terhubung ke IOT Bridge."""
    backend_base = derive_backend_base(ingest_url)

    class MobileBridgeHandler(BaseHTTPRequestHandler):
        def log_message(self, format, *args):
            return

        def _send_json(self, code, payload):
            body = json.dumps(payload).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, Accept")
            self.end_headers()
            self.wfile.write(body)

        def _read_json_body(self):
            length = int(self.headers.get("Content-Length", "0") or 0)
            if length <= 0:
                return {}
            raw = self.rfile.read(length).decode("utf-8", errors="ignore")
            try:
                return json.loads(raw)
            except Exception:
                return {}

        def do_OPTIONS(self):
            self._send_json(200, {"status": "ok"})

        def do_GET(self):
            if self.path.split("?")[0] == "/status":
                with state_lock:
                    snapshot = dict(state)
                self._send_json(200, snapshot)
                return
            if path == "/odometer":
                vehicle_id = int(body.get("vehicle_id") or default_vehicle_id)
                try:
                    odo_km = float(body.get("odometer_km"))
                except (TypeError, ValueError):
                    self._send_json(400, {"status": "error", "message": "Nilai odometer_km wajib valid"})
                    return
                ok = post_json(
                    f"{backend_base}/api/vehicles/{vehicle_id}/odometer",
                    {
                        "odometer_km": odo_km,
                        "source": body.get("source") or "manual",
                        "force_override": bool(body.get("force_override", False)),
                        "notes": body.get("notes") or "Rekam odo via IOT Bridge",
                    },
                    timeout=2.5,
                )
                if ok:
                    with state_lock:
                        state["tracked_odometer_km"] = odo_km
                self._send_json(
                    200 if ok else 502,
                    {
                        "status": "success" if ok else "error",
                        "vehicle_id": vehicle_id,
                        "odometer_km": odo_km,
                    },
                )
                return

            self._send_json(404, {"status": "error", "message": "Endpoint tidak ditemukan"})

        def do_POST(self):
            path = self.path.split("?")[0]
            body = self._read_json_body()

            if path == "/command":
                cmd = str(body.get("command", "")).strip()
                if not cmd:
                    self._send_json(400, {"status": "error", "message": "Parameter command wajib diisi"})
                    return
                resp = elm.send_cmd(cmd)
                decoded = decode_pid(resp, cmd)
                self._send_json(
                    200,
                    {
                        "status": "success",
                        "command": cmd,
                        "response": resp,
                        "decoded": decoded,
                    },
                )
                return

            if path == "/dtc/scan":
                vehicle_id = int(body.get("vehicle_id") or default_vehicle_id)
                raw = elm.send_cmd("03")
                dtcs = decode_dtc_response(raw)
                with state_lock:
                    state["active_dtcs"] = dtcs
                if dtcs:
                    post_json(ingest_url, {"vehicle_id": vehicle_id, "dtc_codes": dtcs}, timeout=2.0)
                self._send_json(
                    200,
                    {
                        "status": "success",
                        "vehicle_id": vehicle_id,
                        "raw": raw,
                        "dtc_codes": dtcs,
                    },
                )
                return

            if path == "/dtc/clear":
                vehicle_id = int(body.get("vehicle_id") or default_vehicle_id)
                raw = elm.send_cmd("04")
                with state_lock:
                    state["active_dtcs"] = []
                backend_ok = post_json(f"{backend_base}/api/dtc/clear/{vehicle_id}", {}, timeout=2.0)
                self._send_json(
                    200,
                    {
                        "status": "success",
                        "vehicle_id": vehicle_id,
                        "raw": raw,
                        "backend_cleared": backend_ok,
                        "message": "Perintah Clear DTC (Mode 04) telah dikirim.",
                    },
                )
                return

            if path == "/odometer":
                vehicle_id = int(body.get("vehicle_id") or default_vehicle_id)
                try:
                    odo_km = float(body.get("odometer_km"))
                except (TypeError, ValueError):
                    self._send_json(400, {"status": "error", "message": "Nilai odometer_km wajib valid"})
                    return
                ok = post_json(
                    f"{backend_base}/api/vehicles/{vehicle_id}/odometer",
                    {
                        "odometer_km": odo_km,
                        "source": body.get("source") or "manual",
                        "force_override": bool(body.get("force_override", False)),
                        "notes": body.get("notes") or "Rekam odo via IOT Bridge",
                    },
                    timeout=2.5,
                )
                if ok:
                    with state_lock:
                        state["tracked_odometer_km"] = odo_km
                self._send_json(
                    200 if ok else 502,
                    {
                        "status": "success" if ok else "error",
                        "vehicle_id": vehicle_id,
                        "odometer_km": odo_km,
                    },
                )
                return

            self._send_json(404, {"status": "error", "message": "Endpoint tidak ditemukan"})

    server = ThreadingHTTPServer((host, port), MobileBridgeHandler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server


def main():
    parser = argparse.ArgumentParser(
        description="MOTEC ELM327 OBD-II Motorcycle Telemetry Bridge"
    )
    parser.add_argument("--port", help="Port serial (misal: COM3, /dev/ttyUSB0)")
    parser.add_argument("--baud", type=int, default=38400, help="Baud rate (default: 38400)")
    parser.add_argument("--wifi", help="Host WiFi ELM327 (misal: 192.168.0.10:35000)")
    parser.add_argument("--vehicle", type=int, default=1, help="ID Kendaraan MOTEC (default: 1)")
    parser.add_argument(
        "--url",
        default="http://127.0.0.1:8000/api/telemetry/ingest",
        help="URL Endpoint Ingest MOTEC",
    )
    parser.add_argument(
        "--demo", action="store_true", help="Gunakan mode simulasi virtual tanpa hardware"
    )
    parser.add_argument(
        "--mobile-host",
        default="0.0.0.0",
        help="Host bind HTTP server untuk aplikasi Mobile MotecMob (default: 0.0.0.0)",
    )
    parser.add_argument(
        "--mobile-port",
        type=int,
        default=8765,
        help="Port HTTP Bridge untuk aplikasi Mobile MotecMob (0 untuk menonaktifkan, default: 8765)",
    )
    args = parser.parse_args()

    print("==================================================================")
    print("      🏍️  MOTEC - ELM327 OBD-II MOTORCYCLE TELEMETRY BRIDGE       ")
    print("==================================================================")
    print(f"Target MOTEC API : {args.url}")
    print(f"Vehicle Profile  : ID {args.vehicle}")
    if args.mobile_port > 0:
        print(f"Mobile Bridge    : http://{args.mobile_host}:{args.mobile_port}")
    print("------------------------------------------------------------------")

    elm = Elm327Connection(port=args.port, baud=args.baud, wifi=args.wifi, demo=args.demo)
    if not elm.connect():
        sys.exit(1)

    elm.init_elm327()

    backend_base = derive_backend_base(ingest_url=args.url)
    initial_odo = fetch_vehicle_odometer(backend_base, args.vehicle)

    state_lock = threading.Lock()
    bridge_state = {
        "service": "motec-iot-bridge",
        "connected": True,
        "demo": bool(args.demo),
        "port": elm.port,
        "wifi": elm.wifi,
        "protocol": elm.protocol,
        "battery_v": elm.battery_v,
        "vehicle_id": args.vehicle,
        "backend_url": args.url,
        "tracked_odometer_km": initial_odo,
        "latest_telemetry": {},
        "active_dtcs": [],
        "last_sync_ok": False,
        "last_sync_at": None,
    }

    mobile_server = None
    if args.mobile_port > 0:
        mobile_server = start_mobile_http_server(
            args.mobile_host,
            args.mobile_port,
            elm,
            bridge_state,
            state_lock,
            args.url,
            args.vehicle,
        )

    print("\n[INFO] Memulai loop pembacaan data sensor kontinu (Ctrl+C untuk keluar)...")
    last_dtc_check = 0
    last_extra_check = 0
    last_trip_sample_at = 0.0
    odo_supported_by_ecu = None
    tracked_odometer_km = initial_odo
    extra_pid_failures = {}
    unsupported_extra_pids = set()
    extra_cache = {}

    try:
        while True:
            t0 = time.time()
            with state_lock:
                if bridge_state.get("tracked_odometer_km", 0.0) > tracked_odometer_km or bridge_state.get("tracked_odometer_km", 0.0) > 0 and abs(bridge_state["tracked_odometer_km"] - tracked_odometer_km) > 1.0:
                    tracked_odometer_km = float(bridge_state["tracked_odometer_km"])

            telemetry = {
                "vehicle_id": args.vehicle,
                "battery_voltage_v": elm.battery_v,
                **extra_cache,
            }

            r_rpm = elm.send_cmd("010C")
            telemetry.update(decode_pid(r_rpm))

            r_spd = elm.send_cmd("010D")
            spd_decoded = decode_pid(r_spd)
            telemetry.update(spd_decoded)

            now_ts = time.time()
            if "speed_kmh" in spd_decoded and odo_supported_by_ecu is not True:
                spd_kmh = float(spd_decoded["speed_kmh"])
                if last_trip_sample_at > 0 and spd_kmh > 0:
                    delta_km = (spd_kmh * (now_ts - last_trip_sample_at)) / 3600.0
                    if delta_km > 0:
                        tracked_odometer_km = round(tracked_odometer_km + delta_km, 3)
                        telemetry["odometer_km"] = round(tracked_odometer_km, 1)
                        telemetry["odometer_source"] = "obd_trip"
                last_trip_sample_at = now_ts

            r_ect = elm.send_cmd("0105")
            telemetry.update(decode_pid(r_ect))

            r_tps = elm.send_cmd("0111")
            telemetry.update(decode_pid(r_tps))

            if time.time() - last_extra_check > 3:
                last_extra_check = time.time()
                rv = decode_pid(elm.send_cmd("ATRV"), "ATRV")
                if "battery_voltage_v" in rv:
                    elm.battery_v = rv["battery_voltage_v"]
                    telemetry["battery_voltage_v"] = elm.battery_v

                for pid in ("010B", "010F", "0146", "0114", "012F", "015C", "01A6"):
                    if pid in unsupported_extra_pids:
                        continue
                    resp = elm.send_cmd(pid)
                    decoded = decode_pid(resp)
                    if decoded:
                        extra_pid_failures[pid] = 0
                        if pid == "01A6" and "odometer_km" in decoded:
                            odo_supported_by_ecu = True
                            tracked_odometer_km = max(tracked_odometer_km, float(decoded["odometer_km"]))
                            decoded["odometer_km"] = round(tracked_odometer_km, 1)
                            decoded["odometer_source"] = "obd_01a6"
                        extra_cache.update(decoded)
                        telemetry.update(decoded)
                    elif "NO DATA" in resp or "UNABLE" in resp or "ERROR" in resp:
                        extra_pid_failures[pid] = extra_pid_failures.get(pid, 0) + 1
                        if extra_pid_failures[pid] >= 2:
                            unsupported_extra_pids.add(pid)
                            if pid == "01A6":
                                odo_supported_by_ecu = False

            with state_lock:
                bridge_state["tracked_odometer_km"] = tracked_odometer_km

            if time.time() - last_dtc_check > 30:
                last_dtc_check = time.time()
                r_dtc = elm.send_cmd("03")
                dtcs = decode_dtc_response(r_dtc)
                with state_lock:
                    bridge_state["active_dtcs"] = dtcs
                if dtcs:
                    telemetry["dtc_codes"] = dtcs
                    print(f"[⚠️ DTC AKTIF TERBACA] {dtcs}")

            ok = post_json(args.url, telemetry)
            with state_lock:
                bridge_state["latest_telemetry"] = telemetry
                bridge_state["last_sync_ok"] = ok
                bridge_state["last_sync_at"] = datetime.now(timezone.utc).isoformat()

            status_symbol = "🟢" if ok else "🔴"

            print(
                f"\r{status_symbol} [MOTEC SYNC] "
                f"RPM: {telemetry.get('engine_rpm', 0):>5} | "
                f"Speed: {telemetry.get('speed_kmh', 0):>3.0f} km/h | "
                f"ECT: {telemetry.get('engine_temp_c', 0):>3.0f}°C | "
                f"TPS: {telemetry.get('tps_throttle_percent', 0):>3.0f}% | "
                f"Volt: {telemetry.get('battery_voltage_v', 12.6):>4.1f}V",
                end="",
                flush=True,
            )

            elapsed = time.time() - t0
            time.sleep(max(0.05, 0.3 - elapsed))

    except KeyboardInterrupt:
        print("\n\n[INFO] Bridge dihentikan oleh pengguna.")
        if mobile_server:
            mobile_server.shutdown()


if __name__ == "__main__":
    main()
