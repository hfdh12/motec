// ==============================================================================
// MOTEC API Client & URL State Helpers
// ==============================================================================

const ENV_API_BASE = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

export const API_BASE_URL = ENV_API_BASE;

export function apiUrl(path) {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalized}`;
}

export async function apiFetch(path, options = {}) {
  const headers = {
    Accept: 'application/json',
    ...(options.headers || {}),
  };

  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(apiUrl(path), {
    ...options,
    headers,
  });

  if (!response.ok) {
    let errorMessage = `HTTP ${response.status}`;
    try {
      const errData = await response.json();
      errorMessage = errData.detail || errData.message || errData.error || errorMessage;
    } catch {
      // Ignore non-JSON error body
    }
    throw new Error(errorMessage);
  }

  return response.json();
}

export function getRequestedVehicleId() {
  const params = new URLSearchParams(window.location.search);
  const fromQuery = parseInt(params.get('vehicle_id') || '', 10);
  if (!Number.isNaN(fromQuery) && fromQuery > 0) {
    localStorage.setItem('motec_selected_vehicle_id', String(fromQuery));
    return fromQuery;
  }

  const fromStorage = parseInt(localStorage.getItem('motec_selected_vehicle_id') || '', 10);
  if (!Number.isNaN(fromStorage) && fromStorage > 0) {
    return fromStorage;
  }

  return null;
}

export function setStoredVehicleId(vehicleId) {
  if (vehicleId) {
    localStorage.setItem('motec_selected_vehicle_id', String(vehicleId));
  }
}

export async function resolveVehiclesAndSelectedId() {
  const vehicles = await apiFetch('/api/vehicles');
  if (!Array.isArray(vehicles) || vehicles.length === 0) {
    return { vehicles: [], selectedId: null, selectedVehicle: null };
  }

  const requestedId = getRequestedVehicleId();
  const matched = requestedId ? vehicles.find((v) => v.id === requestedId) : null;
  const selectedVehicle = matched || vehicles[0];
  setStoredVehicleId(selectedVehicle.id);

  return {
    vehicles,
    selectedId: selectedVehicle.id,
    selectedVehicle,
  };
}

export function populateVehicleSelect(selectEl, vehicles, selectedId, targetPage) {
  if (!selectEl) return;

  selectEl.innerHTML = vehicles
    .map(
      (v) =>
        `<option value="${v.id}" ${v.id === selectedId ? 'selected' : ''}>${escapeHtml(v.brand)} ${escapeHtml(v.model)} (${escapeHtml(v.plate_number)})</option>`
    )
    .join('');

  selectEl.onchange = () => {
    setStoredVehicleId(selectEl.value);
    window.location.href = `${targetPage}?vehicle_id=${encodeURIComponent(selectEl.value)}`;
  };
}

export function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
