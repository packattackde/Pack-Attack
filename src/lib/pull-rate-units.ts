/** Pull rates are edited to 0.001%. One unit is one of those steps. */
export const PULL_RATE_SCALE = 1000;

export function pullRateUnits(pullRate: number): number {
  if (!Number.isFinite(pullRate) || pullRate <= 0) return 0;
  return Math.round(pullRate * PULL_RATE_SCALE);
}
