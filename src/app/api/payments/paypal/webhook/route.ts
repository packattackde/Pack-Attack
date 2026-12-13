import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { verifyWebhookSignature } from '@/lib/paypal';
import { fulfillPendingCoinPurchase } from '@/lib/fulfill-coin-purchase';
import { onCoinPurchaseFulfilled } from '@/lib/invoices/on-coin-purchase';

const PAYPAL_WEBHOOK_ID = process.env.PAYPAL_WEBHOOK_ID || '';

export async function POST(request: Request) {
  try {
    const body = await request.text();
    const headers: Record<string, string> = {};
    
    // Extract PayPal headers
    request.headers.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });

    if (process.env.NODE_ENV === 'production') {
      if (!PAYPAL_WEBHOOK_ID) {
        console.error('PAYPAL_WEBHOOK_ID not configured in production');
        return NextResponse.json({ error: 'Webhook not configured' }, { status: 503 });
      }
      const isValid = await verifyWebhookSignature(PAYPAL_WEBHOOK_ID, headers, body);
      if (!isValid) {
        console.error('Invalid PayPal webhook signature');
        return NextResponse.json(
          { error: 'Invalid signature' },
          { status: 401 }
        );
      }
    }

    const event = JSON.parse(body);
    const eventType = event.event_type;

    console.log('PayPal webhook event:', eventType);

    switch (eventType) {
      case 'CHECKOUT.ORDER.APPROVED':
        // Order was approved by customer - we'll capture in the frontend
        console.log('Order approved:', event.resource.id);
        break;

      case 'PAYMENT.CAPTURE.COMPLETED':
        // Payment was captured successfully
        const captureId = event.resource.id;
        const orderId = event.resource.supplementary_data?.related_ids?.order_id;
        
        if (orderId) {
          // Find transaction by PayPal order ID
          const transaction = await prisma.transaction.findUnique({
            where: { paypalOrderId: orderId },
          });

          if (transaction) {
            const result = await fulfillPendingCoinPurchase({ paypalOrderId: orderId });
            if (result.completed) {
              console.log(`Payment completed for order ${orderId}, added ${result.coinsAdded} coins`);
              await onCoinPurchaseFulfilled(result.transactionId);
            }
          }
        }
        break;

      case 'PAYMENT.CAPTURE.DENIED':
      case 'PAYMENT.CAPTURE.REFUNDED': {
        const failedOrderId = event.resource.supplementary_data?.related_ids?.order_id;
        if (!failedOrderId) break;

        if (eventType === 'PAYMENT.CAPTURE.REFUNDED') {
          await prisma.$transaction(async (tx) => {
            const claimed = await tx.transaction.updateMany({
              where: { paypalOrderId: failedOrderId, status: 'COMPLETED' },
              data: { status: 'REFUNDED' },
            });
            if (claimed.count !== 1) {
              await tx.transaction.updateMany({
                where: { paypalOrderId: failedOrderId, status: 'PENDING' },
                data: { status: 'REFUNDED' },
              });
              return;
            }
            const purchase = await tx.transaction.findUnique({ where: { paypalOrderId: failedOrderId } });
            if (!purchase) return;
            const user = await tx.user.findUnique({ where: { id: purchase.userId }, select: { coins: true } });
            const deduct = Math.min(Number(purchase.coins), Number(user?.coins ?? 0));
            if (deduct > 0) {
              await tx.user.updateMany({
                where: { id: purchase.userId, coins: { gte: deduct } },
                data: { coins: { decrement: deduct } },
              });
            }
          });
        } else {
          await prisma.transaction.updateMany({
            where: { paypalOrderId: failedOrderId, status: 'PENDING' },
            data: { status: 'FAILED' },
          });
        }
        break;
      }

      default:
        console.log('Unhandled PayPal event type:', eventType);
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    console.error('Error processing PayPal webhook:', error);
    return NextResponse.json(
      { error: 'Webhook processing failed' },
      { status: 500 }
    );
  }
}









