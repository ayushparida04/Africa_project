import type { Habitat, GroundTruthPoint, PipelineRun } from './mockData';
import { getRiskLevel } from './risk';
import { clearAuth, getAuthToken } from './auth';

const API_BASE = '/api';

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getAuthToken();
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init?.headers,
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    if (res.status === 401) {
      clearAuth();
    }
    throw new Error(`API ${res.status}: ${body}`);
  }
  if (res.status === 204) {
    return undefined as T;
  }
  return res.json();
}

export interface LoginPayload {
  email: string;
  password: string;
}

export interface AuthUserResponse {
  id: string;
  email: string;
  role: 'field_worker' | 'admin' | 'pipeline_operator';
  name: string;
  team_name: string | null;
}

export interface LoginResponse {
  token: string;
  user: AuthUserResponse;
}

export async function loginApi(payload: LoginPayload): Promise<LoginResponse> {
  return apiFetch<LoginResponse>('/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchMe(): Promise<AuthUserResponse> {
  return apiFetch<AuthUserResponse>('/auth/me');
}

// ── Targets → Habitats ──────────────────────────────────────────────

export interface ApiTarget {
  id: string;
  longitude: number;
  latitude: number;
  priority_score: number;
  status: string;
  cluster_id: number | null;
  assigned_team?: string | null;
  notes: string | null;
  proof_photo: string | null;
  created_at: string;
  updated_at: string;
}

interface ApiTargetFeature {
  type: 'Feature';
  properties: ApiTarget;
  geometry: { type: 'Point'; coordinates: [number, number] };
}

interface ApiTargetCollection {
  type: 'FeatureCollection';
  features: ApiTargetFeature[];
}

function toProbabilityPercent(score: number): number {
  return Math.round(score <= 1 ? score * 100 : score);
}

function targetToHabitat(f: ApiTargetFeature, index: number): Habitat {
  const p = f.properties;
  const score = toProbabilityPercent(p.priority_score);
  const statusMap: Record<string, Habitat['status']> = {
    pending: 'pending',
    in_progress: 'in_progress',
    treated: 'treated',
    cleared: 'treated',
  };
  const resolvedStatus = statusMap[p.status] ?? 'pending';
  const riskLevel: Habitat['risk_level'] =
    resolvedStatus === 'treated' ? 'none' : getRiskLevel(score);

  // Validate coordinates - use geometry if properties are missing
  let lat = p.latitude;
  let lng = p.longitude;
  if (typeof lat !== 'number' || typeof lng !== 'number') {
    if (f.geometry?.coordinates) {
      [lng, lat] = f.geometry.coordinates;
    } else {
      lat = 0;
      lng = 0;
    }
  }

  return {
    id: p.id,
    coordinates: { lat, lng },
    probability: resolvedStatus === 'treated' ? 0 : score,
    risk_level: riskLevel,
    status: resolvedStatus,
    assigned_team: p.assigned_team ?? `Team ${String.fromCharCode(65 + (index % 4))}`,
    last_updated: p.updated_at,
    notes: p.notes ?? '',
    proof_photo: p.proof_photo ?? undefined,
    source: 'target',
  };
}

export async function fetchHabitats(status?: string): Promise<Habitat[]> {
  const query = status ? `?status=${status}` : '';
  const data = await apiFetch<ApiTargetCollection>(`/targets${query}`);
  return data.features.map(targetToHabitat);
}

interface ApiPredictionPointFeature {
  type: 'Feature';
  properties: {
    id: string;
    pipeline_run_id: string;
    priority_score: number;
    point_kind: 'raw_prediction' | 'cluster_target';
    cluster_id: number | null;
    created_at: string;
  };
  geometry: { type: 'Point'; coordinates: [number, number] };
}

interface ApiPredictionPointCollection {
  type: 'FeatureCollection';
  features: ApiPredictionPointFeature[];
}

export interface PredictionPointRun {
  run_id: string;
  run_at: string;
  model_used: string;
  status: string;
  seed_count: number;
  targets_generated: number;
  notes: string | null;
  raw_prediction_count: number;
  cluster_target_count: number;
}

function predictionToHabitat(
  f: ApiPredictionPointFeature,
  runLabelById: Record<string, string>,
): Habitat {
  const [lng, lat] = f.geometry.coordinates;
  const score = toProbabilityPercent(f.properties.priority_score);
  const riskLevel: Habitat['risk_level'] = getRiskLevel(score);
  return {
    id: f.properties.id,
    coordinates: { lat, lng },
    probability: score,
    risk_level: riskLevel,
    status: 'pending',
    assigned_team: 'Unassigned',
    last_updated: f.properties.created_at,
    notes: '',
    source:
      f.properties.point_kind === 'cluster_target'
        ? 'prediction_clustered'
        : 'prediction_raw',
    run_id: f.properties.pipeline_run_id,
    run_label: runLabelById[f.properties.pipeline_run_id],
  };
}

export async function fetchPredictionPointRuns(): Promise<PredictionPointRun[]> {
  return apiFetch<PredictionPointRun[]>('/prediction-points/runs');
}

export async function fetchPredictionHabitats({
  runId,
  pointKind,
  runLabelById = {},
}: {
  runId?: string;
  pointKind?: 'raw_prediction' | 'cluster_target';
  runLabelById?: Record<string, string>;
}): Promise<Habitat[]> {
  const params = new URLSearchParams();
  if (runId) params.set('run_id', runId);
  if (pointKind) params.set('point_kind', pointKind);
  const query = params.toString();
  const data = await apiFetch<ApiPredictionPointCollection>(
    `/prediction-points${query ? `?${query}` : ''}`,
  );
  return data.features.map((feature) => predictionToHabitat(feature, runLabelById));
}

export interface TargetUpdateInput {
  status?: 'pending' | 'in_progress' | 'treated' | 'cleared';
  notes?: string | null;
  proof_photo?: string | null;
}

export async function updateTargetApi(
  id: string,
  payload: TargetUpdateInput,
): Promise<ApiTarget> {
  return apiFetch<ApiTarget>(`/targets/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function updateHabitatStatusApi(
  id: string,
  status: 'pending' | 'in_progress' | 'treated' | 'cleared',
): Promise<ApiTarget> {
  return updateTargetApi(id, { status });
}

export async function exportTargets(format: 'csv' | 'geojson'): Promise<Blob> {
  const res = await fetch(`${API_BASE}/targets/export?format=${format}`);
  if (!res.ok) throw new Error(`Export failed: ${res.status}`);
  return res.blob();
}

// ── Seeds → Ground Truth Points ─────────────────────────────────────

interface ApiSeedFeature {
  type: 'Feature';
  properties: {
    id: string;
    site_id: string;
    label: number;
    class_name: string;
    date_found: string | null;
    source_file: string | null;
    notes: string | null;
    created_at: string;
    use_in_model?: boolean;
  };
  geometry: { type: 'Point'; coordinates: [number, number] };
}

interface ApiSeedCollection {
  type: 'FeatureCollection';
  features: ApiSeedFeature[];
}

function seedToGroundTruth(f: ApiSeedFeature): GroundTruthPoint {
  const p = f.properties;
  const [lng, lat] = f.geometry.coordinates;
  return {
    id: p.id,
    lat,
    lng,
    label: p.label === 1 ? 'present' : 'absent',
    date_observed: p.date_found ?? '',
    notes: p.notes ?? '',
    submitted_by: p.source_file ?? 'API',
    created_at: p.created_at,
    use_in_model: p.use_in_model !== false,
  };
}

export async function patchSeed(
  id: string,
  use_in_model: boolean,
): Promise<{ id: string; use_in_model: boolean }> {
  const enc = encodeURIComponent(id);
  return apiFetch(`/seeds/${enc}`, {
    method: 'PATCH',
    body: JSON.stringify({ use_in_model }),
  });
}

export async function deleteSeed(id: string): Promise<void> {
  await apiFetch<void>(`/seeds/${id}`, { method: 'DELETE' });
}

export async function fetchSeeds(label?: 0 | 1): Promise<GroundTruthPoint[]> {
  const query = label !== undefined ? `?label=${label}` : '';
  const data = await apiFetch<ApiSeedCollection>(`/seeds${query}`);
  return data.features.map(seedToGroundTruth);
}

export async function postSeeds(
  points: Array<{
    lat: number;
    lng: number;
    label: 'present' | 'absent';
    date_observed: string;
    notes: string;
    submitted_by: string;
  }>,
): Promise<{ inserted: number; skipped: number; total_seeds: number }> {
  const ts = Date.now();
  const toISODate = (v: string): string | null => {
    if (!v || !v.trim()) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
    const d = new Date(v);
    if (!isNaN(d.getTime())) return d.toISOString().split('T')[0];
    return null;
  };
  const collection = {
    type: 'FeatureCollection' as const,
    features: points.map((pt, i) => ({
      type: 'Feature' as const,
      properties: {
        site_id: `field-${ts}-${i}`,
        label: pt.label === 'present' ? 1 : 0,
        class_name: pt.label === 'present' ? 'breeding_site' : 'non_breeding',
        date_found: toISODate(pt.date_observed),
        source_file: pt.submitted_by,
        notes: pt.notes || null,
        use_in_model: true,
      },
      geometry: {
        type: 'Point' as const,
        coordinates: [pt.lng, pt.lat],
      },
    })),
  };
  return apiFetch('/seeds', { method: 'POST', body: JSON.stringify(collection) });
}

// ── Admin Stats ─────────────────────────────────────────────────────

export interface PipelineMetrics {
  tp: number;
  fp: number;
  tn: number;
  fn: number;
  precision: number;
  recall: number;
  f1: number;
  support_positive: number;
  support_negative: number;
  target_precision: number;
  target_recall: number;
  meets_target_precision: boolean;
  meets_target_recall: boolean;
  meets_targets: boolean;
  model: string;
  decision_threshold: number;
  sample_count: number;
  folds?: number;
}

export interface PipelineRunHistoryItem {
  run_id: string;
  run_at: string;
  model_used: string;
  seed_count: number;
  targets_generated: number;
  status: string;
  notes: string | null;
  metrics?: PipelineMetrics | null;
}

export interface AdminStats {
  total_seeds: number;
  seeds_enabled_for_model: number;
  seeds_disabled_for_model: number;
  positive_seeds: number;
  negative_seeds: number;
  total_targets: number;
  targets_by_status: {
    pending: number;
    in_progress: number;
    treated: number;
    cleared: number;
  };
  total_prediction_points: number;
  prediction_summary: { raw_prediction: number; cluster_target: number };
  avg_priority_score: number;
  total_pipeline_runs: number;
  pipeline_runs_history: PipelineRunHistoryItem[];
  last_pipeline_run: {
    run_at: string;
    model_used: string;
    targets_generated: number;
  } | null;
  model_mode: 'random_forest' | 'deterministic';
}

export async function fetchAdminStats(): Promise<AdminStats> {
  return apiFetch<AdminStats>('/admin/stats');
}

export interface AdminUser {
  id: string;
  email: string;
  role: 'field_worker' | 'admin' | 'pipeline_operator';
  full_name: string;
  team_name: string | null;
  is_active: boolean;
  created_at: string;
}

export async function fetchAdminUsers(): Promise<AdminUser[]> {
  return apiFetch<AdminUser[]>('/admin/users');
}

export interface AdminCreateUserPayload {
  email: string;
  password: string;
  role: 'field_worker' | 'pipeline_operator';
  full_name: string;
  team_name?: string | null;
}

export async function createAdminUser(payload: AdminCreateUserPayload): Promise<AdminUser> {
  return apiFetch<AdminUser>('/admin/users', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateAdminUserTeam(userId: string, team_name: string | null): Promise<AdminUser> {
  return apiFetch<AdminUser>(`/admin/users/${encodeURIComponent(userId)}/team`, {
    method: 'PATCH',
    body: JSON.stringify({ team_name }),
  });
}

export async function deletePipelineRun(runId: string): Promise<void> {
  await apiFetch<void>(`/admin/pipeline-runs/${encodeURIComponent(runId)}`, {
    method: 'DELETE',
  });
}

export async function fetchPipelineRunHistory(): Promise<PipelineRunHistoryItem[]> {
  const stats = await apiFetch<AdminStats>('/admin/stats');
  return stats.pipeline_runs_history;
}

// ── Pipeline ────────────────────────────────────────────────────────

export interface PipelineTriggerResult {
  model_used: string;
  seed_count: number;
  targets_generated: number;
  run_id: string;
}

export async function triggerPipeline(): Promise<PipelineTriggerResult> {
  return apiFetch<PipelineTriggerResult>('/pipeline/trigger', { method: 'POST' });
}

export async function ingestPipeline(): Promise<{ seeds_processed: number; status: string }> {
  return apiFetch('/pipeline/ingest', { method: 'POST' });
}

// ── Regions ─────────────────────────────────────────────────────────

export interface RegionInfo {
  name: string;
  code: number;
  bbox: [number, number, number, number];
}

export async function fetchRegions(
  level: 0 | 1 | 2,
  parent?: string,
): Promise<RegionInfo[]> {
  const params = new URLSearchParams({ level: String(level) });
  if (parent) params.set('parent', parent);
  return apiFetch<RegionInfo[]>(`/regions?${params}`);
}

// ── GEE Pipeline ────────────────────────────────────────────────────

export interface GEETargetFeature {
  type: 'Feature';
  properties: { id: string; priority_score: number; cluster_id: number | null };
  geometry: { type: 'Point'; coordinates: [number, number] };
}

export interface GEEPipelineResult {
  status: string;
  model_used?: string;
  run_id: string;
  seed_count: number;
  high_risk_pixels: number;
  targets_generated: number;
  job_id: string;
  metrics?: PipelineMetrics | null;
  geojson: {
    type: 'FeatureCollection';
    features: GEETargetFeature[];
  };
  high_risk_geojson: {
    type: 'FeatureCollection';
    features: GEETargetFeature[];
  };
}

type PipelineRegion = {
  country: string;
  state?: string;
  district?: string;
  bbox?: [number, number, number, number];
};

export async function triggerGEEPipeline(region: PipelineRegion): Promise<GEEPipelineResult> {
  return apiFetch<GEEPipelineResult>('/pipeline/gee/trigger', {
    method: 'POST',
    body: JSON.stringify({ region }),
  });
}

export async function triggerSAMPipeline(region: PipelineRegion): Promise<GEEPipelineResult> {
  return apiFetch<GEEPipelineResult>('/pipeline/sam/trigger', {
    method: 'POST',
    body: JSON.stringify({ region }),
  });
}

// ── Health ───────────────────────────────────────────────────────────

export async function fetchHealth(): Promise<{
  status: string;
  database: string;
  timestamp: string;
}> {
  return apiFetch('/health');
}
