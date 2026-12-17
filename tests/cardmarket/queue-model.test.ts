import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  cardmarketQueueState,
  cartGate,
  cartIsConfirmedEmpty,
  cartShowsAddedCards,
  copiesFromSellerClicks,
  copyAttemptLimit,
  isProductCopyLimit,
  copiesLanded,
  copiesStillNeeded,
  copiesToAsk,
  fillFromSellerStocks,
  parseAddReply,
  parseCartItemCount,
  parseHeaderCartCount,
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

  it('does not call a 1-of-10 cart ready to pay, even when the address is on it', () => {
    assert.equal(cartGate({ itemCount: 1, cardsAdded: 1, addressOnCart: true, ordered: 10 }), 'hold');
    assert.equal(cartGate({ itemCount: 9, cardsAdded: 9, addressOnCart: true, ordered: 10 }), 'hold');
    assert.equal(cartGate({ itemCount: 10, cardsAdded: 10, addressOnCart: true, ordered: 10 }), 'pay');
    assert.equal(cartGate({ itemCount: 10, cardsAdded: 1, addressOnCart: true, ordered: 10 }), 'pay');
    assert.equal(cartGate({ itemCount: 10, cardsAdded: 10, addressOnCart: false, ordered: 10 }), 'hold');
  });
});

