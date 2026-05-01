import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Play, Clock, CheckCircle, XCircle, Loader2, X, ExternalLink, Timer } from 'lucide-react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import Navbar from '../components/Navbar';
import LocationSelector, { type SelectedRegion } from '../components/LocationSelector';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Progress } from '../components/ui/progress';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table';
import { mockPipelineRuns, PipelineRun } from '../../lib/mockData';
import {
  triggerPipeline,
  triggerGEEPipeline,
  triggerSAMPipeline,
  fetchAdminStats,
  type GEEPipelineResult,
  type GEETargetFeature,
  type PipelineMetrics,
  type PipelineRunHistoryItem,
} from '../../lib/api';
import { notifyHabitatsChanged } from '../../lib/habitatSync';
import { readLastPipelineRegion, writeLastPipelineRegion } from '../../lib/lastPipelineRegion';
import '../../styles/leaflet.css';

/** GEE low-data path uses internal id `gee_threshold`; same rule-stack as local deterministic. */
function displayPipelineModel(modelUsed: string | undefined | null): string {
  if (!modelUsed) return '—';
  if (modelUsed === 'gee_threshold') return 'deterministic';
  if (modelUsed === 'sam_deterministic') return 'SAM';
  if (modelUsed === 'gee_random_forest') return 'GEE RF';
  return modelUsed;
}

/** Exact pattern to add under API key → HTTP referrers (must match the URL in the address bar, including LAN IP when using --host 0.0.0.0). */
function streetViewReferrerAllowlistEntry(): string {
  if (typeof window === 'undefined') return 'http://localhost:5173/*';
  return `${window.location.origin}/*`;
}

function pipelineModelBadgeClass(modelUsed: string | undefined | null): string {
  if (modelUsed === 'sam_deterministic') return 'bg-[#A371F7]/20 text-[#A371F7]';
  if (modelUsed === 'gee_random_forest') return 'bg-[#58A6FF]/20 text-[#58A6FF]';
  if (modelUsed === 'gee_threshold' || modelUsed === 'deterministic') {
    return 'bg-[#8B949E]/20 text-[#8B949E]';
  }
  if (modelUsed === 'random_forest') return 'bg-[#3FB950]/20 text-[#3FB950]';
  return 'bg-[#8B949E]/20 text-[#8B949E]';
}

