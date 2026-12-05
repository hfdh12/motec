import {
  apiFetch,
  escapeHtml,
  populateVehicleSelect,
  resolveVehiclesAndSelectedId,
} from '../api.js';
import { Motec } from '../app.js';
import { buildPageUrl, initLayout } from '../layout.js';
import { MotecTelemetryClient } from '../live-telemetry.js';

let VEHICLE_ID = 1;
let connectionTransport = null; // 'serial' | 'ble' | 'wifi' | null
let serialPort = null;
let serialReader = null;
let readableStreamClosed = null;
let bleDevice = null;
let bleServer = null;
let bleWriteChar = null;
let bleNotifyChar = null;
let wifiTarget = { host: '192.168.0.10', port: 35000 };
let isConnected = false;
let pollingInterval = null;
let isPollingBusy = false;
let isSyncBusy = false;
let demoInterval = null;
let isDemoRunning = false;
let responseBuffer = '';
let pendingCommandResolver = null;
let commandQueue = Promise.resolve();
let passiveTelemetryClient = null;
let activeProtocolLabel = '--';
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();
const telemetryChannel =
  typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('motec_telemetry') : null;

const BLE_UART_PROFILES = [
  {
    service: '0000fff0-0000-1000-8000-00805f9b34fb',
    notify: '0000fff1-0000-1000-8000-00805f9b34fb',
    write: '0000fff2-0000-1000-8000-00805f9b34fb',
  },
  {
    service: '0000ffe0-0000-1000-8000-00805f9b34fb',
    notify: '0000ffe1-0000-1000-8000-00805f9b34fb',
    write: '0000ffe1-0000-1000-8000-00805f9b34fb',
  },
  {
    service: 'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
    notify: 'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f',
    write: 'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f',
  },
  {
    service: '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
    notify: '6e400003-b5a3-f393-e0a9-e50e24dcca9e',
    write: '6e400002-b5a3-f393-e0a9-e50e24dcca9e',
  },
];

function hasActiveConnection() {
  return isConnected || isDemoRunning;
}

function broadcastObdStatus(connected) {
  if (!telemetryChannel) return;
  telemetryChannel.postMessage({
    type: 'obd_status',
    vehicle_id: VEHICLE_ID,
    connected: Boolean(connected),
    transport: isDemoRunning ? 'demo' : connectionTransport,
    protocol: activeProtocolLabel,
    device_uid: connected ? `ELM327-OBD2-${VEHICLE_ID}` : null,
    timestamp: new Date().toISOString(),
  });
}

/**
 * Jalankan interval melalui Blob Web Worker agar timer polling tidak di-throttle
 * oleh browser ketika tab ELM327 berada di background (saat membuka Live HUD di tab lain).
 */
function startBackgroundSafeInterval(callback, intervalMs) {
  try {
    const code = `const id = setInterval(() => postMessage('tick'), ${intervalMs}); self.onclose = () => clearInterval(id);`;
    const blob = new Blob([code], { type: 'application/javascript' });
    const blobUrl = URL.createObjectURL(blob);
    const worker = new Worker(blobUrl);
    worker.onmessage = () => callback();
    return {
      stop: () => {
        worker.terminate();
        URL.revokeObjectURL(blobUrl);
      },
    };
  } catch {
    const id = setInterval(callback, intervalMs);
    return {
      stop: () => clearInterval(id),
    };
  }
}

const currentTelemetry = {
  vehicle_id: VEHICLE_ID,
  engine_rpm: 0,
  speed_kmh: 0,
  engine_temp_c: 85,
  battery_voltage_v: 12.6,
  tps_throttle_percent: 0,
  map_sensor_kpa: 101.3,
  ambient_temp_c: 30,
  o2_sensor_v: 0.45,
  fuel_level_percent: 75,
  odometer_km: 1000,
};

const TELEMETRY_KEYS = [
  'engine_rpm',
  'speed_kmh',
  'engine_temp_c',
  'battery_voltage_v',
  'tps_throttle_percent',
  'map_sensor_kpa',
  'ambient_temp_c',
  'o2_sensor_v',
  'fuel_level_percent',
  'odometer_km',
];

const liveObdFields = new Set();
let fuelSupportedByEcu = null; // null = belum diuji, true = OBD 012F, false = manual/tidak di ECU
let fuelUnsupportedNotified = false;
let odoSupportedByEcu = null; // null = belum diuji, true = OBD 01A6, false = manual/speedometer
let odoUnsupportedNotified = false;
let lastTripSampleAt = 0;

function updateOdometerUiStatus() {
  const badge = document.getElementById('odoSourceBadge');
  const hint = document.getElementById('odoSyncHint');
  const valEl = document.getElementById('subValOdo');
  const inputEl = document.getElementById('odoManualInput');

  const km = Math.max(0, Number(currentTelemetry.odometer_km ?? 0));
  if (inputEl && document.activeElement !== inputEl) {
    inputEl.value = String(Math.round(km * 10) / 10);
  }
  if (valEl) {
    const formatted = km.toLocaleString('id-ID', { maximumFractionDigits: 1 });
    valEl.innerText = odoSupportedByEcu === false ? `${formatted} km (Manual)` : `${formatted} km`;
  }
  if (badge) {
    if (odoSupportedByEcu === true) {
      badge.className = 'badge badge-success';
      badge.innerText = 'OBD 01A6 Aktif';
    } else if (odoSupportedByEcu === false) {
      badge.className = 'badge badge-warning';
      badge.innerText = 'Manual (Non-ECU)';
    } else {
      badge.className = 'badge badge-info';
      badge.innerText = isConnected ? 'Mengecek 01A6...' : 'Menunggu';
    }
  }
  if (hint) {
    if (odoSupportedByEcu === true) {
      hint.innerText = '✅ Odometer total terbaca langsung dari ECU lewat OBD PID 01A6.';
    } else if (odoSupportedByEcu === false) {
      hint.innerText =
        'ℹ️ ECU motor tidak mengirim PID 01A6 (odometer tersimpan di speedometer). Isi angka km aktual di bawah:';
    } else {
      hint.innerText =
        '🛣️ Sinkronkan odometer aktual (jika ECU tidak mengirim PID 01A6 — otomatis bertambah saat jalan):';
    }
  }
}

function updateFuelUiStatus() {
  const badge = document.getElementById('fuelSourceBadge');
  const hint = document.getElementById('fuelSyncHint');
  const valEl = document.getElementById('subValFuel');
  const rangeEl = document.getElementById('fuelManualRange');
  const lblEl = document.getElementById('fuelManualValLabel');

  const pct = Math.max(0, Math.min(100, Math.round(Number(currentTelemetry.fuel_level_percent ?? 0))));
  if (rangeEl) rangeEl.value = String(pct);
  if (lblEl) lblEl.innerText = `${pct} %`;

  if (valEl) {
    valEl.innerText =
      fuelSupportedByEcu === false ? `${pct} % (Manual)` : `${pct} %`;
  }

  if (badge) {
    if (fuelSupportedByEcu === true) {
      badge.className = 'badge badge-success';
      badge.innerText = 'OBD 012F Aktif';
    } else if (fuelSupportedByEcu === false) {
      badge.className = 'badge badge-warning';
      badge.innerText = 'Manual (Non-ECU)';
    } else {
      badge.className = 'badge badge-info';
      badge.innerText = isConnected ? 'Mengecek 012F...' : 'Menunggu';
    }
  }

  if (hint) {
    if (fuelSupportedByEcu === true) {
      hint.innerText = '✅ Level bensin terbaca langsung dari ECU lewat OBD PID 012F.';
    } else if (fuelSupportedByEcu === false) {
      hint.innerText =
        'ℹ️ ECU motor tidak mengirim PID 012F (pelampung ke speedometer). Samakan bar bensin aktual di bawah:';
    } else {
      hint.innerText =
        '⛽ Sinkronkan bensin aktual (jika motor tidak mengirim PID 012F ke ECU):';
    }
  }
}

