import {
  apiFetch,
  escapeHtml,
  populateVehicleSelect,
  resolveVehiclesAndSelectedId,
} from '../api.js';
import { Motec } from '../app.js';
import { initLayout } from '../layout.js';
import { MotecTelemetryClient } from '../live-telemetry.js';

let activeVehicleId = null;
let latestLiveOdometer = 0;
let sparepartsData = [];
let activeStatusFilter = 'all';
let activeCategoryFilter = 'all';
let searchTerm = '';
let manualServiceTitleEdited = false;

const telemetryChannel =
  typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('motec_telemetry') : null;

const SOURCE_LABELS = {
  manual: 'Manual',
  obd_01a6: 'OBD 01A6',
  obd_trip: 'Trip OBD',
  service_record: 'Servis',
};

function formatDateIndo(dateStr) {
  if (!dateStr) return '-';
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatDateTimeIndo(dateStr) {
  if (!dateStr) return '-';
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getStatusStyle(status) {
  switch (status) {
    case 'overdue':
      return { color: '#ff2a55', bg: 'rgba(255, 42, 85, 0.12)', border: 'rgba(255, 42, 85, 0.4)' };
    case 'due_soon':
      return { color: '#ffb300', bg: 'rgba(255, 179, 0, 0.12)', border: 'rgba(255, 179, 0, 0.4)' };
    case 'good':
      return { color: '#00e676', bg: 'rgba(0, 230, 118, 0.10)', border: 'rgba(0, 230, 118, 0.35)' };
    default:
      return { color: '#94a3b8', bg: 'rgba(148, 163, 184, 0.08)', border: 'rgba(255, 255, 255, 0.12)' };
  }
}

function broadcastOdometerAndMaintenance(odometerKm) {
  if (!telemetryChannel || !activeVehicleId) return;
  if (odometerKm !== undefined && odometerKm !== null) {
    telemetryChannel.postMessage({
      type: 'telemetry_update',
      vehicle_id: activeVehicleId,
      telemetry: { odometer_km: Number(odometerKm), timestamp: new Date().toISOString() },
      source: 'maintenance-odo',
    });
  }
  telemetryChannel.postMessage({
    type: 'maintenance_updated',
    vehicle_id: activeVehicleId,
  });
}

function showBanner(msg) {
  const banner = document.getElementById('serviceAlertBanner');
  if (banner) {
    banner.style.display = 'block';
    banner.textContent = msg;
  }
}

function updateOdoDisplays(odoKm) {
  latestLiveOdometer = Number(odoKm || 0);
  const odoEl = document.getElementById('maintLiveOdo');
  if (odoEl) {
    odoEl.innerText = Math.round(latestLiveOdometer).toLocaleString('id-ID');
  }
  const recInput = document.getElementById('inputRecordOdo');
  if (recInput && document.activeElement !== recInput) {
    recInput.value = latestLiveOdometer;
  }
}

function renderSparepartSummary(summary) {
  document.getElementById('countPartAll').innerText = summary?.total_parts ?? 0;
  document.getElementById('countPartOverdue').innerText = summary?.overdue_count ?? 0;
  document.getElementById('countPartDueSoon').innerText = summary?.due_soon_count ?? 0;
  document.getElementById('countPartGood').innerText = summary?.good_count ?? 0;
  document.getElementById('countPartUntracked').innerText = summary?.untracked_count ?? 0;

  document.querySelectorAll('#sparepartFilterTabs button').forEach((btn) => {
    const f = btn.dataset.statusFilter;
    if (f === activeStatusFilter) {
      btn.className = 'btn btn-primary btn-sm';
    } else {
      btn.className = 'btn btn-outline btn-sm';
    }
  });
}

function populateCategoryFilter() {
  const sel = document.getElementById('filterPartCategory');
  if (!sel) return;
  const currentVal = activeCategoryFilter;
  const cats = Array.from(new Set(sparepartsData.map((p) => p.category))).sort();
  sel.innerHTML =
    '<option value="all">Semua Kategori</option>' +
    cats.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
  sel.value = cats.includes(currentVal) ? currentVal : 'all';
  activeCategoryFilter = sel.value;
}

function renderSparepartsGrid() {
  const grid = document.getElementById('sparepartTrackerGrid');
  if (!grid) return;

  const q = searchTerm.trim().toLowerCase();
  const filtered = sparepartsData.filter((part) => {
    if (activeStatusFilter !== 'all' && part.status !== activeStatusFilter) return false;
    if (activeCategoryFilter !== 'all' && part.category !== activeCategoryFilter) return false;
    if (
      q &&
      !part.part_name.toLowerCase().includes(q) &&
      !part.category.toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  });

  if (!filtered.length) {
    grid.innerHTML = `
      <div style="grid-column: 1 / -1; text-align: center; padding: 30px; color: var(--text-dim);">
        Tidak ada sparepart yang cocok dengan filter saat ini.
      </div>
    `;
    return;
  }

  grid.innerHTML = filtered
    .map((p) => {
      const st = getStatusStyle(p.status);
      const kmAfter =
        p.km_after_service !== null
          ? `${Math.round(p.km_after_service).toLocaleString('id-ID')} km`
          : '-';
      let remainingText = 'Belum di-set odo terakhir';
      if (p.remaining_km !== null) {
        remainingText =
          p.remaining_km <= 0
            ? `Lewat +${Math.round(Math.abs(p.remaining_km)).toLocaleString('id-ID')} km`
            : `Sisa ${Math.round(p.remaining_km).toLocaleString('id-ID')} km`;
      }
      const lastInfo =
        p.last_service_odo_km !== null
          ? `${Math.round(p.last_service_odo_km).toLocaleString('id-ID')} km${p.last_service_date ? ` (${formatDateIndo(p.last_service_date)})` : ''}`
          : 'Belum diset';
      const nextTarget =
        p.next_service_odo_km !== null
          ? `${Math.round(p.next_service_odo_km).toLocaleString('id-ID')} km`
          : `tiap ${Number(p.interval_km).toLocaleString('id-ID')} km`;
      const barPct = p.status === 'untracked' ? 0 : Math.min(100, Math.max(4, p.usage_percent || 0));

      return `
        <div style="background: var(--bg-surface-elevated); border: 1px solid ${st.border}; border-radius: var(--radius-md); padding: 14px; display: flex; flex-direction: column; gap: 10px;">
          <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
            <div>
              <div style="font-size: 10px; text-transform: uppercase; letter-spacing: 0.7px; color: var(--text-muted); font-weight: 700;">
                ${escapeHtml(p.category)}
              </div>
              <div style="font-size: 14px; font-weight: 800; color: #fff; margin-top: 2px;">
                ${escapeHtml(p.part_name)}
              </div>
            </div>
            <span class="badge badge-${escapeHtml(p.status_badge)}" style="font-size: 10px; white-space: nowrap;">
              ${escapeHtml(p.status_label)}
            </span>
          </div>

          <div style="display: flex; justify-content: space-between; align-items: baseline; background: rgba(255,255,255,0.03); border-radius: var(--radius-sm); padding: 8px 10px;">
            <div>
              <div style="font-size: 10px; color: var(--text-dim);">KM AFTER SERVICE</div>
              <div style="font-size: 19px; font-weight: 800; font-family: var(--font-mono); color: ${st.color};">
                ${kmAfter}
              </div>
            </div>
            <div style="text-align: right;">
              <div style="font-size: 10px; color: var(--text-dim);">INTERVAL ${Number(p.interval_km).toLocaleString('id-ID')} KM</div>
              <div style="font-size: 12px; font-weight: 700; font-family: var(--font-mono); color: ${st.color};">
                ${escapeHtml(remainingText)}
              </div>
            </div>
          </div>

          <div class="health-track" style="height: 7px;">
            <div class="health-fill" style="width: ${barPct}%; background-color: ${st.color};"></div>
          </div>

          <div style="font-size: 11px; color: var(--text-muted); display: flex; flex-direction: column; gap: 3px;">
            <div style="display: flex; justify-content: space-between;">
              <span>Servis terakhir:</span>
              <strong style="color: #fff; font-family: var(--font-mono);">${escapeHtml(lastInfo)}</strong>
            </div>
            <div style="display: flex; justify-content: space-between;">
              <span>Target berikutnya:</span>
              <strong style="color: var(--cyan-glow); font-family: var(--font-mono);">${escapeHtml(nextTarget)}</strong>
            </div>
          </div>

          <div style="display: flex; gap: 8px; margin-top: 2px;">
            <button type="button" class="btn btn-primary btn-sm" style="flex: 1; font-size: 11px;" data-quick-service-id="${p.id}">
              ✓ Servis Sekarang
            </button>
            <button type="button" class="btn btn-outline btn-sm" style="font-size: 11px;" data-config-part-id="${p.id}">
              ⚙️ Atur
            </button>
          </div>
        </div>
      `;
    })
    .join('');
}

function renderServiceChecklist(preselectedIds = []) {
  const container = document.getElementById('serviceSparepartChecklist');
  if (!container) return;

  const selectedSet = new Set(preselectedIds.map(Number));
  if (!sparepartsData.length) {
    container.innerHTML =
      '<div style="color: var(--text-dim); font-size: 12px;">Belum ada daftar sparepart aktif.</div>';
    updateChecklistSummary();
    return;
  }

  container.innerHTML = sparepartsData
    .map(
      (p) => `
      <label style="display: flex; align-items: center; gap: 8px; font-size: 12px; color: #fff; background: var(--bg-surface); border: 1px solid var(--border-subtle); padding: 7px 9px; border-radius: var(--radius-sm); cursor: pointer;">
        <input type="checkbox" name="sparepart_ids" value="${p.id}" ${selectedSet.has(Number(p.id)) ? 'checked' : ''} style="accent-color: var(--green-ok);">
        <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${escapeHtml(p.part_name)}</span>
      </label>
    `
    )
    .join('');

  updateChecklistSummary();
}

function updateChecklistSummary() {
  const checkedBoxes = Array.from(
    document.querySelectorAll('#serviceSparepartChecklist input[type="checkbox"]:checked')
  );
  const badge = document.getElementById('selectedPartsCountBadge');
  if (badge) {
    badge.innerText = `${checkedBoxes.length} part dipilih`;
  }

  const titleInput = document.getElementById('inputServiceType');
  if (titleInput && !manualServiceTitleEdited) {
    if (checkedBoxes.length === 0) {
      titleInput.value = '';
    } else {
      const names = checkedBoxes
        .map((cb) => sparepartsData.find((p) => Number(p.id) === Number(cb.value))?.part_name)
        .filter(Boolean);
      const summary =
        names.length <= 3
          ? names.join(', ')
          : `${names.slice(0, 3).join(', ')} (+${names.length - 3} part)`;
      titleInput.value = `Servis: ${summary}`;
    }
  }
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
    .map((r) => {
      const partBadges =
        Array.isArray(r.sparepart_items) && r.sparepart_items.length
          ? `<div style="display: flex; flex-wrap: wrap; gap: 4px; margin-top: 6px;">${r.sparepart_items
              .map(
                (it) =>
                  `<span style="font-size: 10px; background: rgba(0,240,255,0.12); color: var(--cyan-glow); border: 1px solid rgba(0,240,255,0.3); padding: 2px 6px; border-radius: 4px;">${escapeHtml(it.part_name || '')}</span>`
              )
              .join('')}</div>`
          : '';

      return `
      <tr style="border-bottom: 1px solid var(--border-subtle);">
        <td style="padding: 12px 16px; font-family: var(--font-mono); font-weight: 600; color: #fff;">
          ${escapeHtml(formatDateIndo(r.service_date))}
        </td>
        <td style="padding: 12px 16px; font-weight: 700; color: var(--cyan-glow);">
          ${escapeHtml(r.service_type)}
          ${partBadges}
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
    `;
    })
    .join('');
}

function renderOdometerHistory(logs) {
  const badge = document.getElementById('odoLastRecordedBadge');
  if (badge) {
    if (logs && logs.length) {
      const latest = logs[0];
      const src = SOURCE_LABELS[latest.source] || latest.source;
      badge.innerText = `Terakhir: ${Math.round(latest.odometer_km).toLocaleString('id-ID')} km (${src})`;
    } else {
      badge.innerText = 'Belum ada log rekam';
    }
  }

  const tbody = document.getElementById('odoHistoryTableBody');
  if (!tbody) return;
  if (!logs || !logs.length) {
    tbody.innerHTML =
      '<tr><td colspan="5" style="padding: 24px; text-align: center; color: var(--text-dim);">Belum ada histori rekam odometer.</td></tr>';
    return;
  }

  tbody.innerHTML = logs
    .map((l) => {
      const deltaSign = l.delta_km > 0 ? `+${l.delta_km}` : `${l.delta_km}`;
      const deltaColor = l.delta_km >= 0 ? '#00e676' : '#ffb300';
      return `
      <tr style="border-bottom: 1px solid var(--border-subtle);">
        <td style="padding: 10px 14px; color: var(--text-muted); font-size: 12px;">${escapeHtml(formatDateTimeIndo(l.recorded_at))}</td>
        <td style="padding: 10px 14px; font-family: var(--font-mono); font-weight: 700; color: #fff;">${Number(l.odometer_km).toLocaleString('id-ID')} km</td>
        <td style="padding: 10px 14px; font-family: var(--font-mono); color: ${deltaColor};">${escapeHtml(deltaSign)} km</td>
        <td style="padding: 10px 14px;"><span class="badge badge-info" style="font-size: 10px;">${escapeHtml(SOURCE_LABELS[l.source] || l.source)}</span></td>
        <td style="padding: 10px 14px; color: var(--text-muted); font-size: 12px;">${escapeHtml(l.notes || '-')}</td>
      </tr>
    `;
    })
    .join('');
}

async function loadSpareparts() {
  if (!activeVehicleId) return;
  const overview = await apiFetch(`/api/maintenance/${activeVehicleId}/spareparts`);
  sparepartsData = overview.spareparts || [];
  if (overview.current_odometer_km !== undefined) {
    updateOdoDisplays(overview.current_odometer_km);
  }
  renderSparepartSummary(overview.summary || {});
  populateCategoryFilter();
  renderSparepartsGrid();
}

async function loadRecords() {
  if (!activeVehicleId) return;
  const records = await apiFetch(`/api/maintenance/${activeVehicleId}`);
  renderRecords(records);
}

async function loadOdometerHistory() {
  if (!activeVehicleId) return;
  const logs = await apiFetch(`/api/vehicles/${activeVehicleId}/odometer/history?limit=30`);
  renderOdometerHistory(logs);
}

function openServiceModal(preselectedIds = []) {
  const modal = document.getElementById('serviceModal');
  manualServiceTitleEdited = false;
  renderServiceChecklist(preselectedIds);

  const odoInput = document.getElementById('inputServiceOdo');
  if (odoInput && latestLiveOdometer >= 0) {
    odoInput.value = Math.round(latestLiveOdometer * 10) / 10;
  }
  const dateInput = document.getElementById('inputServiceDate');
  if (dateInput && !dateInput.value) {
    dateInput.value = new Date().toISOString().split('T')[0];
  }
  if (modal) modal.style.display = 'flex';
}

function openPartConfigModal(partId) {
  const part = sparepartsData.find((p) => Number(p.id) === Number(partId));
  if (!part) return;

  document.getElementById('editPartId').value = part.id;
  document.getElementById('partConfigModalTitle').innerText = `⚙️ Atur: ${part.part_name}`;
  document.getElementById('editPartName').value = part.part_name;
  document.getElementById('editPartIntervalKm').value = part.interval_km;
  document.getElementById('editPartWarningKm').value = part.warning_threshold_km;
  document.getElementById('editPartLastOdo').value =
    part.last_service_odo_km !== null ? part.last_service_odo_km : '';
  document.getElementById('editPartLastDate').value = part.last_service_date || '';
  document.getElementById('editPartIntervalMonths').value = part.interval_months ?? '';

  const delBtn = document.getElementById('btnRemoveSparepart');
  if (delBtn) {
    delBtn.innerText = part.is_custom ? 'Hapus Komponen' : 'Nonaktifkan Part';
  }

  document.getElementById('sparepartConfigModal').style.display = 'flex';
}

function bindEvents() {
  const closeServiceModal = () => {
    const m = document.getElementById('serviceModal');
    if (m) m.style.display = 'none';
  };
  document.getElementById('btnOpenServiceModal')?.addEventListener('click', () => openServiceModal([]));
  document.getElementById('btnCloseServiceModalX')?.addEventListener('click', closeServiceModal);
  document.getElementById('btnCancelServiceModal')?.addEventListener('click', closeServiceModal);

  document.getElementById('serviceSparepartChecklist')?.addEventListener('change', updateChecklistSummary);
  document.getElementById('inputServiceType')?.addEventListener('input', () => {
    manualServiceTitleEdited = true;
  });

  // Form Rekam Odometer Cepat
  document.getElementById('formRecordOdometer')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!activeVehicleId) return;
    const odoVal = parseFloat(document.getElementById('inputRecordOdo').value);
    const notesVal = document.getElementById('inputRecordOdoNotes').value.trim();
    const forceVal = document.getElementById('chkForceOdoOverride').checked;

    if (Number.isNaN(odoVal) || odoVal < 0) {
      Motec.showToast('Masukkan angka odometer yang valid (>= 0 km).', 'warning');
      return;
    }

    try {
      const res = await apiFetch(`/api/vehicles/${activeVehicleId}/odometer`, {
        method: 'POST',
        body: JSON.stringify({
          odometer_km: odoVal,
          source: 'manual',
          notes: notesVal || null,
          force_override: forceVal,
        }),
      });

      updateOdoDisplays(res.current_odometer_km);
      document.getElementById('inputRecordOdoNotes').value = '';
      document.getElementById('chkForceOdoOverride').checked = false;

      if (res.sparepart_overview) {
        sparepartsData = res.sparepart_overview.spareparts || [];
        renderSparepartSummary(res.sparepart_overview.summary || {});
        populateCategoryFilter();
        renderSparepartsGrid();
      } else {
        await loadSpareparts();
      }

      await loadOdometerHistory();
      broadcastOdometerAndMaintenance(res.current_odometer_km);

      const deltaText = res.delta_km >= 0 ? `+${res.delta_km}` : `${res.delta_km}`;
      const msg = `✅ Odometer direkam ke ${Number(res.current_odometer_km).toLocaleString('id-ID')} km (${deltaText} km). Seluruh hitungan KM After Service telah diperbarui.`;
      showBanner(msg);
      Motec.showToast('Odometer & status sparepart diperbarui!', 'success');
    } catch (err) {
      Motec.showToast(err.message, 'danger');
    }
  });

  // Form Catat Servis Multi-Part
  document.getElementById('formAddService')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!activeVehicleId) return;

    const formData = new FormData(e.target);
    const checkedPartIds = Array.from(
      document.querySelectorAll('#serviceSparepartChecklist input[type="checkbox"]:checked')
    ).map((cb) => Number(cb.value));

    const payload = {
      service_type: String(formData.get('service_type') || '').trim() || null,
      sparepart_ids: checkedPartIds,
      action_type: formData.get('action_type') || 'replaced',
      service_date: formData.get('service_date'),
      odometer_km: parseFloat(formData.get('odometer_km')),
      workshop_name: formData.get('workshop_name') || null,
      cost_idr: formData.get('cost_idr') ? parseInt(formData.get('cost_idr'), 10) : 0,
      notes: formData.get('notes') || null,
    };

    try {
      const res = await apiFetch(`/api/maintenance/${activeVehicleId}`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      closeServiceModal();
      e.target.reset();
      document.getElementById('inputServiceDate').value = new Date().toISOString().split('T')[0];

      if (res.sparepart_overview) {
        sparepartsData = res.sparepart_overview.spareparts || [];
        updateOdoDisplays(res.sparepart_overview.current_odometer_km);
        renderSparepartSummary(res.sparepart_overview.summary || {});
        populateCategoryFilter();
        renderSparepartsGrid();
      } else {
        await loadSpareparts();
      }

      await Promise.all([loadRecords(), loadOdometerHistory()]);
      broadcastOdometerAndMaintenance(res.sparepart_overview?.current_odometer_km);

      const updatedCount = Array.isArray(res.updated_spareparts) ? res.updated_spareparts.length : 0;
      const msg =
        updatedCount > 0
          ? `✅ Servis dicatat & ${updatedCount} sparepart di-reset ke 0 km after service!`
          : '✅ Riwayat servis berhasil dicatat!';
      showBanner(msg);
      Motec.showToast('Riwayat servis berhasil disimpan!', 'success');
    } catch (err) {
      Motec.showToast(`Gagal menyimpan riwayat servis: ${err.message}`, 'danger');
    }
  });

  // Filter status, kategori & search sparepart
  document.getElementById('sparepartFilterTabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-status-filter]');
    if (!btn) return;
    activeStatusFilter = btn.dataset.statusFilter;
    document.querySelectorAll('#sparepartFilterTabs button').forEach((b) => {
      b.className = b.dataset.statusFilter === activeStatusFilter ? 'btn btn-primary btn-sm' : 'btn btn-outline btn-sm';
    });
    renderSparepartsGrid();
  });

  document.getElementById('filterPartCategory')?.addEventListener('change', (e) => {
    activeCategoryFilter = e.target.value;
    renderSparepartsGrid();
  });

  document.getElementById('searchSparepart')?.addEventListener('input', (e) => {
    searchTerm = e.target.value;
    renderSparepartsGrid();
  });

  // Event delegation pada grid sparepart
  document.getElementById('sparepartTrackerGrid')?.addEventListener('click', (e) => {
    const svcBtn = e.target.closest('button[data-quick-service-id]');
    if (svcBtn) {
      openServiceModal([Number(svcBtn.dataset.quickServiceId)]);
      return;
    }
    const cfgBtn = e.target.closest('button[data-config-part-id]');
    if (cfgBtn) {
      openPartConfigModal(Number(cfgBtn.dataset.configPartId));
    }
  });

  // Modal Config Sparepart
  const closeCfgModal = () => {
    document.getElementById('sparepartConfigModal').style.display = 'none';
  };
  document.getElementById('btnClosePartConfigX')?.addEventListener('click', closeCfgModal);
  document.getElementById('btnCancelPartConfig')?.addEventListener('click', closeCfgModal);

  document.getElementById('formPartConfig')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!activeVehicleId) return;
    const partId = document.getElementById('editPartId').value;
    const lastOdoStr = document.getElementById('editPartLastOdo').value.trim();
    const lastDateStr = document.getElementById('editPartLastDate').value.trim();
    const monthsStr = document.getElementById('editPartIntervalMonths').value.trim();

    const payload = {
      part_name: document.getElementById('editPartName').value.trim(),
      interval_km: parseInt(document.getElementById('editPartIntervalKm').value, 10),
      warning_threshold_km: parseInt(document.getElementById('editPartWarningKm').value, 10),
      last_service_odo_km: lastOdoStr === '' ? null : parseFloat(lastOdoStr),
      last_service_date: lastDateStr === '' ? null : lastDateStr,
      interval_months: monthsStr === '' ? null : parseInt(monthsStr, 10),
    };

    try {
      const res = await apiFetch(`/api/maintenance/${activeVehicleId}/spareparts/${partId}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      closeCfgModal();
      if (res.overview) {
        sparepartsData = res.overview.spareparts || [];
        renderSparepartSummary(res.overview.summary || {});
        populateCategoryFilter();
        renderSparepartsGrid();
      } else {
        await loadSpareparts();
      }
      broadcastOdometerAndMaintenance();
      Motec.showToast('Konfigurasi & baseline sparepart disimpan!', 'success');
    } catch (err) {
      Motec.showToast(`Gagal menyimpan: ${err.message}`, 'danger');
    }
  });

  document.getElementById('btnRemoveSparepart')?.addEventListener('click', async () => {
    if (!activeVehicleId) return;
    const partId = document.getElementById('editPartId').value;
    if (!confirm('Nonaktifkan/hapus komponen ini dari pantauan?')) return;

    try {
      const res = await apiFetch(`/api/maintenance/${activeVehicleId}/spareparts/${partId}`, {
        method: 'DELETE',
      });
      closeCfgModal();
      if (res.overview) {
        sparepartsData = res.overview.spareparts || [];
        renderSparepartSummary(res.overview.summary || {});
        populateCategoryFilter();
        renderSparepartsGrid();
      } else {
        await loadSpareparts();
      }
      broadcastOdometerAndMaintenance();
      Motec.showToast('Komponen dikeluarkan dari pantauan aktif.', 'info');
    } catch (err) {
      Motec.showToast(`Gagal memproses: ${err.message}`, 'danger');
    }
  });

  // Modal Tambah Sparepart Kustom
  const closeCustomModal = () => {
    document.getElementById('customPartModal').style.display = 'none';
  };
  document.getElementById('btnOpenCustomPartModal')?.addEventListener('click', () => {
    const odoField = document.getElementById('customPartLastOdo');
    if (odoField && latestLiveOdometer > 0 && !odoField.value) {
      odoField.value = Math.round(latestLiveOdometer);
    }
    document.getElementById('customPartModal').style.display = 'flex';
  });
  document.getElementById('btnCloseCustomPartX')?.addEventListener('click', closeCustomModal);
  document.getElementById('btnCancelCustomPart')?.addEventListener('click', closeCustomModal);

  document.getElementById('formAddCustomPart')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!activeVehicleId) return;
    const fd = new FormData(e.target);
    const lastOdoRaw = String(fd.get('last_service_odo_km') || '').trim();
    const monthsRaw = String(fd.get('interval_months') || '').trim();

    const payload = {
      part_name: String(fd.get('part_name') || '').trim(),
      category: String(fd.get('category') || 'Komponen Kustom').trim(),
      interval_km: parseInt(fd.get('interval_km'), 10),
      warning_threshold_km: fd.get('warning_threshold_km')
        ? parseInt(fd.get('warning_threshold_km'), 10)
        : 1000,
      last_service_odo_km: lastOdoRaw === '' ? null : parseFloat(lastOdoRaw),
      interval_months: monthsRaw === '' ? null : parseInt(monthsRaw, 10),
    };

    try {
      const res = await apiFetch(`/api/maintenance/${activeVehicleId}/spareparts`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      closeCustomModal();
      e.target.reset();
      if (res.overview) {
        sparepartsData = res.overview.spareparts || [];
        renderSparepartSummary(res.overview.summary || {});
        populateCategoryFilter();
        renderSparepartsGrid();
      } else {
        await loadSpareparts();
      }
      broadcastOdometerAndMaintenance();
      Motec.showToast('Sparepart kustom berhasil ditambahkan!', 'success');
    } catch (err) {
      Motec.showToast(`Gagal menambah sparepart: ${err.message}`, 'danger');
    }
  });

  // Modal Riwayat Rekam Odo
  const closeOdoHistModal = () => {
    document.getElementById('odoHistoryModal').style.display = 'none';
  };
  document.getElementById('btnOpenOdoHistoryModal')?.addEventListener('click', async () => {
    document.getElementById('odoHistoryModal').style.display = 'flex';
    await loadOdometerHistory();
  });
  document.getElementById('btnCloseOdoHistoryX')?.addEventListener('click', closeOdoHistModal);
}

async function initMaintenance() {
  bindEvents();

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
      updateOdoDisplays(selectedVehicle.current_odometer_km ?? 0);
    }

    await Promise.all([loadSpareparts(), loadRecords(), loadOdometerHistory()]);

    new MotecTelemetryClient(selectedId, {
      onUpdate: (t, evalData) => {
        if (t.odometer_km !== undefined && t.odometer_km > 0) {
          const prev = latestLiveOdometer;
          updateOdoDisplays(t.odometer_km);
          if (Math.abs(latestLiveOdometer - prev) >= 1) {
            loadSpareparts();
          }
        }
        const oilEl = document.getElementById('maintLiveOil');
        const battEl = document.getElementById('maintLiveBatt');
        const statEl = document.getElementById('maintLiveStatus');
        if (oilEl) oilEl.innerText = Math.round(t.oil_health_percent ?? 100);
        if (battEl) battEl.innerText = Number(t.battery_voltage_v ?? 12.6).toFixed(1);
        if (statEl && evalData) {
          statEl.innerText = evalData.status_text || 'Normal';
          statEl.style.color = Motec.getScoreColor(evalData.total_score ?? 85);
        }
      },
      onMaintenanceChange: () => {
        loadSpareparts();
        loadRecords();
        loadOdometerHistory();
      },
    });
  } catch (e) {
    initLayout('maintenance', null);
    console.error(e);
    Motec.showToast(`Gagal memuat Riwayat Servis: ${e.message}`, 'danger');
  }
}

document.addEventListener('DOMContentLoaded', initMaintenance);
