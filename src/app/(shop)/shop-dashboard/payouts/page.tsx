import { redirect } from 'next/navigation';
import { getCurrentSession } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import Link from 'next/link';
import { ArrowLeft, Store, Wallet } from 'lucide-react';
import { PayoutsClient } from './PayoutsClient';
import { COIN_EUR_RATE, coinEuroRateLabel, coinsToEur } from '@/lib/kpi/coin-eur';

export default async function ShopPayoutsPage({
  searchParams,
}: {
  searchParams: Promise<{ shopId?: string }>;
}) {
  const { shopId: queryShopId } = await searchParams;
  const session = await getCurrentSession();
  if (!session?.user?.email) redirect('/login');

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    include: { shop: true },
  });

  if (!user || (user.role !== 'ADMIN' && user.role !== 'SHOP_OWNER')) {
    redirect('/dashboard');
  }

  const isAdmin = user.role === 'ADMIN';

  let targetShop: { id: string; name: string } | null = null;
  if (isAdmin && queryShopId) {
    targetShop = await prisma.shop.findUnique({ where: { id: queryShopId }, select: { id: true, name: true } });
  }

  const shop = targetShop || user.shop;
  if (!shop) redirect('/shop-dashboard');

  const [payouts, shopData, eligibleOrders] = await Promise.all([
    prisma.shopPayout.findMany({
      where: { shopId: shop.id },
      orderBy: { createdAt: 'desc' },
      include: {
        items: {
          select: {
            id: true,
            orderNumber: true,
            cardName: true,
            cardImage: true,
            cardValue: true,
            cardRarity: true,
            status: true,
            createdAt: true,
            user: { select: { id: true, name: true, email: true } },
          },
        },
      },
    }),
    prisma.shop.findUnique({
      where: { id: shop.id },
      select: { coinBalance: true },
    }),
    prisma.shopBoxOrder.findMany({
      where: { shopId: shop.id, status: 'DELIVERED' },
      select: { cardValue: true },
    }),
  ]);

  const eligibleCount = eligibleOrders.length;
  const eligibleTotal = eligibleOrders.reduce((sum, o) => sum + Number(o.cardValue), 0);
  const eligibleEuro = coinsToEur(eligibleTotal);

  const serializedPayouts = payouts.map(p => ({
    ...p,
    coinAmount: Number(p.coinAmount),
    euroAmount: Number(p.euroAmount),
    processedAt: p.processedAt?.toISOString() || null,
    resubmittedAt: p.resubmittedAt?.toISOString() || null,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
    items: p.items.map(item => ({
      ...item,
      cardValue: Number(item.cardValue),
      createdAt: item.createdAt.toISOString(),
    })),
  }));

  const backHref = isAdmin && queryShopId ? `/shop-dashboard?shopId=${queryShopId}` : '/shop-dashboard';

  return (
    <div className="min-h-screen font-display">
      <div className="fixed inset-0 bg-grid opacity-30" />
      <div className="fixed inset-0 radial-gradient" />
      <div className="fixed bottom-20 left-20 w-80 h-80 bg-[#ff2ea6]/10 rounded-full blur-3xl animate-float" />

      <div className="relative container py-8 md:py-12">
        <div className="mb-8">
          <Link
            href={backHref}
            className="inline-flex items-center gap-2 text-[#8888aa] hover:text-white transition-colors mb-4"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Dashboard
          </Link>

          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#100d22] border border-[rgba(255,255,255,0.12)] shadow-md text-sm mb-3">
            <Store className="w-4 h-4 text-[#E879F9]" />
            <span className="text-[#f0f0f5]">{isAdmin && targetShop ? `Admin → ${shop.name}` : shop.name}</span>
          </div>

          <h1 className="text-3xl md:text-4xl font-bold mb-2 font-heading">
            <span className="text-white">Payout </span>
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#ff2ea6] to-[#8b5cf6]">Management</span>
          </h1>
          <p className="text-[#8888aa]">Request payouts for delivered items. Rate: {coinEuroRateLabel()}.</p>
        </div>

        <PayoutsClient
          initialPayouts={serializedPayouts}
          coinBalance={Number(shopData?.coinBalance || 0)}
          rate={COIN_EUR_RATE}
          eligibleCount={eligibleCount}
          eligibleTotal={eligibleTotal}
          eligibleEuro={eligibleEuro}
          shopId={shop.id}
        />
      </div>
    </div>
  );
}
