import {
  apiFetch,
  escapeHtml,
  populateVehicleSelect,
  resolveVehiclesAndSelectedId,
  setStoredVehicleId,
} from '../api.js';
import { Motec } from '../app.js';
import { buildPageUrl, initLayout } from '../layout.js';
import { MotecTelemetryClient } from '../live-telemetry.js';

function updateSub(barId, txtId, score) {
  const bar = document.getElementById(barId);
  const txt = document.getElementById(txtId);
  if (bar) {
    bar.style.width = `${score}%`;
    bar.style.backgroundColor = Motec.getScoreColor(score);
  }
  if (txt) {
    txt.innerText = `${score}%`;
    txt.style.color = Motec.getScoreColor(score);
  }
}

function renderFaultBanner(dtcs, vehicleId) {
  const banner = document.getElementById('activeFaultBanner');
  if (!banner) return;

  if (!dtcs || !dtcs.length) {
    banner.style.display = 'none';
    return;
  }

  banner.style.display = 'block';
  const summary = dtcs
    .map((d) => `<strong>[${escapeHtml(d.code)}]</strong> ${escapeHtml(d.title_id)}`)
    .join(' | ');

  banner.innerHTML = `
    <div style="background: rgba(255, 42, 85, 0.15); border: 1px solid var(--red-crit); border-radius: var(--radius-md); padding: 14px 20px; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px;">
      <div style="display: flex; align-items: center; gap: 12px;">
        <span style="font-size: 24px;">⚠️</span>
        <div>
          <div style="font-weight: 700; color: #ff2a55;">Terdeteksi ${dtcs.length} Kode Gangguan Teknis (DTC) Aktif!</div>
          <div style="font-size: 13px; color: var(--text-muted);">${summary}</div>
        </div>
      </div>
      <div>
        <a href="${buildPageUrl('/dtc-scanner.html', vehicleId)}" class="btn btn-danger btn-sm">Periksa Kerusakan</a>
      </div>
    </div>
  `;
}

function renderSparepartAlertBanner(summary, vehicleId) {
  const banner = document.getElementById('sparepartAlertBanner');
  if (!banner) return;

  const overdue = Number(summary?.overdue_count ?? 0);
  const dueSoon = Number(summary?.due_soon_count ?? 0);

  if (overdue === 0 && dueSoon === 0) {
    banner.style.display = 'none';
    return;
  }

  const isCrit = overdue > 0;
  const accent = isCrit ? 'var(--red-crit)' : 'var(--amber-warn)';
  const bg = isCrit ? 'rgba(255, 42, 85, 0.12)' : 'rgba(255, 179, 0, 0.12)';
  const parts = [];
  if (overdue > 0) parts.push(`${overdue} sparepart Jatuh Tempo`);
  if (dueSoon > 0) parts.push(`${dueSoon} Segera Servis`);

  banner.style.display = 'block';
  banner.innerHTML = `
    <div style="background: ${bg}; border: 1px solid ${accent}; border-radius: var(--radius-md); padding: 14px 20px; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px;">
      <div style="display: flex; align-items: center; gap: 12px;">
        <span style="font-size: 22px;">🔧</span>
        <div>
          <div style="font-weight: 700; color: ${accent};">Pengingat Jadwal Servis Sparepart (${escapeHtml(parts.join(' • '))})</div>
          <div style="font-size: 13px; color: var(--text-muted);">Cek detail KM After Service seluruh komponen di halaman Servis &amp; Rekam Odo.</div>
        </div>
      </div>
      <div>
        <a href="${buildPageUrl('/maintenance.html', vehicleId)}" class="btn btn-outline btn-sm" style="border-color: ${accent}; color: #fff;">Lihat Tracker Sparepart</a>
      </div>
    </div>
  `;
}

