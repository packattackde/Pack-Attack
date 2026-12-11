const DEFAULT_VAT_RATE = 19;

export function splitGrossToNetVat(gross: number, vatRatePercent = DEFAULT_VAT_RATE) {
  const rate = vatRatePercent / 100;
  const net = Math.round((gross / (1 + rate)) * 100) / 100;
  const vat = Math.round((gross - net) * 100) / 100;
  return { net, vat, vatRate: vatRatePercent };
}

export function eurosToCents(amount: number) {
  return Math.round(amount * 100);
}