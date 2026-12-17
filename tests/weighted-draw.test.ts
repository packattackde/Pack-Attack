import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { drawByPullRate, pullRateUnits } from '../src/lib/weighted-draw';

const cards = [
  { id: 'common', pullRate: 1 },
  { id: 'rare', pullRate: 2 },
  { id: 'off', pullRate: 0 },
];

describe('box pull draw', () => {
  it('turns a 0.001% rate into one unit', () => {
    assert.equal(pullRateUnits(0.001), 1);
    assert.equal(pullRateUnits(12.345), 12345);
    assert.equal(pullRateUnits(0), 0);
  });

  it('gives the first thousand rolls to the 1% card and the rest to the 2% card', () => {
    for (let roll = 0; roll < 1000; roll++) {
      assert.equal(drawByPullRate(cards, () => roll).id, 'common');
    }
    for (let roll = 1000; roll < 3000; roll += 250) {
      assert.equal(drawByPullRate(cards, () => roll).id, 'rare');
    }
  });

  it('never draws a card whose pull rate is zero', () => {
    const seen = new Set<string>();
    for (let roll = 0; roll < 3000; roll++) {
      seen.add(drawByPullRate(cards, () => roll).id);
    }
    assert.deepEqual([...seen].sort(), ['common', 'rare']);
  });

  it('refuses a box with no weight', () => {
    assert.throws(() => drawByPullRate([{ id: 'a', pullRate: 0 }]), /zero/);
    assert.throws(() => drawByPullRate([]), /No cards/);
  });
});
