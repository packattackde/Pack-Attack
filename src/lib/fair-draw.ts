import { createHash, createHmac, randomBytes } from 'node:crypto';
import { pullRateUnits } from './weighted-draw';
import { fairMessages, pickCardId, rollFromDigests, weightTotal, type FairWeight } from './fair-roll';

export type { FairWeight };

/** 32 random bytes. The hash is what the player can see before the cards are drawn. */
export function createFairSeed(): { seed: string; seedHash: string } {
  const seed = randomBytes(32).toString('hex');
  return { seed, seedHash: hashFairSeed(seed) };
}

export function hashFairSeed(seed: string): string {
  return createHash('sha256').update(seed).digest('hex');
}

export function weightsFromCards(cards: readonly { id: string; pullRate: number }[]): FairWeight[] {
  return cards
    .map((card) => ({ cardId: card.id, units: pullRateUnits(card.pullRate) }))
    .filter((row) => row.units > 0);
}

/** HMAC key is the hex seed as text, so a browser can recompute it. */
export function rollForCard(seed: string, boxId: string, index: number, total: number): number {
  const digests = fairMessages(boxId, index).map(
    (message) => new Uint8Array(createHmac('sha256', seed).update(message).digest())
  );
  return rollFromDigests(total, digests);
}

export function cardFromSeed(
  weights: readonly FairWeight[],
  seed: string,
  boxId: string,
  index: number
): { cardId: string; roll: number } {
  const total = weightTotal(weights);
  if (total <= 0) throw new Error('Total pull rate is zero');
  const roll = rollForCard(seed, boxId, index, total);
  return { cardId: pickCardId(weights, roll), roll };
}
