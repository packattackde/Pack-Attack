import { redirect } from 'next/navigation';

/**
 * Old deep link from emails / bookmarks. The Cardmarket flow now lives on the orders page
 * (queue + worker), so there is nothing to run here any more.
 */
export default function OrderCardmarketFulfillPage() {
  redirect('/admin/orders');
}
