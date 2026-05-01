/**
 * Persist the last region chosen on the Pipeline page so demo / scheduled-style
 * runs can reuse it without the dropdowns being touched again.
 */
export interface StoredPipelineRegion {
  country: string;
  state?: string;
  district?: string;
  bbox: [number, number, number, number];
}

const STORAGE_KEY = 'habitatscan:lastPipelineRegion';

export function readLastPipelineRegion(): StoredPipelineRegion | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredPipelineRegion;
    if (
      !parsed ||
      typeof parsed.country !== 'string' ||
      !Array.isArray(parsed.bbox) ||
      parsed.bbox.length !== 4
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function writeLastPipelineRegion(region: StoredPipelineRegion): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(region));
  } catch {
    /* quota / private mode */
  }
}
