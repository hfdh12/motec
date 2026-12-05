import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { router } from 'expo-router';
import { TachometerGauge } from '@/components/TachometerGauge';
import { COLORS } from '@/constants/theme';
import { useMotec } from '@/context/MotecContext';

const SHIFT_LEDS = ['green', 'green', 'green', 'yellow', 'yellow', 'red', 'red'] as const;

export default function LiveHudScreen() {
  const { vehicleDetail } = useMotec();
  const vehicle = vehicleDetail?.vehicle;
  const t = vehicleDetail?.latest_telemetry;

  const rpm = t?.engine_rpm ?? 0;
  const speed = Math.round(t?.speed_kmh ?? 0);
  const gear = t?.gear_position === 0 || t?.gear_position === undefined ? 'N' : String(t.gear_position);
  const tps = Math.min(100, Math.max(0, t?.tps_throttle_percent ?? 0));
  const batt = Number(t?.battery_voltage_v ?? 12.6);
  const temp = Number(t?.engine_temp_c ?? 85.0);

  const activeLedCount = Math.floor(Math.min(1, rpm / 9500) * SHIFT_LEDS.length);

  let battLabel = 'Optimal';
  let battColor: string = COLORS.greenOk;
  if (batt < 11.8) {
    battLabel = 'Drop Kritis!';
    battColor = COLORS.redCrit;
  } else if (batt < 12.4) {
    battLabel = 'Lemah';
    battColor = COLORS.amberWarn;
  }

  let tempLabel = 'Normal';
  let tempColor: string = COLORS.greenOk;
  if (temp >= 105) {
    tempLabel = 'OVERHEAT!';
    tempColor = COLORS.redCrit;
  } else if (temp >= 98) {
    tempLabel = 'Tinggi';
    tempColor = COLORS.amberWarn;
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.topHeader}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>
            ⚡ LIVE COCKPIT HUD {vehicle ? `— ${vehicle.brand} ${vehicle.model}` : ''}
          </Text>
          <Text style={styles.subtitle}>
            Plat: {vehicle?.plate_number || '-'} • Telematics:{' '}
            <Text style={{ color: COLORS.cyanGlow }}>{vehicle?.telematics_unit_id || '-'}</Text>
          </Text>
        </View>
      </View>

      <View style={styles.quickBar}>
        <TouchableOpacity
          style={styles.btnOutline}
          onPress={() => router.push('/(tabs)/elm327')}
        >
          <Text style={styles.btnOutlineText}>🔌 Sambungkan ELM327</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.btnPrimary}
          onPress={() => router.push('/simulator')}
        >
          <Text style={styles.btnPrimaryText}>🎮 Buka Simulator</Text>
        </TouchableOpacity>
      </View>

      {/* RACING HUD CLUSTER */}
      <View style={styles.hudCluster}>
        {/* LED SHIFT LIGHTS */}
        <View style={styles.shiftBar}>
          {SHIFT_LEDS.map((ledColor, idx) => {
            const active = idx < activeLedCount;
            const bg =
              !active
                ? 'rgba(255,255,255,0.1)'
                : ledColor === 'green'
                ? COLORS.greenOk
                : ledColor === 'yellow'
                ? '#ffea00'
                : COLORS.redCrit;
            return <View key={idx} style={[styles.shiftLed, { backgroundColor: bg }]} />;
          })}
        </View>

        {/* TACHOMETER SVG GAUGE */}
        <TachometerGauge rpm={rpm} maxRpm={12000} redlineRpm={9500} size={265} />

        {/* DIGITAL SPEEDOMETER & GEAR */}
        <View style={styles.centerDisplay}>
          <View style={styles.speedBox}>
            <Text style={styles.speedNum}>{speed}</Text>
            <Text style={styles.speedUnit}>KM / JAM</Text>
            <Text style={styles.odoText}>
              ODO:{' '}
              <Text style={{ color: COLORS.white, fontWeight: '800' }}>
                {Math.round(t?.odometer_km ?? vehicle?.current_odometer_km ?? 0).toLocaleString('id-ID')}
              </Text>{' '}
              KM
            </Text>
          </View>

          <View style={styles.gearBox}>
            <Text style={styles.gearLabel}>GEAR</Text>
            <Text style={styles.gearNum}>{gear}</Text>
          </View>
        </View>

        {/* THROTTLE, BATTERY & ENGINE TEMP */}
        <View style={styles.sidePanel}>
          <View style={{ marginBottom: 12 }}>
            <View style={styles.tpsHeader}>
              <Text style={styles.tpsLabel}>THROTTLE / TPS</Text>
              <Text style={styles.tpsVal}>{Math.round(tps)}%</Text>
            </View>
            <View style={styles.tpsTrack}>
              <View style={[styles.tpsFill, { width: `${tps}%` }]} />
            </View>
          </View>

          <View style={styles.sensorRow}>
            <View style={styles.sensorLeft}>
              <Text style={styles.sensorEmoji}>🔋</Text>
              <View>
                <Text style={styles.sensorMiniTitle}>AKI MOTOR</Text>
                <Text style={[styles.sensorStatus, { color: battColor }]}>{battLabel}</Text>
              </View>
            </View>
            <Text style={styles.sensorBigVal}>
              {batt.toFixed(1)} <Text style={styles.sensorUnit}>V</Text>
            </Text>
          </View>

          <View style={styles.sensorRow}>
            <View style={styles.sensorLeft}>
              <Text style={styles.sensorEmoji}>🌡️</Text>
              <View>
                <Text style={styles.sensorMiniTitle}>SUHU MESIN</Text>
                <Text style={[styles.sensorStatus, { color: tempColor }]}>{tempLabel}</Text>
              </View>
            </View>
            <Text style={styles.sensorBigVal}>
              {temp.toFixed(1)} <Text style={styles.sensorUnit}>°C</Text>
            </Text>
          </View>
        </View>

        {/* BOTTOM STRIP */}
        <View style={styles.bottomStrip}>
          <View style={styles.stripTile}>
            <Text style={styles.stripLabel}>BAN DEPAN</Text>
            <Text style={styles.stripVal}>
              {Number(t?.front_tire_psi ?? 29).toFixed(1)} <Text style={styles.stripUnit}>PSI</Text>
            </Text>
          </View>
          <View style={styles.stripTile}>
            <Text style={styles.stripLabel}>BAN BELAKANG</Text>
            <Text style={styles.stripVal}>
              {Number(t?.rear_tire_psi ?? 33).toFixed(1)} <Text style={styles.stripUnit}>PSI</Text>
            </Text>
          </View>
          <View style={styles.stripTile}>
            <Text style={styles.stripLabel}>SISA OLI</Text>
            <Text style={[styles.stripVal, { color: COLORS.greenOk }]}>
              {Math.round(t?.oil_health_percent ?? 90)}%
            </Text>
          </View>
          <View style={styles.stripTile}>
            <Text style={styles.stripLabel}>BENSIN</Text>
            <Text style={[styles.stripVal, { color: COLORS.cyanGlow }]}>
              {Math.round(t?.fuel_level_percent ?? 75)}%
            </Text>
          </View>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bgPrimary,
  },
  content: {
    padding: 14,
    paddingBottom: 32,
  },
  topHeader: {
    marginBottom: 10,
  },
  title: {
    color: COLORS.white,
    fontSize: 16,
    fontWeight: '800',
  },
  subtitle: {
    color: COLORS.textMuted,
    fontSize: 12,
    marginTop: 3,
  },
  quickBar: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 14,
  },
  btnOutline: {
    flex: 1,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
    backgroundColor: COLORS.bgSurface,
  },
  btnOutlineText: {
    color: COLORS.textMain,
    fontSize: 12,
    fontWeight: '700',
  },
  btnPrimary: {
    flex: 1,
    backgroundColor: COLORS.cyanGlow,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  btnPrimaryText: {
    color: '#060911',
    fontSize: 12,
    fontWeight: '800',
  },
  hudCluster: {
    backgroundColor: '#0c1220',
    borderWidth: 1,
    borderColor: 'rgba(0, 240, 255, 0.25)',
    borderRadius: 18,
    padding: 18,
  },
  shiftBar: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 6,
    marginBottom: 12,
  },
  shiftLed: {
    width: 26,
    height: 11,
    borderRadius: 3,
  },
  centerDisplay: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 28,
    marginVertical: 14,
  },
  speedBox: {
    alignItems: 'center',
  },
  speedNum: {
    color: COLORS.white,
    fontSize: 72,
    fontWeight: '900',
    lineHeight: 76,
    fontVariant: ['tabular-nums'],
  },
  speedUnit: {
    color: COLORS.cyanGlow,
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 2,
  },
  odoText: {
    color: COLORS.textMuted,
    fontSize: 11,
    marginTop: 6,
  },
  gearBox: {
    backgroundColor: COLORS.bgSurfaceElevated,
    borderWidth: 2,
    borderColor: COLORS.borderGlow,
    borderRadius: 12,
    paddingHorizontal: 22,
    paddingVertical: 12,
    alignItems: 'center',
  },
  gearLabel: {
    color: COLORS.textMuted,
    fontSize: 10,
    fontWeight: '700',
  },
  gearNum: {
    color: COLORS.cyanGlow,
    fontSize: 44,
    fontWeight: '900',
    lineHeight: 50,
  },
  sidePanel: {
    backgroundColor: 'rgba(0,0,0,0.3)',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: 14,
    gap: 10,
  },
  tpsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  tpsLabel: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: '700',
  },
  tpsVal: {
    color: COLORS.cyanGlow,
    fontSize: 12,
    fontWeight: '800',
  },
  tpsTrack: {
    height: 8,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 4,
    overflow: 'hidden',
  },
  tpsFill: {
    height: '100%',
    backgroundColor: COLORS.cyanGlow,
  },
  sensorRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: COLORS.bgSurfaceElevated,
    borderRadius: 8,
    padding: 10,
  },
  sensorLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  sensorEmoji: {
    fontSize: 18,
  },
  sensorMiniTitle: {
    color: COLORS.textMuted,
    fontSize: 10,
    fontWeight: '700',
  },
  sensorStatus: {
    fontSize: 12,
    fontWeight: '700',
  },
  sensorBigVal: {
    color: COLORS.white,
    fontSize: 20,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  sensorUnit: {
    color: COLORS.textMuted,
    fontSize: 11,
  },
  bottomStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 16,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderSubtle,
  },
  stripTile: {
    width: '48.5%',
    backgroundColor: 'rgba(255,255,255,0.04)',
    padding: 10,
    borderRadius: 8,
    alignItems: 'center',
  },
  stripLabel: {
    color: COLORS.textMuted,
    fontSize: 10,
    fontWeight: '700',
    marginBottom: 2,
  },
  stripVal: {
    color: COLORS.white,
    fontSize: 16,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  stripUnit: {
    fontSize: 10,
    color: COLORS.textMuted,
  },
});
