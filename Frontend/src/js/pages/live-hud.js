import {
  escapeHtml,
  populateVehicleSelect,
  resolveVehiclesAndSelectedId,
} from '../api.js';
import { Motec } from '../app.js';
import { MotecTachometerGauge } from '../gauges.js';
import { buildPageUrl, initLayout } from '../layout.js';
import { MotecTelemetryClient } from '../live-telemetry.js';

function toggleFullscreen() {
  const elem = document.getElementById('hudContainer');
  if (!elem) return;

  if (!document.fullscreenElement) {
    elem.requestFullscreen().catch((err) => {
      alert(`Error attempting to enable fullscreen: ${err.message}`);
    });
  } else {
    document.exitFullscreen();
  }
}

async function initLiveHud() {
  document.getElementById('btnToggleFullscreen')?.addEventListener('click', toggleFullscreen);

  try {
    const { vehicles, selectedId, selectedVehicle } = await resolveVehiclesAndSelectedId();
    initLayout('live-hud', selectedId);

    if (!vehicles.length || !selectedId) {
      window.location.href = '/index.html';
      return;
    }

    populateVehicleSelect(
      document.getElementById('vehicleSelect'),
      vehicles,
      selectedId,
      '/live-hud.html'
    );

    const elmLink = document.getElementById('linkElm327');
    const simLink = document.getElementById('linkSimulator');
    const milLink = document.getElementById('hudMilLink');
    if (elmLink) elmLink.href = buildPageUrl('/elm327.html', selectedId);
    if (simLink) simLink.href = buildPageUrl('/simulator.html', selectedId);
    if (milLink) milLink.href = buildPageUrl('/dtc-scanner.html', selectedId);

    if (selectedVehicle) {
      document.title = `Live Cockpit HUD - ${selectedVehicle.model}`;
      document.getElementById(
        'hudTitle'
      ).innerHTML = `<span>⚡</span> MOTEC LIVE COCKPIT HUD — ${escapeHtml(selectedVehicle.brand)} ${escapeHtml(selectedVehicle.model)}`;
      document.getElementById(
        'hudSubtitle'
      ).innerHTML = `Plat: <strong style="color: #fff;">${escapeHtml(selectedVehicle.plate_number)}</strong> | Telematics: <span style="color: var(--cyan-glow);">${escapeHtml(selectedVehicle.telematics_unit_id)}</span>`;
    }

    const tachGauge = new MotecTachometerGauge('tachometerCanvas', {
      maxRpm: 12000,
      redlineRpm: 9500,
    });

    new MotecTelemetryClient(selectedId, {
      onUpdate: (t, _evalData, liveDtcs, meta) => {
        if (tachGauge && t.engine_rpm !== undefined) {
          tachGauge.setRpm(t.engine_rpm);
        }

        if (meta?.vehicle) {
          const v = meta.vehicle;
          document.getElementById(
            'hudSubtitle'
          ).innerHTML = `Plat: <strong style="color: #fff;">${escapeHtml(v.plate_number)}</strong> | Telematics: <span style="color: var(--cyan-glow);">${escapeHtml(v.telematics_unit_id)}</span>`;
        }

        const milEl = document.getElementById('hudMilStatus');
        if (milEl) {
          const dtcCount = Array.isArray(liveDtcs) ? liveDtcs.length : 0;
          const obdTag = meta?.obdLive ? 'OBD LIVE' : 'Standby';
          if (dtcCount > 0) {
            const firstCode = liveDtcs[0].code || liveDtcs[0];
            milEl.innerText = `⚠️ ${dtcCount} DTC (${firstCode}) • ${obdTag}`;
            milEl.style.color = '#ff2a55';
          } else {
            milEl.innerText = `MIL OK • ${obdTag}`;
            milEl.style.color = '#00e676';
          }
        }

        const battEl = document.getElementById('txtBattStatus');
        if (battEl && t.battery_voltage_v !== undefined) {
          if (t.battery_voltage_v < 11.8) {
            battEl.innerText = 'Drop Kritis!';
            battEl.style.color = '#ff2a55';
          } else if (t.battery_voltage_v < 12.4) {
            battEl.innerText = 'Lemah';
            battEl.style.color = '#ffb300';
          } else {
            battEl.innerText = 'Optimal';
            battEl.style.color = '#00e676';
          }
        }

        const tempEl = document.getElementById('txtTempStatus');
        if (tempEl && t.engine_temp_c !== undefined) {
          if (t.engine_temp_c >= 105) {
            tempEl.innerText = 'OVERHEAT!';
            tempEl.style.color = '#ff2a55';
          } else if (t.engine_temp_c >= 98) {
            tempEl.innerText = 'Tinggi';
            tempEl.style.color = '#ffb300';
          } else {
            tempEl.innerText = 'Normal';
            tempEl.style.color = '#00e676';
          }
        }
      },
    });
  } catch (e) {
    initLayout('live-hud', null);
    console.error(e);
    Motec.showToast(`Gagal memuat Live HUD: ${e.message}`, 'danger');
  }
}

document.addEventListener('DOMContentLoaded', initLiveHud);
