import { NextRequest, NextResponse } from 'next/server';
import { getCurrentSession } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

// GET - Get a specific order
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ orderId: string }> }
) {
  try {
    const { orderId } = await params;
    const session = await getCurrentSession();
    if (!session?.user?.email) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
      include: { shop: true },
    });

    if (!user || (user.role !== 'ADMIN' && user.role !== 'SHOP_OWNER')) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const order = await prisma.shopBoxOrder.findUnique({
      where: { id: orderId },
      include: {
        user: { select: { id: true, email: true, name: true } },
        box: { select: { id: true, name: true, imageUrl: true } },
        shop: { select: { id: true, name: true } },
      },
    });

    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    // Check ownership
    if (user.role === 'SHOP_OWNER' && order.shopId !== user.shop?.id) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    return NextResponse.json({
      success: true,
      order: {
        ...order,
        cardValue: Number(order.cardValue),
        shippingCost: Number(order.shippingCost),
      },
    });
  } catch (error) {
    console.error('Error fetching order:', error);
    return NextResponse.json({ error: 'Failed to fetch order' }, { status: 500 });
  }
}

// PATCH - Update an order (status, tracking, notes)
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ orderId: string }> }
) {
  try {
    const { orderId } = await params;
    const session = await getCurrentSession();
    if (!session?.user?.email) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
      include: { shop: true },
    });

    if (!user || (user.role !== 'ADMIN' && user.role !== 'SHOP_OWNER')) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const existingOrder = await prisma.shopBoxOrder.findUnique({
      where: { id: orderId },
    });

    if (!existingOrder) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    // Check ownership
    if (user.role === 'SHOP_OWNER' && existingOrder.shopId !== user.shop?.id) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const data = await req.json();
    const updateData: any = {};

    if (data.status !== undefined) {
      const validStatuses = ['PENDING', 'CONFIRMED', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED'];
      if (!validStatuses.includes(data.status)) {
        return NextResponse.json({ error: 'Invalid status' }, { status: 400 });
      }
      const payoutProtected = ['PAYOUT_REQUESTED', 'PAID_OUT'];
      if (payoutProtected.includes(existingOrder.status)) {
        return NextResponse.json({ error: 'Cannot manually change status of orders in payout flow' }, { status: 400 });
      }
      updateData.status = data.status;
    }
    if (data.trackingNumber !== undefined) updateData.trackingNumber = data.trackingNumber;
    if (data.trackingUrl !== undefined) updateData.trackingUrl = data.trackingUrl;
    if (data.shopNotes !== undefined) updateData.shopNotes = data.shopNotes;

    // Credit the shop once. A later status change cannot pay the same order again.
    if (data.status === 'DELIVERED') {
      await prisma.$transaction(async (tx) => {
        const marked = await tx.shopBoxOrder.updateMany({
          where: { id: orderId, shopWalletCredited: false },
          data: { ...updateData, status: 'DELIVERED', shopWalletCredited: true },
        });
        if (marked.count === 1) {
          await tx.shop.update({
            where: { id: existingOrder.shopId },
            data: { coinBalance: { increment: existingOrder.cardValue } },
          });
        } else {
          await tx.shopBoxOrder.update({ where: { id: orderId }, data: updateData });
        }
      });
    } else {
      await prisma.shopBoxOrder.update({ where: { id: orderId }, data: updateData });
    }

    const order = await prisma.shopBoxOrder.findUnique({
      where: { id: orderId },
      include: {
        user: { select: { id: true, email: true, name: true } },
        box: { select: { id: true, name: true, imageUrl: true } },
        shop: { select: { id: true, name: true } },
      },
    });

    return NextResponse.json({
      success: true,
      order: {
        ...order,
        cardValue: Number(order!.cardValue),
        shippingCost: Number(order!.shippingCost),
      },
    });
  } catch (error) {
    console.error('Error updating order:', error);
    return NextResponse.json({ error: 'Failed to update order' }, { status: 500 });
  }
}
