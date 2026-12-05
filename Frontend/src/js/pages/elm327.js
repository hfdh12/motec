import {
  apiFetch,
  escapeHtml,
  populateVehicleSelect,
  resolveVehiclesAndSelectedId,
} from '../api.js';
import { Motec } from '../app.js';
import { buildPageUrl, initLayout } from '../layout.js';

let VEHICLE_ID = 1;
let serialPort = null;
let serialReader = null;
let readableStreamClosed = null;
let isConnected = false;
let pollingInterval = null;
let isPollingBusy = false;
let demoInterval = null;
let isDemoRunning = false;
let responseBuffer = '';
let pendingCommandResolver = null;
let commandQueue = Promise.resolve();
const textEncoder = new TextEncoder();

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

function decodeAndApplyPid(pidKey, raw) {
  const clean = raw.replace(/[^0-9A-Fa-f]/g, '').toUpperCase();

  if (pidKey === 'ATRV' || raw.includes('V')) {
    const match = raw.match(/([0-9]+\.?[0-9]*)/);
    if (match) {
      const v = parseFloat(match[1]);
      currentTelemetry.battery_voltage_v = v;
      document.getElementById('quickBattery').innerText = v.toFixed(1) + ' V';
      document.getElementById('subValBatt').innerText = v.toFixed(1) + ' V';
    }
    return;
  }

  if (clean.includes('410C')) {
    const idx = clean.indexOf('410C') + 4;
    const hex = clean.substring(idx, idx + 4);
    if (hex.length >= 4) {
      const a = parseInt(hex.substring(0, 2), 16);
      const b = parseInt(hex.substring(2, 4), 16);
      const rpm = Math.round((a * 256 + b) / 4);
      currentTelemetry.engine_rpm = rpm;
      document.getElementById('gaugeRpm').innerText = rpm.toLocaleString();
    }
  }

  if (clean.includes('410D')) {
    const idx = clean.indexOf('410D') + 4;
    const hex = clean.substring(idx, idx + 2);
    if (hex.length >= 2) {
      const spd = parseInt(hex, 16);
      currentTelemetry.speed_kmh = spd;
      document.getElementById('gaugeSpeed').innerText = spd;
    }
  }

  if (clean.includes('4105')) {
    const idx = clean.indexOf('4105') + 4;
    const hex = clean.substring(idx, idx + 2);
    if (hex.length >= 2) {
      const temp = parseInt(hex, 16) - 40;
      currentTelemetry.engine_temp_c = temp;
      document.getElementById('gaugeTemp').innerText = temp + ' °C';
      document.getElementById('gaugeTemp').style.color =
        temp > 105 ? 'var(--red-crit)' : '#00e676';
    }
  }

  if (clean.includes('4111')) {
    const idx = clean.indexOf('4111') + 4;
    const hex = clean.substring(idx, idx + 2);
    if (hex.length >= 2) {
      const tps = Math.round((parseInt(hex, 16) * 100) / 255);
      currentTelemetry.tps_throttle_percent = tps;
      document.getElementById('gaugeTps').innerText = tps + '%';
    }
  }
}

async function syncTelemetryToMotec() {
  try {
    await apiFetch('/api/telemetry/ingest', {
      method: 'POST',
      body: JSON.stringify(currentTelemetry),
    });
  } catch (e) {
    console.warn('Backend sync failed:', e);
  }
}

