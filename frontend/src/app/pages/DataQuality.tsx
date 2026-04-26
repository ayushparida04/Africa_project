import { useState, useEffect, useCallback, useRef } from 'react';
import { Layers, AlertTriangle, Loader2, Eye, Calendar, Satellite } from 'lucide-react';
import Navbar from '../components/Navbar';
import LocationSelector, { type SelectedRegion } from '../components/LocationSelector';
import { Card, CardContent } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Skeleton } from '../components/ui/skeleton';
import { Slider } from '../components/ui/slider';
import '../../styles/leaflet.css';
import L from 'leaflet';

const API_BASE = '/api';

interface DateRange {
  min_date: string | null;
  max_date: string | null;
  model_start_date: string;
  model_end_date: string;
  date_window_source: string;
  seed_count?: number;
  dated_seed_count?: number;
}

type ModelLayerKey =
  | 's2_rgb_before_cloud_mask'
  | 's2_rgb_after_cloud_mask'
  | 's2_cloud_shadow_mask'
  | 'urban_density'
  | 'vegetation_cover'
  | 'temp_c'
  | 'total_rainfall'
  | 'soil_moisture'
  | 'standing_water'
  | 'sar_vv_raw'
  | 'sar_vv'
  | 'urban_texture';

interface ModelInputTiles extends DateRange {
  s2_rgb_before_cloud_mask: string | null;
  s2_rgb_after_cloud_mask: string | null;
  s2_cloud_shadow_mask: string | null;
  urban_density: string | null;
  vegetation_cover: string | null;
  temp_c: string | null;
  total_rainfall: string | null;
  soil_moisture: string | null;
  standing_water: string | null;
  sar_vv_raw: string | null;
  sar_vv: string | null;
  urban_texture: string | null;
  s2_scene_count: number;
  cloud_filtered_s2_scene_count: number;
}

interface LayerConfig {
  key: ModelLayerKey;
  label: string;
  defaultOn: boolean;
}

const LAYER_DEFS: LayerConfig[] = [
  { key: 's2_rgb_before_cloud_mask', label: 'S2 RGB Before Cloud Mask', defaultOn: true },
  { key: 's2_rgb_after_cloud_mask', label: 'S2 RGB After Cloud Mask', defaultOn: false },
  { key: 's2_cloud_shadow_mask', label: 'Cloud/Shadow Mask', defaultOn: false },
  { key: 'urban_density', label: 'Urban Density (NDBI)', defaultOn: false },
  { key: 'vegetation_cover', label: 'Vegetation Cover (NDVI)', defaultOn: false },
  { key: 'temp_c', label: 'Temperature (C)', defaultOn: false },
  { key: 'total_rainfall', label: 'Total Rainfall', defaultOn: false },
  { key: 'soil_moisture', label: 'Soil Moisture', defaultOn: false },
  { key: 'standing_water', label: 'Standing Water', defaultOn: false },
  { key: 'sar_vv_raw', label: 'Raw Sentinel-1 VV', defaultOn: false },
  { key: 'sar_vv', label: 'Smoothed Sentinel-1 VV', defaultOn: false },
  { key: 'urban_texture', label: 'Urban Texture', defaultOn: false },
];