describe('multi-copy adds are proven by the cart, then filled from the next seller', () => {
  it('ignores a typed amount when the cart count does not rise', () => {
    assert.equal(copiesLanded(0, 0), 0);
    assert.equal(copiesLanded(1, 1), 0);
    assert.equal(copiesLanded(0, 1), 1);
    assert.equal(copiesLanded(1, 10), 9);
    assert.equal(copiesLanded(-1, 10), 0);
    assert.equal(copiesLanded(0, -1), 0);
    assert.equal(copiesLanded(1.5, 10), 0);
  });

  it('knows how many copies of a 10-card order are still missing', () => {
    assert.equal(copiesStillNeeded(1, 10), 9);
    assert.equal(copiesStillNeeded(10, 10), 0);
    assert.equal(copiesStillNeeded(11, 10), 0);
    assert.equal(copiesStillNeeded(0, 10), 10);
    assert.equal(copiesStillNeeded(-1, 10), null);
    assert.equal(copiesStillNeeded(1, 0), 0);
  });

  it('a cart that shows 1 article does not confirm a 10-card order', () => {
    assert.equal(cartShowsAddedCards(1, 10), false);
    assert.equal(cartShowsAddedCards(10, 10), true);
    assert.equal(cartShowsAddedCards(11, 10), true);
  });

  it('takes the rest from the next sellers when the first only has one copy', () => {
    assert.equal(fillFromSellerStocks([1, 4, 9], 10), 10);
    assert.equal(fillFromSellerStocks([1], 10), 1);
    assert.equal(fillFromSellerStocks([0, 0], 10), 0);
    assert.equal(fillFromSellerStocks([20], 10), 10);
    assert.equal(fillFromSellerStocks([1, 1, 1], 3), 3);
  });

  it('keeps clicking until the cart has every copy, and never past the order', () => {
    assert.equal(
      copiesFromSellerClicks(
        [
          { seller: 'Kesslerspatz', stock: 1, perClick: 1 },
          { seller: 'Next', stock: 20, perClick: 9 },
        ],
        10
      ),
      10
    );
    assert.equal(
      copiesFromSellerClicks([{ seller: 'Full', stock: 10, perClick: 10 }], 10),
      10
    );
    assert.equal(
      copiesFromSellerClicks([{ seller: 'OneAtATime', stock: 10, perClick: 1 }], 10),
      10
    );
    assert.equal(
      copiesFromSellerClicks([{ seller: 'Huge', stock: 50, perClick: 50 }], 10),
      10
    );
    assert.equal(
      copiesFromSellerClicks([{ seller: 'Empty', stock: 0, perClick: 10 }], 10),
      0
    );
    assert.equal(
      copiesFromSellerClicks(
        [
          { seller: 'A', stock: 4, perClick: 4 },
          { seller: 'B', stock: 3, perClick: 1 },
          { seller: 'C', stock: 6, perClick: 6 },
        ],
        10
      ),
      10
    );
    assert.equal(
      copiesFromSellerClicks(
        [
          { seller: 'A', stock: 2, perClick: 1 },
          { seller: 'B', stock: 2, perClick: 1 },
        ],
        10
      ),
      4
    );
  });

  it('stops when Cardmarket refuses more copies of the same card', () => {
    assert.equal(
      isProductCopyLimit(
        'Fabled Passage => You have exceeded the maximum amount of items you can add to your shopping cart for this product as a new buyer.'
      ),
      true
    );
    assert.equal(isProductCopyLimit('Only 0 of 2 copies could be added. No further seller had the rest at the rules.'), false);
  });

  it('keeps looking past sellers who already sold their copy', () => {
    assert.equal(copyAttemptLimit(20, 2), 24);
    assert.ok(copyAttemptLimit(20, 2) > 2 + 3);
    assert.equal(copyAttemptLimit(0, 10), 12);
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

  it('does not merge a different language, number, or a different product URL', () => {
    const groups = groupIdenticalPrintings([
      { cardName: 'Fabled Passage', collectorNumber: '244', language: 'en' },
      { cardName: 'Fabled Passage', collectorNumber: '244', language: 'de' },
      { cardName: 'Fabled Passage', collectorNumber: '245', language: 'en' },
      {
        cardName: 'Fabled Passage',
        collectorNumber: '244',
        language: 'en',
        cardmarketProductUrl: 'https://www.cardmarket.com/en/Magic/Products/Singles/Throne-of-Eldraine/Fabled-Passage-V2',
      },
      {
        cardName: 'Fabled Passage',
        collectorNumber: '244',
        language: 'en',
        cardmarketProductUrl: 'https://www.cardmarket.com/en/Magic/Products/Singles/Throne-of-Eldraine/Fabled-Passage',
      },
    ]);
    assert.equal(groups.length, 4);
  });

  it('keeps ten copies as one printing when only the copy already in the cart has a product URL', () => {
    const page = 'https://www.cardmarket.com/en/Magic/Products/Singles/Throne-of-Eldraine/Fabled-Passage';
    const copies = Array.from({ length: 10 }, (_, i) => ({
      itemId: `id-${i}`,
      cardName: 'Fabled Passage',
      setName: 'Throne of Eldraine',
      collectorNumber: '244',
      language: 'English',
      cardmarketProductUrl: i === 3 ? page : null,
    }));
    const groups = groupIdenticalPrintings(copies);
    assert.equal(groups.length, 1);
    assert.equal(groups[0]!.copies.length, 10);
    assert.equal(groups[0]!.item.cardmarketProductUrl, page);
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

describe('header cart badge', () => {
  it('reads the article count and not the euro price', () => {
    assert.equal(parseHeaderCartCount('Cart( 22,80 € )8'), 8);
    assert.equal(parseHeaderCartCount('Cart( 22.80 € )8'), 8);
    assert.equal(parseHeaderCartCount('Cart( 1.234,50 € )3'), 3);
    assert.equal(parseHeaderCartCount('8'), 8);
  });

  it('does not invent a count from the price alone', () => {
    assert.equal(parseHeaderCartCount('Cart( 22,80 € )'), -1);
    assert.equal(parseHeaderCartCount(''), -1);
    assert.equal(parseHeaderCartCount('Shopping cart'), -1);
  });
});

describe('how many copies one seller is asked for', () => {
  it('caps the request at the seller stock and stays at one when stock is unknown', () => {
    assert.equal(copiesToAsk(10, 4), 4);
    assert.equal(copiesToAsk(2, 10), 2);
    assert.equal(copiesToAsk(10, null), 1);
    assert.equal(copiesToAsk(10, 0), 1);
  });
});

describe('Cardmarket add reply', () => {
  it('accepts only resultsCode generalOK', () => {
    const xml = `<ajaxResponse><resultsCode>${Buffer.from('generalOK').toString('base64')}</resultsCode></ajaxResponse>`;
    assert.equal(parseAddReply(xml).verdict, 'ok');
  });

  it('treats resultType error as a refusal, including the new-buyer limit', () => {
    const message =
      'You have exceeded the maximum amount of items you can add to your shopping cart for this product as a new buyer.';
    const xml = `<ajaxResponse><systemMessage>${Buffer.from(message).toString('base64')}</systemMessage><resultType>${Buffer.from('error').toString('base64')}</resultType></ajaxResponse>`;
    const reply = parseAddReply(xml);
    assert.equal(reply.verdict, 'error');
    assert.equal(isProductCopyLimit(reply.message), true);
  });

  it('leaves an empty reply for the cart page to decide', () => {
    assert.equal(parseAddReply('<ajaxResponse></ajaxResponse>').verdict, 'unknown');
    assert.equal(parseAddReply('').verdict, 'unknown');
  });
});
