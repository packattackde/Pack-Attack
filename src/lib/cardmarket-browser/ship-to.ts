import type { ShippingAddressInput } from './types';
import { toCardmarketCountryLabel } from './country-codes';

/** Countries offered in MKM cart “Add address” (EU/EEA + UK + CH). */
const MKM_DESTINATION_LABELS = new Set([
  'Germany',
  'Austria',
  'Belgium',
  'Bulgaria',
  'Croatia',
  'Cyprus',
  'Czech Republic',
  'Denmark',
  'Estonia',
  'Finland',
  'France',
  'Greece',
  'Hungary',
  'Iceland',
  'Ireland',
  'Italy',
  'Latvia',
  'Liechtenstein',
  'Lithuania',
  'Luxembourg',
  'Malta',
  'Netherlands',
  'Norway',
  'Poland',
  'Portugal',
  'Romania',
  'Slovakia',
  'Slovenia',
  'Spain',
  'Sweden',
  'Switzerland',
  'United Kingdom',
]);

export function mkmSupportsDestinationCountry(country: string): boolean {
  return MKM_DESTINATION_LABELS.has(toCardmarketCountryLabel(country));
}

function loadProcurementAddressFromEnv(): ShippingAddressInput | null {
  const name = process.env.CARDMARKET_PROCUREMENT_NAME?.trim();
  const street = process.env.CARDMARKET_PROCUREMENT_STREET?.trim();
  const city = process.env.CARDMARKET_PROCUREMENT_CITY?.trim();
  const zip = process.env.CARDMARKET_PROCUREMENT_ZIP?.trim();
  const country = process.env.CARDMARKET_PROCUREMENT_COUNTRY?.trim() ?? 'Germany';
  if (!name || !street || !city || !zip) {
    return null;
  }
  return { name, street, city, zip, country };
}

export type ShipToResolution =
  | { mode: 'customer'; mkmAddress: ShippingAddressInput }
  | { mode: 'warehouse'; mkmAddress: ShippingAddressInput; customer: ShippingAddressInput }
  | { mode: 'manual'; customer: ShippingAddressInput; reason: string };

/**
 * Pullforge order address → MKM cart address.
 * Default: exact customer ship-to when MKM supports the country.
 * Non-EU: only if CARDMARKET_PROCUREMENT_* is set (your real warehouse — no placeholders).
 */
export function resolveShipToForCardmarket(customer: ShippingAddressInput): ShipToResolution {
  const shipMode = (process.env.CARDMARKET_SHIP_MODE ?? 'auto').trim().toLowerCase();

  if (shipMode === 'manual') {
    return {
      mode: 'manual',
      customer,
      reason: 'CARDMARKET_SHIP_MODE=manual — set ship-to yourself on Cardmarket after cart fill.',
    };
  }

  if (mkmSupportsDestinationCountry(customer.country)) {
    return {
      mode: 'customer',
      mkmAddress: normalizeCustomerAddress(customer),
    };
  }

  if (shipMode === 'customer') {
    throw new Error(
      `Order ships to "${customer.country}" but Cardmarket cart only supports EU/UK/CH destinations. ` +
        `Change the Pullforge order address or set CARDMARKET_SHIP_MODE=warehouse with real CARDMARKET_PROCUREMENT_* in .env.local.`
    );
  }

  const warehouse = loadProcurementAddressFromEnv();
  if (!warehouse) {
    return {
      mode: 'manual',
      customer,
      reason:
        `MKM cannot ship to "${toCardmarketCountryLabel(customer.country)}" in the cart form. ` +
        `Set your real warehouse in CARDMARKET_PROCUREMENT_* or fix the order ship-to country, then set address on MKM manually.`,
    };
  }

  return {
    mode: 'warehouse',
    mkmAddress: warehouse,
    customer,
  };
}

/**
 * A postcode typed into the city box (and the city into the postcode box) cannot be saved.
 * Cardmarket keeps the address window open. When one field is a 4–5 digit code and the other
 * is a place name, put the code in the postcode.
 */
function postcodeAndCity(zip: string, city: string): { zip: string; city: string } {
  const code = /^\d{4,5}$/;
  if (!code.test(zip) && code.test(city) && /[a-z]/i.test(zip) && !/[a-z]/i.test(city)) {
    return { zip: city, city: zip };
  }
  return { zip, city };
}

/** Trim and map Pullforge fields → MKM form (no fake warehouse injection). */
function normalizeCustomerAddress(customer: ShippingAddressInput): ShippingAddressInput {
  const placed = postcodeAndCity(customer.zip.trim(), customer.city.trim());
  return {
    name: customer.name.trim(),
    street: customer.street.trim(),
    city: placed.city,
    zip: placed.zip,
    country: customer.country.trim(),
    extra: customer.extra?.trim(),
  };
}
