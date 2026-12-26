'use client';

import { useState } from 'react';
import Image from 'next/image';
import { Check, Copy, ExternalLink, Hand, ShoppingCart, Upload } from 'lucide-react';
import {
  allLinesBought,
  buyingDeskCardmarketUrl,
  buyingDeskCartUrl,
  buyingDeskLanguage,
  buyingDeskState,
  type BuyingDeskState,
} from '@/lib/cardmarket-buying-desk';

export type CardmarketOrderItem = {
  id: string;
  cardName: string;
  cardImage: string | null;
  sourceGame: string | null;
  setName: string | null;
  setCode: string | null;
  collectorNumber: string | null;
  language: string | null;
  cardmarketProductUrl: string | null;
  cardmarketBuyStatus: string | null;
};

export type CardmarketOrder = BuyingDeskOrderFields & {
  id: string;
  status: string;
  assignedShopId: string | null;
  fulfillmentChannel: 'SHOP' | 'CARDMARKET' | null;
  shippingName: string;
  shippingAddress: string;
  shippingCity: string;
  shippingZip: string;
  shippingCountry: string;
  cardmarketClaimedById: string | null;
  cardmarketClaimedByName: string | null;
  cardmarketInvoiceName: string | null;
  cardmarketInvoiceUploadedAt: string | null;
  items: CardmarketOrderItem[];
};

type BuyingDeskOrderFields = {
  cardmarketQueuedAt: string | null;
  cardmarketPreparedAt: string | null;
  cardmarketPaidAt: string | null;
  cardmarketClaimedAt: string | null;
};

export type CardmarketAction = 'send' | 'paid' | 'reset';
export type ClaimAction = 'claim' | 'release' | 'takeover';

function isBuyOrder(order: CardmarketOrder): boolean {
  return (
    !order.assignedShopId &&
    !order.cardmarketPaidAt &&
    (order.status === 'PENDING' || order.status === 'PROCESSING')
  );
}

function deskSummary(orders: CardmarketOrder[]): string {
  const open = orders.filter(isBuyOrder);
  const waiting = open.filter((order) => {
    const state = buyingDeskState(order);
    return state === 'idle' || state === 'waiting';
  }).length;
  const claimed = open.filter((order) => order.cardmarketClaimedByName);
  const claimedBit =
    claimed.length === 1
      ? `, 1 claimed by ${claimed[0].cardmarketClaimedByName}`
      : claimed.length > 1
        ? `, ${claimed.length} claimed`
        : '';
  if (open.length === 0) return 'No Cardmarket orders waiting';
  return `${waiting} order${waiting === 1 ? '' : 's'} waiting${claimedBit}`;
}

export function BuyingDeskCard({
  orders,
  onShowBuyList,
}: {
  orders: CardmarketOrder[];
  onShowBuyList: () => void;
}) {
  const cartOrder = orders.find((order) => isBuyOrder(order) && order.items.length > 0);

  return (
    <div className="rounded-2xl border border-white/10 bg-[#0c0c14] px-4 py-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="text-lg font-semibold text-white flex items-center gap-2">
          Buying desk
          <span className="inline-block h-2 w-2 rounded-full bg-emerald-400" aria-hidden />
        </p>
        <p className="text-sm text-[#9a9ab8]">{deskSummary(orders)}</p>
        <p className="mt-1 text-sm text-white">Claim an order before you buy. The other admins will see your name on it.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onShowBuyList}
          className="inline-flex items-center gap-2 rounded-lg bg-[#2563eb] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1d4ed8]"
        >
          Show buy list
          <ExternalLink className="h-4 w-4" />
        </button>
        <a
          href={buyingDeskCartUrl(cartOrder?.items ?? [])}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-lg bg-[#2563eb] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1d4ed8]"
        >
          <ShoppingCart className="h-4 w-4" />
          Open Cardmarket cart
        </a>
      </div>
    </div>
  );
}

export function CardmarketRowActions({
  order,
  adminId,
  busy,
  onClaim,
}: {
  order: CardmarketOrder;
  adminId: string;
  busy: boolean;
  onClaim: (action: ClaimAction) => void;
}) {
  if (!isBuyOrder(order) && buyingDeskState(order) !== 'paid') return null;
  if (order.assignedShopId) return null;

  const mine = order.cardmarketClaimedById === adminId;
  const state = buyingDeskState(order);

  if (state === 'paid') {
    return <span className="text-sm text-emerald-300">Paid</span>;
  }

  if (!order.cardmarketClaimedById) {
    return (
      <button
        type="button"
        disabled={busy}
        onClick={() => onClaim('claim')}
        className="rounded-lg bg-[#2563eb] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50"
      >
        Claim this order
      </button>
    );
  }

  if (mine) {
    return <span className="text-sm font-medium text-[#f9a8d4]">Claimed by you</span>;
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span className="text-sm text-[#f9a8d4]">Claimed by {order.cardmarketClaimedByName}</span>
      <button
        type="button"
        disabled={busy}
        onClick={() => onClaim('takeover')}
        className="rounded-lg border border-white/15 px-3 py-1.5 text-sm text-white hover:bg-white/10 disabled:opacity-50"
      >
        Take over
      </button>
    </span>
  );
}

