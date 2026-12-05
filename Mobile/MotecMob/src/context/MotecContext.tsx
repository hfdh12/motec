import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  DEFAULT_BACKEND_URL,
  DEFAULT_IOT_BRIDGE_URL,
  getBackendCandidateUrls,
  MotecApi,
  normalizeBaseUrl,
} from '@/services/api';
import { VehicleDetailResponse, VehicleListItem } from '@/types/motec';

const KEY_BACKEND_URL = '@motec/backend_url';
const KEY_IOT_URL = '@motec/iot_bridge_url';
const KEY_VEHICLE_ID = '@motec/selected_vehicle_id';

export type ConnectionStatus = 'online' | 'connecting' | 'offline';

interface MotecContextValue {
  backendUrl: string;
  iotBridgeUrl: string;
  vehicles: VehicleListItem[];
  selectedVehicleId: number | null;
  vehicleDetail: VehicleDetailResponse | null;
  connectionStatus: ConnectionStatus;
  loading: boolean;
  errorMessage: string | null;
  selectVehicle: (id: number) => Promise<void>;
  refreshAll: () => Promise<void>;
  refreshDetail: () => Promise<void>;
  updateServerUrls: (urls: { backendUrl: string; iotBridgeUrl: string }) => Promise<void>;
}

const MotecContext = createContext<MotecContextValue | null>(null);

