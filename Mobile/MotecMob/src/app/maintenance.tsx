import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { GlassCard } from '@/components/GlassCard';
import { COLORS, formatIDR } from '@/constants/theme';
import { useMotec } from '@/context/MotecContext';
import { MotecApi } from '@/services/api';
import { MaintenanceRecord } from '@/types/motec';

function formatDateDisplay(dateStr: string): string {
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export default function MaintenanceScreen() {
  const { backendUrl, selectedVehicleId, vehicleDetail } = useMotec();
  const vehicle = vehicleDetail?.vehicle;

  const [records, setRecords] = useState<MaintenanceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [serviceType, setServiceType] = useState('');
  const [serviceDate, setServiceDate] = useState(new Date().toISOString().split('T')[0]);
  const [odometerKm, setOdometerKm] = useState(
    String(vehicle?.current_odometer_km ?? 0)
  );
  const [workshopName, setWorkshopName] = useState('');
  const [costIdr, setCostIdr] = useState('');
  const [notes, setNotes] = useState('');

  const loadRecords = useCallback(async () => {
    if (!selectedVehicleId) return;
    setLoading(true);
    try {
      const list = await MotecApi.getMaintenanceRecords(backendUrl, selectedVehicleId);
      setRecords(list);
    } catch (err) {
      Alert.alert('Gagal', err instanceof Error ? err.message : 'Gagal memuat riwayat servis');
    } finally {
      setLoading(false);
    }
  }, [backendUrl, selectedVehicleId]);

  useEffect(() => {
    if (!selectedVehicleId) return;
    let cancelled = false;
    (async () => {
      try {
        const list = await MotecApi.getMaintenanceRecords(backendUrl, selectedVehicleId);
        if (!cancelled) setRecords(list);
      } catch (err) {
        if (!cancelled) {
          Alert.alert('Gagal', err instanceof Error ? err.message : 'Gagal memuat riwayat servis');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [backendUrl, selectedVehicleId]);

  function openAddModal() {
    setOdometerKm(String(vehicle?.current_odometer_km ?? 0));
    setModalOpen(true);
  }

  async function handleSave() {
    if (!selectedVehicleId || !serviceType.trim()) {
      Alert.alert('Validasi', 'Jenis pekerjaan servis wajib diisi.');
      return;
    }

    setSaving(true);
    try {
      await MotecApi.createMaintenanceRecord(backendUrl, selectedVehicleId, {
        service_type: serviceType.trim(),
        service_date: serviceDate.trim() || new Date().toISOString().split('T')[0],
        odometer_km: parseFloat(odometerKm) || 0,
        workshop_name: workshopName.trim() || null,
        cost_idr: parseInt(costIdr, 10) || 0,
        notes: notes.trim() || null,
      });

      setModalOpen(false);
      setServiceType('');
      setWorkshopName('');
      setCostIdr('');
      setNotes('');
      await loadRecords();
      Alert.alert('Sukses', 'Riwayat servis berhasil dicatat!');
    } catch (err) {
      Alert.alert('Gagal', err instanceof Error ? err.message : 'Gagal menyimpan servis');
    } finally {
      setSaving(false);
    }
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>
            {vehicle ? `${vehicle.brand} ${vehicle.model}` : 'Sepeda Motor'}
          </Text>
          <Text style={styles.sub}>{vehicle?.plate_number || '-'}</Text>
        </View>
        <TouchableOpacity style={styles.btnPrimary} onPress={openAddModal}>
          <Text style={styles.btnPrimaryText}>➕ Catat Servis</Text>
        </TouchableOpacity>
      </View>

      <GlassCard icon="📋" title="LOG PERAWATAN BENGKEL & SPAREPART">
        {loading ? (
          <Text style={styles.emptyText}>Memuat riwayat servis...</Text>
        ) : records.length === 0 ? (
          <Text style={styles.emptyText}>
            Belum ada riwayat servis tercatat untuk sepeda motor ini.
          </Text>
        ) : (
          records.map((r) => (
            <View key={r.id} style={styles.recordCard}>
              <View style={styles.recordTop}>
                <Text style={styles.recordDate}>{formatDateDisplay(r.service_date)}</Text>
                <Text style={styles.recordCost}>{formatIDR(r.cost_idr)}</Text>
              </View>
              <Text style={styles.recordType}>{r.service_type}</Text>
              <Text style={styles.recordMeta}>
                Odometer: {Math.round(r.odometer_km || 0).toLocaleString('id-ID')} km • Bengkel:{' '}
                {r.workshop_name || '-'}
              </Text>
              {r.notes ? <Text style={styles.recordNotes}>{r.notes}</Text> : null}
            </View>
          ))
        )}
      </GlassCard>

      <Modal
        visible={modalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>🔧 Tambah Catatan Servis Berkala</Text>
              <TouchableOpacity onPress={() => setModalOpen(false)}>
                <Text style={{ color: COLORS.white, fontSize: 18 }}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={{ padding: 16 }}>
              <Text style={styles.label}>Jenis Pekerjaan Servis</Text>
              <TextInput
                style={styles.input}
                placeholder="Contoh: Ganti Oli Mesin & Filter Oli"
                placeholderTextColor={COLORS.textDim}
                value={serviceType}
                onChangeText={setServiceType}
              />

              <View style={styles.row2}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>Tanggal (YYYY-MM-DD)</Text>
                  <TextInput
                    style={styles.input}
                    value={serviceDate}
                    onChangeText={setServiceDate}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>Odometer (km)</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="numeric"
                    value={odometerKm}
                    onChangeText={setOdometerKm}
                  />
                </View>
              </View>

              <View style={styles.row2}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>Nama Bengkel</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="AHASS / Bengkel Resmi"
                    placeholderTextColor={COLORS.textDim}
                    value={workshopName}
                    onChangeText={setWorkshopName}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>Total Biaya (Rp)</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="numeric"
                    placeholder="150000"
                    placeholderTextColor={COLORS.textDim}
                    value={costIdr}
                    onChangeText={setCostIdr}
                  />
                </View>
              </View>

              <Text style={styles.label}>Catatan Tambahan</Text>
              <TextInput
                style={[styles.input, { minHeight: 75, textAlignVertical: 'top' }]}
                multiline
                placeholder="Part yang diganti, saran mekanik..."
                placeholderTextColor={COLORS.textDim}
                value={notes}
                onChangeText={setNotes}
              />

              <View style={styles.modalFooter}>
                <TouchableOpacity
                  style={styles.btnOutline}
                  onPress={() => setModalOpen(false)}
                >
                  <Text style={styles.btnOutlineText}>Batal</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.btnPrimary}
                  onPress={handleSave}
                  disabled={saving}
                >
                  <Text style={styles.btnPrimaryText}>
                    {saving ? 'Menyimpan...' : 'Simpan Catatan'}
                  </Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bgPrimary },
  content: { padding: 14, paddingBottom: 32 },
  headerRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 14, gap: 10 },
  title: { color: COLORS.white, fontSize: 16, fontWeight: '800' },
  sub: { color: COLORS.textMuted, fontSize: 12, marginTop: 2 },
  btnPrimary: {
    backgroundColor: COLORS.cyanGlow,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  btnPrimaryText: { color: '#060911', fontSize: 12, fontWeight: '800' },
  emptyText: { color: COLORS.textDim, textAlign: 'center', paddingVertical: 20, fontSize: 13 },
  recordCard: {
    backgroundColor: COLORS.bgSurfaceElevated,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: 13,
    marginBottom: 10,
  },
  recordTop: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  recordDate: { color: COLORS.white, fontSize: 12, fontWeight: '700' },
  recordCost: { color: COLORS.greenOk, fontSize: 13, fontWeight: '800' },
  recordType: { color: COLORS.cyanGlow, fontSize: 14, fontWeight: '800', marginBottom: 4 },
  recordMeta: { color: COLORS.textMuted, fontSize: 12 },
  recordNotes: { color: COLORS.textMain, fontSize: 12, marginTop: 6 },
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
    borderColor: COLORS.greenOk,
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
  modalTitle: { color: COLORS.white, fontSize: 15, fontWeight: '800' },
  label: { color: COLORS.textMuted, fontSize: 12, fontWeight: '600', marginTop: 10, marginBottom: 5 },
  input: {
    backgroundColor: COLORS.bgSurfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: 10,
    color: COLORS.white,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
  },
  row2: { flexDirection: 'row', gap: 10 },
  modalFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 18,
    marginBottom: 8,
  },
  btnOutline: {
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  btnOutlineText: { color: COLORS.textMain, fontSize: 12, fontWeight: '700' },
});