function resetLiveHardwareSession() {
  liveObdFields.clear();
  fuelSupportedByEcu = null;
  fuelUnsupportedNotified = false;
  odoSupportedByEcu = null;
  odoUnsupportedNotified = false;
  lastTripSampleAt = 0;
  document.getElementById('subValMap').innerText = '-- kPa';
  document.getElementById('subValIat').innerText = '-- °C';
  document.getElementById('subValO2').innerText = '-- V';
  document.getElementById('gaugeTemp').innerText = '--';
  document.getElementById('gaugeTps').innerText = '--';
  updateFuelUiStatus();
  updateOdometerUiStatus();
}

function buildLiveIngestPayload() {
  if (isDemoRunning) {
    const demoPayload = { vehicle_id: VEHICLE_ID };
    for (const k of TELEMETRY_KEYS) {
      demoPayload[k] = currentTelemetry[k];
    }
    return demoPayload;
  }

  const payload = { vehicle_id: VEHICLE_ID };
  for (const field of liveObdFields) {
    if (currentTelemetry[field] !== undefined && currentTelemetry[field] !== null) {
      payload[field] = currentTelemetry[field];
    }
  }
  if (liveObdFields.has('odometer_km')) {
    payload.odometer_source = odoSupportedByEcu === true ? 'obd_01a6' : 'obd_trip';
  }
  return payload;
}

function capitalize(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function selectMethod(method) {
  ['serial', 'ble', 'wifi', 'demo'].forEach((m) => {
    const panel = document.getElementById('method' + capitalize(m));
    if (panel) panel.style.display = m === method ? 'block' : 'none';
    const btn = document.getElementById('tabBtn' + capitalize(m));
    if (btn) {
      btn.className = m === method ? 'btn btn-primary btn-sm' : 'btn btn-outline btn-sm';
    }
  });

  document.getElementById('activeMethodBadge').innerText = {
    serial: 'Web Serial (USB/BT)',
    ble: 'Bluetooth BLE',
    wifi: 'WiFi TCP/IP',
    demo: 'Simulasi Virtual',
  }[method];
}

function logTerm(msg, type = 'info') {
  const term = document.getElementById('terminalScreen');
  const now = new Date().toTimeString().split(' ')[0];
  let prefix = `[${now}] `;
  if (type === 'tx') prefix += 'TX > ';
  else if (type === 'rx') prefix += 'RX < ';
  else prefix += '[INFO] ';

  term.textContent += `\n${prefix}${msg}`;
  term.scrollTop = term.scrollHeight;
}

function clearTerminal() {
  document.getElementById('terminalScreen').textContent = '[SISTEM] Terminal dibersihkan.';
}

function setHandshakeStep(stepId, state) {
  const el = document.getElementById(stepId);
  if (!el) return;
  el.classList.remove('done', 'active');
  if (state === 'done') el.classList.add('done');
  if (state === 'active') el.classList.add('active');
}

function updateAdapterStatus(connected, title, sub) {
  const badge = document.getElementById('adapterStatusBadge');
  const titleEl = document.getElementById('adapterStatusText');
  const subEl = document.getElementById('adapterSubText');

  if (connected) {
    badge.style.borderColor = '#00e676';
    badge.style.background = 'rgba(0, 230, 118, 0.15)';
    badge.style.boxShadow = '0 0 15px rgba(0, 230, 118, 0.3)';
    badge.innerHTML = '✅';
    titleEl.style.color = '#00e676';
  } else {
    badge.style.borderColor = 'var(--red-crit)';
    badge.style.background = 'rgba(255, 42, 85, 0.15)';
    badge.style.boxShadow = '0 0 15px rgba(255, 42, 85, 0.2)';
    badge.innerHTML = '🔌';
    titleEl.style.color = 'var(--red-crit)';
  }
  titleEl.innerText = title;
  subEl.innerText = sub;
}

function handleIncomingData(chunk) {
  responseBuffer += chunk;
  while (responseBuffer.includes('>')) {
    const idx = responseBuffer.indexOf('>');
    const completeResponse = responseBuffer.slice(0, idx).trim();
    responseBuffer = responseBuffer.slice(idx + 1);

    if (completeResponse.length > 0) {
      logTerm(completeResponse, 'rx');
    }
    if (pendingCommandResolver) {
      const resolve = pendingCommandResolver;
      pendingCommandResolver = null;
      resolve(completeResponse || 'OK');
    }
  }
}

async function readSerialStream() {
  const textDecoder = new TextDecoderStream();
  readableStreamClosed = serialPort.readable.pipeTo(textDecoder.writable);
  serialReader = textDecoder.readable.getReader();

  try {
    while (true) {
      const { value, done } = await serialReader.read();
      if (done) break;
      if (value) handleIncomingData(value);
    }
  } catch (err) {
    if (isConnected) {
      console.error('Serial read error:', err);
      logTerm(`Serial read berhenti: ${err.message}`, 'error');
    }
  }
}

function sendCommand(cmd, timeoutMs = 2500) {
  const run = async () => {
    if (!isConnected || !connectionTransport) {
      throw new Error('Adapter ELM327 belum terhubung.');
    }

    if (connectionTransport === 'wifi') {
      logTerm(cmd, 'tx');
      const res = await apiFetch('/api/elm327/wifi-proxy', {
        method: 'POST',
        body: JSON.stringify({
          host: wifiTarget.host,
          port: wifiTarget.port,
          command: cmd.trim(),
        }),
      });
      const reply = (res.response || 'OK').trim();
      if (reply.length > 0) logTerm(reply, 'rx');
      return reply || 'OK';
    }

    if (connectionTransport === 'ble') {
      if (!bleWriteChar) {
        throw new Error('Karakteristik tulis BLE tidak tersedia.');
      }
      logTerm(cmd, 'tx');
      responseBuffer = '';

      let timer = null;
      const responsePromise = new Promise((resolve) => {
        pendingCommandResolver = (val) => {
          if (timer) clearTimeout(timer);
          resolve(val);
        };
        timer = setTimeout(() => {
          if (pendingCommandResolver) {
            pendingCommandResolver = null;
            logTerm(`Timeout menunggu respons BLE '${cmd}' (${timeoutMs}ms)`, 'error');
            resolve('TIMEOUT');
          }
        }, timeoutMs);
      });

      const payload = textEncoder.encode(cmd + '\r');
      for (let i = 0; i < payload.length; i += 20) {
        const chunk = payload.slice(i, i + 20);
        if (bleWriteChar.properties.writeWithoutResponse && bleWriteChar.writeValueWithoutResponse) {
          await bleWriteChar.writeValueWithoutResponse(chunk);
        } else {
          await bleWriteChar.writeValue(chunk);
        }
      }

      return responsePromise;
    }

    if (!serialPort || !serialPort.writable) {
      throw new Error('Port serial belum terbuka.');
    }

    logTerm(cmd, 'tx');
    responseBuffer = '';

    const writer = serialPort.writable.getWriter();
    let timer = null;

    const responsePromise = new Promise((resolve) => {
      pendingCommandResolver = (val) => {
        if (timer) clearTimeout(timer);
        resolve(val);
      };
      timer = setTimeout(() => {
        if (pendingCommandResolver) {
          pendingCommandResolver = null;
          logTerm(`Timeout menunggu respons '${cmd}' (${timeoutMs}ms)`, 'error');
          resolve('TIMEOUT');
        }
      }, timeoutMs);
    });

    try {
      await Promise.race([
        writer.write(textEncoder.encode(cmd + '\r')),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error(`Write timeout pada perintah ${cmd}`)), timeoutMs)
        ),
      ]);
    } finally {
      writer.releaseLock();
    }

    return responsePromise;
  };

  const next = commandQueue.then(run, run);
  commandQueue = next.catch(() => {});
  return next;
}

