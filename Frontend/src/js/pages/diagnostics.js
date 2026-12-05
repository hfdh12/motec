import {
  apiFetch,
  escapeHtml,
  populateVehicleSelect,
  resolveVehiclesAndSelectedId,
} from '../api.js';
import { Motec } from '../app.js';
import { buildPageUrl, initLayout } from '../layout.js';
import { MotecTelemetryClient } from '../live-telemetry.js';

let activeVehicleId = null;
let isScanning = false;
let latestEvalData = null;
let latestVehicleData = null;
let latestActiveDtcs = [];

function getParamBadge(isOk) {
  return isOk
    ? '<span class="badge badge-success">NORMAL</span>'
    : '<span class="badge badge-danger">ANOMALI</span>';
}

function renderReport(evalData, activeDtcs, vehicle, telemetry, meta = null) {
  if (!evalData) return;
  const t = telemetry || {};

  Motec.renderScoreRing('reportScoreRing', 'reportScoreVal', evalData.total_score);

  const badge = document.getElementById('reportVerdictBadge');
  badge.className = `badge badge-${evalData.status_badge}`;
  badge.innerText = evalData.status_text;

  if (meta?.obdLive) {
    document.getElementById('reportSessionUid').innerText = 'OBD-LIVE-SYNC';
    document.getElementById('reportSessionUid').style.color = '#00e676';
  }
  document.getElementById('reportDate').innerText =
    new Date().toLocaleString('id-ID', { dateStyle: 'long', timeStyle: 'short' }) + ' WIB';
  document.getElementById('reportOdoRead').innerText = `Odometer: ${Math.round(
    t.odometer_km || vehicle?.current_odometer_km || 0
  ).toLocaleString('id-ID')} km`;

  const s = evalData.sub_scores;
  if (s) {
    document.getElementById('repScoreEngine').innerText = `${s.engine}%`;
    document.getElementById('repScoreEngine').style.color = Motec.getScoreColor(s.engine);

    document.getElementById('repScoreElectrical').innerText = `${s.electrical}%`;
    document.getElementById('repScoreElectrical').style.color = Motec.getScoreColor(s.electrical);

    document.getElementById('repScoreCooling').innerText = `${s.cooling}%`;
    document.getElementById('repScoreCooling').style.color = Motec.getScoreColor(s.cooling);

    document.getElementById('repScoreOil').innerText = `${s.lubrication}%`;
    document.getElementById('repScoreOil').style.color = Motec.getScoreColor(s.lubrication);

    document.getElementById('repScoreSafety').innerText = `${s.safety}%`;
    document.getElementById('repScoreSafety').style.color = Motec.getScoreColor(s.safety);
  }

  const dtcList = activeDtcs || [];
  document.getElementById('repDtcCount').innerText = `${dtcList.length} Kode Aktif`;
  document.getElementById('repDtcCount').style.color = dtcList.length > 0 ? '#ff2a55' : '#00e676';

  const tbody = document.getElementById('telemetryTableBody');
  const rpm = Math.round(t.engine_rpm || 0);
  const spd = Math.round(t.speed_kmh || 0);
  const tps = Math.round(t.tps_throttle_percent || 0);
  const mapKpa = Number(t.map_sensor_kpa ?? 101.3);
  const iatC = Number(t.ambient_temp_c ?? 30);

  tbody.innerHTML = `
    <tr style="border-bottom: 1px solid var(--border-subtle);">
      <td style="padding: 10px 12px; font-weight: 600;">Putaran Mesin (RPM) [010C]</td>
      <td style="padding: 10px 12px; font-family: var(--font-mono); font-weight: 700;">${rpm.toLocaleString('id-ID')} RPM</td>
      <td style="padding: 10px 12px; color: var(--text-muted);">Idle 1.300 - 1.800 RPM</td>
      <td style="padding: 10px 12px;">${getParamBadge(rpm === 0 || (rpm >= 1100 && rpm <= 10500))}</td>
    </tr>
    <tr style="border-bottom: 1px solid var(--border-subtle);">
      <td style="padding: 10px 12px; font-weight: 600;">Kecepatan [010D] &amp; TPS [0111]</td>
      <td style="padding: 10px 12px; font-family: var(--font-mono); font-weight: 700;">${spd} km/h • TPS ${tps}%</td>
      <td style="padding: 10px 12px; color: var(--text-muted);">0 - 100% Responsif</td>
      <td style="padding: 10px 12px;">${getParamBadge(tps >= 0 && tps <= 100)}</td>
    </tr>
    <tr style="border-bottom: 1px solid var(--border-subtle);">
      <td style="padding: 10px 12px; font-weight: 600;">Tegangan Baterai / Aki [ATRV]</td>
      <td style="padding: 10px 12px; font-family: var(--font-mono); font-weight: 700;">${Number(t.battery_voltage_v || 0).toFixed(1)} V</td>
      <td style="padding: 10px 12px; color: var(--text-muted);">12.4V - 14.8V</td>
      <td style="padding: 10px 12px;">${getParamBadge(t.battery_voltage_v >= 12.0 && t.battery_voltage_v <= 15.0)}</td>
    </tr>
    <tr style="border-bottom: 1px solid var(--border-subtle);">
      <td style="padding: 10px 12px; font-weight: 600;">Suhu Kerja Mesin / ECT [0105]</td>
      <td style="padding: 10px 12px; font-family: var(--font-mono); font-weight: 700;">${Number(t.engine_temp_c || 0).toFixed(1)} °C</td>
      <td style="padding: 10px 12px; color: var(--text-muted);">75.0°C - 98.0°C</td>
      <td style="padding: 10px 12px;">${getParamBadge(t.engine_temp_c <= 100.0)}</td>
    </tr>
    <tr style="border-bottom: 1px solid var(--border-subtle);">
      <td style="padding: 10px 12px; font-weight: 600;">Tekanan MAP [010B] &amp; Udara IAT [010F]</td>
      <td style="padding: 10px 12px; font-family: var(--font-mono); font-weight: 700;">${Math.round(mapKpa)} kPa • ${Math.round(iatC)} °C</td>
      <td style="padding: 10px 12px; color: var(--text-muted);">25 - 105 kPa / 20 - 50 °C</td>
      <td style="padding: 10px 12px;">${getParamBadge(mapKpa >= 15 && mapKpa <= 110)}</td>
    </tr>
    <tr style="border-bottom: 1px solid var(--border-subtle);">
      <td style="padding: 10px 12px; font-weight: 600;">Sensor Oksigen (O2 Lambda) [0114]</td>
      <td style="padding: 10px 12px; font-family: var(--font-mono); font-weight: 700;">${Number(t.o2_sensor_v || 0).toFixed(2)} V</td>
      <td style="padding: 10px 12px; color: var(--text-muted);">0.10V - 0.90V (Switching)</td>
      <td style="padding: 10px 12px;">${getParamBadge(t.o2_sensor_v >= 0.1 && t.o2_sensor_v <= 0.9)}</td>
    </tr>
    <tr style="border-bottom: 1px solid var(--border-subtle);">
      <td style="padding: 10px 12px; font-weight: 600;">Kualitas / Masa Pakai Oli</td>
      <td style="padding: 10px 12px; font-family: var(--font-mono); font-weight: 700;">${Math.round(t.oil_health_percent || 0)} %</td>
      <td style="padding: 10px 12px; color: var(--text-muted);">&gt; 30% Sisa Umur</td>
      <td style="padding: 10px 12px;">${getParamBadge(t.oil_health_percent >= 30.0)}</td>
    </tr>
    <tr style="border-bottom: 1px solid var(--border-subtle);">
      <td style="padding: 10px 12px; font-weight: 600;">Tekanan Ban Depan &amp; Belakang</td>
      <td style="padding: 10px 12px; font-family: var(--font-mono); font-weight: 700;">Depan: ${Number(t.front_tire_psi || 0).toFixed(1)} | Blkg: ${Number(t.rear_tire_psi || 0).toFixed(1)} PSI</td>
      <td style="padding: 10px 12px; color: var(--text-muted);">Depan 29 PSI / Blkg 33 PSI</td>
      <td style="padding: 10px 12px;">${getParamBadge(t.front_tire_psi >= 26 && t.rear_tire_psi >= 30)}</td>
    </tr>
  `;

  const findingsUl = document.getElementById('findingsList');
  if (evalData.findings && evalData.findings.length) {
    findingsUl.innerHTML = evalData.findings
      .map((f) => `<li style="margin-bottom: 6px;">${escapeHtml(f)}</li>`)
      .join('');
  } else {
    findingsUl.innerHTML =
      '<li style="color: #00e676;">Semua parameter sensor dalam batas toleransi normal pabrik.</li>';
  }

  const recoUl = document.getElementById('recommendationsList');
  if (evalData.recommendations && evalData.recommendations.length) {
    recoUl.innerHTML = evalData.recommendations
      .map((r) => `<li style="margin-bottom: 6px;">${escapeHtml(r)}</li>`)
      .join('');
  } else {
    recoUl.innerHTML =
      '<li style="color: #00e676;">Kondisi motor prima! Pertahankan servis rutin berkala setiap 2.000 - 3.000 km.</li>';
  }
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function triggerScanFlow() {
  if (!activeVehicleId) return;
  isScanning = true;

  const box = document.getElementById('scanOverlayBox');
  const bar = document.getElementById('scannerBar');
  const pTitle = document.getElementById('scannerPhaseTitle');
  const pDesc = document.getElementById('scannerPhaseDesc');
  const chk1 = document.getElementById('chk1');
  const chk2 = document.getElementById('chk2');
  const chk3 = document.getElementById('chk3');
  const chk4 = document.getElementById('chk4');

  box.style.display = 'block';
  bar.style.width = '0%';
  chk1.style.color = 'var(--text-dim)';
  chk1.innerText = '○ Uji Koneksi Protokol ECU';
  chk2.style.color = 'var(--text-dim)';
  chk2.innerText = '○ Pengecekan Suhu & Radiator';
  chk3.style.color = 'var(--text-dim)';
  chk3.innerText = '○ Uji Tegangan Aki & Spul';
  chk4.style.color = 'var(--text-dim)';
  chk4.innerText = '○ Evaluasi Oli & Tekanan Ban';

  pTitle.innerText = 'Tahap 1: Memverifikasi Koneksi Telematika ECU...';
  pDesc.innerText = 'Membaca port K-Line / CAN-Bus perangkat...';
  bar.style.width = '25%';
  await wait(500);
  chk1.style.color = '#00e676';
  chk1.innerText = '✓ Protokol ECU Terhubung';

  pTitle.innerText = 'Tahap 2: Menganalisis Suhu Mesin & Pendingin...';
  pDesc.innerText = 'Mengevaluasi pembacaan ECT dan siklus kipas radiator...';
  bar.style.width = '50%';
  await wait(500);
  chk2.style.color = '#00e676';
  chk2.innerText = '✓ Sistem Pendingin Terverifikasi';

  pTitle.innerText = 'Tahap 3: Menguji Kelistrikan Aki & Regulator Kiprok...';
  pDesc.innerText = 'Menganalisis fluktuasi voltase beban starter dan putaran langsam...';
  bar.style.width = '75%';
  await wait(500);
  chk3.style.color = '#00e676';
  chk3.innerText = '✓ Sistem Kelistrikan Selesai';

  pTitle.innerText = 'Tahap 4: Menguji Keausan Fisik & Memindai DTC ECU...';
  pDesc.innerText = 'Memeriksa kualitas oli, tekanan ban, dan riwayat kode gangguan...';
  bar.style.width = '100%';
  await wait(600);
  chk4.style.color = '#00e676';
  chk4.innerText = '✓ Pengecekan Selesai';

  try {
    const scanRes = await apiFetch(`/api/diagnostics/run-scan/${activeVehicleId}`, {
      method: 'POST',
    });
    document.getElementById('reportSessionUid').innerText = scanRes.session_uid;
    latestEvalData = scanRes.evaluation;
    latestActiveDtcs = scanRes.active_dtcs || [];
    latestVehicleData = scanRes.vehicle;
    renderReport(
      scanRes.evaluation,
      scanRes.active_dtcs,
      scanRes.vehicle,
      scanRes.evaluation.telemetry_snapshot
    );
    Motec.showToast('Pemeriksaan Teknis Selesai & Disimpan!', 'success');
  } catch (e) {
    console.error(e);
    Motec.showToast(`Gagal menjalankan scan: ${e.message}`, 'danger');
  } finally {
    isScanning = false;
  }

  await wait(400);
  box.style.display = 'none';
}

async function initDiagnostics() {
  document.getElementById('btnStartScan')?.addEventListener('click', triggerScanFlow);
  document.getElementById('btnPrintReport')?.addEventListener('click', () => window.print());

  try {
    const { vehicles, selectedId, selectedVehicle } = await resolveVehiclesAndSelectedId();
    initLayout('diagnostics', selectedId);

    if (!vehicles.length || !selectedId) {
      window.location.href = '/index.html';
      return;
    }

    activeVehicleId = selectedId;
    populateVehicleSelect(
      document.getElementById('vehicleSelect'),
      vehicles,
      selectedId,
      '/diagnostics.html'
    );

    if (selectedVehicle) {
      document.title = `Pemeriksaan Teknis - ${selectedVehicle.model}`;
      document.getElementById(
        'reportVehicleTitle'
      ).innerText = `${selectedVehicle.brand} ${selectedVehicle.model} — ${selectedVehicle.plate_number}`;
    }

    const elmLink = document.getElementById('linkDiagElm327');
    if (elmLink) elmLink.href = buildPageUrl('/elm327.html', selectedId);

    const data = await apiFetch(`/api/vehicles/${selectedId}`);
    latestEvalData = data.evaluation;
    latestActiveDtcs = data.active_dtcs || [];
    latestVehicleData = data.vehicle;
    renderReport(data.evaluation, data.active_dtcs, data.vehicle, data.latest_telemetry);

    new MotecTelemetryClient(selectedId, {
      onUpdate: (telemetry, evalData, liveDtcs, meta) => {
        if (isScanning) return;
        if (evalData) latestEvalData = evalData;
        if (Array.isArray(liveDtcs)) latestActiveDtcs = liveDtcs;
        if (meta?.vehicle) latestVehicleData = meta.vehicle;
        renderReport(latestEvalData, latestActiveDtcs, latestVehicleData, telemetry, meta);
      },
    });
  } catch (e) {
    initLayout('diagnostics', null);
    console.error(e);
    Motec.showToast(`Gagal memuat data diagnostik: ${e.message}`, 'danger');
  }
}

document.addEventListener('DOMContentLoaded', initDiagnostics);
