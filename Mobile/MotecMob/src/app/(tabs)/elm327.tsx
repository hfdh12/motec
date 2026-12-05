import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { Badge } from '@/components/Badge';
import { GlassCard } from '@/components/GlassCard';
import { COLORS } from '@/constants/theme';
import { useMotec } from '@/context/MotecContext';
import { MotecApi } from '@/services/api';

type ConnectionMethod = 'iot' | 'wifi' | 'demo' | 'ble';
type StepState = 'idle' | 'active' | 'done';

const QUICK_MACROS = ['ATZ', 'ATI', 'ATRV', 'ATDP', '0100', '010C', '0105', '03'];

export default function Elm327Screen() {
  const {
    backendUrl,
    iotBridgeUrl,
    selectedVehicleId,
    vehicleDetail,
    refreshDetail,
  } = useMotec();

  const [method, setMethod] = useState<ConnectionMethod>('iot');
  const [wifiHost, setWifiHost] = useState('192.168.0.10');
  const [wifiPort, setWifiPort] = useState('35000');
  const [autoSync, setAutoSync] = useState(true);

  const [isConnected, setIsConnected] = useState(false);
  const [activeModeLabel, setActiveModeLabel] = useState('Offline');
  const [adapterTitle, setAdapterTitle] = useState('ELM327 / IOT Tidak Terhubung');
  const [adapterSub, setAdapterSub] = useState(
    'Pilih metode koneksi (IOT Bridge PC, WiFi ELM327, atau Mode Demo)'
  );
  const [protocolText, setProtocolText] = useState('--');
  const [ecuStatusText, setEcuStatusText] = useState('Offline');
  const [batteryV, setBatteryV] = useState('-- V');
  const [gaugeRpm, setGaugeRpm] = useState(0);
  const [gaugeSpeed, setGaugeSpeed] = useState(0);
  const [gaugeTemp, setGaugeTemp] = useState<number | null>(null);
  const [gaugeTps, setGaugeTps] = useState(0);

  const [steps, setSteps] = useState<Record<string, StepState>>({
    port: 'idle',
    reset: 'idle',
    protocol: 'idle',
    battery: 'idle',
    pids: 'idle',
  });

  const [dtcResults, setDtcResults] = useState<string[]>([]);
  const [termLogs, setTermLogs] = useState<string[]>([
    '[SISTEM] MOTEC ELM327 & IOT Terminal Siap.',
    'Hubungkan IOT Bridge, WiFi ELM327, atau aktifkan Mode Demo.',
  ]);
  const [cmdInput, setCmdInput] = useState('');

  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const demoTickRef = useRef(0);

  const activeDtcs = vehicleDetail?.active_dtcs || [];
  const vehicle = vehicleDetail?.vehicle;

  function logTerm(msg: string, type: 'info' | 'tx' | 'rx' | 'error' = 'info') {
    const now = new Date().toTimeString().split(' ')[0];
    const prefix =
      type === 'tx'
        ? `[${now}] TX > `
        : type === 'rx'
        ? `[${now}] RX < `
        : type === 'error'
        ? `[${now}] [ERR] `
        : `[${now}] [INFO] `;
    setTermLogs((prev) => [...prev.slice(-60), `${prefix}${msg}`]);
  }

  function stopActiveConnections() {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    setIsConnected(false);
    setActiveModeLabel('Offline');
    setEcuStatusText('Offline');
    setAdapterTitle('ELM327 / IOT Terputus');
    setAdapterSub('Pilih metode koneksi di bawah.');
    setSteps({
      port: 'idle',
      reset: 'idle',
      protocol: 'idle',
      battery: 'idle',
      pids: 'idle',
    });
  }

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    };
  }, []);

  // --------------------------------------------------------------------------
  // 1. CONNECT TO PYTHON IOT BRIDGE (IOT/motec_elm327_bridge.py)
  // --------------------------------------------------------------------------
  async function connectIotBridge() {
    stopActiveConnections();
    logTerm(`Menghubungi Python IOT Bridge di ${iotBridgeUrl}...`);
    setSteps((s) => ({ ...s, port: 'active' }));

    try {
      const status = await MotecApi.getIotBridgeStatus(iotBridgeUrl);
      setSteps({
        port: 'done',
        reset: 'done',
        protocol: 'done',
        battery: 'done',
        pids: 'done',
      });

      setIsConnected(true);
      setActiveModeLabel(status.demo ? 'IOT Bridge (Demo)' : 'IOT Bridge (Live)');
      setAdapterTitle('Terhubung ke Python IOT Bridge');
      setAdapterSub(
        `Mode: ${status.demo ? 'Simulasi Bridge' : status.port || status.wifi || 'Serial/WiFi'} • Backend Sync: ${status.last_sync_ok ? 'OK' : 'Menunggu'}`
      );
      setProtocolText(status.protocol || 'ISO 15765-4 CAN');
      setBatteryV(`${Number(status.battery_v || 12.6).toFixed(1)} V`);
      setEcuStatusText('ECU Terhubung (IOT)');
      setDtcResults(status.active_dtcs || []);
      logTerm(
        `Terhubung ke IOT Bridge (${status.protocol}). Port: ${status.port || status.wifi || 'Demo'}`
      );

      pollTimerRef.current = setInterval(async () => {
        try {
          const live = await MotecApi.getIotBridgeStatus(iotBridgeUrl);
          const lt = live.latest_telemetry || {};
          setGaugeRpm(lt.engine_rpm ?? 0);
          setGaugeSpeed(Math.round(lt.speed_kmh ?? 0));
          setGaugeTemp(lt.engine_temp_c ?? null);
          setGaugeTps(Math.round(lt.tps_throttle_percent ?? 0));
          setBatteryV(`${Number(lt.battery_voltage_v ?? live.battery_v ?? 12.6).toFixed(1)} V`);
          setDtcResults(live.active_dtcs || []);
        } catch {
          logTerm('Koneksi polling ke IOT Bridge terputus sementara.', 'error');
        }
      }, 800);
    } catch (err) {
      setSteps((s) => ({ ...s, port: 'idle' }));
      const msg = err instanceof Error ? err.message : 'Gagal menghubungi IOT Bridge';
      logTerm(msg, 'error');
      Alert.alert(
        'IOT Bridge Tidak Terjangkau',
        `Pastikan script berikut berjalan di PC:\n\npython IOT/motec_elm327_bridge.py --demo --vehicle ${selectedVehicleId || 1}\n\nTarget saat ini: ${iotBridgeUrl}`
      );
    }
  }

  // --------------------------------------------------------------------------
  // 2. CONNECT TO ELM327 WIFI VIA BACKEND PROXY
  // --------------------------------------------------------------------------
  async function connectWifiProxy() {
    if (!selectedVehicleId) return;
    stopActiveConnections();
    const portNum = parseInt(wifiPort, 10) || 35000;
    logTerm(`Menghubungi ELM327 WiFi ${wifiHost}:${portNum} via Backend Proxy...`);

    try {
      setSteps((s) => ({ ...s, port: 'active' }));
      const atz = await MotecApi.proxyElm327Wifi(backendUrl, {
        host: wifiHost,
        port: portNum,
        command: 'ATZ',
      });
      logTerm(`ATZ -> ${atz.response || 'OK'}`, 'rx');
      setSteps((s) => ({ ...s, port: 'done', reset: 'active' }));

      await MotecApi.proxyElm327Wifi(backendUrl, { host: wifiHost, port: portNum, command: 'ATE0' });
      await MotecApi.proxyElm327Wifi(backendUrl, { host: wifiHost, port: portNum, command: 'ATS0' });
      setSteps((s) => ({ ...s, reset: 'done', protocol: 'active' }));

      await MotecApi.proxyElm327Wifi(backendUrl, { host: wifiHost, port: portNum, command: 'ATSP0' });
      const dp = await MotecApi.proxyElm327Wifi(backendUrl, {
        host: wifiHost,
        port: portNum,
        command: 'ATDP',
      });
      setProtocolText((dp.response || 'ISO 15765-4').replace(/OK|SEARCHING|\r|\n/g, '').trim() || 'ISO 15765-4');
      setSteps((s) => ({ ...s, protocol: 'done', battery: 'active' }));

      const rv = await MotecApi.proxyElm327Wifi(backendUrl, {
        host: wifiHost,
        port: portNum,
        command: 'ATRV',
      });
      const decodedRv = await MotecApi.decodeElm327(backendUrl, { ATRV: rv.response || '12.6V' });
      const battVal = decodedRv.decoded.battery_voltage_v ?? 12.6;
      setBatteryV(`${battVal.toFixed(1)} V`);
      setSteps((s) => ({ ...s, battery: 'done', pids: 'done' }));

      await MotecApi.registerElm327Device(backendUrl, selectedVehicleId, {
        device_uid: `ELM327-WIFI-${selectedVehicleId}`,
        device_model: 'ELM327 WiFi TCP/IP',
        firmware_version: 'v1.5 OBD-II',
      });

      setIsConnected(true);
      setActiveModeLabel('WiFi Proxy');
      setAdapterTitle(`ELM327 WiFi Terhubung (${wifiHost})`);
      setAdapterSub('Polling Mode 01 melalui Backend TCP Proxy.');
      setEcuStatusText('ECU Terhubung (WiFi)');

      pollTimerRef.current = setInterval(async () => {
        try {
          const [rRpm, rSpd, rEct, rTps] = await Promise.all([
            MotecApi.proxyElm327Wifi(backendUrl, { host: wifiHost, port: portNum, command: '010C' }),
            MotecApi.proxyElm327Wifi(backendUrl, { host: wifiHost, port: portNum, command: '010D' }),
            MotecApi.proxyElm327Wifi(backendUrl, { host: wifiHost, port: portNum, command: '0105' }),
            MotecApi.proxyElm327Wifi(backendUrl, { host: wifiHost, port: portNum, command: '0111' }),
          ]);
          const decoded = await MotecApi.decodeElm327(backendUrl, {
            '010C': rRpm.response || '',
            '010D': rSpd.response || '',
            '0105': rEct.response || '',
            '0111': rTps.response || '',
          });
          const d = decoded.decoded;
          if (d.engine_rpm !== undefined) setGaugeRpm(d.engine_rpm);
          if (d.speed_kmh !== undefined) setGaugeSpeed(Math.round(d.speed_kmh));
          if (d.engine_temp_c !== undefined) setGaugeTemp(d.engine_temp_c);
          if (d.tps_throttle_percent !== undefined) setGaugeTps(Math.round(d.tps_throttle_percent));

          if (autoSync) {
            await MotecApi.ingestTelemetry(backendUrl, {
              vehicle_id: selectedVehicleId,
              battery_voltage_v: battVal,
              ...d,
            });
          }
        } catch (pollErr) {
          logTerm(
            `WiFi poll skip: ${pollErr instanceof Error ? pollErr.message : 'timeout'}`,
            'error'
          );
        }
      }, 1000);
    } catch (err) {
      setSteps({ port: 'idle', reset: 'idle', protocol: 'idle', battery: 'idle', pids: 'idle' });
      const msg = err instanceof Error ? err.message : 'Gagal terhubung ke ELM327 WiFi';
      logTerm(msg, 'error');
      Alert.alert('Koneksi WiFi Gagal', msg);
    }
  }

  // --------------------------------------------------------------------------
  // 3. DEMO SIMULATION MODE
  // --------------------------------------------------------------------------
  function toggleDemoMode() {
    if (isConnected && activeModeLabel === 'Mode Demo') {
      stopActiveConnections();
      logTerm('Mode simulasi virtual dihentikan.');
      return;
    }

    stopActiveConnections();
    setIsConnected(true);
    setActiveModeLabel('Mode Demo');
    setAdapterTitle('ELM327 Virtual (Demo Mode)');
    setAdapterSub('Menghasilkan respons hex OBD-II real-time.');
    setProtocolText('ISO 15765-4 (CAN 11/500)');
    setBatteryV('14.2 V');
    setEcuStatusText('ECU Normal (OK)');
    setSteps({
      port: 'done',
      reset: 'done',
      protocol: 'done',
      battery: 'done',
      pids: 'done',
    });
    logTerm('Mode simulasi virtual ELM327 aktif.');

    pollTimerRef.current = setInterval(async () => {
      demoTickRef.current += 0.15;
      const t = demoTickRef.current;
      const rpm = Math.round(1800 + Math.sin(t) * 1200 + Math.random() * 80);
      const spd = Math.round(Math.max(0, (rpm - 1500) * 0.035));
      const ect = Math.round(84 + Math.sin(t * 0.2) * 4);
      const tps = Math.round(Math.max(0, Math.sin(t) * 40));

      setGaugeRpm(rpm);
      setGaugeSpeed(spd);
      setGaugeTemp(ect);
      setGaugeTps(tps);

      if (autoSync && selectedVehicleId) {
        try {
          await MotecApi.ingestTelemetry(backendUrl, {
            vehicle_id: selectedVehicleId,
            engine_rpm: rpm,
            speed_kmh: spd,
            engine_temp_c: ect,
            tps_throttle_percent: tps,
            battery_voltage_v: 14.1,
            odometer_km: vehicle?.current_odometer_km ?? 1000,
          });
        } catch {
          // Ignore transient sync error
        }
      }
    }, 600);
  }

  // --------------------------------------------------------------------------
  // RAW COMMANDS, MODE 03 DTC SCAN & MODE 04 CLEAR
  // --------------------------------------------------------------------------
  async function sendRawCommand(rawCmd: string) {
    const cmd = rawCmd.trim().toUpperCase();
    if (!cmd) return;

    if (!isConnected) {
      Alert.alert('Belum Terhubung', 'Hubungkan IOT Bridge, WiFi ELM327, atau nyalakan Mode Demo terlebih dahulu.');
      return;
    }

    logTerm(cmd, 'tx');

    if (activeModeLabel === 'Mode Demo') {
      const mocks: Record<string, string> = {
        ATZ: 'ELM327 v1.5',
        ATI: 'ELM327 v1.5 OBDII',
        ATRV: '14.2V',
        ATDP: 'ISO 15765-4 (CAN 11/500)',
        '0100': '41 00 BE 3F B8 11',
        '010C': '41 0C 1A F8',
        '0105': '41 05 7C',
        '03': '43 01 15 05 62',
        '04': '44',
      };
      const resp = mocks[cmd] || 'OK';
      logTerm(resp, 'rx');
      return;
    }

    try {
      if (activeModeLabel.startsWith('IOT Bridge')) {
        const res = await MotecApi.sendIotBridgeCommand(iotBridgeUrl, cmd);
        logTerm(res.response || 'OK', 'rx');
      } else if (activeModeLabel === 'WiFi Proxy') {
        const res = await MotecApi.proxyElm327Wifi(backendUrl, {
          host: wifiHost,
          port: parseInt(wifiPort, 10) || 35000,
          command: cmd,
        });
        logTerm(res.response || 'OK', 'rx');
      }
    } catch (err) {
      logTerm(err instanceof Error ? err.message : 'Error command', 'error');
    }
  }

  async function handleReadDtc() {
    if (!selectedVehicleId) return;
    if (!isConnected) {
      Alert.alert('Belum Terhubung', 'Hubungkan IOT Bridge, WiFi Proxy, atau aktifkan Mode Demo.');
      return;
    }

    logTerm('Mengirim Mode 03 (Scan DTC)...', 'tx');
    try {
      if (activeModeLabel.startsWith('IOT Bridge')) {
        const res = await MotecApi.scanIotBridgeDtc(iotBridgeUrl, selectedVehicleId);
        logTerm(`Respons DTC: ${res.raw}`, 'rx');
        setDtcResults(res.dtc_codes);
        await refreshDetail();
        return;
      }

      let rawResp = '43 01 15 05 62';
      if (activeModeLabel === 'WiFi Proxy') {
        const proxy = await MotecApi.proxyElm327Wifi(backendUrl, {
          host: wifiHost,
          port: parseInt(wifiPort, 10) || 35000,
          command: '03',
        });
        rawResp = proxy.response || '';
      }
      logTerm(`Respons DTC: ${rawResp}`, 'rx');
      const decoded = await MotecApi.decodeElm327(backendUrl, { '03': rawResp });
      const codes = decoded.decoded.dtc_codes || [];
      setDtcResults(codes);
      if (codes.length > 0) {
        await MotecApi.ingestTelemetry(backendUrl, {
          vehicle_id: selectedVehicleId,
          dtc_codes: codes,
        });
        await refreshDetail();
      }
    } catch (err) {
      logTerm(err instanceof Error ? err.message : 'Gagal membaca DTC', 'error');
    }
  }

  function handleClearDtc() {
    if (!selectedVehicleId) return;
    Alert.alert(
      'Reset MIL / Clear DTC (Mode 04)',
      'Perintah Mode 04 akan menghapus kode kesalahan dari memori ECU dan mematikan lampu Check Engine. Lanjutkan?',
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Reset ECU',
          style: 'destructive',
          onPress: async () => {
            logTerm('Mengirim Mode 04 (Clear DTC)...', 'tx');
            try {
              if (activeModeLabel.startsWith('IOT Bridge')) {
                const res = await MotecApi.clearIotBridgeDtc(iotBridgeUrl, selectedVehicleId);
                logTerm(`Clear DTC: ${res.raw}`, 'rx');
              } else {
                if (activeModeLabel === 'WiFi Proxy') {
                  const res = await MotecApi.proxyElm327Wifi(backendUrl, {
                    host: wifiHost,
                    port: parseInt(wifiPort, 10) || 35000,
                    command: '04',
                  });
                  logTerm(`Clear DTC: ${res.response || '44'}`, 'rx');
                }
                await MotecApi.clearDtc(backendUrl, selectedVehicleId);
              }
              setDtcResults([]);
              await refreshDetail();
              Alert.alert('Sukses', 'Kode DTC berhasil dihapus dari ECU dan MOTEC!');
            } catch (err) {
              logTerm(err instanceof Error ? err.message : 'Gagal clear DTC', 'error');
            }
          },
        },
      ]
    );
  }

  const displayDtcs = dtcResults.length > 0 ? dtcResults : activeDtcs.map((d) => d.code);

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.pageTitle}>🔌 KONEKTOR ELM327 OBD-II &amp; IOT BRIDGE</Text>
      <Text style={styles.pageSub}>
        Hubungkan scanner ELM327 via Python IOT Bridge, WiFi Proxy, atau Mode Demo
      </Text>

      {/* HARDWARE STATUS BANNER */}
      <GlassCard>
        <View style={styles.bannerTop}>
          <View
            style={[
              styles.statusAvatar,
              {
                borderColor: isConnected ? COLORS.greenOk : COLORS.redCrit,
                backgroundColor: isConnected
                  ? 'rgba(0, 230, 118, 0.15)'
                  : 'rgba(255, 42, 85, 0.15)',
              },
            ]}
          >
            <Text style={{ fontSize: 24 }}>{isConnected ? '✅' : '🔌'}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.bannerLabel}>STATUS HARDWARE SCANNER</Text>
            <Text
              style={[
                styles.bannerTitle,
                { color: isConnected ? COLORS.greenOk : COLORS.redCrit },
              ]}
            >
              {adapterTitle}
            </Text>
            <Text style={styles.bannerSub}>{adapterSub}</Text>
          </View>
        </View>

        <View style={styles.pillRow}>
          <View style={styles.pill}>
            <Text style={styles.pillLabel}>VOLTASE AKI</Text>
            <Text style={[styles.pillVal, { color: COLORS.cyanGlow }]}>{batteryV}</Text>
          </View>
          <View style={styles.pill}>
            <Text style={styles.pillLabel}>PROTOKOL ECU</Text>
            <Text style={styles.pillVal} numberOfLines={1}>
              {protocolText}
            </Text>
          </View>
          <View style={styles.pill}>
            <Text style={styles.pillLabel}>STATUS ECU</Text>
            <Text
              style={[
                styles.pillVal,
                { color: isConnected ? COLORS.greenOk : COLORS.amberWarn },
              ]}
            >
              {ecuStatusText}
            </Text>
          </View>
        </View>
      </GlassCard>

      {/* CONNECTION CONFIG */}
      <GlassCard
        icon="⚙️"
        title="KONFIGURASI KONEKSI"
        rightSlot={<Badge label={activeModeLabel} variant={isConnected ? 'success' : 'info'} />}
      >
        <View style={styles.tabRow}>
          {(
            [
              ['iot', '🐍 IOT Bridge'],
              ['wifi', '🌐 WiFi'],
              ['demo', '🧪 Demo'],
              ['ble', '📶 BLE Info'],
            ] as [ConnectionMethod, string][]
          ).map(([key, label]) => (
            <TouchableOpacity
              key={key}
              style={[styles.tabChip, method === key && styles.tabChipActive]}
              onPress={() => setMethod(key)}
            >
              <Text style={[styles.tabChipText, method === key && styles.tabChipTextActive]}>
                {label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {method === 'iot' && (
          <View style={styles.methodBody}>
            <Text style={styles.infoNote}>
              Terhubung ke script{' '}
              <Text style={{ color: COLORS.cyanGlow, fontWeight: '700' }}>
                IOT/motec_elm327_bridge.py
              </Text>{' '}
              yang menjalankan port USB/Bluetooth COM atau WiFi di PC/Raspberry Pi.
            </Text>
            <Text style={styles.urlLine}>Target Bridge: {iotBridgeUrl}</Text>
            <View style={styles.rowBtns}>
              <TouchableOpacity style={styles.btnPrimary} onPress={connectIotBridge}>
                <Text style={styles.btnPrimaryText}>🔗 Hubungkan IOT Bridge</Text>
              </TouchableOpacity>
              {isConnected ? (
                <TouchableOpacity style={styles.btnDangerSm} onPress={stopActiveConnections}>
                  <Text style={styles.btnDangerText}>✖ Putus</Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  style={styles.btnOutlineSm}
                  onPress={() => router.push('/settings')}
                >
                  <Text style={styles.btnOutlineText}>⚙️ Ubah IP</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        )}

        {method === 'wifi' && (
          <View style={styles.methodBody}>
            <Text style={styles.infoNote}>
              Menghubungkan adapter ELM327 WiFi melalui proxy TCP Backend ({backendUrl}).
            </Text>
            <View style={styles.wifiRow}>
              <TextInput
                style={[styles.input, { flex: 2 }]}
                value={wifiHost}
                onChangeText={setWifiHost}
                placeholder="192.168.0.10"
                placeholderTextColor={COLORS.textDim}
              />
              <TextInput
                style={[styles.input, { flex: 1 }]}
                value={wifiPort}
                onChangeText={setWifiPort}
                keyboardType="numeric"
                placeholder="35000"
                placeholderTextColor={COLORS.textDim}
              />
            </View>
            <View style={styles.rowBtns}>
              <TouchableOpacity style={styles.btnPrimary} onPress={connectWifiProxy}>
                <Text style={styles.btnPrimaryText}>🌐 Hubungkan ELM327 WiFi</Text>
              </TouchableOpacity>
              {isConnected && (
                <TouchableOpacity style={styles.btnDangerSm} onPress={stopActiveConnections}>
                  <Text style={styles.btnDangerText}>✖ Putus</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        )}

        {method === 'demo' && (
          <View style={styles.methodBody}>
            <Text style={styles.infoNote}>
              Simulasi aliran data OBD-II (RPM, Speed, ECT, TPS, DTC) langsung dari aplikasi mobile
              tanpa hardware fisik.
            </Text>
            <TouchableOpacity
              style={
                isConnected && activeModeLabel === 'Mode Demo'
                  ? styles.btnDangerFull
                  : styles.btnPrimary
              }
              onPress={toggleDemoMode}
            >
              <Text
                style={
                  isConnected && activeModeLabel === 'Mode Demo'
                    ? styles.btnDangerText
                    : styles.btnPrimaryText
                }
              >
                {isConnected && activeModeLabel === 'Mode Demo'
                  ? '⏹️ Hentikan Simulasi OBD-II'
                  : '🧪 Mulai Simulasi OBD-II'}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {method === 'ble' && (
          <View style={styles.methodBody}>
            <Text style={styles.infoNote}>
              Koneksi Bluetooth Low Energy (BLE) langsung dari HP ke dongle OBD-II membutuhkan
              modul native BLE (EAS / Development Build seperti `react-native-ble-plx`), tidak
              tersedia di Expo Go standar. Untuk saat ini, gunakan{' '}
              <Text style={{ color: COLORS.cyanGlow, fontWeight: '700' }}>IOT Bridge</Text> atau{' '}
              <Text style={{ color: COLORS.cyanGlow, fontWeight: '700' }}>ELM327 WiFi</Text>.
            </Text>
          </View>
        )}

        <View style={styles.syncRow}>
          <Text style={styles.syncLabel}>Sinkronkan ke MOTEC Real-Time</Text>
          <Switch
            value={autoSync}
            onValueChange={setAutoSync}
            trackColor={{ false: '#334155', true: COLORS.cyanDim }}
            thumbColor={autoSync ? COLORS.cyanGlow : '#94a3b8'}
          />
        </View>

        <Text style={styles.handshakeHeader}>ALUR HANDSHAKE PROTOKOL ELM327</Text>
        {[
          ['port', '1. Pembukaan Koneksi / Bridge'],
          ['reset', '2. Reset Adapter (ATZ / ATE0 / ATL0)'],
          ['protocol', '3. Negosiasi Protokol ECU (ATSP / ATDP)'],
          ['battery', '4. Baca Voltase Sistem Aki (ATRV)'],
          ['pids', '5. Sinkronisasi Data Sensor ECU (Mode 01)'],
        ].map(([key, label]) => {
          const st = steps[key];
          const dotColor =
            st === 'done'
              ? COLORS.greenOk
              : st === 'active'
              ? COLORS.cyanGlow
              : COLORS.textDim;
          return (
            <View key={key} style={styles.stepRow}>
              <View style={[styles.stepDot, { backgroundColor: dotColor }]} />
              <Text style={[styles.stepText, { color: st === 'done' ? COLORS.greenOk : COLORS.textMuted }]}>
                {label}
              </Text>
            </View>
          );
        })}
      </GlassCard>

      {/* LIVE MODE 01 GAUGES */}
      <GlassCard icon="📊" title="MONITOR LIVE DATA SENSOR ECU (MODE 01)">
        <View style={styles.gaugeGrid}>
          <View style={styles.gaugeTile}>
            <Text style={styles.gaugeLabel}>RPM MESIN [010C]</Text>
            <Text style={styles.gaugeVal}>{gaugeRpm.toLocaleString()}</Text>
          </View>
          <View style={styles.gaugeTile}>
            <Text style={styles.gaugeLabel}>KECEPATAN [010D]</Text>
            <Text style={[styles.gaugeVal, { color: COLORS.cyanGlow }]}>{gaugeSpeed} km/h</Text>
          </View>
          <View style={styles.gaugeTile}>
            <Text style={styles.gaugeLabel}>SUHU / ECT [0105]</Text>
            <Text
              style={[
                styles.gaugeVal,
                { color: (gaugeTemp ?? 85) > 105 ? COLORS.redCrit : COLORS.greenOk },
              ]}
            >
              {gaugeTemp !== null ? `${gaugeTemp} °C` : '--'}
            </Text>
          </View>
          <View style={styles.gaugeTile}>
            <Text style={styles.gaugeLabel}>BUKAAN GAS [0111]</Text>
            <Text style={[styles.gaugeVal, { color: COLORS.amberWarn }]}>{gaugeTps}%</Text>
          </View>
        </View>

        <View style={styles.rowBtns}>
          <TouchableOpacity style={styles.btnOutlineFlex} onPress={handleReadDtc}>
            <Text style={styles.btnOutlineText}>🔍 Scan DTC (Mode 03)</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.btnDangerFlex} onPress={handleClearDtc}>
            <Text style={styles.btnDangerText}>🧹 Clear DTC (Mode 04)</Text>
          </TouchableOpacity>
        </View>
      </GlassCard>

      {/* DTC RESULTS */}
      <GlassCard
        icon="⚠️"
        title="HASIL PEMINDAIAN DTC DARI ECU"
        rightSlot={
          <Badge
            label={`${displayDtcs.length} Kode`}
            variant={displayDtcs.length > 0 ? 'danger' : 'success'}
          />
        }
      >
        {displayDtcs.length === 0 ? (
          <Text style={styles.dtcClean}>
            ✅ ECU Bersih dari Kode Gangguan. Tekan Scan DTC (Mode 03) untuk memeriksa memori ECU.
          </Text>
        ) : (
          displayDtcs.map((code) => (
            <View key={code} style={styles.dtcResultRow}>
              <Text style={styles.dtcResultCode}>{code}</Text>
              <Badge label="MIL AKTIF" variant="danger" />
            </View>
          ))
        )}
      </GlassCard>

      {/* INTERACTIVE TERMINAL */}
      <GlassCard
        icon="💻"
        title="TERMINAL RAW ELM327 AT COMMANDS"
        rightSlot={
          <TouchableOpacity onPress={() => setTermLogs(['[SISTEM] Terminal dibersihkan.'])}>
            <Text style={{ color: COLORS.cyanGlow, fontSize: 12, fontWeight: '700' }}>
              Bersihkan
            </Text>
          </TouchableOpacity>
        }
      >
        <View style={styles.macroWrap}>
          {QUICK_MACROS.map((cmd) => (
            <TouchableOpacity
              key={cmd}
              style={styles.macroChip}
              onPress={() => sendRawCommand(cmd)}
            >
              <Text style={styles.macroText}>{cmd}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.terminalBox}>
          {termLogs.slice(-12).map((line, i) => (
            <Text key={i} style={styles.terminalLine}>
              {line}
            </Text>
          ))}
        </View>

        <View style={styles.termInputRow}>
          <TextInput
            style={[styles.input, { flex: 1 }]}
            placeholder="Perintah AT / PID (misal: ATRV, 010C)"
            placeholderTextColor={COLORS.textDim}
            autoCapitalize="characters"
            value={cmdInput}
            onChangeText={setCmdInput}
          />
          <TouchableOpacity
            style={styles.btnSendCmd}
            onPress={() => {
              const c = cmdInput.trim();
              if (!c) return;
              setCmdInput('');
              sendRawCommand(c);
            }}
          >
            <Text style={styles.btnPrimaryText}>🚀 Kirim</Text>
          </TouchableOpacity>
        </View>
      </GlassCard>

      {/* MOTORCYCLE ADAPTER PINOUT GUIDE */}
      <GlassCard icon="📖" title="PANDUAN KABEL ADAPTER SOKET MOTOR KE OBD-II 16-PIN">
        <View style={styles.pinoutBlock}>
          <Text style={styles.pinoutTitle}>🔴 Standar Euro 5 (Soket Merah 6-Pin, 2021+)</Text>
          <Text style={styles.pinoutItem}>• Pin 1: CAN High → Pin 6 OBD-II</Text>
          <Text style={styles.pinoutItem}>• Pin 2: CAN Low → Pin 14 OBD-II</Text>
          <Text style={styles.pinoutItem}>• Pin 3: K-Line → Pin 7 OBD-II</Text>
          <Text style={styles.pinoutItem}>• Pin 4: Ground → Pin 4 &amp; 5 OBD-II</Text>
          <Text style={styles.pinoutItem}>• Pin 5: +12V Baterai → Pin 16 OBD-II</Text>
        </View>
        <View style={styles.pinoutBlock}>
          <Text style={styles.pinoutTitle}>🔴 Honda DLC 4-Pin (Soket Merah)</Text>
          <Text style={styles.pinoutItem}>• Oranye/Hitam: K-Line → Pin 7 OBD-II</Text>
          <Text style={styles.pinoutItem}>• Hijau: Ground → Pin 4 &amp; 5 OBD-II</Text>
          <Text style={styles.pinoutItem}>• Merah/Kuning: +12V DC → Pin 16 OBD-II</Text>
        </View>
        <View style={styles.pinoutBlock}>
          <Text style={styles.pinoutTitle}>⚪ Yamaha 4-Pin (Soket Putih)</Text>
          <Text style={styles.pinoutItem}>• Biru: K-Line → Pin 7 OBD-II</Text>
          <Text style={styles.pinoutItem}>• Hitam: Ground → Pin 4 &amp; 5 OBD-II</Text>
          <Text style={styles.pinoutItem}>• Merah: +12V Baterai → Pin 16 OBD-II</Text>
        </View>
      </GlassCard>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bgPrimary },
  content: { padding: 14, paddingBottom: 32 },
  pageTitle: { color: COLORS.white, fontSize: 17, fontWeight: '800' },
  pageSub: { color: COLORS.textMuted, fontSize: 12, marginTop: 3, marginBottom: 14 },
  bannerTop: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 14 },
  statusAvatar: {
    width: 54,
    height: 54,
    borderRadius: 27,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerLabel: { color: COLORS.textMuted, fontSize: 10, fontWeight: '800', letterSpacing: 0.8 },
  bannerTitle: { fontSize: 16, fontWeight: '800', marginVertical: 2 },
  bannerSub: { color: COLORS.textMuted, fontSize: 12 },
  pillRow: { flexDirection: 'row', gap: 8 },
  pill: {
    flex: 1,
    backgroundColor: COLORS.bgSurfaceElevated,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: 10,
    alignItems: 'center',
  },
  pillLabel: { color: COLORS.textMuted, fontSize: 9, fontWeight: '700' },
  pillVal: { color: COLORS.white, fontSize: 12, fontWeight: '800', marginTop: 4 },
  tabRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 14 },
  tabChip: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    backgroundColor: COLORS.bgSurfaceElevated,
  },
  tabChipActive: { backgroundColor: COLORS.cyanGlow, borderColor: COLORS.cyanGlow },
  tabChipText: { color: COLORS.textMain, fontSize: 11, fontWeight: '700' },
  tabChipTextActive: { color: '#060911' },
  methodBody: { marginBottom: 14 },
  infoNote: { color: COLORS.textMuted, fontSize: 12, lineHeight: 18, marginBottom: 10 },
  urlLine: { color: COLORS.cyanGlow, fontSize: 12, fontWeight: '700', marginBottom: 10 },
  wifiRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  rowBtns: { flexDirection: 'row', gap: 8 },
  btnPrimary: {
    flex: 1,
    backgroundColor: COLORS.cyanGlow,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
  },
  btnPrimaryText: { color: '#060911', fontWeight: '800', fontSize: 12 },
  btnOutlineSm: {
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: 10,
    paddingHorizontal: 14,
    justifyContent: 'center',
    backgroundColor: COLORS.bgSurfaceElevated,
  },
  btnOutlineFlex: {
    flex: 1,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    backgroundColor: COLORS.bgSurfaceElevated,
  },
  btnOutlineText: { color: COLORS.textMain, fontWeight: '700', fontSize: 12 },
  btnDangerSm: {
    backgroundColor: COLORS.redCrit,
    borderRadius: 10,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  btnDangerFull: {
    backgroundColor: COLORS.redCrit,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
  },
  btnDangerFlex: {
    flex: 1,
    backgroundColor: COLORS.redCrit,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
  },
  btnDangerText: { color: COLORS.white, fontWeight: '800', fontSize: 12 },
  syncRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: COLORS.borderSubtle,
    marginBottom: 12,
  },
  syncLabel: { color: COLORS.white, fontSize: 13, fontWeight: '700' },
  handshakeHeader: {
    color: COLORS.textMuted,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
    marginBottom: 8,
  },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  stepDot: { width: 8, height: 8, borderRadius: 4 },
  stepText: { fontSize: 12, fontWeight: '600' },
  gaugeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  gaugeTile: {
    width: '48.5%',
    backgroundColor: COLORS.bgSurfaceElevated,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: 12,
    alignItems: 'center',
  },
  gaugeLabel: { color: COLORS.textMuted, fontSize: 10, fontWeight: '700' },
  gaugeVal: { color: COLORS.white, fontSize: 22, fontWeight: '800', marginTop: 4 },
  dtcClean: { color: COLORS.greenOk, fontSize: 12, lineHeight: 18 },
  dtcResultRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: COLORS.bgSurfaceElevated,
    borderLeftWidth: 4,
    borderLeftColor: COLORS.redCrit,
    borderRadius: 8,
    padding: 12,
    marginBottom: 8,
  },
  dtcResultCode: { color: COLORS.redCrit, fontSize: 16, fontWeight: '800' },
  macroWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 },
  macroChip: {
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    backgroundColor: COLORS.bgSurfaceElevated,
    borderRadius: 6,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  macroText: { color: COLORS.cyanGlow, fontSize: 11, fontWeight: '700' },
  terminalBox: {
    backgroundColor: '#060910',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: 10,
    minHeight: 130,
    marginBottom: 10,
  },
  terminalLine: { color: '#a5f3fc', fontSize: 11, lineHeight: 17 },
  termInputRow: { flexDirection: 'row', gap: 8 },
  input: {
    backgroundColor: COLORS.bgSurfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: 10,
    color: COLORS.white,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
  },
  btnSendCmd: {
    backgroundColor: COLORS.cyanGlow,
    borderRadius: 10,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  pinoutBlock: {
    backgroundColor: COLORS.bgSurfaceElevated,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    padding: 12,
    marginBottom: 10,
  },
  pinoutTitle: { color: COLORS.white, fontSize: 13, fontWeight: '800', marginBottom: 4 },
  pinoutItem: { color: COLORS.textMuted, fontSize: 12, lineHeight: 18 },
});
