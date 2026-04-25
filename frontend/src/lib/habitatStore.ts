import { Habitat, GroundTruthPoint, mockHabitats, mockGroundTruthPoints } from './mockData';
import {
  fetchHabitats,
  type ApiTarget,
  updateHabitatStatusApi,
  fetchSeeds,
  postSeeds,
  deleteSeed,
} from './api';

let habitats: Habitat[] = [...mockHabitats];
let groundTruthPoints: GroundTruthPoint[] = [...mockGroundTruthPoints];
let apiAvailable: boolean | null = null;

function applyTreatedRiskOverride(habitat: Habitat): Habitat {
  if (habitat.status !== 'treated') return habitat;
  return { ...habitat, probability: 0, risk_level: 'none' };
}

function toRiskLevel(scorePercent: number): Habitat['risk_level'] {
  if (scorePercent > 70) return 'high';
  if (scorePercent >= 40) return 'medium';
  return 'none';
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

export async function updateHabitatStatus(
  id: string,
  status: Habitat['status'],
): Promise<Habitat | null> {
  const habitat = habitats.find((h) => h.id === id);
  if (!habitat) return null;

  let apiTarget: ApiTarget | null = null;
  if (await checkApi()) {
    try {
      apiTarget = await updateHabitatStatusApi(
        id,
        status as 'pending' | 'in_progress' | 'treated' | 'cleared',
      );
    } catch {
      /* fall through to local update */
    }
  }

  if (apiTarget) {
    const mappedStatus = mapApiStatus(apiTarget.status);
    const scorePercent = Math.round(apiTarget.priority_score * 100);
    habitat.status = mappedStatus;
    habitat.probability = scorePercent;
    habitat.risk_level = toRiskLevel(scorePercent);
    habitat.last_updated = apiTarget.updated_at;
  } else {
    habitat.status = status;
    habitat.risk_level = toRiskLevel(habitat.probability);
    habitat.last_updated = new Date().toISOString();
  }
  return applyTreatedRiskOverride({ ...habitat });
}

export function toStatusLabel(status: Habitat['status']): 'Pending' | 'In Progress' | 'Treated' {
  if (status === 'in_progress') return 'In Progress';
  if (status === 'treated') return 'Treated';
  return 'Pending';
}

export function updateHabitatNotes(id: string, notes: string): Habitat | null {
  const habitat = habitats.find((h) => h.id === id);
  if (!habitat) return null;
  habitat.notes = notes;
  habitat.last_updated = new Date().toISOString();
  return { ...habitat };
}

export function updateHabitatPhoto(id: string, photoDataUrl: string): Habitat | null {
  const habitat = habitats.find((h) => h.id === id);
  if (!habitat) return null;
  habitat.proof_photo = photoDataUrl;
  habitat.last_updated = new Date().toISOString();
  return { ...habitat };
}

// ── Ground Truth (backed by /seeds) ─────────────────────────────────

export function getAllGroundTruthPoints(): GroundTruthPoint[] {
  return [...groundTruthPoints];
}

export async function loadGroundTruthPoints(): Promise<GroundTruthPoint[]> {
  if (await checkApi()) {
    try {
      groundTruthPoints = await fetchSeeds();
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
      groundTruthPoints = await fetchSeeds();
      return [...groundTruthPoints];
    } catch {
      /* fall through to local */
    }
  }

  const newPoints = points.map((point, index) => ({
    ...point,
    id: `GT-${String(groundTruthPoints.length + index + 1).padStart(3, '0')}`,
    created_at: new Date().toISOString(),
  }));
  groundTruthPoints = [...groundTruthPoints, ...newPoints];
  return newPoints;
}

export async function deleteGroundTruthPoint(id: string): Promise<boolean> {
  if (await checkApi()) {
    try {
      await deleteSeed(id);
      groundTruthPoints = await fetchSeeds();
      return true;
    } catch {
      /* fall through to local delete */
    }
  }
  const initialLength = groundTruthPoints.length;
  groundTruthPoints = groundTruthPoints.filter((p) => p.id !== id);
  return groundTruthPoints.length < initialLength;
}

export function getGroundTruthCount(): number {
  return groundTruthPoints.length;
}
