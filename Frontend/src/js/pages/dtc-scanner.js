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
let lastDtcSignature = '';
const telemetryChannel =
  typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('motec_telemetry') : null;

function renderActiveFaults(dtcs) {
  const list = document.getElementById('activeDtcList');
  const cnt = document.getElementById('txtDtcActiveCount');
  const milIcon = document.getElementById('milLampIcon');
  const milTitle = document.getElementById('milStatusTitle');
  const milSub = document.getElementById('milStatusSub');

  cnt.innerText = dtcs.length;

  if (!dtcs.length) {
    milIcon.style.borderColor = '#00e676';
    milIcon.style.boxShadow = '0 0 20px rgba(0, 230, 118, 0.3)';
    milTitle.style.color = '#00e676';
    milTitle.innerText = 'Sistem Injeksi Normal (MIL Mati)';
    milSub.innerText = 'Semua sensor motor beroperasi dalam parameter pabrik yang aman.';

    list.innerHTML = `
      <div style="text-align: center; padding: 40px; color: #00e676; background: rgba(0, 230, 118, 0.05); border-radius: var(--radius-md); border: 1px solid rgba(0, 230, 118, 0.2);">
        <div style="font-size: 32px; margin-bottom: 8px;">✅</div>
        <div style="font-weight: 700; font-size: 15px;">Tidak Ditemukan Kode Gangguan Aktif</div>
        <div style="font-size: 13px; color: var(--text-muted); margin-top: 4px;">Sistem ECU motor Anda dalam kondisi prima tanpa error code.</div>
      </div>
    `;
    return;
  }

  milIcon.style.borderColor = '#ff2a55';
  milIcon.style.boxShadow = '0 0 25px rgba(255, 42, 85, 0.5)';
  milTitle.style.color = '#ff2a55';
  milTitle.innerText = `Peringatan: ${dtcs.length} Kerusakan Terdeteksi (MIL Menyala!)`;
  milSub.innerText =
    'Lampu Check Engine motor berkedip/menyala. Segera lakukan penanganan teknis di bawah ini.';

  list.innerHTML = dtcs
    .map(
      (d) => `
    <div class="glass-card" style="border-left: 4px solid ${d.severity === 'critical' ? 'var(--red-crit)' : 'var(--amber-warn)'};">
      <div class="glass-card-body" style="padding: 20px;">
        <div style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 10px;">
          <div>
            <div style="display: flex; align-items: center; gap: 10px;">
              <span style="font-family: var(--font-mono); font-size: 20px; font-weight: 800; color: #fff;">${escapeHtml(d.code)}</span>
              <span class="badge ${d.severity === 'critical' ? 'badge-danger' : 'badge-warning'}">${escapeHtml(d.severity)}</span>
              <span style="font-size: 12px; color: var(--text-muted);">${escapeHtml(d.category || 'ECU System')}</span>
            </div>
            <h4 style="font-size: 16px; font-weight: 700; color: #fff; margin-top: 6px;">${escapeHtml(d.title_id)}</h4>
            <p style="font-size: 13px; color: var(--text-muted); margin-top: 6px;">${escapeHtml(d.description_id || '-')}</p>
          </div>
          <div style="font-size: 11px; color: var(--text-dim); text-align: right;">
            Terdeteksi: ${escapeHtml(d.detected_at || 'Baru Saja')}
          </div>
        </div>

        <div style="margin-top: 14px; border-top: 1px solid var(--border-subtle); background: rgba(0,0,0,0.2); padding: 12px 16px; border-radius: var(--radius-sm);">
          <strong style="color: var(--cyan-glow); font-size: 12px; text-transform: uppercase;">Langkah Solusi / Rekomendasi Mekanik:</strong>
          <p style="font-size: 13px; color: var(--text-main); margin-top: 4px;">${escapeHtml(d.recommendation_id || 'Bawa motor ke bengkel untuk pengecekan multimeter.')}</p>
        </div>
      </div>
    </div>
  `
    )
    .join('');
}

function renderLibrary(libs) {
  const tbody = document.getElementById('dtcLibraryTable');
  tbody.innerHTML = libs
    .map(
      (l) => `
    <tr style="border-bottom: 1px solid var(--border-subtle);">
      <td style="padding: 12px 16px; font-family: var(--font-mono); font-weight: 700; color: #fff;">${escapeHtml(l.code)}</td>
      <td style="padding: 12px 16px; color: var(--text-muted);">${escapeHtml(l.category)}</td>
      <td style="padding: 12px 16px; font-weight: 600;">${escapeHtml(l.title_id)}</td>
      <td style="padding: 12px 16px;">
        <span class="badge ${l.severity === 'critical' ? 'badge-danger' : l.severity === 'warning' ? 'badge-warning' : 'badge-info'}">${escapeHtml(l.severity)}</span>
      </td>
      <td style="padding: 12px 16px; max-width: 400px; font-size: 12px; color: var(--text-muted);">
        <div>${escapeHtml(l.description_id)}</div>
        <div style="color: var(--cyan-glow); margin-top: 4px;"><strong>Solusi:</strong> ${escapeHtml(l.recommendation_id)}</div>
      </td>
    </tr>
  `
    )
    .join('');
}

