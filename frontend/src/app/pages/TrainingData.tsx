import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { LayoutDashboard, Database, Upload, Plus, Trash2, Download, RefreshCw } from 'lucide-react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import Navbar from '../components/Navbar';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Textarea } from '../components/ui/textarea';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table';
import { Switch } from '../components/ui/switch';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '../components/ui/alert-dialog';
import { getAuth } from '../../lib/auth';
import { GroundTruthPoint } from '../../lib/mockData';
import {
  getAllGroundTruthPoints,
  loadGroundTruthPoints,
  addGroundTruthPoints,
  deleteGroundTruthPoint,
  updateSeedUseInModel,
} from '../../lib/habitatStore';
import '../../styles/leaflet.css';

interface StagedPoint {
  lat: number;
  lng: number;
  label: 'present' | 'absent';
  date_observed: string;
  notes: string;
}

export default function TrainingData() {
  const navigate = useNavigate();
  const auth = getAuth();
  const mapRef = useRef<L.Map | null>(null);

  const [stagedPoints, setStagedPoints] = useState<StagedPoint[]>([]);
  const [existingPoints, setExistingPoints] = useState<GroundTruthPoint[]>([]);
  const [seedsHydrated, setSeedsHydrated] = useState(false);
  const [filterLabel, setFilterLabel] = useState('all');
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [isRetraining, setIsRetraining] = useState(false);

  useEffect(() => {
    loadGroundTruthPoints().then((rows) => {
      setExistingPoints(rows);
      setSeedsHydrated(true);
    });
  }, []);

  const seedsEnabledForModel = existingPoints.filter((p) => p.use_in_model !== false).length;
  const pointCount = existingPoints.length;
  /** Same rule as the API: RF when more than 50 *enabled* seeds — must follow table toggles, not cached admin stats. */
  const modelMode = seedsEnabledForModel > 50 ? 'random_forest' : 'deterministic';

  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [label, setLabel] = useState<'present' | 'absent'>('present');
  const [dateObserved, setDateObserved] = useState(new Date().toISOString().split('T')[0]);
  const [notes, setNotes] = useState('');

  // Initialize map
  useEffect(() => {
    if (!mapRef.current) {
      const map = L.map('training-map', {
        center: [-0.1022, 34.7617],
        zoom: 11,
        zoomControl: true,
      });

      L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
        attribution: '&copy; OpenStreetMap &copy; CARTO',
        subdomains: 'abcd',
        maxZoom: 20,
      }).addTo(map);

      mapRef.current = map;
    }

    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  // Update map markers
  useEffect(() => {
    if (!mapRef.current) return;

    const map = mapRef.current;
    map.eachLayer((layer) => {
      if (layer instanceof L.CircleMarker) {
        layer.remove();
      }
    });

    // Add existing points
    existingPoints.forEach((point) => {
      const useModel = point.use_in_model !== false;
      const color = useModel
        ? point.label === 'present'
          ? '#3FB950'
          : '#F85149'
        : '#484F58';
      L.circleMarker([point.lat, point.lng], {
        radius: 6,
        fillColor: color,
        color: '#fff',
        weight: 2,
        opacity: 1,
        fillOpacity: useModel ? 0.75 : 0.35,
      })
        .bindTooltip(`${point.id}: ${point.label}${useModel ? '' : ' (excluded from model)'}`)
        .addTo(map);
    });

    // Add staged points
    stagedPoints.forEach((point, index) => {
      const color = point.label === 'present' ? '#3FB950' : '#F85149';
      L.circleMarker([point.lat, point.lng], {
        radius: 6,
        fillColor: color,
        color: '#58A6FF',
        weight: 3,
        opacity: 1,
        fillOpacity: 0.9,
        className: 'marker-pulse',
      })
        .bindTooltip(`Staged: ${point.label}`)
        .addTo(map);
    });
  }, [existingPoints, stagedPoints]);

  const handleAddPoint = () => {
    const latNum = parseFloat(lat);
    const lngNum = parseFloat(lng);

    if (isNaN(latNum) || isNaN(lngNum)) {
      alert('Please enter valid coordinates');
      return;
    }

    setStagedPoints([
      ...stagedPoints,
      {
        lat: latNum,
        lng: lngNum,
        label,
        date_observed: dateObserved,
        notes,
      },
    ]);

    // Reset form
    setLat('');
    setLng('');
    setNotes('');
  };

  const handleRemoveStaged = (index: number) => {
    setStagedPoints(stagedPoints.filter((_, i) => i !== index));
  };

  const handleClearAll = () => {
    setStagedPoints([]);
  };

  const DUPLICATE_THRESHOLD = 0.0001; // ~11 metres

  const isDuplicate = (lat: number, lng: number): boolean =>
    existingPoints.some(
      (p) => Math.abs(p.lat - lat) < DUPLICATE_THRESHOLD && Math.abs(p.lng - lng) < DUPLICATE_THRESHOLD
    );

  const handleSubmit = async () => {
    if (stagedPoints.length === 0) return;

    const duplicates = stagedPoints.filter((p) => isDuplicate(p.lat, p.lng));
    if (duplicates.length > 0) {
      alert('Point is already in database');
      return;
    }

    await addGroundTruthPoints(
      stagedPoints.map((p) => ({
        ...p,
        submitted_by: auth?.name || 'Unknown',
      }))
    );

    const refreshed = await loadGroundTruthPoints();
    setExistingPoints(refreshed);
    setStagedPoints([]);
  };

  const handleDelete = (id: string) => {
    setDeleteId(id);
  };

  const confirmDelete = async () => {
    if (deleteId) {
      await deleteGroundTruthPoint(deleteId);
      setExistingPoints(getAllGroundTruthPoints());
      setDeleteId(null);
    }
  };

  const handleToggleUseInModel = async (id: string, use_in_model: boolean) => {
    setExistingPoints((prev) =>
      prev.map((p) => (p.id === id ? { ...p, use_in_model } : p)),
    );
    try {
      await updateSeedUseInModel(id, use_in_model);
      setExistingPoints([...getAllGroundTruthPoints()]);
    } catch {
      setExistingPoints((prev) =>
        prev.map((p) => (p.id === id ? { ...p, use_in_model: !use_in_model } : p)),
      );
    }
  };

  const normalizeDate = (raw: string): string => {
    if (!raw) return new Date().toISOString().split('T')[0];

    // Already YYYY-MM-DD
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;

    // Excel serial number (e.g. 45627)
    const serial = Number(raw);
    if (!isNaN(serial) && serial > 30000 && serial < 60000) {
      const d = new Date((serial - 25569) * 86400000);
      return d.toISOString().split('T')[0];
    }

    // Try native Date parsing for formats like "Dec-24", "12/1/2024", etc.
    const parsed = new Date(raw);
    if (!isNaN(parsed.getTime()) && parsed.getFullYear() > 1990) {
      return parsed.toISOString().split('T')[0];
    }

    return new Date().toISOString().split('T')[0];
  };

  const parseCsvRows = (csvText: string): StagedPoint[] => {
    const lines = csvText.trim().split('\n');
    const newPoints: StagedPoint[] = [];

    const headerLine = lines[0].toLowerCase();
    const startIndex = headerLine.includes('lat') || headerLine.includes('lon') ? 1 : 0;

    for (let i = startIndex; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;

      const values = line.split(',').map(v => v.trim());
      if (values.length < 4) continue;

      let col0 = parseFloat(values[0]);
      let col1 = parseFloat(values[1]);
      if (isNaN(col0) || isNaN(col1)) continue;

      // Auto-detect column order: longitudes in Kenya are ~34-42,
      // latitudes are roughly -5 to 5. If the first column looks like
      // a longitude (absolute value > 10), swap to lat/lng.
      let lat: number, lng: number;
      if (Math.abs(col0) > 10) {
        lng = col0;
        lat = col1;
      } else {
        lat = col0;
        lng = col1;
      }

      const labelValue = values[3].toLowerCase();
      const label: 'present' | 'absent' =
        labelValue === 'positive' || labelValue === 'present' || labelValue === '1'
          ? 'present'
          : 'absent';

      newPoints.push({
        lat,
        lng,
        label,
        date_observed: normalizeDate(values[2]),
        notes: '',
      });
    }
    return newPoints;
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const ext = file.name.split('.').pop()?.toLowerCase();

    try {
      let newPoints: StagedPoint[] = [];

      if (ext === 'xlsx' || ext === 'xls') {
        const { read, utils } = await import('xlsx');
        const data = await file.arrayBuffer();
        const wb = read(data, { cellDates: true });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const csvText: string = utils.sheet_to_csv(ws, { dateNF: 'yyyy-mm-dd' });
        newPoints = parseCsvRows(csvText);
      } else {
        const csvText = await file.text();
        newPoints = parseCsvRows(csvText);
      }

      if (newPoints.length === 0) {
        alert('No valid data points found. Expected columns: lat, lng, date, label (or lng, lat, date, label).');
        return;
      }

      setStagedPoints([...stagedPoints, ...newPoints]);
    } catch (error) {
      alert('Could not parse file. Supported formats: .csv, .xlsx');
    }
  };

  const handleExport = (format: 'csv' | 'geojson') => {
    const filtered = filterLabel === 'all'
      ? existingPoints
      : existingPoints.filter((p) => p.label === filterLabel);

    if (format === 'csv') {
      const csv = [
        'ID,Latitude,Longitude,Label,Date Observed,Submitted By,Use In Model,Notes',
        ...filtered.map((p) =>
          `${p.id},${p.lat},${p.lng},${p.label},${p.date_observed},${p.submitted_by},${p.use_in_model !== false ? 'yes' : 'no'},"${p.notes}"`
        ),
      ].join('\n');

      const blob = new Blob([csv], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'training-data.csv';
      a.click();
    } else {
      const geojson = {
        type: 'FeatureCollection',
        features: filtered.map((p) => ({
          type: 'Feature',
          properties: {
            id: p.id,
            label: p.label,
            date_observed: p.date_observed,
            submitted_by: p.submitted_by,
            notes: p.notes,
            use_in_model: p.use_in_model !== false,
          },
          geometry: {
            type: 'Point',
            coordinates: [p.lng, p.lat],
          },
        })),
      };

      const blob = new Blob([JSON.stringify(geojson, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'training-data.geojson';
      a.click();
    }
  };

  const handleRetrain = async () => {
    setIsRetraining(true);
    // Simulate retraining
    await new Promise((resolve) => setTimeout(resolve, 2000));
    setIsRetraining(false);
  };

  const filteredExisting = filterLabel === 'all'
    ? existingPoints
    : existingPoints.filter((p) => p.label === filterLabel);

  return (
    <div className="flex flex-col h-screen">
      <Navbar />

      <div className="flex flex-1 overflow-hidden">
        {/* Sidebar */}
        <div className="w-64 bg-[#161B22] border-r border-[#30363D] p-4">
          <nav className="space-y-2">
            <Button
              variant="ghost"
              className="w-full justify-start text-[#8B949E] hover:text-[#E6EDF3] hover:bg-[#30363D]"
              onClick={() => navigate('/dashboard')}
            >
              <LayoutDashboard className="w-4 h-4 mr-3" />
              Overview
            </Button>
            <Button
              variant="ghost"
              className="w-full justify-start text-[#E6EDF3] bg-[#30363D]"
            >
              <Database className="w-4 h-4 mr-3" />
              Training Data
            </Button>
          </nav>
        </div>

        {/* Main content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          <h1 className="text-2xl font-semibold text-[#E6EDF3]">Ground Truth Training Data</h1>

          {/* Model mode indicator */}
          <Card className="bg-[#161B22] border-[#30363D]">
            <CardContent className="pt-6">
              {!seedsHydrated ? (
                <div className="text-sm text-[#8B949E]">Loading training points…</div>
              ) : (
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-sm text-[#8B949E] mb-1">Current Model Mode</div>
                  <div className={`text-lg font-semibold ${modelMode === 'random_forest'
                      ? 'text-[#3FB950]'
                      : 'text-[#D29922]'
                    }`}>
                    {modelMode === 'random_forest'
                      ? `High Data Mode — Random Forest Active ✓`
                      : `Low Data Mode — Deterministic Model Active ⚠`}
                  </div>
                  <div className="text-sm text-[#8B949E] mt-1">
                    {seedsEnabledForModel} of {pointCount} point{pointCount === 1 ? '' : 's'} feed the model
                  </div>
                  <p className="text-xs text-[#6E7681] mt-2 max-w-xl leading-relaxed">
                    Pipeline / GEE use only points left <strong className="text-[#8B949E]">on</strong> here.
                    Random Forest runs only when <strong className="text-[#8B949E]">more than 50</strong> of those are on
                    (e.g. 53 on minus 2 off still leaves 51 on → RF).
                  </p>
                </div>
                <Button
                  onClick={handleRetrain}
                  disabled={isRetraining}
                  className="bg-[#58A6FF] hover:bg-[#58A6FF]/90 text-[#0D1117]"
                >
                  {isRetraining ? (
                    <>
                      <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
                      Retraining...
                    </>
                  ) : (
                    <>
                      <RefreshCw className="w-4 h-4 mr-2" />
                      Retrain Model
                    </>
                  )}
                </Button>
              </div>
              )}
            </CardContent>
          </Card>

          <div className="grid grid-cols-2 gap-6">
            {/* Input form */}
            <Card className="bg-[#161B22] border-[#30363D]">
              <CardHeader>
                <CardTitle className="text-[#E6EDF3]">Add Ground Truth Point</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* CSV Upload Instructions */}
                <div className="bg-[#0D1117] border border-[#30363D] rounded-lg p-4 mb-4">
                  <div className="text-sm text-[#58A6FF] font-semibold mb-2">Upload Format (CSV or Excel)</div>
                  <div className="text-xs text-[#8B949E] space-y-1 font-mono">
                    <div>Column 1: Latitude or Longitude</div>
                    <div>Column 2: Longitude or Latitude</div>
                    <div>Column 3: Date (YYYY-MM-DD)</div>
                    <div>Column 4: Label (positive/negative or present/absent)</div>
                  </div>
                  <div className="mt-2 text-xs text-[#8B949E]">
                    Lat/Lng order is auto-detected. Supports <span className="text-[#E6EDF3]">.csv</span> and <span className="text-[#E6EDF3]">.xlsx</span> files.
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor="lat" className="text-[#E6EDF3]">Latitude</Label>
                    <Input
                      id="lat"
                      type="number"
                      step="0.000001"
                      placeholder="-0.1022"
                      value={lat}
                      onChange={(e) => setLat(e.target.value)}
                      className="mt-2 bg-[#0D1117] border-[#30363D] text-[#E6EDF3] font-mono"
                    />
                  </div>
                  <div>
                    <Label htmlFor="lng" className="text-[#E6EDF3]">Longitude</Label>
                    <Input
                      id="lng"
                      type="number"
                      step="0.000001"
                      placeholder="34.7617"
                      value={lng}
                      onChange={(e) => setLng(e.target.value)}
                      className="mt-2 bg-[#0D1117] border-[#30363D] text-[#E6EDF3] font-mono"
                    />
                  </div>
                </div>

                <div>
                  <Label htmlFor="label" className="text-[#E6EDF3]">Label</Label>
                  <Select value={label} onValueChange={(v) => setLabel(v as 'present' | 'absent')}>
                    <SelectTrigger className="mt-2 bg-[#0D1117] border-[#30363D] text-[#E6EDF3]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-[#161B22] border-[#30363D]">
                      <SelectItem value="present">Habitat Present</SelectItem>
                      <SelectItem value="absent">Habitat Absent</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <Label htmlFor="date" className="text-[#E6EDF3]">Date Observed</Label>
                  <Input
                    id="date"
                    type="date"
                    value={dateObserved}
                    onChange={(e) => setDateObserved(e.target.value)}
                    className="mt-2 bg-[#0D1117] border-[#30363D] text-[#E6EDF3]"
                  />
                </div>

                <div>
                  <Label htmlFor="notes-input" className="text-[#E6EDF3]">Notes (Optional)</Label>
                  <Textarea
                    id="notes-input"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Additional observations..."
                    className="mt-2 bg-[#0D1117] border-[#30363D] text-[#E6EDF3]"
                  />
                </div>

                <div className="flex gap-2">
                  <Button
                    onClick={handleAddPoint}
                    className="flex-1 bg-[#58A6FF] hover:bg-[#58A6FF]/90 text-[#0D1117]"
                  >
                    <Plus className="w-4 h-4 mr-2" />
                    Add Point
                  </Button>

                  <Button
                    variant="outline"
                    className="border-[#30363D] text-[#E6EDF3] hover:bg-[#30363D]"
                    onClick={() => document.getElementById('csv-upload')?.click()}
                  >
                    <Upload className="w-4 h-4 mr-2" />
                    Upload CSV
                  </Button>
                  <input
                    id="csv-upload"
                    type="file"
                    accept=".csv,.txt,.xlsx,.xls"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </div>
              </CardContent>
            </Card>

            {/* Map preview */}
            <Card className="bg-[#161B22] border-[#30363D]">
              <CardHeader>
                <CardTitle className="text-[#E6EDF3]">Map Preview</CardTitle>
              </CardHeader>
              <CardContent>
                <div id="training-map" className="w-full h-[400px] rounded-lg overflow-hidden" />
                <div className="mt-4 flex gap-4 text-sm">
                  <div className="flex items-center gap-2">
                    <div className="w-3 h-3 rounded-full bg-[#3FB950]" />
                    <span className="text-[#8B949E]">Habitat Present</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="w-3 h-3 rounded-full bg-[#F85149]" />
                    <span className="text-[#8B949E]">Habitat Absent</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="w-3 h-3 rounded-full bg-[#484F58]" />
                    <span className="text-[#8B949E]">Excluded from model</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="w-3 h-3 rounded-full bg-[#58A6FF] border-2 border-white" />
                    <span className="text-[#8B949E]">Staged</span>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Staging table */}
          {stagedPoints.length > 0 && (
            <Card className="bg-[#161B22] border-[#30363D]">
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle className="text-[#E6EDF3]">Staged Points ({stagedPoints.length})</CardTitle>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleClearAll}
                      className="border-[#30363D] text-[#8B949E] hover:bg-[#30363D]"
                    >
                      Clear All
                    </Button>
                    <Button
                      size="sm"
                      onClick={handleSubmit}
                      className="bg-[#3FB950] hover:bg-[#3FB950]/90 text-[#0D1117]"
                    >
                      Submit to Database
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <div className="border border-[#30363D] rounded-lg overflow-hidden">
                  <Table>
                    <TableHeader>
                      <TableRow className="border-[#30363D]">
                        <TableHead className="text-[#8B949E]">Latitude</TableHead>
                        <TableHead className="text-[#8B949E]">Longitude</TableHead>
                        <TableHead className="text-[#8B949E]">Label</TableHead>
                        <TableHead className="text-[#8B949E]">Date</TableHead>
                        <TableHead className="text-[#8B949E]">Notes</TableHead>
                        <TableHead className="text-[#8B949E]"></TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {stagedPoints.map((point, index) => (
                        <TableRow key={index} className="border-[#30363D]">
                          <TableCell className="font-mono text-[#E6EDF3]">{point.lat?.toFixed?.(6) ?? 'N/A'}</TableCell>
                          <TableCell className="font-mono text-[#E6EDF3]">{point.lng?.toFixed?.(6) ?? 'N/A'}</TableCell>
                          <TableCell>
                            <span className={`inline-block px-2 py-1 rounded text-xs font-semibold ${point.label === 'present'
                                ? 'bg-[#3FB950]/20 text-[#3FB950]'
                                : 'bg-[#F85149]/20 text-[#F85149]'
                              }`}>
                              {point.label}
                            </span>
                          </TableCell>
                          <TableCell className="text-[#8B949E]">{point.date_observed}</TableCell>
                          <TableCell className="text-sm text-[#8B949E]">{point.notes || '—'}</TableCell>
                          <TableCell>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleRemoveStaged(index)}
                              className="text-[#F85149] hover:text-[#F85149] hover:bg-[#F85149]/10"
                            >
                              <Trash2 className="w-4 h-4" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Existing records */}
          <Card className="bg-[#161B22] border-[#30363D]">
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="text-[#E6EDF3]">Existing Records ({filteredExisting.length})</CardTitle>
                <div className="flex gap-2">
                  <Select value={filterLabel} onValueChange={setFilterLabel}>
                    <SelectTrigger className="w-48 bg-[#0D1117] border-[#30363D] text-[#E6EDF3]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-[#161B22] border-[#30363D]">
                      <SelectItem value="all">All Labels</SelectItem>
                      <SelectItem value="present">Habitat Present</SelectItem>
                      <SelectItem value="absent">Habitat Absent</SelectItem>
                    </SelectContent>
                  </Select>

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
            </CardHeader>
            <CardContent>
              {!seedsHydrated ? (
                <div className="text-sm text-[#8B949E] py-8 text-center">Loading training points…</div>
              ) : (
              <div className="border border-[#30363D] rounded-lg overflow-hidden max-h-[500px] overflow-y-auto">
                <Table>
                  <TableHeader className="sticky top-0 bg-[#161B22]">
                    <TableRow className="border-[#30363D]">
                      <TableHead className="text-[#8B949E]">ID</TableHead>
                      <TableHead className="text-[#8B949E]">Latitude</TableHead>
                      <TableHead className="text-[#8B949E]">Longitude</TableHead>
                      <TableHead className="text-[#8B949E]">Label</TableHead>
                      <TableHead className="text-[#8B949E]">Date Observed</TableHead>
                      <TableHead className="text-[#8B949E]">Submitted By</TableHead>
                      <TableHead className="text-[#8B949E] text-center w-[100px]">Use in model</TableHead>
                      <TableHead className="text-[#8B949E]"></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredExisting.map((point) => (
                      <TableRow
                        key={point.id}
                        className={`border-[#30363D] ${point.use_in_model === false ? 'opacity-60' : ''}`}
                      >
                        <TableCell className="font-mono text-[#E6EDF3]">{point.id}</TableCell>
                        <TableCell className="font-mono text-[#E6EDF3]">{point.lat?.toFixed?.(6) ?? 'N/A'}</TableCell>
                        <TableCell className="font-mono text-[#E6EDF3]">{point.lng?.toFixed?.(6) ?? 'N/A'}</TableCell>
                        <TableCell>
                          <span className={`inline-block px-2 py-1 rounded text-xs font-semibold ${point.label === 'present'
                              ? 'bg-[#3FB950]/20 text-[#3FB950]'
                              : 'bg-[#F85149]/20 text-[#F85149]'
                            }`}>
                            {point.label}
                          </span>
                        </TableCell>
                        <TableCell className="text-[#8B949E]">{point.date_observed}</TableCell>
                        <TableCell className="text-[#8B949E]">{point.submitted_by}</TableCell>
                        <TableCell className="text-center">
                          <Switch
                            checked={point.use_in_model !== false}
                            onCheckedChange={(v) => void handleToggleUseInModel(point.id, v)}
                            className="data-[state=checked]:bg-[#3FB950]"
                          />
                        </TableCell>
                        <TableCell>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleDelete(point.id)}
                            className="text-[#F85149] hover:text-[#F85149] hover:bg-[#F85149]/10"
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Delete confirmation dialog */}
      <AlertDialog open={!!deleteId} onOpenChange={() => setDeleteId(null)}>
        <AlertDialogContent className="bg-[#161B22] border-[#30363D]">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[#E6EDF3]">Delete Training Point</AlertDialogTitle>
            <AlertDialogDescription className="text-[#8B949E]">
              Are you sure you want to delete this ground truth point? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="bg-[#30363D] text-[#E6EDF3] border-[#30363D] hover:bg-[#30363D]/80">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDelete}
              className="bg-[#F85149] text-white hover:bg-[#F85149]/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}