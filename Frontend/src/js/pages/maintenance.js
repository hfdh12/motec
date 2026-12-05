import {
  apiFetch,
  escapeHtml,
  populateVehicleSelect,
  resolveVehiclesAndSelectedId,
} from '../api.js';
import { Motec } from '../app.js';
import { initLayout } from '../layout.js';

let activeVehicleId = null;

function formatDateIndo(dateStr) {
  if (!dateStr) return '-';
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function renderRecords(records) {
  const tbody = document.getElementById('maintenanceTableBody');
  if (!records || !records.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" style="padding: 40px; text-align: center; color: var(--text-dim);">
          Belum ada riwayat servis tercatat untuk sepeda motor ini.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = records
    .map(
      (r) => `
      <tr style="border-bottom: 1px solid var(--border-subtle);">
        <td style="padding: 12px 16px; font-family: var(--font-mono); font-weight: 600; color: #fff;">
          ${escapeHtml(formatDateIndo(r.service_date))}
        </td>
        <td style="padding: 12px 16px; font-weight: 700; color: var(--cyan-glow);">
          ${escapeHtml(r.service_type)}
        </td>
        <td style="padding: 12px 16px; font-family: var(--font-mono);">
          ${Math.round(r.odometer_km || 0).toLocaleString('id-ID')} km
        </td>
        <td style="padding: 12px 16px; color: var(--text-main);">
          ${escapeHtml(r.workshop_name || '-')}
        </td>
        <td style="padding: 12px 16px; font-family: var(--font-mono); color: #00e676; font-weight: 700;">
          ${escapeHtml(Motec.formatIDR(r.cost_idr || 0))}
        </td>
        <td style="padding: 12px 16px; color: var(--text-muted); font-size: 12px;">
          ${escapeHtml(r.notes || '-')}
        </td>
      </tr>
    `
    )
    .join('');
}

async function loadRecords() {
  if (!activeVehicleId) return;
  const records = await apiFetch(`/api/maintenance/${activeVehicleId}`);
  renderRecords(records);
}

function bindServiceModal() {
  const modal = document.getElementById('serviceModal');
  const openModal = () => {
    if (modal) modal.style.display = 'flex';
  };
  const closeModal = () => {
    if (modal) modal.style.display = 'none';
  };

  document.getElementById('btnOpenServiceModal')?.addEventListener('click', openModal);
  document.getElementById('btnCloseServiceModalX')?.addEventListener('click', closeModal);
  document.getElementById('btnCancelServiceModal')?.addEventListener('click', closeModal);

  const dateInput = document.getElementById('inputServiceDate');
  if (dateInput && !dateInput.value) {
    dateInput.value = new Date().toISOString().split('T')[0];
  }

  document.getElementById('formAddService')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!activeVehicleId) return;

    const formData = new FormData(e.target);
    const payload = {
      service_type: formData.get('service_type'),
      service_date: formData.get('service_date'),
      odometer_km: parseFloat(formData.get('odometer_km')),
      workshop_name: formData.get('workshop_name') || null,
      cost_idr: formData.get('cost_idr') ? parseInt(formData.get('cost_idr'), 10) : 0,
      notes: formData.get('notes') || null,
    };

    try {
      await apiFetch(`/api/maintenance/${activeVehicleId}`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      closeModal();
      e.target.reset();
      if (dateInput) dateInput.value = new Date().toISOString().split('T')[0];

      const banner = document.getElementById('serviceAlertBanner');
      if (banner) {
        banner.style.display = 'block';
        banner.textContent = '✅ Riwayat servis berhasil dicatat!';
      }
      Motec.showToast('Riwayat servis berhasil dicatat!', 'success');
      await loadRecords();
    } catch (err) {
      alert('Gagal menyimpan riwayat servis: ' + err.message);
    }
  });
}

async function initMaintenance() {
  bindServiceModal();

  try {
    const { vehicles, selectedId, selectedVehicle } = await resolveVehiclesAndSelectedId();
    initLayout('maintenance', selectedId);

    if (!vehicles.length || !selectedId) {
      window.location.href = '/index.html';
      return;
    }

    activeVehicleId = selectedId;
    populateVehicleSelect(
      document.getElementById('vehicleSelect'),
      vehicles,
      selectedId,
      '/maintenance.html'
    );

    if (selectedVehicle) {
      document.title = `Riwayat Servis - ${selectedVehicle.model}`;
      document.getElementById(
        'maintenanceVehicleMeta'
      ).innerHTML = `${escapeHtml(selectedVehicle.brand)} ${escapeHtml(selectedVehicle.model)} — <strong style="color: #fff;">${escapeHtml(selectedVehicle.plate_number)}</strong>`;

      const odoInput = document.getElementById('inputServiceOdo');
      if (odoInput) {
        odoInput.value = selectedVehicle.current_odometer_km ?? 0;
      }
    }

    await loadRecords();
  } catch (e) {
    initLayout('maintenance', null);
    console.error(e);
    Motec.showToast(`Gagal memuat Riwayat Servis: ${e.message}`, 'danger');
  }
}

document.addEventListener('DOMContentLoaded', initMaintenance);
