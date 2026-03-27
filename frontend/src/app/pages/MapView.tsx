import { useState, useMemo, useEffect } from 'react';
import { Search, Download, X, Camera, Upload } from 'lucide-react';
import Navbar from '../components/Navbar';
import HabitatMap from '../components/HabitatMap';
import { Input } from '../components/ui/input';
import { Button } from '../components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Textarea } from '../components/ui/textarea';
import { Label } from '../components/ui/label';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '../components/ui/alert-dialog';
import { Habitat } from '../../lib/mockData';
import { getAllHabitats, loadHabitats, updateHabitatStatus, updateHabitatNotes, updateHabitatPhoto } from '../../lib/habitatStore';
import { fetchPredictionHabitats, fetchPredictionPointRuns, type PredictionPointRun } from '../../lib/api';
import '../../styles/leaflet.css';

export default function MapView() {
  const [habitats, setHabitats] = useState<Habitat[]>(getAllHabitats());
  const [predictionRuns, setPredictionRuns] = useState<PredictionPointRun[]>([]);

  const [selectedHabitat, setSelectedHabitat] = useState<Habitat | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [pointSource, setPointSource] = useState<string>('targets_and_raw');
  const [selectedRunId, setSelectedRunId] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [notes, setNotes] = useState('');
  const [uploadedPhoto, setUploadedPhoto] = useState<string | null>(null);
  const [showPhotoRequiredDialog, setShowPhotoRequiredDialog] = useState(false);
  const [dataVersion, setDataVersion] = useState(0);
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

      if (pointSource === 'targets' || pointSource === 'targets_and_raw') {
        nextHabitats.push(...await loadHabitats());
      }

      const resolvedRunId =
        selectedRunId || predictionRuns[0]?.run_id;
      if (
        resolvedRunId &&
        (pointSource === 'raw_predictions' ||
          pointSource === 'clustered_predictions' ||
          pointSource === 'targets_and_raw')
      ) {
        nextHabitats.push(
          ...await fetchPredictionHabitats({
            runId: resolvedRunId,
            pointKind:
              pointSource === 'clustered_predictions'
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
          ? current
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
  }, [dataVersion, pointSource, predictionRuns, runLabelById, selectedRunId]);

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
  }, [habitats, statusFilter, searchQuery]);
  
  const handleHabitatClick = (habitat: Habitat) => {
    setSelectedHabitat(habitat);
    setNotes(habitat.notes);
    setUploadedPhoto(habitat.proof_photo || null);
  };
  
  const handleStatusChange = async (newStatus: Habitat['status']) => {
    if (!selectedHabitat || selectedHabitat.source !== 'target') return;
    
    const updated = await updateHabitatStatus(selectedHabitat.id, newStatus);
    if (updated) {
      setSelectedHabitat(updated);
      setDataVersion((version) => version + 1);
    }
  };
  
  const handleSaveNotes = () => {
    if (!selectedHabitat || selectedHabitat.source !== 'target') return;
    
    const updated = updateHabitatNotes(selectedHabitat.id, notes);
    if (updated) {
      setSelectedHabitat(updated);
      setDataVersion((version) => version + 1);
    }
  };
  
  const handleMarkAsTreated = () => {
    if (!selectedHabitat || selectedHabitat.source !== 'target') return;
    
    // Check if photo has been uploaded and saved
    if (!selectedHabitat.proof_photo && !uploadedPhoto) {
      setShowPhotoRequiredDialog(true);
      return;
    }
    
    // If photo is uploaded but not saved, save it first
    if (uploadedPhoto && uploadedPhoto !== selectedHabitat.proof_photo) {
      const photoUpdated = updateHabitatPhoto(selectedHabitat.id, uploadedPhoto);
      if (photoUpdated) {
        setSelectedHabitat(photoUpdated);
        setDataVersion((version) => version + 1);
      }
    }
    
    // Now mark as treated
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
  
  const handleSavePhoto = () => {
    if (!selectedHabitat || selectedHabitat.source !== 'target' || !uploadedPhoto) {
      setShowPhotoRequiredDialog(true);
      return;
    }
    
    const updated = updateHabitatPhoto(selectedHabitat.id, uploadedPhoto);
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

            <Select value={pointSource} onValueChange={setPointSource}>
              <SelectTrigger className="w-56 bg-[#0D1117] border-[#30363D] text-[#E6EDF3]">
                <SelectValue placeholder="Display points" />
              </SelectTrigger>
              <SelectContent className="bg-[#161B22] border-[#30363D]">
                <SelectItem value="targets">Operational Targets</SelectItem>
                <SelectItem value="raw_predictions">Saved Raw Predictions</SelectItem>
                <SelectItem value="clustered_predictions">Saved Clustered Predictions</SelectItem>
                <SelectItem value="targets_and_raw">Targets + Raw Predictions</SelectItem>
              </SelectContent>
            </Select>

            <Select
              value={selectedRunId}
              onValueChange={setSelectedRunId}
              disabled={pointSource === 'targets' || predictionRuns.length === 0}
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
                  {selectedHabitat.coordinates.lat.toFixed(6)}, {selectedHabitat.coordinates.lng.toFixed(6)}
                </div>
              </div>

              <div>
                <div className="text-sm text-[#8B949E] mb-1">Source</div>
                <div className="text-[#E6EDF3]">
                  {selectedHabitat.source === 'prediction_raw'
                    ? 'Saved Raw Prediction'
                    : selectedHabitat.source === 'prediction_clustered'
                    ? 'Saved Clustered Prediction'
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
                  <div className={`inline-block px-3 py-1 rounded text-sm font-semibold ${
                    selectedHabitat.probability >= 85
                      ? 'bg-[#F85149]/20 text-[#F85149]'
                      : 'bg-[#D29922]/20 text-[#D29922]'
                  }`}>
                    {selectedHabitat.probability}% Risk
                  </div>
                </div>
                
                <div className="flex-1">
                  <div className="text-sm text-[#8B949E] mb-1">Risk Level</div>
                  <div className={`inline-block px-3 py-1 rounded text-sm font-semibold ${
                    selectedHabitat.risk_level === 'high'
                      ? 'bg-[#F85149]/20 text-[#F85149]'
                      : 'bg-[#D29922]/20 text-[#D29922]'
                  }`}>
                    {selectedHabitat.risk_level.toUpperCase()}
                  </div>
                </div>
              </div>
              
              <div>
                <div className="text-sm text-[#8B949E] mb-1">Last Updated</div>
                <div className="text-sm text-[#E6EDF3]">
                  {new Date(selectedHabitat.last_updated).toLocaleString()}
                </div>
              </div>

              {selectedHabitat.source === 'target' ? (
                <>
                  <div>
                    <Label htmlFor="status" className="text-[#E6EDF3]">Status</Label>
                    <Select
                      value={selectedHabitat.status}
                      onValueChange={(value) => handleStatusChange(value as Habitat['status'])}
                    >
                      <SelectTrigger className="mt-2 bg-[#0D1117] border-[#30363D] text-[#E6EDF3]">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="bg-[#161B22] border-[#30363D]">
                        <SelectItem value="pending">Pending</SelectItem>
                        <SelectItem value="in_progress">In Progress</SelectItem>
                        <SelectItem value="treated">Treated</SelectItem>
                      </SelectContent>
                    </Select>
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
                      Proof Photo {selectedHabitat.status !== 'treated' && <span className="text-[#F85149]">*</span>}
                    </Label>
                    <div className="text-xs text-[#8B949E] mt-1 mb-2">
                      {selectedHabitat.status !== 'treated' 
                        ? 'Required before marking as treated' 
                        : 'Photo proof on file'}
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
                <div className="rounded-lg border border-[#30363D] bg-[#0D1117] p-3 text-sm text-[#8B949E]">
                  Saved prediction points are read-only on the field map. Use them for review and display selection, while operational follow-up remains on clustered targets.
                </div>
              )}
            </div>
          </div>
        )}
        
        {/* Photo required dialog */}
        <AlertDialog open={showPhotoRequiredDialog} onOpenChange={setShowPhotoRequiredDialog}>
          <AlertDialogContent className="bg-[#161B22] border-[#30363D]">
            <AlertDialogHeader>
              <AlertDialogTitle className="text-[#E6EDF3]">Photo Required</AlertDialogTitle>
              <AlertDialogDescription className="text-[#8B949E]">
                A proof photo of the covered habitat is required before marking this habitat as treated. Please upload a photo first.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel className="bg-[#30363D] text-[#E6EDF3] border-[#30363D] hover:bg-[#30363D]/80">
                OK
              </AlertDialogCancel>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  );
}