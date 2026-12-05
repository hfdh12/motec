import { apiFetch, populateVehicleSelect, resolveVehiclesAndSelectedId } from '../api.js';
import { Motec } from '../app.js';
import { buildPageUrl, initLayout } from '../layout.js';
import { MotecTelemetryClient } from '../live-telemetry.js';

let autoRideInterval = null;
let isAutoRide = false;
const telemetryChannel =
  typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('motec_telemetry') : null;

const currentPacket = {
  vehicle_id: 1,
  engine_rpm: 0,
  speed_kmh: 0.0,
  engine_temp_c: 85.0,
  battery_voltage_v: 12.6,
  tps_throttle_percent: 0.0,
  gear_position: 0,
  oil_health_percent: 90.0,
  front_tire_psi: 29.0,
  rear_tire_psi: 33.0,
  o2_sensor_v: 0.45,
  fuel_level_percent: 75.0,
  odometer_km: 12000.0,
  dtc_codes: [],
};

function updatePreview() {
  document.getElementById('jsonPreview').innerText = JSON.stringify(currentPacket, null, 2);
}

async function sendTelemetryPacket() {
  if (telemetryChannel) {
    telemetryChannel.postMessage({
      type: 'telemetry_update',
      vehicle_id: currentPacket.vehicle_id,
      telemetry: { ...currentPacket, timestamp: new Date().toISOString() },
      source: 'simulator',
      connected: isAutoRide,
    });
  }
  try {
    await apiFetch('/api/telemetry/ingest', {
      method: 'POST',
      body: JSON.stringify(currentPacket),
    });
  } catch (e) {
    console.error(e);
  }
}

function onThrottleChange(val) {
  const tps = parseFloat(val);
  document.getElementById('lblTpsVal').innerText = `${tps}%`;
  currentPacket.tps_throttle_percent = tps;

  if (tps === 0) {
    currentPacket.engine_rpm = 1500;
    currentPacket.speed_kmh = 0;
    currentPacket.gear_position = 0;
    currentPacket.battery_voltage_v = 13.8;
  } else {
    currentPacket.engine_rpm = Math.round(1500 + (tps / 100) * 8500);
    currentPacket.speed_kmh = Math.round((tps / 100) * 115);
    currentPacket.gear_position = Math.min(6, Math.max(1, Math.floor(tps / 18) + 1));
    currentPacket.battery_voltage_v = 14.2;
  }

  document.getElementById('simRpm').value = currentPacket.engine_rpm;
  document.getElementById('lblRpmVal').innerText = currentPacket.engine_rpm;

  document.getElementById('simSpeed').value = currentPacket.speed_kmh;
  document.getElementById('lblSpeedVal').innerText = currentPacket.speed_kmh;

  document.getElementById('simBatt').value = currentPacket.battery_voltage_v;
  document.getElementById('lblBattVal').innerText = `${currentPacket.battery_voltage_v}V`;

  updatePreview();
  sendTelemetryPacket();
}

function updateParam(field, val) {
  const fVal = parseFloat(val);
  if (field === 'rpm') {
    currentPacket.engine_rpm = parseInt(val, 10);
    document.getElementById('lblRpmVal').innerText = val;
  } else if (field === 'speed') {
    currentPacket.speed_kmh = fVal;
    document.getElementById('lblSpeedVal').innerText = fVal;
  } else if (field === 'batt') {
    currentPacket.battery_voltage_v = fVal;
    document.getElementById('lblBattVal').innerText = `${fVal}V`;
  } else if (field === 'temp') {
    currentPacket.engine_temp_c = fVal;
    document.getElementById('lblTempVal').innerText = `${fVal}°C`;
  } else if (field === 'oil') {
    currentPacket.oil_health_percent = fVal;
    document.getElementById('lblOilVal').innerText = `${fVal}%`;
  } else if (field === 'front_psi') {
    currentPacket.front_tire_psi = fVal;
    document.getElementById('lblFrontPsi').innerText = `${fVal} PSI`;
  }
  updatePreview();
}

function applyPreset(name) {
  if (name === 'idling') {
    currentPacket.engine_rpm = 1600;
    currentPacket.speed_kmh = 0;
    currentPacket.tps_throttle_percent = 0;
    currentPacket.engine_temp_c = 85.0;
    currentPacket.battery_voltage_v = 14.1;
    currentPacket.gear_position = 0;
  } else if (name === 'cruising') {
    currentPacket.engine_rpm = 5800;
    currentPacket.speed_kmh = 65.0;
    currentPacket.tps_throttle_percent = 35.0;
    currentPacket.engine_temp_c = 88.0;
    currentPacket.battery_voltage_v = 14.2;
    currentPacket.gear_position = 4;
  } else if (name === 'overheat') {
    currentPacket.engine_temp_c = 112.5;
    currentPacket.engine_rpm = 4000;
  } else if (name === 'dead_batt') {
    currentPacket.battery_voltage_v = 11.0;
    currentPacket.engine_rpm = 0;
  } else if (name === 'bad_oil') {
    currentPacket.oil_health_percent = 15.0;
  }

  document.getElementById('simRpm').value = currentPacket.engine_rpm;
  document.getElementById('lblRpmVal').innerText = currentPacket.engine_rpm;
  document.getElementById('simSpeed').value = currentPacket.speed_kmh;
  document.getElementById('lblSpeedVal').innerText = currentPacket.speed_kmh;
  document.getElementById('simTemp').value = currentPacket.engine_temp_c;
  document.getElementById('lblTempVal').innerText = `${currentPacket.engine_temp_c}°C`;
  document.getElementById('simBatt').value = currentPacket.battery_voltage_v;
  document.getElementById('lblBattVal').innerText = `${currentPacket.battery_voltage_v}V`;
  document.getElementById('simOil').value = currentPacket.oil_health_percent;
  document.getElementById('lblOilVal').innerText = `${currentPacket.oil_health_percent}%`;

  updatePreview();
  sendTelemetryPacket();
  Motec.showToast(`Preset [${name}] diterapkan!`, 'info');
}

