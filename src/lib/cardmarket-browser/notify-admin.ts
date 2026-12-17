import { cardmarketShoppingCartUrl } from './links';
import { sendCustomEmail } from '../email';

export type CardmarketCartReadyPayload = {
  pullforgeOrderIds: string[];
  /** Optional lines for the email body, e.g. card names and MKM sellers. */
  lines?: string[];
  /** Things to check before paying (shown highlighted). */
  warnings?: string[];
  cartUrl?: string;
  /** False when cards are in the cart but the address is not on the order yet. */
  readyToPay?: boolean;
};

type NotifyResult = { sent: boolean; recipients: string[]; error?: string };

/** Card, seller and error texts come from the order or from Cardmarket pages — never trust them as HTML. */
function esc(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function adminOrdersUrl(): string {
  return `${process.env.NEXTAUTH_URL || 'https://pack-attack.de'}/admin/orders`;
}

/** Buying mail goes here. It does not go to every admin account. */
const BUYING_NOTIFY_EMAIL = 'PFCards@proton.me';

async function resolveNotifyEmails(): Promise<string[]> {
  const fromEnv = process.env.FULFILLMENT_NOTIFY_EMAIL ?? process.env.CARDMARKET_ADMIN_EMAIL;
  if (fromEnv?.trim()) {
    return fromEnv
      .split(',')
      .map((e) => e.trim())
      .filter(Boolean);
  }
  return [BUYING_NOTIFY_EMAIL];
}

async function sendToAdmins(subject: string, bodyHtml: string): Promise<NotifyResult> {
  const recipients = await resolveNotifyEmails();
  if (recipients.length === 0) {
    return { sent: false, recipients: [], error: 'No admin notify emails configured' };
  }
  const html = `
    <div style="font-family:sans-serif;background:#0f172a;color:#e2e8f0;padding:24px;">
      ${bodyHtml}
      <p style="margin-top:16px;">
        <a href="${adminOrdersUrl()}" style="color:#93c5fd;">Pullforge admin orders</a>
      </p>
    </div>
  `;
  const result = await sendCustomEmail(recipients, subject, html);
  return { sent: result.success, recipients, error: result.error };
}

/** Email admins + link to MKM cart after the cart was filled (no checkout). */
export async function notifyAdminsCardmarketCartReady(
  payload: CardmarketCartReadyPayload
): Promise<NotifyResult> {
  const readyToPay = payload.readyToPay !== false;
  const cartUrl = payload.cartUrl ?? cardmarketShoppingCartUrl();
  const orderList = payload.pullforgeOrderIds.map((id) => `<li><code>${esc(id)}</code></li>`).join('');
  const lineList = (payload.lines ?? [])
    .map((l) => `<li style="color:#e2e8f0;font-size:14px;">${esc(l)}</li>`)
    .join('');
  const warningList = (payload.warnings ?? [])
    .map((w) => `<li style="color:#fbbf24;font-size:14px;">${esc(w)}</li>`)
    .join('');

  return sendToAdmins(
    readyToPay
      ? `Cardmarket cart ready — ${payload.pullforgeOrderIds.length} Pullforge order(s)`
      : `Cardmarket cart is holding — address is not on the order`,
    `
      <h2 style="color:#fff;">${readyToPay ? 'Cardmarket cart prepared' : 'Cardmarket cart is not ready to pay'}</h2>
      <p>${
        readyToPay
          ? 'Pullforge order(s) were added to the Cardmarket basket. <strong>Payment is not done</strong> — check the cart, pay on Cardmarket, then click “Mark paid” on the order.'
          : 'Cards are in the Cardmarket cart, but the shipping address is <strong>not</strong> on the order. Do not pay yet. The buying agent will keep trying to save the address. The next order waits until this cart is empty.'
      }</p>
      <ul>${orderList}</ul>
      ${lineList ? `<p style="color:#94a3b8;">In the cart:</p><ul>${lineList}</ul>` : ''}
      ${warningList ? `<p style="color:#fbbf24;">Check before paying:</p><ul>${warningList}</ul>` : ''}
      <p style="margin-top:24px;">
        <a href="${esc(cartUrl)}" style="display:inline-block;background:#2563eb;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600;">Open Cardmarket cart</a>
      </p>
    `
  );
}

/**
 * Fallback only. Cardmarket sent its new-buyer copy limit for this product.
 * The agent still adds every copy itself on any order where that message does not appear.
 */
export async function notifyAdminsCardmarketCopiesNeedHuman(payload: {
  orderId: string;
  inCart: number;
  ordered: number;
  cardName: string;
  addressOnCart: boolean;
  cartUrl?: string;
}): Promise<NotifyResult> {
  const left = Math.max(0, payload.ordered - payload.inCart);
  const cartUrl = payload.cartUrl ?? cardmarketShoppingCartUrl();
  return sendToAdmins(
    `Cardmarket needs you — add ${left} more ${payload.cardName}`,
    `
      <h2 style="color:#fff;">Add the remaining copies by hand</h2>
      <p>The buying agent put <strong>${payload.inCart} of ${payload.ordered}</strong> ${esc(payload.cardName)} in the Cardmarket cart. Cardmarket refused the rest for this product because the account is still a new buyer.</p>
      <p>Please add the remaining <strong>${left}</strong> ${left === 1 ? 'copy' : 'copies'} yourself for this order. The agent does not pay. This is only a fallback: when Cardmarket stops sending that limit, the agent adds every copy itself.</p>
      <p>${
        payload.addressOnCart
          ? 'The shipping address is on the order.'
          : 'The shipping address is <strong>not</strong> on the order yet. The agent will keep trying to save it. Do not pay until the address is the one for this order.'
      }</p>
      <p>Order <code>${esc(payload.orderId)}</code></p>
      <p style="margin-top:24px;">
        <a href="${esc(cartUrl)}" style="display:inline-block;background:#2563eb;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600;">Open Cardmarket cart</a>
      </p>
    `
  );
}

/** The worker could not fill the cart for an order; the reason is also stored on the order. */
export async function notifyAdminsCardmarketOrderFailed(payload: {
  orderId: string;
  error: string;
}): Promise<NotifyResult> {
  return sendToAdmins(
    `Cardmarket cart NOT filled — order ${payload.orderId.slice(-8).toUpperCase()}`,
    `
      <h2 style="color:#fff;">Cardmarket could not be filled</h2>
      <p>Order <code>${esc(payload.orderId)}</code> was not added to the Cardmarket cart:</p>
      <p style="color:#fca5a5;">${esc(payload.error)}</p>
      <p>Fix the cause on the order (for a wrong or ambiguous printing: paste the Cardmarket product URL on the item), then click “Retry”.</p>
    `
  );
}

/** The worker cannot continue until a person logs in / passes the security check in its browser. */
export async function notifyAdminsCardmarketWorkerNeedsAttention(payload: {
  state: string;
  message: string | null;
  host: string | null;
  queued: number;
}): Promise<NotifyResult> {
  const what =
    payload.state === 'bot_check'
      ? 'Cardmarket is showing its security check'
      : payload.state === 'needs_login'
        ? 'The Cardmarket browser is logged out'
        : 'The Cardmarket browser is not running';
  return sendToAdmins(
    `Cardmarket worker needs you — ${what.toLowerCase()}`,
    `
      <h2 style="color:#fff;">${esc(what)}</h2>
      <p>The Cardmarket worker${payload.host ? ` on <code>${esc(payload.host)}</code>` : ''} is paused until a person fixes this in its browser window. ${payload.queued} order(s) are waiting.</p>
      ${payload.message ? `<p style="color:#94a3b8;">${esc(payload.message)}</p>` : ''}
      <p>Open the remote view on your PC with <code>npm run cardmarket:remote-view</code> (see docs/cardmarket-fulfillment-flow.md), then log in / pass the check. The worker continues by itself.</p>
    `
  );
}
