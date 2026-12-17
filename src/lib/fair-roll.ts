/** One row of the box, in box order. `units` is the pull rate in 0.001% steps. */
export type FairWeight = { cardId: string; units: number };

const HMAC_TRIES = 8;

/** Messages hashed with the seed for one card. The last one is only a fallback. */
export function fairMessages(boxId: string, index: number): string[] {
  const base = `${boxId}:${index}`;
  const messages: string[] = [];
  for (let nonce = 0; nonce < HMAC_TRIES; nonce++) messages.push(`${base}:${nonce}`);
  messages.push(`${base}:fallback`);
  return messages;
}

function readUInt48BE(bytes: Uint8Array): number {
  let value = 0;
  for (let i = 0; i < 6; i++) value = value * 256 + (bytes[i] ?? 0);
  return value;
}

/**
 * Turn HMAC digests into a roll in [0, total). The first 8 digests use rejection
 * sampling so the result is not biased. The last digest is the fallback.
 */
export function rollFromDigests(total: number, digests: readonly Uint8Array[]): number {
  if (!Number.isInteger(total) || total <= 0) throw new Error('Total pull rate is zero');
  if (digests.length === 0) throw new Error('No draw digest');
  const space = 2 ** 48;
  const limit = Math.floor(space / total) * total;
  for (let i = 0; i < digests.length; i++) {
    const digest = digests[i]!;
    const value = readUInt48BE(digest);
    const last = i === digests.length - 1;
    if (last || value < limit) return value % total;
  }
  return 0;
}

export function weightTotal(weights: readonly FairWeight[]): number {
  return weights.reduce((sum, row) => sum + (Number.isInteger(row.units) && row.units > 0 ? row.units : 0), 0);
}

/** The card whose weight range contains `roll`. */
export function pickCardId(weights: readonly FairWeight[], roll: number): string {
  let left = roll;
  for (const row of weights) {
    const units = Number.isInteger(row.units) && row.units > 0 ? row.units : 0;
    if (left < units) return row.cardId;
    left -= units;
  }
  const last = weights[weights.length - 1];
  if (!last) throw new Error('Total pull rate is zero');
  return last.cardId;
}
