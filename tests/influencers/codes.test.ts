import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidInfluencerCode,
  netUmsatz,
  normalizeInfluencerCode,
  payoutAmount,
} from '../../src/lib/influencer-codes';

describe('influencer codes', () => {
  it('normalizes and accepts a short code', () => {
    assert.equal(normalizeInfluencerCode(' gold guy '), 'GOLDGUY');
    assert.equal(isValidInfluencerCode('GOLDGUY'), true);
    assert.equal(isValidInfluencerCode('ab'), false);
  });

  it('pays the rate on net Umsatz after refunds', () => {
    assert.equal(netUmsatz(100, 25), 75);
    assert.equal(payoutAmount(75, 10), 7.5);
    assert.equal(netUmsatz(20, 40), 0);
  });
});
