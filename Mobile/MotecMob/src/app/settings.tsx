import React, { useState } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { GlassCard } from '@/components/GlassCard';
import { COLORS } from '@/constants/theme';
import { useMotec } from '@/context/MotecContext';
import {
  detectExpoLanHost,
  getDefaultBackendUrl,
  getDefaultIotBridgeUrl,
  MotecApi,
  normalizeBaseUrl,
} from '@/services/api';

export default function SettingsScreen() {
  const { backendUrl, iotBridgeUrl, updateServerUrls } = useMotec();
  const detectedHost = detectExpoLanHost();

  const [backendInput, setBackendInput] = useState(backendUrl);
  const [iotInput, setIotInput] = useState(iotBridgeUrl);
  const [testing, setTesting] = useState(false);

  async function handleSave() {
    await updateServerUrls({
      backendUrl: backendInput,
      iotBridgeUrl: iotInput,
    });
    Alert.alert('Tersimpan', 'Alamat Backend & IOT Bridge berhasil diperbarui.');
  }

  async function handleTestBackend() {
    setTesting(true);
    try {
      const normalized = normalizeBaseUrl(backendInput);
      const res = await MotecApi.checkBackendHealth(normalized);
      Alert.alert(
        'Backend Terhubung ✅',
        `Service: ${res.service || 'MOTEC API'}\nStatus: ${res.status || 'ok'}\nURL: ${normalized}`
      );
    } catch (err) {
      Alert.alert(
        'Backend Gagal ❌',
        err instanceof Error ? err.message : 'Tidak dapat menghubungi Backend Laravel'
      );
    } finally {
      setTesting(false);
    }
  }

  async function handleTestIot() {
    setTesting(true);
    try {
      const normalized = normalizeBaseUrl(iotInput);
      const res = await MotecApi.getIotBridgeStatus(normalized);
      Alert.alert(
        'IOT Bridge Terhubung ✅',
        `Mode: ${res.demo ? 'Demo' : res.port || res.wifi || 'Serial'}\nProtokol: ${res.protocol}\nAki: ${res.battery_v}V`
      );
    } catch (err) {
      Alert.alert(
        'IOT Bridge Gagal ❌',
        err instanceof Error ? err.message : 'Pastikan IOT/motec_elm327_bridge.py aktif'
      );
    } finally {
      setTesting(false);
    }
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <GlassCard icon="🖥️" title="KONFIGURASI SERVER BACKEND & IOT BRIDGE">
        <Text style={styles.label}>URL Backend Laravel (REST API)</Text>
        <TextInput
          style={styles.input}
          autoCapitalize="none"
          autoCorrect={false}
          value={backendInput}
          onChangeText={setBackendInput}
          placeholder="http://192.168.1.10:8000"
          placeholderTextColor={COLORS.textDim}
        />

        <Text style={styles.label}>URL Python IOT Bridge (`IOT/motec_elm327_bridge.py`)</Text>
        <TextInput
          style={styles.input}
          autoCapitalize="none"
          autoCorrect={false}
          value={iotInput}
          onChangeText={setIotInput}
          placeholder="http://192.168.1.10:8765"
          placeholderTextColor={COLORS.textDim}
        />

        <Text style={styles.presetLabel}>Preset Cepat:</Text>
        <View style={styles.presetRow}>
          {detectedHost ? (
            <>
              <TouchableOpacity
                style={styles.presetChip}
                onPress={() => {
                  setBackendInput(`http://${detectedHost}/motec/Backend/public`);
                  setIotInput(getDefaultIotBridgeUrl());
                }}
              >
                <Text style={styles.presetText}>🦁 Laragon Apache ({detectedHost})</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.presetChip}
                onPress={() => {
                  setBackendInput(getDefaultBackendUrl());
                  setIotInput(getDefaultIotBridgeUrl());
                }}
              >
                <Text style={styles.presetText}>⚡ Artisan :8000 ({detectedHost})</Text>
              </TouchableOpacity>
            </>
          ) : null}
          <TouchableOpacity
            style={styles.presetChip}
            onPress={() => {
              setBackendInput('http://10.0.2.2:8000');
              setIotInput('http://10.0.2.2:8765');
            }}
          >
            <Text style={styles.presetText}>Android Emulator (10.0.2.2)</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.presetChip}
            onPress={() => {
              setBackendInput('http://127.0.0.1:8000');
              setIotInput('http://127.0.0.1:8765');
            }}
          >
            <Text style={styles.presetText}>iOS / Web (127.0.0.1)</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.testRow}>
          <TouchableOpacity
            style={styles.btnOutline}
            onPress={handleTestBackend}
            disabled={testing}
          >
            <Text style={styles.btnOutlineText}>🧪 Tes Backend</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.btnOutline}
            onPress={handleTestIot}
            disabled={testing}
          >
            <Text style={styles.btnOutlineText}>🔌 Tes IOT Bridge</Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity style={styles.btnPrimary} onPress={handleSave}>
          <Text style={styles.btnPrimaryText}>💾 Simpan &amp; Terapkan Konfigurasi</Text>
        </TouchableOpacity>
      </GlassCard>

      <GlassCard icon="📖" title="CARA MENGHUBUNGKAN HP FISIK (ANDROID / IOS)">
        <Text style={styles.guideItem}>
          1. Pastikan HP dan PC berada di jaringan WiFi yang sama.
        </Text>
        <Text style={styles.guideItem}>
          2. Jalankan Backend lewat salah satu cara berikut:
        </Text>
        <View style={styles.codeBox}>
          <Text style={styles.codeText}>
            # Cara A (Laragon Apache port 80 - sudah terbuka di firewall):{'\n'}
            http://IP_PC/motec/Backend/public{'\n\n'}
            # Cara B (Artisan serve LAN):{'\n'}
            cd Backend && php artisan serve --host=0.0.0.0 --port=8000
          </Text>
        </View>
        <Text style={styles.guideItem}>
          3. Jalankan Python IOT Bridge untuk menghubungkan OBD-II ELM327 ke Backend &amp; Mobile:
        </Text>
        <View style={styles.codeBox}>
          <Text style={styles.codeText}>cd IOT && python motec_elm327_bridge.py --port COM3 --vehicle 1</Text>
        </View>
        <Text style={styles.guideItem}>
          4. Cek IP PC Anda (`ipconfig` di Windows), lalu masukkan `http://IP_PC:8000` dan `http://IP_PC:8765` pada form di atas.
        </Text>
      </GlassCard>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bgPrimary },
  content: { padding: 14, paddingBottom: 32 },
  label: { color: COLORS.textMuted, fontSize: 12, fontWeight: '700', marginTop: 10, marginBottom: 6 },
  input: {
    backgroundColor: COLORS.bgSurfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: 10,
    color: COLORS.white,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 13,
  },
  presetLabel: { color: COLORS.textMuted, fontSize: 11, fontWeight: '700', marginTop: 14, marginBottom: 8 },
  presetRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  presetChip: {
    backgroundColor: COLORS.bgSurfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  presetText: { color: COLORS.cyanGlow, fontSize: 11, fontWeight: '700' },
  testRow: { flexDirection: 'row', gap: 10, marginBottom: 12 },
  btnOutline: {
    flex: 1,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    backgroundColor: COLORS.bgSurfaceElevated,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
  },
  btnOutlineText: { color: COLORS.textMain, fontSize: 12, fontWeight: '700' },
  btnPrimary: {
    backgroundColor: COLORS.cyanGlow,
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
  },
  btnPrimaryText: { color: '#060911', fontSize: 13, fontWeight: '800' },
  guideItem: { color: COLORS.textMain, fontSize: 12, lineHeight: 19, marginBottom: 8 },
  codeBox: {
    backgroundColor: '#060910',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: 10,
    marginBottom: 10,
  },
  codeText: { color: COLORS.cyanGlow, fontSize: 11 },
});
