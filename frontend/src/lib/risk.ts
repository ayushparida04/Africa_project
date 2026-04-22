export type RiskLevel = 'none' | 'medium' | 'high';

export const NO_RISK_MAX = 0.4;
export const MEDIUM_RISK_MAX = 0.7;

export function normalizeProbability(probability: number): number {
  const raw = Number.isFinite(probability) ? probability : 0;
  const normalized = raw > 1 ? raw / 100 : raw;
  return Math.max(0, Math.min(1, normalized));
}

export function getRiskLevel(probability: number): RiskLevel {
  const normalized = normalizeProbability(probability);
  if (normalized < NO_RISK_MAX) return 'none';
  if (normalized <= MEDIUM_RISK_MAX) return 'medium';
  return 'high';
}

export function formatProbability(probability: number): string {
  return `${Math.round(normalizeProbability(probability) * 100)}%`;
}
