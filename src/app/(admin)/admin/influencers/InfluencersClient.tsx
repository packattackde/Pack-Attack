'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import type { InfluencerStats } from '@/lib/influencer-stats';

const euro = (value: number) =>
  value.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });

export function InfluencersClient({ initial }: { initial: InfluencerStats[] }) {
  const [rows, setRows] = useState(initial);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: '', code: '', payoutRate: '10', bonusCoins: '0', notes: '' });

  const reload = async () => {
    const res = await fetch('/api/admin/influencers', { cache: 'no-store' });
    const data = await res.json();
    if (res.ok) setRows(data.influencers);
  };

  const create = async () => {
    setSaving(true);
    setError('');
    try {
      const res = await fetch('/api/admin/influencers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Could not create the code');
        return;
      }
      setForm({ name: '', code: '', payoutRate: '10', bonusCoins: '0', notes: '' });
      await reload();
    } finally {
      setSaving(false);
    }
  };

  const patch = async (id: string, body: Record<string, unknown>) => {
    const res = await fetch(`/api/admin/influencers/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (res.ok) await reload();
  };

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin" className="mb-3 inline-flex items-center gap-2 text-sm text-[#8888aa] hover:text-white">
          <ArrowLeft className="h-4 w-4" />
          Admin
        </Link>
        <h1 className="text-3xl font-bold text-white">Influencer codes</h1>
        <p className="mt-1 text-[#8888aa]">
          Give a code to an influencer. Users redeem it on the coin page. Umsatz is coin purchases after the redeem, minus refunds. Payout is Umsatz times the payout rate.
        </p>
      </div>

      <div className="rounded-2xl border border-white/10 bg-[#100d22] p-4">
        <h2 className="mb-3 font-semibold text-white">New code</h2>
        <div className="grid gap-3 md:grid-cols-2">
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Influencer name" className="rounded-lg border border-white/10 bg-[#12123a] px-3 py-2 text-sm text-white" />
          <input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="Code, e.g. GOLDGUY" className="rounded-lg border border-white/10 bg-[#12123a] px-3 py-2 text-sm text-white" />
          <input value={form.payoutRate} onChange={(e) => setForm({ ...form, payoutRate: e.target.value })} placeholder="Payout rate %" className="rounded-lg border border-white/10 bg-[#12123a] px-3 py-2 text-sm text-white" />
          <input value={form.bonusCoins} onChange={(e) => setForm({ ...form, bonusCoins: e.target.value })} placeholder="Bonus coins on redeem" className="rounded-lg border border-white/10 bg-[#12123a] px-3 py-2 text-sm text-white" />
          <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Notes" className="rounded-lg border border-white/10 bg-[#12123a] px-3 py-2 text-sm text-white md:col-span-2" />
        </div>
        {error && <p className="mt-2 text-sm text-red-400">{error}</p>}
        <button type="button" disabled={saving} onClick={() => void create()} className="mt-3 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-black disabled:opacity-50">
          Create code
        </button>
      </div>

      <div className="space-y-3">
        {rows.length === 0 && <p className="text-sm text-[#8888aa]">No influencer codes yet.</p>}
        {rows.map((row) => (
          <div key={row.id} className="rounded-2xl border border-white/10 bg-[#1e1e55] p-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <p className="text-lg font-semibold text-white">{row.name}</p>
                <p className="text-sm text-amber-300">{row.code}</p>
                <p className="mt-1 text-xs text-[#8888aa]">{row.active ? 'Active' : 'Off'} · {row.redemptions} redemptions</p>
              </div>
              <div className="grid grid-cols-3 gap-4 text-right">
                <div>
                  <p className="text-xs text-[#8888aa]">Payout rate</p>
                  <p className="font-semibold text-white">{row.payoutRate}%</p>
                </div>
                <div>
                  <p className="text-xs text-[#8888aa]">Umsatz</p>
                  <p className="font-semibold text-white">{euro(row.umsatz)}</p>
                </div>
                <div>
                  <p className="text-xs text-[#8888aa]">Payout</p>
                  <p className="font-semibold text-white">{euro(row.payout)}</p>
                </div>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={() => setOpenId(openId === row.id ? null : row.id)} className="rounded-lg border border-white/15 px-3 py-1.5 text-sm text-white">
                {openId === row.id ? 'Hide users' : 'Show users'}
              </button>
              <button type="button" onClick={() => void patch(row.id, { active: !row.active })} className="rounded-lg border border-white/15 px-3 py-1.5 text-sm text-white">
                {row.active ? 'Turn off' : 'Turn on'}
              </button>
            </div>
            {openId === row.id && (
              <div className="mt-3 space-y-2">
                {row.users.length === 0 && <p className="text-sm text-[#8888aa]">Nobody has redeemed this code yet.</p>}
                {row.users.map((user) => (
                  <div key={user.userId} className="flex items-center justify-between rounded-lg bg-[#100d22] px-3 py-2 text-sm">
                    <span className="text-white">{user.name || user.email}</span>
                    <span className="text-[#c8c8e0]">{euro(user.umsatz)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
