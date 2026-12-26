'use client';

import { useState } from 'react';
import { ExternalLink, Save, ShoppingCart, Upload } from 'lucide-react';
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

const shortId = (id: string) => `#${id.slice(-8).toUpperCase()}`;

const GAME_LABELS: Record<string, string> = {
  MAGIC_THE_GATHERING: 'Magic',
  POKEMON: 'Pokémon',
  ONE_PIECE: 'One Piece',
  LORCANA: 'Lorcana',
  YUGIOH: 'Yu-Gi-Oh!',
  FLESH_AND_BLOOD: 'Flesh and Blood',
};

const btn =
  'inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-semibold disabled:opacity-50';
const btnPrimary = `${btn} bg-sky-600 hover:bg-sky-500 text-white`;
const btnGhost = `${btn} bg-[#100d22] border border-[rgba(255,255,255,0.12)] text-[#c4c4e0] hover:bg-white/5`;

function deskLabel(state: BuyingDeskState, claimedBy: string | null): string {
  if (state === 'paid') return 'Paid';
  if (state === 'bought') return claimedBy ? `Bought · ${claimedBy}` : 'Bought, not paid';
  if (state === 'claimed') return claimedBy ? `Claimed by ${claimedBy}` : 'Claimed';
  if (state === 'waiting') return 'Waiting';
  return 'Not started';
}

