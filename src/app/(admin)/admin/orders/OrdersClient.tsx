'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import {
  BuyingDeskCard,
  CardmarketOrderDetails,
  CardmarketRowActions,
  type CardmarketAction,
  type ClaimAction,
} from './CardmarketPanels';
import { buyingDeskState } from '@/lib/cardmarket-buying-desk';
import {
  Package,
  Truck,
  CheckCircle,
  Clock,
  XCircle,
} from 'lucide-react';
import { useToast } from '@/components/ui/use-toast';

type OrderItem = {
  id: string;
  cardName: string;
  cardImage: string | null;
  coinValue: number;
  sourceGame: string | null;
  setName: string | null;
  setCode: string | null;
  collectorNumber: string | null;
  language: string | null;
  cardmarketProductUrl: string | null;
  cardmarketBuyStatus: string | null;
};

type Shop = {
  id: string;
  name: string;
  owner: {
    id: string;
    email: string;
    name: string | null;
  };
};

type Order = {
  id: string;
  status: string;
  totalCoins: number;
  shippingName: string;
  shippingEmail: string;
  shippingAddress: string;
  shippingCity: string;
  shippingZip: string;
  shippingCountry: string;
  shippingMethod: 'COINS' | 'EUROS';
  shippingCost: number;
  notes: string | null;
  trackingNumber: string | null;
  trackingUrl: string | null;
  shopNotes: string | null;
  assignedShopId: string | null;
  assignedAt: string | null;
  assignedShop: Shop | null;
  fulfillmentChannel: 'SHOP' | 'CARDMARKET' | null;
  cardmarketQueuedAt: string | null;
  cardmarketStartedAt: string | null;
  cardmarketPreparedAt: string | null;
  cardmarketPaidAt: string | null;
  cardmarketLastError: string | null;
  cardmarketClaimedById: string | null;
  cardmarketClaimedByName: string | null;
  cardmarketClaimedAt: string | null;
  cardmarketInvoiceName: string | null;
  cardmarketInvoiceUploadedAt: string | null;
  createdAt: string;
  user: {
    id: string;
    email: string;
    name: string | null;
  };
  items: OrderItem[];
};

const statusConfig: Record<string, { color: string; icon: React.ElementType; label: string }> = {
  PENDING: { color: 'text-yellow-400 bg-yellow-400/10', icon: Clock, label: 'Pending' },
  PROCESSING: { color: 'text-[#ff2ea6] bg-[rgba(255,46,166,0.1)]', icon: Package, label: 'Processing' },
  SHIPPED: { color: 'text-purple-400 bg-purple-400/10', icon: Truck, label: 'Shipped' },
  DELIVERED: { color: 'text-[#E879F9] bg-[#ff2ea6]/10', icon: CheckCircle, label: 'Delivered' },
  CANCELLED: { color: 'text-red-400 bg-red-400/10', icon: XCircle, label: 'Cancelled' },
};