async function registerDeviceWithBackend() {
  try {
    await apiFetch(`/api/elm327/register/${VEHICLE_ID}`, {
      method: 'POST',
      body: JSON.stringify({
        device_uid: 'ELM327-OBD2-' + VEHICLE_ID,
        device_model: 'ELM327 Bluetooth/USB v1.5',
        firmware_version: 'v1.5 OBD-II',
      }),
    });
    logTerm('Perangkat ELM327 berhasil didaftarkan ke profil kendaraan MOTEC.');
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
  document.getElementById('quickProtocol').innerText =
    protoResp === 'TIMEOUT'
      ? '--'
      : protoResp.replace(/OK|SEARCHING|\r|\n/g, '').trim() || 'ISO 15765-4';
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
  return true;
}

function startPollingLoop() {
  const rateMs = Math.max(800, parseInt(document.getElementById('selPollRate').value, 10) || 800);
  if (pollingInterval) clearInterval(pollingInterval);
  isPollingBusy = false;
  let consecutiveFailures = 0;

  document.getElementById('pollStatusIndicator').innerText = `Polling Aktif (${rateMs}ms)`;

  pollingInterval = setInterval(async () => {
    if (!isConnected || isPollingBusy) return;
    isPollingBusy = true;
    try {
      const rpmResp = await sendCommand('010C', 2000);
      decodeAndApplyPid('410C', rpmResp);

      const spdResp = await sendCommand('010D', 2000);
      decodeAndApplyPid('410D', spdResp);

      const ectResp = await sendCommand('0105', 2000);
      decodeAndApplyPid('4105', ectResp);

      const tpsResp = await sendCommand('0111', 2000);
      decodeAndApplyPid('4111', tpsResp);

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

      if (document.getElementById('chkAutoSync').checked) {
        syncTelemetryToMotec();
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
    clearInterval(pollingInterval);
    pollingInterval = null;
  }
  isPollingBusy = false;
  document.getElementById('pollStatusIndicator').innerText = 'Idle';
}

async function connectSerial() {
  if (!('serial' in navigator)) {
    alert(
      'Browser Anda belum mendukung Web Serial API. Silakan gunakan Google Chrome, Microsoft Edge, atau Opera terbaru.'
    );
    return;
  }

  const baudRate = parseInt(document.getElementById('selBaudRate').value, 10) || 38400;

  try {
    logTerm('Membuka pemilih port serial...');
    setHandshakeStep('stepPort', 'active');
    serialPort = await navigator.serial.requestPort();
    await serialPort.open({ baudRate, flowControl: 'none' });
    await serialPort
      .setSignals({ dataTerminalReady: true, requestToSend: true })
      .catch(() => {});

    isConnected = true;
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
    await disconnectSerial().catch(() => {});
  }
}

async function disconnectSerial() {
  stopPollingLoop();
  isConnected = false;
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
    await serialPort.close().catch(() => {});
    serialPort = null;
  }
  ['stepPort', 'stepReset', 'stepProtocol', 'stepBattery', 'stepPids'].forEach((id) =>
    setHandshakeStep(id, '')
  );
  document.getElementById('btnConnectSerial').style.display = 'inline-flex';
  document.getElementById('btnDisconnectSerial').style.display = 'none';
  updateAdapterStatus(false, 'ELM327 Terputus', 'Koneksi port serial telah dihentikan.');
  logTerm('Port serial ditutup.');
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
    const data = await apiFetch('/api/elm327/decode', {
      method: 'POST',
      body: JSON.stringify({ responses: { '03': dtcResp } }),
    });
    const codes = data.decoded?.dtc_codes || [];
    renderDtcResults(codes);

    if (codes.length > 0) {
      await apiFetch('/api/telemetry/ingest', {
        method: 'POST',
        body: JSON.stringify({ vehicle_id: VEHICLE_ID, dtc_codes: codes }),
      });
    }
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
    Motec.showToast('Kode DTC berhasil dihapus dari ECU dan sistem MOTEC!', 'success');
  } catch (err) {
    console.error(err);
    Motec.showToast(`Gagal clear DTC: ${err.message}`, 'danger');
  }
}

function toggleDemoMode() {
  const btn = document.getElementById('btnToggleDemo');
  if (isDemoRunning) {
    clearInterval(demoInterval);
    isDemoRunning = false;
    btn.innerHTML = '<span>🧪</span> Mulai Aliran Simulasi OBD-II';
    btn.className = 'btn btn-primary';
    updateAdapterStatus(false, 'Simulasi Dihentikan', 'ELM327 offline.');
    logTerm('Mode simulasi virtual dihentikan.');
    return;
  }

  isDemoRunning = true;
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
  document.getElementById('quickProtocol').innerText = 'ISO 15765-4 (CAN 11/500)';
  document.getElementById('quickEcuStatus').innerText = 'ECU Normal (OK)';
  document.getElementById('quickEcuStatus').style.color = '#00e676';

  let t = 0;
  demoInterval = setInterval(() => {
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

    document.getElementById('gaugeRpm').innerText = rpm.toLocaleString();
    document.getElementById('gaugeSpeed').innerText = spd;
    document.getElementById('gaugeTemp').innerText = temp + ' °C';
    document.getElementById('gaugeTps').innerText = tps + '%';

    if (document.getElementById('chkAutoSync').checked) {
      syncTelemetryToMotec();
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
    alert('Browser Anda belum mendukung Web Bluetooth API.');
    return;
  }
  try {
    logTerm('Membuka dialog pemindaian Bluetooth Low Energy...');
    const device = await navigator.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: ['generic_access', '0000fff0-0000-1000-8000-00805f9b34fb'],
    });
    logTerm(`Perangkat Bluetooth terpilih: ${device.name}`);
    alert(`Terhubung ke perangkat BLE: ${device.name}`);
  } catch (e) {
    logTerm('Pencarian BLE dibatalkan: ' + e.message, 'warn');
  }
}

async function testWifiConnection() {
  const ip = document.getElementById('wifiIp').value;
  const port = document.getElementById('wifiPort').value;
  logTerm(`Menghubungi ELM327 WiFi di ${ip}:${port}...`);
  try {
    const d = await apiFetch('/api/elm327/wifi-proxy', {
      method: 'POST',
      body: JSON.stringify({ host: ip, port, command: 'ATZ' }),
    });
    logTerm(`Respons WiFi ELM327: ${d.response}`);
    alert('Koneksi WiFi ELM327 Berhasil! Respons: ' + d.response);
  } catch (e) {
    logTerm(`Koneksi WiFi gagal: ${e.message}`, 'error');
    alert(e.message);
  }
}

async function initElm327() {
  document.querySelectorAll('[data-method]').forEach((btn) => {
    btn.addEventListener('click', () => selectMethod(btn.dataset.method));
  });
  document.getElementById('btnConnectSerial')?.addEventListener('click', connectSerial);
  document.getElementById('btnDisconnectSerial')?.addEventListener('click', disconnectSerial);
  document.getElementById('btnConnectBle')?.addEventListener('click', connectBle);
  document.getElementById('btnTestWifi')?.addEventListener('click', testWifiConnection);
  document.getElementById('btnToggleDemo')?.addEventListener('click', toggleDemoMode);
  document.getElementById('btnReadDtc')?.addEventListener('click', readDtcFromElm);
  document.getElementById('btnClearDtc')?.addEventListener('click', clearDtcViaElm);
  document.getElementById('btnClearTerminal')?.addEventListener('click', clearTerminal);

  document.querySelectorAll('[data-raw-cmd]').forEach((btn) => {
    btn.addEventListener('click', () => sendRawCommand(btn.dataset.rawCmd));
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
    currentTelemetry.odometer_km = detail.vehicle?.current_odometer_km ?? 1000;
    renderDtcResults(detail.active_dtcs || []);
  } catch (e) {
    initLayout('elm327', null);
    console.error(e);
    Motec.showToast(`Gagal memuat modul ELM327: ${e.message}`, 'danger');
  }
}

document.addEventListener('DOMContentLoaded', initElm327);
