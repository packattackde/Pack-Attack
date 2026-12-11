import { redirect } from 'next/navigation';
import { getCurrentSession } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { OrdersClient } from './OrdersClient';
import { failStaleCardmarketClaims } from '@/lib/cardmarket-queue';
import type { CardmarketResult } from '@/lib/cardmarket-queue-state';

async function getOrders() {
  // A job whose worker died would otherwise show as "filling cart" forever.
  await failStaleCardmarketClaims().catch(() => undefined);
  const orders = await prisma.order.findMany({
    orderBy: { createdAt: 'desc' },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          name: true,
        },
      },
      items: true,
      assignedShop: {
        select: {
          id: true,
          name: true,
          owner: {
            select: {
              id: true,
              email: true,
              name: true,
            },
          },
        },
      },
    },
  });

  // Serialize dates to strings and convert Decimals to numbers
  return orders.map(order => ({
    ...order,
    totalCoins: Number(order.totalCoins),
    shippingCost: Number(order.shippingCost),
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
    assignedAt: order.assignedAt?.toISOString() || null,
    cardmarketQueuedAt: order.cardmarketQueuedAt?.toISOString() ?? null,
    cardmarketStartedAt: order.cardmarketStartedAt?.toISOString() ?? null,
    cardmarketPreparedAt: order.cardmarketPreparedAt?.toISOString() ?? null,
    cardmarketPaidAt: order.cardmarketPaidAt?.toISOString() ?? null,
    cardmarketResult: (order.cardmarketResult ?? null) as CardmarketResult | null,
    items: order.items.map(item => ({
      ...item,
      coinValue: Number(item.coinValue),
      createdAt: item.createdAt.toISOString(),
    })),
  }));
}

async function getShops() {
  const shops = await prisma.shop.findMany({
    where: { isActive: true },
    select: {
      id: true,
      name: true,
      owner: {
        select: {
          id: true,
          email: true,
          name: true,
        },
      },
    },
    orderBy: { name: 'asc' },
  });
  return shops;
}

export default async function AdminOrdersPage() {
  const session = await getCurrentSession();
  
  if (!session?.user?.email) {
    redirect('/login');
  }

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
  });

  if (!user || user.role !== 'ADMIN') {
    redirect('/');
  }

  const [orders, shops] = await Promise.all([getOrders(), getShops()]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-white">Order Management</h1>
        <p className="text-[#8888aa] mt-1">
          Partner shops or Cardmarket warehouse — use the blue buttons on each order row; expand an order for the cart details.
        </p>
      </div>

      <OrdersClient orders={orders} shops={shops} />
    </div>
  );
}

