import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  cardmarketQueueState,
  cartGate,
  cartIsConfirmedEmpty,
  cartShowsAddedCards,
  parseCartItemCount,
  shouldMarkCartReady,
} from '../../src/lib/cardmarket-queue-state';
import { groupIdenticalPrintings } from '../../src/lib/cardmarket-browser/prepare-pullforge-order';

const base = {
  cardmarketQueuedAt: null,
  cardmarketStartedAt: null,
  cardmarketPreparedAt: null,
  cardmarketPaidAt: null,
  cardmarketLastError: null,
};

describe('cardmarket queue state', () => {
  it('paid does not hold the line, even if a cart time is still set', () => {
    assert.equal(
      cardmarketQueueState({
        ...base,
        cardmarketPreparedAt: '2026-12-14T12:00:00.000Z',
        cardmarketPaidAt: '2026-12-14T12:05:00.000Z',
      }),
      'paid'
    );
  });

  it('ready is the unpaid cart, and an error is not a hold', () => {
    assert.equal(cardmarketQueueState({ ...base, cardmarketPreparedAt: '2026-12-14T12:00:00.000Z' }), 'ready');
    assert.equal(cardmarketQueueState({ ...base, cardmarketLastError: 'no listing' }), 'error');
  });

  it('queued becomes running only after a claim', () => {
    assert.equal(cardmarketQueueState({ ...base, cardmarketQueuedAt: '2026-12-14T12:00:00.000Z' }), 'queued');
    assert.equal(
      cardmarketQueueState({
        ...base,
        cardmarketQueuedAt: '2026-12-14T12:00:00.000Z',
        cardmarketStartedAt: '2026-12-14T12:01:00.000Z',
      }),
      'running'
    );
  });
});

describe('when a report may hold the cart', () => {
  it('holds when the cart has items, including after a fill that stopped early', () => {
    assert.equal(shouldMarkCartReady(1, false), true);
    assert.equal(shouldMarkCartReady(2, true), true);
  });

  it('does not hold an empty cart', () => {
    assert.equal(shouldMarkCartReady(0, true), false);
    assert.equal(shouldMarkCartReady(0, false), false);
  });

  it('does not hold an unreadable cart unless the address is already saved', () => {
    assert.equal(shouldMarkCartReady(-1, false), false);
    assert.equal(shouldMarkCartReady(null, false), false);
    assert.equal(shouldMarkCartReady(-1, true), true);
  });
});

describe('cart gates', () => {
  it('is ready to pay only when the count covers the cards and the address is on the cart', () => {
    assert.equal(cartGate({ itemCount: 2, cardsAdded: 2, addressOnCart: true }), 'pay');
    assert.equal(cartGate({ itemCount: 10, cardsAdded: 10, addressOnCart: true }), 'pay');
    assert.equal(cartGate({ itemCount: 2, cardsAdded: 2, addressOnCart: false }), 'hold');
    assert.equal(cartGate({ itemCount: 10, cardsAdded: 10, addressOnCart: false }), 'hold');
    assert.equal(cartGate({ itemCount: 1, cardsAdded: 2, addressOnCart: true }), 'hold');
    assert.equal(cartGate({ itemCount: 4, cardsAdded: 10, addressOnCart: true }), 'hold');
    assert.equal(cartGate({ itemCount: 1, cardsAdded: 0, addressOnCart: false }), 'hold');
    assert.equal(cartGate({ itemCount: 0, cardsAdded: 1, addressOnCart: true }), 'reject');
    assert.equal(cartGate({ itemCount: -1, cardsAdded: 1, addressOnCart: true }), 'reject');
    assert.equal(cartGate({ itemCount: null, cardsAdded: 1, addressOnCart: false }), 'reject');
  });
});

describe('an empty cart is only empty when the overview agrees', () => {
  it('rejects a zero count that still shows a price', () => {
    assert.equal(cartIsConfirmedEmpty(0, 'Cart overview157,93 €'), false);
    assert.equal(cartIsConfirmedEmpty(0, 'Total157,93€'), false);
    assert.equal(cartIsConfirmedEmpty(0, 'Total 0,00 €'), true);
    assert.equal(cartIsConfirmedEmpty(0, 'Total 0.00 €'), true);
    assert.equal(cartIsConfirmedEmpty(0, null), true);
    assert.equal(cartIsConfirmedEmpty(1, null), false);
    assert.equal(cartIsConfirmedEmpty(-1, null), false);
  });
});

describe('identical copies are one printing', () => {
  it('groups ten copies of the same card into one search', () => {
    const copies = Array.from({ length: 10 }, (_, i) => ({
      itemId: `id-${i}`,
      cardName: 'Fabled Passage',
      setName: 'Throne of Eldraine',
      collectorNumber: '244',
    }));
    const groups = groupIdenticalPrintings([
      ...copies,
      { itemId: 'other', cardName: 'Ancient Tomb', setName: 'Commander', collectorNumber: '1' },
    ]);
    assert.equal(groups.length, 2);
    assert.equal(groups[0]!.copies.length, 10);
    assert.equal(groups[1]!.copies.length, 1);
  });

  it('does not merge a different language, number, or product URL', () => {
    const groups = groupIdenticalPrintings([
      { cardName: 'Fabled Passage', collectorNumber: '244', language: 'en' },
      { cardName: 'Fabled Passage', collectorNumber: '244', language: 'de' },
      { cardName: 'Fabled Passage', collectorNumber: '245', language: 'en' },
      {
        cardName: 'Fabled Passage',
        collectorNumber: '244',
        language: 'en',
        cardmarketProductUrl: 'https://www.cardmarket.com/en/Magic/Products/Singles/Throne-of-Eldraine/Fabled-Passage',
      },
    ]);
    assert.equal(groups.length, 4);
  });
});

describe('cart confirmation after add', () => {
  it('counts only a cart page that shows at least the cards that were added', () => {
    assert.equal(cartShowsAddedCards(1, 1), true);
    assert.equal(cartShowsAddedCards(4, 4), true);
    assert.equal(cartShowsAddedCards(3, 4), false);
    assert.equal(cartShowsAddedCards(0, 1), false);
    assert.equal(cartShowsAddedCards(-1, 1), false);
    assert.equal(cartShowsAddedCards(null, 1), false);
  });
});

describe('cart item count', () => {
  it('reads the article count with or without a space', () => {
    assert.equal(parseCartItemCount('Amount of articles 1'), 1);
    assert.equal(parseCartItemCount('Amount of articles1'), 1);
    assert.equal(parseCartItemCount('Singles (3)'), 3);
  });

  it('empty is 0 and an unread page is not assumed to be one item', () => {
    assert.equal(parseCartItemCount('Your shopping cart is empty'), 0);
    assert.equal(parseCartItemCount('Choose Shipping Address'), -1);
  });
});
