'use client';

import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useTranslations } from 'next-intl';
import { fairOpenMatches } from '@/lib/fair-check';
import type { FairWeight } from '@/lib/fair-roll';

type RecentOpen = {
  id: string;
  boxId: string;
  boxName: string;
  seed: string;
  seedHash: string;
  weights: FairWeight[];
  usedAt: string | null;
  cards: Array<{ index: number; cardId: string; name: string }>;
};

export function FairnessClient() {
  const t = useTranslations('fairness');
  const { status } = useSession();
  const [opens, setOpens] = useState<RecentOpen[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [result, setResult] = useState<'match' | 'mismatch' | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (status !== 'authenticated') return;
    void fetch('/api/fairness/recent')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.opens) setOpens(data.opens);
      })
      .catch(() => {});
  }, [status]);

  const selected = opens.find((open) => open.id === selectedId) ?? null;

  const checkSelected = async () => {
    if (!selected) return;
    setChecking(true);
    setResult(null);
    try {
      const ok = await fairOpenMatches({
        seed: selected.seed,
        seedHash: selected.seedHash,
        boxId: selected.boxId,
        weights: selected.weights,
        cards: selected.cards.map((card) => ({ index: card.index, cardId: card.cardId })),
      });
      setResult(ok ? 'match' : 'mismatch');
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="space-y-8">
      <section className="rounded-2xl border border-white/10 bg-[#100d22] p-6 shadow-[0_12px_32px_rgba(0,0,0,0.24)]">
        <h2 className="text-xl font-bold text-white mb-3">{t('howTitle')}</h2>
        <ol className="list-decimal space-y-2.5 pl-5 text-sm leading-relaxed text-[#c8c8d8]">
          <li>{t('stepHash')}</li>
          <li>{t('stepDraw')}</li>
          <li>{t('stepReveal')}</li>
          <li>{t('stepCheck')}</li>
        </ol>
      </section>

      <section className="rounded-2xl border border-white/10 bg-[#100d22] p-6 shadow-[0_12px_32px_rgba(0,0,0,0.24)]">
        <h2 className="text-xl font-bold text-white mb-3">{t('recentTitle')}</h2>
        {status !== 'authenticated' ? (
          <p className="text-sm text-[#8888aa]">{t('signInToCheck')}</p>
        ) : opens.length === 0 ? (
          <p className="text-sm text-[#8888aa]">{t('noOpens')}</p>
        ) : (
          <div className="space-y-3">
            {opens.map((open) => (
              <button
                key={open.id}
                type="button"
                onClick={() => {
                  setSelectedId(open.id);
                  setResult(null);
                }}
                className={`w-full rounded-xl border px-4 py-3 text-left transition-colors ${
                  selectedId === open.id
                    ? 'border-[#ff2ea6] bg-[#ff2ea6]/10'
                    : 'border-white/10 bg-[#0a0a2e] hover:border-white/20'
                }`}
              >
                <div className="font-semibold text-white">{open.boxName}</div>
                <div className="mt-1 font-mono text-[11px] text-[#8888aa] break-all">{open.seedHash}</div>
                <div className="mt-1 text-xs text-[#8888aa]">
                  {open.cards.map((card) => card.name).join(', ')}
                </div>
              </button>
            ))}
            <button
              type="button"
              onClick={() => void checkSelected()}
              disabled={!selected || checking}
              className="rounded-xl bg-[#ff2ea6] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
            >
              {checking ? t('checking') : t('checkSelected')}
            </button>
            {result === 'match' && <p className="text-sm text-emerald-300">{t('match')}</p>}
            {result === 'mismatch' && <p className="text-sm text-red-300">{t('mismatch')}</p>}
          </div>
        )}
      </section>
    </div>
  );
}
