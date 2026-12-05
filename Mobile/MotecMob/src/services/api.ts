import Constants from 'expo-constants';
import { Platform } from 'react-native';
import {
  DiagnosticScanResponse,
  DtcLibraryItem,
  ElmDecodeResponse,
  IotBridgeCommandResponse,
  IotBridgeDtcClearResponse,
  IotBridgeDtcScanResponse,
  IotBridgeStatus,
  MaintenanceRecord,
  OdometerLog,
  OdometerRecordResponse,
  SparepartOverviewResponse,
  TelemetryData,
  VehicleDetailResponse,
  VehicleListItem,
  VehicleSparepart,
  WifiProxyResponse,
} from '@/types/motec';

export function detectExpoLanHost(): string | null {
  const candidates = [
    Constants.expoConfig?.hostUri,
    Constants.expoGoConfig?.debuggerHost,
    Constants.linkingUri,
  ];

  for (const raw of candidates) {
    if (!raw) continue;
    const withoutScheme = raw.replace(/^[a-zA-Z0-9+.-]+:\/\//, '');
    const hostPort = withoutScheme.split('/')[0];
    const host = hostPort.split(':')[0]?.trim();
    if (
      host &&
      host !== 'localhost' &&
      host !== '127.0.0.1' &&
      !host.endsWith('.exp.direct')
    ) {
      return host;
    }
  }
  return null;
}

export function getDefaultBackendUrl(): string {
  const lanHost = detectExpoLanHost();
  if (lanHost) return `http://${lanHost}:8000`;
  return Platform.OS === 'android' ? 'http://10.0.2.2:8000' : 'http://127.0.0.1:8000';
}

export function getBackendCandidateUrls(): string[] {
  const lanHost = detectExpoLanHost();
  if (lanHost) {
    return [
      `http://${lanHost}:8000`,
      `http://${lanHost}/motec/Backend/public`,
    ];
  }
  return [
    Platform.OS === 'android' ? 'http://10.0.2.2:8000' : 'http://127.0.0.1:8000',
    'http://127.0.0.1/motec/Backend/public',
  ];
}

export function getDefaultIotBridgeUrl(): string {
  const lanHost = detectExpoLanHost();
  if (lanHost) return `http://${lanHost}:8765`;
  return Platform.OS === 'android' ? 'http://10.0.2.2:8765' : 'http://127.0.0.1:8765';
}

export const DEFAULT_BACKEND_URL = getDefaultBackendUrl();

export const DEFAULT_IOT_BRIDGE_URL = getDefaultIotBridgeUrl();

export function normalizeBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return DEFAULT_BACKEND_URL;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `http://${trimmed}`;
}