function DataQualityMap({
  bbox,
  tiles,
  activeLayers,
  opacities,
}: {
  bbox: [number, number, number, number] | null;
  tiles: ModelInputTiles | null;
  activeLayers: Record<string, boolean>;
  opacities: Record<string, number>;
}) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const overlayLayersRef = useRef<Record<string, { url: string; layer: L.TileLayer }>>({});

  useEffect(() => {
    if (!mapRef.current && mapContainerRef.current) {
      const map = L.map(mapContainerRef.current, {
        center: [0, 20],
        zoom: 4,
        zoomControl: true,
      });

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        maxZoom: 18,
      }).addTo(map);

      mapRef.current = map;
      setTimeout(() => map.invalidateSize(), 0);
    }

    return () => {
      Object.values(overlayLayersRef.current).forEach(({ layer }) => layer.remove());
      overlayLayersRef.current = {};
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !bbox) return;

    const [west, south, east, north] = bbox;
    map.fitBounds([
      [south, west],
      [north, east],
    ]);
  }, [bbox]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    LAYER_DEFS.forEach((layerDef) => {
      const key = layerDef.key;
      const url = tiles?.[key];
      const existing = overlayLayersRef.current[key];
      const shouldShow = Boolean(tiles && activeLayers[key] && url);

      if (!shouldShow) {
        if (existing) {
          map.removeLayer(existing.layer);
          delete overlayLayersRef.current[key];
        }
        return;
      }

      if (!existing || existing.url !== url) {
        if (existing) {
          map.removeLayer(existing.layer);
        }

        const layer = L.tileLayer(url, {
          opacity: opacities[key] ?? 0.7,
          maxZoom: 18,
        });
        layer.addTo(map);
        overlayLayersRef.current[key] = { url, layer };
        return;
      }

      existing.layer.setOpacity(opacities[key] ?? 0.7);
    });
  }, [activeLayers, opacities, tiles]);

  return <div ref={mapContainerRef} className="h-full w-full" />;
}