function applyTelemetryToUi(t) {
  if (!t) return;
  if (t.engine_rpm !== undefined) {
    document.getElementById('gaugeRpm').innerText = Number(t.engine_rpm).toLocaleString();
  }
  if (t.speed_kmh !== undefined) {
    document.getElementById('gaugeSpeed').innerText = Math.round(Number(t.speed_kmh));
  }
  if (t.engine_temp_c !== undefined) {
    const temp = Number(t.engine_temp_c);
    const tempEl = document.getElementById('gaugeTemp');
    tempEl.innerText = `${Math.round(temp)} °C`;
    tempEl.style.color = temp > 105 ? 'var(--red-crit)' : '#00e676';
  }
  if (t.tps_throttle_percent !== undefined) {
    document.getElementById('gaugeTps').innerText = `${Math.round(Number(t.tps_throttle_percent))}%`;
  }
  if (t.battery_voltage_v !== undefined) {
    const vText = `${Number(t.battery_voltage_v).toFixed(1)} V`;
    document.getElementById('quickBattery').innerText = vText;
    document.getElementById('subValBatt').innerText = vText;
  }
  if (t.map_sensor_kpa !== undefined) {
    document.getElementById('subValMap').innerText = `${Math.round(Number(t.map_sensor_kpa))} kPa`;
  }
  if (t.ambient_temp_c !== undefined) {
    document.getElementById('subValIat').innerText = `${Math.round(Number(t.ambient_temp_c))} °C`;
  }
  if (t.o2_sensor_v !== undefined) {
    document.getElementById('subValO2').innerText = `${Number(t.o2_sensor_v).toFixed(2)} V`;
  }
  if (t.fuel_level_percent !== undefined) {
    updateFuelUiStatus();
  }
  if (t.odometer_km !== undefined) {
    updateOdometerUiStatus();
  }
}

function decodeAndApplyPid(pidKey, raw) {
  if (!raw || typeof raw !== 'string') return false;
  const clean = raw.replace(/[^0-9A-Fa-f]/g, '').toUpperCase();
  const normalizedKey = String(pidKey || '').trim().toUpperCase();
  const checkAll = normalizedKey === 'AUTO';
  let matched = false;

  if (normalizedKey === 'ATRV' || (checkAll && raw.includes('V'))) {
    const match = raw.match(/([0-9]+\.?[0-9]*)/);
    if (match) {
      currentTelemetry.battery_voltage_v = parseFloat(match[1]);
      liveObdFields.add('battery_voltage_v');
      matched = true;
    }
    applyTelemetryToUi(currentTelemetry);
    return matched;
  }

  if ((checkAll || normalizedKey === '410C' || normalizedKey === '010C') && clean.includes('410C')) {
    const idx = clean.indexOf('410C') + 4;
    const hex = clean.substring(idx, idx + 4);
    if (hex.length >= 4) {
      const a = parseInt(hex.substring(0, 2), 16);
      const b = parseInt(hex.substring(2, 4), 16);
      currentTelemetry.engine_rpm = Math.round((a * 256 + b) / 4);
      liveObdFields.add('engine_rpm');
      matched = true;
    }
  }

  if ((checkAll || normalizedKey === '410D' || normalizedKey === '010D') && clean.includes('410D')) {
    const idx = clean.indexOf('410D') + 4;
    const hex = clean.substring(idx, idx + 2);
    if (hex.length >= 2) {
      currentTelemetry.speed_kmh = parseInt(hex, 16);
      liveObdFields.add('speed_kmh');
      matched = true;
    }
  }

  if ((checkAll || normalizedKey === '4105' || normalizedKey === '0105') && clean.includes('4105')) {
    const idx = clean.indexOf('4105') + 4;
    const hex = clean.substring(idx, idx + 2);
    if (hex.length >= 2) {
      currentTelemetry.engine_temp_c = parseInt(hex, 16) - 40;
      liveObdFields.add('engine_temp_c');
      matched = true;
    }
  }

  if ((checkAll || normalizedKey === '415C' || normalizedKey === '015C') && clean.includes('415C')) {
    const idx = clean.indexOf('415C') + 4;
    const hex = clean.substring(idx, idx + 2);
    if (hex.length >= 2) {
      currentTelemetry.engine_temp_c = parseInt(hex, 16) - 40;
      liveObdFields.add('engine_temp_c');
      matched = true;
    }
  }

  if ((checkAll || normalizedKey === '4142' || normalizedKey === '0142') && clean.includes('4142')) {
    const idx = clean.indexOf('4142') + 4;
    const hex = clean.substring(idx, idx + 4);
    if (hex.length >= 4) {
      const a = parseInt(hex.substring(0, 2), 16);
      const b = parseInt(hex.substring(2, 4), 16);
      currentTelemetry.battery_voltage_v = Number((((a * 256) + b) / 1000).toFixed(2));
      liveObdFields.add('battery_voltage_v');
      matched = true;
    }
  }

  if ((checkAll || normalizedKey === '4111' || normalizedKey === '0111') && clean.includes('4111')) {
    const idx = clean.indexOf('4111') + 4;
    const hex = clean.substring(idx, idx + 2);
    if (hex.length >= 2) {
      currentTelemetry.tps_throttle_percent = Math.round((parseInt(hex, 16) * 100) / 255);
      liveObdFields.add('tps_throttle_percent');
      matched = true;
    }
  }

  if ((checkAll || normalizedKey === '410B' || normalizedKey === '010B') && clean.includes('410B')) {
    const idx = clean.indexOf('410B') + 4;
    const hex = clean.substring(idx, idx + 2);
    if (hex.length >= 2) {
      currentTelemetry.map_sensor_kpa = parseInt(hex, 16);
      liveObdFields.add('map_sensor_kpa');
      matched = true;
    }
  }

  if ((checkAll || normalizedKey === '410F' || normalizedKey === '010F') && clean.includes('410F')) {
    const idx = clean.indexOf('410F') + 4;
    const hex = clean.substring(idx, idx + 2);
    if (hex.length >= 2) {
      currentTelemetry.ambient_temp_c = parseInt(hex, 16) - 40;
      liveObdFields.add('ambient_temp_c');
      matched = true;
    }
  }

  if ((checkAll || normalizedKey === '4146' || normalizedKey === '0146') && clean.includes('4146')) {
    const idx = clean.indexOf('4146') + 4;
    const hex = clean.substring(idx, idx + 2);
    if (hex.length >= 2) {
      currentTelemetry.ambient_temp_c = parseInt(hex, 16) - 40;
      liveObdFields.add('ambient_temp_c');
      matched = true;
    }
  }

  if ((checkAll || normalizedKey === '4114' || normalizedKey === '0114') && clean.includes('4114')) {
    const idx = clean.indexOf('4114') + 4;
    const hex = clean.substring(idx, idx + 2);
    if (hex.length >= 2) {
      currentTelemetry.o2_sensor_v = Number((parseInt(hex, 16) / 200).toFixed(2));
      liveObdFields.add('o2_sensor_v');
      matched = true;
    }
  }

  if ((checkAll || normalizedKey === '412F' || normalizedKey === '012F') && clean.includes('412F')) {
    const idx = clean.indexOf('412F') + 4;
    const hex = clean.substring(idx, idx + 2);
    if (hex.length >= 2) {
      currentTelemetry.fuel_level_percent = Math.round((parseInt(hex, 16) * 100) / 255);
      liveObdFields.add('fuel_level_percent');
      fuelSupportedByEcu = true;
      matched = true;
    }
  }

  if ((checkAll || normalizedKey === '41A6' || normalizedKey === '01A6') && clean.includes('41A6')) {
    const idx = clean.indexOf('41A6') + 4;
    const hex = clean.substring(idx, idx + 8);
    if (hex.length >= 8) {
      const a = parseInt(hex.substring(0, 2), 16);
      const b = parseInt(hex.substring(2, 4), 16);
      const c = parseInt(hex.substring(4, 6), 16);
      const d = parseInt(hex.substring(6, 8), 16);
      currentTelemetry.odometer_km = Number(
        (((a * 16777216 + b * 65536 + c * 256 + d) / 10)).toFixed(1)
      );
      liveObdFields.add('odometer_km');
      odoSupportedByEcu = true;
      matched = true;
    }
  }

  if (matched) {
    applyTelemetryToUi(currentTelemetry);
  }
  return matched;
}

