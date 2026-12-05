import React, { useState } from 'react';
import {
  Alert,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { Badge } from '@/components/Badge';
import { GlassCard } from '@/components/GlassCard';
import { ScoreRing } from '@/components/ScoreRing';
import { COLORS, getScoreColor } from '@/constants/theme';
import { useMotec } from '@/context/MotecContext';
import { MotecApi } from '@/services/api';

function SubSystemRow({ label, score }: { label: string; score: number }) {
  const color = getScoreColor(score);
  return (
    <View style={styles.meterItem}>
      <View style={styles.meterHeader}>
        <Text style={styles.meterLabel}>{label}</Text>
        <Text style={[styles.meterVal, { color }]}>{Math.round(score)}%</Text>
      </View>
      <View style={styles.meterTrack}>
        <View
          style={[
            styles.meterFill,
            {
              width: `${Math.max(0, Math.min(100, score))}%`,
              backgroundColor: color,
            },
          ]}
        />
      </View>
    </View>
  );
}

function MetricTile({
  label,
  icon,
  value,
  unit,
  subText,
  subColor = COLORS.textMuted,
}: {
  label: string;
  icon: string;
  value: string;
  unit: string;
  subText: string;
  subColor?: string;
}) {
  return (
    <View style={styles.metricCard}>
      <View style={styles.metricHead}>
        <Text style={styles.metricLabel}>{label}</Text>
        <Text style={styles.metricIcon}>{icon}</Text>
      </View>
      <View style={styles.metricValWrap}>
        <Text style={styles.metricVal}>{value}</Text>
        <Text style={styles.metricUnit}>{unit}</Text>
      </View>
      <Text style={[styles.metricSub, { color: subColor }]} numberOfLines={1}>
        {subText}
      </Text>
    </View>
  );
}

export default function DashboardScreen() {
  const {
    backendUrl,
    vehicles,
    vehicleDetail,
    connectionStatus,
    loading,
    errorMessage,
    refreshAll,
    selectVehicle,
  } = useMotec();

  const [addOpen, setAddOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [plateNumber, setPlateNumber] = useState('');
  const [year, setYear] = useState('2024');
  const [cc, setCc] = useState('155');
  const [coolingType, setCoolingType] = useState<'liquid' | 'air'>('liquid');
  const [transmissionType, setTransmissionType] = useState<'matic' | 'manual'>('matic');
  const [initialOdo, setInitialOdo] = useState('0');
  const [odoModalOpen, setOdoModalOpen] = useState(false);
  const [quickOdoInput, setQuickOdoInput] = useState('');
  const [savingOdo, setSavingOdo] = useState(false);

  const vehicle = vehicleDetail?.vehicle;
  const telemetry = vehicleDetail?.latest_telemetry;
  const evaluation = vehicleDetail?.evaluation;
  const activeDtcs = vehicleDetail?.active_dtcs ?? [];
  const sparepartSummary = vehicleDetail?.sparepart_summary;

  async function handleQuickRecordOdo() {
    if (!vehicle) return;
    const km = parseFloat(quickOdoInput.replace(',', '.'));
    if (Number.isNaN(km) || km < 0) {
      Alert.alert('Validasi', 'Masukkan angka odometer yang valid (>= 0 km).');
      return;
    }
    setSavingOdo(true);
    try {
      const res = await MotecApi.recordOdometer(backendUrl, vehicle.id, {
        odometer_km: km,
        source: 'manual',
        force_override: true,
        notes: 'Rekam odo cepat dari Dashboard Mobile',
      });
      setOdoModalOpen(false);
      await refreshAll();
      Alert.alert(
        'Odometer Direkam',
        `Odometer sekarang ${res.current_odometer_km.toLocaleString('id-ID')} km.`
      );
    } catch (err) {
      Alert.alert('Gagal', err instanceof Error ? err.message : 'Gagal merekam odometer');
    } finally {
      setSavingOdo(false);
    }
  }

  async function handleAddVehicle() {
    if (!brand.trim() || !model.trim() || !plateNumber.trim()) {
      Alert.alert('Validasi', 'Pabrikan, model motor, dan plat nomor wajib diisi.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await MotecApi.createVehicle(backendUrl, {
        brand: brand.trim(),
        model: model.trim(),
        plate_number: plateNumber.trim(),
        year: parseInt(year, 10) || 2024,
        engine_displacement_cc: parseInt(cc, 10) || 150,
        cooling_type: coolingType,
        transmission_type: transmissionType,
        current_odometer_km: parseFloat(initialOdo) || 0,
      });

      setAddOpen(false);
      setBrand('');
      setModel('');
      setPlateNumber('');
      await refreshAll();
      if (res.id) {
        await selectVehicle(res.id);
      }
      Alert.alert('Sukses', 'Sepeda motor baru berhasil didaftarkan!');
    } catch (err) {
      Alert.alert('Gagal', err instanceof Error ? err.message : 'Gagal menyimpan motor');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={loading}
          onRefresh={refreshAll}
          tintColor={COLORS.cyanGlow}
        />
      }
    >
      {connectionStatus === 'offline' && (
        <View style={styles.offlineBanner}>
          <Text style={styles.offlineTitle}>⚠️ Tidak Terhubung ke Backend API</Text>
          <Text style={styles.offlineSub}>
            {errorMessage || `Target saat ini: ${backendUrl}`}
          </Text>
          <View style={styles.offlineActions}>
            <TouchableOpacity
              style={styles.btnPrimarySm}
              onPress={() => router.push('/settings')}
            >
              <Text style={styles.btnPrimaryText}>⚙️ Atur IP Backend</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.btnOutlineSm} onPress={refreshAll}>
              <Text style={styles.btnOutlineText}>🔄 Coba Lagi</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {vehicles.length === 0 && connectionStatus !== 'offline' ? (
        <GlassCard>
          <View style={styles.emptyBox}>
            <Text style={{ fontSize: 48, marginBottom: 12 }}>🏍️</Text>
            <Text style={styles.emptyTitle}>Belum Ada Sepeda Motor Terdaftar</Text>
            <Text style={styles.emptySub}>
              Jalankan database seeder di Backend atau daftarkan motor pertama Anda sekarang.
            </Text>
            <TouchableOpacity style={styles.btnPrimary} onPress={() => setAddOpen(true)}>
              <Text style={styles.btnPrimaryText}>➕ Daftarkan Motor Baru</Text>
            </TouchableOpacity>
          </View>
        </GlassCard>
      ) : null}

      {vehicle ? (
        <>
          {/* VEHICLE QUICK META STRIP */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.metaStrip}
            contentContainerStyle={styles.metaStripContent}
          >
            <View style={styles.metaChip}>
              <Text style={styles.metaStrong}>{vehicle.plate_number}</Text>
            </View>
            <View style={styles.metaChip}>
              <Text style={styles.metaText}>
                Kapasitas: <Text style={styles.metaStrong}>{vehicle.engine_displacement_cc} cc</Text>
              </Text>
            </View>
            <TouchableOpacity
              style={styles.metaChip}
              onPress={() => {
                setQuickOdoInput(
                  String(Math.round(telemetry?.odometer_km ?? vehicle.current_odometer_km ?? 0))
                );
                setOdoModalOpen(true);
              }}
            >
              <Text style={styles.metaText}>
                Odometer:{' '}
                <Text style={styles.metaStrong}>
                  {Math.round(
                    telemetry?.odometer_km ?? vehicle.current_odometer_km ?? 0
                  ).toLocaleString('id-ID')}{' '}
                  km
                </Text>{' '}
                <Text style={{ color: COLORS.cyanGlow }}>✏️</Text>
              </Text>
            </TouchableOpacity>
            <View style={styles.metaChip}>
              <Text style={styles.metaText}>
                IoT Unit:{' '}
                <Text style={{ color: COLORS.cyanGlow, fontWeight: '700' }}>
                  {vehicle.telematics_unit_id || '-'}
                </Text>
              </Text>
            </View>
          </ScrollView>

          {/* ACTIVE FAULT BANNER */}
          {activeDtcs.length > 0 && (
            <TouchableOpacity
              style={styles.faultBanner}
              onPress={() => router.push('/(tabs)/dtc-scanner')}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.faultTitle}>
                  ⚠️ Terdeteksi {activeDtcs.length} Kode Gangguan Teknis (DTC) Aktif!
                </Text>
                <Text style={styles.faultSub} numberOfLines={2}>
                  {activeDtcs.map((d) => `[${d.code}] ${d.title_id}`).join(' | ')}
                </Text>
              </View>
              <View style={styles.faultBtn}>
                <Text style={styles.faultBtnText}>Periksa</Text>
              </View>
            </TouchableOpacity>
          )}

          {/* SPAREPART SERVICE ALERT BANNER */}
          {sparepartSummary && (sparepartSummary.overdue_count > 0 || sparepartSummary.due_soon_count > 0) ? (
            <TouchableOpacity
              style={[
                styles.faultBanner,
                {
                  backgroundColor:
                    sparepartSummary.overdue_count > 0
                      ? 'rgba(255, 42, 85, 0.14)'
                      : 'rgba(255, 179, 0, 0.14)',
                  borderColor:
                    sparepartSummary.overdue_count > 0 ? COLORS.redCrit : COLORS.amberWarn,
                },
              ]}
              onPress={() => router.push('/maintenance')}
            >
              <View style={{ flex: 1 }}>
                <Text
                  style={[
                    styles.faultTitle,
                    {
                      color:
                        sparepartSummary.overdue_count > 0 ? COLORS.redCrit : COLORS.amberWarn,
                    },
                  ]}
                >
                  🔧 Pengingat Servis Sparepart
                </Text>
                <Text style={styles.faultSub}>
                  {sparepartSummary.overdue_count} Jatuh Tempo • {sparepartSummary.due_soon_count}{' '}
                  Segera Servis — Ketuk untuk cek KM After Service
                </Text>
              </View>
              <View
                style={[
                  styles.faultBtn,
                  {
                    backgroundColor:
                      sparepartSummary.overdue_count > 0 ? COLORS.redCrit : COLORS.amberWarn,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.faultBtnText,
                    { color: sparepartSummary.overdue_count > 0 ? COLORS.white : '#060911' },
                  ]}
                >
                  Cek
                </Text>
              </View>
            </TouchableOpacity>
          ) : null}

          {/* MAIN HEALTH SCORE CARD */}
          <GlassCard
            icon="🩺"
            title="STATUS KESEHATAN TEKNIS (MOTEC INDEX)"
            rightSlot={
              <Badge
                label={evaluation?.status_text || 'Menganalisis...'}
                variant={evaluation?.status_badge || 'info'}
              />
            }
          >
            <View style={styles.ringSection}>
              <ScoreRing score={evaluation?.total_score ?? 0} size={160} />
              <Text style={styles.ringHint}>
                Dihitung otomatis dari kalkulasi sensor telemetri ECU secara real-time
              </Text>
            </View>

            <Text style={styles.sectionSubTitle}>KONDISI SUB-SISTEM KENDARAAN:</Text>
            <SubSystemRow
              label="⚡ Kelistrikan & Baterai (Aki / Spul)"
              score={evaluation?.sub_scores?.electrical ?? 0}
            />
            <SubSystemRow
              label="⚙️ Mesin & Sistem Injeksi (RPM & TPS)"
              score={evaluation?.sub_scores?.engine ?? 0}
            />
            <SubSystemRow
              label="❄️ Sistem Pendinginan (Suhu Radiator)"
              score={evaluation?.sub_scores?.cooling ?? 0}
            />
            <SubSystemRow
              label="🛢️ Pelumasan & Tekanan Oli Mesin"
              score={evaluation?.sub_scores?.lubrication ?? 0}
            />
            <SubSystemRow
              label="🛡️ Ban & Kampas Pengereman"
              score={evaluation?.sub_scores?.safety ?? 0}
            />

            {/* QUICK ACTION BUTTONS */}
            <View style={styles.actionGrid}>
              <TouchableOpacity
                style={[styles.actionBtn, styles.actionBtnPrimary]}
                onPress={() => router.push('/(tabs)/diagnostics')}
              >
                <Text style={styles.actionBtnPrimaryText}>🩺 Cek Lengkap</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.actionBtn}
                onPress={() => router.push('/(tabs)/live-hud')}
              >
                <Text style={[styles.actionBtnText, { color: COLORS.cyanGlow }]}>⚡ Live HUD</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.actionBtn}
                onPress={() => router.push('/maintenance')}
              >
                <Text style={[styles.actionBtnText, { color: COLORS.greenOk }]}>🔧 Riwayat Servis</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.actionBtn}
                onPress={() => router.push('/simulator')}
              >
                <Text style={[styles.actionBtnText, { color: '#c084fc' }]}>🧪 Simulator ECU</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.actionBtn}
                onPress={() => router.push('/(tabs)/elm327')}
              >
                <Text style={styles.actionBtnText}>🔌 ELM327 / IOT</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.actionBtn} onPress={() => setAddOpen(true)}>
                <Text style={styles.actionBtnText}>➕ Tambah Motor</Text>
              </TouchableOpacity>
            </View>
          </GlassCard>

          {/* TELEMETRY SENSOR TILES */}
          <Text style={styles.sectionHeading}>📡 DATA TELEMETRI SENSOR TERKINI</Text>
          <View style={styles.telemetryGrid}>
            <MetricTile
              label="Putaran Mesin"
              icon="⚙️"
              value={String(telemetry?.engine_rpm ?? 0)}
              unit="RPM"
              subText="Terkoneksi ECU"
              subColor={COLORS.cyanGlow}
            />
            <MetricTile
              label="Kecepatan"
              icon="⚡"
              value={String(Math.round(telemetry?.speed_kmh ?? 0))}
              unit="km/h"
              subText="Sensor Roda / Hall"
              subColor={COLORS.textDim}
            />
            <MetricTile
              label="Tegangan Aki"
              icon="🔋"
              value={Number(telemetry?.battery_voltage_v ?? 12.6).toFixed(1)}
              unit="Volt"
              subText="Standar 12.4V - 14.5V"
              subColor={
                (telemetry?.battery_voltage_v ?? 12.6) < 11.8
                  ? COLORS.redCrit
                  : COLORS.greenOk
              }
            />
            <MetricTile
              label="Suhu Mesin / ECT"
              icon="🌡️"
              value={Number(telemetry?.engine_temp_c ?? 85).toFixed(1)}
              unit="°C"
              subText="Optimal: 75°C - 98°C"
              subColor={
                (telemetry?.engine_temp_c ?? 85) >= 105
                  ? COLORS.redCrit
                  : COLORS.textMuted
              }
            />
            <MetricTile
              label="Sisa Umur Oli"
              icon="🛢️"
              value={String(Math.round(telemetry?.oil_health_percent ?? 100))}
              unit="%"
              subText="Kualitas Pelumasan"
              subColor={COLORS.greenOk}
            />
            <MetricTile
              label="Ban Depan"
              icon="🛞"
              value={Number(telemetry?.front_tire_psi ?? 29).toFixed(1)}
              unit="PSI"
              subText="Standar: 29 PSI"
            />
            <MetricTile
              label="Ban Belakang"
              icon="🛞"
              value={Number(telemetry?.rear_tire_psi ?? 33).toFixed(1)}
              unit="PSI"
              subText="Standar: 33 PSI"
            />
            <MetricTile
              label="Bahan Bakar"
              icon="⛽"
              value={String(Math.round(telemetry?.fuel_level_percent ?? 80))}
              unit="%"
              subText="Sensor Pelampung"
              subColor={COLORS.cyanGlow}
            />
          </View>
        </>
      ) : null}

      {/* ADD VEHICLE MODAL */}
      <Modal
        visible={addOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setAddOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>🏍️ Daftarkan Sepeda Motor Baru</Text>
              <TouchableOpacity onPress={() => setAddOpen(false)}>
                <Text style={styles.modalClose}>✕</Text>
              </TouchableOpacity>
            </View>
            <ScrollView style={{ padding: 16 }}>
              <Text style={styles.inputLabel}>Pabrikan (Brand)</Text>
              <TextInput
                style={styles.input}
                placeholder="Contoh: Honda / Yamaha"
                placeholderTextColor={COLORS.textDim}
                value={brand}
                onChangeText={setBrand}
              />

              <Text style={styles.inputLabel}>Model Motor</Text>
              <TextInput
                style={styles.input}
                placeholder="Contoh: Aerox 155"
                placeholderTextColor={COLORS.textDim}
                value={model}
                onChangeText={setModel}
              />

              <Text style={styles.inputLabel}>Nomor Polisi (Plat)</Text>
              <TextInput
                style={styles.input}
                placeholder="B 1234 XYZ"
                placeholderTextColor={COLORS.textDim}
                autoCapitalize="characters"
                value={plateNumber}
                onChangeText={setPlateNumber}
              />

              <View style={styles.row2}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel}>Tahun Pembuatan</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="numeric"
                    value={year}
                    onChangeText={setYear}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel}>Kapasitas (CC)</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="numeric"
                    value={cc}
                    onChangeText={setCc}
                  />
                </View>
              </View>

              <Text style={styles.inputLabel}>Sistem Pendingin</Text>
              <View style={styles.row2}>
                <TouchableOpacity
                  style={[
                    styles.choicePill,
                    coolingType === 'liquid' && styles.choicePillActive,
                  ]}
                  onPress={() => setCoolingType('liquid')}
                >
                  <Text style={styles.choiceText}>Cairan / Radiator</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.choicePill,
                    coolingType === 'air' && styles.choicePillActive,
                  ]}
                  onPress={() => setCoolingType('air')}
                >
                  <Text style={styles.choiceText}>Udara (Air-cooled)</Text>
                </TouchableOpacity>
              </View>

              <Text style={styles.inputLabel}>Tipe Transmisi</Text>
              <View style={styles.row2}>
                <TouchableOpacity
                  style={[
                    styles.choicePill,
                    transmissionType === 'matic' && styles.choicePillActive,
                  ]}
                  onPress={() => setTransmissionType('matic')}
                >
                  <Text style={styles.choiceText}>Matic (CVT)</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.choicePill,
                    transmissionType === 'manual' && styles.choicePillActive,
                  ]}
                  onPress={() => setTransmissionType('manual')}
                >
                  <Text style={styles.choiceText}>Manual / Sport</Text>
                </TouchableOpacity>
              </View>

              <Text style={styles.inputLabel}>Odometer Awal (km)</Text>
              <TextInput
                style={styles.input}
                keyboardType="numeric"
                value={initialOdo}
                onChangeText={setInitialOdo}
                placeholder="0"
                placeholderTextColor={COLORS.textDim}
              />

              <View style={styles.modalFooter}>
                <TouchableOpacity
                  style={styles.btnOutlineSm}
                  onPress={() => setAddOpen(false)}
                >
                  <Text style={styles.btnOutlineText}>Batal</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.btnPrimarySm}
                  onPress={handleAddVehicle}
                  disabled={submitting}
                >
                  <Text style={styles.btnPrimaryText}>
                    {submitting ? 'Menyimpan...' : 'Simpan Kendaraan'}
                  </Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* QUICK RECORD ODOMETER MODAL */}
      <Modal
        visible={odoModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setOdoModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>📍 Rekam Odometer Cepat</Text>
              <TouchableOpacity onPress={() => setOdoModalOpen(false)}>
                <Text style={styles.modalClose}>✕</Text>
              </TouchableOpacity>
            </View>
            <View style={{ padding: 16 }}>
              <Text style={styles.inputLabel}>Angka Odometer di Speedometer Motor (km)</Text>
              <TextInput
                style={[styles.input, { fontWeight: '800', fontSize: 16 }]}
                keyboardType="numeric"
                value={quickOdoInput}
                onChangeText={setQuickOdoInput}
                placeholder="Masukkan angka km..."
                placeholderTextColor={COLORS.textDim}
              />
              <View style={styles.modalFooter}>
                <TouchableOpacity
                  style={styles.btnOutlineSm}
                  onPress={() => setOdoModalOpen(false)}
                >
                  <Text style={styles.btnOutlineText}>Batal</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.btnPrimarySm}
                  onPress={handleQuickRecordOdo}
                  disabled={savingOdo}
                >
                  <Text style={styles.btnPrimaryText}>
                    {savingOdo ? 'Menyimpan...' : 'Rekam Odo'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </View>
      </Modal>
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
  offlineBanner: {
    backgroundColor: COLORS.redGlow,
    borderWidth: 1,
    borderColor: COLORS.redCrit,
    borderRadius: 12,
    padding: 14,
    marginBottom: 14,
  },
  offlineTitle: {
    color: COLORS.redCrit,
    fontWeight: '800',
    fontSize: 14,
  },
  offlineSub: {
    color: COLORS.textMain,
    fontSize: 12,
    marginTop: 4,
    marginBottom: 10,
  },
  offlineActions: {
    flexDirection: 'row',
    gap: 10,
  },
  emptyBox: {
    alignItems: 'center',
    paddingVertical: 24,
  },
  emptyTitle: {
    color: COLORS.white,
    fontSize: 18,
    fontWeight: '800',
    marginBottom: 6,
    textAlign: 'center',
  },
  emptySub: {
    color: COLORS.textMuted,
    fontSize: 13,
    textAlign: 'center',
    marginBottom: 18,
  },
  metaStrip: {
    marginBottom: 14,
  },
  metaStripContent: {
    gap: 8,
  },
  metaChip: {
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  metaText: {
    color: COLORS.textMuted,
    fontSize: 12,
  },
  metaStrong: {
    color: COLORS.white,
    fontWeight: '700',
    fontSize: 12,
  },
  faultBanner: {
    backgroundColor: 'rgba(255, 42, 85, 0.16)',
    borderWidth: 1,
    borderColor: COLORS.redCrit,
    borderRadius: 12,
    padding: 14,
    marginBottom: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  faultTitle: {
    color: COLORS.redCrit,
    fontWeight: '800',
    fontSize: 13,
  },
  faultSub: {
    color: COLORS.textMain,
    fontSize: 12,
    marginTop: 4,
  },
  faultBtn: {
    backgroundColor: COLORS.redCrit,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  faultBtnText: {
    color: COLORS.white,
    fontWeight: '800',
    fontSize: 12,
  },
  ringSection: {
    alignItems: 'center',
    marginBottom: 20,
  },
  ringHint: {
    color: COLORS.textDim,
    fontSize: 11,
    marginTop: 8,
    textAlign: 'center',
  },
  sectionSubTitle: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
    marginBottom: 12,
  },
  meterItem: {
    marginBottom: 12,
  },
  meterHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 5,
  },
  meterLabel: {
    color: COLORS.textMain,
    fontSize: 12,
    fontWeight: '600',
  },
  meterVal: {
    fontSize: 12,
    fontWeight: '800',
  },
  meterTrack: {
    height: 7,
    borderRadius: 4,
    backgroundColor: 'rgba(255,255,255,0.06)',
    overflow: 'hidden',
  },
  meterFill: {
    height: '100%',
    borderRadius: 4,
  },
  actionGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderSubtle,
  },
  actionBtn: {
    width: '48.5%',
    paddingVertical: 11,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    backgroundColor: COLORS.bgSurfaceElevated,
    alignItems: 'center',
  },
  actionBtnPrimary: {
    backgroundColor: COLORS.cyanGlow,
    borderColor: COLORS.cyanGlow,
  },
  actionBtnPrimaryText: {
    color: '#060911',
    fontWeight: '800',
    fontSize: 12,
  },
  actionBtnText: {
    color: COLORS.textMain,
    fontWeight: '700',
    fontSize: 12,
  },
  sectionHeading: {
    color: COLORS.textMuted,
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.5,
    marginBottom: 12,
  },
  telemetryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  metricCard: {
    width: '48.5%',
    backgroundColor: COLORS.bgSurfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: 12,
    padding: 13,
  },
  metricHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  metricLabel: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: '600',
  },
  metricIcon: {
    fontSize: 13,
  },
  metricValWrap: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 4,
  },
  metricVal: {
    color: COLORS.white,
    fontSize: 23,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  metricUnit: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: '600',
  },
  metricSub: {
    fontSize: 10,
    fontWeight: '600',
    marginTop: 4,
  },
  btnPrimary: {
    backgroundColor: COLORS.cyanGlow,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 10,
  },
  btnPrimarySm: {
    backgroundColor: COLORS.cyanGlow,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 8,
  },
  btnPrimaryText: {
    color: '#060911',
    fontWeight: '800',
    fontSize: 12,
  },
  btnOutlineSm: {
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 8,
  },
  btnOutlineText: {
    color: COLORS.textMain,
    fontWeight: '700',
    fontSize: 12,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.8)',
    justifyContent: 'center',
    padding: 18,
  },
  modalCard: {
    backgroundColor: COLORS.bgSurface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.borderGlow,
    maxHeight: '85%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderSubtle,
  },
  modalTitle: {
    color: COLORS.white,
    fontSize: 15,
    fontWeight: '800',
  },
  modalClose: {
    color: COLORS.white,
    fontSize: 18,
    paddingHorizontal: 6,
  },
  inputLabel: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
    marginTop: 10,
  },
  input: {
    backgroundColor: COLORS.bgSurfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: 10,
    color: COLORS.white,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  row2: {
    flexDirection: 'row',
    gap: 10,
  },
  choicePill: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    backgroundColor: COLORS.bgSurfaceElevated,
    alignItems: 'center',
  },
  choicePillActive: {
    borderColor: COLORS.cyanGlow,
    backgroundColor: COLORS.cyanDim,
  },
  choiceText: {
    color: COLORS.white,
    fontSize: 12,
    fontWeight: '700',
  },
  modalFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 20,
    marginBottom: 8,
  },
});
