'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { LEGAL_ENTITY } from '@/lib/legal-entity';

export function WithdrawalRequestForm() {
  const t = useTranslations('legal.withdrawalForm');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [orderDate, setOrderDate] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setStatus('loading');
    setErrorMessage('');
    try {
      const res = await fetch('/api/legal/withdrawal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, orderDate, description }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setStatus('error');
        setErrorMessage(data.error ?? t('errorGeneric'));
        return;
      }
      setStatus('success');
      setName('');
      setEmail('');
      setOrderDate('');
      setDescription('');
    } catch {
      setStatus('error');
      setErrorMessage(t('errorGeneric'));
    }
  }

  if (status === 'success') {
    return (
      <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-200">
        {t('success')}
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4 rounded-xl border border-[rgba(255,255,255,0.08)] bg-[#100d22] p-5">
      <p className="text-sm text-[#8888aa]">{t('intro')}</p>
      <div>
        <label className="mb-1 block text-sm font-medium text-[#f0f0f5]" htmlFor="wd-name">
          {t('name')}
        </label>
        <input
          id="wd-name"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="w-full rounded-lg border border-[rgba(255,255,255,0.1)] bg-[#0a0a2e] px-3 py-2 text-sm text-[#f0f0f5]"
        />
      </div>
      <div>
        <label className="mb-1 block text-sm font-medium text-[#f0f0f5]" htmlFor="wd-email">
          {t('email')}
        </label>
        <input
          id="wd-email"
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="w-full rounded-lg border border-[rgba(255,255,255,0.1)] bg-[#0a0a2e] px-3 py-2 text-sm text-[#f0f0f5]"
        />
      </div>
      <div>
        <label className="mb-1 block text-sm font-medium text-[#f0f0f5]" htmlFor="wd-date">
          {t('orderDate')}
        </label>
        <input
          id="wd-date"
          type="date"
          value={orderDate}
          onChange={(e) => setOrderDate(e.target.value)}
          className="w-full rounded-lg border border-[rgba(255,255,255,0.1)] bg-[#0a0a2e] px-3 py-2 text-sm text-[#f0f0f5]"
        />
      </div>
      <div>
        <label className="mb-1 block text-sm font-medium text-[#f0f0f5]" htmlFor="wd-desc">
          {t('description')}
        </label>
        <textarea
          id="wd-desc"
          required
          rows={4}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={t('descriptionPlaceholder')}
          className="w-full rounded-lg border border-[rgba(255,255,255,0.1)] bg-[#0a0a2e] px-3 py-2 text-sm text-[#f0f0f5]"
        />
      </div>
      <p className="text-xs text-[#666680]">
        {t('privacyNote')}{' '}
        <Link href="/datenschutz" className="text-[#ff2ea6] hover:underline">
          {t('privacyLink')}
        </Link>
        .
      </p>
      {status === 'error' && (
        <p className="text-sm text-red-400" role="alert">
          {errorMessage}
        </p>
      )}
      <button
        type="submit"
        disabled={status === 'loading'}
        className="touch-target w-full rounded-xl bg-[#ff2ea6] py-3 text-sm font-semibold text-white hover:bg-[#E879F9] disabled:opacity-60"
      >
        {status === 'loading' ? t('sending') : t('submit')}
      </button>
      <p className="text-xs text-[#666680]">
        {t('altContact')}{' '}
        <a href={`mailto:${LEGAL_ENTITY.email}`} className="text-[#ff2ea6] hover:underline">
          {LEGAL_ENTITY.email}
        </a>
      </p>
    </form>
  );
}