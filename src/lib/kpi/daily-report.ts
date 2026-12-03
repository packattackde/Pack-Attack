import type { KpiPayload } from './types';
import { COIN_PACKAGE_EUR_TIERS } from './types';

/** All per-day KPI values joined on the Berlin day key — shared by the daily table and the CSV report. */
export type KpiDailyRow = {
  date: string;
  revenueEur: number;
  coinsSpentEur: number;
  costEur: number;
  shippingCostEur: number;
  profitEur: number;
  coinPackages: Record<string, number>;
  coinPackagesTotal: number;
  hpHits: number;
  complaintsOpened: number;
  packsOpened: number;
  packCoinsSpent: number;
  cardsSold: number;
  deliveryOrders: number;
  deliveryCards: number;
  avgEvPerCard: number;
  battles: number;
  rounds: number;
};

/** Daily averages (EV) cannot be summed, so they are left out of the totals. */
export type KpiDailyTotals = Omit<KpiDailyRow, 'date' | 'avgEvPerCard'>;

const round2 = (n: number) => Math.round(n * 100) / 100;

function indexByDate<T extends { date: string }>(rows: T[]): Map<string, T> {
  return new Map(rows.map((r) => [r.date, r]));
}

/** Chronological (oldest first), one row per day in the selected range. */
export function buildKpiDailyRows(data: KpiPayload): KpiDailyRow[] {
  const packages = indexByDate(data.coinPackagesByDay);
  const hits = indexByDate(data.hpHitsByDay);
  const complaints = indexByDate(data.complaintsOpenedByDay);
  const packs = indexByDate(data.packsOpenedByDay);
  const packCoins = indexByDate(data.packCoinsSpentByDay);
  const sold = indexByDate(data.cardsSoldByDay);
  const delivery = indexByDate(data.deliveryByDay);
  const ev = indexByDate(data.evPerCardByDay);
  const battles = indexByDate(data.battlesByDay);

  return data.pnlByDay.map((pnl) => {
    const { date } = pnl;
    const coinPackages: Record<string, number> = {};
    let coinPackagesTotal = 0;
    for (const tier of COIN_PACKAGE_EUR_TIERS) {
      const count = packages.get(date)?.byPrice[String(tier)] ?? 0;
      coinPackages[String(tier)] = count;
      coinPackagesTotal += count;
    }
    return {
      date,
      revenueEur: pnl.revenueEur,
      coinsSpentEur: pnl.coinsSpentEur,
      costEur: pnl.costEur,
      shippingCostEur: pnl.shippingCostEur,
      profitEur: pnl.profitEur,
      coinPackages,
      coinPackagesTotal,
      hpHits: hits.get(date)?.count ?? 0,
      complaintsOpened: complaints.get(date)?.count ?? 0,
      packsOpened: packs.get(date)?.count ?? 0,
      packCoinsSpent: packCoins.get(date)?.count ?? 0,
      cardsSold: sold.get(date)?.count ?? 0,
      deliveryOrders: delivery.get(date)?.orders ?? 0,
      deliveryCards: delivery.get(date)?.cards ?? 0,
      avgEvPerCard: ev.get(date)?.avgEv ?? 0,
      battles: battles.get(date)?.battles ?? 0,
      rounds: battles.get(date)?.rounds ?? 0,
    };
  });
}

export function sumKpiDailyRows(rows: KpiDailyRow[]): KpiDailyTotals {
  const totals: KpiDailyTotals = {
    revenueEur: 0,
    coinsSpentEur: 0,
    costEur: 0,
    shippingCostEur: 0,
    profitEur: 0,
    coinPackages: Object.fromEntries(COIN_PACKAGE_EUR_TIERS.map((t) => [String(t), 0])),
    coinPackagesTotal: 0,
    hpHits: 0,
    complaintsOpened: 0,
    packsOpened: 0,
    packCoinsSpent: 0,
    cardsSold: 0,
    deliveryOrders: 0,
    deliveryCards: 0,
    battles: 0,
    rounds: 0,
  };
  for (const r of rows) {
    totals.revenueEur += r.revenueEur;
    totals.coinsSpentEur += r.coinsSpentEur;
    totals.costEur += r.costEur;
    totals.shippingCostEur += r.shippingCostEur;
    totals.profitEur += r.profitEur;
    for (const tier of COIN_PACKAGE_EUR_TIERS) {
      totals.coinPackages[String(tier)] += r.coinPackages[String(tier)] ?? 0;
    }
    totals.coinPackagesTotal += r.coinPackagesTotal;
    totals.hpHits += r.hpHits;
    totals.complaintsOpened += r.complaintsOpened;
    totals.packsOpened += r.packsOpened;
    totals.packCoinsSpent += r.packCoinsSpent;
    totals.cardsSold += r.cardsSold;
    totals.deliveryOrders += r.deliveryOrders;
    totals.deliveryCards += r.deliveryCards;
    totals.battles += r.battles;
    totals.rounds += r.rounds;
  }
  totals.revenueEur = round2(totals.revenueEur);
  totals.coinsSpentEur = round2(totals.coinsSpentEur);
  totals.costEur = round2(totals.costEur);
  totals.shippingCostEur = round2(totals.shippingCostEur);
  totals.profitEur = round2(totals.profitEur);
  totals.packCoinsSpent = round2(totals.packCoinsSpent);
  return totals;
}

