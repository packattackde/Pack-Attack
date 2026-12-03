'use client';

import { useMemo } from 'react';
import { CalendarDays } from 'lucide-react';
import type { KpiPayload } from '@/lib/kpi/types';
import { buildKpiDailyRows, sumKpiDailyRows } from '@/lib/kpi/daily-report';

const fmtInt = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 0 });
const fmtDec = (n: number) =>
  n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtEur = (n: number) => `${fmtDec(n)} €`;

function formatDay(iso: string): string {
  return new Date(iso + 'T12:00:00').toLocaleDateString('de-DE', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

const profitColor = (n: number) =>
  n > 0 ? 'text-emerald-400' : n < 0 ? 'text-red-400' : 'text-[#8888aa]';

const COLUMNS = [
  'Erlöse',
  'Coins verbr.',
  'Lieferabzug',
  'Lieferkosten',
  'Gewinn',
  'Coin-Pakete',
  'HP Hits',
  'Rekl. eröffnet',
  'Pack-Öffnungen',
  'Coins für Packs',
  'Karten verkauft',
  'Lieferaufträge',
  'Liefer-Karten',
  'Ø EV/Karte',
  'Battles',
  'Runden',
];

const CELL = 'px-3 py-2 text-right tabular-nums whitespace-nowrap';

export default function KpiDailyOverview({ data }: { data: KpiPayload }) {
  const { rows, totals, todayKey } = useMemo(() => {
    const chronological = buildKpiDailyRows(data);
    return {
      // Newest day first; the last key in the range is today (Europe/Berlin).
      rows: [...chronological].reverse(),
      totals: sumKpiDailyRows(chronological),
      todayKey: chronological[chronological.length - 1]?.date,
    };
  }, [data]);

  return (
    <div className="rounded-xl border border-white/[0.06] bg-[#1e1e55] p-5 mb-8">
      <h3 className="text-sm font-semibold text-white mb-4 flex items-center gap-2">
        <CalendarDays className="w-4 h-4 text-[#E879F9]" />
        Tagesübersicht
        <span className="text-[10px] font-normal text-[#8888aa]">
          {rows.length} Tage · neueste zuerst
        </span>
      </h3>
      {rows.length === 0 ? (
        <p className="text-xs text-gray-600 py-8 text-center">Keine Daten im Zeitraum.</p>
      ) : (
        <div className="overflow-auto max-h-[26rem] rounded-lg border border-white/[0.06]">
          <table className="w-full text-xs text-[#d6d6ea] border-separate border-spacing-0">
            <thead>
              <tr>
                <th className="sticky top-0 left-0 z-20 bg-[#16163f] px-3 py-2 text-left font-semibold text-white whitespace-nowrap">
                  Datum
                </th>
                {COLUMNS.map((c) => (
                  <th
                    key={c}
                    className="sticky top-0 z-10 bg-[#16163f] px-3 py-2 text-right font-semibold text-white whitespace-nowrap"
                  >
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const isToday = r.date === todayKey;
                const rowBg = isToday ? 'bg-[#2a2a6e]' : 'bg-[#1e1e55]';
                return (
                  <tr key={r.date} className="hover:brightness-125">
                    <td
                      className={`sticky left-0 z-[5] ${rowBg} px-3 py-2 text-left whitespace-nowrap border-t border-white/[0.06]`}
                    >
                      {formatDay(r.date)}
                      {isToday && (
                        <span className="ml-2 rounded bg-[#ff2ea6]/20 px-1.5 py-0.5 text-[10px] text-[#ff8fd0]">
                          Heute
                        </span>
                      )}
                    </td>
                    {[
                      fmtEur(r.revenueEur),
                      fmtEur(r.coinsSpentEur),
                      fmtEur(r.costEur),
                      fmtEur(r.shippingCostEur),
                      fmtEur(r.profitEur),
                      fmtInt(r.coinPackagesTotal),
                      fmtInt(r.hpHits),
                      fmtInt(r.complaintsOpened),
                      fmtInt(r.packsOpened),
                      fmtDec(r.packCoinsSpent),
                      fmtInt(r.cardsSold),
                      fmtInt(r.deliveryOrders),
                      fmtInt(r.deliveryCards),
                      fmtDec(r.avgEvPerCard),
                      fmtInt(r.battles),
                      fmtInt(r.rounds),
                    ].map((value, i) => (
                      <td
                        key={COLUMNS[i]}
                        className={`${CELL} ${rowBg} border-t border-white/[0.06] ${
                          i === 4 ? profitColor(r.profitEur) : ''
                        }`}
                      >
                        {value}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="font-semibold text-white">
                <td className="sticky bottom-0 left-0 z-20 bg-[#16163f] px-3 py-2 text-left border-t border-white/20">
                  Summe
                </td>
                {[
                  fmtEur(totals.revenueEur),
                  fmtEur(totals.coinsSpentEur),
                  fmtEur(totals.costEur),
                  fmtEur(totals.shippingCostEur),
                  fmtEur(totals.profitEur),
                  fmtInt(totals.coinPackagesTotal),
                  fmtInt(totals.hpHits),
                  fmtInt(totals.complaintsOpened),
                  fmtInt(totals.packsOpened),
                  fmtDec(totals.packCoinsSpent),
                  fmtInt(totals.cardsSold),
                  fmtInt(totals.deliveryOrders),
                  fmtInt(totals.deliveryCards),
                  '–',
                  fmtInt(totals.battles),
                  fmtInt(totals.rounds),
                ].map((value, i) => (
                  <td
                    key={COLUMNS[i]}
                    className={`${CELL} sticky bottom-0 z-10 bg-[#16163f] border-t border-white/20 ${
                      i === 4 ? profitColor(totals.profitEur) : ''
                    }`}
                  >
                    {value}
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}
