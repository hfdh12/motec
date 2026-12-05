import React from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { COLORS } from '@/constants/theme';
import { MotecProvider } from '@/context/MotecContext';

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <MotecProvider>
        <StatusBar style="light" />
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: COLORS.bgPrimary },
            headerTintColor: COLORS.white,
            headerTitleStyle: { fontWeight: '800', fontSize: 16 },
            contentStyle: { backgroundColor: COLORS.bgPrimary },
          }}
        >
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen
            name="simulator"
            options={{ title: '🧪 Virtual ECU Simulator' }}
          />
          <Stack.Screen
            name="maintenance"
            options={{ title: '🔧 Buku Riwayat Servis' }}
          />
          <Stack.Screen
            name="settings"
            options={{ title: '⚙️ Pengaturan Server & IOT' }}
          />
        </Stack>
      </MotecProvider>
    </SafeAreaProvider>
  );
}