async function requestJson<T>(
  baseUrl: string,
  path: string,
  options: RequestInit = {},
  timeoutMs = 7000
): Promise<T> {
  const normalizedBase = normalizeBaseUrl(baseUrl);
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const url = `${normalizedBase}${normalizedPath}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };

  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  try {
    const response = await fetch(url, {
      ...options,
      headers,
      signal: controller.signal,
    });

    const text = await response.text();
    let json: Record<string, unknown> | null = null;
    try {
      json = text ? (JSON.parse(text) as Record<string, unknown>) : null;
    } catch {
      json = null;
    }

    if (!response.ok) {
      const errMsg =
        (json?.detail as string) ||
        (json?.message as string) ||
        (json?.error as string) ||
        `HTTP ${response.status}`;
      throw new Error(errMsg);
    }

    return json as T;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(`Timeout menghubungi server (${url})`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export const MotecApi = {
  checkBackendHealth(backendUrl: string) {
    return requestJson<{ service: string; status: string }>(backendUrl, '/', {}, 4000);
  },

  getVehicles(backendUrl: string, timeoutMs = 7000) {
    return requestJson<VehicleListItem[]>(backendUrl, '/api/vehicles', {}, timeoutMs);
  },

  getVehicleDetail(backendUrl: string, vehicleId: number) {
    return requestJson<VehicleDetailResponse>(backendUrl, `/api/vehicles/${vehicleId}`);
  },

  createVehicle(
    backendUrl: string,
    payload: {
      brand: string;
      model: string;
      plate_number: string;
      year: number;
      engine_displacement_cc: number;
      cooling_type: string;
      transmission_type?: string;
      current_odometer_km?: number;
    }
  ) {
    return requestJson<{ status: string; id: number; telematics_unit_id: string }>(
      backendUrl,
      '/api/vehicles',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  ingestTelemetry(backendUrl: string, payload: Record<string, unknown>) {
    return requestJson<{ status: string; data: TelemetryData }>(
      backendUrl,
      '/api/telemetry/ingest',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  runDiagnosticScan(backendUrl: string, vehicleId: number) {
    return requestJson<DiagnosticScanResponse>(
      backendUrl,
      `/api/diagnostics/run-scan/${vehicleId}`,
      { method: 'POST' },
      10000
    );
  },

  getDtcLibrary(backendUrl: string) {
    return requestJson<DtcLibraryItem[]>(backendUrl, '/api/dtc/library');
  },

  injectDtc(backendUrl: string, vehicleId: number, dtcCode: string) {
    return requestJson<{ status: string; message: string }>(
      backendUrl,
      `/api/dtc/inject/${vehicleId}?dtc_code=${encodeURIComponent(dtcCode)}`,
      { method: 'POST' }
    );
  },

  clearDtc(backendUrl: string, vehicleId: number) {
    return requestJson<{ status: string; cleared_count: number; message: string }>(
      backendUrl,
      `/api/dtc/clear/${vehicleId}`,
      { method: 'POST' }
    );
  },

  getMaintenanceRecords(backendUrl: string, vehicleId: number) {
    return requestJson<MaintenanceRecord[]>(backendUrl, `/api/maintenance/${vehicleId}`);
  },

  createMaintenanceRecord(
    backendUrl: string,
    vehicleId: number,
    payload: {
      service_type?: string | null;
      sparepart_ids?: number[];
      action_type?: 'replaced' | 'cleaned' | 'inspected';
      service_date: string;
      odometer_km: number;
      cost_idr: number;
      workshop_name?: string | null;
      notes?: string | null;
    }
  ) {
    return requestJson<{
      status: string;
      id: number;
      record: MaintenanceRecord;
      updated_spareparts?: string[];
      sparepart_overview?: SparepartOverviewResponse;
    }>(backendUrl, `/api/maintenance/${vehicleId}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  recordOdometer(
    backendUrl: string,
    vehicleId: number,
    payload: {
      odometer_km: number;
      source?: string;
      force_override?: boolean;
      notes?: string | null;
    }
  ) {
    return requestJson<OdometerRecordResponse>(backendUrl, `/api/vehicles/${vehicleId}/odometer`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getOdometerHistory(backendUrl: string, vehicleId: number, limit = 25) {
    return requestJson<OdometerLog[]>(
      backendUrl,
      `/api/vehicles/${vehicleId}/odometer/history?limit=${limit}`
    );
  },

  getSpareparts(backendUrl: string, vehicleId: number) {
    return requestJson<SparepartOverviewResponse>(
      backendUrl,
      `/api/maintenance/${vehicleId}/spareparts`
    );
  },

  createSparepart(
    backendUrl: string,
    vehicleId: number,
    payload: {
      part_name: string;
      category?: string;
      interval_km: number;
      interval_months?: number | null;
      warning_threshold_km?: number;
      last_service_odo_km?: number | null;
    }
  ) {
    return requestJson<{
      status: string;
      sparepart: VehicleSparepart;
      overview: SparepartOverviewResponse;
    }>(backendUrl, `/api/maintenance/${vehicleId}/spareparts`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateSparepart(
    backendUrl: string,
    vehicleId: number,
    partId: number,
    payload: {
      part_name?: string;
      interval_km?: number;
      interval_months?: number | null;
      warning_threshold_km?: number;
      last_service_odo_km?: number | null;
      last_service_date?: string | null;
      is_active?: boolean;
    }
  ) {
    return requestJson<{
      status: string;
      sparepart: VehicleSparepart;
      overview: SparepartOverviewResponse;
    }>(backendUrl, `/api/maintenance/${vehicleId}/spareparts/${partId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  deleteSparepart(backendUrl: string, vehicleId: number, partId: number) {
    return requestJson<{
      status: string;
      action: string;
      overview: SparepartOverviewResponse;
    }>(backendUrl, `/api/maintenance/${vehicleId}/spareparts/${partId}`, {
      method: 'DELETE',
    });
  },

  decodeElm327(backendUrl: string, responses: Record<string, string>) {
    return requestJson<ElmDecodeResponse>(backendUrl, '/api/elm327/decode', {
      method: 'POST',
      body: JSON.stringify({ responses }),
    });
  },

  registerElm327Device(
    backendUrl: string,
    vehicleId: number,
    payload: { device_uid: string; device_model: string; firmware_version: string }
  ) {
    return requestJson<{ status: string; message: string }>(
      backendUrl,
      `/api/elm327/register/${vehicleId}`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  proxyElm327Wifi(
    backendUrl: string,
    payload: { host: string; port: number; command: string }
  ) {
    return requestJson<WifiProxyResponse>(
      backendUrl,
      '/api/elm327/wifi-proxy',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      4000
    );
  },

  // Direct Python IOT Bridge Endpoints (IOT/motec_elm327_bridge.py)
  getIotBridgeStatus(iotBridgeUrl: string) {
    return requestJson<IotBridgeStatus>(iotBridgeUrl, '/status', {}, 3500);
  },

  sendIotBridgeCommand(iotBridgeUrl: string, command: string) {
    return requestJson<IotBridgeCommandResponse>(
      iotBridgeUrl,
      '/command',
      {
        method: 'POST',
        body: JSON.stringify({ command }),
      },
      4500
    );
  },

  scanIotBridgeDtc(iotBridgeUrl: string, vehicleId: number) {
    return requestJson<IotBridgeDtcScanResponse>(
      iotBridgeUrl,
      '/dtc/scan',
      {
        method: 'POST',
        body: JSON.stringify({ vehicle_id: vehicleId }),
      },
      5000
    );
  },

  clearIotBridgeDtc(iotBridgeUrl: string, vehicleId: number) {
    return requestJson<IotBridgeDtcClearResponse>(
      iotBridgeUrl,
      '/dtc/clear',
      {
        method: 'POST',
        body: JSON.stringify({ vehicle_id: vehicleId }),
      },
      5000
    );
  },
};
