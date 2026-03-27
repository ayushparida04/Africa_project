import React, { useState, useEffect } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet,
  ActivityIndicator,
} from 'react-native';
import Navbar from '../components/Navbar';
import StatusBadge from '../components/StatusBadge';
import { colors, fontSize, spacing } from '../lib/theme';
import { mockPipelineRuns, type PipelineRun } from '../lib/mockData';
import { triggerPipeline } from '../lib/api';

export default function PipelineScreen() {
  const [runs, setRuns] = useState<PipelineRun[]>(mockPipelineRuns);
  const [isRunning, setIsRunning] = useState(false);
  const [currentStep, setCurrentStep] = useState<'ingest' | 'predict' | 'cluster' | null>(null);
  const [nextRunCountdown, setNextRunCountdown] = useState('');

  const lastRun = runs[0];

  useEffect(() => {
    const updateCountdown = () => {
      const now = new Date();
      const nextMonday = new Date();
      nextMonday.setDate(now.getDate() + ((8 - now.getDay()) % 7 || 7));
      nextMonday.setHours(2, 0, 0, 0);
      const diff = nextMonday.getTime() - now.getTime();
      const days = Math.floor(diff / (1000 * 60 * 60 * 24));
      const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
      const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
      setNextRunCountdown(`${days}d ${hours}h ${minutes}m`);
    };
    updateCountdown();
    const interval = setInterval(updateCountdown, 60000);
    return () => clearInterval(interval);
  }, []);

  const handleRunNow = async () => {
    setIsRunning(true);
    const startTime = Date.now();

    const newRun: PipelineRun = {
      run_id: `RUN-${String(runs.length + 1).padStart(3, '0')}`,
      timestamp: new Date().toISOString(),
      status: 'running',
      tiles: 0,
      duration_seconds: 0,
      steps: { ingest: 'pending', predict: 'pending', cluster: 'pending' },
    };
    setRuns([newRun, ...runs]);

    try {
      setCurrentStep('ingest');
      newRun.steps.ingest = 'running';
      setRuns([{ ...newRun }, ...runs]);

      setCurrentStep('predict');
      newRun.steps.ingest = 'completed';
      newRun.steps.predict = 'running';
      setRuns([{ ...newRun }, ...runs]);

      const result = await triggerPipeline();

      newRun.steps.predict = 'completed';
      setCurrentStep('cluster');
      newRun.steps.cluster = 'running';
      setRuns([{ ...newRun }, ...runs]);

      await new Promise((r) => setTimeout(r, 500));

      newRun.steps.cluster = 'completed';
      newRun.run_id = result.run_id;
      newRun.tiles = result.seed_count;
      newRun.duration_seconds = Math.round((Date.now() - startTime) / 1000);
      newRun.status = 'completed';
    } catch {
      const failedStep = currentStep || 'predict';
      newRun.steps[failedStep] = 'failed';
      newRun.status = 'failed';
      newRun.duration_seconds = Math.round((Date.now() - startTime) / 1000);
    }

    setCurrentStep(null);
    setIsRunning(false);
    setRuns([{ ...newRun }, ...runs]);
  };

  const formatDuration = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}m ${secs}s`;
  };

  const stepIcon = (status: string) => {
    switch (status) {
      case 'completed': return '✓';
      case 'running': return '⟳';
      case 'failed': return '✗';
      default: return '○';
    }
  };

  const stepColor = (status: string) => {
    switch (status) {
      case 'completed': return colors.success;
      case 'running': return colors.accent;
      case 'failed': return colors.danger;
      default: return colors.textMuted;
    }
  };

  return (
    <View style={styles.root}>
      <Navbar />
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        <View style={styles.headerRow}>
          <Text style={styles.heading}>Pipeline Operations</Text>
          <TouchableOpacity
            style={[styles.runBtn, isRunning && { opacity: 0.6 }]}
            onPress={handleRunNow}
            disabled={isRunning}
          >
            {isRunning ? (
              <ActivityIndicator size="small" color={colors.bg} />
            ) : (
              <Text style={styles.runBtnText}>Run Now</Text>
            )}
          </TouchableOpacity>
        </View>

        {/* Last run */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Last Run Summary</Text>
          <View style={styles.grid2}>
            <InfoItem label="Run ID" value={lastRun.run_id} mono />
            <InfoItem label="Timestamp" value={new Date(lastRun.timestamp).toLocaleDateString()} />
            <InfoItem label="Duration" value={formatDuration(lastRun.duration_seconds)} />
            <View><Text style={styles.infoLabel}>Status</Text><StatusBadge status={lastRun.status} /></View>
          </View>
          <View style={[styles.grid2, { marginTop: 12 }]}>
            <InfoItem label="Tiles Processed" value={lastRun.tiles.toLocaleString()} />
            <InfoItem label="Error Count" value={lastRun.status === 'failed' ? '1' : '0'} />
          </View>
        </View>

        {/* Steps */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Pipeline Steps</Text>

          {isRunning && (
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${getProgress(lastRun, currentStep)}%` }]} />
            </View>
          )}

          {([
            { key: 'ingest', name: 'Ingest', desc: 'Fetch satellite imagery tiles' },
            { key: 'predict', name: 'Predict', desc: 'Run habitat detection model' },
            { key: 'cluster', name: 'Cluster', desc: 'Generate habitat regions' },
          ] as const).map((step) => (
            <View key={step.key} style={styles.stepRow}>
              <Text style={[styles.stepIcon, { color: stepColor(lastRun.steps[step.key]) }]}>
                {stepIcon(lastRun.steps[step.key])}
              </Text>
              <View style={styles.stepInfo}>
                <Text style={styles.stepName}>{step.name}</Text>
                <Text style={styles.stepDesc}>{step.desc}</Text>
              </View>
            </View>
          ))}
        </View>

        {/* Next scheduled */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Next Scheduled Run</Text>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.infoLabel}>Target Time</Text>
              <Text style={styles.infoValue}>Monday 02:00</Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={styles.infoLabel}>Countdown</Text>
              <Text style={styles.countdown}>{nextRunCountdown}</Text>
            </View>
          </View>
        </View>

        {/* Stats */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Processing Statistics</Text>
          <View style={styles.grid3}>
            <InfoItem label="Tiles" value={lastRun.tiles.toLocaleString()} />
            <InfoItem label="Regions" value="4" />
            <InfoItem label="Habitats" value="30" />
          </View>
        </View>

        {/* History */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Run History</Text>
          {runs.map((run) => (
            <View key={run.run_id} style={styles.historyRow}>
              <View style={styles.historyLeft}>
                <Text style={styles.historyId}>{run.run_id}</Text>
                <Text style={styles.historyDate}>{new Date(run.timestamp).toLocaleDateString()}</Text>
              </View>
              <View style={styles.historyRight}>
                <StatusBadge status={run.status} />
                <Text style={styles.historyDuration}>{formatDuration(run.duration_seconds)}</Text>
              </View>
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

function getProgress(run: PipelineRun, currentStep: string | null): number {
  let completed = 0;
  if (run.steps.ingest === 'completed') completed += 33;
  if (run.steps.predict === 'completed') completed += 33;
  if (run.steps.cluster === 'completed') completed += 34;
  if (currentStep === 'ingest' && run.steps.ingest === 'running') completed += 15;
  if (currentStep === 'predict' && run.steps.predict === 'running') completed += 15;
  if (currentStep === 'cluster' && run.steps.cluster === 'running') completed += 15;
  return completed;
}

function InfoItem({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={infoStyles.label}>{label}</Text>
      <Text style={[infoStyles.value, mono && { fontFamily: 'monospace' }]}>{value}</Text>
    </View>
  );
}
const infoStyles = StyleSheet.create({
  label: { color: colors.textMuted, fontSize: fontSize.xs, marginBottom: 2 },
  value: { color: colors.text, fontSize: fontSize.md, fontWeight: '600' },
});

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  scroll: { flex: 1 },
  content: { padding: spacing.lg, paddingBottom: 40 },
  heading: { color: colors.text, fontSize: fontSize.xl, fontWeight: '700' },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.lg },
  runBtn: {
    backgroundColor: colors.accent,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
  },
  runBtnText: { color: colors.bg, fontWeight: '700', fontSize: fontSize.sm },

  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    padding: spacing.lg,
    marginBottom: spacing.lg,
  },
  cardTitle: { color: colors.text, fontSize: fontSize.lg, fontWeight: '700', marginBottom: spacing.md },
  infoLabel: { color: colors.textMuted, fontSize: fontSize.xs, marginBottom: 2 },
  infoValue: { color: colors.text, fontSize: fontSize.md },

  grid2: { flexDirection: 'row', gap: 12 },
  grid3: { flexDirection: 'row', gap: 12 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },

  progressTrack: {
    height: 6,
    backgroundColor: colors.bg,
    borderRadius: 3,
    overflow: 'hidden',
    marginBottom: 16,
  },
  progressFill: { height: '100%', backgroundColor: colors.accent, borderRadius: 3 },

  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    padding: 14,
    marginBottom: 8,
  },
  stepIcon: { fontSize: 18, fontWeight: '700', marginRight: 14, width: 22, textAlign: 'center' },
  stepInfo: { flex: 1 },
  stepName: { color: colors.text, fontSize: fontSize.md, fontWeight: '600' },
  stepDesc: { color: colors.textMuted, fontSize: fontSize.sm },

  countdown: { color: colors.accent, fontSize: fontSize.xl, fontWeight: '700', fontFamily: 'monospace' },

  historyRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  historyLeft: {},
  historyId: { color: colors.text, fontFamily: 'monospace', fontSize: fontSize.sm, fontWeight: '600' },
  historyDate: { color: colors.textMuted, fontSize: fontSize.xs },
  historyRight: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  historyDuration: { color: colors.text, fontSize: fontSize.sm },
});
