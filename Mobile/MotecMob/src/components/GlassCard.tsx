import React from 'react';
import { StyleSheet, Text, View, ViewStyle } from 'react-native';
import { COLORS } from '@/constants/theme';

interface GlassCardProps {
  title?: string;
  icon?: string;
  rightSlot?: React.ReactNode;
  children: React.ReactNode;
  style?: ViewStyle;
  bodyStyle?: ViewStyle;
  headerBg?: string;
}

export function GlassCard({
  title,
  icon,
  rightSlot,
  children,
  style,
  bodyStyle,
  headerBg,
}: GlassCardProps) {
  return (
    <View style={[styles.card, style]}>
      {(title || rightSlot) && (
        <View style={[styles.header, headerBg ? { backgroundColor: headerBg } : null]}>
          <View style={styles.titleRow}>
            {icon ? <Text style={styles.icon}>{icon}</Text> : null}
            {title ? <Text style={styles.title}>{title}</Text> : null}
          </View>
          {rightSlot ? <View>{rightSlot}</View> : null}
        </View>
      )}
      <View style={[styles.body, bodyStyle]}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: 16,
    overflow: 'hidden',
    marginBottom: 16,
  },
  header: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderSubtle,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  icon: {
    fontSize: 16,
  },
  title: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textMain,
    letterSpacing: 0.4,
    flexShrink: 1,
  },
  body: {
    padding: 16,
  },
});
