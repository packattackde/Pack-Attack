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
    <div className="mt-4 w-full max-w-md text-left">
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-gray-500">{t('fairSeedTitle')}</p>
      <div className="mt-1 flex max-h-16 flex-col gap-1 overflow-y-auto">
        {proofs.map((proof) => (
          <div key={proof.seed} className="flex items-center gap-2">
            <p className="min-w-0 flex-1 truncate font-mono text-[10px] leading-tight text-[#9a9ab8]" title={`${proof.seed}\n${t('fairSeedLock')}: ${proof.seedHash}`}>
              {proof.seed}
            </p>
            <button
              type="button"
              className="shrink-0 text-[10px] font-semibold text-[#c8c8dc]"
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
              className="shrink-0 text-[10px] font-semibold text-[#c8c8dc]"
              onClick={() => {
                void fairProofMatches(proof).then((ok) => {
                  setChecks((current) => ({ ...current, [proof.seed]: ok ? 'match' : 'mismatch' }));
                });
              }}
            >
              {t('fairSeedCheck')}
            </button>
            {checks[proof.seed] === 'match' && (
              <span className="shrink-0 text-[10px] text-emerald-300">{t('fairSeedMatch')}</span>
            )}
            {checks[proof.seed] === 'mismatch' && (
              <span className="shrink-0 text-[10px] text-red-300">{t('fairSeedMismatch')}</span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