export function CardmarketOrderDetails({
  order,
  adminId,
  busy,
  onAction,
  onClaim,
  onLineStatus,
  onSaveProductUrl,
  onUploadInvoice,
}: {
  order: CardmarketOrder;
  adminId: string;
  busy: boolean;
  onAction: (action: CardmarketAction) => void;
  onClaim: (action: ClaimAction) => void;
  onLineStatus: (itemId: string, status: 'bought' | 'missing' | null) => void;
  onSaveProductUrl: (itemId: string, productUrl: string) => Promise<boolean>;
  onUploadInvoice: (file: File) => Promise<boolean>;
}) {
  const state = buyingDeskState(order);
  const mine = order.cardmarketClaimedById === adminId;
  const [linkFor, setLinkFor] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [uploading, setUploading] = useState(false);
  const [copied, setCopied] = useState(false);

  const open = order.status === 'PENDING' || order.status === 'PROCESSING' || state !== 'idle';
  if (order.assignedShopId || !open) return null;

  const address = [
    order.shippingName,
    order.shippingAddress,
    `${order.shippingZip} ${order.shippingCity}`.trim(),
    order.shippingCountry,
  ]
    .filter(Boolean)
    .join('\n');

  const languages = [...new Set(order.items.map((item) => buyingDeskLanguage(item.language)))];
  const canMark = mine && state !== 'paid' && state !== 'idle';
  const canPay =
    state !== 'paid' &&
    mine &&
    !!order.cardmarketInvoiceUploadedAt &&
    allLinesBought(order.items);

  const copyAddress = async () => {
    await navigator.clipboard.writeText(address);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="rounded-2xl border border-[#3b4cca]/50 bg-[#0b1020] p-4 space-y-4">
      <h4 className="text-base font-semibold text-white">Buy list</h4>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-[#9a9ab8]">Seller rules</span>
        {['Germany', '100+ sales', 'Near Mint+', ...languages].map((rule) => (
          <span key={rule} className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[#e8e8f4]">
            {rule}
          </span>
        ))}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-xs text-[#9a9ab8]">Ship-to address</p>
          <p className="mt-1 text-sm text-white whitespace-pre-line">{address}</p>
        </div>
        <button
          type="button"
          onClick={() => void copyAddress()}
          className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm text-white hover:bg-white/10"
        >
          <Copy className="h-4 w-4" />
          {copied ? 'Copied' : 'Copy address'}
        </button>
      </div>

      <div className="divide-y divide-white/10 rounded-xl border border-white/10">
        {order.items.map((item) => {
          const printing = [item.setName, item.collectorNumber ? item.collectorNumber : null]
            .filter(Boolean)
            .join(' · ');
          const bought = item.cardmarketBuyStatus === 'bought';
          const missing = item.cardmarketBuyStatus === 'missing';
          return (
            <div key={item.id} className="flex flex-col gap-3 p-3 lg:flex-row lg:items-center">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <div className="relative h-14 w-10 shrink-0 overflow-hidden rounded-md bg-[#16162a]">
                  {item.cardImage ? (
                    <Image src={item.cardImage} alt="" fill sizes="40px" className="object-cover" unoptimized />
                  ) : null}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-white">{item.cardName}</p>
                  <p className="truncate text-xs text-[#9a9ab8]">{printing || 'Set not stored'}</p>
                </div>
              </div>
              <p className="w-24 shrink-0 text-sm text-[#d4d4ea]">{buyingDeskLanguage(item.language)}</p>
              <a
                href={buyingDeskCardmarketUrl(item)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm text-white hover:bg-white/10"
              >
                Open on Cardmarket
                <ExternalLink className="h-4 w-4" />
              </a>
              <div className="flex items-center gap-3 lg:w-36 lg:justify-end">
                <label className={`inline-flex items-center gap-2 text-sm ${canMark ? 'text-white' : 'text-[#777792]'}`}>
                  <input
                    type="checkbox"
                    checked={bought}
                    disabled={!canMark || busy}
                    onChange={() => onLineStatus(item.id, bought ? null : 'bought')}
                    className="h-4 w-4 rounded border-white/30 bg-transparent accent-[#ec4899]"
                  />
                  Bought
                </label>
                <button
                  type="button"
                  disabled={!canMark || busy}
                  onClick={() => onLineStatus(item.id, missing ? null : 'missing')}
                  className={`text-xs ${missing ? 'text-amber-300' : 'text-[#9a9ab8]'} disabled:opacity-40`}
                >
                  {missing ? 'Not found' : 'Missing'}
                </button>
              </div>
              <button
                type="button"
                className="text-xs text-[#9a9ab8] hover:text-white"
                onClick={() => {
                  setLinkFor(linkFor === item.id ? null : item.id);
                  setDraft(item.cardmarketProductUrl ?? '');
                }}
              >
                Link
              </button>
              {linkFor === item.id && (
                <div className="flex w-full gap-2 lg:basis-full">
                  <input
                    type="url"
                    value={draft}
                    placeholder="Cardmarket product link"
                    onChange={(e) => setDraft(e.target.value)}
                    className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#12122a] px-3 py-2 text-xs text-white"
                  />
                  <button
                    type="button"
                    className="rounded-lg border border-white/15 px-3 py-2 text-xs text-white"
                    onClick={() => {
                      void onSaveProductUrl(item.id, draft).then((ok) => {
                        if (ok) setLinkFor(null);
                      });
                    }}
                  >
                    Save
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-[#c8c8e0]">
          {order.cardmarketInvoiceName ? (
            <a
              href={`/api/admin/orders/${order.id}/cardmarket/invoice`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sky-300 hover:text-sky-200"
            >
              Invoice saved: {order.cardmarketInvoiceName}
            </a>
          ) : (
            'Save the Cardmarket invoice on this order before marking it paid.'
          )}
        </p>
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm text-white hover:bg-white/10">
          <Upload className="h-4 w-4" />
          {uploading ? 'Saving…' : 'Save invoice'}
          <input
            type="file"
            accept="application/pdf,image/png,image/jpeg"
            className="hidden"
            disabled={uploading || state === 'paid'}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              setUploading(true);
              void onUploadInvoice(file).finally(() => setUploading(false));
            }}
          />
        </label>
      </div>

      <div className="flex flex-col gap-3 border-t border-white/10 pt-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          {order.cardmarketClaimedByName ? (
            <span className="inline-flex items-center gap-2 text-sm text-[#f9a8d4]">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#ec4899]/20">
                <Hand className="h-3.5 w-3.5" />
              </span>
              Claimed by {order.cardmarketClaimedByName}
            </span>
          ) : (
            <span className="text-sm text-[#9a9ab8]">Not claimed</span>
          )}
          {!order.cardmarketClaimedById && state !== 'paid' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onClaim('claim')}
              className="rounded-lg bg-[#2563eb] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50"
            >
              Claim this order
            </button>
          )}
          {!order.cardmarketClaimedById && state !== 'paid' && (
            <span className="text-xs text-[#9a9ab8]">Claim it first, then tick Bought on each card.</span>
          )}
          {mine && state !== 'paid' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onClaim('release')}
              className="inline-flex items-center gap-2 rounded-lg border border-white/15 px-3 py-2 text-sm text-white hover:bg-white/10 disabled:opacity-50"
            >
              Release
            </button>
          )}
          {order.cardmarketClaimedById && !mine && state !== 'paid' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onClaim('takeover')}
              className="rounded-lg border border-white/15 px-3 py-2 text-sm text-white hover:bg-white/10 disabled:opacity-50"
            >
              Take over
            </button>
          )}
          <a
            href={buyingDeskCartUrl(order.items)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-lg bg-[#2563eb] px-3 py-2 text-sm font-semibold text-white hover:bg-[#1d4ed8]"
          >
            <ShoppingCart className="h-4 w-4" />
            Open cart
          </a>
        </div>
        <div className="sm:text-right">
          <button
            type="button"
            disabled={busy || !canPay}
            onClick={() => onAction('paid')}
            className="inline-flex items-center gap-2 rounded-lg bg-white/10 px-4 py-2 text-sm font-semibold text-white hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Check className="h-4 w-4" />
            Mark paid
          </button>
          {!canPay && state !== 'paid' && (
            <p className="mt-1 text-xs text-[#9a9ab8]">Disabled until all cards are bought and the invoice is saved</p>
          )}
          {state === 'paid' && <p className="mt-1 text-xs text-emerald-300">Paid. Ship the customer order below.</p>}
        </div>
      </div>
    </div>
  );
}

export function deskStateLabel(state: BuyingDeskState, claimedBy: string | null): string {
  if (state === 'paid') return 'Paid';
  if (claimedBy) return `Claimed by ${claimedBy}`;
  if (state === 'bought') return 'Bought, not paid';
  if (state === 'waiting' || state === 'claimed') return 'Waiting';
  return 'Not started';
}
