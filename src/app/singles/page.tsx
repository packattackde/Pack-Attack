import { prisma } from '@/lib/prisma';
import { Package } from 'lucide-react';
import BoxesClient from '../boxes/BoxesClient';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

export const revalidate = 60;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('singles');
  return { title: t('metaTitle'), description: t('metaDesc') };
}

async function getSingles() {
  try {
    return await prisma.box.findMany({
      where: { isActive: true, cardsPerPack: 1 },
      orderBy: [{ featured: 'desc' }, { popularity: 'desc' }, { createdAt: 'desc' }],
      include: {
        _count: { select: { cards: true } },
        cards: {
          orderBy: { coinValue: 'desc' },
          take: 1,
          select: {
            id: true,
            name: true,
            imageUrlGatherer: true,
            imageUrlScryfall: true,
            coinValue: true,
          },
        },
        createdByShop: { select: { id: true, name: true } },
      },
    });
  } catch {
    return [];
  }
}

export default async function SinglesPage() {
  const t = await getTranslations('singles');
  const rawBoxes = await getSingles();
  const boxes = rawBoxes.map((box) => ({
    id: box.id,
    name: box.name,
    imageUrl: box.imageUrl,
    price: Number(box.price),
    cardsPerPack: box.cardsPerPack,
    featured: box.featured,
    createdAt: box.createdAt.toISOString(),
    games: box.games,
    totalCards: box._count.cards,
    topCard: box.cards[0]
      ? {
          id: box.cards[0].id,
          name: box.cards[0].name,
          imageUrlGatherer: box.cards[0].imageUrlGatherer,
          imageUrlScryfall: box.cards[0].imageUrlScryfall,
          coinValue: Number(box.cards[0].coinValue),
        }
      : null,
    createdByShop: box.createdByShop,
  }));
  const availableGames = [...new Set(boxes.flatMap((box) => box.games || []))].sort();

  return (
    <div className="min-h-screen font-display">
      <div className="fixed inset-0 bg-grid opacity-30" />
      <div className="fixed inset-0 radial-gradient" />
      <div className="relative container py-14 sm:py-16">
        <div className="mb-12">
          <div className="inline-flex items-center gap-2.5 px-4 py-2 mb-5 rounded-full bg-[#100d22] border border-[rgba(255,255,255,0.12)] text-sm shadow-md">
            <div className="flex items-center justify-center w-5 h-5 rounded-full bg-[rgba(255,46,166,0.15)]">
              <Package className="w-3 h-3 text-[#ff2ea6]" />
            </div>
            <span className="text-[#f0f0f5] font-medium">{t('badge')}</span>
          </div>
          <h1 className="text-4xl md:text-5xl font-extrabold tracking-tight text-white mb-3">{t('title')}</h1>
          <p className="text-[#8888aa] text-lg">{t('subtitle')}</p>
        </div>
        {boxes.length === 0 ? (
          <p className="text-[#8888aa]">{t('empty')}</p>
        ) : (
          <BoxesClient boxes={boxes} availableGames={availableGames} />
        )}
      </div>
    </div>
  );
}