export function MotecProvider({ children }: { children: React.ReactNode }) {
  const [backendUrl, setBackendUrl] = useState(DEFAULT_BACKEND_URL);
  const [iotBridgeUrl, setIotBridgeUrl] = useState(DEFAULT_IOT_BRIDGE_URL);
  const [vehicles, setVehicles] = useState<VehicleListItem[]>([]);
  const [selectedVehicleId, setSelectedVehicleId] = useState<number | null>(null);
  const [vehicleDetail, setVehicleDetail] = useState<VehicleDetailResponse | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connecting');
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [hasCustomBackend, setHasCustomBackend] = useState(false);

  const appStateRef = useRef<string>(AppState.currentState ?? 'active');
  const activeDetailRequestRef = useRef(false);

  // Load persisted settings
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [savedBackend, savedIot, savedVehicleId] = await Promise.all([
          AsyncStorage.getItem(KEY_BACKEND_URL),
          AsyncStorage.getItem(KEY_IOT_URL),
          AsyncStorage.getItem(KEY_VEHICLE_ID),
        ]);
        if (!mounted) return;
        if (savedBackend) {
          setBackendUrl(normalizeBaseUrl(savedBackend));
          setHasCustomBackend(true);
        }
        if (savedIot) setIotBridgeUrl(normalizeBaseUrl(savedIot));
        if (savedVehicleId) {
          const parsed = parseInt(savedVehicleId, 10);
          if (!Number.isNaN(parsed) && parsed > 0) setSelectedVehicleId(parsed);
        }
      } finally {
        if (mounted) setReady(true);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const refreshDetail = useCallback(
    async (overrideId?: number, overrideUrl?: string) => {
      const targetId = overrideId ?? selectedVehicleId;
      const targetUrl = overrideUrl ?? backendUrl;
      if (!targetId || activeDetailRequestRef.current) return;

      activeDetailRequestRef.current = true;
      try {
        const detail = await MotecApi.getVehicleDetail(targetUrl, targetId);
        setVehicleDetail(detail);
        setConnectionStatus('online');
        setErrorMessage(null);
      } catch (err) {
        setConnectionStatus('offline');
        setErrorMessage(err instanceof Error ? err.message : 'Gagal menghubungi Backend');
      } finally {
        activeDetailRequestRef.current = false;
      }
    },
    [backendUrl, selectedVehicleId]
  );

  const resolveAndFetchVehicles = useCallback(
    async (explicitUrl?: string): Promise<{ resolvedUrl: string; list: VehicleListItem[] }> => {
      if (explicitUrl) {
        const list = await MotecApi.getVehicles(explicitUrl);
        return { resolvedUrl: explicitUrl, list };
      }

      if (hasCustomBackend) {
        const list = await MotecApi.getVehicles(backendUrl);
        return { resolvedUrl: backendUrl, list };
      }

      const candidates = getBackendCandidateUrls();
      let lastErr: unknown = null;
      for (const candidate of candidates) {
        try {
          const list = await MotecApi.getVehicles(candidate, 2500);
          return { resolvedUrl: candidate, list };
        } catch (err) {
          lastErr = err;
        }
      }
      throw lastErr instanceof Error
        ? lastErr
        : new Error('Tidak dapat terhubung ke Backend Laravel');
    },
    [backendUrl, hasCustomBackend]
  );

  const refreshAll = useCallback(
    async (overrideBackendUrl?: string) => {
      setConnectionStatus('connecting');
      setLoading(true);
      try {
        const { resolvedUrl, list } = await resolveAndFetchVehicles(overrideBackendUrl);
        if (resolvedUrl !== backendUrl) {
          setBackendUrl(resolvedUrl);
        }
        setVehicles(list);
        setErrorMessage(null);

        if (list.length === 0) {
          setSelectedVehicleId(null);
          setVehicleDetail(null);
          setConnectionStatus('online');
          return;
        }

        const matched = selectedVehicleId
          ? list.find((v) => v.id === selectedVehicleId)
          : undefined;
        const nextId = matched ? matched.id : list[0].id;
        setSelectedVehicleId(nextId);
        await AsyncStorage.setItem(KEY_VEHICLE_ID, String(nextId));

        const detail = await MotecApi.getVehicleDetail(resolvedUrl, nextId);
        setVehicleDetail(detail);
        setConnectionStatus('online');
      } catch (err) {
        setConnectionStatus('offline');
        setErrorMessage(
          err instanceof Error ? err.message : 'Tidak dapat terhubung ke Backend Laravel'
        );
      } finally {
        setLoading(false);
      }
    },
    [backendUrl, resolveAndFetchVehicles, selectedVehicleId]
  );

  // Initial load once settings are ready
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    (async () => {
      try {
        const { resolvedUrl, list } = await resolveAndFetchVehicles();
        if (cancelled) return;
        if (resolvedUrl !== backendUrl) {
          setBackendUrl(resolvedUrl);
        }
        setVehicles(list);
        setErrorMessage(null);

        if (list.length === 0) {
          setSelectedVehicleId(null);
          setVehicleDetail(null);
          setConnectionStatus('online');
          return;
        }

        const matched = selectedVehicleId
          ? list.find((v) => v.id === selectedVehicleId)
          : undefined;
        const nextId = matched ? matched.id : list[0].id;
        setSelectedVehicleId(nextId);
        await AsyncStorage.setItem(KEY_VEHICLE_ID, String(nextId));

        const detail = await MotecApi.getVehicleDetail(resolvedUrl, nextId);
        if (cancelled) return;
        setVehicleDetail(detail);
        setConnectionStatus('online');
      } catch (err) {
        if (cancelled) return;
        setConnectionStatus('offline');
        setErrorMessage(
          err instanceof Error ? err.message : 'Tidak dapat terhubung ke Backend Laravel'
        );
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  // Foreground real-time telemetry polling loop
  useEffect(() => {
    if (!ready || !selectedVehicleId) return;

    const subscription = AppState.addEventListener('change', (nextState) => {
      appStateRef.current = nextState;
      if (nextState === 'active') {
        refreshDetail();
      }
    });

    const timer = setInterval(() => {
      if (appStateRef.current === 'active') {
        refreshDetail();
      }
    }, 1500);

    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [ready, selectedVehicleId, refreshDetail]);

  const selectVehicle = useCallback(
    async (id: number) => {
      setSelectedVehicleId(id);
      await AsyncStorage.setItem(KEY_VEHICLE_ID, String(id));
      await refreshDetail(id);
    },
    [refreshDetail]
  );

  const updateServerUrls = useCallback(
    async ({ backendUrl: nextBackend, iotBridgeUrl: nextIot }: { backendUrl: string; iotBridgeUrl: string }) => {
      const normalizedBackend = normalizeBaseUrl(nextBackend);
      const normalizedIot = normalizeBaseUrl(nextIot);
      setBackendUrl(normalizedBackend);
      setIotBridgeUrl(normalizedIot);
      setHasCustomBackend(true);
      await Promise.all([
        AsyncStorage.setItem(KEY_BACKEND_URL, normalizedBackend),
        AsyncStorage.setItem(KEY_IOT_URL, normalizedIot),
      ]);
      await refreshAll(normalizedBackend);
    },
    [refreshAll]
  );

  return (
    <MotecContext.Provider
      value={{
        backendUrl,
        iotBridgeUrl,
        vehicles,
        selectedVehicleId,
        vehicleDetail,
        connectionStatus,
        loading,
        errorMessage,
        selectVehicle,
        refreshAll,
        refreshDetail,
        updateServerUrls,
      }}
    >
      {children}
    </MotecContext.Provider>
  );
}

export function useMotec(): MotecContextValue {
  const ctx = useContext(MotecContext);
  if (!ctx) {
    throw new Error('useMotec must be used within a MotecProvider');
  }
  return ctx;
}
