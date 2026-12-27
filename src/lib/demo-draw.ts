import { pullRateUnits } from '@/lib/pull-rate-units';

/** Demo-only weighted draw. Does not spend coins or create collection cards. */
export function drawDemoCard<T extends { pullRate: number }>(cards: readonly T[]): T {
  if (cards.length === 0) throw new Error('No cards available');
  const weights = cards.map((card) => pullRateUnits(card.pullRate));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  if (total <= 0) throw new Error('Total pull rate is zero');

  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  let roll = buf[0]! % total;

  for (let i = 0; i < cards.length; i++) {
    const weight = weights[i]!;
    if (roll < weight) return cards[i]!;
    roll -= weight;
  }
  return cards[cards.length - 1]!;
}
