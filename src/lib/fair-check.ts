import { fairMessages, pickCardId, rollFromDigests, weightTotal, type FairWeight } from './fair-roll';

export type FairProof = {
  seed: string;
  seedHash: string;
  boxId: string;
  weights: FairWeight[];
  cards: Array<{ index: number; cardId: string; roll: number }>;
};

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

function bytesToHex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return bytesToHex(digest);
}

async function hmacDigests(seed: string, messages: string[]): Promise<Uint8Array[]> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(seed),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const out: Uint8Array[] = [];
  for (const message of messages) {
    const signed = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
    out.push(new Uint8Array(signed));
  }
  return out;
}

/** Recompute cards from a stored open. Rolls are derived again from the seed. */
export async function fairOpenMatches(input: {
  seed: string;
  seedHash: string;
  boxId: string;
  weights: FairWeight[];
  cards: Array<{ index: number; cardId: string }>;
}): Promise<boolean> {
  if ((await sha256Hex(input.seed)) !== input.seedHash) return false;
  const total = weightTotal(input.weights);
  if (total <= 0 || input.cards.length === 0) return false;
  for (const card of input.cards) {
    const digests = await hmacDigests(input.seed, fairMessages(input.boxId, card.index));
    const roll = rollFromDigests(total, digests);
    if (pickCardId(input.weights, roll) !== card.cardId) return false;
  }
  return true;
}

/** Recompute the lock and every card from the published seed. */
export async function fairProofMatches(proof: FairProof): Promise<boolean> {
  if ((await sha256Hex(proof.seed)) !== proof.seedHash) return false;
  const total = weightTotal(proof.weights);
  if (total <= 0) return false;
  for (const card of proof.cards) {
    const digests = await hmacDigests(proof.seed, fairMessages(proof.boxId, card.index));
    const roll = rollFromDigests(total, digests);
    if (roll !== card.roll) return false;
    if (pickCardId(proof.weights, roll) !== card.cardId) return false;
  }
  return proof.cards.length > 0;
}
