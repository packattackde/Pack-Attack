/**
 * Stripe Integration for PullForge
 * 
 * Environment Variables Required:
 * - STRIPE_SECRET_KEY: Your Stripe secret key (sk_test_... or sk_live_...)
 * - STRIPE_PUBLISHABLE_KEY: Your Stripe publishable key (pk_test_... or pk_live_...)
 * - STRIPE_WEBHOOK_SECRET: Webhook signing secret (whsec_...)
 */

import Stripe from 'stripe';

const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || '';

// Initialize Stripe client (uses library's default API version)
export const stripe = STRIPE_SECRET_KEY 
  ? new Stripe(STRIPE_SECRET_KEY)
  : null;

/**
 * Check if Stripe is properly configured
 */
export function isStripeConfigured(): boolean {
  return !!(STRIPE_SECRET_KEY && process.env.STRIPE_PUBLISHABLE_KEY);
}

/**
 * Get Stripe publishable key for frontend
 */
export function getStripePublishableKey(): string {
  return process.env.STRIPE_PUBLISHABLE_KEY || '';
}

/**
 * Coin packages with Stripe price mapping
 */
export const COIN_PACKAGES = [
  { amount: 25, price: 25, priceInCents: 2500 },
  { amount: 50, price: 50, priceInCents: 5000 },
  { amount: 125, price: 125, priceInCents: 12500 },
  { amount: 250, price: 250, priceInCents: 25000 },
  { amount: 500, price: 500, priceInCents: 50000 },
  { amount: 1250, price: 1250, priceInCents: 125000 },
];

/**
 * Get package by price
 */
export function getPackageByPrice(priceInEuros: number) {
  return COIN_PACKAGES.find(pkg => pkg.price === priceInEuros);
}

/**
 * Create a Stripe Checkout Session
 */
export async function createCheckoutSession(
  userId: string,
  userEmail: string,
  coins: number,
  priceInCents: number,
  successUrl: string,
  cancelUrl: string
): Promise<Stripe.Checkout.Session> {
  if (!stripe) {
    throw new Error('Stripe is not configured');
  }

  const session = await stripe.checkout.sessions.create({
    payment_method_types: ['card'],
    mode: 'payment',
    customer_email: userEmail,
    line_items: [
      {
        price_data: {
          currency: 'eur',
          product_data: {
            name: `${coins.toLocaleString()} PullForge Coins`,
            description: 'Virtual currency for opening packs and joining battles',
            images: ['https://pack-attack.de/coin-icon.png'],
          },
          unit_amount: priceInCents,
        },
        quantity: 1,
      },
    ],
    metadata: {
      userId,
      coins: coins.toString(),
    },
    success_url: successUrl,
    cancel_url: cancelUrl,
  });

  return session;
}

/**
 * Retrieve a Checkout Session
 */
export async function getCheckoutSession(sessionId: string): Promise<Stripe.Checkout.Session | null> {
  if (!stripe) {
    throw new Error('Stripe is not configured');
  }

  try {
    return await stripe.checkout.sessions.retrieve(sessionId);
  } catch (error) {
    console.error('Error retrieving checkout session:', error);
    return null;
  }
}

/**
 * Construct and verify webhook event
 */
export function constructWebhookEvent(
  payload: string | Buffer,
  signature: string,
  webhookSecret: string
): Stripe.Event {
  if (!stripe) {
    throw new Error('Stripe is not configured');
  }

  return stripe.webhooks.constructEvent(payload, signature, webhookSecret);
}

/**
 * Resolve Payment Intent id from Checkout Session id or pass-through pi_ id.
 */
export async function resolveStripePaymentIntent(
  sessionOrPaymentIntentId: string
): Promise<string | null> {
  if (!stripe) return null;
  if (sessionOrPaymentIntentId.startsWith('pi_')) {
    return sessionOrPaymentIntentId;
  }
  if (!sessionOrPaymentIntentId.startsWith('cs_')) return null;
  const session = await stripe.checkout.sessions.retrieve(sessionOrPaymentIntentId, {
    expand: ['payment_intent'],
  });
  const pi = session.payment_intent;
  if (!pi) return null;
  return typeof pi === 'string' ? pi : pi.id;
}

export async function createStripeRefund(
  paymentIntentId: string,
  amountEur: number,
  reason?: string
): Promise<Stripe.Refund> {
  if (!stripe) {
    throw new Error('Stripe is not configured');
  }
  const amountCents = Math.round(amountEur * 100);
  return stripe.refunds.create({
    payment_intent: paymentIntentId,
    amount: amountCents,
    reason: 'requested_by_customer',
    metadata: reason ? { adminReason: reason.slice(0, 200) } : undefined,
  });
}


