import { Habitat, GroundTruthPoint, mockHabitats, mockGroundTruthPoints } from './mockData';
import {
  fetchHabitats,
  type ApiTarget,
  updateTargetApi,
  fetchSeeds,
  postSeeds,
  deleteSeed,
  patchSeed,
} from './api';
import { getRiskLevel } from './risk';
import { notifyHabitatsChanged } from './habitatSync';

let habitats: Habitat[] = [...mockHabitats];
let groundTruthPoints: GroundTruthPoint[] = [...mockGroundTruthPoints];
let apiAvailable: boolean | null = null;

const SEED_USE_IN_MODEL_STORAGE_KEY = 'habitatscan:seedUseInModel';

function readSeedUseOverrides(): Record<string, boolean> {
  if (typeof sessionStorage === 'undefined') return {};
  try {
    const raw = sessionStorage.getItem(SEED_USE_IN_MODEL_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, boolean>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeSeedUseOverride(id: string, use_in_model: boolean) {
  if (typeof sessionStorage === 'undefined') return;
  const m = readSeedUseOverrides();
  m[id] = use_in_model;
  sessionStorage.setItem(SEED_USE_IN_MODEL_STORAGE_KEY, JSON.stringify(m));
}

function removeSeedUseOverride(id: string) {
  if (typeof sessionStorage === 'undefined') return;
  const m = readSeedUseOverrides();
  if (!Object.prototype.hasOwnProperty.call(m, id)) return;
  delete m[id];
  sessionStorage.setItem(SEED_USE_IN_MODEL_STORAGE_KEY, JSON.stringify(m));
}

function mergeSeedUseOverrides(points: GroundTruthPoint[]): GroundTruthPoint[] {
  const overrides = readSeedUseOverrides();
  if (Object.keys(overrides).length === 0) return points;
  return points.map((p) =>
    Object.prototype.hasOwnProperty.call(overrides, p.id)
      ? { ...p, use_in_model: overrides[p.id] }
      : p,
  );
}

function applyTreatedRiskOverride(habitat: Habitat): Habitat {
  if (habitat.status !== 'treated') return habitat;
  return { ...habitat, probability: 0, risk_level: 'none' };
}

function toRiskLevel(scorePercent: number): Habitat['risk_level'] {
  return getRiskLevel(scorePercent);
}

function mapApiStatus(status: string): Habitat['status'] {
  if (status === 'in_progress') return 'in_progress';
  if (status === 'treated' || status === 'cleared') return 'treated';
  return 'pending';
}

async function checkApi(): Promise<boolean> {
  if (apiAvailable !== null) return apiAvailable;
  try {
    const res = await fetch('/api/health');
    apiAvailable = res.ok;
  } catch {
    apiAvailable = false;
  }
  return apiAvailable;
}

// ── Habitats (backed by /targets) ───────────────────────────────────

export function getAllHabitats(): Habitat[] {
  return habitats.map(applyTreatedRiskOverride);
}

export async function loadHabitats(): Promise<Habitat[]> {
  if (await checkApi()) {
    try {
      habitats = await fetchHabitats();
    } catch {
      /* keep existing in-memory data */
    }
  }
  return habitats.map(applyTreatedRiskOverride);
}

export function getHabitatById(id: string): Habitat | undefined {
  const habitat = habitats.find((h) => h.id === id);
  return habitat ? applyTreatedRiskOverride({ ...habitat }) : undefined;
}

function mergeApiTargetIntoHabitat(habitat: Habitat, apiTarget: ApiTarget): void {
  const mappedStatus = mapApiStatus(apiTarget.status);
  const rawScore = apiTarget.priority_score ?? 0;
  const scorePercent = Math.round(rawScore <= 1 ? rawScore * 100 : rawScore);
  habitat.status = mappedStatus;
  habitat.probability = scorePercent;
  habitat.risk_level = toRiskLevel(scorePercent);
  habitat.last_updated = apiTarget.updated_at;
  habitat.notes = apiTarget.notes ?? habitat.notes;
  habitat.proof_photo = apiTarget.proof_photo ?? habitat.proof_photo;
}

export async function updateHabitatStatus(
  id: string,
  status: Habitat['status'],
): Promise<Habitat | null> {
  const habitat = habitats.find((h) => h.id === id);
  if (!habitat) return null;

  let apiTarget: ApiTarget | null = null;
  if (await checkApi()) {
    try {
      apiTarget = await updateTargetApi(id, {
        status: status as 'pending' | 'in_progress' | 'treated' | 'cleared',
      });
    } catch {
      /* fall through to local update */
    }
  }

  if (apiTarget) {
    mergeApiTargetIntoHabitat(habitat, apiTarget);
  } else {
    habitat.status = status;
    habitat.risk_level = toRiskLevel(habitat.probability);
    habitat.last_updated = new Date().toISOString();
  }
  notifyHabitatsChanged();
  return applyTreatedRiskOverride({ ...habitat });
}

export function toStatusLabel(status: Habitat['status']): 'Pending' | 'In Progress' | 'Treated' {
  if (status === 'in_progress') return 'In Progress';
  if (status === 'treated') return 'Treated';
  return 'Pending';
}

export async function updateHabitatNotes(
  id: string,
  notes: string,
): Promise<Habitat | null> {
  const habitat = habitats.find((h) => h.id === id);
  if (!habitat) return null;

  if (await checkApi()) {
    try {
      const apiTarget = await updateTargetApi(id, { notes });
      mergeApiTargetIntoHabitat(habitat, apiTarget);
      notifyHabitatsChanged();
      return applyTreatedRiskOverride({ ...habitat });
    } catch {
      /* fall through to local update */
    }
  }

  habitat.notes = notes;
  habitat.last_updated = new Date().toISOString();
  notifyHabitatsChanged();
  return { ...habitat };
}

export async function updateHabitatPhoto(
  id: string,
  photoDataUrl: string,
): Promise<Habitat | null> {
  const habitat = habitats.find((h) => h.id === id);
  if (!habitat) return null;

  if (await checkApi()) {
    try {
      const apiTarget = await updateTargetApi(id, {
        proof_photo: photoDataUrl,
      });
      mergeApiTargetIntoHabitat(habitat, apiTarget);
      notifyHabitatsChanged();
      return applyTreatedRiskOverride({ ...habitat });
    } catch {
      /* fall through to local update */
    }
  }

  habitat.proof_photo = photoDataUrl;
  habitat.last_updated = new Date().toISOString();
  notifyHabitatsChanged();
  return { ...habitat };
}

// ── Ground Truth (backed by /seeds) ─────────────────────────────────

export function getAllGroundTruthPoints(): GroundTruthPoint[] {
  return [...groundTruthPoints];
}

export async function loadGroundTruthPoints(): Promise<GroundTruthPoint[]> {
  if (await checkApi()) {
    try {
      const fresh = await fetchSeeds();
      groundTruthPoints = mergeSeedUseOverrides(fresh);
    } catch {
      /* keep existing */
    }
  }
  return [...groundTruthPoints];
}

export async function addGroundTruthPoints(
  points: Omit<GroundTruthPoint, 'id' | 'created_at'>[],
): Promise<GroundTruthPoint[]> {
  if (await checkApi()) {
    try {
      await postSeeds(
        points.map((p) => ({
          lat: p.lat,
          lng: p.lng,
          label: p.label,
          date_observed: p.date_observed,
          notes: p.notes,
          submitted_by: p.submitted_by,
        })),
      );
      groundTruthPoints = mergeSeedUseOverrides(await fetchSeeds());
      return [...groundTruthPoints];
    } catch {
      /* fall through to local */
    }
  }

  const newPoints = points.map((point, index) => ({
    ...point,
    id: `GT-${String(groundTruthPoints.length + index + 1).padStart(3, '0')}`,
    created_at: new Date().toISOString(),
    use_in_model: point.use_in_model !== false,
  }));
  groundTruthPoints = [...groundTruthPoints, ...newPoints];
  return newPoints;
}

export async function deleteGroundTruthPoint(id: string): Promise<boolean> {
  if (await checkApi()) {
    try {
      await deleteSeed(id);
      removeSeedUseOverride(id);
      groundTruthPoints = mergeSeedUseOverrides(await fetchSeeds());
      return true;
    } catch {
      /* fall through to local delete */
    }
  }
  const initialLength = groundTruthPoints.length;
  groundTruthPoints = groundTruthPoints.filter((p) => p.id !== id);
  removeSeedUseOverride(id);
  return groundTruthPoints.length < initialLength;
}

export async function updateSeedUseInModel(
  id: string,
  use_in_model: boolean,
): Promise<GroundTruthPoint | null> {
  if (await checkApi()) {
    try {
      await patchSeed(id, use_in_model);
      const fresh = await fetchSeeds();
      groundTruthPoints = mergeSeedUseOverrides(fresh);
      writeSeedUseOverride(id, use_in_model);
      return groundTruthPoints.find((p) => p.id === id) ?? null;
    } catch (err) {
      const idx = groundTruthPoints.findIndex((p) => p.id === id);
      if (idx >= 0) {
        groundTruthPoints[idx] = { ...groundTruthPoints[idx], use_in_model };
        writeSeedUseOverride(id, use_in_model);
        return { ...groundTruthPoints[idx] };
      }
      throw err;
    }
  }
  const idx = groundTruthPoints.findIndex((p) => p.id === id);
  if (idx < 0) return null;
  groundTruthPoints[idx] = { ...groundTruthPoints[idx], use_in_model };
  writeSeedUseOverride(id, use_in_model);
  return { ...groundTruthPoints[idx] };
}

export function getGroundTruthCount(): number {
  return groundTruthPoints.length;
}
