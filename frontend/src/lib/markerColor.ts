import type { RiskLevel } from './risk';

export function getStatusColor(status: string): string {
  const normalized = status.toLowerCase().trim();
  if (normalized === 'treated' || normalized === 'done') return '#3FB950';
  if (normalized === 'in_progress') return '#D29922';
  return '#F85149';
}

export function getRiskColor(riskLevel: RiskLevel): string {
  if (riskLevel === 'high') return '#F85149';
  if (riskLevel === 'medium') return '#D29922';
  return '#3FB950';
}
