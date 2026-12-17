import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cardFromSeed, createFairSeed, hashFairSeed } from '../src/lib/fair-draw';
import { fairProofMatches } from '../src/lib/fair-check';
import { rollFromDigests } from '../src/lib/fair-roll';

const weights = [
  { cardId: 'common', units: 1000 },
  { cardId: 'rare', units: 2000 },
];

describe('fair pack seed', () => {
  it('locks a seed before anyone can read it back from the hash', () => {
    const { seed, seedHash } = createFairSeed();
    assert.equal(seedHash, hashFairSeed(seed));
    assert.notEqual(seedHash, seed);
    assert.equal(seed.length, 64);
  });

  it('draws the same card again from the same seed', () => {
    const { seed, seedHash } = createFairSeed();
    const first = cardFromSeed(weights, seed, 'box-1', 0);
    const second = cardFromSeed(weights, seed, 'box-1', 0);
    assert.deepEqual(first, second);
    assert.ok(weights.some((row) => row.cardId === first.cardId));
    assert.equal(seedHash, hashFairSeed(seed));
  });

  it('rejects a digest that would bias the roll and uses the next one', () => {
    const high = new Uint8Array(32);
    for (let i = 0; i < 6; i++) high[i] = 0xff;
    const low = new Uint8Array(32);
    low[5] = 1;
    assert.equal(rollFromDigests(3, [high, low]), 1);
  });

  it('lets the published seed be checked without the server', async () => {
    const { seed, seedHash } = createFairSeed();
    const drawn = [0, 1, 2].map((index) => ({ index, ...cardFromSeed(weights, seed, 'box-9', index) }));
    const proof = { seed, seedHash, boxId: 'box-9', weights, cards: drawn };
    assert.equal(await fairProofMatches(proof), true);
    assert.equal(await fairProofMatches({ ...proof, seedHash: 'ab'.repeat(32) }), false);
    assert.equal(
      await fairProofMatches({
        ...proof,
        cards: [{ ...drawn[0]!, cardId: 'other' }],
      }),
      false
    );
  });
});
