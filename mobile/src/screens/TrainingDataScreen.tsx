import React, { useState, useEffect, useRef } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, ScrollView, StyleSheet,
  Alert, ActivityIndicator, Modal, KeyboardAvoidingView, Platform,
} from 'react-native';
import MapView, { Marker } from 'react-native-maps';
import Navbar from '../components/Navbar';
import StatusBadge from '../components/StatusBadge';
import { colors, fontSize, spacing } from '../lib/theme';
import { getAuth } from '../lib/auth';
import type { GroundTruthPoint } from '../lib/mockData';
import {
  getAllGroundTruthPoints, loadGroundTruthPoints, addGroundTruthPoints,
  deleteGroundTruthPoint, getGroundTruthCount,
} from '../lib/habitatStore';
import { fetchAdminStats } from '../lib/api';

interface StagedPoint {
  lat: number;
  lng: number;
  label: 'present' | 'absent';
  date_observed: string;
  notes: string;
}

const INITIAL_REGION = {
  latitude: -0.1022,
  longitude: 34.7617,
  latitudeDelta: 0.08,
  longitudeDelta: 0.08,
};

export default function TrainingDataScreen() {
  const auth = getAuth();
  const mapRef = useRef<MapView>(null);

  const [existingPoints, setExistingPoints] = useState<GroundTruthPoint[]>(getAllGroundTruthPoints());
  const [stagedPoints, setStagedPoints] = useState<StagedPoint[]>([]);
  const [filterLabel, setFilterLabel] = useState('all');
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [isRetraining, setIsRetraining] = useState(false);
  const [serverModelMode, setServerModelMode] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);

  // Form
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [label, setLabel] = useState<'present' | 'absent'>('present');
  const [dateObserved, setDateObserved] = useState(new Date().toISOString().split('T')[0]);
  const [notes, setNotes] = useState('');

  const pointCount = getGroundTruthCount();
  const modelMode = serverModelMode ?? (pointCount > 50 ? 'random_forest' : 'threshold');

  useEffect(() => {
    loadGroundTruthPoints().then(setExistingPoints);
    fetchAdminStats()
      .then((s) => setServerModelMode(s.model_mode))
      .catch(() => {});
  }, []);

  const handleAddPoint = () => {
    const latNum = parseFloat(lat);
    const lngNum = parseFloat(lng);
    if (isNaN(latNum) || isNaN(lngNum)) {
      Alert.alert('Invalid', 'Please enter valid coordinates');
      return;
    }
    setStagedPoints([...stagedPoints, { lat: latNum, lng: lngNum, label, date_observed: dateObserved, notes }]);
    setLat('');
    setLng('');
    setNotes('');
    setShowAddForm(false);
  };

  const handleRemoveStaged = (index: number) => {
    setStagedPoints(stagedPoints.filter((_, i) => i !== index));
  };

  const handleSubmit = async () => {
    if (stagedPoints.length === 0) return;
    await addGroundTruthPoints(
      stagedPoints.map((p) => ({ ...p, submitted_by: auth?.name || 'Unknown' })),
    );
    const refreshed = await loadGroundTruthPoints();
    setExistingPoints(refreshed);
    setStagedPoints([]);
  };

  const handleDelete = (id: string) => setDeleteId(id);

  const confirmDelete = () => {
    if (deleteId) {
      deleteGroundTruthPoint(deleteId);
      setExistingPoints(getAllGroundTruthPoints());
      setDeleteId(null);
    }
  };

  const handleRetrain = async () => {
    setIsRetraining(true);
    await new Promise((r) => setTimeout(r, 2000));
    setIsRetraining(false);
  };

  const filteredExisting = filterLabel === 'all'
    ? existingPoints
    : existingPoints.filter((p) => p.label === filterLabel);

  return (
    <View style={styles.root}>
      <Navbar />
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        <Text style={styles.heading}>Ground Truth Training Data</Text>

        {/* Model mode */}
        <View style={styles.card}>
          <View style={styles.modelRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.fieldLabel}>Current Model Mode</Text>
              <Text style={[styles.modelName, {
                color: modelMode === 'random_forest' ? colors.success : colors.warning,
              }]}>
                {modelMode === 'random_forest' ? 'Random Forest Active' : 'Threshold Model Active'}
              </Text>
              <Text style={styles.pointCount}>{pointCount} training points</Text>
            </View>
            <TouchableOpacity
              style={[styles.accentBtn, isRetraining && { opacity: 0.6 }]}
              onPress={handleRetrain}
              disabled={isRetraining}
            >
              {isRetraining ? (
                <ActivityIndicator size="small" color={colors.bg} />
              ) : (
                <Text style={styles.accentBtnText}>Retrain</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>

        {/* Map preview */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Map Preview</Text>
          <View style={styles.mapContainer}>
            <MapView
              ref={mapRef}
              style={styles.map}
              initialRegion={INITIAL_REGION}
              customMapStyle={darkMapStyle}
            >
              {existingPoints.map((p) => (
                <Marker
                  key={p.id}
                  coordinate={{ latitude: p.lat, longitude: p.lng }}
                  tracksViewChanges={false}
                >
                  <View style={[styles.dot, { backgroundColor: p.label === 'present' ? colors.success : colors.danger }]} />
                </Marker>
              ))}
              {stagedPoints.map((p, i) => (
                <Marker
                  key={`staged-${i}`}
                  coordinate={{ latitude: p.lat, longitude: p.lng }}
                  tracksViewChanges={false}
                >
                  <View style={[styles.dot, styles.stagedDot, { backgroundColor: p.label === 'present' ? colors.success : colors.danger }]} />
                </Marker>
              ))}
            </MapView>
          </View>
          <View style={styles.legend}>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: colors.success }]} />
              <Text style={styles.legendText}>Present</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: colors.danger }]} />
              <Text style={styles.legendText}>Absent</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: colors.accent, borderWidth: 2, borderColor: '#fff' }]} />
              <Text style={styles.legendText}>Staged</Text>
            </View>
          </View>
        </View>

        {/* Add Point Button */}
        <TouchableOpacity style={styles.addBtn} onPress={() => setShowAddForm(true)}>
          <Text style={styles.addBtnText}>+ Add Ground Truth Point</Text>
        </TouchableOpacity>

        {/* Staged Points */}
        {stagedPoints.length > 0 && (
          <View style={styles.card}>
            <View style={styles.stagedHeader}>
              <Text style={styles.cardTitle}>Staged ({stagedPoints.length})</Text>
              <View style={styles.stagedActions}>
                <TouchableOpacity style={styles.outlineBtn} onPress={() => setStagedPoints([])}>
                  <Text style={styles.outlineBtnText}>Clear</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.submitBtn} onPress={handleSubmit}>
                  <Text style={styles.submitBtnText}>Submit</Text>
                </TouchableOpacity>
              </View>
            </View>
            {stagedPoints.map((p, i) => (
              <View key={i} style={styles.pointRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.pointCoords}>{p.lat.toFixed(6)}, {p.lng.toFixed(6)}</Text>
                  <StatusBadge status={p.label} />
                </View>
                <TouchableOpacity onPress={() => handleRemoveStaged(i)}>
                  <Text style={styles.deleteText}>Remove</Text>
                </TouchableOpacity>
              </View>
            ))}
          </View>
        )}

        {/* Existing Records */}
        <View style={styles.card}>
          <View style={styles.existingHeader}>
            <Text style={styles.cardTitle}>Records ({filteredExisting.length})</Text>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
            {['all', 'present', 'absent'].map((f) => (
              <TouchableOpacity
                key={f}
                style={[styles.filterChip, filterLabel === f && styles.filterChipActive]}
                onPress={() => setFilterLabel(f)}
              >
                <Text style={[styles.filterChipText, filterLabel === f && styles.filterChipTextActive]}>
                  {f === 'all' ? 'All' : f.charAt(0).toUpperCase() + f.slice(1)}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          {filteredExisting.map((p) => (
            <View key={p.id} style={styles.pointRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.pointId}>{p.id}</Text>
                <Text style={styles.pointCoords}>{p.lat.toFixed(6)}, {p.lng.toFixed(6)}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 }}>
                  <StatusBadge status={p.label} />
                  <Text style={styles.pointMeta}>{p.date_observed}</Text>
                </View>
              </View>
              <TouchableOpacity onPress={() => handleDelete(p.id)}>
                <Text style={styles.deleteText}>Delete</Text>
              </TouchableOpacity>
            </View>
          ))}
        </View>
      </ScrollView>

      {/* Add Form Modal */}
      <Modal visible={showAddForm} animationType="slide" transparent>
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.formPanel}>
            <View style={styles.formHeader}>
              <Text style={styles.formTitle}>Add Ground Truth Point</Text>
              <TouchableOpacity onPress={() => setShowAddForm(false)}>
                <Text style={styles.closeText}>Cancel</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.formScroll}>
              <View style={styles.formRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Latitude</Text>
                  <TextInput
                    style={styles.input}
                    value={lat}
                    onChangeText={setLat}
                    placeholder="-0.1022"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="numeric"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Longitude</Text>
                  <TextInput
                    style={styles.input}
                    value={lng}
                    onChangeText={setLng}
                    placeholder="34.7617"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="numeric"
                  />
                </View>
              </View>

              <Text style={styles.fieldLabel}>Label</Text>
              <View style={styles.labelRow}>
                <TouchableOpacity
                  style={[styles.labelBtn, label === 'present' && styles.labelBtnActive]}
                  onPress={() => setLabel('present')}
                >
                  <Text style={[styles.labelBtnText, label === 'present' && { color: colors.bg }]}>Present</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.labelBtn, label === 'absent' && styles.labelBtnAbsent]}
                  onPress={() => setLabel('absent')}
                >
                  <Text style={[styles.labelBtnText, label === 'absent' && { color: colors.bg }]}>Absent</Text>
                </TouchableOpacity>
              </View>

              <Text style={styles.fieldLabel}>Date Observed</Text>
              <TextInput
                style={styles.input}
                value={dateObserved}
                onChangeText={setDateObserved}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={colors.textMuted}
              />

              <Text style={styles.fieldLabel}>Notes (optional)</Text>
              <TextInput
                style={[styles.input, { minHeight: 60, textAlignVertical: 'top' }]}
                value={notes}
                onChangeText={setNotes}
                placeholder="Additional observations..."
                placeholderTextColor={colors.textMuted}
                multiline
              />

              <TouchableOpacity style={styles.accentBtnFull} onPress={handleAddPoint}>
                <Text style={styles.accentBtnText}>Add Point</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Delete Confirmation */}
      <Modal visible={!!deleteId} transparent animationType="fade">
        <View style={styles.alertOverlay}>
          <View style={styles.alertBox}>
            <Text style={styles.alertTitle}>Delete Training Point</Text>
            <Text style={styles.alertMessage}>
              Are you sure you want to delete this ground truth point? This cannot be undone.
            </Text>
            <View style={styles.alertActions}>
              <TouchableOpacity style={styles.outlineBtn} onPress={() => setDeleteId(null)}>
                <Text style={styles.outlineBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.dangerBtn} onPress={confirmDelete}>
                <Text style={styles.dangerBtnText}>Delete</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const darkMapStyle = [
  { elementType: 'geometry', stylers: [{ color: '#212121' }] },
  { elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#757575' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#212121' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#000000' }] },
  { featureType: 'road', elementType: 'geometry.fill', stylers: [{ color: '#2c2c2c' }] },
];

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  scroll: { flex: 1 },
  content: { padding: spacing.lg, paddingBottom: 40 },
  heading: { color: colors.text, fontSize: fontSize.xl, fontWeight: '700', marginBottom: spacing.lg },

  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    padding: spacing.lg,
    marginBottom: spacing.lg,
  },
  cardTitle: { color: colors.text, fontSize: fontSize.lg, fontWeight: '700', marginBottom: spacing.sm },
  fieldLabel: { color: colors.textMuted, fontSize: fontSize.sm, marginBottom: 4, marginTop: 8 },

  modelRow: { flexDirection: 'row', alignItems: 'center' },
  modelName: { fontSize: fontSize.md, fontWeight: '700', marginTop: 2 },
  pointCount: { color: colors.textMuted, fontSize: fontSize.xs, marginTop: 2 },

  mapContainer: { height: 250, borderRadius: 8, overflow: 'hidden', borderWidth: 1, borderColor: colors.border },
  map: { flex: 1 },
  dot: { width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: '#fff' },
  stagedDot: { borderColor: colors.accent, borderWidth: 3 },

  legend: { flexDirection: 'row', marginTop: 10, gap: 16 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendDot: { width: 10, height: 10, borderRadius: 5 },
  legendText: { color: colors.textMuted, fontSize: fontSize.xs },

  addBtn: {
    backgroundColor: colors.accent,
    borderRadius: 8,
    paddingVertical: 14,
    alignItems: 'center',
    marginBottom: spacing.lg,
  },
  addBtnText: { color: colors.bg, fontSize: fontSize.md, fontWeight: '700' },

  stagedHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  stagedActions: { flexDirection: 'row', gap: 8 },
  existingHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },

  pointRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  pointId: { color: colors.text, fontFamily: 'monospace', fontSize: fontSize.sm, fontWeight: '600' },
  pointCoords: { color: colors.textMuted, fontFamily: 'monospace', fontSize: fontSize.xs },
  pointMeta: { color: colors.textMuted, fontSize: fontSize.xs },
  deleteText: { color: colors.danger, fontSize: fontSize.sm, fontWeight: '600' },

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

  // Buttons
  outlineBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  outlineBtnText: { color: colors.text, fontSize: fontSize.sm, fontWeight: '600' },
  submitBtn: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 8, backgroundColor: colors.success },
  submitBtnText: { color: colors.bg, fontSize: fontSize.sm, fontWeight: '700' },
  accentBtn: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 8, backgroundColor: colors.accent },
  accentBtnFull: {
    paddingVertical: 14,
    borderRadius: 8,
    backgroundColor: colors.accent,
    alignItems: 'center',
    marginTop: 16,
  },
  accentBtnText: { color: colors.bg, fontSize: fontSize.sm, fontWeight: '700' },
  dangerBtn: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 8, backgroundColor: colors.danger },
  dangerBtnText: { color: '#fff', fontSize: fontSize.sm, fontWeight: '700' },

  // Modal / Form
  modalOverlay: { flex: 1, justifyContent: 'flex-end' },
  formPanel: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    maxHeight: '85%',
    borderWidth: 1,
    borderColor: colors.border,
  },
  formHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  formTitle: { color: colors.text, fontSize: fontSize.lg, fontWeight: '700' },
  closeText: { color: colors.textMuted, fontSize: fontSize.md },
  formScroll: { padding: 16, paddingBottom: 40 },
  formRow: { flexDirection: 'row', gap: 12 },
  input: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: colors.text,
    fontSize: fontSize.md,
    marginTop: 4,
  },
  labelRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  labelBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  labelBtnActive: { backgroundColor: colors.success, borderColor: colors.success },
  labelBtnAbsent: { backgroundColor: colors.danger, borderColor: colors.danger },
  labelBtnText: { color: colors.textMuted, fontSize: fontSize.sm, fontWeight: '600' },

  // Alert
  alertOverlay: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.6)' },
  alertBox: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 24,
    width: '85%',
  },
  alertTitle: { color: colors.text, fontSize: fontSize.lg, fontWeight: '700', marginBottom: 8 },
  alertMessage: { color: colors.textMuted, fontSize: fontSize.md, marginBottom: 20 },
  alertActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
});
