'use client';

import { useCallback, useEffect, useState } from 'react';
import { useToast } from '@/components/ui/use-toast';
import {
  Download,
  Mail,
  RefreshCw,
  RotateCcw,
  Link2,
  FileText,
  Loader2,
} from 'lucide-react';

type InvoiceRow = {
  id: string;
  invoiceNumber: string;
  type: string;
  status: string;
  customerEmail: string;
  customerName: string | null;
  grossAmount: number;
  refundedAmount: number;
  paymentProvider: string;
  lastEmailSentAt: string | null;
  lastEmailStatus: string | null;
  withdrawalLinked: boolean;
  issuedAt: string;
  lineDescription: string;
  netAmount: number;
  vatAmount: number;
  coinsGranted: number | null;
  providerReference: string | null;
  events?: {
    id: string;
    kind: string;
    message: string;
    createdAt: string;
  }[];
};

type Stats = {
  monthRevenue: number;
  monthInvoiceCount: number;
  totalRefunded: number;
  refundCount: number;
  emailFailed: number;
  withdrawalLinked: number;
  totalInvoices: number;
};

const statusClass: Record<string, string> = {
  PAID: 'bg-emerald-500/15 text-emerald-400',
  REFUNDED: 'bg-red-500/15 text-red-400',
  PARTIALLY_REFUNDED: 'bg-amber-500/15 text-amber-400',
  WITHDRAWAL_PENDING: 'bg-blue-500/15 text-blue-400',
};