export function OrdersClient({
  orders: initialOrders,
  adminId,
}: {
  orders: Order[];
  adminId: string;
}) {
  const router = useRouter();
  const { addToast } = useToast();
  const [orders, setOrders] = useState(initialOrders);
  const firstBuy = initialOrders.find(
    (order) =>
      !order.assignedShopId &&
      (order.status === 'PENDING' || order.status === 'PROCESSING') &&
      !order.cardmarketPaidAt
  );
  const [expandedOrder, setExpandedOrder] = useState<string | null>(null);
  const [updatingOrder, setUpdatingOrder] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState<string>(firstBuy ? 'CARDMARKET' : 'ALL');
  const [cardmarketBusy, setCardmarketBusy] = useState<string | null>(null);

  /** Re-read the buying-desk state of one order and merge it into the list. */
  const refreshCardmarketOrder = useCallback(async (orderId: string) => {
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/cardmarket`, { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId
            ? {
                ...o,
                status: data.status,
                fulfillmentChannel: data.fulfillmentChannel,
                cardmarketQueuedAt: data.cardmarketQueuedAt,
                cardmarketStartedAt: data.cardmarketStartedAt,
                cardmarketPreparedAt: data.cardmarketPreparedAt,
                cardmarketPaidAt: data.cardmarketPaidAt,
                cardmarketClaimedById: data.cardmarketClaimedById,
                cardmarketClaimedByName: data.cardmarketClaimedByName,
                cardmarketClaimedAt: data.cardmarketClaimedAt,
                cardmarketInvoiceName: data.cardmarketInvoiceName,
                cardmarketInvoiceUploadedAt: data.cardmarketInvoiceUploadedAt,
                items: Array.isArray(data.items)
                  ? o.items.map((item) => {
                      const next = data.items.find((line: { id: string }) => line.id === item.id);
                      return next
                        ? {
                            ...item,
                            cardmarketProductUrl: next.cardmarketProductUrl ?? item.cardmarketProductUrl,
                            cardmarketBuyStatus: next.cardmarketBuyStatus ?? null,
                          }
                        : item;
                    })
                  : o.items,
              }
            : o
        )
      );
    } catch {
      /* next round */
    }
  }, []);

  const handleCardmarketAction = async (order: Order, action: CardmarketAction) => {
    if (action === 'reset') {
      if (!window.confirm('Reset the buy list for this order?')) return;
      preparedIds.current.delete(order.id);
    }
    if (action === 'paid') {
      if (!window.confirm('Mark this Cardmarket purchase paid? The customer order stays open for shipping.')) return;
    }

    setCardmarketBusy(order.id);
    try {
      const base = `/api/admin/orders/${order.id}/cardmarket`;
      const to = action === 'send' ? 'queued' : action === 'reset' ? 'idle' : action;
      const res = await fetch(base, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        addToast({
          title: 'Cardmarket',
          description: data.error || 'Request failed',
          variant: 'destructive',
        });
        return;
      }
      addToast({
        title: 'Cardmarket',
        description:
          action === 'send'
            ? 'Buy list ready. Claim the order to start buying.'
            : action === 'paid'
              ? 'Marked paid. Set the customer order to Shipped when it goes out.'
              : 'Buy list reset.',
      });
      await refreshCardmarketOrder(order.id);
      router.refresh();
    } catch {
      addToast({ title: 'Cardmarket', description: 'Request failed', variant: 'destructive' });
    } finally {
      setCardmarketBusy(null);
    }
  };

  const preparingIds = useRef(new Map<string, Promise<boolean>>());
  const preparedIds = useRef(new Set<string>());

  const prepareBuyList = useCallback(async (order: Order) => {
    if (order.assignedShopId || buyingDeskState(order) !== 'idle' || preparedIds.current.has(order.id)) return true;
    if (order.status !== 'PENDING' && order.status !== 'PROCESSING') return false;
    const existing = preparingIds.current.get(order.id);
    if (existing) return existing;
    const run = (async () => {
      const res = await fetch(`/api/admin/orders/${order.id}/cardmarket`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: 'queued' }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        addToast({
          title: 'Cardmarket',
          description: data.error || 'Could not open the buy list',
          variant: 'destructive',
        });
        return false;
      }
      await refreshCardmarketOrder(order.id);
      preparedIds.current.add(order.id);
      return true;
    })();
    preparingIds.current.set(order.id, run);
    try {
      return await run;
    } finally {
      preparingIds.current.delete(order.id);
    }
  }, [addToast, refreshCardmarketOrder]);

  useEffect(() => {
    const order = orders.find((item) => item.id === expandedOrder);
    if (!order) return;
    void prepareBuyList(order);
  }, [expandedOrder, orders, prepareBuyList]);

  const handleClaim = async (order: Order, action: ClaimAction) => {
    setCardmarketBusy(order.id);
    try {
      if (action === 'claim' || action === 'takeover') {
        const ready = await prepareBuyList(order);
        if (!ready) return;
      }
      const res = await fetch(`/api/admin/orders/${order.id}/cardmarket/claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        addToast({ title: 'Cardmarket', description: data.error || 'Could not update the claim', variant: 'destructive' });
        return;
      }
      await refreshCardmarketOrder(order.id);
      if (action === 'claim' || action === 'takeover') setExpandedOrder(order.id);
    } catch {
      addToast({ title: 'Cardmarket', description: 'Could not update the claim', variant: 'destructive' });
    } finally {
      setCardmarketBusy(null);
    }
  };

  const handleLineStatus = async (order: Order, itemId: string, status: 'bought' | 'missing' | null) => {
    setCardmarketBusy(order.id);
    try {
      const res = await fetch(`/api/admin/orders/${order.id}/cardmarket/line`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ itemId, status }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        addToast({ title: 'Cardmarket', description: data.error || 'Could not update the card', variant: 'destructive' });
        return;
      }
      await refreshCardmarketOrder(order.id);
    } catch {
      addToast({ title: 'Cardmarket', description: 'Could not update the card', variant: 'destructive' });
    } finally {
      setCardmarketBusy(null);
    }
  };

  const handleUploadInvoice = async (order: Order, file: File) => {
    const ready = await prepareBuyList(order);
    if (!ready) return false;
    const body = new FormData();
    body.set('file', file);
    try {
      const res = await fetch(`/api/admin/orders/${order.id}/cardmarket/invoice`, { method: 'POST', body });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        addToast({ title: 'Cardmarket', description: data.error || 'Could not save the invoice', variant: 'destructive' });
        return false;
      }
      addToast({ title: 'Cardmarket', description: 'Invoice saved on this order.' });
      await refreshCardmarketOrder(order.id);
      return true;
    } catch {
      addToast({ title: 'Cardmarket', description: 'Could not save the invoice', variant: 'destructive' });
      return false;
    }
  };

  const handleSaveProductUrl = async (orderId: string, itemId: string, productUrl: string) => {
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/cardmarket/product-url`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ itemId, productUrl: productUrl.trim() || null }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        addToast({
          title: 'Cardmarket',
          description: data.error || 'Could not save the product link',
          variant: 'destructive',
        });
        return false;
      }
      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId
            ? {
                ...o,
                items: o.items.map((i) =>
                  i.id === itemId ? { ...i, cardmarketProductUrl: data.cardmarketProductUrl } : i
                ),
              }
            : o
        )
      );
      addToast({
        title: 'Cardmarket',
        description: data.cardmarketProductUrl ? 'Product link saved.' : 'Product link removed.',
      });
      return true;
    } catch {
      addToast({ title: 'Cardmarket', description: 'Could not save the product link', variant: 'destructive' });
      return false;
    }
  };

  const [trackingInputs, setTrackingInputs] = useState<Record<string, { number: string; url: string }>>({});

  const trackingDraft = (orderId: string) => {
    const order = orders.find((o) => o.id === orderId);
    const draft = trackingInputs[orderId];
    return {
      trackingNumber: (draft?.number ?? order?.trackingNumber ?? '').trim() || null,
      trackingUrl: (draft?.url ?? order?.trackingUrl ?? '').trim() || null,
    };
  };

  const handleStatusUpdate = async (orderId: string, newStatus: string, withTracking = false) => {
    setUpdatingOrder(orderId);
    try {
      const body: Record<string, string | null> = { status: newStatus };
      if (withTracking) Object.assign(body, trackingDraft(orderId));
      const res = await fetch(`/api/admin/orders/${orderId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      const data = await res.json();

      if (!res.ok) {
        addToast({
          title: 'Error',
          description: data.error || 'Failed to update order',
          variant: 'destructive',
        });
        return;
      }

      setOrders(orders.map(o => o.id === orderId ? { ...o, ...data.order } : o));
      const label = statusConfig[newStatus]?.label ?? newStatus;
      const savedNumber = typeof body.trackingNumber === 'string' ? body.trackingNumber : null;
      addToast({
        title: 'Order updated',
        description: savedNumber ? `${label}. Tracking ${savedNumber} saved.` : `Status set to ${label}.`,
      });
      router.refresh();
    } catch (error) {
      console.error('Error updating order:', error);
      addToast({
        title: 'Error',
        description: 'Failed to update order',
        variant: 'destructive',
      });
    } finally {
      setUpdatingOrder(null);
    }
  };

  const handleTrackingUpdate = async (orderId: string) => {
    const tracking = trackingDraft(orderId);

    setUpdatingOrder(orderId);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(tracking),
      });

      const data = await res.json();

      if (!res.ok) {
        addToast({
          title: 'Error',
          description: data.error || 'Failed to update tracking',
          variant: 'destructive',
        });
        return;
      }

      setOrders(orders.map(o => o.id === orderId ? { ...o, ...data.order } : o));
      addToast({
        title: 'Success',
        description: 'Tracking information updated',
      });
      router.refresh();
    } catch (error) {
      console.error('Error updating tracking:', error);
      addToast({
        title: 'Error',
        description: 'Failed to update tracking',
        variant: 'destructive',
      });
    } finally {
      setUpdatingOrder(null);
    }
  };

  const filteredOrders =
    filterStatus === 'ALL'
      ? orders
      : filterStatus === 'CARDMARKET'
        ? orders.filter(
            (o) =>
              o.fulfillmentChannel === 'CARDMARKET' ||
              (!o.assignedShopId && (o.status === 'PENDING' || o.status === 'PROCESSING'))
          )
        : orders.filter((o) => o.status === filterStatus);

  const orderStats = {
    total: orders.length,
    pending: orders.filter(o => o.status === 'PENDING').length,
    processing: orders.filter(o => o.status === 'PROCESSING').length,
    shipped: orders.filter(o => o.status === 'SHIPPED').length,
    delivered: orders.filter(o => o.status === 'DELIVERED').length,
  };

  const showBuyList = () => {
    setFilterStatus('CARDMARKET');
    const next = orders.find(
      (order) =>
        !order.assignedShopId &&
        (order.status === 'PENDING' || order.status === 'PROCESSING') &&
        !order.cardmarketPaidAt
    );
    if (next) setExpandedOrder(next.id);
  };

  return (
    <div className="space-y-5">
      <BuyingDeskCard orders={orders} onShowBuyList={showBuyList} />

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {[
          ['Total Orders', orderStats.total],
          ['Pending', orderStats.pending],
          ['Processing', orderStats.processing],
          ['Shipped', orderStats.shipped],
          ['Delivered', orderStats.delivered],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border border-white/10 bg-[#0c0c14] px-4 py-3">
            <p className="text-sm text-[#9a9ab8]">{label}</p>
            <p className="text-2xl font-semibold text-white">{value}</p>
          </div>
        ))}
      </div>

      <div className="flex gap-2 flex-wrap">
        {['ALL', 'PENDING', 'PROCESSING', 'CARDMARKET', 'SHIPPED', 'DELIVERED'].map((status) => (
          <button
            key={status}
            onClick={() => setFilterStatus(status)}
            className={`rounded-full px-4 py-1.5 text-xs font-semibold tracking-wide ${
              filterStatus === status
                ? 'bg-[#ec4899] text-white'
                : 'border border-white/15 bg-transparent text-[#c8c8e0] hover:text-white'
            }`}
          >
            {status}
          </button>
        ))}
      </div>

      {/* Orders List */}
      {filteredOrders.length === 0 ? (
        <div className="bg-[#1e1e55] border border-[rgba(255,255,255,0.15)] shadow-lg rounded-2xl p-12 text-center">
          <Package className="w-12 h-12 text-gray-600 mx-auto mb-4" />
          <p className="text-[#8888aa]">No orders found</p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredOrders.map((order) => {
            const status = statusConfig[order.status] || statusConfig.PENDING;
            const isExpanded = expandedOrder === order.id;

            return (
              <div
                key={order.id}
                data-pullforge-order-id={order.id}
                className="rounded-2xl border border-white/10 bg-[#0c0c14] overflow-hidden"
              >
                <div className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
                  <button
                    type="button"
                    className="text-left"
                    onClick={() => setExpandedOrder(isExpanded ? null : order.id)}
                  >
                    <p className="text-sm text-[#9a9ab8]">#{order.id.slice(-8).toUpperCase()}</p>
                    <p className="text-xl font-semibold text-white">{order.shippingName}</p>
                    <p className="text-sm text-[#9a9ab8]">{order.shippingCity}</p>
                  </button>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-full px-3 py-1 text-xs font-semibold ${status.color}`}>
                      {status.label}
                    </span>
                    {(order.fulfillmentChannel === 'CARDMARKET' || (!order.assignedShopId && (order.status === 'PENDING' || order.status === 'PROCESSING'))) && (
                      <span className="rounded-full border border-[#ec4899]/60 px-3 py-1 text-xs font-semibold text-[#f9a8d4]">
                        CARDMARKET
                      </span>
                    )}
                    <CardmarketRowActions
                      order={order}
                      adminId={adminId}
                      busy={cardmarketBusy === order.id}
                      onClaim={(action) => void handleClaim(order, action)}
                    />
                    <button
                      type="button"
                      className="rounded-lg border border-white/15 px-3 py-2 text-sm text-white hover:bg-white/10"
                      onClick={() => setExpandedOrder(isExpanded ? null : order.id)}
                    >
                      {isExpanded ? 'Hide' : order.assignedShopId ? 'Open order' : 'Open buy list'}
                    </button>
                  </div>
                </div>

                {/* Expanded Details */}
                {isExpanded && (
                  <div className="border-t border-white/10 p-4 space-y-4">
                    {(order.status === 'PENDING' ||
                      order.status === 'PROCESSING' ||
                      order.fulfillmentChannel === 'CARDMARKET') && (
                      <CardmarketOrderDetails
                        order={order}
                        adminId={adminId}
                        busy={cardmarketBusy === order.id}
                        onAction={(action) => void handleCardmarketAction(order, action)}
                        onClaim={(action) => void handleClaim(order, action)}
                        onLineStatus={(itemId, status) => void handleLineStatus(order, itemId, status)}
                        onSaveProductUrl={(itemId, url) => handleSaveProductUrl(order.id, itemId, url)}
                        onUploadInvoice={(file) => handleUploadInvoice(order, file)}
                      />
                    )}

                    {(order.cardmarketPaidAt || order.status === 'SHIPPED' || order.status === 'DELIVERED' || order.assignedShopId) && (
                    <div className="rounded-xl border border-white/10 bg-[#100d22] p-4">
                      <h4 className="mb-3 font-semibold text-white">Ship customer order</h4>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => void handleStatusUpdate(order.id, 'SHIPPED', true)}
                          disabled={order.status === 'SHIPPED' || updatingOrder === order.id}
                          className="rounded-lg border border-white/15 px-3 py-2 text-sm text-white disabled:opacity-50"
                        >
                          Shipped
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleStatusUpdate(order.id, 'DELIVERED')}
                          disabled={order.status === 'DELIVERED' || updatingOrder === order.id}
                          className="rounded-lg border border-white/15 px-3 py-2 text-sm text-white disabled:opacity-50"
                        >
                          Delivered
                        </button>
                      </div>
                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        <input
                          type="text"
                          placeholder="Tracking number"
                          value={trackingInputs[order.id]?.number ?? order.trackingNumber ?? ''}
                          onChange={(e) => setTrackingInputs(prev => ({
                            ...prev,
                            [order.id]: {
                              number: e.target.value,
                              url: prev[order.id]?.url ?? order.trackingUrl ?? '',
                            },
                          }))}
                          className="rounded-lg border border-white/10 bg-[#12123a] px-3 py-2 text-sm text-white"
                        />
                        <input
                          type="url"
                          placeholder="Tracking link"
                          value={trackingInputs[order.id]?.url ?? order.trackingUrl ?? ''}
                          onChange={(e) => setTrackingInputs(prev => ({
                            ...prev,
                            [order.id]: {
                              number: prev[order.id]?.number ?? order.trackingNumber ?? '',
                              url: e.target.value,
                            },
                          }))}
                          className="rounded-lg border border-white/10 bg-[#12123a] px-3 py-2 text-sm text-white"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleTrackingUpdate(order.id)}
                        disabled={updatingOrder === order.id}
                        className="mt-3 rounded-lg bg-[#8b5cf6] px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                      >
                        Save tracking
                      </button>
                    </div>
                    )}

                    <p className="text-sm text-[#9a9ab8]">
                      {order.user.email}
                      {order.shippingEmail ? ` · ${order.shippingEmail}` : ''}
                    </p>

                    {/* Order Notes */}
                    {order.notes && (
                      <div className="bg-[#100d22] border border-[rgba(255,255,255,0.12)] shadow-md rounded-xl p-4">
                        <h4 className="font-semibold text-white mb-2">Customer Notes</h4>
                        <p className="text-sm text-[#8888aa]">{order.notes}</p>
                      </div>
                    )}

                    {/* Shop Notes */}
                    {order.shopNotes && (
                      <div className="bg-[#100d22] shadow-md rounded-xl p-4 border border-purple-500/30">
                        <h4 className="font-semibold text-purple-400 mb-2">Shop Notes</h4>
                        <p className="text-sm text-[#8888aa]">{order.shopNotes}</p>
                      </div>
                    )}

                    {/* Order Items */}
                    {(order.assignedShopId || (order.status !== 'PENDING' && order.status !== 'PROCESSING' && order.fulfillmentChannel !== 'CARDMARKET')) && (
                    <div className="bg-[#100d22] border border-[rgba(255,255,255,0.12)] shadow-md rounded-xl p-4">
                      <h4 className="font-semibold text-white mb-3">Order Items ({order.items.length})</h4>
                      <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-10 gap-2">
                        {order.items.map((item) => (
                          <div key={item.id} className="relative group">
                            <div className="relative aspect-[63/88] rounded-lg overflow-hidden border border-[rgba(255,255,255,0.06)]">
                              {item.cardImage ? (
                                <Image
                                  src={item.cardImage}
                                  alt={item.cardName}
                                  fill
                                  sizes="80px"
                                  className="object-cover"
                                  // Scryfall rejects the image optimizer's default User-Agent, so the
                                  // browser has to load the card picture itself.
                                  unoptimized
                                />
                              ) : (
                                <div className="w-full h-full bg-[#12123a] flex items-center justify-center">
                                  <span className="text-[8px] text-gray-600">?</span>
                                </div>
                              )}
                            </div>
                            <p className="text-[10px] text-[#8888aa] truncate mt-1" title={item.cardName}>
                              {item.cardName}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                    )}

                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}











