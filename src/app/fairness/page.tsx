import { getTranslations } from 'next-intl/server';
import { FairnessClient } from './FairnessClient';

export async function generateMetadata() {
  const t = await getTranslations('fairness');
  return { title: t('metaTitle'), description: t('metaDesc') };
}

export default async function FairnessPage() {
  const t = await getTranslations('fairness');
  return (
    <div className="min-h-screen font-display">
      <div className="fixed inset-0 bg-grid opacity-30" />
      <div className="fixed inset-0 radial-gradient" />
      <div className="relative container py-14 sm:py-16 max-w-3xl">
        <h1 className="text-4xl font-extrabold tracking-tight text-white mb-3">{t('title')}</h1>
        <p className="text-[#9a94b8] text-lg mb-8">{t('subtitle')}</p>
        <FairnessClient />
      </div>
    </div>
  );
}