export default function DataQuality() {
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [trainingDateRange, setTrainingDateRange] = useState<DateRange | null>(null);
  const [dateRangeLoading, setDateRangeLoading] = useState(true);
  const [selectedRegion, setSelectedRegion] = useState<SelectedRegion | null>(null);
  const [tiles, setTiles] = useState<ModelInputTiles | null>(null);
  const [tilesLoading, setTilesLoading] = useState(false);
  const [tilesError, setTilesError] = useState<string | null>(null);
  const [activeLayers, setActiveLayers] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    LAYER_DEFS.forEach((l) => (init[l.key] = l.defaultOn));
    return init;
  });
  const [opacities, setOpacities] = useState<Record<string, number>>(() => {
    const init: Record<string, number> = {};
    LAYER_DEFS.forEach((l) => (init[l.key] = 0.7));
    return init;
  });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_BASE}/training-data/date-range`);
        if (!res.ok) throw new Error();
        const data: DateRange = await res.json();
        if (cancelled) return;
        setTrainingDateRange(data);
        setStartDate(data.model_start_date);
        setEndDate(data.model_end_date);
      } catch {
        if (cancelled) return;
        setTrainingDateRange(null);
        setStartDate('2018-01-01');
        setEndDate('2024-12-31');
      } finally {
        if (!cancelled) setDateRangeLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const loadTiles = useCallback(async () => {
    if (!selectedRegion || !startDate || !endDate) return;
    setTilesLoading(true);
    setTilesError(null);
    setTiles(null);
    try {
      const regionName = selectedRegion.district ?? selectedRegion.state ?? selectedRegion.country;
      const params = new URLSearchParams({
        region: regionName,
      });
      const res = await fetch(`${API_BASE}/tiles/model-inputs?${params}`);
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(body || `HTTP ${res.status}`);
      }
      const data: ModelInputTiles = await res.json();
      setTiles(data);
    } catch (err: any) {
      setTilesError(err?.message || 'Failed to load SAR tiles');
    } finally {
      setTilesLoading(false);
    }
  }, [selectedRegion, startDate, endDate]);

  const toggleLayer = (key: string) => {
    setActiveLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const setOpacity = (key: string, val: number) => {
    setOpacities((prev) => ({ ...prev, [key]: val }));
  };

  const usesFallbackWindow =
    (tiles ?? trainingDateRange)?.date_window_source === 'fallback_supported_imagery';

  return (
    <div className="flex flex-col h-screen">
      <Navbar />

      <div className="flex flex-1 overflow-hidden">
        {/* Sidebar */}
        <div className="w-80 bg-[#161B22] border-r border-[#30363D] flex flex-col overflow-y-auto">
          <div className="p-4 border-b border-[#30363D]">
            <div className="flex items-center gap-2 mb-1">
              <Satellite className="w-5 h-5 text-[#58A6FF]" />
              <h2 className="text-lg font-semibold text-[#E6EDF3]">Model Inputs</h2>
            </div>
            <p className="text-xs text-[#8B949E]">
              Inspect the feature layers used by the Random Forest pipeline
            </p>
          </div>

          {/* Model Date Window */}
          <div className="p-4 border-b border-[#30363D] space-y-3">
            <div className="flex items-center gap-2 text-sm text-[#8B949E]">
              <Calendar className="w-4 h-4" />
              <span className="font-medium">Model Date Window</span>
            </div>
            {dateRangeLoading ? (
              <div className="space-y-2">
                <Skeleton className="h-9 w-full bg-[#30363D]" />
                <Skeleton className="h-9 w-full bg-[#30363D]" />
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs text-[#8B949E] mb-1 block">Start</label>
                  <input
                    type="date"
                    value={startDate}
                    disabled
                    readOnly
                    className="w-full h-9 px-2 rounded-md border border-[#30363D] bg-[#0D1117] text-[#E6EDF3] text-sm opacity-80"
                  />
                </div>
                <div>
                  <label className="text-xs text-[#8B949E] mb-1 block">End</label>
                  <input
                    type="date"
                    value={endDate}
                    disabled
                    readOnly
                    className="w-full h-9 px-2 rounded-md border border-[#30363D] bg-[#0D1117] text-[#E6EDF3] text-sm opacity-80"
                  />
                </div>
                <p className="col-span-2 text-xs text-[#8B949E]">
                  This is the same date window the pipeline uses to build the model feature stack.
                  {trainingDateRange?.min_date && trainingDateRange?.max_date
                    ? ` Training point dates: ${trainingDateRange.min_date} to ${trainingDateRange.max_date}.`
                    : ''}
                </p>
                {usesFallbackWindow && (
                  <p className="col-span-2 text-xs text-[#D29922]">
                    Training point dates predate supported imagery, so the model uses the default supported window.
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Region Selector */}
          <div className="p-4 border-b border-[#30363D]">
            <LocationSelector
              onRegionChange={setSelectedRegion}
              disabled={tilesLoading}
            />
          </div>

          {/* Load Button */}
          <div className="p-4 border-b border-[#30363D]">
            <Button
              onClick={loadTiles}
              disabled={!selectedRegion || !startDate || !endDate || tilesLoading}
              className="w-full bg-[#58A6FF] hover:bg-[#58A6FF]/90 text-[#0D1117] font-medium"
            >
              {tilesLoading ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Loading Tiles...
                </>
              ) : (
                <>
                  <Eye className="w-4 h-4 mr-2" />
                  Load Model Inputs
                </>
              )}
            </Button>
          </div>

          {/* Model Window Banner */}
          {tiles && (
            <div className="p-4 border-b border-[#30363D] space-y-2">
              <div className="flex items-center gap-2 text-sm text-[#8B949E]">
                <Layers className="w-4 h-4" />
                <span className="font-medium">Feature Stack</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="bg-[#0D1117] rounded-md p-2 border border-[#30363D]">
                  <div className="text-xs text-[#8B949E]">Model Start</div>
                  <div className="text-sm font-semibold text-[#E6EDF3]">{tiles.model_start_date}</div>
                </div>
                <div className="bg-[#0D1117] rounded-md p-2 border border-[#30363D]">
                  <div className="text-xs text-[#8B949E]">Model End</div>
                  <div className="text-sm font-semibold text-[#E6EDF3]">{tiles.model_end_date}</div>
                </div>
                <div className="bg-[#0D1117] rounded-md p-2 border border-[#30363D]">
                  <div className="text-xs text-[#8B949E]">S2 Scenes Before</div>
                  <div className="text-sm font-semibold text-[#E6EDF3]">{tiles.s2_scene_count}</div>
                </div>
                <div className="bg-[#0D1117] rounded-md p-2 border border-[#30363D]">
                  <div className="text-xs text-[#8B949E]">S2 Scenes After</div>
                  <div className="text-sm font-semibold text-[#E6EDF3]">{tiles.cloud_filtered_s2_scene_count}</div>
                </div>
              </div>
              {usesFallbackWindow && (
                <div className="flex items-start gap-2 p-2 rounded-md bg-[#D29922]/10 border border-[#D29922]/30">
                  <AlertTriangle className="w-4 h-4 text-[#D29922] mt-0.5 shrink-0" />
                  <span className="text-xs text-[#D29922]">
                    The training point dates are outside the supported imagery period, so this matches the pipeline fallback window.
                  </span>
                </div>
              )}
            </div>
          )}

          {tilesError && (
            <div className="p-4 border-b border-[#30363D]">
              <div className="flex items-start gap-2 p-2 rounded-md bg-[#F85149]/10 border border-[#F85149]/30">
                <AlertTriangle className="w-4 h-4 text-[#F85149] mt-0.5 shrink-0" />
                <span className="text-xs text-[#F85149]">{tilesError}</span>
              </div>
            </div>
          )}

          {/* Layer Controls */}
          {tiles && (
            <div className="p-4 flex-1 space-y-3">
              <div className="flex items-center gap-2 text-sm text-[#8B949E]">
                <Layers className="w-4 h-4" />
                <span className="font-medium">Model Feature Layers</span>
              </div>
              <p className="text-xs text-[#8B949E]">
                Use the S2 RGB before/after layers and Cloud/Shadow Mask to inspect cloud removal before model features are computed.
              </p>
              {LAYER_DEFS.map((layer) => {
                const isAvailable = Boolean(tiles[layer.key]);

                return (
                  <div
                    key={layer.key}
                    className={`bg-[#0D1117] rounded-md p-3 border border-[#30363D] space-y-2 ${isAvailable ? '' : 'opacity-55'}`}
                  >
                    <div className="flex items-center justify-between">
                      <label className={`flex items-center gap-2 select-none ${isAvailable ? 'cursor-pointer' : 'cursor-not-allowed'}`}>
                        <input
                          type="checkbox"
                          checked={isAvailable && activeLayers[layer.key]}
                          onChange={() => isAvailable && toggleLayer(layer.key)}
                          disabled={!isAvailable}
                          className="accent-[#58A6FF] w-3.5 h-3.5"
                        />
                        <span className="text-sm text-[#E6EDF3]">{layer.label}</span>
                      </label>
                      <span className="text-xs text-[#8B949E] font-mono tabular-nums">
                        {isAvailable ? `${Math.round(opacities[layer.key] * 100)}%` : 'No data'}
                      </span>
                    </div>
                    <Slider
                      min={0}
                      max={100}
                      step={1}
                      value={[Math.round(opacities[layer.key] * 100)]}
                      onValueChange={([v]) => setOpacity(layer.key, v / 100)}
                      disabled={!isAvailable || !activeLayers[layer.key]}
                      className="h-5 [&_[data-slot=slider-track]]:h-1.5 [&_[data-slot=slider-thumb]]:h-3.5 [&_[data-slot=slider-thumb]]:w-3.5"
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Map */}
        <div className="flex-1 relative">
          <DataQualityMap
            bbox={selectedRegion?.bbox ?? null}
            tiles={tiles}
            activeLayers={activeLayers}
            opacities={opacities}
          />

          {tilesLoading && (
            <div className="absolute inset-0 z-[1000] flex items-center justify-center bg-[#0D1117]/60 backdrop-blur-sm">
              <div className="flex flex-col items-center gap-3">
                <Loader2 className="w-8 h-8 text-[#58A6FF] animate-spin" />
                <span className="text-sm text-[#E6EDF3]">Generating tile layers...</span>
              </div>
            </div>
          )}

          {!tiles && !tilesLoading && !tilesError && (
            <div className="absolute inset-0 z-[1000] flex items-center justify-center pointer-events-none">
              <Card className="bg-[#161B22]/90 border-[#30363D] backdrop-blur-sm pointer-events-auto">
                <CardContent className="p-6 text-center">
                  <Satellite className="w-10 h-10 text-[#58A6FF] mx-auto mb-3 opacity-60" />
                  <p className="text-sm text-[#8B949E]">
                    Select a region, then click <strong className="text-[#E6EDF3]">Load Model Inputs</strong> to inspect the exact feature layers sent into the ML model.
                  </p>
                </CardContent>
              </Card>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