export function BuyingDeskCard({
  orders,
  onShowQueue,
}: {
  orders: CardmarketOrder[];
  onShowQueue: () => void;
}) {
  const desk = orders.filter((order) => order.fulfillmentChannel === 'CARDMARKET' && !order.cardmarketPaidAt);
  const waiting = desk.filter((order) => buyingDeskState(order) === 'waiting').length;
  const claimed = desk.filter((order) => buyingDeskState(order) === 'claimed' || buyingDeskState(order) === 'bought');

  return (
    <div className="bg-[#100d22] border border-sky-500/30 shadow-md rounded-xl p-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <p className="text-xs uppercase tracking-wide text-sky-300">Buying desk</p>
          <p className="mt-2 text-sm font-semibold text-white">
            {waiting} waiting
            {claimed.length > 0 ? ` · ${claimed.length} in progress` : ''}
          </p>
          {claimed.length > 0 && (
            <ul className="mt-2 space-y-1 text-sm text-[#c4c4e0]">
              {claimed.slice(0, 4).map((order) => (
                <li key={order.id}>
                  {shortId(order.id)} · {order.shippingName} · {deskLabel(buyingDeskState(order), order.cardmarketClaimedByName)}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-xs text-[#8888aa]">
            Prepare the buy list, claim the order, buy on Cardmarket in your own browser, save the invoice,
            then mark it paid. After that, set the customer order to Shipped and add tracking if there is a shipment.
          </p>
        </div>
        <button
          type="button"
          onClick={onShowQueue}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-sm font-semibold shrink-0"
        >
          Show Cardmarket orders
        </button>
      </div>
    </div>
  );
}

export function CardmarketRowActions({
  order,
  adminId,
  busy,
  onAction,
  onClaim,
}: {
  order: CardmarketOrder;
  adminId: string;
  busy: boolean;
  onAction: (action: CardmarketAction) => void;
  onClaim: (action: ClaimAction) => void;
}) {
  const state = buyingDeskState(order);
  const open = order.status === 'PENDING' || order.status === 'PROCESSING';

  if (order.assignedShopId) {
    return state === 'idle' && open ? (
      <span className="text-xs text-[#8888aa] px-2">Shop assigned — unassign for Cardmarket</span>
    ) : null;
  }
  if (!open && state === 'idle') return null;

  const mine = order.cardmarketClaimedById === adminId;
  const canPay =
    state !== 'paid' &&
    !!order.cardmarketInvoiceUploadedAt &&
    (state === 'bought' || allLinesBought(order.items));

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {state !== 'idle' && (
        <span className="inline-flex items-center px-3 py-1.5 rounded-full text-xs font-medium bg-sky-500/15 text-sky-200">
          {deskLabel(state, order.cardmarketClaimedByName)}
        </span>
      )}
      {state === 'idle' && open && (
        <button type="button" disabled={busy || order.items.length === 0} onClick={() => onAction('send')} className={btnPrimary}>
          Prepare buy list
        </button>
      )}
      {(state === 'waiting' || (state === 'bought' && !order.cardmarketClaimedById)) && (
        <button type="button" disabled={busy} onClick={() => onClaim('claim')} className={btnPrimary}>
          Claim
        </button>
      )}
      {state !== 'idle' && state !== 'paid' && order.cardmarketClaimedById && !mine && (
        <button type="button" disabled={busy} onClick={() => onClaim('takeover')} className={btnGhost}>
          Take over
        </button>
      )}
      {canPay && mine && (
        <button type="button" disabled={busy} onClick={() => onAction('paid')} className={btnPrimary}>
          Mark paid
        </button>
      )}
      {state === 'paid' && (
        <span className="text-xs text-[#8888aa]">Bought and paid. Ship the customer order below.</span>
      )}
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
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  if (order.assignedShopId || state === 'idle') return null;

  const save = async (itemId: string) => {
    setSaving(itemId);
    const ok = await onSaveProductUrl(itemId, drafts[itemId] ?? '');
    if (ok) {
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[itemId];
        return next;
      });
    }
    setSaving(null);
  };

  const address = [
    order.shippingName,
    order.shippingAddress,
    `${order.shippingZip} ${order.shippingCity}`.trim(),
    order.shippingCountry,
  ]
    .filter(Boolean)
    .join('\n');

  const canPay =
    state !== 'paid' &&
    mine &&
    !!order.cardmarketInvoiceUploadedAt &&
    (state === 'bought' || allLinesBought(order.items));

  return (
    <div className="bg-sky-950/30 border border-sky-500/30 rounded-xl p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-semibold text-white flex items-center gap-2">
          <ShoppingCart className="w-4 h-4 text-sky-400" />
          Buy list
        </h4>
        <p className="text-xs text-[#8888aa]">{deskLabel(state, order.cardmarketClaimedByName)}</p>
      </div>

      <div className="flex flex-wrap gap-2 text-xs">
        {['Germany', '100+ sales', 'Near Mint+', 'Card language'].map((rule) => (
          <span key={rule} className="px-2 py-1 rounded-full bg-[#100d22] text-[#c4c4e0] border border-[rgba(255,255,255,0.08)]">
            {rule}
          </span>
        ))}
        <span className="px-2 py-1 rounded-full bg-[#100d22] text-[#c4c4e0] border border-[rgba(255,255,255,0.08)]">
          8 € shipping per seller
        </span>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-xs text-[#8888aa]">Ship to</p>
          <p className="text-sm text-white whitespace-pre-line">{address}</p>
        </div>
        <button
          type="button"
          className={btnGhost}
          onClick={() => void navigator.clipboard.writeText(address)}
        >
          Copy address
        </button>
      </div>

      <div className="space-y-3">
        {order.items.map((item) => {
          const draft = drafts[item.id];
          const value = draft ?? item.cardmarketProductUrl ?? '';
          const changed = draft !== undefined && draft.trim() !== (item.cardmarketProductUrl ?? '');
          const printing = [
            item.sourceGame ? (GAME_LABELS[item.sourceGame] ?? item.sourceGame) : null,
            item.setName,
            item.setCode ? `(${item.setCode})` : null,
            item.collectorNumber ? `#${item.collectorNumber}` : null,
          ]
            .filter(Boolean)
            .join(' ');
          const href = buyingDeskCardmarketUrl(item);
          return (
            <div key={item.id} className="rounded-lg border border-[rgba(255,255,255,0.08)] bg-[#100d22] p-3 space-y-2">
              <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0">
                  <p className="text-sm text-white">{item.cardName}</p>
                  <p className={`text-xs ${printing ? 'text-[#8888aa]' : 'text-amber-300'}`}>
                    {printing || 'No set stored — paste the Cardmarket product link'}
                    {' · '}
                    {buyingDeskLanguage(item.language)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a href={href} target="_blank" rel="noopener noreferrer" className={btnPrimary}>
                    <ExternalLink className="w-4 h-4" />
                    Open on Cardmarket
                  </a>
                  <button
                    type="button"
                    disabled={!mine || busy || state === 'paid'}
                    onClick={() => onLineStatus(item.id, item.cardmarketBuyStatus === 'bought' ? null : 'bought')}
                    className={item.cardmarketBuyStatus === 'bought' ? btnPrimary : btnGhost}
                  >
                    Bought
                  </button>
                  <button
                    type="button"
                    disabled={!mine || busy || state === 'paid'}
                    onClick={() => onLineStatus(item.id, item.cardmarketBuyStatus === 'missing' ? null : 'missing')}
                    className={item.cardmarketBuyStatus === 'missing' ? btnPrimary : btnGhost}
                  >
                    Not found
                  </button>
                </div>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="url"
                  value={value}
                  placeholder="https://www.cardmarket.com/en/…/Products/Singles/…"
                  onChange={(e) => setDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))}
                  className="flex-1 min-w-0 bg-[#12123a] border border-[rgba(255,255,255,0.06)] text-white rounded-lg px-3 py-1.5 text-xs focus:ring-2 focus:ring-sky-500 focus:border-transparent"
                />
                <button
                  type="button"
                  disabled={!changed || saving === item.id}
                  onClick={() => void save(item.id)}
                  className={`${btnGhost} !py-1.5 !text-xs`}
                >
                  <Save className="w-3.5 h-3.5" />
                  Save link
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="text-sm text-[#c4c4e0]">
          {order.cardmarketInvoiceName ? (
            <a
              href={`/api/admin/orders/${order.id}/cardmarket/invoice`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sky-300 hover:text-sky-200"
            >
              Invoice: {order.cardmarketInvoiceName}
            </a>
          ) : (
            <span>No Cardmarket invoice saved yet.</span>
          )}
        </div>
        <label className={`${btnGhost} cursor-pointer`}>
          <Upload className="w-4 h-4" />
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

      <div className="flex flex-wrap justify-end gap-2">
        <a href={buyingDeskCartUrl(order.items)} target="_blank" rel="noopener noreferrer" className={btnGhost}>
          <ExternalLink className="w-4 h-4" />
          Open cart
        </a>
        {mine && state !== 'paid' && (
          <button type="button" disabled={busy} onClick={() => onClaim('release')} className={btnGhost}>
            Release
          </button>
        )}
        <button type="button" disabled={busy || !canPay} onClick={() => onAction('paid')} className={btnPrimary}>
          Mark paid
        </button>
        {state !== 'paid' && (
          <button type="button" disabled={busy} onClick={() => onAction('reset')} className={btnGhost}>
            Reset buy list
          </button>
        )}
      </div>
      {!canPay && state !== 'paid' && (
        <p className="text-xs text-[#8888aa] text-right">
          Mark paid after you claimed the order, every card is bought, and the Cardmarket invoice is saved.
        </p>
      )}
    </div>
  );
}