function broadcastTelemetry(overridePayload = null) {
  if (!telemetryChannel) return;
  const telemetry = overridePayload || buildLiveIngestPayload();
  telemetryChannel.postMessage({
    type: 'telemetry_update',
    vehicle_id: VEHICLE_ID,
    telemetry: {
      ...telemetry,
      timestamp: new Date().toISOString(),
    },
    source: isDemoRunning ? 'elm327-demo' : `elm327-${connectionTransport || 'serial'}`,
    protocol: activeProtocolLabel,
    connected: hasActiveConnection(),
  });
}

async function syncTelemetryToMotec() {
  const payload = buildLiveIngestPayload();
  broadcastTelemetry(payload);
  if (Object.keys(payload).length <= 1) return;
  if (isSyncBusy) return;
  isSyncBusy = true;
  try {
    await apiFetch('/api/telemetry/ingest', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  } catch (e) {
    console.warn('Backend sync failed:', e);
  } finally {
    isSyncBusy = false;
  }
}

async function syncManualFuelLevel(percent) {
  const pct = Math.max(0, Math.min(100, Math.round(Number(percent))));
  currentTelemetry.fuel_level_percent = pct;
  try {
    localStorage.setItem(`motec_manual_fuel_${VEHICLE_ID}`, String(pct));
  } catch {
    // Ignore storage errors
  }
  updateFuelUiStatus();

  const fuelPayload = { vehicle_id: VEHICLE_ID, fuel_level_percent: pct };
  broadcastTelemetry(fuelPayload);
  try {
    await apiFetch('/api/telemetry/ingest', {
      method: 'POST',
      body: JSON.stringify(fuelPayload),
    });
    logTerm(`Level bensin aktual disinkronkan ke ${pct}% untuk seluruh halaman MOTEC.`);
    Motec.showToast(`Level bensin disinkronkan ke ${pct}%`, 'success');
  } catch (e) {
    Motec.showToast(`Gagal menyimpan level bensin: ${e.message}`, 'danger');
  }
}

async function syncManualOdometer(kmValue) {
  const km = Number(String(kmValue).replace(',', '.'));
  if (Number.isNaN(km) || km < 0) {
    Motec.showToast('Masukkan nilai odometer aktual yang valid (>= 0 km).', 'warning');
    return;
  }
  const roundedKm = Number(km.toFixed(1));
  try {
    const res = await apiFetch(`/api/vehicles/${VEHICLE_ID}/odometer`, {
      method: 'POST',
      body: JSON.stringify({
        odometer_km: roundedKm,
        source: 'manual',
        force_override: true,
        notes: 'Kalibrasi manual dari halaman ELM327',
      }),
    });
    currentTelemetry.odometer_km = res.current_odometer_km ?? roundedKm;
    updateOdometerUiStatus();

    broadcastTelemetry({ vehicle_id: VEHICLE_ID, odometer_km: currentTelemetry.odometer_km });
    if (telemetryChannel) {
      telemetryChannel.postMessage({
        type: 'maintenance_updated',
        vehicle_id: VEHICLE_ID,
      });
    }
    logTerm(
      `Odometer aktual direkam ke ${Number(currentTelemetry.odometer_km).toLocaleString('id-ID')} km (tracker sparepart diperbarui).`
    );
    Motec.showToast(
      `Odometer direkam ke ${Number(currentTelemetry.odometer_km).toLocaleString('id-ID')} km`,
      'success'
    );
  } catch (e) {
    Motec.showToast(`Gagal menyimpan odometer: ${e.message}`, 'danger');
  }
}

async function registerDeviceWithBackend() {
  const modelMap = {
    serial: 'ELM327 Bluetooth/USB Serial v1.5',
    ble: `ELM327 BLE (${bleDevice?.name || 'BLE Adapter'})`,
    wifi: `ELM327 WiFi (${wifiTarget.host}:${wifiTarget.port})`,
  };
  const deviceUid = `ELM327-OBD2-${VEHICLE_ID}`;
  try {
    await apiFetch(`/api/elm327/register/${VEHICLE_ID}`, {
      method: 'POST',
      body: JSON.stringify({
        device_uid: deviceUid,
        device_model: modelMap[connectionTransport] || 'ELM327 Bluetooth/USB v1.5',
        firmware_version: 'v1.5 OBD-II',
      }),
    });
    logTerm('Perangkat ELM327 berhasil didaftarkan ke profil kendaraan MOTEC.');
    if (telemetryChannel) {
      telemetryChannel.postMessage({
        type: 'elm327_registered',
        vehicle_id: VEHICLE_ID,
        device_uid: deviceUid,
        transport: connectionTransport,
      });
    }
  } catch (e) {
    console.warn('Device registration skip:', e);
  }
}

async function runHandshake() {
  logTerm('Memulai prosedur inisialisasi ELM327...');

  setHandshakeStep('stepReset', 'active');
  const atzResp = await sendCommand('ATZ', 3000);
  if (atzResp === 'TIMEOUT') {
    logTerm(
      'ATZ tidak mendapat balasan. Tips: pastikan kontak motor ON, coba ubah Baud Rate (9600 / 115200), atau pilih "OBDII - Paired" di popup port.',
      'error'
    );
    updateAdapterStatus(
      true,
      'ELM327 Menunggu Respons (ATZ Timeout)',
      'Coba baud rate lain (9600/115200) atau pilih port "OBDII - Paired".'
    );
  }
  await new Promise((r) => setTimeout(r, 600));
  await sendCommand('ATE0', 1200);
  await sendCommand('ATL0', 1200);
  await sendCommand('ATS0', 1200);
  setHandshakeStep('stepReset', 'done');

  setHandshakeStep('stepProtocol', 'active');
  const chosenProto = document.getElementById('selProtocol').value;
  await sendCommand(chosenProto, 1500);
  const protoResp = await sendCommand('ATDP', 1500);
  activeProtocolLabel =
    protoResp === 'TIMEOUT'
      ? '--'
      : protoResp.replace(/OK|SEARCHING|\r|\n/g, '').trim() || 'ISO 15765-4';
  document.getElementById('quickProtocol').innerText = activeProtocolLabel;
  setHandshakeStep('stepProtocol', 'done');

  setHandshakeStep('stepBattery', 'active');
  const voltResp = await sendCommand('ATRV', 1500);
  if (voltResp !== 'TIMEOUT') {
    decodeAndApplyPid('ATRV', voltResp);
  }
  setHandshakeStep('stepBattery', 'done');

  setHandshakeStep('stepPids', 'active');
  logTerm('Menguji komunikasi ke ECU motor (tunggu proses SEARCHING)...');
  let ecuCheck = await sendCommand('0100', 6500);
  if (
    ecuCheck.includes('UNABLE') ||
    ecuCheck.includes('NO DATA') ||
    ecuCheck.includes('TIMEOUT')
  ) {
    // Fallback: beberapa ECU motor tidak mendukung 0100 tetapi merespons 010C (RPM)
    ecuCheck = await sendCommand('010C', 4500);
  }

  if (
    ecuCheck.includes('UNABLE') ||
    ecuCheck.includes('NO DATA') ||
    ecuCheck.includes('TIMEOUT') ||
    ecuCheck.includes('ERROR')
  ) {
    document.getElementById('quickEcuStatus').innerText = 'ECU Tidak Terhubung';
    document.getElementById('quickEcuStatus').style.color = 'var(--amber-warn)';
    updateAdapterStatus(
      true,
      'ELM327 Siap, ECU Motor Tidak Merespons',
      `Respons ECU: ${ecuCheck}. Cek kontak ON, kabel adapter, atau coba protokol manual.`
    );
    logTerm(
      `ECU belum merespons (${ecuCheck}). Cek: 1) Kontak motor ON / mesin hidup, 2) Kabel adapter OBD2 ke soket motor terpasang benar, 3) Coba ganti protokol (ATSP6 / ATSP5 / ATSP3).`,
      'error'
    );
    return false;
  }

  document.getElementById('quickEcuStatus').innerText = 'ECU Terhubung (OK)';
  document.getElementById('quickEcuStatus').style.color = '#00e676';
  setHandshakeStep('stepPids', 'done');
  updateAdapterStatus(true, 'ELM327 Terhubung & Siap', 'Komunikasi dengan ECU motor aktif.');
  logTerm('Komunikasi dengan ECU motor berhasil terjalin!', 'info');
  registerDeviceWithBackend();
  broadcastObdStatus(true);
  return true;
}

async function processDtcResponse(dtcResp, ingestIfFound = true) {
  const data = await apiFetch('/api/elm327/decode', {
    method: 'POST',
    body: JSON.stringify({ responses: { '03': dtcResp } }),
  });
  const codes = data.decoded?.dtc_codes || [];
  renderDtcResults(codes);

  if (ingestIfFound && codes.length > 0) {
    await apiFetch('/api/telemetry/ingest', {
      method: 'POST',
      body: JSON.stringify({ vehicle_id: VEHICLE_ID, dtc_codes: codes }),
    });
  }
  if (telemetryChannel) {
    telemetryChannel.postMessage({
      type: 'dtc_update',
      vehicle_id: VEHICLE_ID,
      dtc_codes: codes,
    });
  }
  return codes;
}

function startPollingLoop() {
  const rateMs = Math.max(800, parseInt(document.getElementById('selPollRate').value, 10) || 800);
  if (pollingInterval) pollingInterval.stop();
  isPollingBusy = false;
  let consecutiveFailures = 0;
  let pollCycle = 0;
  let lastDtcCheckAt = 0;
  let tempPid = '0105';
  let tempFailCount = 0;
  let tempDisabled = false;
  const unsupportedOptionalPids = new Set();
  const optionalFailCount = {};

  document.getElementById('pollStatusIndicator').innerText = `Polling Aktif (${rateMs}ms)`;

  pollingInterval = startBackgroundSafeInterval(async () => {
    if (!isConnected || isPollingBusy) return;
    isPollingBusy = true;
    try {
      const rpmResp = await sendCommand('010C', 1500);
      decodeAndApplyPid('410C', rpmResp);

      const spdResp = await sendCommand('010D', 1500);
      let tripOdoChanged = false;
      if (decodeAndApplyPid('410D', spdResp) && odoSupportedByEcu !== true) {
        const nowTs = Date.now();
        if (lastTripSampleAt > 0 && currentTelemetry.speed_kmh > 0) {
          const deltaKm = (currentTelemetry.speed_kmh * (nowTs - lastTripSampleAt)) / 3600000;
          if (deltaKm > 0) {
            currentTelemetry.odometer_km = Number((currentTelemetry.odometer_km + deltaKm).toFixed(3));
            liveObdFields.add('odometer_km');
            tripOdoChanged = true;
            updateOdometerUiStatus();
          }
        }
        lastTripSampleAt = nowTs;
      }
      if (!tripOdoChanged && odoSupportedByEcu !== true) {
        liveObdFields.delete('odometer_km');
      }

      let ectResp = 'NO DATA';
      if (!tempDisabled) {
        ectResp = await sendCommand(tempPid, 1200);
        const tempOk = decodeAndApplyPid('41' + tempPid.slice(2), ectResp);
        if (tempOk) {
          tempFailCount = 0;
        } else if (
          ectResp === 'TIMEOUT' ||
          ectResp.includes('NO DATA') ||
          ectResp.includes('UNABLE') ||
          ectResp.includes('ERROR')
        ) {
          tempFailCount += 1;
          if (tempFailCount >= 2 && tempPid === '0105') {
            tempPid = '015C'; // Fallback suhu oli mesin (EOT) untuk motor air-cooled
            tempFailCount = 0;
          } else if (tempFailCount >= 2 && tempPid === '015C') {
            tempDisabled = true;
            logTerm('PID suhu mesin (0105/015C) tidak tersedia di ECU motor ini.', 'info');
          }
        }
      }

      const tpsResp = await sendCommand('0111', 1500);
      decodeAndApplyPid('4111', tpsResp);

      // Setiap 3 siklus: perbarui voltase aki & sensor OBD sekunder (MAP, IAT, O2, Fuel, Odometer)
      if (pollCycle % 3 === 0) {
        const rvResp = await sendCommand('ATRV', 1200);
        if (!decodeAndApplyPid('ATRV', rvResp)) {
          const vEcuResp = await sendCommand('0142', 1200);
          decodeAndApplyPid('4142', vEcuResp);
        }

        for (const pid of ['010B', '010F', '0146', '0114', '012F', '01A6']) {
          if (pid === '0146' && liveObdFields.has('ambient_temp_c') && !unsupportedOptionalPids.has('010F')) {
            continue;
          }
          if (unsupportedOptionalPids.has(pid)) continue;
          const resp = await sendCommand(pid, 1200);
          const ok = decodeAndApplyPid('41' + pid.slice(2), resp);
          if (ok) {
            optionalFailCount[pid] = 0;
          } else if (
            resp === 'TIMEOUT' ||
            resp.includes('NO DATA') ||
            resp.includes('UNABLE') ||
            resp.includes('ERROR')
          ) {
            optionalFailCount[pid] = (optionalFailCount[pid] || 0) + 1;
            if (optionalFailCount[pid] >= 2) {
              unsupportedOptionalPids.add(pid);
              if (pid === '012F') {
                fuelSupportedByEcu = false;
                liveObdFields.delete('fuel_level_percent');
                updateFuelUiStatus();
                if (!fuelUnsupportedNotified) {
                  fuelUnsupportedNotified = true;
                  logTerm(
                    'PID 012F (Level Bensin) tidak tersedia di ECU motor ini — sensor pelampung terhubung langsung ke panel speedometer. Gunakan kontrol Sinkronkan Bensin Aktual.',
                    'info'
                  );
                }
              } else if (pid === '01A6') {
                odoSupportedByEcu = false;
                liveObdFields.delete('odometer_km');
                updateOdometerUiStatus();
                if (!odoUnsupportedNotified) {
                  odoUnsupportedNotified = true;
                  logTerm(
                    'PID 01A6 (Odometer Total) tidak tersedia di ECU motor ini — total km tersimpan di panel speedometer. Gunakan kontrol Sinkronkan Odometer Aktual.',
                    'info'
                  );
                }
              }
            }
          }
        }

        if (pollCycle === 0) {
          const supported = Array.from(liveObdFields).join(', ') || 'belum ada';
          logTerm(`Sensor live terdeteksi dari ECU: ${supported}`);
        }
      }
      pollCycle += 1;

      const allFailed = [rpmResp, spdResp, ectResp, tpsResp].every(
        (r) => r === 'TIMEOUT' || r.includes('UNABLE') || r.includes('NO DATA')
      );
      if (allFailed) {
        consecutiveFailures += 1;
        if (consecutiveFailures >= 3) {
          stopPollingLoop();
          logTerm(
            'Polling dijeda karena ECU tidak merespons 3x berturut-turut. Gunakan Quick Macros setelah kontak/kabel siap.',
            'error'
          );
          return;
        }
      } else {
        consecutiveFailures = 0;
      }

      // Pemindaian DTC Mode 03 otomatis tiap 20 detik
      if (Date.now() - lastDtcCheckAt >= 20000) {
        lastDtcCheckAt = Date.now();
        const dtcResp = await sendCommand('03', 2000);
        if (dtcResp && !dtcResp.includes('TIMEOUT') && !dtcResp.includes('UNABLE')) {
          await processDtcResponse(dtcResp, true).catch(() => {});
        }
      }

      broadcastObdStatus(true);
      if (document.getElementById('chkAutoSync').checked) {
        await syncTelemetryToMotec();
      } else {
        broadcastTelemetry();
      }
    } catch (e) {
      console.warn('Polling cycle skip:', e);
    } finally {
      isPollingBusy = false;
    }
  }, rateMs);
}

function stopPollingLoop() {
  if (pollingInterval) {
    pollingInterval.stop();
    pollingInterval = null;
  }
  isPollingBusy = false;
  document.getElementById('pollStatusIndicator').innerText = 'Idle';
}

const handlePortDisconnect = () => {
  if (!isConnected) return;
  logTerm('Perangkat Serial/Bluetooth ELM327 terputus dari sistem.', 'error');
  Motec.showToast('Koneksi ELM327 terputus secara fisik.', 'warning');
  disconnectAdapter();
};

const handleBleDisconnect = () => {
  if (!isConnected || connectionTransport !== 'ble') return;
  logTerm('Koneksi Bluetooth BLE terputus dari perangkat.', 'error');
  Motec.showToast('Koneksi Bluetooth BLE terputus.', 'warning');
  disconnectAdapter();
};

function handleBleCharacteristicChanged(event) {
  const chunk = textDecoder.decode(event.target.value);
  if (chunk) handleIncomingData(chunk);
}

async function connectSerial() {
  if (!('serial' in navigator)) {
    alert(
      'Browser Anda belum mendukung Web Serial API. Silakan gunakan Google Chrome, Microsoft Edge, atau Opera terbaru.'
    );
    return;
  }

  if (isDemoRunning) toggleDemoMode();
  if (isConnected) await disconnectAdapter();

  const baudRate = parseInt(document.getElementById('selBaudRate').value, 10) || 38400;

  try {
    logTerm('Membuka pemilih port serial...');
    setHandshakeStep('stepPort', 'active');
    serialPort = await navigator.serial.requestPort();
    await serialPort.open({ baudRate, flowControl: 'none' });
    await serialPort
      .setSignals({ dataTerminalReady: true, requestToSend: true })
      .catch(() => {});
    serialPort.addEventListener('disconnect', handlePortDisconnect);

    connectionTransport = 'serial';
    isConnected = true;
    resetLiveHardwareSession();
    setHandshakeStep('stepPort', 'done');
    logTerm(`Port serial berhasil dibuka pada baud rate ${baudRate} bps.`);

    document.getElementById('btnConnectSerial').style.display = 'none';
    document.getElementById('btnDisconnectSerial').style.display = 'inline-flex';
    updateAdapterStatus(true, 'ELM327 Terhubung (Serial)', 'Sedang inisialisasi handshake ECU...');

    readSerialStream();
    const ecuConnected = await runHandshake();
    if (ecuConnected) {
      startPollingLoop();
    }
  } catch (err) {
    console.error(err);
    logTerm(`Gagal menghubungkan serial port: ${err.message}`, 'error');
    setHandshakeStep('stepPort', '');
    setHandshakeStep('stepReset', '');
    updateAdapterStatus(false, 'Koneksi Gagal', err.message);
    await disconnectAdapter().catch(() => {});
  }
}

async function disconnectAdapter() {
  stopPollingLoop();
  const prevTransport = connectionTransport;
  isConnected = false;
  connectionTransport = null;
  pendingCommandResolver = null;

  if (serialReader) {
    await serialReader.cancel().catch(() => {});
    if (readableStreamClosed) {
      await readableStreamClosed.catch(() => {});
      readableStreamClosed = null;
    }
    serialReader = null;
  }
  if (serialPort) {
    serialPort.removeEventListener('disconnect', handlePortDisconnect);
    await serialPort.close().catch(() => {});
    serialPort = null;
  }

  if (bleNotifyChar) {
    bleNotifyChar.removeEventListener('characteristicvaluechanged', handleBleCharacteristicChanged);
    await bleNotifyChar.stopNotifications().catch(() => {});
    bleNotifyChar = null;
  }
  bleWriteChar = null;
  if (bleDevice) {
    bleDevice.removeEventListener('gattserverdisconnected', handleBleDisconnect);
    if (bleDevice.gatt?.connected) {
      bleDevice.gatt.disconnect();
    }
    bleDevice = null;
    bleServer = null;
  }

  ['stepPort', 'stepReset', 'stepProtocol', 'stepBattery', 'stepPids'].forEach((id) =>
    setHandshakeStep(id, '')
  );

  document.getElementById('btnConnectSerial').style.display = 'inline-flex';
  document.getElementById('btnDisconnectSerial').style.display = 'none';
  document.getElementById('btnConnectBle').style.display = 'inline-flex';
  document.getElementById('btnDisconnectBle').style.display = 'none';
  document.getElementById('btnTestWifi').style.display = 'inline-flex';
  document.getElementById('btnDisconnectWifi').style.display = 'none';

  activeProtocolLabel = '--';
  broadcastObdStatus(false);
  updateAdapterStatus(false, 'ELM327 Terputus', 'Koneksi adapter telah dihentikan.');
  if (prevTransport) {
    logTerm(`Koneksi ${prevTransport.toUpperCase()} ditutup.`);
  }
}

function renderDtcResults(items) {
  const container = document.getElementById('dtcListContainer');
  const countBadge = document.getElementById('dtcCountBadge');

  if (!items || items.length === 0) {
    countBadge.innerText = '0 Kode Terdeteksi';
    countBadge.style.background = 'rgba(0, 230, 118, 0.2)';
    countBadge.style.color = '#00e676';
    container.innerHTML = `
      <div style="text-align: center; padding: 24px 0; color: var(--text-muted);">
        <div style="font-size: 36px; margin-bottom: 10px;">✅</div>
        <div style="font-size: 15px; font-weight: 700; color: #00e676;">ECU Bersih dari Kode Gangguan (Normal)</div>
        <div style="font-size: 13px; margin-top: 4px;">Tekan tombol "Scan DTC ECU (Mode 03)" di atas untuk memeriksa memori diagnostik motor secara langsung via ELM327.</div>
      </div>
    `;
    return;
  }

  countBadge.innerText = `${items.length} Kode Aktif`;
  countBadge.style.background = 'rgba(255, 42, 85, 0.25)';
  countBadge.style.color = 'var(--red-crit)';

  const cards = items
    .map((item) => {
      const code = typeof item === 'string' ? item : item.code;
      const title =
        typeof item === 'string'
          ? 'Gangguan Sensor ECU Terdeteksi'
          : item.title_id || 'Gangguan Sensor Mesin';
      const desc =
        typeof item === 'string'
          ? 'Kode malfungsi aktif terbaca langsung dari protokol OBD-II Mode 03.'
          : item.description_id || '';
      return `
        <div style="background: var(--bg-surface-elevated); border-left: 4px solid var(--red-crit); padding: 14px 18px; border-radius: var(--radius-sm); display: flex; justify-content: space-between; align-items: center;">
          <div>
            <div style="font-family: var(--font-mono); font-size: 16px; font-weight: 800; color: var(--red-crit);">${escapeHtml(code)}</div>
            <div style="font-size: 14px; font-weight: 700; color: #fff; margin-top: 2px;">${escapeHtml(title)}</div>
            <div style="font-size: 12px; color: var(--text-muted); margin-top: 4px;">${escapeHtml(desc)}</div>
          </div>
          <span class="badge badge-danger">MIL AKTIF</span>
        </div>
      `;
    })
    .join('');

  container.innerHTML = `<div style="display: flex; flex-direction: column; gap: 12px;">${cards}</div>`;
}

async function readDtcFromElm() {
  logTerm('Mengirim perintah Mode 03 (Request Trouble Codes) ke ECU...');
  let dtcResp = '';

  if (isDemoRunning) {
    dtcResp = '43 01 15 05 62';
  } else if (isConnected) {
    dtcResp = await sendCommand('03', 3000);
  } else {
    alert('Silakan hubungkan adapter ELM327 terlebih dahulu, atau nyalakan Mode Demo.');
    return;
  }

  logTerm(`Respons DTC ECU: ${dtcResp}`);

  try {
    await processDtcResponse(dtcResp, true);
  } catch (err) {
    console.error(err);
    logTerm('Gagal mengurai DTC: ' + err.message, 'error');
  }
}

async function clearDtcViaElm() {
  if (
    !confirm(
      'Peringatan: Perintah Mode 04 akan menghapus kode kesalahan dari memori ECU motor dan mematikan lampu Check Engine (MIL). Lanjutkan?'
    )
  ) {
    return;
  }

  logTerm('Mengirim perintah Mode 04 (Clear DTCs / Reset ECU)...');
  if (isDemoRunning) {
    logTerm('Mode 04 berhasil diuji coba (Simulasi).');
  } else if (isConnected) {
    const clearResp = await sendCommand('04', 3000);
    logTerm(`Respons Clear DTC: ${clearResp}`);
  }

  try {
    await apiFetch(`/api/dtc/clear/${VEHICLE_ID}`, { method: 'POST' });
    renderDtcResults([]);
    if (telemetryChannel) {
      telemetryChannel.postMessage({
        type: 'dtc_update',
        vehicle_id: VEHICLE_ID,
        dtc_codes: [],
      });
    }
    Motec.showToast('Kode DTC berhasil dihapus dari ECU dan sistem MOTEC!', 'success');
  } catch (err) {
    console.error(err);
    Motec.showToast(`Gagal clear DTC: ${err.message}`, 'danger');
  }
}

function toggleDemoMode() {
  const btn = document.getElementById('btnToggleDemo');
  if (isDemoRunning) {
    if (demoInterval) {
      demoInterval.stop();
      demoInterval = null;
    }
    isDemoRunning = false;
    activeProtocolLabel = '--';
    broadcastObdStatus(false);
    btn.innerHTML = '<span>🧪</span> Mulai Aliran Simulasi OBD-II';
    btn.className = 'btn btn-primary';
    updateAdapterStatus(false, 'Simulasi Dihentikan', 'ELM327 offline.');
    logTerm('Mode simulasi virtual dihentikan.');
    return;
  }

  if (isConnected) {
    Motec.showToast('Putuskan koneksi ELM327 terlebih dahulu sebelum menyalakan Demo.', 'warning');
    return;
  }

  isDemoRunning = true;
  activeProtocolLabel = 'ISO 15765-4 (CAN 11/500)';
  btn.innerHTML = '<span>⏹️</span> Hentikan Aliran Simulasi';
  btn.className = 'btn btn-danger';
  updateAdapterStatus(
    true,
    'ELM327 Virtual (Demo Mode)',
    'Menghasilkan respons hex OBD-II real-time.'
  );
  logTerm('Mode simulasi virtual ELM327 aktif.');

  ['stepPort', 'stepReset', 'stepProtocol', 'stepBattery', 'stepPids'].forEach((id) =>
    setHandshakeStep(id, 'done')
  );
  document.getElementById('quickBattery').innerText = '14.2 V';
  document.getElementById('quickProtocol').innerText = activeProtocolLabel;
  document.getElementById('quickEcuStatus').innerText = 'ECU Normal (OK)';
  document.getElementById('quickEcuStatus').style.color = '#00e676';
  broadcastObdStatus(true);

  let t = 0;
  demoInterval = startBackgroundSafeInterval(() => {
    t += 0.1;
    const rpm = Math.round(1800 + Math.sin(t) * 1200 + Math.random() * 80);
    const spd = Math.round(Math.max(0, (rpm - 1500) * 0.035));
    const temp = Math.round(84 + Math.sin(t * 0.2) * 4);
    const tps = Math.round(Math.max(0, Math.sin(t) * 40));

    currentTelemetry.engine_rpm = rpm;
    currentTelemetry.speed_kmh = spd;
    currentTelemetry.engine_temp_c = temp;
    currentTelemetry.tps_throttle_percent = tps;
    currentTelemetry.battery_voltage_v = 14.1;
    currentTelemetry.map_sensor_kpa = Math.round(32 + tps * 1.4);
    currentTelemetry.ambient_temp_c = 30;
    currentTelemetry.o2_sensor_v = Number((0.45 + Math.sin(t * 1.5) * 0.25).toFixed(2));
    currentTelemetry.odometer_km = Number((currentTelemetry.odometer_km + spd / 9000).toFixed(2));

    applyTelemetryToUi(currentTelemetry);
    broadcastObdStatus(true);

    if (document.getElementById('chkAutoSync').checked) {
      syncTelemetryToMotec();
    } else {
      broadcastTelemetry();
    }
  }, 400);
}

async function sendRawCommand(cmd) {
  if (isDemoRunning) {
    logTerm(cmd, 'tx');
    setTimeout(() => {
      let mock = 'OK';
      if (cmd === 'ATZ') mock = 'ELM327 v1.5';
      else if (cmd === 'ATI') mock = 'ELM327 v1.5 OBDII';
      else if (cmd === 'ATRV') mock = '14.2V';
      else if (cmd === 'ATDP') mock = 'ISO 15765-4 (CAN 11/500)';
      else if (cmd === '0100') mock = '41 00 BE 3F B8 11';
      else if (cmd === '010C') mock = '41 0C 1A F8';
      else if (cmd === '0105') mock = '41 05 7C';
      else if (cmd === '03') mock = '43 01 15 05 62';
      logTerm(mock, 'rx');
      decodeAndApplyPid(cmd, mock);
    }, 150);
    return;
  }

  if (!isConnected) {
    alert("Adapter ELM327 belum terhubung. Silakan klik 'Hubungkan Port Serial' terlebih dahulu.");
    return;
  }

  try {
    const resp = await sendCommand(cmd);
    decodeAndApplyPid(cmd, resp);
  } catch (err) {
    logTerm('Error pengiriman: ' + err.message, 'error');
  }
}

async function connectBle() {
  if (!('bluetooth' in navigator)) {
    alert('Browser Anda belum mendukung Web Bluetooth API. Gunakan Chrome atau Edge terbaru.');
    return;
  }

  if (isDemoRunning) toggleDemoMode();
  if (isConnected) await disconnectAdapter();

  try {
    logTerm('Membuka dialog pemindaian Bluetooth Low Energy (BLE)...');
    setHandshakeStep('stepPort', 'active');
    bleDevice = await navigator.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: BLE_UART_PROFILES.map((p) => p.service),
    });

    logTerm(`Menghubungkan ke GATT server ${bleDevice.name || 'Perangkat BLE'}...`);
    bleDevice.addEventListener('gattserverdisconnected', handleBleDisconnect);
    bleServer = await bleDevice.gatt.connect();

    let foundNotify = null;
    let foundWrite = null;
    for (const profile of BLE_UART_PROFILES) {
      try {
        const service = await bleServer.getPrimaryService(profile.service);
        const chars = await service.getCharacteristics();
        for (const c of chars) {
          if (!foundNotify && (c.properties.notify || c.properties.indicate)) {
            foundNotify = c;
          }
          if (!foundWrite && (c.properties.write || c.properties.writeWithoutResponse)) {
            foundWrite = c;
          }
        }
        if (foundNotify && foundWrite) break;
      } catch {
        // Try next BLE UART profile
      }
    }

    if (!foundNotify || !foundWrite) {
      throw new Error(
        'Perangkat BLE ini tidak mengekspos karakteristik UART OBD-II standar (FFF0/FFE0/NUS). Jika memakai modul bawaan motor (CCU), gunakan dongle ELM327 OBD-II terpisah.'
      );
    }

    bleNotifyChar = foundNotify;
    bleWriteChar = foundWrite;
    await bleNotifyChar.startNotifications();
    bleNotifyChar.addEventListener('characteristicvaluechanged', handleBleCharacteristicChanged);

    connectionTransport = 'ble';
    isConnected = true;
    resetLiveHardwareSession();
    setHandshakeStep('stepPort', 'done');
    document.getElementById('btnConnectBle').style.display = 'none';
    document.getElementById('btnDisconnectBle').style.display = 'inline-flex';
    updateAdapterStatus(
      true,
      `ELM327 BLE Terhubung (${bleDevice.name || 'BLE'})`,
      'Menjalankan handshake protokol OBD-II...'
    );
    logTerm(`GATT BLE siap pada ${bleDevice.name || bleDevice.id}.`);

    const ecuConnected = await runHandshake();
    if (ecuConnected) {
      startPollingLoop();
    }
  } catch (e) {
    logTerm('Koneksi BLE gagal/dibatalkan: ' + e.message, 'error');
    setHandshakeStep('stepPort', '');
    updateAdapterStatus(false, 'Koneksi BLE Gagal', e.message);
    await disconnectAdapter().catch(() => {});
  }
}

