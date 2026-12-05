import React from 'react';
import { StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { VehicleHeaderBar } from '@/components/VehicleHeaderBar';
import { COLORS } from '@/constants/theme';

export default function TabLayout() {
  return (
    <SafeAreaView style={styles.safeRoot} edges={['top']}>
      <VehicleHeaderBar />
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarStyle: styles.tabBar,
          tabBarActiveTintColor: COLORS.cyanGlow,
          tabBarInactiveTintColor: COLORS.textMuted,
          tabBarLabelStyle: styles.tabLabel,
        }}
      >
        <Tabs.Screen
          name="index"
          options={{
            title: 'Dashboard',
            tabBarIcon: ({ color, size }) => (
              <Ionicons
                name="speedometer-outline"
                size={size}
                color={typeof color === 'string' ? color : COLORS.textMuted}
              />
            ),
          }}
        />
        <Tabs.Screen
          name="diagnostics"
          options={{
            title: 'Pengecekan',
            tabBarIcon: ({ color, size }) => (
              <Ionicons
                name="medkit-outline"
                size={size}
                color={typeof color === 'string' ? color : COLORS.textMuted}
              />
            ),
          }}
        />
        <Tabs.Screen
          name="live-hud"
          options={{
            title: 'Live HUD',
            tabBarIcon: ({ color, size }) => (
              <Ionicons
                name="flash-outline"
                size={size}
                color={typeof color === 'string' ? color : COLORS.textMuted}
              />
            ),
          }}
        />
        <Tabs.Screen
          name="dtc-scanner"
          options={{
            title: 'DTC',
            tabBarIcon: ({ color, size }) => (
              <Ionicons
                name="warning-outline"
                size={size}
                color={typeof color === 'string' ? color : COLORS.textMuted}
              />
            ),
          }}
        />
        <Tabs.Screen
          name="elm327"
          options={{
            title: 'ELM327/IOT',
            tabBarIcon: ({ color, size }) => (
              <Ionicons
                name="hardware-chip-outline"
                size={size}
                color={typeof color === 'string' ? color : COLORS.textMuted}
              />
            ),
          }}
        />
      </Tabs>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeRoot: {
    flex: 1,
    backgroundColor: COLORS.bgPrimary,
  },
  tabBar: {
    backgroundColor: 'rgba(10, 14, 23, 0.98)',
    borderTopColor: COLORS.borderSubtle,
    borderTopWidth: 1,
    height: 62,
    paddingBottom: 6,
    paddingTop: 6,
  },
  tabLabel: {
    fontSize: 10,
    fontWeight: '700',
  },
});