function toggleAutoRide() {
  const btn = document.getElementById('btnAutoRide');
  isAutoRide = !isAutoRide;

  if (isAutoRide) {
    btn.innerText = '🔄 Mode Auto-Ride: ON';
    btn.style.color = '#00e676';
    btn.style.borderColor = '#00e676';

    let step = 0;
    autoRideInterval = setInterval(() => {
      step += 0.1;
      const wave = (Math.sin(step) + 1) / 2;
      const tps = Math.round(wave * 70);
      document.getElementById('simTps').value = tps;
      onThrottleChange(tps);
    }, 700);
    Motec.showToast('Simulasi Auto-Ride Aktif!', 'success');
  } else {
    btn.innerText = '🔄 Mode Auto-Ride: OFF';
    btn.style.color = '';
    btn.style.borderColor = '';
    clearInterval(autoRideInterval);
    document.getElementById('simTps').value = 0;
    onThrottleChange(0);
    Motec.showToast('Simulasi Auto-Ride Dihentikan', 'info');
  }
}

async function initSimulator() {
  document.getElementById('simTps')?.addEventListener('input', (e) => onThrottleChange(e.target.value));
  document.getElementById('simRpm')?.addEventListener('input', (e) => updateParam('rpm', e.target.value));
  document.getElementById('simSpeed')?.addEventListener('input', (e) => updateParam('speed', e.target.value));
  document.getElementById('simBatt')?.addEventListener('input', (e) => updateParam('batt', e.target.value));
  document.getElementById('simTemp')?.addEventListener('input', (e) => updateParam('temp', e.target.value));
  document.getElementById('simOil')?.addEventListener('input', (e) => updateParam('oil', e.target.value));
  document.getElementById('simFrontPsi')?.addEventListener('input', (e) => updateParam('front_psi', e.target.value));

  document.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => applyPreset(btn.dataset.preset));
  });
  document.getElementById('btnAutoRide')?.addEventListener('click', toggleAutoRide);
  document.getElementById('btnSendPacket')?.addEventListener('click', async () => {
    await sendTelemetryPacket();
    Motec.showToast('Paket telemetri dikirim ke Backend API!', 'success');
  });

  try {
    const { vehicles, selectedId, selectedVehicle } = await resolveVehiclesAndSelectedId();
    initLayout('simulator', selectedId);

    if (!vehicles.length || !selectedId) {
      window.location.href = '/index.html';
      return;
    }

    currentPacket.vehicle_id = selectedId;
    if (selectedVehicle?.current_odometer_km !== undefined) {
      currentPacket.odometer_km = selectedVehicle.current_odometer_km;
    }

    const hudLink = document.getElementById('linkSimLiveHud');
    if (hudLink) hudLink.href = buildPageUrl('/live-hud.html', selectedId);

    populateVehicleSelect(
      document.getElementById('simVehicleSelect'),
      vehicles,
      selectedId,
      '/simulator.html'
    );

    const cmdEl = document.getElementById('iotBridgeCommand');
    if (cmdEl) {
      cmdEl.textContent = `python IOT/motec_elm327_bridge.py --demo --vehicle ${selectedId}`;
    }

    updatePreview();

    new MotecTelemetryClient(selectedId, {
      onUpdate: (t, _evalData, _dtcs, meta) => {
        const setTxt = (id, v) => {
          const el = document.getElementById(id);
          if (el) el.innerText = v;
        };
        setTxt('simLiveRpm', Math.round(t.engine_rpm || 0).toLocaleString('id-ID'));
        setTxt('simLiveSpeed', Math.round(t.speed_kmh || 0));
        setTxt('simLiveTemp', Math.round(t.engine_temp_c || 0));
        setTxt('simLiveBatt', Number(t.battery_voltage_v ?? 12.6).toFixed(1));
        setTxt('simLiveTps', Math.round(t.tps_throttle_percent || 0));

        const srcBadge = document.getElementById('simLiveSourceBadge');
        if (srcBadge && meta) {
          srcBadge.className = meta.obdLive ? 'badge badge-success' : 'badge badge-info';
          srcBadge.innerText = meta.obdLive ? `Live (${meta.sourceLabel || 'OBD'})` : 'Standby';
        }
      },
    });
  } catch (e) {
    initLayout('simulator', null);
    console.error(e);
    updatePreview();
    Motec.showToast(`Gagal memuat Simulator: ${e.message}`, 'danger');
  }
}

document.addEventListener('DOMContentLoaded', initSimulator);
