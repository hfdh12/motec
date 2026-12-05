export interface Vehicle {
  id: number;
  user_id: number;
  plate_number: string;
  brand: string;
  model: string;
  year: number;
  vin_chassis?: string | null;
  engine_number?: string | null;
  engine_displacement_cc: number;
  cooling_type: string;
  fuel_capacity_liter: number;
  current_odometer_km: number;
  telematics_unit_id?: string | null;
  is_connected: boolean;
  last_ping_at?: string | null;
}

export interface TelematicsDevice {
  id: number;
  vehicle_id: number;
  device_uid: string;
  device_model: string;
  firmware_version: string;
  protocol: string;
  status: string;
  last_seen?: string | null;
}

export interface TelemetryData {
  vehicle_id?: number;
  timestamp?: string;
  engine_rpm: number;
  speed_kmh: number;
  engine_temp_c: number;
  battery_voltage_v: number;
  tps_throttle_percent: number;
  gear_position: number;
  oil_health_percent: number;
  oil_pressure_kpa?: number;
  front_tire_psi: number;
  rear_tire_psi: number;
  brake_pad_front_percent?: number;
  brake_pad_rear_percent?: number;
  fuel_level_percent: number;
  o2_sensor_v: number;
  map_sensor_kpa?: number;
  ambient_temp_c?: number;
  odometer_km: number;
}

export interface SubScores {
  engine: number;
  electrical: number;
  cooling: number;
  lubrication: number;
  safety: number;
}

export interface EvaluationResult {
  total_score: number;
  status: string;
  status_text: string;
  status_badge: string;
  sub_scores: SubScores;
  findings: string[];
  recommendations: string[];
  alerts?: {
    type: string;
    system: string;
    msg: string;
  }[];
  telemetry_snapshot?: TelemetryData;
}

export interface ActiveDtc {
  id: number;
  code: string;
  category?: string;
  title_id: string;
  title_en?: string;
  severity: string;
  description_id?: string;
  recommendation_id?: string;
  detected_at?: string | null;
}

export interface DtcLibraryItem {
  id: number;
  code: string;
  category: string;
  title_id: string;
  title_en: string;
  severity: string;
  description_id: string;
  recommendation_id: string;
}

export interface VehicleListItem extends Vehicle {
  latest_telemetry?: TelemetryData;
  active_faults_count?: number;
  diagnostics?: {
    score: number;
    status: string;
    status_text: string;
    status_badge: string;
  };
}

export interface VehicleDetailResponse {
  vehicle: Vehicle;
  telematics?: TelematicsDevice | null;
  latest_telemetry: TelemetryData;
  active_dtcs: ActiveDtc[];
  evaluation: EvaluationResult;
}

export interface DiagnosticScanResponse {
  session_uid: string;
  scanned_at: string;
  vehicle: Vehicle;
  evaluation: EvaluationResult;
  active_dtcs: ActiveDtc[];
}

export interface MaintenanceRecord {
  id: number;
  vehicle_id: number;
  service_type: string;
  service_date: string;
  odometer_km: number;
  cost_idr: number;
  workshop_name?: string | null;
  notes?: string | null;
}

export interface ElmDecodeResponse {
  status: string;
  decoded: {
    engine_rpm?: number;
    speed_kmh?: number;
    engine_temp_c?: number;
    tps_throttle_percent?: number;
    battery_voltage_v?: number;
    map_sensor_kpa?: number;
    ambient_temp_c?: number;
    o2_sensor_v?: number;
    fuel_level_percent?: number;
    dtc_codes?: string[];
  };
}

export interface WifiProxyResponse {
  status: string;
  command?: string;
  response?: string;
  message?: string;
}

export interface IotBridgeStatus {
  service: string;
  connected: boolean;
  demo: boolean;
  port?: string | null;
  wifi?: string | null;
  protocol: string;
  battery_v: number;
  vehicle_id: number;
  backend_url: string;
  latest_telemetry: Partial<TelemetryData>;
  active_dtcs: string[];
  last_sync_ok: boolean;
  last_sync_at?: string | null;
}

export interface IotBridgeCommandResponse {
  status: string;
  command: string;
  response: string;
  decoded: Partial<TelemetryData> & { dtc_codes?: string[] };
}

export interface IotBridgeDtcScanResponse {
  status: string;
  vehicle_id: number;
  raw: string;
  dtc_codes: string[];
}

export interface IotBridgeDtcClearResponse {
  status: string;
  vehicle_id: number;
  raw: string;
  backend_cleared: boolean;
  message: string;
}
