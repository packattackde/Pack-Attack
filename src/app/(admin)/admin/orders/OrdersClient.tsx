'use client';

import { useCallback, useState } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import {
  BuyingDeskCard,
  CardmarketOrderDetails,
  CardmarketRowActions,
  type CardmarketAction,
  type ClaimAction,
} from './CardmarketPanels';
import {
  Package,
  Truck,
  CheckCircle,
  Clock,
  XCircle,
  ChevronDown,
  ChevronUp,
  MapPin,
  Mail,
  User,
  Coins,
  Euro,
  Store,
  Link2,
  Save,
  ShoppingCart,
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
  shops,
  adminId,
}: {
  orders: Order[];
  shops: Shop[];
  adminId: string;
}) {
  const router = useRouter();
  const { addToast } = useToast();
  const [orders, setOrders] = useState(initialOrders);
  const [expandedOrder, setExpandedOrder] = useState<string | null>(null);
  const [updatingOrder, setUpdatingOrder] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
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

  const handleClaim = async (order: Order, action: ClaimAction) => {
    setCardmarketBusy(order.id);
    try {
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

  const handleShopAssignment = async (orderId: string, shopId: string | null) => {
    setUpdatingOrder(orderId);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assignedShopId: shopId }),
      });

      const data = await res.json();

      if (!res.ok) {
        addToast({
          title: 'Error',
          description: data.error || 'Failed to assign order',
          variant: 'destructive',
        });
        return;
      }

      setOrders(orders.map(o => o.id === orderId ? { ...o, ...data.order } : o));
      addToast({
        title: 'Success',
        description: shopId ? 'Order assigned to shop' : 'Order unassigned from shop',
      });
      router.refresh();
    } catch (error) {
      console.error('Error assigning order:', error);
      addToast({
        title: 'Error',
        description: 'Failed to assign order',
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
        ? orders.filter((o) => o.fulfillmentChannel === 'CARDMARKET')
        : orders.filter((o) => o.status === filterStatus);

  const orderStats = {
    total: orders.length,
    pending: orders.filter(o => o.status === 'PENDING').length,
    processing: orders.filter(o => o.status === 'PROCESSING').length,
    shipped: orders.filter(o => o.status === 'SHIPPED').length,
    delivered: orders.filter(o => o.status === 'DELIVERED').length,
  };

  return (
    <div className="space-y-6">
      <BuyingDeskCard orders={orders} onShowQueue={() => setFilterStatus('CARDMARKET')} />

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <div className="bg-[#100d22] border border-[rgba(255,255,255,0.12)] shadow-md rounded-xl p-4">
          <p className="text-sm text-[#8888aa]">Total Orders</p>
          <p className="text-2xl font-bold text-white">{orderStats.total}</p>
        </div>
        <div className="bg-[#100d22] border border-[rgba(255,255,255,0.12)] shadow-md rounded-xl p-4">
          <p className="text-sm text-yellow-400">Pending</p>
          <p className="text-2xl font-bold text-white">{orderStats.pending}</p>
        </div>
        <div className="bg-[#100d22] border border-[rgba(255,255,255,0.12)] shadow-md rounded-xl p-4">
          <p className="text-sm text-[#ff2ea6]">Processing</p>
          <p className="text-2xl font-bold text-white">{orderStats.processing}</p>
        </div>
        <div className="bg-[#100d22] border border-[rgba(255,255,255,0.12)] shadow-md rounded-xl p-4">
          <p className="text-sm text-purple-400">Shipped</p>
          <p className="text-2xl font-bold text-white">{orderStats.shipped}</p>
        </div>
        <div className="bg-[#100d22] border border-[rgba(255,255,255,0.12)] shadow-md rounded-xl p-4">
          <p className="text-sm text-[#E879F9]">Delivered</p>
          <p className="text-2xl font-bold text-white">{orderStats.delivered}</p>
        </div>
      </div>

      {/* Filter */}
      <div className="flex gap-2 flex-wrap">
        {['ALL', 'PENDING', 'PROCESSING', 'CARDMARKET', 'SHIPPED', 'DELIVERED', 'CANCELLED'].map((status) => (
          <button
            key={status}
            onClick={() => setFilterStatus(status)}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
              filterStatus === status
                ? 'bg-[#ff2ea6] text-white'
                : 'bg-[#100d22] border border-[rgba(255,255,255,0.12)] shadow-md text-[#8888aa] hover:text-white'
            }`}
          >
            {status === 'ALL'
              ? 'All Orders'
              : status === 'CARDMARKET'
                ? 'Cardmarket'
                : statusConfig[status]?.label || status}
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
            const StatusIcon = status.icon;
            const isExpanded = expandedOrder === order.id;

            return (
              <div
                key={order.id}
                data-pullforge-order-id={order.id}
                className="bg-[#1e1e55] border border-[rgba(255,255,255,0.15)] shadow-lg rounded-xl overflow-hidden"
              >
                {/* Order Header */}
                <div className="p-4">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                    <div
                      className="flex items-center gap-4 flex-1 cursor-pointer hover:opacity-90"
                      onClick={() => setExpandedOrder(isExpanded ? null : order.id)}
                    >
                      <div className={`p-2 rounded-lg ${status.color}`}>
                        <StatusIcon className="w-5 h-5" />
                      </div>
                      <div>
                        <p className="font-semibold text-white">Order #{order.id.slice(-8).toUpperCase()}</p>
                        <p className="text-sm text-[#8888aa]">
                          {new Date(order.createdAt).toLocaleDateString('de-DE', {
                            year: 'numeric',
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-4">
                      <div className="text-right">
                        <p className="text-sm text-[#8888aa]">{order.items.length} items</p>
                        <p className="font-semibold text-white">{order.shippingName}</p>
                      </div>
                      {order.assignedShop && (
                        <div className="px-3 py-1 rounded-full text-xs font-medium bg-purple-500/20 text-purple-400 flex items-center gap-1">
                          <Store className="w-3 h-3" />
                          {order.assignedShop.name}
                        </div>
                      )}
                      {order.fulfillmentChannel === 'CARDMARKET' && (
                        <div className="px-3 py-1 rounded-full text-xs font-medium bg-sky-500/20 text-sky-300 flex items-center gap-1">
                          <ShoppingCart className="w-3 h-3" />
                          Cardmarket
                        </div>
                      )}
                      <div className={`px-3 py-1 rounded-full text-sm font-medium ${status.color}`}>
                        {status.label}
                      </div>
                      {isExpanded ? (
                        <ChevronUp className="w-5 h-5 text-[#8888aa]" />
                      ) : (
                        <ChevronDown className="w-5 h-5 text-[#8888aa]" />
                      )}
                    </div>

                    {/* Cardmarket actions — always visible on row */}
                    <div
                      className="flex flex-wrap items-center gap-2 border-t border-[rgba(255,255,255,0.06)] pt-3 lg:border-t-0 lg:pt-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <CardmarketRowActions
                        order={order}
                        adminId={adminId}
                        busy={cardmarketBusy === order.id}
                        onAction={(action) => void handleCardmarketAction(order, action)}
                        onClaim={(action) => void handleClaim(order, action)}
                      />
                      <button
                        type="button"
                        onClick={() => void handleStatusUpdate(order.id, 'SHIPPED', true)}
                        disabled={order.status === 'SHIPPED' || updatingOrder === order.id}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all disabled:opacity-50 ${
                          order.status === 'SHIPPED'
                            ? 'text-purple-400 bg-purple-400/10 ring-2 ring-offset-2 ring-offset-[#1e1e55]'
                            : 'bg-[#100d22] border border-[rgba(255,255,255,0.12)] hover:bg-white/10 text-[#c4c4e0]'
                        }`}
                      >
                        Shipped
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleStatusUpdate(order.id, 'DELIVERED')}
                        disabled={order.status === 'DELIVERED' || updatingOrder === order.id}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all disabled:opacity-50 ${
                          order.status === 'DELIVERED'
                            ? 'text-[#E879F9] bg-[#ff2ea6]/10 ring-2 ring-offset-2 ring-offset-[#1e1e55]'
                            : 'bg-[#100d22] border border-[rgba(255,255,255,0.12)] hover:bg-white/10 text-[#c4c4e0]'
                        }`}
                      >
                        Delivered
                      </button>
                      <input
                        type="text"
                        placeholder="Tracking number (optional)"
                        aria-label="Tracking number, optional"
                        value={trackingInputs[order.id]?.number ?? order.trackingNumber ?? ''}
                        onChange={(e) => setTrackingInputs(prev => ({
                          ...prev,
                          [order.id]: {
                            number: e.target.value,
                            url: prev[order.id]?.url ?? order.trackingUrl ?? '',
                          },
                        }))}
                        className="bg-[#12123a] border border-[rgba(255,255,255,0.06)] text-white rounded-lg px-3 py-1.5 text-xs w-44 focus:ring-2 focus:ring-[#ff2ea6] focus:border-transparent"
                      />
                      <button
                        type="button"
                        onClick={() => void handleTrackingUpdate(order.id)}
                        disabled={updatingOrder === order.id}
                        className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[#100d22] border border-[rgba(255,255,255,0.12)] hover:bg-white/10 text-[#c4c4e0] disabled:opacity-50"
                      >
                        Save tracking
                      </button>
                    </div>
                  </div>
                </div>

                {/* Expanded Details */}
                {isExpanded && (
                  <div className="border-t border-[rgba(255,255,255,0.06)] p-4 space-y-4">
                    <div className="grid md:grid-cols-2 gap-4">
                      {/* Customer Info */}
                      <div className="bg-[#100d22] border border-[rgba(255,255,255,0.12)] shadow-md rounded-xl p-4">
                        <h4 className="font-semibold text-white mb-3 flex items-center gap-2">
                          <User className="w-4 h-4 text-[#ff2ea6]" />
                          Customer
                        </h4>
                        <div className="space-y-2 text-sm">
                          <p className="text-[#8888aa]">
                            <span className="text-gray-500">Account:</span> {order.user.email}
                          </p>
                          {order.user.name && (
                            <p className="text-[#8888aa]">
                              <span className="text-gray-500">Name:</span> {order.user.name}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Shipping Info */}
                      <div className="bg-[#100d22] border border-[rgba(255,255,255,0.12)] shadow-md rounded-xl p-4">
                        <h4 className="font-semibold text-white mb-3 flex items-center gap-2">
                          <MapPin className="w-4 h-4 text-[#ff2ea6]" />
                          Shipping Address
                        </h4>
                        <div className="space-y-1 text-sm text-[#8888aa]">
                          <p>{order.shippingName}</p>
                          <p>{order.shippingAddress}</p>
                          <p>{order.shippingZip} {order.shippingCity}</p>
                          <p>{order.shippingCountry}</p>
                          <p className="flex items-center gap-1 mt-2">
                            <Mail className="w-3 h-3" />
                            {order.shippingEmail}
                          </p>
                          {/* Shipping Payment */}
                          <div className={`flex items-center gap-2 mt-3 pt-3 border-t border-[rgba(255,255,255,0.06)] ${
                            order.shippingMethod === 'COINS' ? 'text-amber-400' : 'text-[#E879F9]'
                          }`}>
                            {order.shippingMethod === 'COINS' ? (
                              <>
                                <Coins className="w-4 h-4" />
                                <span className="font-medium">Paid: {order.shippingCost?.toFixed(2) || '5.00'} coins</span>
                              </>
                            ) : (
                              <>
                                <Euro className="w-4 h-4" />
                                <span className="font-medium">Paid: {order.shippingCost?.toFixed(2) || '5.00'} €</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>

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

                    {/* Shop Assignment */}
                    <div className="bg-[#100d22] border border-[rgba(255,255,255,0.12)] shadow-md rounded-xl p-4">
                      <h4 className="font-semibold text-white mb-3 flex items-center gap-2">
                        <Store className="w-4 h-4 text-purple-400" />
                        Shop Assignment
                      </h4>
                      <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center">
                        <select
                          value={order.assignedShopId || ''}
                          onChange={(e) => handleShopAssignment(order.id, e.target.value || null)}
                          disabled={updatingOrder === order.id}
                          className="bg-[#12123a] border border-[rgba(255,255,255,0.06)] text-white rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-purple-500 focus:border-transparent w-full sm:w-auto"
                        >
                          <option value="">-- Not Assigned --</option>
                          {shops.map((shop) => (
                            <option key={shop.id} value={shop.id}>
                              {shop.name} ({shop.owner.email})
                            </option>
                          ))}
                        </select>
                        {order.assignedShop && (
                          <div className="flex items-center gap-2 text-sm">
                            <span className="text-[#8888aa]">Assigned to:</span>
                            <span className="text-purple-400 font-medium">{order.assignedShop.name}</span>
                            {order.assignedAt && (
                              <span className="text-gray-500 text-xs">
                                on {new Date(order.assignedAt).toLocaleDateString('de-DE')}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Tracking Information */}
                    <div className="bg-[#100d22] border border-[rgba(255,255,255,0.12)] shadow-md rounded-xl p-4">
                      <h4 className="font-semibold text-white mb-3 flex items-center gap-2">
                        <Link2 className="w-4 h-4 text-[#E879F9]" />
                        Tracking Information
                      </h4>
                      <div className="grid sm:grid-cols-2 gap-3">
                        <div>
                          <label className="text-xs text-[#8888aa] mb-1 block">Tracking Number</label>
                          <input
                            type="text"
                            placeholder="e.g. 1Z999AA10123456784"
                            value={trackingInputs[order.id]?.number ?? order.trackingNumber ?? ''}
                            onChange={(e) => setTrackingInputs(prev => ({
                              ...prev,
                              [order.id]: { 
                                number: e.target.value, 
                                url: prev[order.id]?.url ?? order.trackingUrl ?? '' 
                              }
                            }))}
                            className="bg-[#12123a] border border-[rgba(255,255,255,0.06)] text-white rounded-lg px-3 py-2 text-sm w-full focus:ring-2 focus:ring-[#ff2ea6] focus:border-transparent"
                          />
                        </div>
                        <div>
                          <label className="text-xs text-[#8888aa] mb-1 block">Tracking URL</label>
                          <input
                            type="url"
                            placeholder="e.g. https://tracking.dhl.de/..."
                            value={trackingInputs[order.id]?.url ?? order.trackingUrl ?? ''}
                            onChange={(e) => setTrackingInputs(prev => ({
                              ...prev,
                              [order.id]: { 
                                number: prev[order.id]?.number ?? order.trackingNumber ?? '', 
                                url: e.target.value 
                              }
                            }))}
                            className="bg-[#12123a] border border-[rgba(255,255,255,0.06)] text-white rounded-lg px-3 py-2 text-sm w-full focus:ring-2 focus:ring-[#ff2ea6] focus:border-transparent"
                          />
                        </div>
                      </div>
                      <button
                        onClick={() => handleTrackingUpdate(order.id)}
                        disabled={updatingOrder === order.id}
                        className="mt-3 px-4 py-2 bg-[#8b5cf6] hover:bg-[#7c3aed] disabled:opacity-50 text-white rounded-lg text-sm font-medium flex items-center gap-2 transition-colors"
                      >
                        <Save className="w-4 h-4" />
                        Save Tracking Info
                      </button>
                      {order.trackingUrl && (
                        <a 
                          href={order.trackingUrl} 
                          target="_blank" 
                          rel="noopener noreferrer"
                          className="mt-2 text-sm text-[#E879F9] hover:text-[#f0abfc] inline-flex items-center gap-1"
                        >
                          <Link2 className="w-3 h-3" />
                          View Tracking
                        </a>
                      )}
                    </div>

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

                    {/* Status Update */}
                    <div className="flex items-center justify-between pt-4 border-t border-[rgba(255,255,255,0.06)]">
                      <p className="text-sm text-[#8888aa]">Update Status:</p>
                      <div className="flex gap-2 flex-wrap">
                        {['PENDING', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED'].map((s) => {
                          const cfg = statusConfig[s];
                          return (
                            <button
                              key={s}
                              onClick={() => handleStatusUpdate(order.id, s, s === 'SHIPPED')}
                              disabled={order.status === s || updatingOrder === order.id}
                              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all disabled:opacity-50 ${
                                order.status === s
                                  ? cfg.color + ' ring-2 ring-offset-2 ring-offset-gray-900'
                                  : 'bg-[#100d22] border border-[rgba(255,255,255,0.12)] shadow-md hover:bg-white/10 text-[#8888aa]'
                              }`}
                            >
                              {cfg.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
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