function bindModal() {
  const modal = document.getElementById('addVehicleModal');
  const openModal = () => {
    if (modal) modal.style.display = 'flex';
  };
  const closeModal = () => {
    if (modal) modal.style.display = 'none';
  };

  document.getElementById('btnOpenAddModal')?.addEventListener('click', openModal);
  document.getElementById('btnEmptyAddVehicle')?.addEventListener('click', openModal);
  document.getElementById('btnCloseAddModalX')?.addEventListener('click', closeModal);
  document.getElementById('btnCancelAddModal')?.addEventListener('click', closeModal);

  document.getElementById('formAddVehicle')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const formData = new FormData(e.target);
    const payload = {
      brand: formData.get('brand'),
      model: formData.get('model'),
      plate_number: formData.get('plate_number'),
      year: parseInt(formData.get('year'), 10),
      engine_displacement_cc: parseInt(formData.get('engine_displacement_cc'), 10),
      cooling_type: formData.get('cooling_type'),
      transmission_type: formData.get('transmission_type') || 'matic',
      current_odometer_km: parseFloat(formData.get('current_odometer_km') || '0') || 0,
    };

    try {
      const result = await apiFetch('/api/vehicles', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      Motec.showToast('Motor berhasil didaftarkan!', 'success');
      if (result.id) {
        setStoredVehicleId(result.id);
        setTimeout(() => {
          window.location.href = buildPageUrl('/index.html', result.id);
        }, 800);
      } else {
        setTimeout(() => window.location.reload(), 800);
      }
    } catch (err) {
      alert('Gagal: ' + err.message);
    }
  });
}

