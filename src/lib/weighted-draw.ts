import { randomInt } from 'node:crypto';

/** Pull rates are edited to 0.001%. One unit is one of those steps. */
export const PULL_RATE_SCALE = 1000;

export function pullRateUnits(pullRate: number): number {
  if (!Number.isFinite(pullRate) || pullRate <= 0) return 0;
  return Math.round(pullRate * PULL_RATE_SCALE);
}

/**
 * Pick one card with crypto.randomInt over the pull-rate weights.
 * The roll is an integer in [0, total). A rate of 0 is never chosen.
 */
export function drawByPullRate<T extends { pullRate: number }>(
  cards: readonly T[],
  nextInt: (exclusiveMax: number) => number = (max) => randomInt(0, max)
): T {
  if (cards.length === 0) throw new Error('No cards available');
  const weights = cards.map((card) => pullRateUnits(card.pullRate));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  if (total <= 0) throw new Error('Total pull rate is zero');

  let roll = nextInt(total);
  if (!Number.isInteger(roll) || roll < 0 || roll >= total) {
    throw new Error('Draw roll was outside the pull-rate range');
  }

  for (let i = 0; i < cards.length; i++) {
    const weight = weights[i]!;
    if (roll < weight) return cards[i]!;
    roll -= weight;
  }
  return cards[cards.length - 1]!;
}
