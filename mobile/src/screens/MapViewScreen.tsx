import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  ScrollView, Modal, Alert, Image, ActivityIndicator,
} from 'react-native';
import MapView, { Marker, Circle, PROVIDER_GOOGLE } from 'react-native-maps';
import * as ImagePicker from 'expo-image-picker';
import Navbar from '../components/Navbar';
import StatusBadge from '../components/StatusBadge';
import { colors, fontSize, spacing } from '../lib/theme';
import type { Habitat } from '../lib/mockData';
import {
  getAllHabitats, loadHabitats, updateHabitatStatus,
  updateHabitatNotes, updateHabitatPhoto,
} from '../lib/habitatStore';

const INITIAL_REGION = {
  latitude: -0.1022,
  longitude: 34.7617,
  latitudeDelta: 0.06,
  longitudeDelta: 0.06,
};

function markerColor(status: Habitat['status']) {
  switch (status) {
    case 'pending': return colors.danger;
    case 'in_progress': return colors.warning;
    case 'treated': return colors.success;
    default: return colors.textMuted;
  }
}

export default function MapViewScreen() {
  const mapRef = useRef<MapView>(null);
  const [habitats, setHabitats] = useState<Habitat[]>(getAllHabitats());
  const [selected, setSelected] = useState<Habitat | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [notes, setNotes] = useState('');
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [detailVisible, setDetailVisible] = useState(false);

  useEffect(() => {
    loadHabitats().then(setHabitats);
  }, []);

  const filtered = habitats.filter((h) => {
    if (statusFilter !== 'all' && h.status !== statusFilter) return false;
    if (search) {
      const q = search.toLowerCase();
      if (!h.id.toLowerCase().includes(q) && !`${h.coordinates.lat},${h.coordinates.lng}`.includes(q)) return false;
    }
    return true;
  });

  const handleSelect = useCallback((habitat: Habitat) => {
    setSelected(habitat);
    setNotes(habitat.notes);
    setPhotoUri(habitat.proof_photo ?? null);
    setDetailVisible(true);
    mapRef.current?.animateToRegion({
      latitude: habitat.coordinates.lat,
      longitude: habitat.coordinates.lng,
      latitudeDelta: 0.01,
      longitudeDelta: 0.01,
    }, 500);
  }, []);

  const handleStatusChange = async (newStatus: Habitat['status']) => {
    if (!selected) return;
    const updated = await updateHabitatStatus(selected.id, newStatus);
    if (updated) {
      const refreshed = await loadHabitats();
      setHabitats(refreshed);
      setSelected(updated);
    }
  };

  const handleSaveNotes = () => {
    if (!selected) return;
    const updated = updateHabitatNotes(selected.id, notes);
    if (updated) {
      setHabitats(getAllHabitats());
      setSelected(updated);
    }
  };

  const handlePickPhoto = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.7,
    });
    if (!result.canceled && result.assets[0]) {
      setPhotoUri(result.assets[0].uri);
    }
  };

  const handleTakePhoto = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission needed', 'Camera access is required to take proof photos.');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({ quality: 0.7 });
    if (!result.canceled && result.assets[0]) {
      setPhotoUri(result.assets[0].uri);
    }
  };

  const handleSavePhoto = () => {
    if (!selected || !photoUri) return;
    const updated = updateHabitatPhoto(selected.id, photoUri);
    if (updated) {
      setHabitats(getAllHabitats());
      setSelected(updated);
    }
  };

  const handleMarkTreated = () => {
    if (!selected) return;
    if (!selected.proof_photo && !photoUri) {
      Alert.alert('Photo Required', 'A proof photo is required before marking as treated.');
      return;
    }
    if (photoUri && photoUri !== selected.proof_photo) {
      handleSavePhoto();
    }
    handleStatusChange('treated');
  };

  return (
    <View style={styles.root}>
      <Navbar />

      {/* Search / Filter bar */}
      <View style={styles.toolbar}>
        <TextInput
          style={styles.searchInput}
          placeholder="Search ID or coords..."
          placeholderTextColor={colors.textMuted}
          value={search}
          onChangeText={setSearch}
        />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterRow}>
          {['all', 'pending', 'in_progress', 'treated'].map((f) => (
            <TouchableOpacity
              key={f}
              style={[styles.filterChip, statusFilter === f && styles.filterChipActive]}
              onPress={() => setStatusFilter(f)}
            >
              <Text style={[styles.filterChipText, statusFilter === f && styles.filterChipTextActive]}>
                {f === 'all' ? 'All' : f === 'in_progress' ? 'In Progress' : f.charAt(0).toUpperCase() + f.slice(1)}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {/* Map */}
      <MapView
        ref={mapRef}
        style={styles.map}
        initialRegion={INITIAL_REGION}
        customMapStyle={darkMapStyle}
      >
        {filtered.map((h) => (
          <Marker
            key={h.id}
            coordinate={{ latitude: h.coordinates.lat, longitude: h.coordinates.lng }}
            onPress={() => handleSelect(h)}
            tracksViewChanges={false}
          >
            <View style={[styles.markerDot, { backgroundColor: markerColor(h.status) }]}>
              {h.risk_level === 'high' && h.status === 'pending' && (
                <View style={styles.markerPulse} />
              )}
            </View>
          </Marker>
        ))}
      </MapView>

      {/* Detail Modal */}
      <Modal visible={detailVisible} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.detailPanel}>
            <View style={styles.detailHeader}>
              <Text style={styles.detailTitle}>Habitat Details</Text>
              <TouchableOpacity onPress={() => setDetailVisible(false)}>
                <Text style={styles.closeBtn}>Close</Text>
              </TouchableOpacity>
            </View>

            {selected && (
              <ScrollView style={styles.detailScroll} contentContainerStyle={{ paddingBottom: 40 }}>
                <Text style={styles.habitatId}>{selected.id}</Text>
                <Text style={styles.coords}>
                  {selected.coordinates.lat.toFixed(6)}, {selected.coordinates.lng.toFixed(6)}
                </Text>

                <View style={styles.row}>
                  <View style={styles.halfCol}>
                    <Text style={styles.fieldLabel}>Probability</Text>
                    <View style={[styles.riskBadge, {
                      backgroundColor: selected.probability >= 85 ? 'rgba(248,81,73,0.2)' : 'rgba(210,153,34,0.2)',
                    }]}>
                      <Text style={{
                        color: selected.probability >= 85 ? colors.danger : colors.warning,
                        fontWeight: '700', fontSize: fontSize.sm,
                      }}>{selected.probability}% Risk</Text>
                    </View>
                  </View>
                  <View style={styles.halfCol}>
                    <Text style={styles.fieldLabel}>Risk Level</Text>
                    <StatusBadge status={selected.risk_level === 'high' ? 'pending' : 'in_progress'} />
                    <Text style={{ color: colors.text, fontWeight: '700', fontSize: fontSize.sm, marginTop: 2 }}>
                      {selected.risk_level.toUpperCase()}
                    </Text>
                  </View>
                </View>

                <Text style={styles.fieldLabel}>Status</Text>
                <View style={styles.statusRow}>
                  {(['pending', 'in_progress', 'treated'] as const).map((s) => (
                    <TouchableOpacity
                      key={s}
                      style={[styles.statusBtn, selected.status === s && styles.statusBtnActive]}
                      onPress={() => handleStatusChange(s)}
                    >
                      <Text style={[styles.statusBtnText, selected.status === s && styles.statusBtnTextActive]}>
                        {s === 'in_progress' ? 'In Progress' : s.charAt(0).toUpperCase() + s.slice(1)}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <Text style={styles.fieldLabel}>Assigned Team</Text>
                <Text style={styles.fieldValue}>{selected.assigned_team}</Text>

                <Text style={styles.fieldLabel}>Last Updated</Text>
                <Text style={styles.fieldValue}>{new Date(selected.last_updated).toLocaleString()}</Text>

                <Text style={styles.fieldLabel}>Verification Notes</Text>
                <TextInput
                  style={styles.notesInput}
                  value={notes}
                  onChangeText={setNotes}
                  placeholder="Add notes..."
                  placeholderTextColor={colors.textMuted}
                  multiline
                />

                <View style={styles.actionRow}>
                  <TouchableOpacity style={styles.outlineBtn} onPress={handleSaveNotes}>
                    <Text style={styles.outlineBtnText}>Save Notes</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.greenBtn, selected.status === 'treated' && { opacity: 0.4 }]}
                    onPress={handleMarkTreated}
                    disabled={selected.status === 'treated'}
                  >
                    <Text style={styles.greenBtnText}>Mark Treated</Text>
                  </TouchableOpacity>
                </View>

                <Text style={styles.fieldLabel}>
                  Proof Photo {selected.status !== 'treated' && <Text style={{ color: colors.danger }}>*</Text>}
                </Text>
                <Text style={styles.fieldHint}>
                  {selected.status !== 'treated' ? 'Required before marking as treated' : 'Photo proof on file'}
                </Text>
                <View style={styles.photoButtons}>
                  <TouchableOpacity style={styles.outlineBtn} onPress={handleTakePhoto}>
                    <Text style={styles.outlineBtnText}>Take Photo</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.outlineBtn} onPress={handlePickPhoto}>
                    <Text style={styles.outlineBtnText}>Pick Image</Text>
                  </TouchableOpacity>
                </View>
                {photoUri && (
                  <View style={styles.photoPreview}>
                    <Image source={{ uri: photoUri }} style={styles.proofImage} />
                    {photoUri !== selected.proof_photo && (
                      <TouchableOpacity style={styles.accentBtn} onPress={handleSavePhoto}>
                        <Text style={styles.accentBtnText}>Save Photo</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )}
              </ScrollView>
            )}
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
  { featureType: 'administrative', elementType: 'geometry', stylers: [{ color: '#757575' }] },
  { featureType: 'poi', elementType: 'geometry', stylers: [{ color: '#181818' }] },
  { featureType: 'road', elementType: 'geometry.fill', stylers: [{ color: '#2c2c2c' }] },
  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#212121' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#000000' }] },
];

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  toolbar: {
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  searchInput: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    color: colors.text,
    fontSize: fontSize.sm,
    marginBottom: 8,
  },
  filterRow: { flexDirection: 'row' },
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
  map: { flex: 1 },
  markerDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: '#fff',
  },
  markerPulse: {
    position: 'absolute',
    top: -4,
    left: -4,
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: colors.danger,
    opacity: 0.5,
  },
  modalOverlay: { flex: 1, justifyContent: 'flex-end' },
  detailPanel: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    maxHeight: '80%',
    borderWidth: 1,
    borderColor: colors.border,
  },
  detailHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  detailTitle: { color: colors.text, fontSize: fontSize.lg, fontWeight: '700' },
  closeBtn: { color: colors.textMuted, fontSize: fontSize.md },
  detailScroll: { padding: 16 },
  habitatId: { color: colors.text, fontSize: fontSize.xl, fontWeight: '700', fontFamily: 'monospace' },
  coords: { color: colors.textMuted, fontSize: fontSize.sm, fontFamily: 'monospace', marginBottom: 16 },
  row: { flexDirection: 'row', gap: 12, marginBottom: 16 },
  halfCol: { flex: 1 },
  fieldLabel: { color: colors.textMuted, fontSize: fontSize.sm, marginBottom: 4, marginTop: 12 },
  fieldValue: { color: colors.text, fontSize: fontSize.md, marginBottom: 4 },
  fieldHint: { color: colors.textMuted, fontSize: fontSize.xs, marginBottom: 8 },
  riskBadge: { borderRadius: 6, paddingHorizontal: 10, paddingVertical: 4, alignSelf: 'flex-start' },
  statusRow: { flexDirection: 'row', gap: 8, marginTop: 4, marginBottom: 8 },
  statusBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  statusBtnActive: { borderColor: colors.accent, backgroundColor: 'rgba(88,166,255,0.15)' },
  statusBtnText: { color: colors.textMuted, fontSize: fontSize.xs, fontWeight: '600' },
  statusBtnTextActive: { color: colors.accent },
  notesInput: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    padding: 12,
    color: colors.text,
    fontSize: fontSize.md,
    minHeight: 80,
    textAlignVertical: 'top',
    marginTop: 4,
  },
  actionRow: { flexDirection: 'row', gap: 10, marginTop: 12 },
  outlineBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  outlineBtnText: { color: colors.text, fontSize: fontSize.sm, fontWeight: '600' },
  greenBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 8,
    backgroundColor: colors.success,
    alignItems: 'center',
  },
  greenBtnText: { color: colors.bg, fontSize: fontSize.sm, fontWeight: '700' },
  accentBtn: {
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: colors.accent,
    alignItems: 'center',
    marginTop: 8,
  },
  accentBtnText: { color: colors.bg, fontSize: fontSize.sm, fontWeight: '700' },
  photoButtons: { flexDirection: 'row', gap: 10, marginBottom: 8 },
  photoPreview: { marginTop: 8 },
  proofImage: { width: '100%', height: 160, borderRadius: 8, borderWidth: 1, borderColor: colors.border },
});