async function initDashboard() {
  bindModal();

  try {
    const { vehicles, selectedId, selectedVehicle } = await resolveVehiclesAndSelectedId();
    initLayout('dashboard', selectedId);

    const emptyContainer = document.getElementById('emptyStateContainer');
    const dashboardContent = document.getElementById('dashboardContent');

    if (!vehicles.length || !selectedId) {
      if (emptyContainer) emptyContainer.style.display = 'block';
      if (dashboardContent) dashboardContent.style.display = 'none';
      return;
    }

    if (emptyContainer) emptyContainer.style.display = 'none';
    if (dashboardContent) dashboardContent.style.display = 'block';

    populateVehicleSelect(
      document.getElementById('vehicleSelect'),
      vehicles,
      selectedId,
      '/index.html'
    );

    const linkMap = [
      ['linkElm327Top', '/elm327.html'],
      ['linkSimulatorTop', '/simulator.html'],
      ['linkDiagnostics', '/diagnostics.html'],
      ['linkLiveHud', '/live-hud.html'],
      ['linkDtcScanner', '/dtc-scanner.html'],
      ['linkMaintenance', '/maintenance.html'],
    ];
    linkMap.forEach(([elId, path]) => {
      const el = document.getElementById(elId);
      if (el) el.href = buildPageUrl(path, selectedId);
    });

    if (selectedVehicle) {
      document.getElementById('vPlate').innerText = selectedVehicle.plate_number || '-';
      document.getElementById('vEngine').innerText = selectedVehicle.engine_displacement_cc || '-';
      document.getElementById('valOdo').innerText = Math.round(
        selectedVehicle.current_odometer_km || 0
      ).toLocaleString('id-ID');
      document.getElementById('vIot').innerText = selectedVehicle.telematics_unit_id || '-';
    }

    const data = await apiFetch(`/api/vehicles/${selectedId}`);
    const v = data.vehicle;
    const t = data.latest_telemetry || {};
    const ev = data.evaluation;
    const dtcs = data.active_dtcs || [];

    document.getElementById('vPlate').innerText = v.plate_number;
    document.getElementById('vEngine').innerText = v.engine_displacement_cc;
    document.getElementById('valOdo').innerText = Math.round(
      t.odometer_km || v.current_odometer_km || 0
    ).toLocaleString('id-ID');
    document.getElementById('vIot').innerText = v.telematics_unit_id;

    if (ev) {
      Motec.renderScoreRing('healthScoreRing', 'healthScoreText', ev.total_score);

      const statusBadge = document.getElementById('vehicleStatusBadge');
      if (statusBadge) {
        statusBadge.className = `badge badge-${ev.status_badge}`;
        statusBadge.innerText = ev.status_text;
      }

      if (ev.sub_scores) {
        updateSub('barEngine', 'txtEngine', ev.sub_scores.engine);
        updateSub('barElectrical', 'txtElectrical', ev.sub_scores.electrical);
        updateSub('barCooling', 'txtCooling', ev.sub_scores.cooling);
        updateSub('barLubrication', 'txtLubrication', ev.sub_scores.lubrication);
        updateSub('barSafety', 'txtSafety', ev.sub_scores.safety);
      }
    }

    function updateDashboardLiveMeta(telemetry, meta) {
      const battText = document.getElementById('batteryStatusText');
      if (battText && telemetry?.battery_voltage_v !== undefined) {
        const vBatt = Number(telemetry.battery_voltage_v);
        if (vBatt < 11.8) {
          battText.innerText = 'Drop Kritis (< 11.8V)';
          battText.style.color = 'var(--red-crit)';
        } else if (vBatt < 12.4) {
          battText.innerText = 'Tegangan Lemah';
          battText.style.color = 'var(--amber-warn)';
        } else if (vBatt >= 13.3) {
          battText.innerText = 'Pengisian Aktif Optimal';
          battText.style.color = 'var(--green-ok)';
        } else {
          battText.innerText = 'Standar Standby (Normal)';
          battText.style.color = 'var(--green-ok)';
        }
      }

      if (meta?.vehicle?.telematics_unit_id) {
        const iotEl = document.getElementById('vIot');
        if (iotEl) iotEl.innerText = meta.vehicle.telematics_unit_id;
      }

      const obdEl = document.getElementById('vObdStreamStatus');
      if (obdEl && meta) {
        if (meta.obdLive) {
          obdEl.innerText = `Live (${meta.sourceLabel || 'OBD'})`;
          obdEl.style.color = '#00e676';
        } else {
          obdEl.innerText = 'Standby (Sinkron API)';
          obdEl.style.color = 'var(--text-muted)';
        }
      }
    }

    renderFaultBanner(dtcs, selectedId);
    renderSparepartAlertBanner(data.sparepart_summary, selectedId);
    updateDashboardLiveMeta(t, null);

    document.getElementById('btnEditOdometer')?.addEventListener('click', async () => {
      const currentKm = Math.round(t.odometer_km || v.current_odometer_km || 0);
      const raw = prompt('Masukkan angka odometer aktual pada speedometer motor (km):', String(currentKm));
      if (raw === null) return;
      const km = Number(raw.replace(',', '.'));
      if (Number.isNaN(km) || km < 0) {
        Motec.showToast('Angka odometer harus >= 0 km.', 'warning');
        return;
      }
      const roundedKm = Number(km.toFixed(1));
      try {
        const res = await apiFetch(`/api/vehicles/${selectedId}/odometer`, {
          method: 'POST',
          body: JSON.stringify({
            odometer_km: roundedKm,
            source: 'manual',
            force_override: true,
            notes: 'Rekam odo cepat dari Dashboard',
          }),
        });
        const newOdo = res.current_odometer_km ?? roundedKm;
        document.getElementById('valOdo').innerText = Math.round(newOdo).toLocaleString('id-ID');
        if (res.sparepart_overview?.summary) {
          renderSparepartAlertBanner(res.sparepart_overview.summary, selectedId);
        }
        if (typeof BroadcastChannel !== 'undefined') {
          const ch = new BroadcastChannel('motec_telemetry');
          ch.postMessage({
            type: 'telemetry_update',
            vehicle_id: selectedId,
            telemetry: { odometer_km: newOdo, timestamp: new Date().toISOString() },
            source: 'odometer-calibration',
          });
          ch.postMessage({
            type: 'maintenance_updated',
            vehicle_id: selectedId,
          });
          ch.close();
        }
        Motec.showToast(`Odometer direkam ke ${Number(newOdo).toLocaleString('id-ID')} km`, 'success');
      } catch (e) {
        Motec.showToast(`Gagal menyimpan odometer: ${e.message}`, 'danger');
      }
    });

    new MotecTelemetryClient(selectedId, {
      onUpdate: (telemetry, _evalData, liveDtcs, meta) => {
        updateDashboardLiveMeta(telemetry, meta);
        if (liveDtcs) {
          renderFaultBanner(liveDtcs, selectedId);
        }
      },
      onMaintenanceChange: async () => {
        try {
          const overview = await apiFetch(`/api/maintenance/${selectedId}/spareparts`);
          renderSparepartAlertBanner(overview.summary, selectedId);
          if (overview.current_odometer_km !== undefined) {
            document.getElementById('valOdo').innerText = Math.round(overview.current_odometer_km).toLocaleString('id-ID');
          }
        } catch {
          // Ignore background refresh error
        }
      },
      onObdStatus: (status) => {
        const obdEl = document.getElementById('vObdStreamStatus');
        if (!obdEl) return;
        if (status.connected) {
          obdEl.innerText = `Live (${status.transport || 'OBD'})`;
          obdEl.style.color = '#00e676';
        } else {
          obdEl.innerText = 'Standby';
          obdEl.style.color = 'var(--text-muted)';
        }
      },
    });
  } catch (err) {
    initLayout('dashboard', null);
    console.error(err);
    Motec.showToast(`Gagal memuat data Backend API: ${err.message}`, 'danger');
  }
}

document.addEventListener('DOMContentLoaded', initDashboard);
