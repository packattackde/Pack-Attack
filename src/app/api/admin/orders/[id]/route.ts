import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { getCurrentSession } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { sendShopOrderNotificationEmail, ShopOrderItem, ShopOrderShipping } from '@/lib/email';

async function releaseCreditedShopOrders(tx: Prisma.TransactionClient, sourceOrderId: string) {
  const previous = await tx.shopBoxOrder.findMany({ where: { sourceOrderId } });
  if (previous.some((order) => order.payoutId || order.status === 'PAYOUT_REQUESTED' || order.status === 'PAID_OUT')) {
    throw new Error('PAYOUT_LOCKED');
  }
  const byShop = new Map<string, number>();
  for (const order of previous) {
    if (!order.shopWalletCredited) continue;
    byShop.set(order.shopId, (byShop.get(order.shopId) ?? 0) + Number(order.cardValue));
  }
  for (const [shopId, amount] of byShop) {
    if (amount <= 0) continue;
    const reversed = await tx.shop.updateMany({
      where: { id: shopId, coinBalance: { gte: amount } },
      data: { coinBalance: { decrement: amount } },
    });
    if (reversed.count !== 1) throw new Error('SHOP_BALANCE');
  }
  await tx.shopBoxOrder.deleteMany({ where: { sourceOrderId } });
}

// GET single order
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getCurrentSession();
    if (!session?.user?.email) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
    });

    if (!user || user.role !== 'ADMIN') {
      return NextResponse.json({ error: 'Admin access required' }, { status: 403 });
    }

    const { id } = await params;

    const order = await prisma.order.findUnique({
      where: { id },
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

    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      order: {
        ...order,
        totalCoins: Number(order.totalCoins),
        shippingCost: Number(order.shippingCost),
        items: order.items.map(item => ({
          ...item,
          coinValue: Number(item.coinValue),
        })),
      },
    });
  } catch (error) {
    console.error('Error fetching order:', error);
    return NextResponse.json({ error: 'Failed to fetch order' }, { status: 500 });
  }
}

// PATCH update order status or assign to shop
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getCurrentSession();
    if (!session?.user?.email) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
    });

    if (!user || user.role !== 'ADMIN') {
      return NextResponse.json({ error: 'Admin access required' }, { status: 403 });
    }

    const { id } = await params;
    const body = await request.json();
    const { status, assignedShopId, trackingNumber, trackingUrl, notes } = body;

    const updateData: any = {};

    if (status) {
      const validStatuses = ['PENDING', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED'];
      if (!validStatuses.includes(status)) {
        return NextResponse.json({ error: 'Invalid status' }, { status: 400 });
      }
      updateData.status = status;
    }

    if (trackingNumber !== undefined) {
      updateData.trackingNumber = trackingNumber || null;
    }
    if (trackingUrl !== undefined) {
      updateData.trackingUrl = trackingUrl || null;
    }
    if (notes !== undefined) {
      updateData.notes = notes || null;
    }

    // Handle shop assignment — creates ShopBoxOrder entries so the shop sees them as normal orders
    if (assignedShopId !== undefined) {
      const existingOrder = await prisma.order.findUnique({
        where: { id },
        include: { items: true },
      });

      if (!existingOrder) {
        return NextResponse.json({ error: 'Order not found' }, { status: 404 });
      }

      if (assignedShopId === null || assignedShopId === '') {
        // Unassign: remove ShopBoxOrder entries created from this order
        await prisma.$transaction(async (tx) => {
          await releaseCreditedShopOrders(tx, id);
          await tx.order.update({
            where: { id },
            data: {
              ...updateData,
              assignedShopId: null,
              assignedAt: null,
              fulfillmentChannel: null,
            },
          });
        });
      } else {
        const shop = await prisma.shop.findUnique({ where: { id: assignedShopId } });
        if (!shop) {
          return NextResponse.json({ error: 'Shop not found' }, { status: 404 });
        }

        // Create one ShopBoxOrder per OrderItem — the shop sees each card as a separate order line
        const shopBoxOrders = existingOrder.items.map((item) => ({
          shopId: assignedShopId,
          userId: existingOrder.userId,
          status: 'PENDING' as const,
          cardName: item.cardName,
          cardImage: item.cardImage,
          cardValue: item.coinValue,
          shippingName: existingOrder.shippingName,
          shippingEmail: existingOrder.shippingEmail,
          shippingAddress: existingOrder.shippingAddress,
          shippingCity: existingOrder.shippingCity,
          shippingZip: existingOrder.shippingZip,
          shippingCountry: existingOrder.shippingCountry,
          shippingMethod: existingOrder.shippingMethod,
          shippingCost: existingOrder.shippingCost,
          notes: existingOrder.notes,
          sourceOrderId: id,
          sourceItemId: item.id,
        }));

        const createdShopOrders = await prisma.$transaction(async (tx) => {
          await releaseCreditedShopOrders(tx, id);
          const created = [];
          for (const data of shopBoxOrders) {
            created.push(await tx.shopBoxOrder.create({ data }));
          }
          await tx.order.update({
            where: { id },
            data: {
              ...updateData,
              assignedShopId,
              assignedAt: new Date(),
              fulfillmentChannel: 'SHOP',
            },
          });
          return created;
        });

        // Send notification email to shop owner (non-blocking)
        Promise.resolve().then(async () => {
          try {
            const shopWithOwner = await prisma.shop.findUnique({
              where: { id: assignedShopId },
              include: { owner: { select: { id: true, email: true } } },
            });
            if (!shopWithOwner?.owner?.email) return;

            const items: ShopOrderItem[] = createdShopOrders.map(o => ({
              orderNumber: o.orderNumber,
              cardName: o.cardName,
              cardImage: o.cardImage,
              cardValue: Number(o.cardValue),
              cardRarity: o.cardRarity,
            }));

            const shippingInfo: ShopOrderShipping = {
              name: existingOrder.shippingName,
              email: existingOrder.shippingEmail,
              address: existingOrder.shippingAddress,
              city: existingOrder.shippingCity,
              zip: existingOrder.shippingZip,
              country: existingOrder.shippingCountry,
              method: existingOrder.shippingMethod,
              cost: Number(existingOrder.shippingCost),
              notes: existingOrder.notes,
            };

            await sendShopOrderNotificationEmail(
              shopWithOwner.owner.email,
              shopWithOwner.name,
              items,
              shippingInfo,
              shopWithOwner.owner.id
            );
          } catch (err) {
            console.error('Failed to send order notification to shop:', err);
          }
        }).catch(() => {});
      }
    } else if (Object.keys(updateData).length > 0) {
      await prisma.order.update({ where: { id }, data: updateData });
    }

    // Re-fetch the updated order
    const order = await prisma.order.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, email: true, name: true } },
        items: true,
        assignedShop: {
          select: {
            id: true,
            name: true,
            owner: { select: { id: true, email: true, name: true } },
          },
        },
      },
    });

    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      order: {
        ...order,
        totalCoins: Number(order.totalCoins),
        shippingCost: Number(order.shippingCost),
        items: order.items.map(item => ({
          ...item,
          coinValue: Number(item.coinValue),
        })),
      },
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'PAYOUT_LOCKED') {
      return NextResponse.json({ error: 'This order is already in a shop payout and cannot be reassigned' }, { status: 409 });
    }
    if (error instanceof Error && error.message === 'SHOP_BALANCE') {
      return NextResponse.json({ error: 'The previous shop balance could not be reversed' }, { status: 409 });
    }
    console.error('Error updating order:', error);
    return NextResponse.json({ error: 'Failed to update order' }, { status: 500 });
  }
}