export default function Pipeline() {
  const [runs, setRuns] = useState<PipelineRun[]>(mockPipelineRuns);
  const [isRunning, setIsRunning] = useState(false);
  const [currentStep, setCurrentStep] = useState<'ingest' | 'predict' | 'cluster' | null>(null);
  const [nextRunCountdown, setNextRunCountdown] = useState('');
  /** Demo: simulated cron — counts down then runs the same flow as "Run Analysis". */
  const [demoDurationSec, setDemoDurationSec] = useState(30);
  const [demoRemainingSec, setDemoRemainingSec] = useState<number | null>(null);
  const [runError, setRunError] = useState<string | null>(null);

  const handleRunNowRef = useRef<() => Promise<void>>(async () => {});

  const [selectedRegion, setSelectedRegion] = useState<SelectedRegion | null>(null);
  const [lastResult, setLastResult] = useState<GEEPipelineResult | null>(null);
  const [runHistory, setRunHistory] = useState<PipelineRunHistoryItem[]>([]);
  /** Enabled training seeds from `/admin/stats` (same pool as Training Data / pipeline). */
  const [trainingSeedsEnabled, setTrainingSeedsEnabled] = useState<number | null>(null);

  const [streetViewPoint, setStreetViewPoint] = useState<{ lat: number; lng: number; index: number } | null>(null);
  const [svState, setSvState] = useState<'idle' | 'loading' | 'ready' | 'no_coverage' | 'error'>('idle');
  const [svImageUrl, setSvImageUrl] = useState<string | null>(null);
  const [svPanoLoc, setSvPanoLoc] = useState<{ lat: number; lng: number } | null>(null);
  const [svErrorMessage, setSvErrorMessage] = useState<string | null>(null);

  const MAPS_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() || undefined;

  const googleMapsUrl = useMemo(() => {
    if (!streetViewPoint) return null;
    const { lat, lng } = streetViewPoint;
    return `https://www.google.com/maps/@${lat},${lng},3a,75y,90t/data=!3m4!1e1!3m2!1s!2e0`;
  }, [streetViewPoint]);

  function calcHeading(fromLat: number, fromLng: number, toLat: number, toLng: number): number {
    const dLng = toLng - fromLng;
    const dLat = toLat - fromLat;
    return ((Math.atan2(dLng, dLat) * 180) / Math.PI + 360) % 360;
  }

  const loadStreetView = useCallback(async (lat: number, lng: number) => {
    if (!MAPS_KEY) return;
    setSvState('loading');
    setSvImageUrl(null);
    setSvPanoLoc(null);
    setSvErrorMessage(null);
    try {
      const metaRes = await fetch(
        `https://maps.googleapis.com/maps/api/streetview/metadata?location=${lat},${lng}&radius=1000&source=outdoor&key=${MAPS_KEY}`,
      );
      let meta: Record<string, unknown> = {};
      try {
        meta = (await metaRes.json()) as Record<string, unknown>;
      } catch {
        meta = {};
      }
      if (!metaRes.ok) {
        setSvErrorMessage(
          typeof meta.error_message === 'string'
            ? meta.error_message
            : `Street View metadata HTTP ${metaRes.status}`,
        );
        setSvState('error');
        return;
      }
      if (meta.status !== 'OK') {
        const errMsg =
          typeof meta.error_message === 'string'
            ? meta.error_message
            : `Street View: ${String(meta.status ?? 'UNKNOWN')}`;
        if (meta.status === 'ZERO_RESULTS') {
          setSvState('no_coverage');
          setSvErrorMessage(null);
          return;
        }
        setSvErrorMessage(errMsg);
        setSvState('error');
        return;
      }
      const panoLat: number = (meta.location as { lat: number }).lat;
      const panoLng: number = (meta.location as { lng: number }).lng;
      if (typeof panoLat !== 'number' || typeof panoLng !== 'number' || Number.isNaN(panoLat) || Number.isNaN(panoLng)) {
        setSvErrorMessage('Street View metadata missing valid location.');
        setSvState('error');
        return;
      }
      setSvPanoLoc({ lat: panoLat, lng: panoLng });
      const heading = calcHeading(panoLat, panoLng, lat, lng);
      const panoId = String(meta.pano_id ?? '');
      if (!panoId) {
        setSvErrorMessage('Street View metadata missing pano_id.');
        setSvState('error');
        return;
      }
      const url = `https://maps.googleapis.com/maps/api/streetview?size=640x400&pano=${panoId}&heading=${(heading ?? 0).toFixed(1)}&fov=90&pitch=0&key=${MAPS_KEY}`;
      setSvImageUrl(url);
      setSvState('ready');
    } catch {
      setSvErrorMessage('Could not reach Google Street View (network or CORS).');
      setSvState('error');
    }
  }, [MAPS_KEY]);

  const mapRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const regionLayerRef = useRef<L.Rectangle | null>(null);
  const mapContainerRef = useRef<HTMLDivElement>(null);

  const lastRun = runs[0];

  const seedsUsedDisplay = useMemo(() => {
    if (lastResult != null) return lastResult.seed_count;
    if (lastRun?.seed_count != null) return lastRun.seed_count;
    const latestHist = runHistory[0];
    if (latestHist != null) return latestHist.seed_count;
    if (trainingSeedsEnabled != null) return trainingSeedsEnabled;
    return null;
  }, [lastResult, lastRun, runHistory, trainingSeedsEnabled]);

  const refreshRunHistory = useCallback(() => {
    fetchAdminStats()
      .then((stats) => {
        setRunHistory([...stats.pipeline_runs_history].reverse());
        setTrainingSeedsEnabled(stats.seeds_enabled_for_model);
      })
      .catch(() => { });
  }, []);

  useEffect(() => {
    setTimeout(() => mapRef.current?.invalidateSize(), 150);
  }, [streetViewPoint]);

  useEffect(() => {
    refreshRunHistory();
  }, [refreshRunHistory]);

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

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [0, 20],
      zoom: 3,
      zoomControl: true,
    });

    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      attribution: 'Tiles &copy; Esri',
      maxZoom: 20,
    }).addTo(map);

    const layer = L.layerGroup().addTo(map);
    markersLayerRef.current = layer;
    mapRef.current = map;
    setTimeout(() => map.invalidateSize(), 0);

    return () => {
      map.remove();
      mapRef.current = null;
      markersLayerRef.current = null;
      regionLayerRef.current = null;
    };
  }, []);

  const fitMapToBbox = useCallback((bbox: [number, number, number, number]) => {
    if (!mapRef.current) return;
    const [west, south, east, north] = bbox;
    mapRef.current.fitBounds(
      [[south, west], [north, east]],
      { padding: [20, 20], animate: true },
    );
  }, []);

  const drawRegionBbox = useCallback((bbox: [number, number, number, number]) => {
    if (!mapRef.current) return;

    const [west, south, east, north] = bbox;
    regionLayerRef.current?.remove();
    regionLayerRef.current = L.rectangle(
      [[south, west], [north, east]],
      {
        color: '#58A6FF',
        weight: 2,
        opacity: 0.9,
        fillOpacity: 0.02,
        dashArray: '6 6',
        interactive: false,
      },
    ).addTo(mapRef.current);
  }, []);

  const fitMapToFeatures = useCallback((features: GEETargetFeature[]) => {
    if (!mapRef.current || features.length === 0) return;

    const bounds = L.latLngBounds(
      features.map((feature) => {
        const [lng, lat] = feature.geometry.coordinates;
        return [lat, lng] as [number, number];
      }),
    );

    mapRef.current.fitBounds(bounds.pad(0.3), {
      padding: [30, 30],
      animate: true,
      maxZoom: 13,
    });
  }, []);

  const renderTargetsOnMap = useCallback((features: GEETargetFeature[]) => {
    if (!markersLayerRef.current) return;
    markersLayerRef.current.clearLayers();

    features.forEach((f, i) => {
      const [lng, lat] = f.geometry.coordinates;
      const score = f.properties.priority_score;
      const pct = Math.round(score <= 1 ? score * 100 : score);

      const marker = L.circleMarker([lat, lng], {
        radius: 9,
        fillColor: pct > 50 ? '#F85149' : '#D29922',
        color: '#FFFFFF',
        weight: 3,
        opacity: 1,
        fillOpacity: 0.95,
      });

      marker.bindPopup(
        `<div style="font-family:monospace;font-size:12px;line-height:1.6">
          <div style="font-weight:700;margin-bottom:4px">${pct}% risk score</div>
          <div>Lat: ${(lat ?? 0).toFixed(6)}</div>
          <div>Lng: ${(lng ?? 0).toFixed(6)}</div>
          <div style="margin-top:4px;color:#888">${f.properties.cluster_id !== null
            ? `Cluster ${f.properties.cluster_id}`
            : 'High-risk detection'
          }</div>
        </div>`,
        { maxWidth: 200 },
      );

      marker.on('click', () => {
        mapRef.current?.flyTo([lat, lng], 16, { animate: true, duration: 0.8 });
        marker.openPopup();
        setStreetViewPoint({ lat, lng, index: i });
        loadStreetView(lat, lng);
      });

      markersLayerRef.current!.addLayer(marker);
    });
  }, [loadStreetView]);

  const handleRegionChange = useCallback((region: SelectedRegion) => {
    setSelectedRegion(region);
    writeLastPipelineRegion(region);
    drawRegionBbox(region.bbox);
    fitMapToBbox(region.bbox);
    mapRef.current?.invalidateSize();
  }, [drawRegionBbox, fitMapToBbox]);

  const handleRunNow = async () => {
    setIsRunning(true);
    setLastResult(null);
    setRunError(null);
    const startTime = Date.now();

    const newRun: PipelineRun = {
      run_id: `RUN-${String(runs.length + 1).padStart(3, '0')}`,
      timestamp: new Date().toISOString(),
      status: 'running',
      tiles: 0,
      duration_seconds: 0,
      steps: {
        ingest: 'pending',
        predict: 'pending',
        cluster: 'pending',
      },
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

      let seedCount = 0;
      let targetsGenerated = 0;
      let runId = '';

      const regionForRun = selectedRegion ?? readLastPipelineRegion();

      if (regionForRun) {
        writeLastPipelineRegion(regionForRun);
        if (!selectedRegion) {
          drawRegionBbox(regionForRun.bbox);
          fitMapToBbox(regionForRun.bbox);
          mapRef.current?.invalidateSize();
        }

        const regionPayload = {
          country: regionForRun.country,
          state: regionForRun.state,
          district: regionForRun.district,
          bbox: regionForRun.bbox,
        };

        let result: GEEPipelineResult;
        try {
          result = await triggerGEEPipeline(regionPayload);
        } catch (geeErr) {
          const message = geeErr instanceof Error ? geeErr.message : '';
          if (!message.includes('Not enough training data for Random Forest')) {
            throw geeErr;
          }

          // Only fall back to SAM when RF is unavailable due to too few seeds.
          result = await triggerSAMPipeline(regionPayload);
        }

        seedCount = result.seed_count;
        targetsGenerated = result.targets_generated;
        runId = result.run_id;
        setLastResult(result);

        if (markersLayerRef.current) markersLayerRef.current.clearLayers();
        renderTargetsOnMap(result.high_risk_geojson.features);
        if (regionForRun.bbox) {
          drawRegionBbox(regionForRun.bbox);
        }
        if (result.high_risk_geojson.features.length > 0) {
          fitMapToFeatures(result.high_risk_geojson.features);
        } else if (regionForRun.bbox) {
          fitMapToBbox(regionForRun.bbox);
        }
        mapRef.current?.invalidateSize();
      } else {
        const result = await triggerPipeline();
        seedCount = result.seed_count;
        targetsGenerated = result.targets_generated;
        runId = result.run_id;
      }

      newRun.steps.predict = 'completed';
      setCurrentStep('cluster');
      newRun.steps.cluster = 'running';
      setRuns([{ ...newRun }, ...runs]);

      await new Promise((resolve) => setTimeout(resolve, 500));

      newRun.steps.cluster = 'completed';
      newRun.run_id = runId;
      newRun.tiles = seedCount;
      newRun.seed_count = seedCount;
      newRun.duration_seconds = Math.round((Date.now() - startTime) / 1000);
      newRun.status = 'completed';
    } catch (err) {
      const failedStep = currentStep || 'predict';
      newRun.steps[failedStep] = 'failed';
      newRun.status = 'failed';
      newRun.duration_seconds = Math.round((Date.now() - startTime) / 1000);
      setRunError(err instanceof Error ? err.message : 'Pipeline run failed.');
    }

    setCurrentStep(null);
    setIsRunning(false);
    setRuns([{ ...newRun }, ...runs]);
    refreshRunHistory();
    notifyHabitatsChanged();
  };

  handleRunNowRef.current = handleRunNow;

  useEffect(() => {
    if (demoRemainingSec === null) return;
    if (demoRemainingSec <= 0) {
      setDemoRemainingSec(null);
      void handleRunNowRef.current();
      return;
    }
    const id = window.setTimeout(() => {
      setDemoRemainingSec((s) => (s === null ? null : s - 1));
    }, 1000);
    return () => clearTimeout(id);
  }, [demoRemainingSec]);

  useEffect(() => {
    if (isRunning && demoRemainingSec !== null) {
      setDemoRemainingSec(null);
    }
  }, [isRunning, demoRemainingSec]);

  const getStepIcon = (status: PipelineRun['steps']['ingest']) => {
    switch (status) {
      case 'completed':
        return <CheckCircle className="w-5 h-5 text-[#3FB950]" />;
      case 'running':
        return <Loader2 className="w-5 h-5 text-[#58A6FF] animate-spin" />;
      case 'failed':
        return <XCircle className="w-5 h-5 text-[#F85149]" />;
      default:
        return <Clock className="w-5 h-5 text-[#8B949E]" />;
    }
  };

  const getProgressPercentage = () => {
    if (!isRunning || !lastRun) return 0;

    const steps = lastRun.steps;
    let completed = 0;

    if (steps.ingest === 'completed') completed += 33;
    if (steps.predict === 'completed') completed += 33;
    if (steps.cluster === 'completed') completed += 34;

    if (currentStep === 'ingest' && steps.ingest === 'running') completed += 15;
    if (currentStep === 'predict' && steps.predict === 'running') completed += 15;
    if (currentStep === 'cluster' && steps.cluster === 'running') completed += 15;

    return completed;
  };

  const formatDuration = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}m ${secs}s`;
  };

  const targetsCount = lastResult?.targets_generated ?? 0;
  const highRiskCount = lastResult?.high_risk_pixels ?? 0;

  const latestMetrics: PipelineMetrics | null | undefined =
    lastResult?.metrics ?? runHistory.find((r) => r.metrics)?.metrics ?? null;
  const fmtPercent = (value: number) => `${(value * 100).toFixed(1)}%`;

  const savedRegion = readLastPipelineRegion();
  const regionForRunButton = selectedRegion ?? savedRegion;
  const regionLabel = (r: { district?: string; state?: string; country: string } | null) =>
    r ? (r.district || r.state || r.country) : '';

  return (
    <div className="flex flex-col h-screen">
      <Navbar />

      <div className="flex-1 overflow-y-auto p-6 space-y-6">
        {/* Header + Region Selector + Run button */}
        <Card className="bg-[#161B22] border-[#30363D]">
          <CardContent className="pt-6 space-y-4">
            <div className="flex items-center justify-between">
              <h1 className="text-2xl font-semibold text-[#E6EDF3]">Pipeline Operations</h1>
              <Button
                onClick={handleRunNow}
                disabled={isRunning || !regionForRunButton}
                className="bg-[#58A6FF] hover:bg-[#58A6FF]/90 text-[#0D1117]"
              >
                {isRunning ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Running GEE Pipeline...
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4 mr-2" />
                    Run Analysis
                  </>
                )}
              </Button>
            </div>
            <LocationSelector onRegionChange={handleRegionChange} disabled={isRunning} />
            {!regionForRunButton && (
              <p className="text-xs text-[#8B949E]">Select a region above to enable analysis and to save it for scheduled-style runs.</p>
            )}
            {!selectedRegion && savedRegion && (
              <p className="text-xs text-[#58A6FF]">
                No area selected in the dropdowns — Run Analysis and the demo cron will use your last saved region:{' '}
                <span className="font-medium text-[#E6EDF3]">{regionLabel(savedRegion)}</span>
              </p>
            )}
            {runError && (
              <div className="rounded-md border border-[#F85149]/30 bg-[#F85149]/10 px-3 py-2 text-sm text-[#FFB4B4]">
                {runError}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Analysis Map */}
        <Card className="bg-[#161B22] border-[#30363D]">
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="text-[#E6EDF3]">Analysis Map</CardTitle>
              <div className="flex flex-col items-end gap-2 text-right">
                <div className="flex flex-wrap items-center justify-end gap-2">
                  {lastResult?.model_used === 'sam_deterministic' && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-[#A371F7]/20 px-2.5 py-1 text-xs font-medium text-[#A371F7]">
                      SAM Deterministic Model
                    </span>
                  )}
                  {lastResult?.model_used === 'gee_random_forest' && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-[#58A6FF]/20 px-2.5 py-1 text-xs font-medium text-[#58A6FF]">
                      GEE Random Forest
                    </span>
                  )}
                  {(lastResult?.model_used === 'gee_threshold' || lastResult?.model_used === 'deterministic') && (
                    <span
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#8B949E]/20 px-2.5 py-1 text-xs font-medium text-[#8B949E]"
                      title="Rule-based score on Earth Engine (same idea as local deterministic when N ≤ 50)"
                    >
                      Deterministic
                    </span>
                  )}
                  {lastResult && (
                    <span className="text-sm text-[#3FB950]">
                      {lastResult.high_risk_pixels} high-risk points detected
                    </span>
                  )}
                </div>
                {lastResult && (
                  <span className="text-xs text-[#8B949E] max-w-md">
                    This run used{' '}
                    <span className="text-[#E6EDF3] font-mono">{lastResult.seed_count}</span> enabled training
                    seeds from the database (Random Forest only when that count is{' '}
                    <span className="text-[#E6EDF3]">&gt; 50</span>). If you turned points off but still see RF,
                    you may still have 51+ enabled, or PATCH to{' '}
                    <span className="font-mono">/api/seeds/&lt;id&gt;</span> may be failing—check the Network tab.
                  </span>
                )}
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <div className="flex gap-3 items-start">
              <div
                ref={mapContainerRef}
                className="flex-1 rounded-lg overflow-hidden border border-[#30363D]"
                style={{ height: '500px' }}
              />

              {/* Side panel — slides in when a dot is clicked */}
              {streetViewPoint && (
                <div className="w-64 flex-shrink-0 rounded-lg border border-[#30363D] bg-[#0D1117] overflow-hidden flex flex-col" style={{ height: '500px' }}>
                  <div className="flex items-center justify-between px-3 py-2 border-b border-[#30363D]">
                    <span className="text-xs font-semibold text-[#E6EDF3]">Site #{streetViewPoint.index + 1}</span>
                    <button onClick={() => { setStreetViewPoint(null); setSvState('idle'); }} className="text-[#8B949E] hover:text-[#E6EDF3]">
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="relative flex items-center justify-center bg-[#0D1117]" style={{ height: '190px' }}>
                    {svState === 'loading' && (
                      <div className="flex flex-col items-center gap-2 text-[#8B949E]">
                        <Loader2 className="w-5 h-5 animate-spin" />
                        <span className="text-xs">Finding Street View...</span>
                      </div>
                    )}
                    {svState === 'no_coverage' && (
                      <span className="text-xs text-[#8B949E] px-4 text-center">No Street View within 1 km.</span>
                    )}
                    {svState === 'ready' && svImageUrl && (
                      <img src={svImageUrl} alt={`Street View site ${streetViewPoint.index + 1}`} className="w-full h-full object-cover" />
                    )}
                  </div>

                  <div className="flex-1 px-3 py-3 space-y-2 overflow-auto text-xs">
                    <div>
                      <div className="text-[#8B949E]">Latitude</div>
                      <div className="font-mono text-[#E6EDF3]">{streetViewPoint.lat.toFixed(6)}</div>
                    </div>
                    <div>
                      <div className="text-[#8B949E]">Longitude</div>
                      <div className="font-mono text-[#E6EDF3]">{streetViewPoint.lng.toFixed(6)}</div>
                    </div>
                    {lastResult && (() => {
                      const f = lastResult.high_risk_geojson.features[streetViewPoint.index];
                      const pct = f ? Math.round((s => s <= 1 ? s * 100 : s)(f.properties.priority_score)) : null;
                      return (
                        <>
                          <div>
                            <div className="text-[#8B949E]">Score</div>
                            <div className={`font-semibold ${pct != null && pct >= 75 ? 'text-[#F85149]' : 'text-[#D29922]'}`}>{pct != null ? `${pct}%` : '—'}</div>
                          </div>
                          <div>
                            <div className="text-[#8B949E]">Cluster</div>
                            <div className="font-mono text-[#E6EDF3]">{f?.properties.cluster_id != null ? `#${f.properties.cluster_id}` : '—'}</div>
                          </div>
                        </>
                      );
                    })()}
                    {googleMapsUrl && (
                      <a href={googleMapsUrl} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-[#58A6FF] hover:underline pt-1">
                        Open in Google Maps <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>
              )}
            </div>

            {selectedRegion && (
              <div className="mt-3 text-sm text-[#8B949E]">
                Viewing: <span className="text-[#E6EDF3]">
                  {regionLabel(selectedRegion ?? savedRegion)}
                  {!selectedRegion && savedRegion ? ' (saved)' : ''}
                </span>
              </div>
            )}
            <div className="mt-3 flex gap-4 text-sm">
              <div className="flex items-center gap-2">
                <div className="w-3 h-3 rounded-full bg-[#F85149]" />
                <span className="text-[#8B949E]">High risk (score &gt; 50%)</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-3 h-3 rounded-full bg-[#D29922]" />
                <span className="text-[#8B949E]">50% and below</span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Last run summary */}
        <Card className="bg-[#161B22] border-[#30363D]">
          <CardHeader>
            <CardTitle className="text-[#E6EDF3]">Last Run Summary</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-4 gap-6">
              <div>
                <div className="text-sm text-[#8B949E] mb-1">Run ID</div>
                <div className="font-mono text-lg text-[#E6EDF3]">{lastRun.run_id}</div>
              </div>
              <div>
                <div className="text-sm text-[#8B949E] mb-1">Timestamp</div>
                <div className="text-[#E6EDF3]">{new Date(lastRun.timestamp).toLocaleString()}</div>
              </div>
              <div>
                <div className="text-sm text-[#8B949E] mb-1">Duration</div>
                <div className="text-[#E6EDF3]">{formatDuration(lastRun.duration_seconds)}</div>
              </div>
              <div>
                <div className="text-sm text-[#8B949E] mb-1">Status</div>
                <div>
                  <span className={`inline-block px-3 py-1 rounded text-sm font-semibold ${lastRun.status === 'completed'
                      ? 'bg-[#3FB950]/20 text-[#3FB950]'
                      : lastRun.status === 'running'
                        ? 'bg-[#58A6FF]/20 text-[#58A6FF]'
                        : 'bg-[#F85149]/20 text-[#F85149]'
                    }`}>
                    {lastRun.status.toUpperCase()}
                  </span>
                </div>
              </div>
            </div>

            <div className="mt-6 grid grid-cols-2 gap-6">
              <div>
                <div className="text-sm text-[#8B949E] mb-1">Seeds Used</div>
                <div className="text-2xl font-semibold text-[#E6EDF3]">
                  {seedsUsedDisplay != null ? seedsUsedDisplay.toLocaleString() : '—'}
                </div>
              </div>
              <div>
                <div className="text-sm text-[#8B949E] mb-1">Error Count</div>
                <div className="text-2xl font-semibold text-[#E6EDF3]">
                  {lastRun.status === 'failed' ? '1' : '0'}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Step progress */}
        <Card className="bg-[#161B22] border-[#30363D]">
          <CardHeader>
            <CardTitle className="text-[#E6EDF3]">Pipeline Steps</CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            {isRunning && (
              <div className="mb-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm text-[#8B949E]">Overall Progress</span>
                  <span className="text-sm text-[#E6EDF3]">{getProgressPercentage()}%</span>
                </div>
                <Progress value={getProgressPercentage()} className="h-2" />
              </div>
            )}

            <div className="space-y-4">
              <div className="flex items-center justify-between p-4 bg-[#0D1117] rounded-lg border border-[#30363D]">
                <div className="flex items-center gap-4">
                  {getStepIcon(lastRun.steps.ingest)}
                  <div>
                    <div className="font-semibold text-[#E6EDF3]">Ingest</div>
                    <div className="text-sm text-[#8B949E]">Fetch satellite imagery tiles</div>
                  </div>
                </div>
                <div className="text-sm text-[#8B949E]">
                  {lastRun.steps.ingest === 'completed' && '\u2713'}
                  {lastRun.steps.ingest === 'running' && '\u27F3'}
                  {lastRun.steps.ingest === 'failed' && '\u2717'}
                </div>
              </div>

              <div className="flex items-center justify-between p-4 bg-[#0D1117] rounded-lg border border-[#30363D]">
                <div className="flex items-center gap-4">
                  {getStepIcon(lastRun.steps.predict)}
                  <div>
                    <div className="font-semibold text-[#E6EDF3]">Predict</div>
                    <div className="text-sm text-[#8B949E]">Run appropriate habitat detection model</div>
                  </div>
                </div>
                <div className="text-sm text-[#8B949E]">
                  {lastRun.steps.predict === 'completed' && '\u2713'}
                  {lastRun.steps.predict === 'running' && '\u27F3'}
                  {lastRun.steps.predict === 'failed' && '\u2717'}
                </div>
              </div>

              <div className="flex items-center justify-between p-4 bg-[#0D1117] rounded-lg border border-[#30363D]">
                <div className="flex items-center gap-4">
                  {getStepIcon(lastRun.steps.cluster)}
                  <div>
                    <div className="font-semibold text-[#E6EDF3]">Cluster</div>
                    <div className="text-sm text-[#8B949E]">Generate habitat regions</div>
                  </div>
                </div>
                <div className="text-sm text-[#8B949E]">
                  {lastRun.steps.cluster === 'completed' && '\u2713'}
                  {lastRun.steps.cluster === 'running' && '\u27F3'}
                  {lastRun.steps.cluster === 'failed' && '\u2717'}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Model quality (confusion matrix) */}
        <Card className="bg-[#161B22] border-[#30363D]">
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="text-[#E6EDF3]">Model Quality (Confusion Matrix)</CardTitle>
              {latestMetrics && (
                <span className="text-xs text-[#8B949E]">
                  Targets: precision &gt; {fmtPercent(latestMetrics.target_precision)} ·
                  recall &gt; {fmtPercent(latestMetrics.target_recall)}
                </span>
              )}
            </div>
          </CardHeader>
          <CardContent>
            {latestMetrics ? (
              <div className="space-y-4">
                <div className="grid grid-cols-4 gap-4">
                  <div className="rounded-lg border border-[#30363D] bg-[#0D1117] p-3">
                    <div className="text-xs text-[#8B949E]">True Positives</div>
                    <div className="text-2xl font-semibold text-[#3FB950]">{latestMetrics.tp}</div>
                  </div>
                  <div className="rounded-lg border border-[#30363D] bg-[#0D1117] p-3">
                    <div className="text-xs text-[#8B949E]">False Positives</div>
                    <div className="text-2xl font-semibold text-[#F85149]">{latestMetrics.fp}</div>
                  </div>
                  <div className="rounded-lg border border-[#30363D] bg-[#0D1117] p-3">
                    <div className="text-xs text-[#8B949E]">True Negatives</div>
                    <div className="text-2xl font-semibold text-[#3FB950]">{latestMetrics.tn}</div>
                  </div>
                  <div className="rounded-lg border border-[#30363D] bg-[#0D1117] p-3">
                    <div className="text-xs text-[#8B949E]">False Negatives</div>
                    <div className="text-2xl font-semibold text-[#F85149]">{latestMetrics.fn}</div>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-4">
                  <div className="rounded-lg border border-[#30363D] bg-[#0D1117] p-3">
                    <div className="text-xs text-[#8B949E]">Precision</div>
                    <div className="flex items-baseline gap-2">
                      <span className={`text-2xl font-semibold ${latestMetrics.meets_target_precision ? 'text-[#3FB950]' : 'text-[#D29922]'}`}>
                        {fmtPercent(latestMetrics.precision)}
                      </span>
                      <span className="text-xs text-[#8B949E]">
                        {latestMetrics.meets_target_precision ? 'meets target' : 'below target'}
                      </span>
                    </div>
                  </div>
                  <div className="rounded-lg border border-[#30363D] bg-[#0D1117] p-3">
                    <div className="text-xs text-[#8B949E]">Recall</div>
                    <div className="flex items-baseline gap-2">
                      <span className={`text-2xl font-semibold ${latestMetrics.meets_target_recall ? 'text-[#3FB950]' : 'text-[#D29922]'}`}>
                        {fmtPercent(latestMetrics.recall)}
                      </span>
                      <span className="text-xs text-[#8B949E]">
                        {latestMetrics.meets_target_recall ? 'meets target' : 'below target'}
                      </span>
                    </div>
                  </div>
                  <div className="rounded-lg border border-[#30363D] bg-[#0D1117] p-3">
                    <div className="text-xs text-[#8B949E]">F1 Score</div>
                    <div className="text-2xl font-semibold text-[#E6EDF3]">
                      {fmtPercent(latestMetrics.f1)}
                    </div>
                  </div>
                </div>
                <div className="text-xs text-[#8B949E]">
                  Evaluated on {latestMetrics.sample_count} labelled seeds
                  {latestMetrics.folds ? ` via ${latestMetrics.folds}-fold cross validation` : ''}
                  {' · '}model: <span className="text-[#E6EDF3]">{latestMetrics.model}</span>
                  {' · '}decision threshold: <span className="text-[#E6EDF3]">{latestMetrics.decision_threshold}</span>
                </div>
              </div>
            ) : (
              <div className="text-sm text-[#8B949E]">
                Run a pipeline with at least one positive and one negative seed to compute the confusion matrix.
              </div>
            )}
          </CardContent>
        </Card>

        {/* Processing stats */}
        <Card className="bg-[#161B22] border-[#30363D]">
          <CardHeader>
            <CardTitle className="text-[#E6EDF3]">Processing Statistics</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-3 gap-6">
              <div>
                <div className="text-sm text-[#8B949E] mb-1">Seeds Used</div>
                <div className="text-2xl font-semibold text-[#E6EDF3]">
                  {seedsUsedDisplay != null ? seedsUsedDisplay.toLocaleString() : '—'}
                </div>
              </div>
              <div>
                <div className="text-sm text-[#8B949E] mb-1">Region</div>
                <div className="text-2xl font-semibold text-[#E6EDF3]">
                  {regionForRunButton
                    ? regionLabel(regionForRunButton)
                    : '--'}
                </div>
              </div>
              <div>
                <div className="text-sm text-[#8B949E] mb-1">High-Risk Points</div>
                <div className="text-2xl font-semibold text-[#E6EDF3]">{highRiskCount}</div>
              </div>
            </div>
            <div className="mt-4 text-sm text-[#8B949E]">
              Clustered targets generated: <span className="text-[#E6EDF3]">{targetsCount}</span>
            </div>
          </CardContent>
        </Card>

        {/* Detected coordinates output (shown after any analysis run) */}
        {lastResult && lastResult.high_risk_geojson.features.length > 0 && (
          <Card className="bg-[#161B22] border-[#30363D]">
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="text-[#E6EDF3]">
                  Detected High-Risk Coordinates
                </CardTitle>
                <span className="text-sm text-[#8B949E]">
                  {lastResult.high_risk_geojson.features.length} points
                  {lastResult.model_used === 'sam_deterministic' && (
                    <span className="ml-2 text-[#A371F7]">· SAM model (low data region)</span>
                  )}
                  {MAPS_KEY && (
                    <span className="ml-2 text-[#8B949E]">· Click a row to preview Street View</span>
                  )}
                  {!MAPS_KEY && (
                    <span className="ml-2 text-[#D29922]">
                      · Add VITE_GOOGLE_MAPS_API_KEY to .env and restart <code className="text-xs">npm run dev</code> for Street View
                    </span>
                  )}
                </span>
              </div>
            </CardHeader>
            <CardContent>
              <div className="overflow-auto max-h-72 rounded-lg border border-[#30363D]">
                <Table>
                  <TableHeader>
                    <TableRow className="border-[#30363D]">
                      <TableHead className="text-[#8B949E] w-12">#</TableHead>
                      <TableHead className="text-[#8B949E]">Latitude</TableHead>
                      <TableHead className="text-[#8B949E]">Longitude</TableHead>
                      <TableHead className="text-[#8B949E]">Score</TableHead>
                      {MAPS_KEY && <TableHead className="text-[#8B949E]">Street View</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {lastResult.high_risk_geojson.features.map((f, i) => {
                      const [lng, lat] = f.geometry.coordinates;
                      const score = f.properties.priority_score;
                      const pct = Math.round(score <= 1 ? score * 100 : score);
                      const isSelected = streetViewPoint?.index === i;
                      return (
                        <TableRow
                          key={f.properties.id}
                          className={`border-[#30363D] ${MAPS_KEY ? 'cursor-pointer hover:bg-[#1C2128]' : ''} ${isSelected ? 'bg-[#1C2128]' : ''}`}
                          onClick={() => {
                            if (!MAPS_KEY) return;
                            if (isSelected) {
                              setStreetViewPoint(null);
                              setSvState('idle');
                              setSvErrorMessage(null);
                            } else {
                              mapRef.current?.flyTo([lat, lng], 16, { animate: true, duration: 0.8 });
                              setStreetViewPoint({ lat, lng, index: i });
                              loadStreetView(lat, lng);
                            }
                          }}
                        >
                          <TableCell className="text-[#8B949E] font-mono text-xs">{i + 1}</TableCell>
                          <TableCell className="font-mono text-sm text-[#E6EDF3]">
                            {(lat ?? 0).toFixed(6)}
                          </TableCell>
                          <TableCell className="font-mono text-sm text-[#E6EDF3]">
                            {(lng ?? 0).toFixed(6)}
                          </TableCell>
                          <TableCell>
                            <span className={`text-sm font-semibold ${pct > 50 ? 'text-[#F85149]' : 'text-[#D29922]'}`}>
                              {pct}%
                            </span>
                          </TableCell>
                          {MAPS_KEY && (
                            <TableCell>
                              <span className="text-xs text-[#58A6FF]">
                                {isSelected ? 'Hide' : 'View'}
                              </span>
                            </TableCell>
                          )}
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>

              {/* Street View preview panel */}
              {streetViewPoint && MAPS_KEY && (
                <div className="mt-4 rounded-lg border border-[#30363D] bg-[#0D1117] overflow-hidden">
                  <div className="flex items-center justify-between px-4 py-2 border-b border-[#30363D]">
                    <div>
                      <span className="text-sm font-medium text-[#E6EDF3]">
                        Site #{streetViewPoint.index + 1} — {(streetViewPoint.lat ?? 0).toFixed(6)}, {(streetViewPoint.lng ?? 0).toFixed(6)}
                      </span>
                      {svPanoLoc && (
                        <span className="ml-3 text-xs text-[#8B949E]">
                          (nearest photo: {(svPanoLoc.lat ?? 0).toFixed(5)}, {(svPanoLoc.lng ?? 0).toFixed(5)}, facing the site)
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3">
                      <a
                        href={googleMapsUrl ?? '#'}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1 text-xs text-[#58A6FF] hover:underline"
                        onClick={(e) => e.stopPropagation()}
                      >
                        Open in Google Maps <ExternalLink className="w-3 h-3" />
                      </a>
                      <button
                        onClick={() => {
                          setStreetViewPoint(null);
                          setSvState('idle');
                          setSvErrorMessage(null);
                        }}
                        className="text-[#8B949E] hover:text-[#E6EDF3]"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <div className="relative w-full flex items-center justify-center bg-[#0D1117]" style={{ height: '320px' }}>
                    {svState === 'loading' && (
                      <div className="flex flex-col items-center gap-2 text-[#8B949E]">
                        <Loader2 className="w-6 h-6 animate-spin" />
                        <span className="text-sm">Finding nearest Street View...</span>
                      </div>
                    )}
                    {svState === 'no_coverage' && (
                      <div className="flex flex-col items-center gap-3 text-[#8B949E]">
                        <span className="text-sm">No Street View within 1 km of this site.</span>
                        <a
                          href={googleMapsUrl ?? '#'}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-1 text-xs text-[#58A6FF] hover:underline"
                        >
                          View satellite imagery instead <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    )}
                    {svState === 'error' && (
                      <div className="flex flex-col items-start gap-2 p-4 text-[#FFB4B4] text-sm max-w-lg">
                        <span className="font-medium">Street View could not load</span>
                        <span className="text-xs text-[#8B949E] leading-relaxed">
                          {svErrorMessage ?? 'Unknown error.'}{' '}
                          Enable <strong className="text-[#E6EDF3]">Street View Static API</strong> for this key, ensure billing is on, then in
                          Google Cloud <strong className="text-[#E6EDF3]">APIs &amp; Services → Credentials</strong> open your browser key →{' '}
                          <strong className="text-[#E6EDF3]">Application restrictions → HTTP referrers</strong> → Add an item that matches how
                          you open this app (localhost vs LAN IP differ).
                        </span>
                        <span className="text-xs text-[#8B949E] leading-relaxed">
                          Add this referrer entry (copy includes trailing <code className="text-[#E6EDF3]">/*</code>):
                        </span>
                        <code className="block w-full max-w-full break-all rounded border border-[#30363D] bg-[#0D1117] px-2 py-1.5 text-xs text-[#79C0FF] select-all">
                          {streetViewReferrerAllowlistEntry()}
                        </code>
                      </div>
                    )}
                    {svState === 'ready' && svImageUrl && (
                      <img
                        src={svImageUrl}
                        alt={`Street View facing site ${streetViewPoint.index + 1}`}
                        className="w-full h-full object-cover"
                        referrerPolicy="strict-origin-when-cross-origin"
                        onError={() => {
                          const origin = typeof window !== 'undefined' ? window.location.origin : '';
                          setSvErrorMessage(
                            `Image request failed (often referrer restrictions). Allow HTTP referrer ${origin ? `${origin}/*` : 'http://localhost:5173/*'} on your Maps key and enable Street View Static API.`,
                          );
                          setSvState('error');
                          setSvImageUrl(null);
                        }}
                      />
                    )}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* Next scheduled run + demo cron simulation */}
        <Card className="bg-[#161B22] border-[#30363D]">
          <CardHeader>
            <CardTitle className="text-[#E6EDF3]">Next Scheduled Run</CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm text-[#8B949E] mb-1">Target Time</div>
                <div className="text-[#E6EDF3]">Monday 02:00 Local Time</div>
                <div className="text-xs text-[#8B949E] mt-2 max-w-md">
                  Production jobs should use the same area as your last Pipeline/Dashboard analysis selection
                  (stored in this browser).
                </div>
              </div>
              <div className="text-right">
                <div className="text-sm text-[#8B949E] mb-1">Countdown</div>
                <div className="text-2xl font-mono font-semibold text-[#58A6FF]">{nextRunCountdown}</div>
              </div>
            </div>

            <div className="border-t border-[#30363D] pt-5 space-y-3">
              <div className="flex items-center gap-2 text-[#E6EDF3] text-sm font-medium">
                <Timer className="w-4 h-4 text-[#D29922]" />
                Demo: simulated weekly cron
              </div>
              <p className="text-xs text-[#8B949E]">
                Arm a short countdown; at zero the pipeline runs automatically using the{' '}
                <span className="text-[#E6EDF3]">current dropdown region</span> if set, otherwise the{' '}
                <span className="text-[#E6EDF3]">last saved region</span> (same as Monday 02:00 style jobs). If nothing
                has ever been saved, the local seed-only pipeline runs instead.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <label className="text-xs text-[#8B949E] flex items-center gap-2">
                  Seconds
                  <select
                    className="bg-[#0D1117] border border-[#30363D] rounded px-2 py-1 text-[#E6EDF3] text-sm"
                    value={demoDurationSec}
                    disabled={demoRemainingSec !== null || isRunning}
                    onChange={(e) => setDemoDurationSec(Number(e.target.value))}
                  >
                    <option value={15}>15</option>
                    <option value={30}>30</option>
                    <option value={60}>60</option>
                    <option value={120}>120</option>
                  </select>
                </label>
                <Button
                  type="button"
                  variant="outline"
                  className="border-[#D29922] text-[#D29922] hover:bg-[#D29922]/10"
                  disabled={isRunning || demoRemainingSec !== null}
                  onClick={() => setDemoRemainingSec(demoDurationSec)}
                >
                  Start demo timer
                </Button>
                {demoRemainingSec !== null && (
                  <Button
                    type="button"
                    variant="ghost"
                    className="text-[#8B949E]"
                    onClick={() => setDemoRemainingSec(null)}
                  >
                    Cancel
                  </Button>
                )}
              </div>
              {demoRemainingSec !== null && (
                <div className="rounded-lg border border-[#D29922]/40 bg-[#D29922]/10 px-4 py-3">
                  <div className="text-xs text-[#8B949E] mb-1">Demo countdown (fires pipeline at 0)</div>
                  <div className="text-3xl font-mono font-bold text-[#D29922] tabular-nums">
                    {demoRemainingSec}s
                  </div>
                  <Progress
                    value={((demoDurationSec - demoRemainingSec) / demoDurationSec) * 100}
                    className="mt-2 h-2 bg-[#21262D]"
                  />
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Run history */}
        <Card className="bg-[#161B22] border-[#30363D]">
          <CardHeader>
            <CardTitle className="text-[#E6EDF3]">Run History</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="border border-[#30363D] rounded-lg overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow className="border-[#30363D]">
                    <TableHead className="text-[#8B949E]">Run ID</TableHead>
                    <TableHead className="text-[#8B949E]">Timestamp</TableHead>
                    <TableHead className="text-[#8B949E]">Model</TableHead>
                    <TableHead className="text-[#8B949E]">Seeds</TableHead>
                    <TableHead className="text-[#8B949E]">Targets</TableHead>
                    <TableHead className="text-[#8B949E]">Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {runHistory.length > 0 ? runHistory.map((run) => (
                    <TableRow key={run.run_id} className="border-[#30363D]">
                      <TableCell className="font-mono text-xs text-[#E6EDF3]">
                        {run.run_id.slice(0, 8)}
                      </TableCell>
                      <TableCell className="text-[#8B949E] text-sm">
                        {new Date(run.run_at).toLocaleString()}
                      </TableCell>
                      <TableCell>
                        <span
                          title={run.model_used === 'gee_threshold' ? 'Stored as gee_threshold (Earth Engine deterministic layer)' : undefined}
                          className={`inline-block px-2 py-1 rounded text-xs font-medium ${pipelineModelBadgeClass(run.model_used)}`}
                        >
                          {displayPipelineModel(run.model_used)}
                        </span>
                      </TableCell>
                      <TableCell className="text-[#E6EDF3]">{run.seed_count}</TableCell>
                      <TableCell className="text-[#E6EDF3]">{run.targets_generated}</TableCell>
                      <TableCell>
                        <span className={`inline-block px-2 py-1 rounded text-xs font-semibold ${run.status === 'success' || run.status === 'completed'
                            ? 'bg-[#3FB950]/20 text-[#3FB950]'
                            : run.status === 'running'
                              ? 'bg-[#58A6FF]/20 text-[#58A6FF]'
                              : 'bg-[#F85149]/20 text-[#F85149]'
                          }`}>
                          {run.status.toUpperCase()}
                        </span>
                      </TableCell>
                    </TableRow>
                  )) : (
                    <TableRow className="border-[#30363D]">
                      <TableCell colSpan={6} className="text-center text-[#8B949E] py-6">
                        No runs yet. Select a region and click Run Analysis.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