async function testWifiConnection() {
  if (isDemoRunning) toggleDemoMode();
  if (isConnected) await disconnectAdapter();

  const ip = document.getElementById('wifiIp').value.trim() || '192.168.0.10';
  const port = parseInt(document.getElementById('wifiPort').value, 10) || 35000;
  wifiTarget = { host: ip, port };

  logTerm(`Menghubungi ELM327 WiFi di ${ip}:${port}...`);
  setHandshakeStep('stepPort', 'active');
  try {
    connectionTransport = 'wifi';
    isConnected = true;
    resetLiveHardwareSession();
    setHandshakeStep('stepPort', 'done');

    document.getElementById('btnTestWifi').style.display = 'none';
    document.getElementById('btnDisconnectWifi').style.display = 'inline-flex';
    updateAdapterStatus(true, `ELM327 WiFi Terhubung (${ip}:${port})`, 'Menjalankan handshake...');

    const ecuConnected = await runHandshake();
    if (ecuConnected) {
      startPollingLoop();
    }
  } catch (e) {
    logTerm(`Koneksi WiFi gagal: ${e.message}`, 'error');
    setHandshakeStep('stepPort', '');
    updateAdapterStatus(false, 'Koneksi WiFi Gagal', e.message);
    await disconnectAdapter().catch(() => {});
  }
}

