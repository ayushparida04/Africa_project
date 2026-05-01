export type RiskLevel = 'none' | 'medium' | 'high';

/** Below this normalized probability (0–1), risk is treated as none (green). */
export const NO_RISK_MAX = 0.4;
/** Above this normalized probability, risk is high (red). Between NO_RISK_MAX and this is medium (amber). */
export const HIGH_RISK_MIN = 0.5;

export function normalizeProbability(probability: number): number {
  const raw = Number.isFinite(probability) ? probability : 0;
  const normalized = raw > 1 ? raw / 100 : raw;
  return Math.max(0, Math.min(1, normalized));
}

export function getRiskLevel(probability: number): RiskLevel {
  const normalized = normalizeProbability(probability);
  if (normalized > HIGH_RISK_MIN) return 'high';
  if (normalized < NO_RISK_MAX) return 'none';
  return 'medium';
}

export function formatProbability(probability: number): string {
  return `${Math.round(normalizeProbability(probability) * 100)}%`;
}
