/** KPI bookkeeping: 1 coin = 1 EUR (until cards are physically shipped). */
export const COIN_EUR_RATE = 1;

export function coinsToEur(coins: number): number {
  return coins * COIN_EUR_RATE;
}