function preserveConnectionOnNavClick(containerId) {
  const container = document.getElementById(containerId);
  if (!container) return;

  container.addEventListener('click', (e) => {
    if (!hasActiveConnection()) return;
    const anchor = e.target.closest('a[href]');
    if (!anchor || anchor.getAttribute('href').includes('/elm327.html')) return;

    e.preventDefault();
    window.open(anchor.href, '_blank', 'noopener,noreferrer');
    Motec.showToast('Halaman dibuka di tab baru agar koneksi ELM327 tetap aktif.', 'info');
  });
}

async function initElm327() {
  document.querySelectorAll('[data-method]').forEach((btn) => {
    btn.addEventListener('click', () => selectMethod(btn.dataset.method));
  });
  document.getElementById('btnConnectSerial')?.addEventListener('click', connectSerial);
  document.getElementById('btnDisconnectSerial')?.addEventListener('click', disconnectAdapter);
  document.getElementById('btnConnectBle')?.addEventListener('click', connectBle);
  document.getElementById('btnDisconnectBle')?.addEventListener('click', disconnectAdapter);
  document.getElementById('btnTestWifi')?.addEventListener('click', testWifiConnection);
  document.getElementById('btnDisconnectWifi')?.addEventListener('click', disconnectAdapter);
  document.getElementById('btnToggleDemo')?.addEventListener('click', toggleDemoMode);
  document.getElementById('btnReadDtc')?.addEventListener('click', readDtcFromElm);
  document.getElementById('btnClearDtc')?.addEventListener('click', clearDtcViaElm);
  document.getElementById('btnClearTerminal')?.addEventListener('click', clearTerminal);

  window.addEventListener('beforeunload', (e) => {
    if (hasActiveConnection()) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  window.addEventListener('pagehide', () => {
    if (demoInterval) {
      demoInterval.stop();
      demoInterval = null;
    }
    if (isConnected) {
      disconnectAdapter().catch(() => {});
    }
    if (passiveTelemetryClient) {
      passiveTelemetryClient.destroy();
      passiveTelemetryClient = null;
    }
    if (telemetryChannel) {
      telemetryChannel.close();
    }
  });

  document.querySelectorAll('[data-raw-cmd]').forEach((btn) => {
    btn.addEventListener('click', () => sendRawCommand(btn.dataset.rawCmd));
  });

  document.querySelectorAll('[data-fuel-pct]').forEach((btn) => {
    btn.addEventListener('click', () => syncManualFuelLevel(btn.dataset.fuelPct));
  });
  const fuelRange = document.getElementById('fuelManualRange');
  if (fuelRange) {
    fuelRange.addEventListener('input', (e) => {
      const lbl = document.getElementById('fuelManualValLabel');
      if (lbl) lbl.innerText = `${e.target.value} %`;
    });
    fuelRange.addEventListener('change', (e) => syncManualFuelLevel(e.target.value));
  }

  document.getElementById('btnSaveManualOdo')?.addEventListener('click', () => {
    const val = document.getElementById('odoManualInput')?.value;
    syncManualOdometer(val);
  });
  document.getElementById('odoManualInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      syncManualOdometer(e.target.value);
    }
  });

  document.getElementById('terminalForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = document.getElementById('termInput');
    const cmd = input.value.trim();
    if (!cmd) return;
    input.value = '';
    await sendRawCommand(cmd);
  });

  try {
    const { vehicles, selectedId } = await resolveVehiclesAndSelectedId();
    initLayout('elm327', selectedId);
    preserveConnectionOnNavClick('appNavbar');
    preserveConnectionOnNavClick('appMobileNav');

    if (!vehicles.length || !selectedId) {
      window.location.href = '/index.html';
      return;
    }

    VEHICLE_ID = selectedId;
    currentTelemetry.vehicle_id = selectedId;

    populateVehicleSelect(
      document.getElementById('elmVehicleSelect'),
      vehicles,
      selectedId,
      '/elm327.html'
    );

    const hudLink = document.getElementById('linkLiveHud');
    if (hudLink) hudLink.href = buildPageUrl('/live-hud.html', selectedId);

    const detail = await apiFetch(`/api/vehicles/${selectedId}`);
    if (detail.latest_telemetry) {
      for (const k of TELEMETRY_KEYS) {
        if (detail.latest_telemetry[k] !== undefined && detail.latest_telemetry[k] !== null) {
          currentTelemetry[k] = detail.latest_telemetry[k];
        }
      }
    }
    if (detail.vehicle?.current_odometer_km !== undefined && detail.vehicle?.current_odometer_km !== null) {
      currentTelemetry.odometer_km = detail.vehicle.current_odometer_km;
    }
    applyTelemetryToUi(currentTelemetry);
    updateFuelUiStatus();
    updateOdometerUiStatus();
    renderDtcResults(detail.active_dtcs || []);

    // Sinkronisasi pasif apabila data masuk dari Python IOT Bridge / Simulator / tab lain
    // Sinkronisasi pasif & sinkronisasi kalibrasi odometer/bensin dari tab lain (misal Dashboard)
    if (telemetryChannel) {
      telemetryChannel.addEventListener('message', (event) => {
        const msg = event.data;
        if (!msg || msg.type !== 'telemetry_update') return;
        if (Number(msg.vehicle_id) !== Number(VEHICLE_ID)) return;
        const incoming = msg.telemetry || {};
        if (incoming.odometer_km !== undefined && odoSupportedByEcu !== true) {
          currentTelemetry.odometer_km = Number(incoming.odometer_km);
          updateOdometerUiStatus();
        }
        if (incoming.fuel_level_percent !== undefined && fuelSupportedByEcu !== true) {
          currentTelemetry.fuel_level_percent = Number(incoming.fuel_level_percent);
          updateFuelUiStatus();
        }
      });
    }

    passiveTelemetryClient = new MotecTelemetryClient(selectedId, {
      pollIntervalMs: 1200,
      onUpdate: (t, _evalData, liveDtcs, meta) => {
        if (hasActiveConnection()) return;
        applyTelemetryToUi(t);
        if (Array.isArray(liveDtcs)) {
          renderDtcResults(liveDtcs);
        }
        if (meta?.obdLive) {
          updateAdapterStatus(
            true,
            `Streaming Aktif (${meta.sourceLabel || 'IOT / OBD Bridge'})`,
            'Menerima data sensor real-time dari perangkat eksternal.'
          );
          document.getElementById('quickEcuStatus').innerText = 'Streaming Aktif';
          document.getElementById('quickEcuStatus').style.color = '#00e676';
        }
      },
    });
  } catch (e) {
    initLayout('elm327', null);
    console.error(e);
    Motec.showToast(`Gagal memuat modul ELM327: ${e.message}`, 'danger');
  }
}

document.addEventListener('DOMContentLoaded', initElm327);