async function loadDtcData() {
  if (!activeVehicleId) return;
  try {
    const [vehicleData, libData] = await Promise.all([
      apiFetch(`/api/vehicles/${activeVehicleId}`),
      apiFetch('/api/dtc/library'),
    ]);
    const faults = vehicleData.active_dtcs || [];
    lastDtcSignature = JSON.stringify(faults.map((d) => d.code).sort());
    renderActiveFaults(faults);
    renderLibrary(libData || []);
  } catch (e) {
    console.error(e);
    Motec.showToast(`Gagal memuat data DTC: ${e.message}`, 'danger');
  }
}

function broadcastDtcUpdate(codes = []) {
  if (!telemetryChannel || !activeVehicleId) return;
  telemetryChannel.postMessage({
    type: 'dtc_update',
    vehicle_id: activeVehicleId,
    dtc_codes: codes,
  });
}

async function injectDtc(code) {
  if (!activeVehicleId) return;
  try {
    await apiFetch(`/api/dtc/inject/${activeVehicleId}?dtc_code=${encodeURIComponent(code)}`, {
      method: 'POST',
    });
    Motec.showToast(`Berhasil menyimulasikan kerusakan [${code}]!`, 'warning');
    await loadDtcData();
    broadcastDtcUpdate([code]);
  } catch (e) {
    alert('Error: ' + e.message);
  }
}

async function clearFaults() {
  if (!activeVehicleId) return;
  if (!confirm('Yakin ingin mereset memori ECU dan membersihkan semua kode kerusakan?')) return;
  try {
    await apiFetch(`/api/dtc/clear/${activeVehicleId}`, { method: 'POST' });
    Motec.showToast('Semua kode DTC berhasil dibersihkan (ECU Reset OK)!', 'success');
    await loadDtcData();
    broadcastDtcUpdate([]);
  } catch (e) {
    alert('Error: ' + e.message);
  }
}

async function initDtcScanner() {
  document.querySelectorAll('[data-inject-dtc]').forEach((btn) => {
    btn.addEventListener('click', () => injectDtc(btn.dataset.injectDtc));
  });
  document.getElementById('btnClearFaults')?.addEventListener('click', clearFaults);

  try {
    const { vehicles, selectedId, selectedVehicle } = await resolveVehiclesAndSelectedId();
    initLayout('dtc-scanner', selectedId);

    if (!vehicles.length || !selectedId) {
      window.location.href = '/index.html';
      return;
    }

    activeVehicleId = selectedId;
    populateVehicleSelect(
      document.getElementById('vehicleSelect'),
      vehicles,
      selectedId,
      '/dtc-scanner.html'
    );

    const elmLink = document.getElementById('linkElm327');
    if (elmLink) elmLink.href = buildPageUrl('/elm327.html', selectedId);

    if (selectedVehicle) {
      document.title = `ECU Fault Scanner - ${selectedVehicle.model}`;
      document.getElementById(
        'dtcVehicleMeta'
      ).innerHTML = `${escapeHtml(selectedVehicle.brand)} ${escapeHtml(selectedVehicle.model)} — <strong style="color: #fff;">${escapeHtml(selectedVehicle.plate_number)}</strong>`;
    }

    await loadDtcData();

    new MotecTelemetryClient(selectedId, {
      pollIntervalMs: 1200,
      onUpdate: (_t, _evalData, liveDtcs, meta) => {
        const badge = document.getElementById('dtcLiveSyncBadge');
        if (badge && meta) {
          badge.className = meta.obdLive ? 'badge badge-success' : 'badge badge-info';
          badge.innerText = meta.obdLive ? 'OBD Mode 03 Live' : 'Sync Standby';
        }
        if (Array.isArray(liveDtcs)) {
          const sig = JSON.stringify(liveDtcs.map((d) => d.code).sort());
          if (sig !== lastDtcSignature) {
            lastDtcSignature = sig;
            renderActiveFaults(liveDtcs);
          }
        }
      },
      onDtcChange: () => {
        loadDtcData();
      },
    });
  } catch (e) {
    initLayout('dtc-scanner', null);
    console.error(e);
    Motec.showToast(`Gagal memuat Scanner DTC: ${e.message}`, 'danger');
  }
}

document.addEventListener('DOMContentLoaded', initDtcScanner);
