import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
import { Badge } from '@/components/Badge';
import { GlassCard } from '@/components/GlassCard';
import { COLORS, formatIDR } from '@/constants/theme';
import { useMotec } from '@/context/MotecContext';
import { MotecApi } from '@/services/api';
import {
  MaintenanceRecord,
  OdometerLog,
  SparepartSummary,
  VehicleSparepart,
} from '@/types/motec';

function formatDateDisplay(dateStr?: string | null): string {
  if (!dateStr) return '-';
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function getPartColor(status: string): string {
  if (status === 'overdue') return COLORS.redCrit;
  if (status === 'due_soon') return COLORS.amberWarn;
  if (status === 'good') return COLORS.greenOk;
  return COLORS.textDim;
}

const SOURCE_LABELS: Record<string, string> = {
  manual: 'Manual',
  obd_01a6: 'OBD 01A6',
  obd_trip: 'Trip OBD',
  service_record: 'Servis',
};

export default function MaintenanceScreen() {
  const { backendUrl, selectedVehicleId, vehicleDetail, refreshAll } = useMotec();
  const vehicle = vehicleDetail?.vehicle;

  const [records, setRecords] = useState<MaintenanceRecord[]>([]);
  const [spareparts, setSpareparts] = useState<VehicleSparepart[]>([]);
  const [partSummary, setPartSummary] = useState<SparepartSummary>({
    total_parts: 0,
    overdue_count: 0,
    due_soon_count: 0,
    good_count: 0,
    untracked_count: 0,
  });
  const [currentOdo, setCurrentOdo] = useState<number>(vehicle?.current_odometer_km ?? 0);
  const [odoLogs, setOdoLogs] = useState<OdometerLog[]>([]);
  const [loading, setLoading] = useState(true);

  // Rekam Odometer form state
  const [recordOdoInput, setRecordOdoInput] = useState(
    String(vehicle?.current_odometer_km ?? 0)
  );
  const [recordOdoNotes, setRecordOdoNotes] = useState('');
  const [forceOverride, setForceOverride] = useState(false);
  const [recordingOdo, setRecordingOdo] = useState(false);
  const [odoHistoryOpen, setOdoHistoryOpen] = useState(false);

  // Filter state
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Catat Servis Multi-Sparepart Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [selectedPartIds, setSelectedPartIds] = useState<number[]>([]);
  const [actionType, setActionType] = useState<'replaced' | 'cleaned' | 'inspected'>('replaced');
  const [serviceType, setServiceType] = useState('');
  const [manualTitleEdited, setManualTitleEdited] = useState(false);
  const [serviceDate, setServiceDate] = useState(new Date().toISOString().split('T')[0]);
  const [odometerKm, setOdometerKm] = useState(String(vehicle?.current_odometer_km ?? 0));
  const [workshopName, setWorkshopName] = useState('');
  const [costIdr, setCostIdr] = useState('');
  const [notes, setNotes] = useState('');

  // Edit Sparepart Baseline / Interval Modal
  const [editPartModalOpen, setEditPartModalOpen] = useState(false);
  const [editingPart, setEditingPart] = useState<VehicleSparepart | null>(null);
  const [editPartName, setEditPartName] = useState('');
  const [editIntervalKm, setEditIntervalKm] = useState('');
  const [editWarningKm, setEditWarningKm] = useState('');
  const [editLastOdo, setEditLastOdo] = useState('');
  const [editIntervalMonths, setEditIntervalMonths] = useState('');
  const [savingPartConfig, setSavingPartConfig] = useState(false);

  // Tambah Sparepart Kustom Modal
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customCategory, setCustomCategory] = useState('Komponen Kustom');
  const [customIntervalKm, setCustomIntervalKm] = useState('10000');
  const [customWarningKm, setCustomWarningKm] = useState('1000');
  const [customLastOdo, setCustomLastOdo] = useState('');
  const [savingCustom, setSavingCustom] = useState(false);

  const loadAllMaintenanceData = useCallback(async () => {
    if (!selectedVehicleId) return;
    try {
      const [recs, overview, logs] = await Promise.all([
        MotecApi.getMaintenanceRecords(backendUrl, selectedVehicleId),
        MotecApi.getSpareparts(backendUrl, selectedVehicleId),
        MotecApi.getOdometerHistory(backendUrl, selectedVehicleId, 20),
      ]);
      setRecords(recs);
      setSpareparts(overview.spareparts);
      setPartSummary(overview.summary);
      setCurrentOdo(overview.current_odometer_km);
      setRecordOdoInput(String(overview.current_odometer_km));
      setOdoLogs(logs);
    } catch (err) {
      Alert.alert('Gagal', err instanceof Error ? err.message : 'Gagal memuat data servis');
    } finally {
      setLoading(false);
    }
  }, [backendUrl, selectedVehicleId]);

  useEffect(() => {
    if (!selectedVehicleId) return;
    let cancelled = false;
    (async () => {
      try {
        const [recs, overview, logs] = await Promise.all([
          MotecApi.getMaintenanceRecords(backendUrl, selectedVehicleId),
          MotecApi.getSpareparts(backendUrl, selectedVehicleId),
          MotecApi.getOdometerHistory(backendUrl, selectedVehicleId, 20),
        ]);
        if (cancelled) return;
        setRecords(recs);
        setSpareparts(overview.spareparts);
        setPartSummary(overview.summary);
        setCurrentOdo(overview.current_odometer_km);
        setRecordOdoInput(String(overview.current_odometer_km));
        setOdoLogs(logs);
      } catch (err) {
        if (!cancelled) {
          Alert.alert('Gagal', err instanceof Error ? err.message : 'Gagal memuat data servis');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [backendUrl, selectedVehicleId]);

  const filteredSpareparts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return spareparts.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (q && !p.part_name.toLowerCase().includes(q) && !p.category.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [spareparts, statusFilter, searchQuery]);

  async function handleRecordOdometer() {
    if (!selectedVehicleId) return;
    const val = parseFloat(recordOdoInput.replace(',', '.'));
    if (Number.isNaN(val) || val < 0) {
      Alert.alert('Validasi', 'Masukkan angka odometer motor yang valid (>= 0 km).');
      return;
    }

    setRecordingOdo(true);
    try {
      const res = await MotecApi.recordOdometer(backendUrl, selectedVehicleId, {
        odometer_km: val,
        source: 'manual',
        force_override: forceOverride,
        notes: recordOdoNotes.trim() || null,
      });

      setCurrentOdo(res.current_odometer_km);
      setRecordOdoInput(String(res.current_odometer_km));
      setRecordOdoNotes('');
      setForceOverride(false);
      if (res.sparepart_overview) {
        setSpareparts(res.sparepart_overview.spareparts);
        setPartSummary(res.sparepart_overview.summary);
      }
      const logs = await MotecApi.getOdometerHistory(backendUrl, selectedVehicleId, 20);
      setOdoLogs(logs);
      refreshAll();
      Alert.alert(
        'Odometer Direkam',
        `Odo diperbarui ke ${res.current_odometer_km.toLocaleString('id-ID')} km (${res.delta_km >= 0 ? '+' : ''}${res.delta_km} km). Seluruh KM After Service telah dihitung ulang.`
      );
    } catch (err) {
      Alert.alert('Gagal Rekam Odo', err instanceof Error ? err.message : 'Gagal merekam odometer');
    } finally {
      setRecordingOdo(false);
    }
  }

  function syncTitleFromSelection(ids: number[]) {
    if (manualTitleEdited) return;
    if (ids.length === 0) {
      setServiceType('');
      return;
    }
    const names = ids
      .map((id) => spareparts.find((p) => p.id === id)?.part_name)
      .filter((x): x is string => Boolean(x));
    const summary =
      names.length <= 3
        ? names.join(', ')
        : `${names.slice(0, 3).join(', ')} (+${names.length - 3} part)`;
    setServiceType(`Servis: ${summary}`);
  }

  function openAddModal(preselectIds: number[] = []) {
    setManualTitleEdited(false);
    setSelectedPartIds(preselectIds);
    syncTitleFromSelection(preselectIds);
    setOdometerKm(String(currentOdo || vehicle?.current_odometer_km || 0));
    setServiceDate(new Date().toISOString().split('T')[0]);
    setModalOpen(true);
  }

  function togglePartSelection(partId: number) {
    setSelectedPartIds((prev) => {
      const next = prev.includes(partId) ? prev.filter((id) => id !== partId) : [...prev, partId];
      if (!manualTitleEdited) {
        const names = next
          .map((id) => spareparts.find((p) => p.id === id)?.part_name)
          .filter((x): x is string => Boolean(x));
        if (names.length === 0) {
          setServiceType('');
        } else {
          const summary =
            names.length <= 3
              ? names.join(', ')
              : `${names.slice(0, 3).join(', ')} (+${names.length - 3} part)`;
          setServiceType(`Servis: ${summary}`);
        }
      }
      return next;
    });
  }

  async function handleSaveService() {
    if (!selectedVehicleId || (!serviceType.trim() && selectedPartIds.length === 0)) {
      Alert.alert('Validasi', 'Pilih minimal 1 sparepart atau isi jenis pekerjaan servis.');
      return;
    }

    setSaving(true);
    try {
      const res = await MotecApi.createMaintenanceRecord(backendUrl, selectedVehicleId, {
        service_type: serviceType.trim() || null,
        sparepart_ids: selectedPartIds,
        action_type: actionType,
        service_date: serviceDate.trim() || new Date().toISOString().split('T')[0],
        odometer_km: parseFloat(odometerKm) || 0,
        workshop_name: workshopName.trim() || null,
        cost_idr: parseInt(costIdr, 10) || 0,
        notes: notes.trim() || null,
      });

      setModalOpen(false);
      setServiceType('');
      setSelectedPartIds([]);
      setWorkshopName('');
      setCostIdr('');
      setNotes('');
      await loadAllMaintenanceData();
      refreshAll();
      const updatedCount = res.updated_spareparts?.length ?? 0;
      Alert.alert(
        'Sukses',
        updatedCount > 0
          ? `Servis disimpan dan ${updatedCount} sparepart di-reset ke 0 km after service!`
          : 'Riwayat servis berhasil dicatat!'
      );
    } catch (err) {
      Alert.alert('Gagal', err instanceof Error ? err.message : 'Gagal menyimpan servis');
    } finally {
      setSaving(false);
    }
  }

  function openEditPart(part: VehicleSparepart) {
    setEditingPart(part);
    setEditPartName(part.part_name);
    setEditIntervalKm(String(part.interval_km));
    setEditWarningKm(String(part.warning_threshold_km));
    setEditLastOdo(part.last_service_odo_km !== null && part.last_service_odo_km !== undefined ? String(part.last_service_odo_km) : '');
    setEditIntervalMonths(part.interval_months ? String(part.interval_months) : '');
    setEditPartModalOpen(true);
  }

  async function handleSavePartConfig() {
    if (!selectedVehicleId || !editingPart) return;
    setSavingPartConfig(true);
    try {
      const res = await MotecApi.updateSparepart(backendUrl, selectedVehicleId, editingPart.id, {
        part_name: editPartName.trim() || editingPart.part_name,
        interval_km: parseInt(editIntervalKm, 10) || editingPart.interval_km,
        warning_threshold_km: parseInt(editWarningKm, 10) || editingPart.warning_threshold_km,
        last_service_odo_km: editLastOdo.trim() === '' ? null : parseFloat(editLastOdo),
        interval_months: editIntervalMonths.trim() === '' ? null : parseInt(editIntervalMonths, 10),
      });
      setSpareparts(res.overview.spareparts);
      setPartSummary(res.overview.summary);
      setEditPartModalOpen(false);
      refreshAll();
    } catch (err) {
      Alert.alert('Gagal', err instanceof Error ? err.message : 'Gagal memperbarui sparepart');
    } finally {
      setSavingPartConfig(false);
    }
  }

  async function handleDeleteOrDisablePart() {
    if (!selectedVehicleId || !editingPart) return;
    try {
      const res = await MotecApi.deleteSparepart(backendUrl, selectedVehicleId, editingPart.id);
      setSpareparts(res.overview.spareparts);
      setPartSummary(res.overview.summary);
      setEditPartModalOpen(false);
      refreshAll();
    } catch (err) {
      Alert.alert('Gagal', err instanceof Error ? err.message : 'Gagal menghapus sparepart');
    }
  }

  async function handleAddCustomPart() {
    if (!selectedVehicleId || !customName.trim()) {
      Alert.alert('Validasi', 'Nama sparepart wajib diisi.');
      return;
    }
    setSavingCustom(true);
    try {
      const res = await MotecApi.createSparepart(backendUrl, selectedVehicleId, {
        part_name: customName.trim(),
        category: customCategory.trim() || 'Komponen Kustom',
        interval_km: parseInt(customIntervalKm, 10) || 10000,
        warning_threshold_km: parseInt(customWarningKm, 10) || 1000,
        last_service_odo_km: customLastOdo.trim() === '' ? null : parseFloat(customLastOdo),
      });
      setSpareparts(res.overview.spareparts);
      setPartSummary(res.overview.summary);
      setCustomModalOpen(false);
      setCustomName('');
      setCustomLastOdo('');
      refreshAll();
    } catch (err) {
      Alert.alert('Gagal', err instanceof Error ? err.message : 'Gagal menambah sparepart');
    } finally {
      setSavingCustom(false);
    }
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>
            {vehicle ? `${vehicle.brand} ${vehicle.model}` : 'Sepeda Motor'}
          </Text>
          <Text style={styles.sub}>
            {vehicle?.plate_number || '-'} • Odo: {Math.round(currentOdo).toLocaleString('id-ID')} km
          </Text>
        </View>
        <TouchableOpacity style={styles.btnPrimary} onPress={() => openAddModal([])}>
          <Text style={styles.btnPrimaryText}>➕ Catat Servis</Text>
        </TouchableOpacity>
      </View>

      {/* PANEL REKAM ODOMETER */}
      <GlassCard
        icon="📍"
        title="REKAM ODOMETER TERKINI"
        rightSlot={
          <TouchableOpacity onPress={() => setOdoHistoryOpen(true)}>
            <Text style={styles.linkText}>🕒 Riwayat ({odoLogs.length})</Text>
          </TouchableOpacity>
        }
      >
        <View style={styles.odoHeroRow}>
          <View>
            <Text style={styles.odoHeroLabel}>ODOMETER SAAT INI</Text>
            <Text style={styles.odoHeroVal}>{Math.round(currentOdo).toLocaleString('id-ID')} km</Text>
          </View>
          {odoLogs[0] ? (
            <Badge
              label={`${SOURCE_LABELS[odoLogs[0].source] || odoLogs[0].source}`}
              variant="info"
            />
          ) : null}
        </View>

        <View style={styles.row2}>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>Angka Speedometer Baru (km)</Text>
            <TextInput
              style={[styles.input, { fontWeight: '700' }]}
              keyboardType="numeric"
              value={recordOdoInput}
              onChangeText={setRecordOdoInput}
              placeholder="Contoh: 18500"
              placeholderTextColor={COLORS.textDim}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>Catatan (Opsional)</Text>
            <TextInput
              style={styles.input}
              value={recordOdoNotes}
              onChangeText={setRecordOdoNotes}
              placeholder="Cek harian / touring"
              placeholderTextColor={COLORS.textDim}
            />
          </View>
        </View>

        <View style={styles.odoActionRow}>
          <TouchableOpacity
            style={styles.checkRow}
            onPress={() => setForceOverride((v) => !v)}
          >
            <View style={[styles.checkboxBox, forceOverride && styles.checkboxBoxActive]}>
              {forceOverride ? <Text style={styles.checkboxTick}>✓</Text> : null}
            </View>
            <Text style={styles.checkLabel}>Koreksi turun (typo)</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.btnPrimary, { paddingVertical: 10, paddingHorizontal: 16 }]}
            onPress={handleRecordOdometer}
            disabled={recordingOdo}
          >
            <Text style={styles.btnPrimaryText}>
              {recordingOdo ? 'Merekam...' : '📍 Rekam Odo'}
            </Text>
          </TouchableOpacity>
        </View>
      </GlassCard>

      {/* TRACKER KM AFTER SERVICE ALL SPAREPART */}
      <GlassCard
        icon="⚙️"
        title="KM AFTER SERVICE — ALL SPAREPART"
        rightSlot={
          <TouchableOpacity
            onPress={() => {
              setCustomLastOdo(currentOdo > 0 ? String(Math.round(currentOdo)) : '');
              setCustomModalOpen(true);
            }}
          >
            <Text style={[styles.linkText, { color: COLORS.greenOk }]}>➕ Part Kustom</Text>
          </TouchableOpacity>
        }
      >
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {[
              { key: 'all', label: `Semua (${partSummary.total_parts})` },
              { key: 'overdue', label: `Jatuh Tempo (${partSummary.overdue_count})` },
              { key: 'due_soon', label: `Segera (${partSummary.due_soon_count})` },
              { key: 'good', label: `Aman (${partSummary.good_count})` },
              { key: 'untracked', label: `Belum Diset (${partSummary.untracked_count})` },
            ].map((tab) => (
              <TouchableOpacity
                key={tab.key}
                style={[styles.filterPill, statusFilter === tab.key && styles.filterPillActive]}
                onPress={() => setStatusFilter(tab.key)}
              >
                <Text
                  style={[
                    styles.filterPillText,
                    statusFilter === tab.key && styles.filterPillTextActive,
                  ]}
                >
                  {tab.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </ScrollView>

        <TextInput
          style={[styles.input, { marginBottom: 12 }]}
          placeholder="Cari sparepart (oli, busi, v-belt, kampas rem...)"
          placeholderTextColor={COLORS.textDim}
          value={searchQuery}
          onChangeText={setSearchQuery}
        />

        {loading ? (
          <Text style={styles.emptyText}>Memuat status sparepart...</Text>
        ) : filteredSpareparts.length === 0 ? (
          <Text style={styles.emptyText}>Tidak ada sparepart pada filter ini.</Text>
        ) : (
          filteredSpareparts.map((part) => {
            const color = getPartColor(part.status);
            const pct = part.status === 'untracked' ? 0 : Math.min(100, Math.max(4, part.usage_percent));
            const kmAfter =
              part.km_after_service !== null
                ? `${Math.round(part.km_after_service).toLocaleString('id-ID')} km`
                : '-';
            const remainingLabel =
              part.remaining_km === null
                ? 'Set odo servis terakhir'
                : part.remaining_km <= 0
                ? `Lewat +${Math.round(Math.abs(part.remaining_km)).toLocaleString('id-ID')} km`
                : `Sisa ${Math.round(part.remaining_km).toLocaleString('id-ID')} km`;

            return (
              <View key={part.id} style={[styles.partCard, { borderColor: color }]}>
                <View style={styles.partTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.partCategory}>{part.category}</Text>
                    <Text style={styles.partName}>{part.part_name}</Text>
                  </View>
                  <Badge label={part.status_label} variant={part.status_badge} />
                </View>

                <View style={styles.partMetrics}>
                  <View>
                    <Text style={styles.partMetricSub}>KM AFTER SERVICE</Text>
                    <Text style={[styles.partMetricBig, { color }]}>{kmAfter}</Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={styles.partMetricSub}>
                      INTERVAL {part.interval_km.toLocaleString('id-ID')} KM
                    </Text>
                    <Text style={[styles.partRemaining, { color }]}>{remainingLabel}</Text>
                  </View>
                </View>

                <View style={styles.progressTrack}>
                  <View style={[styles.progressFill, { width: `${pct}%`, backgroundColor: color }]} />
                </View>

                <View style={styles.partFooterMeta}>
                  <Text style={styles.partMetaText}>
                    Terakhir:{' '}
                    {part.last_service_odo_km !== null && part.last_service_odo_km !== undefined
                      ? `${Math.round(part.last_service_odo_km).toLocaleString('id-ID')} km`
                      : 'Belum diset'}
                  </Text>
                  <Text style={styles.partMetaText}>
                    Target:{' '}
                    {part.next_service_odo_km !== null
                      ? `${Math.round(part.next_service_odo_km).toLocaleString('id-ID')} km`
                      : '-'}
                  </Text>
                </View>

                <View style={styles.partActions}>
                  <TouchableOpacity
                    style={[styles.btnSmallPrimary, { flex: 1 }]}
                    onPress={() => openAddModal([part.id])}
                  >
                    <Text style={styles.btnSmallPrimaryText}>✓ Servis Sekarang</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.btnSmallOutline}
                    onPress={() => openEditPart(part)}
                  >
                    <Text style={styles.btnSmallOutlineText}>⚙️ Atur</Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          })
        )}
      </GlassCard>

      {/* LOG RIWAYAT SERVIS */}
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
              {r.sparepart_items && r.sparepart_items.length > 0 ? (
                <View style={styles.partTagWrap}>
                  {r.sparepart_items.map((it) => (
                    <View key={it.id} style={styles.partTag}>
                      <Text style={styles.partTagText}>{it.part_name}</Text>
                    </View>
                  ))}
                </View>
              ) : null}
              <Text style={styles.recordMeta}>
                Odometer: {Math.round(r.odometer_km || 0).toLocaleString('id-ID')} km • Bengkel:{' '}
                {r.workshop_name || '-'}
              </Text>
              {r.notes ? <Text style={styles.recordNotes}>{r.notes}</Text> : null}
            </View>
          ))
        )}
      </GlassCard>

      {/* MODAL CATAT SERVIS MULTI-SPAREPART */}
      <Modal
        visible={modalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>🔧 Catat Servis &amp; Reset Sparepart</Text>
              <TouchableOpacity onPress={() => setModalOpen(false)}>
                <Text style={{ color: COLORS.white, fontSize: 18 }}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={{ padding: 16 }}>
              <Text style={styles.label}>
                Pilih Sparepart yang Diservis ({selectedPartIds.length} dipilih)
              </Text>
              <View style={styles.checklistBox}>
                {spareparts.map((p) => {
                  const checked = selectedPartIds.includes(p.id);
                  return (
                    <TouchableOpacity
                      key={p.id}
                      style={[styles.checkPill, checked && styles.checkPillActive]}
                      onPress={() => togglePartSelection(p.id)}
                    >
                      <Text style={[styles.checkPillText, checked && { color: COLORS.greenOk }]}>
                        {checked ? '✓ ' : '+ '}
                        {p.part_name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={styles.label}>Jenis Pekerjaan Servis</Text>
              <TextInput
                style={styles.input}
                placeholder="Otomatis dari sparepart atau ketik manual"
                placeholderTextColor={COLORS.textDim}
                value={serviceType}
                onChangeText={(txt) => {
                  setManualTitleEdited(true);
                  setServiceType(txt);
                }}
              />

              <Text style={styles.label}>Tindakan</Text>
              <View style={styles.row2}>
                {[
                  { key: 'replaced' as const, label: 'Diganti' },
                  { key: 'cleaned' as const, label: 'Dibersihkan' },
                  { key: 'inspected' as const, label: 'Inspeksi' },
                ].map((act) => (
                  <TouchableOpacity
                    key={act.key}
                    style={[styles.filterPill, { flex: 1, alignItems: 'center' }, actionType === act.key && styles.filterPillActive]}
                    onPress={() => setActionType(act.key)}
                  >
                    <Text style={[styles.filterPillText, actionType === act.key && styles.filterPillTextActive]}>
                      {act.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <View style={styles.row2}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>Tanggal (YYYY-MM-DD)</Text>
                  <TextInput style={styles.input} value={serviceDate} onChangeText={setServiceDate} />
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
                style={[styles.input, { minHeight: 70, textAlignVertical: 'top' }]}
                multiline
                placeholder="Part yang diganti, saran mekanik..."
                placeholderTextColor={COLORS.textDim}
                value={notes}
                onChangeText={setNotes}
              />

              <View style={styles.modalFooter}>
                <TouchableOpacity style={styles.btnOutline} onPress={() => setModalOpen(false)}>
                  <Text style={styles.btnOutlineText}>Batal</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.btnPrimary} onPress={handleSaveService} disabled={saving}>
                  <Text style={styles.btnPrimaryText}>{saving ? 'Menyimpan...' : 'Simpan Servis'}</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* MODAL ATUR INTERVAL & BASELINE SPAREPART */}
      <Modal
        visible={editPartModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setEditPartModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { borderColor: COLORS.cyanGlow }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>⚙️ Atur Sparepart</Text>
              <TouchableOpacity onPress={() => setEditPartModalOpen(false)}>
                <Text style={{ color: COLORS.white, fontSize: 18 }}>✕</Text>
              </TouchableOpacity>
            </View>
            <ScrollView style={{ padding: 16 }}>
              <Text style={styles.label}>Nama Sparepart</Text>
              <TextInput style={styles.input} value={editPartName} onChangeText={setEditPartName} />

              <View style={styles.row2}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>Interval (km)</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="numeric"
                    value={editIntervalKm}
                    onChangeText={setEditIntervalKm}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>Warning Sebelum (km)</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="numeric"
                    value={editWarningKm}
                    onChangeText={setEditWarningKm}
                  />
                </View>
              </View>

              <View style={styles.row2}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>Odo Servis Terakhir (km)</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="numeric"
                    placeholder="Kosong = belum diset"
                    placeholderTextColor={COLORS.textDim}
                    value={editLastOdo}
                    onChangeText={setEditLastOdo}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>Interval Bulan (Opsional)</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="numeric"
                    placeholder="Contoh: 2"
                    placeholderTextColor={COLORS.textDim}
                    value={editIntervalMonths}
                    onChangeText={setEditIntervalMonths}
                  />
                </View>
              </View>

              <View style={[styles.modalFooter, { justifyContent: 'space-between' }]}>
                <TouchableOpacity style={styles.btnDangerOutline} onPress={handleDeleteOrDisablePart}>
                  <Text style={styles.btnDangerText}>
                    {editingPart?.is_custom ? 'Hapus' : 'Nonaktifkan'}
                  </Text>
                </TouchableOpacity>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <TouchableOpacity
                    style={styles.btnOutline}
                    onPress={() => setEditPartModalOpen(false)}
                  >
                    <Text style={styles.btnOutlineText}>Batal</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.btnPrimary}
                    onPress={handleSavePartConfig}
                    disabled={savingPartConfig}
                  >
                    <Text style={styles.btnPrimaryText}>
                      {savingPartConfig ? 'Menyimpan...' : 'Simpan'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* MODAL TAMBAH SPAREPART KUSTOM */}
      <Modal
        visible={customModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setCustomModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>➕ Tambah Sparepart Kustom</Text>
              <TouchableOpacity onPress={() => setCustomModalOpen(false)}>
                <Text style={{ color: COLORS.white, fontSize: 18 }}>✕</Text>
              </TouchableOpacity>
            </View>
            <ScrollView style={{ padding: 16 }}>
              <Text style={styles.label}>Nama Komponen</Text>
              <TextInput
                style={styles.input}
                placeholder="Contoh: Bearing Roda Depan"
                placeholderTextColor={COLORS.textDim}
                value={customName}
                onChangeText={setCustomName}
              />
              <Text style={styles.label}>Kategori</Text>
              <TextInput
                style={styles.input}
                value={customCategory}
                onChangeText={setCustomCategory}
              />
              <View style={styles.row2}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>Interval Ganti (km)</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="numeric"
                    value={customIntervalKm}
                    onChangeText={setCustomIntervalKm}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>Odo Servis Terakhir (km)</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="numeric"
                    placeholder="Opsional"
                    placeholderTextColor={COLORS.textDim}
                    value={customLastOdo}
                    onChangeText={setCustomLastOdo}
                  />
                </View>
              </View>
              <Text style={styles.label}>Peringatan Sebelum (km)</Text>
              <TextInput
                style={styles.input}
                keyboardType="numeric"
                value={customWarningKm}
                onChangeText={setCustomWarningKm}
              />
              <View style={styles.modalFooter}>
                <TouchableOpacity style={styles.btnOutline} onPress={() => setCustomModalOpen(false)}>
                  <Text style={styles.btnOutlineText}>Batal</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.btnPrimary} onPress={handleAddCustomPart} disabled={savingCustom}>
                  <Text style={styles.btnPrimaryText}>{savingCustom ? 'Menyimpan...' : 'Tambah'}</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* MODAL HISTORI REKAM ODOMETER */}
      <Modal
        visible={odoHistoryOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setOdoHistoryOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { borderColor: COLORS.cyanGlow }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>🕒 Riwayat Rekam Odometer</Text>
              <TouchableOpacity onPress={() => setOdoHistoryOpen(false)}>
                <Text style={{ color: COLORS.white, fontSize: 18 }}>✕</Text>
              </TouchableOpacity>
            </View>
            <ScrollView style={{ padding: 14 }}>
              {odoLogs.length === 0 ? (
                <Text style={styles.emptyText}>Belum ada log rekam odometer.</Text>
              ) : (
                odoLogs.map((l) => (
                  <View key={l.id} style={styles.odoLogRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.odoLogVal}>
                        {l.odometer_km.toLocaleString('id-ID')} km{' '}
                        <Text style={{ color: l.delta_km >= 0 ? COLORS.greenOk : COLORS.amberWarn }}>
                          ({l.delta_km >= 0 ? '+' : ''}
                          {l.delta_km} km)
                        </Text>
                      </Text>
                      <Text style={styles.odoLogMeta}>
                        {formatDateDisplay(l.recorded_at)} • {SOURCE_LABELS[l.source] || l.source}
                        {l.notes ? ` • ${l.notes}` : ''}
                      </Text>
                    </View>
                  </View>
                ))
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bgPrimary },
  content: { padding: 14, paddingBottom: 36 },
  headerRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 14, gap: 10 },
  title: { color: COLORS.white, fontSize: 16, fontWeight: '800' },
  sub: { color: COLORS.textMuted, fontSize: 12, marginTop: 2 },
  linkText: { color: COLORS.cyanGlow, fontSize: 12, fontWeight: '700' },
  odoHeroRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  odoHeroLabel: { color: COLORS.textDim, fontSize: 10, fontWeight: '700', letterSpacing: 0.8 },
  odoHeroVal: { color: COLORS.white, fontSize: 22, fontWeight: '800', marginTop: 2 },
  odoActionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
    gap: 10,
  },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  checkboxBox: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    backgroundColor: COLORS.bgSurfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxBoxActive: { borderColor: COLORS.amberWarn, backgroundColor: COLORS.amberGlow },
  checkboxTick: { color: COLORS.amberWarn, fontSize: 12, fontWeight: '800' },
  checkLabel: { color: COLORS.textMuted, fontSize: 12 },
  filterPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    backgroundColor: COLORS.bgSurfaceElevated,
  },
  filterPillActive: {
    borderColor: COLORS.cyanGlow,
    backgroundColor: COLORS.cyanDim,
  },
  filterPillText: { color: COLORS.textMuted, fontSize: 11, fontWeight: '700' },
  filterPillTextActive: { color: COLORS.cyanGlow },
  partCard: {
    backgroundColor: COLORS.bgSurfaceElevated,
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    marginBottom: 10,
    gap: 8,
  },
  partTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  partCategory: { color: COLORS.textMuted, fontSize: 10, fontWeight: '700', textTransform: 'uppercase' },
  partName: { color: COLORS.white, fontSize: 14, fontWeight: '800', marginTop: 2 },
  partMetrics: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    backgroundColor: 'rgba(255,255,255,0.03)',
    borderRadius: 8,
    padding: 8,
  },
  partMetricSub: { color: COLORS.textDim, fontSize: 9, fontWeight: '700' },
  partMetricBig: { fontSize: 18, fontWeight: '800', marginTop: 2 },
  partRemaining: { fontSize: 12, fontWeight: '700', marginTop: 2 },
  progressTrack: {
    height: 6,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 4,
    overflow: 'hidden',
  },
  progressFill: { height: '100%', borderRadius: 4 },
  partFooterMeta: { flexDirection: 'row', justifyContent: 'space-between' },
  partMetaText: { color: COLORS.textMuted, fontSize: 11 },
  partActions: { flexDirection: 'row', gap: 8, marginTop: 2 },
  btnSmallPrimary: {
    backgroundColor: COLORS.cyanGlow,
    borderRadius: 8,
    paddingVertical: 8,
    alignItems: 'center',
  },
  btnSmallPrimaryText: { color: '#060911', fontSize: 11, fontWeight: '800' },
  btnSmallOutline: {
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignItems: 'center',
  },
  btnSmallOutlineText: { color: COLORS.textMain, fontSize: 11, fontWeight: '700' },
  checklistBox: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 6,
  },
  checkPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    backgroundColor: COLORS.bgSurfaceElevated,
  },
  checkPillActive: {
    borderColor: COLORS.greenOk,
    backgroundColor: COLORS.greenGlow,
  },
  checkPillText: { color: COLORS.textMain, fontSize: 11, fontWeight: '600' },
  partTagWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  partTag: {
    backgroundColor: COLORS.cyanDim,
    borderColor: 'rgba(0,240,255,0.3)',
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  partTagText: { color: COLORS.cyanGlow, fontSize: 10, fontWeight: '700' },
  btnPrimary: {
    backgroundColor: COLORS.cyanGlow,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  btnPrimaryText: { color: '#060911', fontSize: 12, fontWeight: '800' },
  emptyText: { color: COLORS.textDim, textAlign: 'center', paddingVertical: 18, fontSize: 13 },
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
  odoLogRow: {
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderSubtle,
  },
  odoLogVal: { color: COLORS.white, fontSize: 13, fontWeight: '700' },
  odoLogMeta: { color: COLORS.textMuted, fontSize: 11, marginTop: 2 },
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
    maxHeight: '88%',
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
  btnDangerOutline: {
    borderWidth: 1,
    borderColor: COLORS.redCrit,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  btnDangerText: { color: COLORS.redCrit, fontSize: 12, fontWeight: '700' },
});
