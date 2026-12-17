'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { fairProofMatches, type FairProof } from '@/lib/fair-check';

export function FairSeedPanel({ proofs }: { proofs: FairProof[] }) {
  const t = useTranslations('open');
  const [copied, setCopied] = useState<string | null>(null);
  const [checks, setChecks] = useState<Record<string, 'match' | 'mismatch'>>({});

  if (proofs.length === 0) return null;

  return (
    <div className="w-full max-w-2xl mb-6 rounded-2xl border border-white/10 bg-white/[0.04] p-4 text-left">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-gray-400">{t('fairSeedTitle')}</p>
      <p className="mt-2 text-sm text-[#c8c8dc]">{t('fairSeedBody')}</p>
      <div className="mt-3 flex flex-col gap-4">
        {proofs.map((proof) => (
          <div key={proof.seed} className="flex flex-col gap-2">
            <p className="break-all font-mono text-sm text-[#f0f0f5]">{proof.seed}</p>
            <p className="break-all font-mono text-xs text-[#8888aa]">
              {t('fairSeedLock')}: {proof.seedHash}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="rounded-lg border border-white/15 px-3 py-1.5 text-xs font-semibold text-[#f0f0f5]"
                onClick={() => {
                  void navigator.clipboard.writeText(proof.seed).then(() => {
                    setCopied(proof.seed);
                  });
                }}
              >
                {copied === proof.seed ? t('fairSeedCopied') : t('fairSeedCopy')}
              </button>
              <button
                type="button"
                className="rounded-lg border border-white/15 px-3 py-1.5 text-xs font-semibold text-[#f0f0f5]"
                onClick={() => {
                  void fairProofMatches(proof).then((ok) => {
                    setChecks((current) => ({ ...current, [proof.seed]: ok ? 'match' : 'mismatch' }));
                  });
                }}
              >
                {t('fairSeedCheck')}
              </button>
              {checks[proof.seed] === 'match' && (
                <span className="self-center text-xs text-emerald-300">{t('fairSeedMatch')}</span>
              )}
              {checks[proof.seed] === 'mismatch' && (
                <span className="self-center text-xs text-red-300">{t('fairSeedMismatch')}</span>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
