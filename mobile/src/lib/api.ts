import type { Habitat, GroundTruthPoint } from './mockData';
import { API_BASE } from './config';

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...init?.headers },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`API ${res.status}: ${body}`);
  }
  return res.json();
}

interface ApiTarget {
  id: string;
  longitude: number;
  latitude: number;
  priority_score: number;
  status: string;
  cluster_id: number | null;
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
    treated: 'treated',
    cleared: 'treated',
  };
  return {
    id: p.id,
    coordinates: { lat: p.latitude, lng: p.longitude },
    probability: score,
    risk_level: score >= 75 ? 'high' : 'medium',
    status: statusMap[p.status] ?? 'pending',
    assigned_team: `Team ${String.fromCharCode(65 + (index % 4))}`,
    last_updated: p.updated_at,
    notes: '',
  };
}

export async function fetchHabitats(status?: string): Promise<Habitat[]> {
  const query = status ? `?status=${status}` : '';
  const data = await apiFetch<ApiTargetCollection>(`/targets${query}`);
  return data.features.map(targetToHabitat);
}

export async function updateHabitatStatusApi(
  id: string,
  status: 'pending' | 'treated' | 'cleared',
): Promise<ApiTarget> {
  return apiFetch<ApiTarget>(`/targets/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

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
  };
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
  const collection = {
    type: 'FeatureCollection' as const,
    features: points.map((pt) => ({
      type: 'Feature' as const,
      properties: {
        site_id: `field-${Date.now()}`,
        label: pt.label === 'present' ? 1 : 0,
        class_name: pt.label === 'present' ? 'breeding_site' : 'non_breeding',
        date_found: pt.date_observed || null,
        source_file: pt.submitted_by,
        notes: pt.notes || null,
      },
      geometry: {
        type: 'Point' as const,
        coordinates: [pt.lng, pt.lat],
      },
    })),
  };
  return apiFetch('/seeds', { method: 'POST', body: JSON.stringify(collection) });
}

export interface AdminStats {
  total_seeds: number;
  positive_seeds: number;
  negative_seeds: number;
  total_targets: number;
  targets_by_status: { pending: number; treated: number; cleared: number };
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

export interface PipelineTriggerResult {
  model_used: string;
  seed_count: number;
  targets_generated: number;
  run_id: string;
}

export async function triggerPipeline(): Promise<PipelineTriggerResult> {
  return apiFetch<PipelineTriggerResult>('/pipeline/trigger', { method: 'POST' });
}

export async function fetchHealth(): Promise<{
  status: string;
  database: string;
  timestamp: string;
}> {
  return apiFetch('/health');
}
