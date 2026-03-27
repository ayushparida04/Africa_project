import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { colors } from '../lib/theme';

interface StatusBadgeProps {
  status: string;
  size?: 'sm' | 'md';
}

const statusColors: Record<string, { bg: string; text: string }> = {
  pending: { bg: 'rgba(248,81,73,0.2)', text: colors.danger },
  in_progress: { bg: 'rgba(210,153,34,0.2)', text: colors.warning },
  treated: { bg: 'rgba(63,185,80,0.2)', text: colors.success },
  completed: { bg: 'rgba(63,185,80,0.2)', text: colors.success },
  running: { bg: 'rgba(88,166,255,0.2)', text: colors.accent },
  failed: { bg: 'rgba(248,81,73,0.2)', text: colors.danger },
  present: { bg: 'rgba(63,185,80,0.2)', text: colors.success },
  absent: { bg: 'rgba(248,81,73,0.2)', text: colors.danger },
};

const labels: Record<string, string> = {
  in_progress: 'In Progress',
};

export default function StatusBadge({ status, size = 'sm' }: StatusBadgeProps) {
  const c = statusColors[status] ?? { bg: 'rgba(139,148,158,0.2)', text: colors.textMuted };
  const label = labels[status] ?? status.charAt(0).toUpperCase() + status.slice(1);
  const fontSize = size === 'sm' ? 11 : 13;
  const paddingH = size === 'sm' ? 8 : 10;
  const paddingV = size === 'sm' ? 3 : 5;

  return (
    <View style={[styles.badge, { backgroundColor: c.bg, paddingHorizontal: paddingH, paddingVertical: paddingV }]}>
      <Text style={[styles.text, { color: c.text, fontSize }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { borderRadius: 6, alignSelf: 'flex-start' },
  text: { fontWeight: '700' },
});
