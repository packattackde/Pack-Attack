import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { allLinesBought, buyingDeskState } from '../../src/lib/cardmarket-buying-desk';

const base = {
  cardmarketQueuedAt: null,
  cardmarketPreparedAt: null,
  cardmarketPaidAt: null,
  cardmarketClaimedAt: null,
};

describe('buying desk state', () => {
  it('moves from waiting to claimed to bought to paid', () => {
    assert.equal(buyingDeskState(base), 'idle');
    assert.equal(buyingDeskState({ ...base, cardmarketQueuedAt: '2026-12-26T10:00:00.000Z' }), 'waiting');
    assert.equal(
      buyingDeskState({
        ...base,
        cardmarketQueuedAt: '2026-12-26T10:00:00.000Z',
        cardmarketClaimedAt: '2026-12-26T10:05:00.000Z',
      }),
      'claimed'
    );
    assert.equal(
      buyingDeskState({
        ...base,
        cardmarketQueuedAt: '2026-12-26T10:00:00.000Z',
        cardmarketPreparedAt: '2026-12-26T10:20:00.000Z',
      }),
      'bought'
    );
    assert.equal(
      buyingDeskState({
        ...base,
        cardmarketPreparedAt: '2026-12-26T10:20:00.000Z',
        cardmarketPaidAt: '2026-12-26T10:30:00.000Z',
      }),
      'paid'
    );
  });

  it('a missing card keeps the buy list open', () => {
    assert.equal(allLinesBought([{ cardmarketBuyStatus: 'bought' }, { cardmarketBuyStatus: 'missing' }]), false);
    assert.equal(allLinesBought([{ cardmarketBuyStatus: 'bought' }, { cardmarketBuyStatus: 'bought' }]), true);
  });
});
