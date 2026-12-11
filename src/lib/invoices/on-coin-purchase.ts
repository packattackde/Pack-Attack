import { issueCoinPurchaseInvoice } from './service';

export async function onCoinPurchaseFulfilled(transactionId: string | undefined) {
  if (!transactionId) return;
  try {
    await issueCoinPurchaseInvoice(transactionId);
  } catch (err) {
    console.error('[invoices] coin purchase invoice failed:', err);
  }
}