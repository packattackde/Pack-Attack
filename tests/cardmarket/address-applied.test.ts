import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  addressAlreadyApplied,
  isAddressSelectLabel,
  onAddressChooser,
} from '../../src/lib/cardmarket-browser/address-applied';

describe('address already on the cart', () => {
  it('is applied only when the cart shows it and Choose is gone', () => {
    assert.equal(
      addressAlreadyApplied({ matches: true, chooseVisible: false, onChooser: false, modalOpen: false }),
      true
    );
  });

  it('is not applied while Choose shipping address is still on the cart', () => {
    assert.equal(
      addressAlreadyApplied({ matches: true, chooseVisible: true, onChooser: false, modalOpen: false }),
      false
    );
  });

  it('is not applied on the address list or while Save is open', () => {
    assert.equal(
      addressAlreadyApplied({ matches: true, chooseVisible: false, onChooser: true, modalOpen: false }),
      false
    );
    assert.equal(
      addressAlreadyApplied({ matches: true, chooseVisible: false, onChooser: false, modalOpen: true }),
      false
    );
  });

  it('treats the address list as not the cart', () => {
    assert.equal(onAddressChooser('https://www.cardmarket.com/en/Pokemon/ShoppingCart/Addresses'), true);
    assert.equal(onAddressChooser('https://www.cardmarket.com/en/Pokemon/ShoppingCart'), false);
  });

  it('presses Select and leaves Edit and Delete alone', () => {
    assert.equal(isAddressSelectLabel('Select'), true);
    assert.equal(isAddressSelectLabel('  Auswählen '), true);
    assert.equal(isAddressSelectLabel('Edit'), false);
    assert.equal(isAddressSelectLabel('Delete'), false);
    assert.equal(isAddressSelectLabel('Select address'), false);
  });
});
