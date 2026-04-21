import { Habitat, GroundTruthPoint, mockHabitats, mockGroundTruthPoints } from './mockData';
import {
  fetchHabitats,
  updateHabitatStatusApi,
  fetchSeeds,
  postSeeds,
  deleteSeed,
} from './api';

let habitats: Habitat[] = [...mockHabitats];
let groundTruthPoints: GroundTruthPoint[] = [...mockGroundTruthPoints];
let apiAvailable: boolean | null = null;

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
  return [...habitats];
}

export async function loadHabitats(): Promise<Habitat[]> {
  if (await checkApi()) {
    try {
      habitats = await fetchHabitats();
    } catch {
      /* keep existing in-memory data */
    }
  }
  return [...habitats];
}

export function getHabitatById(id: string): Habitat | undefined {
  return habitats.find((h) => h.id === id);
}

export async function updateHabitatStatus(
  id: string,
  status: Habitat['status'],
): Promise<Habitat | null> {
  const habitat = habitats.find((h) => h.id === id);
  if (!habitat) return null;

  if (await checkApi()) {
    try {
      const backendStatus = status === 'in_progress' ? 'pending' : status;
      await updateHabitatStatusApi(id, backendStatus as 'pending' | 'treated' | 'cleared');
    } catch {
      /* fall through to local update */
    }
  }

  habitat.status = status;
  habitat.last_updated = new Date().toISOString();
  return { ...habitat };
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
