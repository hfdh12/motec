import React, { useEffect, useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Slider from '@react-native-community/slider';
import { GlassCard } from '@/components/GlassCard';
import { COLORS } from '@/constants/theme';
import { useMotec } from '@/context/MotecContext';
import { MotecApi } from '@/services/api';

interface SimPacket {
  vehicle_id: number;
  engine_rpm: number;
  speed_kmh: number;
  engine_temp_c: number;
  battery_voltage_v: number;
  tps_throttle_percent: number;
  gear_position: number;
  oil_health_percent: number;
  front_tire_psi: number;
  rear_tire_psi: number;
  o2_sensor_v: number;
  fuel_level_percent: number;
  odometer_km: number;
  dtc_codes: string[];
}

export default function SimulatorScreen() {
  const { backendUrl, selectedVehicleId, vehicleDetail, refreshDetail } = useMotec();
  const vehicleId = selectedVehicleId ?? 1;

  const [isAutoRide, setIsAutoRide] = useState(false);
  const autoRideTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const stepRef = useRef(0);

  const [packetState, setPacket] = useState<Omit<SimPacket, 'vehicle_id'>>({
    engine_rpm: 0,
    speed_kmh: 0,
    engine_temp_c: 85,
    battery_voltage_v: 12.6,
    tps_throttle_percent: 0,
    gear_position: 0,
    oil_health_percent: 90,
    front_tire_psi: 29,
    rear_tire_psi: 33,
    o2_sensor_v: 0.45,
    fuel_level_percent: 75,
    odometer_km: vehicleDetail?.vehicle?.current_odometer_km ?? 12000,
    dtc_codes: [],
  });

  const packet: SimPacket = { ...packetState, vehicle_id: vehicleId };

  useEffect(() => {
    return () => {
      if (autoRideTimerRef.current) clearInterval(autoRideTimerRef.current);
    };
  }, []);

  async function pushPacket(targetPacket: SimPacket) {
    try {
      await MotecApi.ingestTelemetry(backendUrl, targetPacket as unknown as Record<string, unknown>);
    } catch {
      // Ignore rapid slider network errors
    }
  }

  function handleThrottleChange(tpsVal: number) {
    const tps = Math.round(tpsVal);
    setPacket((prev) => {
      const nextState =
        tps === 0
          ? {
              ...prev,
              tps_throttle_percent: 0,
              engine_rpm: 1500,
              speed_kmh: 0,
              gear_position: 0,
              battery_voltage_v: 13.8,
            }
          : {
              ...prev,
              tps_throttle_percent: tps,
              engine_rpm: Math.round(1500 + (tps / 100) * 8500),
              speed_kmh: Math.round((tps / 100) * 115),
              gear_position: Math.min(6, Math.max(1, Math.floor(tps / 18) + 1)),
              battery_voltage_v: 14.2,
            };
      pushPacket({ ...nextState, vehicle_id: vehicleId });
      return nextState;
    });
  }

  function applyPreset(name: 'idling' | 'cruising' | 'overheat' | 'dead_batt' | 'bad_oil') {
    setPacket((prev) => {
      const next = { ...prev };
      if (name === 'idling') {
        next.engine_rpm = 1600;
        next.speed_kmh = 0;
        next.tps_throttle_percent = 0;
        next.engine_temp_c = 85;
        next.battery_voltage_v = 14.1;
        next.gear_position = 0;
      } else if (name === 'cruising') {
        next.engine_rpm = 5800;
        next.speed_kmh = 65;
        next.tps_throttle_percent = 35;
        next.engine_temp_c = 88;
        next.battery_voltage_v = 14.2;
        next.gear_position = 4;
      } else if (name === 'overheat') {
        next.engine_temp_c = 112.5;
        next.engine_rpm = 4000;
      } else if (name === 'dead_batt') {
        next.battery_voltage_v = 11.0;
        next.engine_rpm = 0;
      } else if (name === 'bad_oil') {
        next.oil_health_percent = 15;
      }
      pushPacket({ ...next, vehicle_id: vehicleId });
      return next;
    });
    Alert.alert('Preset Diterapkan', `Skenario [${name}] dikirim ke Backend!`);
  }

  function toggleAutoRide() {
    if (isAutoRide) {
      if (autoRideTimerRef.current) clearInterval(autoRideTimerRef.current);
      autoRideTimerRef.current = null;
      setIsAutoRide(false);
      handleThrottleChange(0);
    } else {
      setIsAutoRide(true);
      autoRideTimerRef.current = setInterval(() => {
        stepRef.current += 0.15;
        const wave = (Math.sin(stepRef.current) + 1) / 2;
        handleThrottleChange(Math.round(wave * 70));
      }, 750);
    }
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <GlassCard
        icon="🎮"
        title="KONTROL TELEMETRI HARDWARE"
        rightSlot={
          <TouchableOpacity
            style={[
              styles.autoRideBtn,
              isAutoRide && { borderColor: COLORS.greenOk, backgroundColor: COLORS.greenGlow },
            ]}
            onPress={toggleAutoRide}
          >
            <Text style={[styles.autoRideText, isAutoRide && { color: COLORS.greenOk }]}>
              🔄 Auto-Ride: {isAutoRide ? 'ON' : 'OFF'}
            </Text>
          </TouchableOpacity>
        }
      >
        <View style={styles.sliderBlock}>
          <View style={styles.sliderHead}>
            <Text style={styles.sliderLabel}>Bukaan Gas (Throttle / TPS)</Text>
            <Text style={[styles.sliderVal, { color: COLORS.cyanGlow }]}>
              {Math.round(packet.tps_throttle_percent)}%
            </Text>
          </View>
          <Slider
            minimumValue={0}
            maximumValue={100}
            step={1}
            value={packet.tps_throttle_percent}
            onValueChange={handleThrottleChange}
            minimumTrackTintColor={COLORS.cyanGlow}
            maximumTrackTintColor="#334155"
            thumbTintColor={COLORS.cyanGlow}
          />
        </View>

        <View style={styles.sliderBlock}>
          <View style={styles.sliderHead}>
            <Text style={styles.sliderLabel}>RPM Mesin</Text>
            <Text style={styles.sliderVal}>{packet.engine_rpm}</Text>
          </View>
          <Slider
            minimumValue={0}
            maximumValue={12000}
            step={100}
            value={packet.engine_rpm}
            onValueChange={(v) => setPacket((p) => ({ ...p, engine_rpm: Math.round(v) }))}
            minimumTrackTintColor={COLORS.cyanGlow}
            maximumTrackTintColor="#334155"
            thumbTintColor={COLORS.white}
          />
        </View>

        <View style={styles.sliderBlock}>
          <View style={styles.sliderHead}>
            <Text style={styles.sliderLabel}>Kecepatan (km/h)</Text>
            <Text style={styles.sliderVal}>{Math.round(packet.speed_kmh)}</Text>
          </View>
          <Slider
            minimumValue={0}
            maximumValue={160}
            step={1}
            value={packet.speed_kmh}
            onValueChange={(v) => setPacket((p) => ({ ...p, speed_kmh: Math.round(v) }))}
            minimumTrackTintColor={COLORS.cyanGlow}
            maximumTrackTintColor="#334155"
            thumbTintColor={COLORS.white}
          />
        </View>

        <View style={styles.sliderBlock}>
          <View style={styles.sliderHead}>
            <Text style={styles.sliderLabel}>Tegangan Aki (Volt)</Text>
            <Text style={styles.sliderVal}>{packet.battery_voltage_v.toFixed(1)}V</Text>
          </View>
          <Slider
            minimumValue={10.0}
            maximumValue={15.8}
            step={0.1}
            value={packet.battery_voltage_v}
            onValueChange={(v) =>
              setPacket((p) => ({ ...p, battery_voltage_v: Number(v.toFixed(1)) }))
            }
            minimumTrackTintColor={COLORS.greenOk}
            maximumTrackTintColor="#334155"
            thumbTintColor={COLORS.greenOk}
          />
        </View>

        <View style={styles.sliderBlock}>
          <View style={styles.sliderHead}>
            <Text style={styles.sliderLabel}>Suhu Radiator (°C)</Text>
            <Text style={styles.sliderVal}>{Math.round(packet.engine_temp_c)}°C</Text>
          </View>
          <Slider
            minimumValue={30}
            maximumValue={125}
            step={1}
            value={packet.engine_temp_c}
            onValueChange={(v) => setPacket((p) => ({ ...p, engine_temp_c: Math.round(v) }))}
            minimumTrackTintColor={COLORS.amberWarn}
            maximumTrackTintColor="#334155"
            thumbTintColor={COLORS.amberWarn}
          />
        </View>

        <View style={styles.sliderBlock}>
          <View style={styles.sliderHead}>
            <Text style={styles.sliderLabel}>Sisa Oli (%)</Text>
            <Text style={styles.sliderVal}>{Math.round(packet.oil_health_percent)}%</Text>
          </View>
          <Slider
            minimumValue={5}
            maximumValue={100}
            step={1}
            value={packet.oil_health_percent}
            onValueChange={(v) => setPacket((p) => ({ ...p, oil_health_percent: Math.round(v) }))}
            minimumTrackTintColor={COLORS.greenOk}
            maximumTrackTintColor="#334155"
            thumbTintColor={COLORS.white}
          />
        </View>

        <View style={styles.sliderBlock}>
          <View style={styles.sliderHead}>
            <Text style={styles.sliderLabel}>Ban Depan (PSI)</Text>
            <Text style={styles.sliderVal}>{packet.front_tire_psi.toFixed(1)} PSI</Text>
          </View>
          <Slider
            minimumValue={15}
            maximumValue={40}
            step={0.5}
            value={packet.front_tire_psi}
            onValueChange={(v) =>
              setPacket((p) => ({ ...p, front_tire_psi: Number(v.toFixed(1)) }))
            }
            minimumTrackTintColor={COLORS.cyanGlow}
            maximumTrackTintColor="#334155"
            thumbTintColor={COLORS.white}
          />
        </View>

        <Text style={styles.presetTitle}>PRESET SKENARIO KONDISI MOTOR:</Text>
        <View style={styles.presetGrid}>
          <TouchableOpacity style={styles.presetBtn} onPress={() => applyPreset('idling')}>
            <Text style={styles.presetText}>Idle (Langsam)</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.presetBtn} onPress={() => applyPreset('cruising')}>
            <Text style={styles.presetText}>Cruising 65 km/h</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.presetBtn} onPress={() => applyPreset('overheat')}>
            <Text style={[styles.presetText, { color: COLORS.redCrit }]}>Overheat 112°C</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.presetBtn} onPress={() => applyPreset('dead_batt')}>
            <Text style={[styles.presetText, { color: COLORS.amberWarn }]}>Aki Soak 11.0V</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.presetBtn} onPress={() => applyPreset('bad_oil')}>
            <Text style={[styles.presetText, { color: COLORS.amberWarn }]}>Oli Kritis 15%</Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          style={styles.btnPrimary}
          onPress={async () => {
            try {
              await MotecApi.ingestTelemetry(
                backendUrl,
                packet as unknown as Record<string, unknown>
              );
              await refreshDetail();
              Alert.alert('Terkirim', 'Paket telemetri berhasil dikirim ke Backend API!');
            } catch (err) {
              Alert.alert('Gagal', err instanceof Error ? err.message : 'Error kirim paket');
            }
          }}
        >
          <Text style={styles.btnPrimaryText}>📡 Kirim Paket Telemetri Sekarang</Text>
        </TouchableOpacity>
      </GlassCard>

      <GlassCard icon="📦" title="PAYLOAD JSON IOT TELEMATIKA">
        <View style={styles.jsonBox}>
          <Text style={styles.jsonText}>{JSON.stringify(packet, null, 2)}</Text>
        </View>
      </GlassCard>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bgPrimary },
  content: { padding: 14, paddingBottom: 32 },
  autoRideBtn: {
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  autoRideText: { color: COLORS.textMain, fontSize: 11, fontWeight: '700' },
  sliderBlock: { marginBottom: 14 },
  sliderHead: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  sliderLabel: { color: COLORS.textMain, fontSize: 12, fontWeight: '700' },
  sliderVal: { color: COLORS.white, fontSize: 13, fontWeight: '800' },
  presetTitle: { color: COLORS.textMuted, fontSize: 11, fontWeight: '700', marginBottom: 8, marginTop: 6 },
  presetGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  presetBtn: {
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    backgroundColor: COLORS.bgSurfaceElevated,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  presetText: { color: COLORS.textMain, fontSize: 11, fontWeight: '700' },
  btnPrimary: {
    backgroundColor: COLORS.cyanGlow,
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
  },
  btnPrimaryText: { color: '#060911', fontSize: 13, fontWeight: '800' },
  jsonBox: {
    backgroundColor: '#060910',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
  },
  jsonText: { color: COLORS.cyanGlow, fontSize: 11, lineHeight: 16 },
});
