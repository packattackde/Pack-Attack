'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Ticket } from 'lucide-react';
import { useToast } from '@/components/ui/use-toast';
import { emitCoinBalanceUpdate } from '@/lib/coin-events';

export function RedeemCodeCard({ onBalance }: { onBalance: (coins: number) => void }) {
  const t = useTranslations('coins');
  const { addToast } = useToast();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [redeemed, setRedeemed] = useState<{ code: string; name: string; bonusCoins: number } | null>(null);

  useEffect(() => {
    void fetch('/api/influencer-code', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.redeemed) setRedeemed(data.redeemed);
      })
      .catch(() => undefined);
  }, []);

  const redeem = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/influencer-code/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        addToast({ title: t('codeFailed'), description: data.error || t('codeFailed'), variant: 'destructive' });
        return;
      }
      setRedeemed({ code: data.code, name: data.name, bonusCoins: data.bonusCoins });
      if (typeof data.coins === 'number') {
        onBalance(data.coins);
        emitCoinBalanceUpdate({ balance: data.coins });
      }
      addToast({
        title: t('codeRedeemed'),
        description:
          data.bonusCoins > 0
            ? t('codeRedeemedBonus', { code: data.code, coins: data.bonusCoins })
            : t('codeRedeemedDesc', { code: data.code }),
      });
    } catch {
      addToast({ title: t('codeFailed'), description: t('codeFailed'), variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto mb-10 max-w-lg rounded-3xl border border-white/10 bg-[#1e1e55] p-5 shadow-lg">
      <div className="mb-3 flex items-center gap-2 text-white">
        <Ticket className="h-5 w-5 text-amber-400" />
        <p className="font-semibold">{t('codeTitle')}</p>
      </div>
      {redeemed ? (
        <p className="text-sm text-[#c8c8e0]">
          {t('codeActive', { code: redeemed.code, name: redeemed.name })}
        </p>
      ) : (
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder={t('codePlaceholder')}
            className="min-w-0 flex-1 rounded-xl border border-white/10 bg-[#12123a] px-3 py-2 text-sm text-white"
          />
          <button
            type="button"
            disabled={busy || !code.trim()}
            onClick={() => void redeem()}
            className="rounded-xl bg-amber-500 px-4 py-2 text-sm font-semibold text-black disabled:opacity-50"
          >
            {busy ? t('codeSaving') : t('codeRedeem')}
          </button>
        </div>
      )}
      <p className="mt-2 text-xs text-[#8888aa]">{t('codeHint')}</p>
    </div>
  );
}
