import type { Metadata } from 'next';
import Image from 'next/image';
import { getTranslations } from 'next-intl/server';

type FaqSection = {
  id: string;
  question: string;
  paragraphs: string[];
  image: string;
  alt: string;
  caption: string;
};

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('faq');
  return {
    title: t('metaTitle'),
    description: t('metaDescription'),
    alternates: { canonical: '/faq' },
  };
}

export default async function FaqPage() {
  const t = await getTranslations('faq');
  const sections = t.raw('sections') as FaqSection[];

  return (
    <div className="relative min-h-screen font-display">
      <div className="pointer-events-none fixed inset-0 bg-grid opacity-20" />
      <div className="pointer-events-none fixed inset-0 radial-gradient" />

      <div className="relative container max-w-4xl py-10 sm:py-14">
        <p className="mb-3 font-orbitron text-xs font-bold uppercase tracking-[3px] text-[#23e6ff]">
          {t('kicker')}
        </p>
        <h1 className="font-orbitron text-3xl font-black tracking-wide text-[#eeecf7] sm:text-4xl">
          {t('title')}
        </h1>
        <p className="mt-4 max-w-2xl text-base leading-relaxed text-[#c8c8d8]">{t('intro')}</p>

        <nav aria-label={t('tocLabel')} className="mt-8 border border-[#23e6ff]/30 bg-[#070512]/80 p-4">
          <ol className="grid gap-2 sm:grid-cols-2">
            {sections.map((section, index) => (
              <li key={section.id}>
                <a href={`#${section.id}`} className="text-sm text-[#c8c8d8] hover:text-[#ff2ea6]">
                  {index + 1}. {section.question}
                </a>
              </li>
            ))}
          </ol>
        </nav>

        <div className="mt-10 space-y-8">
          {sections.map((section) => (
            <section
              key={section.id}
              id={section.id}
              className="scroll-mt-24 border border-[#23e6ff]/25 bg-[#070512]/88 p-5 shadow-[inset_0_0_0_1px_rgba(255,46,166,0.18)] sm:p-7"
            >
              <h2 className="font-orbitron text-xl font-bold text-[#eeecf7]">{section.question}</h2>
              <div className="mt-4 space-y-3">
                {section.paragraphs.map((paragraph) => (
                  <p key={paragraph} className="text-sm leading-relaxed text-[#c8c8d8] sm:text-base">
                    {paragraph}
                  </p>
                ))}
              </div>
              <figure className="mt-5 overflow-hidden border border-[#ff2ea6]/30 bg-[#05040c]">
                <Image
                  src={section.image}
                  alt={section.alt}
                  width={1280}
                  height={800}
                  className="h-auto w-full"
                />
                <figcaption className="border-t border-white/10 px-3 py-2 text-xs text-[#8888aa]">
                  {section.caption}
                </figcaption>
              </figure>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
