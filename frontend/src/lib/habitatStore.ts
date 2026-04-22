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
const COLOR_OVERRIDES_KEY = 'habitatscan_color_overrides';

function readColorOverrides(): Record<string, string> {
  try {
    const raw = localStorage.getItem(COLOR_OVERRIDES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, string>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeColorOverrides(overrides: Record<string, string>): void {
  localStorage.setItem(COLOR_OVERRIDES_KEY, JSON.stringify(overrides));
}

function withColorOverride(h: Habitat): Habitat {
  const color = readColorOverrides()[h.id];
  if (!color) return h;
  return { ...h, custom_color: color };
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
  return habitats.map(withColorOverride);
}

export async function loadHabitats(): Promise<Habitat[]> {
  if (await checkApi()) {
    try {
      habitats = await fetchHabitats();
    } catch {
      /* keep existing in-memory data */
    }
  }
  return habitats.map(withColorOverride);
}

export function getHabitatById(id: string): Habitat | undefined {
  const habitat = habitats.find((h) => h.id === id);
  return habitat ? withColorOverride(habitat) : undefined;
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
  return withColorOverride({ ...habitat });
}

export function toStatusLabel(status: Habitat['status']): 'Pending' | 'In Progress' | 'Done' {
  if (status === 'in_progress') return 'In Progress';
  if (status === 'treated') return 'Done';
  return 'Pending';
}

export function updateHabitatNotes(id: string, notes: string): Habitat | null {
  const habitat = habitats.find((h) => h.id === id);
  if (!habitat) return null;
  habitat.notes = notes;
  habitat.last_updated = new Date().toISOString();
  return withColorOverride({ ...habitat });
}

export function updateHabitatPhoto(id: string, photoDataUrl: string): Habitat | null {
  const habitat = habitats.find((h) => h.id === id);
  if (!habitat) return null;
  habitat.proof_photo = photoDataUrl;
  habitat.last_updated = new Date().toISOString();
  return withColorOverride({ ...habitat });
}

export function getHabitatColorOverride(id: string): string | null {
  return readColorOverrides()[id] ?? null;
}

export function setHabitatColorOverride(id: string, color: string | null): void {
  const overrides = readColorOverrides();
  if (!color) {
    delete overrides[id];
  } else {
    overrides[id] = color;
  }
  writeColorOverrides(overrides);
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
