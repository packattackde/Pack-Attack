/** Shop payouts and KPI bookkeeping: 1 coin = 1 EUR. */
export const COIN_EUR_RATE = 1;

export function coinsToEur(coins: number): number {
  return coins * COIN_EUR_RATE;
}

export function coinEuroRateLabel(coins?: number, euros?: number): string {
  const rate = coins != null && euros != null && euros > 0 ? coins / euros : COIN_EUR_RATE;
  const rounded = Math.round(rate * 100) / 100;
  const amount = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
  return `${amount} ${rounded === 1 ? 'coin' : 'coins'} = 1 EUR`;
}
