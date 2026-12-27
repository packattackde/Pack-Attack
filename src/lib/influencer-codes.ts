/**
 * Influencer codes. A user redeems one code. Coin purchases after that redeem
 * are the influencer's Umsatz. Payout is Umsatz times the payout rate.
 */

export function normalizeInfluencerCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

export function isValidInfluencerCode(code: string): boolean {
  return /^[A-Z0-9]{3,24}$/.test(code);
}

export function payoutAmount(umsatz: number, payoutRate: number): number {
  if (!Number.isFinite(umsatz) || !Number.isFinite(payoutRate)) return 0;
  return Math.round(umsatz * payoutRate) / 100;
}

export function netUmsatz(gross: number, refunded: number): number {
  const net = gross - refunded;
  return net > 0 ? Math.round(net * 100) / 100 : 0;
}
