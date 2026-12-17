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
    <div className="fixed bottom-3 left-1/2 z-[60] flex h-7 w-[min(100%-1.5rem,36rem)] -translate-x-1/2 items-center gap-3 overflow-x-auto rounded-full border border-white/10 bg-black/80 px-3">
      {proofs.map((proof) => (
        <div key={proof.seed} className="flex h-7 max-w-full shrink-0 items-center gap-2">
          <span className="shrink-0 text-[10px] uppercase tracking-wider text-gray-500">{t('fairSeedTitle')}</span>
          <span className="max-w-[9rem] truncate font-mono text-[10px] text-[#9a9ab8]" title={`${proof.seed}\n${t('fairSeedLock')}: ${proof.seedHash}`}>
            {proof.seed}
          </span>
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
  );
}
