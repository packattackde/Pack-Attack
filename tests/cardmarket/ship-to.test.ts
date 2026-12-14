import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveShipToForCardmarket } from '../../src/lib/cardmarket-browser/ship-to';

describe('ship-to', () => {
  it('EU customer address used as-is', () => {
    const r = resolveShipToForCardmarket({
      name: 'Max Mustermann',
      street: 'Hauptstr. 5',
      city: 'Hamburg',
      zip: '20095',
      country: 'Germany',
    });
    assert.equal(r.mode, 'customer');
    if (r.mode === 'customer') {
      assert.equal(r.mkmAddress.name, 'Max Mustermann');
      assert.equal(r.mkmAddress.street, 'Hauptstr. 5');
    }
  });

  it('puts a postcode that was stored in the city field into the postcode', () => {
    const r = resolveShipToForCardmarket({
      name: 'Gordon',
      street: 'Am langen Berge 5',
      city: '30457',
      zip: 'Hannover',
      country: 'Germany',
    });
    assert.equal(r.mode, 'customer');
    if (r.mode === 'customer') {
      assert.equal(r.mkmAddress.zip, '30457');
      assert.equal(r.mkmAddress.city, 'Hannover');
    }
  });

  it('US without warehouse → manual', () => {
    delete process.env.CARDMARKET_PROCUREMENT_NAME;
    const r = resolveShipToForCardmarket({
      name: 'Admin User',
      street: '123 main',
      city: 'new york',
      zip: '19993',
      country: 'United States',
    });
    assert.equal(r.mode, 'manual');
  });
});