export function BillingClient() {
  const { addToast } = useToast();
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [selected, setSelected] = useState<InvoiceRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');

  const loadList = useCallback(async () => {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (statusFilter) params.set('status', statusFilter);
    if (typeFilter) params.set('type', typeFilter);
    const res = await fetch(`/api/admin/invoices?${params}`);
    if (!res.ok) throw new Error('list failed');
    const data = await res.json();
    setInvoices(data.invoices);
  }, [q, statusFilter, typeFilter]);

  const loadStats = useCallback(async () => {
    const res = await fetch('/api/admin/invoices/stats');
    if (!res.ok) return;
    setStats(await res.json());
  }, []);

  const loadDetail = async (id: string) => {
    const res = await fetch(`/api/admin/invoices/${id}`);
    if (!res.ok) return;
    const data = await res.json();
    setSelected(data.invoice);
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        await Promise.all([loadList(), loadStats()]);
      } catch {
        if (!cancelled) addToast({ title: 'Laden fehlgeschlagen', variant: 'destructive' });
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadList, loadStats, addToast]);

  const runAction = async (fn: () => Promise<void>) => {
    setActionLoading(true);
    try {
      await fn();
      await Promise.all([loadList(), loadStats()]);
      if (selected) await loadDetail(selected.id);
    } catch (e) {
      addToast({
        title: 'Aktion fehlgeschlagen',
        description: e instanceof Error ? e.message : undefined,
        variant: 'destructive',
      });
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      {stats && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Stat label="Umsatz (Monat)" value={`${stats.monthRevenue.toFixed(2)} €`} hint={`${stats.monthInvoiceCount} Rechnungen`} />
          <Stat label="Erstattet gesamt" value={`${stats.totalRefunded.toFixed(2)} €`} hint={`${stats.refundCount} Vorgänge`} />
          <Stat label="E-Mail Fehler" value={String(stats.emailFailed)} hint="letzter Versand" />
          <Stat label="Widerruf verknüpft" value={String(stats.withdrawalLinked)} hint={`${stats.totalInvoices} gesamt`} />
        </div>
      )}

      <div className="flex flex-wrap gap-2 items-center p-4 rounded-xl border border-[rgba(255,46,166,0.18)] bg-[rgba(10,10,46,0.75)]">
        <input
          className="flex-1 min-w-[200px] bg-[#100d22] border border-white/10 rounded-lg px-3 py-2 text-sm text-white"
          placeholder="Suche Nr., E-Mail…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select
          className="bg-[#100d22] border border-white/10 rounded-lg px-3 py-2 text-sm text-white"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="">Alle Status</option>
          <option value="PAID">Bezahlt</option>
          <option value="PARTIALLY_REFUNDED">Teilerstattung</option>
          <option value="REFUNDED">Erstattet</option>
          <option value="WITHDRAWAL_PENDING">Widerruf</option>
        </select>
        <select
          className="bg-[#100d22] border border-white/10 rounded-lg px-3 py-2 text-sm text-white"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
        >
          <option value="">Alle Typen</option>
          <option value="COIN_PURCHASE">Coin-Kauf</option>
          <option value="SHIPPING_EUR">Versand EUR</option>
          <option value="CREDIT_NOTE">Gutschrift</option>
        </select>
        <button
          type="button"
          className="px-3 py-2 rounded-lg text-sm font-semibold bg-gradient-to-r from-[#ff2ea6] to-[#8b5cf6] text-white"
          onClick={() => runAction(loadList)}
        >
          Filtern
        </button>
        <a
          href="/api/admin/invoices/export"
          className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-sm border border-white/15 text-[#c8c8d8]"
        >
          <Download className="w-4 h-4" /> CSV
        </a>
        <button
          type="button"
          className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-sm border border-white/15 text-[#c8c8d8]"
          disabled={actionLoading}
          onClick={() =>
            runAction(async () => {
              const res = await fetch('/api/admin/invoices/backfill', { method: 'POST', body: '{}' });
              const data = await res.json();
              addToast({ title: `Backfill: ${data.created} neu erstellt` });
            })
          }
        >
          <RefreshCw className="w-4 h-4" /> Backfill
        </button>
      </div>

      <div className="grid lg:grid-cols-[1fr_380px] gap-4 items-start">
        <div className="rounded-2xl border border-white/10 bg-[rgba(10,10,46,0.82)] overflow-hidden">
          {loading ? (
            <div className="p-8 flex justify-center text-[#8888aa]">
              <Loader2 className="w-6 h-6 animate-spin" />
            </div>
          ) : (
            <table className="w-full text-xs">
              <thead className="bg-white/[0.04] text-[#8888aa] uppercase text-[10px]">
                <tr>
                  <th className="text-left p-3">Nr.</th>
                  <th className="text-left p-3">Kunde</th>
                  <th className="text-left p-3">Betrag</th>
                  <th className="text-left p-3">Status</th>
                  <th className="text-left p-3">E-Mail</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((inv) => (
                  <tr
                    key={inv.id}
                    className={`border-t border-white/5 cursor-pointer hover:bg-white/[0.02] ${selected?.id === inv.id ? 'bg-[rgba(255,46,166,0.08)]' : ''}`}
                    onClick={() => loadDetail(inv.id)}
                  >
                    <td className="p-3 font-mono text-[#e8e8f0]">{inv.invoiceNumber}</td>
                    <td className="p-3 text-[#c8c8d8]">{inv.customerEmail}</td>
                    <td className="p-3 text-white">{inv.grossAmount.toFixed(2)} €</td>
                    <td className="p-3">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${statusClass[inv.status] ?? 'bg-white/10 text-white'}`}>
                        {inv.status}
                      </span>
                    </td>
                    <td className={`p-3 ${inv.lastEmailStatus === 'FAILED' ? 'text-red-400' : 'text-emerald-400'}`}>
                      {inv.lastEmailStatus ?? '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="rounded-2xl border border-[rgba(255,46,166,0.25)] bg-[rgba(10,10,46,0.9)] p-5 shadow-[0_0_40px_rgba(255,46,166,0.12)] min-h-[320px]">
          {!selected ? (
            <p className="text-[#8888aa] text-sm">Rechnung in der Liste auswählen.</p>
          ) : (
            <>
              <h2 className="text-white font-bold text-lg flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#ff2ea6]" />
                {selected.invoiceNumber}
              </h2>
              <p className="text-[11px] text-[#8888aa] mb-4">{selected.lineDescription}</p>
              <DetailLines selected={selected} />
              <ul className="mt-4 space-y-1 text-[11px] text-[#c8c8d8] max-h-28 overflow-y-auto">
                {selected.events?.map((e) => (
                  <li key={e.id} className="border-l-2 border-[#ff2ea6] pl-2">
                    {new Date(e.createdAt).toLocaleString('de-DE')} — {e.message}
                  </li>
                ))}
              </ul>
              <DetailActions
                selected={selected}
                actionLoading={actionLoading}
                runAction={runAction}
                addToast={addToast}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="bg-[rgba(16,13,34,0.9)] border border-white/10 rounded-xl p-4">
      <div className="text-[11px] text-[#666688] uppercase tracking-wide">{label}</div>
      <div className="text-2xl font-extrabold text-white mt-1">{value}</div>
      <div className="text-[11px] text-[#8888aa] mt-1">{hint}</div>
    </div>
  );
}

function DetailLines({ selected }: { selected: InvoiceRow }) {
  return (
    <div className="space-y-1 text-xs">
      <Line k="Brutto" v={`${selected.grossAmount.toFixed(2)} €`} />
      <Line k="Netto / USt" v={`${selected.netAmount.toFixed(2)} / ${selected.vatAmount.toFixed(2)} €`} />
      <Line k="Erstattet" v={`${selected.refundedAmount.toFixed(2)} €`} />
      <Line k="Zahlung" v={`${selected.paymentProvider} ${selected.providerReference ?? ''}`} />
    </div>
  );
}

function Line({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between border-b border-white/5 py-1.5">
      <span className="text-[#8888aa]">{k}</span>
      <span className="text-white text-right break-all max-w-[200px]">{v}</span>
    </div>
  );
}

function DetailActions({
  selected,
  actionLoading,
  runAction,
  addToast,
}: {
  selected: InvoiceRow;
  actionLoading: boolean;
  runAction: (fn: () => Promise<void>) => Promise<void>;
  addToast: ReturnType<typeof useToast>['addToast'];
}) {
  return (
    <div className="grid grid-cols-2 gap-2 mt-5">
      <button
        type="button"
        disabled={actionLoading}
        className="flex items-center justify-center gap-1 py-2 rounded-lg text-xs font-semibold border border-white/15 text-[#c8c8d8]"
        onClick={() =>
          runAction(async () => {
            const res = await fetch(`/api/admin/invoices/${selected.id}/resend`, { method: 'POST' });
            const data = await res.json();
            if (!data.success) throw new Error(data.error);
            addToast({ title: 'E-Mail erneut gesendet' });
          })
        }
      >
        <Mail className="w-3 h-3" /> Erneut senden
      </button>
      <button
        type="button"
        disabled={actionLoading || selected.status === 'REFUNDED'}
        className="flex items-center justify-center gap-1 py-2 rounded-lg text-xs font-semibold border border-white/15 text-[#c8c8d8]"
        onClick={() =>
          runAction(async () => {
            const reason = window.prompt('Grund (optional)') ?? undefined;
            const res = await fetch(`/api/admin/invoices/${selected.id}/refund`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ full: true, reason }),
            });
            const data = await res.json();
            if (!data.success) throw new Error(data.error);
            addToast({ title: 'Vollständige Erstattung ausgelöst' });
          })
        }
      >
        <RotateCcw className="w-3 h-3" /> Voll-Erstattung
      </button>
      <button
        type="button"
        disabled={actionLoading}
        className="flex items-center justify-center gap-1 py-2 rounded-lg text-xs font-semibold border border-white/15 text-[#c8c8d8] col-span-2"
        onClick={() =>
          runAction(async () => {
            const note = window.prompt('Widerruf / Notiz');
            if (!note) return;
            const res = await fetch(`/api/admin/invoices/${selected.id}/withdrawal`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ note }),
            });
            if (!res.ok) throw new Error('failed');
            addToast({ title: 'Widerruf verknüpft' });
          })
        }
      >
        <Link2 className="w-3 h-3" /> Widerruf verknüpfen
      </button>
    </div>
  );
}