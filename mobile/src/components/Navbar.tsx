import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, CommonActions } from '@react-navigation/native';
import { colors, fontSize } from '../lib/theme';
import { getAuth, clearAuth } from '../lib/auth';

const roleBadgeColors: Record<string, { bg: string; text: string }> = {
  field_worker: { bg: colors.success, text: colors.bg },
  admin: { bg: colors.accent, text: colors.bg },
  pipeline_operator: { bg: colors.warning, text: colors.bg },
};

const roleLabels: Record<string, string> = {
  field_worker: 'Field Worker',
  admin: 'Administrator',
  pipeline_operator: 'Pipeline Op',
};

export default function Navbar() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const auth = getAuth();

  if (!auth) return null;

  const badge = roleBadgeColors[auth.role] ?? { bg: colors.border, text: colors.text };
  const roleLabel = roleLabels[auth.role] ?? auth.role;

  const handleSignOut = async () => {
    await clearAuth();
    navigation.dispatch(
      CommonActions.reset({ index: 0, routes: [{ name: 'Login' }] }),
    );
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top + 8 }]}>
      <View style={styles.left}>
        <Text style={styles.title}>HabitatScan</Text>
        <Text style={styles.subtitle}>Malaria Prevention</Text>
      </View>
      <View style={styles.right}>
        <View style={styles.userInfo}>
          <Text style={styles.name} numberOfLines={1}>{auth.name}</Text>
          <View style={[styles.roleBadge, { backgroundColor: badge.bg }]}>
            <Text style={[styles.roleText, { color: badge.text }]}>{roleLabel}</Text>
          </View>
        </View>
        <TouchableOpacity onPress={handleSignOut} style={styles.signOut}>
          <Text style={styles.signOutText}>Sign Out</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingHorizontal: 16,
    paddingBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  left: {},
  title: { color: colors.text, fontSize: fontSize.lg, fontWeight: '700' },
  subtitle: { color: colors.textMuted, fontSize: fontSize.xs, marginTop: 1 },
  right: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  userInfo: { alignItems: 'flex-end' },
  name: { color: colors.text, fontSize: fontSize.sm, maxWidth: 100 },
  roleBadge: { borderRadius: 4, paddingHorizontal: 6, paddingVertical: 2, marginTop: 2 },
  roleText: { fontSize: fontSize.xs, fontWeight: '700' },
  signOut: { paddingHorizontal: 8, paddingVertical: 6 },
  signOutText: { color: colors.textMuted, fontSize: fontSize.sm },
});
