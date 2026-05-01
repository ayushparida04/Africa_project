import { useState, useMemo, useEffect, useCallback } from 'react';
import { Search, Download, X, Upload } from 'lucide-react';
import Navbar from '../components/Navbar';
import HabitatMap from '../components/HabitatMap';
import { Input } from '../components/ui/input';
import { Button } from '../components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Textarea } from '../components/ui/textarea';
import { Label } from '../components/ui/label';
import { Habitat } from '../../lib/mockData';
import { getAuth } from '../../lib/auth';
import {
  getAllHabitats,
  loadHabitats,
  updateHabitatStatus,
  updateHabitatNotes,
  updateHabitatPhoto,
  toStatusLabel,
} from '../../lib/habitatStore';
import { fetchPredictionHabitats, fetchPredictionPointRuns, fetchSeeds, type PredictionPointRun } from '../../lib/api';
import { HABITATS_SYNC_CHANNEL } from '../../lib/habitatSync';
import '../../styles/leaflet.css';

export default function MapView() {
  const auth = getAuth();
  const isFieldWorker = auth?.role === 'field_worker';
  const [habitats, setHabitats] = useState<Habitat[]>(getAllHabitats());
  const [predictionRuns, setPredictionRuns] = useState<PredictionPointRun[]>([]);

  const [selectedHabitat, setSelectedHabitat] = useState<Habitat | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [colorMode, setColorMode] = useState<'status' | 'risk'>('status');
  const [pointSource, setPointSource] = useState<string>(() =>
    typeof window !== 'undefined' && getAuth()?.role === 'field_worker'
      ? 'targets'
      : 'targets_and_raw',
  );
  const [selectedRunId, setSelectedRunId] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [notes, setNotes] = useState('');
  const [uploadedPhoto, setUploadedPhoto] = useState<string | null>(null);
  const [dataVersion, setDataVersion] = useState(0);
  const effectivePointSource = isFieldWorker ? 'targets' : pointSource;
  const isEditableTarget = (habitat: Habitat | null): habitat is Habitat =>
    !!habitat &&
    habitat.source !== 'training_point' &&
    habitat.source !== 'prediction_raw' &&
    habitat.source !== 'prediction_clustered';
  const runLabelById = useMemo(
    () =>
      Object.fromEntries(
        predictionRuns.map((run) => [
          run.run_id,
          `${new Date(run.run_at).toLocaleString()} • ${run.raw_prediction_count} raw / ${run.cluster_target_count} clustered`,
        ]),
      ),
    [predictionRuns],
  );

  useEffect(() => {
    if (isFieldWorker && colorMode !== 'status') {
      setColorMode('status');
    }
  }, [isFieldWorker, colorMode]);

  useEffect(() => {
    if (isFieldWorker && pointSource !== 'targets') {
      setPointSource('targets');
    }
  }, [isFieldWorker, pointSource]);

  useEffect(() => {
    let cancelled = false;

    fetchPredictionPointRuns()
      .then((runs) => {
        if (cancelled) return;
        setPredictionRuns(runs);
        setSelectedRunId((current) => current || runs[0]?.run_id || '');
      })
      .catch(() => {
        if (!cancelled) setPredictionRuns([]);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    const loadMapData = async () => {
      const nextHabitats: Habitat[] = [];

      if (effectivePointSource === 'targets' || effectivePointSource === 'targets_and_raw') {
        nextHabitats.push(...await loadHabitats());
      }

      if (effectivePointSource === 'training_points') {
        const seeds = await fetchSeeds();
        nextHabitats.push(
          ...seeds.map((seed) => ({
            id: seed.id,
            coordinates: { lat: seed.lat, lng: seed.lng },
            probability: seed.label === 'present' ? 85 : 30,
            risk_level: seed.label === 'present' ? 'high' : 'none',
            status: 'pending' as const,
            assigned_team: seed.submitted_by || 'Training',
            last_updated: seed.created_at,
            notes: seed.notes || '',
            source: 'training_point' as const,
            seed_label: seed.label,
          })),
        );
      }

      const resolvedRunId =
        selectedRunId || predictionRuns[0]?.run_id;
      if (
        resolvedRunId &&
        (effectivePointSource === 'raw_predictions' ||
          effectivePointSource === 'clustered_predictions' ||
          effectivePointSource === 'targets_and_raw')
      ) {
        nextHabitats.push(
          ...await fetchPredictionHabitats({
            runId: resolvedRunId,
            pointKind:
              effectivePointSource === 'clustered_predictions'
                ? 'cluster_target'
                : 'raw_prediction',
            runLabelById,
          }),
        );
      }

      if (cancelled) return;
      setHabitats(nextHabitats);
      setSelectedHabitat((current) =>
        current && nextHabitats.some((habitat) => habitat.id === current.id)
          ? (nextHabitats.find((habitat) => habitat.id === current.id) ?? current)
          : null,
      );
    };

    loadMapData().catch(() => {
      if (!cancelled) {
        setHabitats(getAllHabitats());
      }
    });

    return () => {
      cancelled = true;
    };
  }, [dataVersion, effectivePointSource, predictionRuns, runLabelById, selectedRunId]);

  useEffect(() => {
    const bump = () => setDataVersion((version) => version + 1);
    window.addEventListener('habitats-changed', bump);
    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel(HABITATS_SYNC_CHANNEL);
        bc.addEventListener('message', bump);
      } catch {
        bc = null;
      }
    }
    return () => {
      window.removeEventListener('habitats-changed', bump);
      if (bc) {
        bc.removeEventListener('message', bump);
        bc.close();
      }
    };
  }, []);

  useEffect(() => {
    const interval = setInterval(() => {
      // Poll for live updates from the API so status changes appear quickly.
      // Skip background tabs to avoid needless re-renders and map churn.
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
        return;
      }
      setDataVersion((version) => version + 1);
    }, 15000);
    return () => clearInterval(interval);
  }, []);

  const filteredHabitats = useMemo(() => {
    let result = habitats;

    // Filter by status
    if (statusFilter !== 'all') {
      result = result.filter((h) => h.status === statusFilter);
    }

    // Filter by search query
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      result = result.filter(
        (h) =>
          h.id.toLowerCase().includes(query) ||
          `${h.coordinates.lat},${h.coordinates.lng}`.includes(query) ||
          h.run_label?.toLowerCase().includes(query)
      );
    }

    return result;
  }, [habitats, statusFilter, searchQuery, colorMode]);

  const handleHabitatClick = useCallback((habitat: Habitat) => {
    setSelectedHabitat(habitat);
    setNotes(habitat.notes);
    setUploadedPhoto(habitat.proof_photo || null);
  }, []);

  const handleStatusChange = async (newStatus: Habitat['status']) => {
    if (!isEditableTarget(selectedHabitat)) return;

    const updated = await updateHabitatStatus(selectedHabitat.id, newStatus);
    if (updated) {
      setSelectedHabitat(updated);
      setDataVersion((version) => version + 1);
    }
  };

  const handleSaveNotes = async () => {
    if (!isEditableTarget(selectedHabitat)) return;

    const updated = await updateHabitatNotes(selectedHabitat.id, notes);
    if (updated) {
      setSelectedHabitat(updated);
      setDataVersion((version) => version + 1);
    }
  };

  const handleMarkAsTreated = async () => {
    if (!isEditableTarget(selectedHabitat)) return;

    // Photo is optional. Persist any pending upload first so it is stored
    // alongside the treated status.
    if (uploadedPhoto && uploadedPhoto !== selectedHabitat.proof_photo) {
      const photoUpdated = await updateHabitatPhoto(selectedHabitat.id, uploadedPhoto);
      if (photoUpdated) {
        setSelectedHabitat(photoUpdated);
        setDataVersion((version) => version + 1);
      }
    }

    handleStatusChange('treated');
  };

  const handleExport = async (format: 'csv' | 'geojson') => {
    if (format === 'csv') {
      const csv = [
        'ID,Latitude,Longitude,Probability,Risk Level,Status,Source,Run,Team,Last Updated',
        ...filteredHabitats.map((h) =>
          `${h.id},${h.coordinates.lat},${h.coordinates.lng},${h.probability},${h.risk_level},${h.status},${h.source ?? 'target'},${h.run_label ?? ''},${h.assigned_team},${h.last_updated}`
        ),
      ].join('\n');
      const blob = new Blob([csv], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'habitats.csv';
      a.click();
      URL.revokeObjectURL(url);
    } else {
      const geojson = {
        type: 'FeatureCollection',
        features: filteredHabitats.map((h) => ({
          type: 'Feature',
          properties: {
            id: h.id,
            probability: h.probability,
            status: h.status,
            source: h.source ?? 'target',
            run_label: h.run_label ?? null,
          },
          geometry: { type: 'Point', coordinates: [h.coordinates.lng, h.coordinates.lat] },
        })),
      };
      const blob = new Blob([JSON.stringify(geojson, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'habitats.geojson';
      a.click();
      URL.revokeObjectURL(url);
    }
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setUploadedPhoto(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleSavePhoto = async () => {
    if (!isEditableTarget(selectedHabitat) || !uploadedPhoto) return;

    const updated = await updateHabitatPhoto(selectedHabitat.id, uploadedPhoto);
    if (updated) {
      setSelectedHabitat(updated);
      setUploadedPhoto(null);
      setDataVersion((version) => version + 1);
    }
  };

  return (
    <div className="flex flex-col h-screen">
      <Navbar />

      <div className="flex-1 relative">
        {/* Toolbar */}
        <div className="absolute top-4 left-4 right-4 z-[1000] flex gap-3">
          <div className="flex-1 flex gap-3 bg-[#161B22] border border-[#30363D] rounded-lg p-3 shadow-xl">
            <div className="flex-1 relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-[#8B949E]" />
              <Input
                placeholder="Search by ID or coordinates..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10 bg-[#0D1117] border-[#30363D] text-[#E6EDF3]"
              />
            </div>

            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-48 bg-[#0D1117] border-[#30363D] text-[#E6EDF3]">
                <SelectValue placeholder="Filter by status" />
              </SelectTrigger>
              <SelectContent className="bg-[#161B22] border-[#30363D]">
                <SelectItem value="all">All Status</SelectItem>
                <SelectItem value="pending">Pending</SelectItem>
                <SelectItem value="in_progress">In Progress</SelectItem>
                <SelectItem value="treated">Treated</SelectItem>
              </SelectContent>
            </Select>

            <Select
              value={colorMode}
              onValueChange={(value) => setColorMode(value as 'status' | 'risk')}
              disabled={isFieldWorker}
            >
              <SelectTrigger className="w-52 bg-[#0D1117] border-[#30363D] text-[#E6EDF3]">
                <SelectValue placeholder="Color mode" />
              </SelectTrigger>
              <SelectContent className="bg-[#161B22] border-[#30363D]">
                <SelectItem value="status">Status Colors (R/Y/G)</SelectItem>
                {!isFieldWorker && <SelectItem value="risk">Risk Colors</SelectItem>}
              </SelectContent>
            </Select>

            <Select
              value={effectivePointSource}
              onValueChange={setPointSource}
              disabled={isFieldWorker}
            >
              <SelectTrigger className="w-56 bg-[#0D1117] border-[#30363D] text-[#E6EDF3]">
                <SelectValue placeholder="Display points" />
              </SelectTrigger>
              <SelectContent className="bg-[#161B22] border-[#30363D]">
                <SelectItem value="targets">Operational Targets</SelectItem>
                {!isFieldWorker && (
                  <SelectItem value="training_points">Training Points (Seeds)</SelectItem>
                )}
                {!isFieldWorker && (
                  <SelectItem value="raw_predictions">Saved Raw Predictions</SelectItem>
                )}
                {!isFieldWorker && (
                  <SelectItem value="clustered_predictions">Saved Clustered Predictions</SelectItem>
                )}
                {!isFieldWorker && (
                  <SelectItem value="targets_and_raw">Targets + Raw Predictions</SelectItem>
                )}
              </SelectContent>
            </Select>

            <Select
              value={selectedRunId}
              onValueChange={setSelectedRunId}
              disabled={isFieldWorker || effectivePointSource === 'targets' || predictionRuns.length === 0}
            >
              <SelectTrigger className="w-72 bg-[#0D1117] border-[#30363D] text-[#E6EDF3]">
                <SelectValue
                  placeholder={
                    predictionRuns.length === 0 ? 'No saved prediction runs yet' : 'Select saved run'
                  }
                />
              </SelectTrigger>
              <SelectContent className="bg-[#161B22] border-[#30363D]">
                {predictionRuns.map((run) => (
                  <SelectItem key={run.run_id} value={run.run_id}>
                    {new Date(run.run_at).toLocaleString()} | {run.raw_prediction_count} raw / {run.cluster_target_count} clustered
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleExport('csv')}
                className="border-[#30363D] text-[#E6EDF3] hover:bg-[#30363D]"
              >
                <Download className="w-4 h-4 mr-2" />
                CSV
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleExport('geojson')}
                className="border-[#30363D] text-[#E6EDF3] hover:bg-[#30363D]"
              >
                <Download className="w-4 h-4 mr-2" />
                GeoJSON
              </Button>
            </div>
          </div>
        </div>

        {/* Map */}
        <HabitatMap
          habitats={filteredHabitats}
          selectedHabitat={selectedHabitat}
          onHabitatClick={handleHabitatClick}
          colorMode={colorMode}
        />

        {/* Side panel */}
        {selectedHabitat && (
          <div className="absolute top-4 right-4 bottom-4 w-96 bg-[#161B22] border border-[#30363D] rounded-lg shadow-xl z-[1000] overflow-hidden flex flex-col">
            <div className="p-4 border-b border-[#30363D] flex items-center justify-between">
              <h3 className="text-lg font-semibold text-[#E6EDF3]">Habitat Details</h3>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setSelectedHabitat(null)}
                className="text-[#8B949E] hover:text-[#E6EDF3] hover:bg-[#30363D]"
              >
                <X className="w-4 h-4" />
              </Button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              <div>
                <div className="font-mono text-sm text-[#8B949E] mb-1">Habitat ID</div>
                <div className="font-mono text-lg text-[#E6EDF3]">{selectedHabitat.id}</div>
              </div>

              <div>
                <div className="font-mono text-sm text-[#8B949E] mb-1">Coordinates</div>
                <div className="font-mono text-sm text-[#E6EDF3]">
                  {selectedHabitat.coordinates?.lat?.toFixed?.(6) ?? 'N/A'}, {selectedHabitat.coordinates?.lng?.toFixed?.(6) ?? 'N/A'}
                </div>
              </div>

              <div>
                <div className="text-sm text-[#8B949E] mb-1">Source</div>
                <div className="text-[#E6EDF3]">
                  {selectedHabitat.source === 'prediction_raw'
                    ? 'Saved Raw Prediction'
                    : selectedHabitat.source === 'prediction_clustered'
                      ? 'Saved Clustered Prediction'
                      : selectedHabitat.source === 'training_point'
                        ? `Training Point (${selectedHabitat.seed_label === 'present' ? 'Habitat Present' : 'Habitat Absent'})`
                      : 'Operational Target'}
                </div>
              </div>

              {selectedHabitat.run_label && (
                <div>
                  <div className="text-sm text-[#8B949E] mb-1">Saved Run</div>
                  <div className="text-sm text-[#E6EDF3]">{selectedHabitat.run_label}</div>
                </div>
              )}

              <div className="flex gap-3">
                <div className="flex-1">
                  <div className="text-sm text-[#8B949E] mb-1">Probability</div>
                  <div className={`inline-block px-3 py-1 rounded text-sm font-semibold ${selectedHabitat.probability > 50
                      ? 'bg-[#F85149]/20 text-[#F85149]'
                      : selectedHabitat.probability > 0
                        ? 'bg-[#D29922]/20 text-[#D29922]'
                        : 'bg-[#3FB950]/20 text-[#3FB950]'
                    }`}>
                    {selectedHabitat.probability}% Risk
                  </div>
                </div>

                <div className="flex-1">
                  <div className="text-sm text-[#8B949E] mb-1">Risk Level</div>
                  <div className={`inline-block px-3 py-1 rounded text-sm font-semibold ${selectedHabitat.risk_level === 'high'
                      ? 'bg-[#F85149]/20 text-[#F85149]'
                      : selectedHabitat.risk_level === 'medium'
                        ? 'bg-[#D29922]/20 text-[#D29922]'
                        : 'bg-[#3FB950]/20 text-[#3FB950]'
                    }`}>
                    {selectedHabitat.risk_level === 'none' ? 'NO RISK' : selectedHabitat.risk_level.toUpperCase()}
                  </div>
                </div>
              </div>

              <div>
                <div className="text-sm text-[#8B949E] mb-1">Last Updated</div>
                <div className="text-sm text-[#E6EDF3]">
                  {new Date(selectedHabitat.last_updated).toLocaleString()}
                </div>
              </div>

              {isEditableTarget(selectedHabitat) ? (
                <>
                  <div>
                    <Label htmlFor="status" className="text-[#E6EDF3]">Status</Label>
                    {selectedHabitat.status === 'treated' ? (
                      <div className="mt-2 rounded-md border border-[#30363D] bg-[#0D1117] px-3 py-2 text-sm text-[#3FB950]">
                        Treated
                      </div>
                    ) : (
                      <Select
                        value={selectedHabitat.status}
                        onValueChange={(value) =>
                          handleStatusChange(value as 'pending' | 'in_progress')
                        }
                      >
                        <SelectTrigger className="mt-2 bg-[#0D1117] border-[#30363D] text-[#E6EDF3]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="bg-[#161B22] border-[#30363D]">
                          <SelectItem value="pending">Pending</SelectItem>
                          <SelectItem value="in_progress">In Progress</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                    <div className="mt-2 text-xs text-[#8B949E]">
                      Current: {toStatusLabel(selectedHabitat.status)}
                    </div>
                  </div>

                  <div>
                    <div className="text-sm text-[#8B949E] mb-1">Assigned Team</div>
                    <div className="text-[#E6EDF3]">{selectedHabitat.assigned_team}</div>
                  </div>

                  <div>
                    <Label htmlFor="notes" className="text-[#E6EDF3]">Verification Notes</Label>
                    <Textarea
                      id="notes"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Add notes about this habitat..."
                      className="mt-2 bg-[#0D1117] border-[#30363D] text-[#E6EDF3] min-h-[100px]"
                    />
                  </div>

                  <div className="flex gap-2">
                    <Button
                      onClick={handleSaveNotes}
                      variant="outline"
                      className="flex-1 border-[#30363D] text-[#E6EDF3] hover:bg-[#30363D]"
                    >
                      Save Notes
                    </Button>
                    <Button
                      onClick={handleMarkAsTreated}
                      disabled={selectedHabitat.status === 'treated'}
                      className="flex-1 bg-[#3FB950] hover:bg-[#3FB950]/90 text-[#0D1117]"
                    >
                      Mark as Treated
                    </Button>
                  </div>

                  <div className="mt-4">
                    <Label htmlFor="photo" className="text-[#E6EDF3]">
                      Proof Photo <span className="text-[#8B949E] text-xs font-normal">(optional)</span>
                    </Label>
                    <div className="text-xs text-[#8B949E] mt-1 mb-2">
                      {selectedHabitat.proof_photo
                        ? 'Photo proof on file'
                        : 'Optional: attach a photo for verification.'}
                    </div>
                    <div className="mt-2">
                      <input
                        type="file"
                        id="photo"
                        accept="image/*"
                        onChange={handlePhotoUpload}
                        className="hidden"
                      />
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => document.getElementById('photo')?.click()}
                        className="border-[#30363D] text-[#E6EDF3] hover:bg-[#30363D]"
                      >
                        <Upload className="w-4 h-4 mr-2" />
                        {uploadedPhoto ? 'Change Photo' : 'Upload Photo'}
                      </Button>
                    </div>
                    {uploadedPhoto && (
                      <div className="mt-2">
                        <img
                          src={uploadedPhoto}
                          alt="Proof of treatment"
                          className="w-full h-40 object-cover rounded-lg border border-[#30363D]"
                        />
                        {uploadedPhoto !== selectedHabitat.proof_photo && (
                          <Button
                            onClick={handleSavePhoto}
                            size="sm"
                            className="mt-2 w-full bg-[#58A6FF] hover:bg-[#58A6FF]/90 text-[#0D1117]"
                          >
                            Save Photo
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div className="rounded-lg border border-[#30363D] bg-[#0D1117] p-3 text-sm text-[#8B949E] space-y-2">
                  <p>
                    Saved prediction points and training seeds are read-only here. Operational follow-up uses
                    clustered targets from the pipeline.
                  </p>
                  {isFieldWorker && (
                    <p className="text-[#D29922] border border-[#D29922]/30 rounded-md px-2 py-2 bg-[#D29922]/5">
                      <span className="font-medium text-[#E6EDF3]">Mark complete:</span> set{' '}
                      <strong className="text-[#E6EDF3]">Display points</strong> to{' '}
                      <strong className="text-[#E6EDF3]">Operational Targets</strong>, tap a site on the map, then use{' '}
                      <strong className="text-[#E6EDF3]">Mark as Treated</strong> at the bottom of this panel (after
                      Pending / In Progress if needed).
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

      </div>
    </div>
  );
}