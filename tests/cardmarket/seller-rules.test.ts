import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  cardmarketListingFilterParams,
  listingMatchesRules,
  parseCondition,
  parseConditionFromRow,
  parseLanguageFromTooltips,
  parsePriceEur,
  withListingFilters,
  parseSalesFromTooltip,
  pickCheapestMatchingListing,
  DEFAULT_SELLER_RULES,
} from '../../src/lib/cardmarket-browser/seller-rules';

describe('cardmarket seller rules', () => {
  it('parses sales count from tooltip', () => {
    assert.equal(parseSalesFromTooltip('650\u00a0Sales\u00a0|\u00a0419\u00a0Available items'), 650);
  });

  it('parses EUR price', () => {
    assert.equal(parsePriceEur('10,40 €'), 10.4);
  });

  it('picks cheapest German seller with enough sales', () => {
    const rules = DEFAULT_SELLER_RULES;
    const listings = [
      {
        seller: 'A',
        itemLocation: 'France',
        salesCount: 500,
        priceEur: 1,
        priceLabel: '1,00 €',
        buyable: true,
        rowIndex: 0,
      },
      {
        seller: 'B',
        itemLocation: 'Germany',
        salesCount: 50,
        priceEur: 0.5,
        priceLabel: '0,50 €',
        buyable: true,
        rowIndex: 1,
      },
      {
        seller: 'C',
        itemLocation: 'Germany',
        salesCount: 200,
        priceEur: 2,
        priceLabel: '2,00 €',
        buyable: true,
        rowIndex: 2,
      },
    ];
    const pick = pickCheapestMatchingListing(listings, rules);
    assert.equal(pick?.seller, 'C');
    assert.ok(listingMatchesRules(pick!, rules));
  });

  const german = (over: Record<string, unknown>) => ({
    seller: 'S',
    itemLocation: 'Germany',
    salesCount: 500,
    priceEur: 1,
    priceLabel: '1,00 €',
    buyable: true,
    rowIndex: 0,
    ...over,
  });

  it('reads condition from badge abbreviation or tooltip, language from tooltip', () => {
    assert.equal(parseCondition('NM'), 'Near Mint');
    assert.equal(parseCondition(' near mint '), 'Near Mint');
    assert.equal(parseCondition('650 Sales'), null);
    assert.equal(parseConditionFromRow(null, ['Item location: Germany', 'Light Played']), 'Light Played');
    assert.equal(parseConditionFromRow('EX', ['Near Mint']), 'Excellent');
    assert.equal(parseLanguageFromTooltips(['Item location: Germany', 'German']), 'German');
    assert.equal(parseLanguageFromTooltips(['Near Mint']), null);
  });

  it('skips a cheaper listing in worse condition than the minimum', () => {
    const pick = pickCheapestMatchingListing(
      [
        german({ seller: 'played', priceEur: 0.5, condition: 'Played', language: 'English' }),
        german({ seller: 'mint', priceEur: 3, condition: 'Mint', language: 'English', rowIndex: 1 }),
        german({ seller: 'nm', priceEur: 2, condition: 'Near Mint', language: 'English', rowIndex: 2 }),
      ],
      DEFAULT_SELLER_RULES
    );
    assert.equal(pick?.seller, 'nm');
  });

  it('skips a cheaper listing in the wrong language', () => {
    const pick = pickCheapestMatchingListing(
      [
        german({ seller: 'de', priceEur: 0.5, condition: 'Near Mint', language: 'German' }),
        german({ seller: 'en', priceEur: 2, condition: 'Near Mint', language: 'English', rowIndex: 1 }),
      ],
      DEFAULT_SELLER_RULES
    );
    assert.equal(pick?.seller, 'en');
  });

  it('condition and language rules can be switched off', () => {
    const rules = { ...DEFAULT_SELLER_RULES, minCondition: null, languages: [] };
    assert.ok(listingMatchesRules(german({ condition: 'Poor', language: 'Japanese' }), rules));
  });

  it('a row that does not show condition/language is left to the page filter', () => {
    assert.ok(listingMatchesRules(german({ condition: null, language: null }), DEFAULT_SELLER_RULES));
  });

  it('builds the page filter for the default rules', () => {
    assert.deepEqual(cardmarketListingFilterParams(DEFAULT_SELLER_RULES), {
      sellerCountry: '7',
      minCondition: '2',
      language: '1',
    });
    const url = withListingFilters(
      'https://www.cardmarket.com/en/Pokemon/Products/Singles/Obsidian-Flames/Charizard-ex-V1-OBF125',
      DEFAULT_SELLER_RULES
    );
    assert.equal(
      url,
      'https://www.cardmarket.com/en/Pokemon/Products/Singles/Obsidian-Flames/Charizard-ex-V1-OBF125?sellerCountry=7&minCondition=2&language=1'
    );
  });

  it('does not send a page filter it is not sure about', () => {
    const params = cardmarketListingFilterParams({
      sellerCountries: ['Germany', 'Austria'],
      minSellerSales: 100,
      minCondition: null,
      languages: ['English', 'Japanese'],
    });
    assert.deepEqual(params, {});
  });
});
