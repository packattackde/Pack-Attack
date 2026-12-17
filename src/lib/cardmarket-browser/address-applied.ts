/** The address chooser is under the cart URL, but the address is not on the order yet. */
export function onAddressChooser(url: string): boolean {
  return /\/ShoppingCart\/Addresses/i.test(url);
}

/** The control that puts a saved address on the order. Edit and Delete are not it. */
export function isAddressSelectLabel(label: string): boolean {
  return /^(select|auswählen)$/i.test(label.replace(/\s+/g, ' ').trim());
}

/**
 * A visible "Choose shipping address" button, an open Save form, or the address list
 * means the address is not on the order yet. Text from a saved card must not count.
 */
export function addressAlreadyApplied(input: {
  matches: boolean;
  chooseVisible: boolean;
  onChooser: boolean;
  modalOpen: boolean;
}): boolean {
  if (input.onChooser || input.modalOpen || input.chooseVisible) return false;
  return input.matches;
}
