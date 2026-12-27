/** YYYY-MM-DD bucket keys (Europe/Berlin in aggregate-kpi). */
export type KpiRangeDays = 7 | 30 | 90;

export const COIN_PACKAGE_EUR_TIERS = [5, 10, 25, 50, 100, 125, 250, 500, 1250] as const;

export type CoinPackageTier = (typeof COIN_PACKAGE_EUR_TIERS)[number];

export type DailyCount = { date: string; count: number };

export type DailyPnl = {
  date: string;
  revenueEur: number;
  /** Pack + battle coin spend at 1:1 EUR — counts as profit until delivery. */
  coinsSpentEur: number;
  /** Kartenwert bei Lieferauftrag — mindert Gewinn (1:1). */
  costEur: number;
  /** Geschätztes Porto (8 €/Auftrag) — nur Anzeige, mindert Gewinn nicht. */
  shippingCostEur: number;
  profitEur: number;
};

export type DailyCoinPackages = {
  date: string;
  byPrice: Record<string, number>;
};

export type DailyDelivery = {
  date: string;
  orders: number;
  cards: number;
};

export type DailyEv = { date: string; avgEv: number };

export type DailyBattles = {
  date: string;
  battles: number;
  rounds: number;
};

export type KpiSummary = {
  revenueEur: number;
  costEur: number;
  /** Kartenwert Lieferungen heute (mindert Gewinn). */
  deliveryDeductionToday: number;
  shippingCostEur: number;
  shippingCostToday: number;
  profitEur: number;
  /** Verbrauchte Coins − Lieferkosten (heute). */
  profitToday: number;
  hpHitsToday: number;
  openComplaints: number;
  avgEvPerCardToday: number;
  cardsSoldToday: number;
  deliveryOrdersToday: number;
  deliveryCardsToday: number;
  battlesToday: number;
  roundsToday: number;
  packsOpenedToday: number;
  packCoinsSpentToday: number;
  /** Pack + battle coins spent today (1 coin = 1 EUR). */
  coinsSpentToday: number;
};

export type KpiPayload = {
  rangeDays: KpiRangeDays;
  timezone: string;
  summary: KpiSummary;
  pnlByDay: DailyPnl[];
  coinPackagesByDay: DailyCoinPackages[];
  hpHitsByDay: DailyCount[];
  complaintsOpenedByDay: DailyCount[];
  cardsSoldByDay: DailyCount[];
  deliveryByDay: DailyDelivery[];
  evPerCardByDay: DailyEv[];
  battlesByDay: DailyBattles[];
  packsOpenedByDay: DailyCount[];
  packCoinsSpentByDay: DailyCount[];
  coinPackagesRangeTotal: Record<string, number>;
};