import { NextRequest, NextResponse } from 'next/server';
import { getCurrentSession } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { Decimal } from '@prisma/client/runtime/library';
import { rateLimit } from '@/lib/rate-limit';
import { sendShopOrderNotificationEmail, ShopOrderItem, ShopOrderShipping } from '@/lib/email';
import { issueShippingEurInvoice } from '@/lib/invoices/service';

const SHIPPING_COST_COINS = 5.00;

export async function POST(request: NextRequest) {
  try {
    // Rate limit: 3 checkout attempts per minute
    const rateLimitResult = await rateLimit(request, 'payment');
    if (!rateLimitResult.success && rateLimitResult.response) {
      return rateLimitResult.response;
    }

    const session = await getCurrentSession();
    if (!session?.user?.email) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
    });

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const body = await request.json();
    const { 
      shippingName, 
      shippingEmail, 
      shippingAddress, 
      shippingCity, 
      shippingZip, 
      shippingCountry, 
      notes,
      shippingMethod = 'COINS',
    } = body;

    // Validate required fields
    if (!shippingName || !shippingEmail || !shippingAddress || !shippingCity || !shippingZip || !shippingCountry) {
      return NextResponse.json({ error: 'All shipping fields are required' }, { status: 400 });
    }

    

    // Get user's cart with items, including box info for shop orders
    const cart = await prisma.cart.findUnique({
      where: { userId: user.id },
      include: {
        items: {
          include: {
            pull: {
              include: {
                card: true,
                box: {
                  select: {
                    id: true,
                    name: true,
                    createdByShopId: true,
                  },
                },
              },
            },
          },
        },
        upsellItems: {
          include: {
            upsellItem: true,
          },
        },
      },
    });

    if (!cart || (cart.items.length === 0 && cart.upsellItems.length === 0)) {
      return NextResponse.json({ error: 'Cart is empty' }, { status: 400 });
    }

    // Calculate total
    const totalCoins = cart.items.reduce((sum, item) => {
      return sum + (item.pull.card ? Number(item.pull.card.coinValue) : 0);
    }, 0);

    // Calculate upsell coin cost
    const upsellCoinCost = cart.upsellItems
      .filter(ui => ui.payWithCoins)
      .reduce((sum, ui) => sum + Number(ui.upsellItem.coinPrice) * ui.quantity, 0);
    const euroUpsellTotal = cart.upsellItems
      .filter(ui => !ui.payWithCoins)
      .reduce((sum, ui) => sum + Number(ui.upsellItem.price) * ui.quantity, 0);
    if (shippingMethod === 'COINS' && euroUpsellTotal > 0) {
      return NextResponse.json({
        error: 'Add-ons priced in euros must be switched to coins, or choose euro shipping.',
      }, { status: 400 });
    }
    const shippingCost = shippingMethod === 'EUROS'
      ? SHIPPING_COST_COINS + euroUpsellTotal
      : SHIPPING_COST_COINS;

    // Build upsell items note if any
    const upsellNote = cart.upsellItems.length > 0
      ? '\n--- Add-on Items ---\n' + cart.upsellItems.map(ui =>
          ui.payWithCoins
            ? `${ui.upsellItem.name} x${ui.quantity} @ ${Number(ui.upsellItem.coinPrice).toFixed(2)} coins`
            : `${ui.upsellItem.name} x${ui.quantity} @ ${Number(ui.upsellItem.price).toFixed(2)}€`
        ).join('\n')
      : '';

    const combinedNotes = ((notes || '') + upsellNote).trim() || null;

    // Separate items: shop items have either a card-level shopId or a box-level createdByShopId
    const shopBoxItems = cart.items.filter(item => item.pull.card?.shopId || item.pull.box?.createdByShopId);
    const regularItems = cart.items.filter(item => !item.pull.card?.shopId && !item.pull.box?.createdByShopId);

    // Check if user has enough coins for shipping + upsell coin items
    if (shippingMethod === 'COINS' || upsellCoinCost > 0) {
      const totalCoinCost = (shippingMethod === 'COINS' ? SHIPPING_COST_COINS : 0) + upsellCoinCost;
      const userCoins = Number(user.coins);
      if (userCoins < totalCoinCost) {
        return NextResponse.json({
          error: `Insufficient coins. Need ${totalCoinCost.toFixed(2)} coins, have ${userCoins.toFixed(2)}`
        }, { status: 400 });
      }
    }

    // Create orders in a transaction
    const pullIds = cart.items.map((item) => item.pull.id);
    const upsellIds = cart.upsellItems.map((item) => item.id);

    const result = await prisma.$transaction(async (tx) => {
      // Deduct coins for shipping + upsell items paid with coins
      const totalCoinDeduction = (shippingMethod === 'COINS' ? SHIPPING_COST_COINS : 0) + upsellCoinCost;
      if (totalCoinDeduction > 0) {
        const deducted = await tx.user.updateMany({
          where: { id: user.id, coins: { gte: new Decimal(totalCoinDeduction) } },
          data: { coins: { decrement: new Decimal(totalCoinDeduction) } },
        });
        if (deducted.count !== 1) {
          throw new Error('INSUFFICIENT_COINS');
        }
      }

      // Claim the cards before creating an order. A second checkout of the
      // same cart deletes nothing and rolls back, including euro shipping.
      if (pullIds.length > 0) {
        const removed = await tx.pull.deleteMany({
          where: { id: { in: pullIds }, userId: user.id },
        });
        if (removed.count !== pullIds.length) {
          throw new Error('CART_CHANGED');
        }
      }
      if (upsellIds.length > 0) {
        const removedUpsells = await tx.cartUpsellItem.deleteMany({
          where: { id: { in: upsellIds }, cartId: cart.id },
        });
        if (removedUpsells.count !== upsellIds.length) {
          throw new Error('CART_CHANGED');
        }
      }

      let newOrder = null;
      const shopOrders = [];

      // Create regular order for admin-created box items
      if (regularItems.length > 0) {
        const regularTotalCoins = regularItems.reduce((sum, item) => {
          return sum + (item.pull.card ? Number(item.pull.card.coinValue) : 0);
        }, 0);

        newOrder = await tx.order.create({
          data: {
            userId: user.id,
            totalCoins: regularTotalCoins,
            shippingName,
            shippingEmail,
            shippingAddress,
            shippingCity,
            shippingZip,
            shippingCountry,
            shippingMethod: shippingMethod as 'COINS' | 'EUROS',
            shippingCost: new Decimal(shippingCost),
            notes: combinedNotes,
            items: {
              create: regularItems.map((item) => ({
                cardName: item.pull.card?.name || 'Unknown Card',
                cardImage: item.pull.card?.imageUrlGatherer || null,
                coinValue: item.pull.card ? Number(item.pull.card.coinValue) : 0,
                // Keep the exact printing: the pull was removed above,
                // and fulfillment must buy this version, not just any card with the same name.
                sourceGame: item.pull.card?.sourceGame ?? null,
                setName: item.pull.card?.setName || null,
                setCode: item.pull.card?.setCode || null,
                collectorNumber: item.pull.card?.collectorNumber || null,
                rarity: item.pull.card?.rarity || null,
                language: item.pull.card?.language || 'English',
              })),
            },
          },
          include: {
            items: true,
          },
        });
      }

      // Create individual shop box orders for each shop item
      // Card-level shopId takes priority over box-level createdByShopId
      for (const item of shopBoxItems) {
        const resolvedShopId = item.pull.card?.shopId || item.pull.box?.createdByShopId;
        if (!resolvedShopId) continue;

        const shopOrder = await tx.shopBoxOrder.create({
          data: {
            shopId: resolvedShopId,
            boxId: item.pull.box!.id,
            userId: user.id,
            cardName: item.pull.card?.name || 'Unknown Card',
            cardImage: item.pull.card?.imageUrlGatherer || null,
            cardValue: item.pull.card ? Number(item.pull.card.coinValue) : 0,
            cardRarity: item.pull.card?.rarity || null,
            shippingName,
            shippingEmail,
            shippingAddress,
            shippingCity,
            shippingZip,
            shippingCountry,
            shippingMethod: shippingMethod as 'COINS' | 'EUROS',
            shippingCost: new Decimal(shippingCost / Math.max(shopBoxItems.length, 1)), // Split shipping among shop orders
            notes: combinedNotes,
            status: 'PENDING',
          },
        });
        shopOrders.push(shopOrder);
      }

      // Pulls cascade-delete their cart rows. Clear anything left over.
      await tx.cartItem.deleteMany({
        where: { cartId: cart.id },
      });

      return { order: newOrder, shopOrders };
    });

    const order = result.order;

    if (order && shippingMethod === 'EUROS' && Number(order.shippingCost) > 0) {
      void issueShippingEurInvoice(order.id).catch((err) =>
        console.error('Shipping EUR invoice failed:', err)
      );
    }

    // Send notification emails to shop owners (fire-and-forget, don't block checkout)
    if (result.shopOrders.length > 0) {
      const shippingInfo: ShopOrderShipping = {
        name: shippingName,
        email: shippingEmail,
        address: shippingAddress,
        city: shippingCity,
        zip: shippingZip,
        country: shippingCountry,
        method: shippingMethod,
        cost: shippingCost,
        notes: body.notes || null,
      };

      // Group shop orders by shopId
      const ordersByShop = new Map<string, typeof result.shopOrders>();
      for (const so of result.shopOrders) {
        const list = ordersByShop.get(so.shopId) || [];
        list.push(so);
        ordersByShop.set(so.shopId, list);
      }

      // Send one email per shop (non-blocking)
      Promise.allSettled(
        Array.from(ordersByShop.entries()).map(async ([shopId, orders]) => {
          try {
            const shop = await prisma.shop.findUnique({
              where: { id: shopId },
              include: { owner: { select: { id: true, email: true } } },
            });
            if (!shop?.owner?.email) return;

            const items: ShopOrderItem[] = orders.map(o => ({
              orderNumber: o.orderNumber,
              cardName: o.cardName,
              cardImage: o.cardImage,
              cardValue: Number(o.cardValue),
              cardRarity: o.cardRarity,
            }));

            await sendShopOrderNotificationEmail(
              shop.owner.email,
              shop.name,
              items,
              shippingInfo,
              shop.owner.id
            );
          } catch (err) {
            console.error(`Failed to send order notification to shop ${shopId}:`, err);
          }
        })
      ).catch(() => {});
    }

    // Get updated user balance
    const updatedUser = await prisma.user.findUnique({
      where: { id: user.id },
      select: { coins: true },
    });

    return NextResponse.json({
      success: true,
      order: order ? {
        id: order.id,
        totalCoins: Number(order.totalCoins),
        itemCount: order.items.length,
        status: order.status,
        shippingMethod: order.shippingMethod,
        shippingCost: Number(order.shippingCost),
      } : null,
      shopOrders: result.shopOrders.length,
      totalItemCount: cart.items.length,
      coinsDeducted: (shippingMethod === 'COINS' ? SHIPPING_COST_COINS : 0) + upsellCoinCost,
      newBalance: updatedUser ? Number(updatedUser.coins) : null,
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'CART_CHANGED') {
      return NextResponse.json({ error: 'Cart changed. Please try again.' }, { status: 409 });
    }
    if (error instanceof Error && error.message === 'INSUFFICIENT_COINS') {
      return NextResponse.json({ error: 'Insufficient coins' }, { status: 400 });
    }
    console.error('Checkout error:', error);
    return NextResponse.json({ error: 'Failed to process checkout' }, { status: 500 });
  }
}











