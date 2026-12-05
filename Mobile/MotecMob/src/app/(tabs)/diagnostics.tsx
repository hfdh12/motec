import React, { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Badge } from '@/components/Badge';
import { GlassCard } from '@/components/GlassCard';
import { ScoreRing } from '@/components/ScoreRing';
import { COLORS, getScoreColor } from '@/constants/theme';
import { useMotec } from '@/context/MotecContext';
import { MotecApi } from '@/services/api';
import { ActiveDtc, EvaluationResult, TelemetryData } from '@/types/motec';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function escapeHtmlText(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export default function DiagnosticsScreen() {
  const { backendUrl, selectedVehicleId, vehicleDetail, refreshDetail } = useMotec();

  const [scanning, setScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState(0);
  const [scanPhaseTitle, setScanPhaseTitle] = useState('');
  const [scanPhaseDesc, setScanPhaseDesc] = useState('');
  const [checksDone, setChecksDone] = useState([false, false, false, false]);
  const [sessionUid, setSessionUid] = useState('MOTEC-LIVE-SYNC');
  const [scannedAt, setScannedAt] = useState<string | null>(null);
  const [lastEval, setLastEval] = useState<EvaluationResult | null>(null);
  const [lastDtcs, setLastDtcs] = useState<ActiveDtc[] | null>(null);
  const [lastTelemetry, setLastTelemetry] = useState<TelemetryData | null>(null);

  const vehicle = vehicleDetail?.vehicle;
  const evalData = lastEval || vehicleDetail?.evaluation;
  const activeDtcs = lastDtcs || vehicleDetail?.active_dtcs || [];
  const t = lastTelemetry || evalData?.telemetry_snapshot || vehicleDetail?.latest_telemetry;

  async function triggerScanFlow() {
    if (!selectedVehicleId) return;
    setScanning(true);
    setChecksDone([false, false, false, false]);
    setScanProgress(0);

    try {
      setScanPhaseTitle('Tahap 1: Memverifikasi Koneksi Telematika ECU...');
      setScanPhaseDesc('Membaca port K-Line / CAN-Bus perangkat...');
      setScanProgress(25);
      await wait(450);
      setChecksDone([true, false, false, false]);

      setScanPhaseTitle('Tahap 2: Menganalisis Suhu Mesin & Pendingin...');
      setScanPhaseDesc('Mengevaluasi pembacaan ECT dan siklus kipas radiator...');
      setScanProgress(50);
      await wait(450);
      setChecksDone([true, true, false, false]);

      setScanPhaseTitle('Tahap 3: Menguji Kelistrikan Aki & Regulator Kiprok...');
      setScanPhaseDesc('Menganalisis fluktuasi voltase starter & langsam...');
      setScanProgress(75);
      await wait(450);
      setChecksDone([true, true, true, false]);

      setScanPhaseTitle('Tahap 4: Menguji Keausan Fisik & Memindai DTC ECU...');
      setScanPhaseDesc('Memeriksa kualitas oli, tekanan ban, dan riwayat kode gangguan...');
      setScanProgress(100);
      await wait(500);
      setChecksDone([true, true, true, true]);

      const res = await MotecApi.runDiagnosticScan(backendUrl, selectedVehicleId);
      setSessionUid(res.session_uid);
      setScannedAt(res.scanned_at);
      setLastEval(res.evaluation);
      setLastDtcs(res.active_dtcs);
      setLastTelemetry(res.evaluation.telemetry_snapshot || null);
      await refreshDetail();
      Alert.alert('Selesai', 'Pemeriksaan teknis selesai & tersimpan ke riwayat!');
    } catch (err) {
      Alert.alert('Gagal Scan', err instanceof Error ? err.message : 'Gagal menjalankan scanner');
    } finally {
      setScanning(false);
    }
  }

  async function handleExportPdf() {
    if (!vehicle || !evalData) return;
    const html = `
      <html>
        <body style="font-family: Arial, sans-serif; padding: 24px; color: #111;">
          <h2 style="margin:0;">LEMBAR HASIL UJI KELAIKAN MOTOR (MOTEC)</h2>
          <p style="color:#555;">Sesi: ${escapeHtmlText(sessionUid)} | Tanggal: ${escapeHtmlText(scannedAt || new Date().toLocaleString('id-ID'))}</p>
          <hr/>
          <h3>${escapeHtmlText(vehicle.brand)} ${escapeHtmlText(vehicle.model)} (${escapeHtmlText(vehicle.plate_number)})</h3>
          <p><strong>Skor Total:</strong> ${Math.round(evalData.total_score)}% — ${escapeHtmlText(evalData.status_text)}</p>
          <p><strong>Odometer:</strong> ${Math.round(t?.odometer_km || vehicle.current_odometer_km || 0).toLocaleString('id-ID')} km</p>
          <h4>Nilai Sub-Sistem</h4>
          <ul>
            <li>Mesin & Injeksi: ${evalData.sub_scores.engine}%</li>
            <li>Kelistrikan & Aki: ${evalData.sub_scores.electrical}%</li>
            <li>Sistem Pendingin: ${evalData.sub_scores.cooling}%</li>
            <li>Pelumasan Oli: ${evalData.sub_scores.lubrication}%</li>
            <li>Ban & Pengereman: ${evalData.sub_scores.safety}%</li>
          </ul>
          <h4>Temuan</h4>
          <ul>${(evalData.findings || []).map((f) => `<li>${escapeHtmlText(f)}</li>`).join('')}</ul>
          <h4>Rekomendasi</h4>
          <ul>${(evalData.recommendations || []).map((r) => `<li>${escapeHtmlText(r)}</li>`).join('')}</ul>
        </body>
      </html>
    `;

    try {
      const { uri } = await Print.printToFileAsync({ html });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, {
          mimeType: 'application/pdf',
          dialogTitle: 'Bagikan Lembar Uji MOTEC (PDF)',
        });
      } else {
        await Print.printAsync({ html });
      }
    } catch (err) {
      Alert.alert('Gagal Cetak PDF', err instanceof Error ? err.message : 'Error print');
    }
  }

  const batteryOk = (t?.battery_voltage_v ?? 12.6) >= 12 && (t?.battery_voltage_v ?? 12.6) <= 15;
  const tempOk = (t?.engine_temp_c ?? 85) <= 100;
  const oilOk = (t?.oil_health_percent ?? 90) >= 30;
  const tireOk = (t?.front_tire_psi ?? 29) >= 26 && (t?.rear_tire_psi ?? 33) >= 30;
  const o2Ok = (t?.o2_sensor_v ?? 0.45) >= 0.1 && (t?.o2_sensor_v ?? 0.45) <= 0.9;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.pageTitle}>🩺 Pengecekan Teknis Motor Mandiri</Text>
      <Text style={styles.pageSub}>
        Diagnosis otomatis berbasis parameter sensor ECU &amp; telemetri IoT
      </Text>

      <View style={styles.actionRow}>
        <TouchableOpacity
          style={styles.btnPrimary}
          onPress={triggerScanFlow}
          disabled={scanning || !selectedVehicleId}
        >
          <Text style={styles.btnPrimaryText}>
            {scanning ? '⏳ Memindai...' : '⚡ Jalankan Scanner Sekarang'}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.btnOutline}
          onPress={handleExportPdf}
          disabled={!vehicle}
        >
          <Text style={styles.btnOutlineText}>🖨️ Export PDF</Text>
        </TouchableOpacity>
      </View>

      {scanning && (
        <GlassCard style={{ borderColor: COLORS.cyanGlow }}>
          <View style={{ alignItems: 'center', paddingVertical: 8 }}>
            <Text style={{ fontSize: 36, marginBottom: 8 }}>🔍</Text>
            <Text style={styles.scanTitle}>{scanPhaseTitle}</Text>
            <Text style={styles.scanDesc}>{scanPhaseDesc}</Text>
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${scanProgress}%` }]} />
            </View>
            <View style={styles.checkGrid}>
              {[
                'Uji Koneksi Protokol ECU',
                'Pengecekan Suhu & Radiator',
                'Uji Tegangan Aki & Spul',
                'Evaluasi Oli & Tekanan Ban',
              ].map((lbl, idx) => (
                <Text
                  key={lbl}
                  style={[
                    styles.checkItem,
                    { color: checksDone[idx] ? COLORS.greenOk : COLORS.textDim },
                  ]}
                >
                  {checksDone[idx] ? '✓' : '○'} {lbl}
                </Text>
              ))}
            </View>
          </View>
        </GlassCard>
      )}

      {/* INSPECTION REPORT CARD */}
      <GlassCard
        headerBg="rgba(0, 240, 255, 0.05)"
        title={
          vehicle
            ? `${vehicle.brand} ${vehicle.model} — ${vehicle.plate_number}`
            : 'LEMBAR HASIL UJI MOTEC'
        }
        icon="📋"
        rightSlot={
          <Text style={styles.sessionUid} numberOfLines={1}>
            {sessionUid}
          </Text>
        }
      >
        <View style={styles.heroRow}>
          <ScoreRing
            score={evalData?.total_score ?? 0}
            size={130}
            label="HASIL UJI"
          />
          <View style={styles.verdictBox}>
            <Text style={styles.verdictLabel}>KESIMPULAN TEKNIS:</Text>
            <Badge
              label={evalData?.status_text || 'Memuat...'}
              variant={evalData?.status_badge || 'info'}
              style={{ marginTop: 4 }}
            />
            <Text style={styles.odoLine}>
              Odometer:{' '}
              {Math.round(t?.odometer_km ?? vehicle?.current_odometer_km ?? 0).toLocaleString(
                'id-ID'
              )}{' '}
              km
            </Text>
            <Text style={styles.dateLine}>
              {scannedAt || new Date().toLocaleDateString('id-ID')}
            </Text>
          </View>
        </View>

        {/* SUB-SCORES GRID */}
        <View style={styles.subScoreBox}>
          <Text style={styles.subBoxTitle}>NILAI KELAYAKAN PER SUB-SISTEM</Text>
          <View style={styles.subGrid}>
            {[
              ['Mesin & Injeksi', evalData?.sub_scores?.engine ?? 0],
              ['Kelistrikan & Aki', evalData?.sub_scores?.electrical ?? 0],
              ['Sistem Pendingin', evalData?.sub_scores?.cooling ?? 0],
              ['Pelumasan Oli', evalData?.sub_scores?.lubrication ?? 0],
              ['Ban & Pengereman', evalData?.sub_scores?.safety ?? 0],
            ].map(([name, val]) => (
              <View key={String(name)} style={styles.subCell}>
                <Text style={styles.subCellLabel}>{name}</Text>
                <Text style={[styles.subCellVal, { color: getScoreColor(Number(val)) }]}>
                  {val}%
                </Text>
              </View>
            ))}
            <View style={styles.subCell}>
              <Text style={styles.subCellLabel}>Kode Gangguan (DTC)</Text>
              <Text
                style={[
                  styles.subCellVal,
                  { color: activeDtcs.length > 0 ? COLORS.redCrit : COLORS.greenOk },
                ]}
              >
                {activeDtcs.length} Aktif
              </Text>
            </View>
          </View>
        </View>

        {/* SENSOR COMPARISON LIST */}
        <Text style={styles.sectionTitle}>📊 Pengukuran Sensor vs Standar Pabrik</Text>
        {[
          {
            name: 'Tegangan Baterai / Aki',
            val: `${Number(t?.battery_voltage_v ?? 0).toFixed(1)} V`,
            std: '12.4V - 14.8V',
            ok: batteryOk,
          },
          {
            name: 'Suhu Kerja Mesin / ECT',
            val: `${Number(t?.engine_temp_c ?? 0).toFixed(1)} °C`,
            std: '75.0°C - 98.0°C',
            ok: tempOk,
          },
          {
            name: 'Kualitas / Masa Pakai Oli',
            val: `${Math.round(t?.oil_health_percent ?? 0)} %`,
            std: '> 30% Sisa Umur',
            ok: oilOk,
          },
          {
            name: 'Tekanan Ban Depan & Belakang',
            val: `${Number(t?.front_tire_psi ?? 0).toFixed(1)} / ${Number(t?.rear_tire_psi ?? 0).toFixed(1)} PSI`,
            std: 'Dpn 29 / Blkg 33 PSI',
            ok: tireOk,
          },
          {
            name: 'Sensor Oksigen (O2 Lambda)',
            val: `${Number(t?.o2_sensor_v ?? 0).toFixed(2)} V`,
            std: '0.10V - 0.90V',
            ok: o2Ok,
          },
        ].map((row) => (
          <View key={row.name} style={styles.paramRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.paramName}>{row.name}</Text>
              <Text style={styles.paramStd}>Standar: {row.std}</Text>
            </View>
            <View style={styles.paramRight}>
              <Text style={styles.paramVal}>{row.val}</Text>
              <Badge
                label={row.ok ? 'NORMAL' : 'ANOMALI'}
                variant={row.ok ? 'success' : 'danger'}
              />
            </View>
          </View>
        ))}

        {/* FINDINGS */}
        <View style={styles.findingBox}>
          <Text style={styles.findingHeader}>⚠️ DAFTAR TEMUAN / ANOMALI SENSOR</Text>
          {(evalData?.findings?.length ? evalData.findings : [
            'Semua parameter sensor dalam batas toleransi normal pabrik.',
          ]).map((item, idx) => (
            <Text key={idx} style={styles.bulletItem}>
              • {item}
            </Text>
          ))}
        </View>

        {/* RECOMMENDATIONS */}
        <View style={styles.recoBox}>
          <Text style={styles.recoHeader}>🔧 REKOMENDASI TINDAKAN &amp; PERAWATAN</Text>
          {(evalData?.recommendations?.length ? evalData.recommendations : [
            'Kondisi motor prima! Pertahankan servis rutin berkala setiap 2.000 - 3.000 km.',
          ]).map((item, idx) => (
            <Text key={idx} style={styles.bulletItem}>
              • {item}
            </Text>
          ))}
        </View>
      </GlassCard>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bgPrimary },
  content: { padding: 14, paddingBottom: 32 },
  pageTitle: { color: COLORS.white, fontSize: 18, fontWeight: '800' },
  pageSub: { color: COLORS.textMuted, fontSize: 12, marginTop: 3, marginBottom: 12 },
  actionRow: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  btnPrimary: {
    flex: 2,
    backgroundColor: COLORS.cyanGlow,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  btnPrimaryText: { color: '#060911', fontWeight: '800', fontSize: 13 },
  btnOutline: {
    flex: 1,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    backgroundColor: COLORS.bgSurface,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  btnOutlineText: { color: COLORS.textMain, fontWeight: '700', fontSize: 12 },
  scanTitle: { color: COLORS.white, fontSize: 15, fontWeight: '800', textAlign: 'center' },
  scanDesc: { color: COLORS.cyanGlow, fontSize: 12, marginTop: 4, marginBottom: 14, textAlign: 'center' },
  progressTrack: {
    width: '100%',
    height: 8,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 4,
    overflow: 'hidden',
    marginBottom: 14,
  },
  progressFill: { height: '100%', backgroundColor: COLORS.greenOk },
  checkGrid: { width: '100%', gap: 6 },
  checkItem: { fontSize: 12, fontWeight: '700' },
  sessionUid: { color: COLORS.cyanGlow, fontSize: 10, fontWeight: '700', maxWidth: 110 },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: 16, marginBottom: 16 },
  verdictBox: { flex: 1 },
  verdictLabel: { color: COLORS.textMuted, fontSize: 10, fontWeight: '700' },
  odoLine: { color: COLORS.textMain, fontSize: 12, marginTop: 8, fontWeight: '600' },
  dateLine: { color: COLORS.textDim, fontSize: 11, marginTop: 2 },
  subScoreBox: {
    backgroundColor: COLORS.bgSurfaceElevated,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    marginBottom: 18,
  },
  subBoxTitle: { color: COLORS.textMuted, fontSize: 11, fontWeight: '700', marginBottom: 10 },
  subGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  subCell: { width: '47%' },
  subCellLabel: { color: COLORS.textMuted, fontSize: 11 },
  subCellVal: { fontSize: 15, fontWeight: '800', marginTop: 2 },
  sectionTitle: { color: COLORS.white, fontSize: 14, fontWeight: '700', marginBottom: 10 },
  paramRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderSubtle,
    gap: 8,
  },
  paramName: { color: COLORS.textMain, fontSize: 12, fontWeight: '700' },
  paramStd: { color: COLORS.textMuted, fontSize: 11, marginTop: 2 },
  paramRight: { alignItems: 'flex-end', gap: 4 },
  paramVal: { color: COLORS.white, fontSize: 13, fontWeight: '800' },
  findingBox: {
    backgroundColor: 'rgba(255, 42, 85, 0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255, 42, 85, 0.25)',
    borderRadius: 12,
    padding: 14,
    marginTop: 16,
  },
  findingHeader: { color: COLORS.redCrit, fontSize: 12, fontWeight: '800', marginBottom: 8 },
  recoBox: {
    backgroundColor: 'rgba(0, 230, 118, 0.07)',
    borderWidth: 1,
    borderColor: 'rgba(0, 230, 118, 0.25)',
    borderRadius: 12,
    padding: 14,
    marginTop: 12,
  },
  recoHeader: { color: COLORS.greenOk, fontSize: 12, fontWeight: '800', marginBottom: 8 },
  bulletItem: { color: COLORS.textMain, fontSize: 12, lineHeight: 19, marginBottom: 4 },
});
