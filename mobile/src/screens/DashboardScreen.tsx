import React, { useState, useEffect } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, RefreshControl,
} from 'react-native';
import Navbar from '../components/Navbar';
import StatusBadge from '../components/StatusBadge';
import { colors, fontSize, spacing } from '../lib/theme';
import type { Habitat } from '../lib/mockData';
import { mockWeeklyStats, calculateSummaryStats, getStatusBreakdown } from '../lib/mockData';
import { getAllHabitats, loadHabitats } from '../lib/habitatStore';
import { fetchAdminStats, type AdminStats } from '../lib/api';

export default function DashboardScreen() {
  const [habitats, setHabitats] = useState<Habitat[]>(getAllHabitats());
  const [refreshing, setRefreshing] = useState(false);
  const [apiStats, setApiStats] = useState<AdminStats | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState('all');

  const localStats = calculateSummaryStats(habitats);
  const stats = apiStats
    ? {
        total: apiStats.total_targets,
        cleared: apiStats.targets_by_status.treated + apiStats.targets_by_status.cleared,
        in_progress: 0,
        pending: apiStats.targets_by_status.pending,
        fpr: 8.3,
      }
    : localStats;
  const breakdown = getStatusBreakdown(habitats);

  const refresh = async () => {
    setRefreshing(true);
    const [fresh] = await Promise.all([
      loadHabitats(),
      fetchAdminStats().then(setApiStats).catch(() => {}),
    ]);
    setHabitats(fresh);
    setRefreshing(false);
  };

  useEffect(() => { refresh(); }, []);

  const filtered = habitats.filter((h) => filterStatus === 'all' || h.status === filterStatus);

  return (
    <View style={styles.root}>
      <Navbar />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.accent} />}
      >
        <Text style={styles.heading}>Dashboard Overview</Text>

        {/* Stats cards */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.statsRow}>
          <StatCard label="Total" value={stats.total} color={colors.text} />
          <StatCard label="Cleared" value={stats.cleared} color={colors.success} />
          <StatCard label="In Progress" value={stats.in_progress} color={colors.warning} />
          <StatCard label="Pending" value={stats.pending} color={colors.danger} />
          <StatCard label="FPR" value={`${stats.fpr}%`} color={colors.text} />
        </ScrollView>

        {/* Status Breakdown - simple bar chart */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Status Breakdown</Text>
          {breakdown.map((item) => {
            const barColor =
              item.name === 'Treated' ? colors.success
              : item.name === 'In Progress' ? colors.warning
              : colors.danger;
            return (
              <View key={item.name} style={styles.barRow}>
                <Text style={styles.barLabel}>{item.name}</Text>
                <View style={styles.barTrack}>
                  <View style={[styles.barFill, { width: `${item.percentage}%`, backgroundColor: barColor }]} />
                </View>
                <Text style={styles.barValue}>{item.percentage}%</Text>
              </View>
            );
          })}
        </View>

        {/* Weekly trend - mini bar chart */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Weekly Detections</Text>
          <View style={styles.weeklyChart}>
            {mockWeeklyStats.map((w) => {
              const maxVal = Math.max(...mockWeeklyStats.map((s) => s.detected));
              const height = (w.detected / maxVal) * 100;
              return (
                <View key={w.week} style={styles.weeklyBarCol}>
                  <Text style={styles.weeklyBarVal}>{w.detected}</Text>
                  <View style={[styles.weeklyBar, { height: `${height}%` }]} />
                  <Text style={styles.weeklyBarLabel}>{w.week}</Text>
                </View>
              );
            })}
          </View>
        </View>

        {/* Filter */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Habitat Data</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
            {['all', 'pending', 'in_progress', 'treated'].map((f) => (
              <TouchableOpacity
                key={f}
                style={[styles.filterChip, filterStatus === f && styles.filterChipActive]}
                onPress={() => setFilterStatus(f)}
              >
                <Text style={[styles.filterChipText, filterStatus === f && styles.filterChipTextActive]}>
                  {f === 'all' ? 'All' : f === 'in_progress' ? 'In Progress' : f.charAt(0).toUpperCase() + f.slice(1)}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          {filtered.map((h) => (
            <TouchableOpacity
              key={h.id}
              style={styles.tableRow}
              onPress={() => setExpandedId(expandedId === h.id ? null : h.id)}
              activeOpacity={0.7}
            >
              <View style={styles.tableRowMain}>
                <Text style={styles.tableId}>{h.id}</Text>
                <View style={styles.tableRight}>
                  <Text style={[styles.tableProb, {
                    color: h.probability >= 85 ? colors.danger : colors.warning,
                  }]}>{h.probability}%</Text>
                  <StatusBadge status={h.status} />
                </View>
              </View>
              {expandedId === h.id && (
                <View style={styles.expandedRow}>
                  <Text style={styles.expandedLabel}>Coordinates</Text>
                  <Text style={styles.expandedValue}>
                    {h.coordinates.lat.toFixed(6)}, {h.coordinates.lng.toFixed(6)}
                  </Text>
                  <Text style={styles.expandedLabel}>Team</Text>
                  <Text style={styles.expandedValue}>{h.assigned_team}</Text>
                  <Text style={styles.expandedLabel}>Notes</Text>
                  <Text style={styles.expandedValue}>{h.notes || 'No notes'}</Text>
                  <Text style={styles.expandedLabel}>Last Updated</Text>
                  <Text style={styles.expandedValue}>{new Date(h.last_updated).toLocaleString()}</Text>
                </View>
              )}
            </TouchableOpacity>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

function StatCard({ label, value, color }: { label: string; value: number | string; color: string }) {
  return (
    <View style={styles.statCard}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statValue, { color }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  scroll: { flex: 1 },
  content: { padding: spacing.lg, paddingBottom: 40 },
  heading: { color: colors.text, fontSize: fontSize.xl, fontWeight: '700', marginBottom: spacing.lg },

  statsRow: { marginBottom: spacing.lg },
  statCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    padding: spacing.lg,
    marginRight: 10,
    minWidth: 110,
  },
  statLabel: { color: colors.textMuted, fontSize: fontSize.xs, marginBottom: 4 },
  statValue: { fontSize: fontSize.xxl, fontWeight: '700' },

  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    padding: spacing.lg,
    marginBottom: spacing.lg,
  },
  cardTitle: { color: colors.text, fontSize: fontSize.lg, fontWeight: '700', marginBottom: spacing.md },

  barRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  barLabel: { color: colors.textMuted, fontSize: fontSize.sm, width: 80 },
  barTrack: {
    flex: 1,
    height: 10,
    backgroundColor: colors.bg,
    borderRadius: 5,
    overflow: 'hidden',
    marginHorizontal: 8,
  },
  barFill: { height: '100%', borderRadius: 5 },
  barValue: { color: colors.text, fontSize: fontSize.sm, fontWeight: '600', width: 36, textAlign: 'right' },

  weeklyChart: { flexDirection: 'row', justifyContent: 'space-between', height: 140, alignItems: 'flex-end' },
  weeklyBarCol: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: '100%' },
  weeklyBar: { width: 18, backgroundColor: colors.accent, borderRadius: 4, minHeight: 4 },
  weeklyBarVal: { color: colors.text, fontSize: 9, marginBottom: 2 },
  weeklyBarLabel: { color: colors.textMuted, fontSize: 9, marginTop: 4 },

  filterChip: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 6,
    marginRight: 8,
  },
  filterChipActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  filterChipText: { color: colors.textMuted, fontSize: fontSize.xs, fontWeight: '600' },
  filterChipTextActive: { color: colors.bg },

  tableRow: {
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingVertical: 12,
  },
  tableRowMain: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  tableId: { color: colors.text, fontFamily: 'monospace', fontSize: fontSize.sm, fontWeight: '600' },
  tableRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tableProb: { fontSize: fontSize.sm, fontWeight: '700' },

  expandedRow: { marginTop: 10, paddingLeft: 8 },
  expandedLabel: { color: colors.textMuted, fontSize: fontSize.xs, marginTop: 6 },
  expandedValue: { color: colors.text, fontSize: fontSize.sm },
});