/** YYYY-MM-DD → DD.MM.YYYY (Excel with German locale reads this as a date). */
export function formatDateDe(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}

const csvDec = (n: number) => n.toFixed(2).replace('.', ',');
const csvInt = (n: number) => String(Math.round(n));

function csvCell(value: string): string {
  return /[;"\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function csvLine(cells: string[]): string {
  return cells.map(csvCell).join(';');
}

/**
 * Report as CSV for Excel (German locale): `;` separator, decimal comma, CRLF.
 * Prepend a UTF-8 BOM when writing the file so umlauts and € render correctly.
 */
export function buildKpiReportCsv(data: KpiPayload, generatedAt: Date): string {
  const rows = buildKpiDailyRows(data);
  const totals = sumKpiDailyRows(rows);
  const tiers = COIN_PACKAGE_EUR_TIERS.map(String);
  const from = rows[0]?.date;
  const to = rows[rows.length - 1]?.date;

  const dataCells = (r: KpiDailyRow | KpiDailyTotals, avgEv: string) => [
    csvDec(r.revenueEur),
    csvDec(r.coinsSpentEur),
    csvDec(r.costEur),
    csvDec(r.shippingCostEur),
    csvDec(r.profitEur),
    ...tiers.map((t) => csvInt(r.coinPackages[t] ?? 0)),
    csvInt(r.coinPackagesTotal),
    csvInt(r.hpHits),
    csvInt(r.complaintsOpened),
    csvInt(r.packsOpened),
    csvDec(r.packCoinsSpent),
    csvInt(r.cardsSold),
    csvInt(r.deliveryOrders),
    csvInt(r.deliveryCards),
    avgEv,
    csvInt(r.battles),
    csvInt(r.rounds),
  ];

  const lines: string[][] = [
    ['Pullforge KPI-Bericht'],
    ['Zeitraum', from && to ? `${formatDateDe(from)} bis ${formatDateDe(to)} (${rows.length} Tage)` : '–'],
    ['Zeitzone', data.timezone],
    ['Erstellt', generatedAt.toLocaleString('de-DE', { timeZone: data.timezone })],
    ['Datenquelle', 'Live-Datenbank'],
    ['Offene Reklamationen (aktuell)', csvInt(data.summary.openComplaints)],
    [],
    [
      'Datum',
      'Erlöse (EUR)',
      'Coins verbraucht (EUR)',
      'Lieferabzug Karten (EUR)',
      'Lieferkosten Porto (EUR)',
      'Gewinn (EUR)',
      ...tiers.map((t) => `Coin-Pakete ${t} EUR`),
      'Coin-Pakete gesamt',
      'Homepage Hits',
      'Reklamationen eröffnet',
      'Pack-Öffnungen',
      'Coins für Packs',
      'Karten verkauft',
      'Lieferaufträge',
      'Liefer-Karten',
      'Ø EV pro Karte',
      'Battles',
      'Runden',
    ],
    ...rows.map((r) => [formatDateDe(r.date), ...dataCells(r, csvDec(r.avgEvPerCard))]),
    ['Summe', ...dataCells(totals, '')],
  ];

  return lines.map(csvLine).join('\r\n') + '\r\n';
}

export function kpiReportFilename(data: KpiPayload): string {
  const from = data.pnlByDay[0]?.date ?? 'leer';
  const to = data.pnlByDay[data.pnlByDay.length - 1]?.date ?? 'leer';
  return `pullforge-kpi-bericht_${from}_${to}.csv`;
}
