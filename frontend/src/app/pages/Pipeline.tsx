import { useState, useEffect, useRef, useCallback } from 'react';
import { Play, Clock, CheckCircle, XCircle, Loader2 } from 'lucide-react';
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
  type GEEPipelineResult,
  type GEETargetFeature,
} from '../../lib/api';
import '../../styles/leaflet.css';

export default function Pipeline() {
  const [runs, setRuns] = useState<PipelineRun[]>(mockPipelineRuns);
  const [isRunning, setIsRunning] = useState(false);
  const [currentStep, setCurrentStep] = useState<'ingest' | 'predict' | 'cluster' | null>(null);
  const [nextRunCountdown, setNextRunCountdown] = useState('');
  const [runError, setRunError] = useState<string | null>(null);

  const [selectedRegion, setSelectedRegion] = useState<SelectedRegion | null>(null);
  const [lastResult, setLastResult] = useState<GEEPipelineResult | null>(null);

  const mapRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const regionLayerRef = useRef<L.Rectangle | null>(null);
  const mapContainerRef = useRef<HTMLDivElement>(null);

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

    features.forEach((f) => {
      const [lng, lat] = f.geometry.coordinates;
      const score = f.properties.priority_score;
      const pct = Math.round(score * 100);

      const marker = L.circleMarker([lat, lng], {
        radius: 9,
        fillColor: pct >= 75 ? '#F85149' : '#D29922',
        color: '#FFFFFF',
        weight: 3,
        opacity: 1,
        fillOpacity: 0.95,
      });

      marker.bindTooltip(
        `<div class="font-mono text-xs">
          <div class="font-semibold">${pct}% risk</div>
          <div>${
            f.properties.cluster_id !== null
              ? `Cluster ${f.properties.cluster_id}`
              : 'High-risk prediction'
          }</div>
        </div>`,
        { direction: 'top', offset: [0, -8] },
      );

      markersLayerRef.current!.addLayer(marker);
    });
  }, []);

  const handleRegionChange = useCallback((region: SelectedRegion) => {
    setSelectedRegion(region);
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

      if (selectedRegion) {
        const result = await triggerGEEPipeline({
          country: selectedRegion.country,
          state: selectedRegion.state,
          district: selectedRegion.district,
          bbox: selectedRegion.bbox,
        });
        seedCount = result.seed_count;
        targetsGenerated = result.targets_generated;
        runId = result.run_id;
        setLastResult(result);

        if (markersLayerRef.current) markersLayerRef.current.clearLayers();
        renderTargetsOnMap(result.high_risk_geojson.features);
        if (selectedRegion.bbox) {
          drawRegionBbox(selectedRegion.bbox);
        }
        if (result.high_risk_geojson.features.length > 0) {
          fitMapToFeatures(result.high_risk_geojson.features);
        } else if (selectedRegion.bbox) {
          fitMapToBbox(selectedRegion.bbox);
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
  };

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
                disabled={isRunning || !selectedRegion}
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
            {!selectedRegion && (
              <p className="text-xs text-[#8B949E]">Select a region above to enable the analysis run.</p>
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
              {lastResult && (
                <span className="text-sm text-[#3FB950]">
                  {lastResult.high_risk_pixels} high-risk points detected
                </span>
              )}
            </div>
          </CardHeader>
          <CardContent>
            <div
              ref={mapContainerRef}
              className="w-full h-[500px] rounded-lg overflow-hidden border border-[#30363D]"
            />
            {selectedRegion && (
              <div className="mt-3 text-sm text-[#8B949E]">
                Viewing: <span className="text-[#E6EDF3]">
                  {selectedRegion.district || selectedRegion.state || selectedRegion.country}
                </span>
              </div>
            )}
            <div className="mt-3 flex gap-4 text-sm">
              <div className="flex items-center gap-2">
                <div className="w-3 h-3 rounded-full bg-[#F85149]" />
                <span className="text-[#8B949E]">High Risk (&ge;75%)</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-3 h-3 rounded-full bg-[#D29922]" />
                <span className="text-[#8B949E]">Medium Risk</span>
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
                  <span className={`inline-block px-3 py-1 rounded text-sm font-semibold ${
                    lastRun.status === 'completed'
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
                <div className="text-2xl font-semibold text-[#E6EDF3]">{lastRun.tiles.toLocaleString()}</div>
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
                    <div className="text-sm text-[#8B949E]">Run GEE Random Forest model</div>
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
                  {(lastResult?.seed_count ?? lastRun.tiles).toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-sm text-[#8B949E] mb-1">Region</div>
                <div className="text-2xl font-semibold text-[#E6EDF3]">
                  {selectedRegion
                    ? selectedRegion.district || selectedRegion.state || selectedRegion.country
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

        {/* Next scheduled run */}
        <Card className="bg-[#161B22] border-[#30363D]">
          <CardHeader>
            <CardTitle className="text-[#E6EDF3]">Next Scheduled Run</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm text-[#8B949E] mb-1">Target Time</div>
                <div className="text-[#E6EDF3]">Monday 02:00 Local Time</div>
              </div>
              <div className="text-right">
                <div className="text-sm text-[#8B949E] mb-1">Countdown</div>
                <div className="text-2xl font-mono font-semibold text-[#58A6FF]">{nextRunCountdown}</div>
              </div>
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
                    <TableHead className="text-[#8B949E]">Status</TableHead>
                    <TableHead className="text-[#8B949E]">Seeds</TableHead>
                    <TableHead className="text-[#8B949E]">Duration</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {runs.map((run) => (
                    <TableRow key={run.run_id} className="border-[#30363D]">
                      <TableCell className="font-mono text-[#E6EDF3]">{run.run_id}</TableCell>
                      <TableCell className="text-[#8B949E]">
                        {new Date(run.timestamp).toLocaleString()}
                      </TableCell>
                      <TableCell>
                        <span className={`inline-block px-2 py-1 rounded text-xs font-semibold ${
                          run.status === 'completed'
                            ? 'bg-[#3FB950]/20 text-[#3FB950]'
                            : run.status === 'running'
                            ? 'bg-[#58A6FF]/20 text-[#58A6FF]'
                            : 'bg-[#F85149]/20 text-[#F85149]'
                        }`}>
                          {run.status.toUpperCase()}
                        </span>
                      </TableCell>
                      <TableCell className="text-[#E6EDF3]">{run.tiles.toLocaleString()}</TableCell>
                      <TableCell className="text-[#E6EDF3]">{formatDuration(run.duration_seconds)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
