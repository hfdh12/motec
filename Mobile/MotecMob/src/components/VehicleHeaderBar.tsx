import React, { useState } from 'react';
import {
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { COLORS } from '@/constants/theme';
import { useMotec } from '@/context/MotecContext';

export function VehicleHeaderBar() {
  const {
    vehicles,
    selectedVehicleId,
    vehicleDetail,
    connectionStatus,
    selectVehicle,
  } = useMotec();
  const [pickerOpen, setPickerOpen] = useState(false);

  const activeVehicle =
    vehicleDetail?.vehicle || vehicles.find((v) => v.id === selectedVehicleId) || null;

  const statusColor =
    connectionStatus === 'online'
      ? COLORS.greenOk
      : connectionStatus === 'connecting'
      ? COLORS.amberWarn
      : COLORS.redCrit;

  const statusLabel =
    connectionStatus === 'online'
      ? 'ECU Live'
      : connectionStatus === 'connecting'
      ? 'Sync...'
      : 'Offline';

  return (
    <>
      <View style={styles.bar}>
        <View style={styles.brandGroup}>
          <View style={styles.logo}>
            <Text style={styles.logoText}>M</Text>
          </View>
          <View>
            <Text style={styles.brandTitle}>MOTEC</Text>
            <Text style={styles.tagline}>MOTOR TECHNICAL CHECK</Text>
          </View>
        </View>

        <View style={styles.rightGroup}>
          <TouchableOpacity
            style={styles.vehicleBtn}
            onPress={() => setPickerOpen(true)}
            disabled={vehicles.length === 0}
          >
            <Text style={styles.vehicleBtnText} numberOfLines={1}>
              {activeVehicle
                ? `${activeVehicle.brand} ${activeVehicle.model}`
                : 'Pilih Motor'}
            </Text>
            <Ionicons name="chevron-down" size={14} color={COLORS.cyanGlow} />
          </TouchableOpacity>

          <View style={styles.statusPill}>
            <View style={[styles.dot, { backgroundColor: statusColor }]} />
            <Text style={[styles.statusText, { color: statusColor }]}>{statusLabel}</Text>
          </View>

          <TouchableOpacity
            style={styles.settingsBtn}
            onPress={() => router.push('/settings')}
            accessibilityLabel="Pengaturan Server dan IOT"
          >
            <Ionicons name="settings-outline" size={18} color={COLORS.textMain} />
          </TouchableOpacity>
        </View>
      </View>

      <Modal
        visible={pickerOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setPickerOpen(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setPickerOpen(false)}>
          <View style={styles.modalCard} onStartShouldSetResponder={() => true}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>🏍️ Pilih Sepeda Motor</Text>
              <TouchableOpacity onPress={() => setPickerOpen(false)}>
                <Ionicons name="close" size={22} color={COLORS.white} />
              </TouchableOpacity>
            </View>
            <FlatList
              data={vehicles}
              keyExtractor={(item) => String(item.id)}
              renderItem={({ item }) => {
                const isSelected = item.id === selectedVehicleId;
                return (
                  <TouchableOpacity
                    style={[styles.vehicleRow, isSelected && styles.vehicleRowSelected]}
                    onPress={async () => {
                      setPickerOpen(false);
                      await selectVehicle(item.id);
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.vehicleRowTitle}>
                        {item.brand} {item.model}
                      </Text>
                      <Text style={styles.vehicleRowSub}>
                        {item.plate_number} • {item.engine_displacement_cc} cc •{' '}
                        {Math.round(item.current_odometer_km || 0).toLocaleString('id-ID')} km
                      </Text>
                    </View>
                    {isSelected && (
                      <Ionicons name="checkmark-circle" size={20} color={COLORS.cyanGlow} />
                    )}
                  </TouchableOpacity>
                );
              }}
            />
          </View>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: 'rgba(10, 14, 23, 0.96)',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderSubtle,
    gap: 8,
  },
  brandGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  logo: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: COLORS.cyanGlow,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoText: {
    fontWeight: '900',
    fontSize: 16,
    color: '#060911',
  },
  brandTitle: {
    color: COLORS.white,
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 0.8,
    lineHeight: 17,
  },
  tagline: {
    color: COLORS.cyanGlow,
    fontSize: 8,
    fontWeight: '700',
    letterSpacing: 1.1,
  },
  rightGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  vehicleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.bgSurfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    maxWidth: 145,
  },
  vehicleBtnText: {
    color: COLORS.textMain,
    fontSize: 12,
    fontWeight: '700',
    flexShrink: 1,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.bgSurfaceElevated,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  statusText: {
    fontSize: 10,
    fontWeight: '700',
  },
  settingsBtn: {
    padding: 6,
    backgroundColor: COLORS.bgSurfaceElevated,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: COLORS.bgSurface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.borderGlow,
    maxHeight: '70%',
    overflow: 'hidden',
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
    fontSize: 16,
    fontWeight: '800',
  },
  vehicleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderSubtle,
  },
  vehicleRowSelected: {
    backgroundColor: COLORS.cyanDim,
  },
  vehicleRowTitle: {
    color: COLORS.white,
    fontSize: 14,
    fontWeight: '700',
  },
  vehicleRowSub: {
    color: COLORS.textMuted,
    fontSize: 12,
    marginTop: 2,
  },
});
