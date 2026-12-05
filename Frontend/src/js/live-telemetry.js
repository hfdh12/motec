// ==============================================================================
// MOTEC Real-Time Telemetry Client (BroadcastChannel + Non-Blocking Poll / SSE)
// ==============================================================================

import { apiUrl } from './api.js';
import { Motec } from './app.js';

export class MotecTelemetryClient {
  constructor(vehicleId, options = {}) {
    this.vehicleId = vehicleId;
    this.options = options;
    this.sse = null;
    this.pollInterval = null;
    this.isFetching = false;
    this.consecutiveFailures = 0;
    this.lastTelemetry = {};
    this.lastVehicle = null;
    this.lastTelematics = null;
    this.lastEvaluation = null;
    this.lastDtcs = null;
    this.lastBroadcastAt = 0;
    this.lastObdHeartbeatAt = 0;
    this.obdLive = false;
    this.obdTransport = null;
    this.obdProtocol = null;
    this.channel = null;
    this.onUpdateCallback = options.onUpdate || null;
    this.onDtcChangeCallback = options.onDtcChange || null;
    this.onMaintenanceChangeCallback = options.onMaintenanceChange || null;
    this.onObdStatusCallback = options.onObdStatus || null;

    this._destroyHandler = () => this.destroy();
    window.addEventListener('beforeunload', this._destroyHandler);
    window.addEventListener('pagehide', this._destroyHandler);

    this.initBroadcastChannel();
    this.initStream();
  }

