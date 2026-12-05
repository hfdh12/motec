import React, { useEffect, useState } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { Badge } from '@/components/Badge';
import { GlassCard } from '@/components/GlassCard';
import { COLORS } from '@/constants/theme';
import { useMotec } from '@/context/MotecContext';
import { MotecApi } from '@/services/api';
import { DtcLibraryItem } from '@/types/motec';

const QUICK_INJECT_CODES = [
  { code: 'P0115', label: '+ Suhu ECT (P0115)' },
  { code: 'P0562', label: '+ Aki Drop (P0562)' },
  { code: 'P0120', label: '+ Sensor Gas (P0120)' },
  { code: 'P0130', label: '+ Sensor O2 (P0130)' },
];

export default function DtcScannerScreen() {
  const { backendUrl, selectedVehicleId, vehicleDetail, refreshDetail } = useMotec();
  const [library, setLibrary] = useState<DtcLibraryItem[]>([]);
  const [busy, setBusy] = useState(false);

  const vehicle = vehicleDetail?.vehicle;
  const activeDtcs = vehicleDetail?.active_dtcs || [];

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const items = await MotecApi.getDtcLibrary(backendUrl);
        if (!cancelled) setLibrary(items);
      } catch {
        // Handled gracefully if offline
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [backendUrl]);

  async function handleInjectDtc(code: string) {
    if (!selectedVehicleId || busy) return;
    setBusy(true);
    try {
      await MotecApi.injectDtc(backendUrl, selectedVehicleId, code);
      await refreshDetail();
      Alert.alert('Simulasi DTC', `Berhasil menyimulasikan kerusakan [${code}].`);
    } catch (err) {
      Alert.alert('Gagal', err instanceof Error ? err.message : 'Gagal injeksi DTC');
    } finally {
      setBusy(false);
    }
  }

  function handleClearFaults() {
    if (!selectedVehicleId || busy) return;
    Alert.alert(
      'Reset Memori ECU',
      'Yakin ingin mereset memori ECU dan membersihkan semua kode kerusakan?',
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Hapus DTC',
          style: 'destructive',
          onPress: async () => {
            setBusy(true);
            try {
              await MotecApi.clearDtc(backendUrl, selectedVehicleId);
              await refreshDetail();
              Alert.alert('Sukses', 'Semua kode DTC berhasil dibersihkan (ECU Reset OK)!');
            } catch (err) {
              Alert.alert('Gagal', err instanceof Error ? err.message : 'Gagal clear DTC');
            } finally {
              setBusy(false);
            }
          },
        },
      ]
    );
  }

  const hasFaults = activeDtcs.length > 0;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.pageTitle}>⚠️ SCANNER KODE GANGGUAN ECU (DTC)</Text>
      <Text style={styles.pageSub}>
        {vehicle ? `${vehicle.brand} ${vehicle.model} — ${vehicle.plate_number}` : 'Memuat...'}
      </Text>

      <View style={styles.topActions}>
        <TouchableOpacity
          style={styles.btnOutline}
          onPress={() => router.push('/(tabs)/elm327')}
        >
          <Text style={styles.btnOutlineText}>🔌 Scan via ELM327</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.btnDanger}
          onPress={handleClearFaults}
          disabled={busy || !selectedVehicleId}
        >
          <Text style={styles.btnDangerText}>🧹 Hapus DTC (Reset ECU)</Text>
        </TouchableOpacity>
      </View>

      {/* MIL STATUS BANNER */}
      <GlassCard>
        <View style={styles.milRow}>
          <View
            style={[
              styles.milCircle,
              {
                borderColor: hasFaults ? COLORS.redCrit : COLORS.greenOk,
                backgroundColor: hasFaults
                  ? 'rgba(255, 42, 85, 0.15)'
                  : 'rgba(0, 230, 118, 0.15)',
              },
            ]}
          >
            <Text style={{ fontSize: 28 }}>🏍️</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.milCaption}>STATUS INDIKATOR MIL (CHECK ENGINE)</Text>
            <Text
              style={[
                styles.milTitle,
                { color: hasFaults ? COLORS.redCrit : COLORS.greenOk },
              ]}
            >
              {hasFaults
                ? `Peringatan: ${activeDtcs.length} Kerusakan Terdeteksi!`
                : 'Sistem Injeksi Normal (MIL Mati)'}
            </Text>
            <Text style={styles.milSub}>
              {hasFaults
                ? 'Lampu Check Engine motor berkedip/menyala. Segera lakukan penanganan.'
                : 'Semua sensor motor beroperasi dalam parameter pabrik yang aman.'}
            </Text>
          </View>
        </View>

        <View style={styles.injectBox}>
          <Text style={styles.injectTitle}>🧪 UJI COBA INJEKSI GANGGUAN SENSOR (SIMULASI)</Text>
          <View style={styles.injectGrid}>
            {QUICK_INJECT_CODES.map((item) => (
              <TouchableOpacity
                key={item.code}
                style={styles.injectBtn}
                onPress={() => handleInjectDtc(item.code)}
                disabled={busy}
              >
                <Text style={styles.injectBtnText}>{item.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </GlassCard>

      {/* ACTIVE DTCS */}
      <Text style={styles.sectionTitle}>
        🚨 KODE KERUSAKAN AKTIF SAAT INI ({activeDtcs.length})
      </Text>

      {!hasFaults ? (
        <View style={styles.cleanCard}>
          <Text style={{ fontSize: 30, marginBottom: 6 }}>✅</Text>
          <Text style={styles.cleanTitle}>Tidak Ditemukan Kode Gangguan Aktif</Text>
          <Text style={styles.cleanSub}>
            Sistem ECU motor Anda dalam kondisi prima tanpa error code.
          </Text>
        </View>
      ) : (
        activeDtcs.map((d) => (
          <View
            key={d.id}
            style={[
              styles.dtcCard,
              {
                borderLeftColor:
                  d.severity === 'critical' ? COLORS.redCrit : COLORS.amberWarn,
              },
            ]}
          >
            <View style={styles.dtcHead}>
              <View style={styles.dtcCodeRow}>
                <Text style={styles.dtcCode}>{d.code}</Text>
                <Badge
                  label={d.severity}
                  variant={d.severity === 'critical' ? 'danger' : 'warning'}
                />
              </View>
              <Text style={styles.dtcCategory}>{d.category || 'ECU System'}</Text>
            </View>
            <Text style={styles.dtcTitle}>{d.title_id}</Text>
            <Text style={styles.dtcDesc}>{d.description_id || '-'}</Text>
            <View style={styles.recoPanel}>
              <Text style={styles.recoLabel}>LANGKAH SOLUSI / REKOMENDASI MEKANIK:</Text>
              <Text style={styles.recoText}>
                {d.recommendation_id || 'Bawa motor ke bengkel untuk pengecekan multimeter.'}
              </Text>
            </View>
          </View>
        ))
      )}

      {/* REFERENCE LIBRARY */}
      <GlassCard icon="📚" title="KAMUS MASTER KODE DIAGNOSIS (OBD2 / MOTOR)">
        {library.length === 0 ? (
          <Text style={styles.emptyLib}>Memuat kamus kode DTC...</Text>
        ) : (
          library.map((item) => (
            <View key={item.id} style={styles.libRow}>
              <View style={styles.libTop}>
                <Text style={styles.libCode}>{item.code}</Text>
                <Text style={styles.libCat}>{item.category}</Text>
                <Badge
                  label={item.severity}
                  variant={
                    item.severity === 'critical'
                      ? 'danger'
                      : item.severity === 'warning'
                      ? 'warning'
                      : 'info'
                  }
                />
              </View>
              <Text style={styles.libTitle}>{item.title_id}</Text>
              <Text style={styles.libDesc}>{item.description_id}</Text>
              <Text style={styles.libReco}>
                <Text style={{ fontWeight: '800' }}>Solusi: </Text>
                {item.recommendation_id}
              </Text>
            </View>
          ))
        )}
      </GlassCard>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bgPrimary },
  content: { padding: 14, paddingBottom: 32 },
  pageTitle: { color: COLORS.white, fontSize: 17, fontWeight: '800' },
  pageSub: { color: COLORS.textMuted, fontSize: 12, marginTop: 3, marginBottom: 12 },
  topActions: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  btnOutline: {
    flex: 1,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    backgroundColor: COLORS.bgSurface,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
  },
  btnOutlineText: { color: COLORS.textMain, fontSize: 12, fontWeight: '700' },
  btnDanger: {
    flex: 1,
    backgroundColor: COLORS.redCrit,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
  },
  btnDangerText: { color: COLORS.white, fontSize: 12, fontWeight: '800' },
  milRow: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 14 },
  milCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  milCaption: { color: COLORS.textMuted, fontSize: 10, fontWeight: '800', letterSpacing: 0.8 },
  milTitle: { fontSize: 15, fontWeight: '800', marginVertical: 2 },
  milSub: { color: COLORS.textMuted, fontSize: 12 },
  injectBox: {
    backgroundColor: COLORS.bgSurfaceElevated,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
  },
  injectTitle: { color: COLORS.textMuted, fontSize: 11, fontWeight: '700', marginBottom: 8 },
  injectGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  injectBtn: {
    width: '48.5%',
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 10,
    backgroundColor: COLORS.bgSurface,
    alignItems: 'center',
  },
  injectBtnText: { color: COLORS.textMain, fontSize: 11, fontWeight: '700' },
  sectionTitle: { color: COLORS.white, fontSize: 14, fontWeight: '800', marginBottom: 10 },
  cleanCard: {
    backgroundColor: 'rgba(0, 230, 118, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(0, 230, 118, 0.25)',
    borderRadius: 12,
    padding: 22,
    alignItems: 'center',
    marginBottom: 18,
  },
  cleanTitle: { color: COLORS.greenOk, fontSize: 14, fontWeight: '800' },
  cleanSub: { color: COLORS.textMuted, fontSize: 12, textAlign: 'center', marginTop: 4 },
  dtcCard: {
    backgroundColor: COLORS.bgSurface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderLeftWidth: 4,
    padding: 14,
    marginBottom: 12,
  },
  dtcHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  dtcCodeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dtcCode: { color: COLORS.white, fontSize: 18, fontWeight: '800' },
  dtcCategory: { color: COLORS.textMuted, fontSize: 11 },
  dtcTitle: { color: COLORS.white, fontSize: 14, fontWeight: '700', marginTop: 6 },
  dtcDesc: { color: COLORS.textMuted, fontSize: 12, marginTop: 4, lineHeight: 18 },
  recoPanel: {
    marginTop: 10,
    backgroundColor: 'rgba(0,0,0,0.25)',
    borderRadius: 8,
    padding: 10,
  },
  recoLabel: { color: COLORS.cyanGlow, fontSize: 10, fontWeight: '800', marginBottom: 3 },
  recoText: { color: COLORS.textMain, fontSize: 12, lineHeight: 18 },
  emptyLib: { color: COLORS.textDim, textAlign: 'center', paddingVertical: 14 },
  libRow: {
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderSubtle,
  },
  libTop: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  libCode: { color: COLORS.white, fontSize: 14, fontWeight: '800' },
  libCat: { color: COLORS.textMuted, fontSize: 11, flex: 1 },
  libTitle: { color: COLORS.textMain, fontSize: 13, fontWeight: '700' },
  libDesc: { color: COLORS.textMuted, fontSize: 12, marginTop: 2 },
  libReco: { color: COLORS.cyanGlow, fontSize: 12, marginTop: 4 },
});