  initBroadcastChannel() {
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      this.channel = new BroadcastChannel('motec_telemetry');
      this.channel.onmessage = (event) => {
        const msg = event.data;
        if (!msg) return;
        if (Number(msg.vehicle_id) !== Number(this.vehicleId)) return;

        if (msg.type === 'telemetry_update') {
          this.lastBroadcastAt = Date.now();
          if (msg.connected || String(msg.source || '').startsWith('elm327')) {
            this.obdLive = true;
            this.lastObdHeartbeatAt = Date.now();
            this.obdTransport = msg.source || 'elm327';
            if (msg.protocol) this.obdProtocol = msg.protocol;
          }
          this.consecutiveFailures = 0;
          this.updateStatusBadge('online');
          this.handleIncomingData({
            telemetry: msg.telemetry || {},
            evaluation: msg.evaluation || this.lastEvaluation,
            active_dtcs: msg.active_dtcs || this.lastDtcs,
            source: msg.source || 'broadcast',
          });
          return;
        }

        if (msg.type === 'obd_status') {
          this.obdLive = Boolean(msg.connected);
          this.obdTransport = msg.transport || null;
          this.obdProtocol = msg.protocol || null;
          this.lastObdHeartbeatAt = msg.connected ? Date.now() : 0;
          this.updateStatusBadge('online');
          if (this.onObdStatusCallback) {
            this.onObdStatusCallback({
              connected: this.obdLive,
              transport: this.obdTransport,
              protocol: this.obdProtocol,
              device_uid: msg.device_uid || null,
            });
          }
          return;
        }

        if (msg.type === 'dtc_update' || msg.type === 'elm327_registered') {
          if (this.onDtcChangeCallback && msg.type === 'dtc_update') {
            this.onDtcChangeCallback(msg.dtc_codes || []);
          }
          this.fetchLatest();
          return;
        }

        if (msg.type === 'maintenance_updated' && this.onMaintenanceChangeCallback) {
          this.onMaintenanceChangeCallback(msg);
        }
      };
    } catch {
      this.channel = null;
    }
  }

  initStream() {
    this.updateStatusBadge('connecting');

    if (this.options.useSse === true && window.EventSource) {
      const streamUrl = apiUrl(`/api/telemetry/stream/${this.vehicleId}`);
      console.log(`[MOTEC Telemetry] Connecting to SSE stream: ${streamUrl}...`);
      try {
        this.sse = new EventSource(streamUrl);

        this.sse.onopen = () => {
          console.log('[MOTEC Telemetry] Connected to real-time telemetry SSE stream.');
          this.updateStatusBadge('online');
          if (this.pollInterval) {
            clearInterval(this.pollInterval);
            this.pollInterval = null;
          }
        };

        this.sse.addEventListener('telemetry', (event) => {
          try {
            const payload = JSON.parse(event.data);
            this.handleIncomingData(payload);
          } catch (e) {
            console.error('[MOTEC Telemetry] Error parsing SSE payload:', e);
          }
        });

        this.sse.onerror = () => {
          console.warn('[MOTEC Telemetry] SSE stream unavailable, fallback to fast poll...');
          if (!this.pollInterval) {
            this.startPolling();
          }
        };
        return;
      } catch (e) {
        console.warn('[MOTEC Telemetry] SSE init error, falling back to polling:', e);
      }
    }

    // Default: fast non-blocking polling (+ instant BroadcastChannel across tabs)
    // avoids blocking single-threaded PHP CLI dev server on Windows.
    this.startPolling();
  }

  startPolling() {
    if (this.pollInterval) return;
    const rateMs = this.options.pollIntervalMs || 900;
    this.fetchLatest();
    this.pollInterval = setInterval(() => this.fetchLatest(), rateMs);
  }

  async fetchLatest() {
    if (this.isFetching) return;
    this.isFetching = true;

    try {
      const res = await fetch(apiUrl(`/api/vehicles/${this.vehicleId}`));
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      this.consecutiveFailures = 0;
      this.lastVehicle = data.vehicle || null;
      this.lastEvaluation = data.evaluation || null;
      this.lastDtcs = data.active_dtcs || [];
      this.lastTelematics = data.telematics || null;

      // Cek apakah ada aliran data baru dari Python IOT Bridge / Mobile / ELM327 dalam 6 detik terakhir
      const pingMs = data.vehicle?.last_ping_at ? Date.parse(data.vehicle.last_ping_at) : 0;
      const recentBackendPing = Boolean(pingMs && Date.now() - pingMs < 6000);
      const recentBroadcast = Date.now() - this.lastObdHeartbeatAt < 4000;
      if (!recentBroadcast) {
        this.obdLive = recentBackendPing;
        if (recentBackendPing && !this.obdTransport) {
          this.obdTransport = data.telematics?.device_model || 'IOT / OBD Bridge';
        }
      }

      this.updateStatusBadge('online');

      const hasFreshBroadcast = Date.now() - this.lastBroadcastAt < 1800;
      const incomingTelemetry = data.latest_telemetry || {};
      const mergedTelemetry = hasFreshBroadcast
        ? { ...incomingTelemetry, ...this.lastTelemetry }
        : incomingTelemetry;

      this.handleIncomingData({
        telemetry: mergedTelemetry,
        evaluation: data.evaluation,
        active_dtcs: data.active_dtcs,
        source: 'poll',
      });
    } catch (e) {
      this.consecutiveFailures += 1;
      console.warn('[MOTEC Telemetry] Polling error:', e);
      if (this.consecutiveFailures >= 3 && Date.now() - this.lastBroadcastAt > 3000) {
        this.updateStatusBadge('offline');
      }
    } finally {
      this.isFetching = false;
    }
  }

  updateStatusBadge(status) {
    const dot = document.getElementById('wsStatusDot');
    const label = document.getElementById('wsStatusLabel');
    if (!dot || !label) return;

    if (status === 'online') {
      dot.className = 'pulse-dot online';
      const isFreshObd = this.obdLive || Date.now() - this.lastBroadcastAt < 3000;
      label.innerText = isFreshObd ? 'OBD Live Streaming' : 'ECU Live Connected';
      label.style.color = '#00e676';
    } else if (status === 'connecting') {
      dot.className = 'pulse-dot';
      dot.style.background = '#ffb300';
      label.innerText = 'Menghubungkan ECU...';
      label.style.color = '#ffb300';
    } else {
      dot.className = 'pulse-dot offline';
      label.innerText = 'ECU Offline';
      label.style.color = '#64748b';
    }
  }

  handleIncomingData(data) {
    const incoming = data.telemetry || {};
    this.lastTelemetry = { ...this.lastTelemetry, ...incoming };
    const t = this.lastTelemetry;
    const evalData = data.evaluation || null;

    this.updateMetric('valRpm', t.engine_rpm, 0);
    this.updateMetric('valSpeed', Math.round(t.speed_kmh || 0), 0);
    this.updateMetric(
      'valBattery',
      t.battery_voltage_v !== undefined ? Number(t.battery_voltage_v).toFixed(1) : '12.6',
      '12.6'
    );
    this.updateMetric(
      'valTemp',
      t.engine_temp_c !== undefined ? Number(t.engine_temp_c).toFixed(1) : '85.0',
      '85.0'
    );
    this.updateMetric('valOil', Math.round(t.oil_health_percent || 0), 100);
    this.updateMetric(
      'valFrontTire',
      t.front_tire_psi !== undefined ? Number(t.front_tire_psi).toFixed(1) : '29.0',
      '29.0'
    );
    this.updateMetric(
      'valRearTire',
      t.rear_tire_psi !== undefined ? Number(t.rear_tire_psi).toFixed(1) : '33.0',
      '33.0'
    );
    this.updateMetric('valFuel', Math.round(t.fuel_level_percent || 0), 100);
    this.updateMetric('valOdo', Math.round(t.odometer_km || 0).toLocaleString('id-ID'), 0);
    this.updateMetric('valTps', Math.round(t.tps_throttle_percent || 0), 0);
    this.updateMetric('valGear', t.gear_position === 0 ? 'N' : t.gear_position, 'N');
    this.updateMetric(
      'valMap',
      t.map_sensor_kpa !== undefined ? Math.round(t.map_sensor_kpa) : '101',
      '101'
    );
    this.updateMetric(
      'valIat',
      t.ambient_temp_c !== undefined ? Math.round(t.ambient_temp_c) : '30',
      '30'
    );
    this.updateMetric(
      'valO2',
      t.o2_sensor_v !== undefined ? Number(t.o2_sensor_v).toFixed(2) : '0.45',
      '0.45'
    );

    this.updateShiftLights(t.engine_rpm || 0);
    this.updateTemperatureColor(t.engine_temp_c || 0);

    const barTps = document.getElementById('barTps');
    const txtTps = document.getElementById('txtTpsVal');
    if (barTps) barTps.style.width = `${Math.min(100, Math.max(0, t.tps_throttle_percent || 0))}%`;
    if (txtTps) txtTps.innerText = `${Math.round(t.tps_throttle_percent || 0)}%`;

    if (evalData) {
      Motec.renderScoreRing('healthScoreRing', 'healthScoreText', evalData.total_score);

      const statusBadge = document.getElementById('vehicleStatusBadge');
      if (statusBadge) {
        statusBadge.className = `badge badge-${evalData.status_badge}`;
        statusBadge.innerText = evalData.status_text;
      }

      if (evalData.sub_scores) {
        this.updateSubScore('barEngine', 'txtEngine', evalData.sub_scores.engine);
        this.updateSubScore('barElectrical', 'txtElectrical', evalData.sub_scores.electrical);
        this.updateSubScore('barCooling', 'txtCooling', evalData.sub_scores.cooling);
        this.updateSubScore('barLubrication', 'txtLubrication', evalData.sub_scores.lubrication);
        this.updateSubScore('barSafety', 'txtSafety', evalData.sub_scores.safety);
      }
    }

    if (this.onUpdateCallback) {
      const sourceLabel =
        this.obdTransport || this.lastTelematics?.device_model || data.source || 'Backend Sync';
      this.onUpdateCallback(t, evalData, data.active_dtcs ?? this.lastDtcs, {
        vehicle: this.lastVehicle,
        telematics: this.lastTelematics,
        obdLive: this.obdLive || Date.now() - this.lastBroadcastAt < 3000,
        source: data.source || 'poll',
        sourceLabel,
        protocol: this.obdProtocol,
      });
    }
  }

  updateMetric(elementId, value, fallback) {
    const el = document.getElementById(elementId);
    if (el) {
      el.innerText = value !== undefined && value !== null ? value : fallback;
    }
  }

  updateSubScore(barId, txtId, score) {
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

  updateShiftLights(rpm) {
    const leds = document.querySelectorAll('.shift-led');
    if (!leds.length) return;

    const ratio = Math.min(1, rpm / 9500);
    const totalLeds = leds.length;
    const activeCount = Math.floor(ratio * totalLeds);

    leds.forEach((led, idx) => {
      if (idx < activeCount) {
        led.classList.add('active');
      } else {
        led.classList.remove('active');
      }
    });
  }

  updateTemperatureColor(temp) {
    const el = document.getElementById('valTemp');
    if (!el) return;
    if (temp >= 105) {
      el.style.color = '#ff2a55';
    } else if (temp >= 98) {
      el.style.color = '#ffb300';
    } else {
      el.style.color = '#00f0ff';
    }
  }

  destroy() {
    if (this.channel) {
      try {
        this.channel.close();
      } catch {
        // Ignore close errors
      }
      this.channel = null;
    }
    if (this.sse) {
      try {
        this.sse.close();
      } catch {
        // Ignore close errors
      }
      this.sse = null;
    }
    if (this.pollInterval) {
      clearInterval(this.pollInterval);
      this.pollInterval = null;
    }
    window.removeEventListener('beforeunload', this._destroyHandler);
    window.removeEventListener('pagehide', this._destroyHandler);
  }
}

window.MotecTelemetryClient = MotecTelemetryClient;
