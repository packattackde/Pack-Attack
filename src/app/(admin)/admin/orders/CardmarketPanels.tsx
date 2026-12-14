'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  Loader2,
  RotateCcw,
  Save,
  ShoppingCart,
} from 'lucide-react';
import {
  cardmarketQueueState,
  type CardmarketQueueFields,
  type CardmarketResult,
} from '@/lib/cardmarket-queue-state';

export const CARDMARKET_CART_URL = 'https://www.cardmarket.com/en/Magic/ShoppingCart';
/** The Cardmarket Chrome on the server (display :99). The browser asks for the Ubuntu 99 login. */
export const CARDMARKET_VIEW_URL =
  'https://pack-attack.de/cardmarket-view/vnc.html?autoconnect=1&resize=scale&path=cardmarket-view/websockify';

export type CardmarketOrderItem = {
  id: string;
  cardName: string;
  sourceGame: string | null;
  setName: string | null;
  setCode: string | null;
  collectorNumber: string | null;
  cardmarketProductUrl: string | null;
};

export type CardmarketOrder = CardmarketQueueFields & {
  id: string;
  status: string;
  assignedShopId: string | null;
  fulfillmentChannel: 'SHOP' | 'CARDMARKET' | null;
  cardmarketResult: CardmarketResult | null;
  items: CardmarketOrderItem[];
};

export type CardmarketWorker = {
  online: boolean;
  state: string | null;
  message: string | null;
  host: string | null;
  loggedIn: boolean;
  username: string | null;
  lastSeenAt: string | null;
  queued: number;
  blockedBy: { orderId: string; shippingName: string; preparedAt: string | null } | null;
  hasFulfillmentKey: boolean;
};

export type CardmarketAction = 'send' | 'ready' | 'paid' | 'reset';

const shortId = (id: string) => `#${id.slice(-8).toUpperCase()}`;

const GAME_LABELS: Record<string, string> = {
  MAGIC_THE_GATHERING: 'Magic',
  POKEMON: 'Pokémon',
  ONE_PIECE: 'One Piece',
  LORCANA: 'Lorcana',
  YUGIOH: 'Yu-Gi-Oh!',
  FLESH_AND_BLOOD: 'Flesh and Blood',
};

const MATCH_LABELS: Record<string, string> = {
  'admin-url': 'your product link',
  'set+number': 'set + number',
  set: 'set',
  'set-approx': 'set (approximate)',
  'page-number': 'collector number on the product page',
  'only-result': 'only search result',
};

function workerHeadline(worker: CardmarketWorker | null): {
  tone: 'ok' | 'warn' | 'bad';
  title: string;
  detail: string | null;
} {
  if (!worker) return { tone: 'warn', title: 'Checking worker…', detail: null };
  if (!worker.hasFulfillmentKey) {
    return {
      tone: 'bad',
      title: 'Not configured',
      detail: 'FULFILLMENT_SCRIPT_KEY is missing in the server .env — the worker cannot talk to Pullforge.',
    };
  }
  if (!worker.online) {
    return {
      tone: 'bad',
      title: 'Worker offline',
      detail: worker.lastSeenAt
        ? `Last report ${new Date(worker.lastSeenAt).toLocaleString('de-DE')}. Orders stay queued until it is back (server: pm2 restart cardmarket-worker).`
        : 'The worker has never reported. Start it on the server: pm2 start ecosystem.cardmarket-worker.config.cjs',
    };
  }
  const where = worker.host ? ` on ${worker.host}` : '';
  switch (worker.state) {
    case 'idle':
      return {
        tone: 'ok',
        title: `Ready — logged in${worker.username ? ` as ${worker.username}` : ''}`,
        detail: `Worker running${where}.`,
      };
    case 'working':
      return { tone: 'ok', title: 'Filling a cart…', detail: worker.message };
    case 'needs_login':
      return { tone: 'warn', title: 'Cardmarket login needed', detail: worker.message };
    case 'bot_check':
      return { tone: 'warn', title: 'Cardmarket security check needs you', detail: worker.message };
    default:
      return { tone: 'bad', title: 'Cardmarket browser not running', detail: worker.message };
  }
}

/** Top-of-page card: is the worker alive, logged in, and what is waiting. */
export function CardmarketWorkerCard({
  worker,
  onShowQueue,
}: {
  worker: CardmarketWorker | null;
  onShowQueue: () => void;
}) {
  const head = workerHeadline(worker);
  const dot =
    head.tone === 'ok' ? 'bg-emerald-400' : head.tone === 'warn' ? 'bg-amber-400' : 'bg-red-500';
  const needsPerson =
    worker?.online && (worker.state === 'needs_login' || worker.state === 'bot_check');

  return (
    <div className="rounded-2xl border-2 border-sky-500/40 bg-gradient-to-br from-sky-950/80 to-[#100d22] p-5 shadow-lg">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <ShoppingCart className="w-5 h-5 text-sky-400" />
            Cardmarket warehouse
          </h2>
          <p className="mt-2 flex items-center gap-2 text-sm font-semibold text-white">
            <span className={`inline-block h-2.5 w-2.5 rounded-full ${dot}`} />
            {head.title}
          </p>
          {head.detail && <p className="mt-1 text-sm text-[#c4c4e0]">{head.detail}</p>}
          {needsPerson && (
            <p className="mt-2 text-sm text-amber-200">
              Open Ubuntu 99, sign in with that login, then sign in / pass the check in the Cardmarket
              window. The worker continues by itself.
            </p>
          )}
          {worker?.blockedBy && (
            <p className="mt-2 text-sm text-amber-200">
              The cart for order {shortId(worker.blockedBy.orderId)} ({worker.blockedBy.shippingName}) is
              filled and not paid yet. Pay it on Cardmarket and click “Mark paid” — the next order starts
              after that.
            </p>
          )}
          <p className="mt-3 text-xs text-[#8888aa]">
            <strong className="text-sky-300">Send to Cardmarket</strong> → the worker finds the exact
            printing and puts the cheapest matching offer in the cart → you check the cart and pay on
            Cardmarket → <strong className="text-sky-300">Mark paid</strong>. Nothing is bought
            automatically. {worker ? `${worker.queued} order(s) waiting.` : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          <a
            href={CARDMARKET_CART_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-sm font-semibold"
          >
            <ExternalLink className="w-4 h-4" />
            Open MKM cart
          </a>
          <a
            href={CARDMARKET_VIEW_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#1e1e55] border border-sky-500/30 text-sky-200 text-sm font-medium hover:bg-white/5"
          >
            <ExternalLink className="w-4 h-4" />
            Ubuntu 99
          </a>
          <button
            type="button"
            onClick={onShowQueue}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#1e1e55] border border-sky-500/30 text-sky-200 text-sm font-medium hover:bg-white/5"
          >
            Show Cardmarket orders
          </button>
        </div>
      </div>
    </div>
  );
}

const btn =
  'inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-semibold disabled:opacity-50';
const btnPrimary = `${btn} bg-sky-600 hover:bg-sky-500 text-white`;
const btnGhost = `${btn} bg-[#100d22] border border-[rgba(255,255,255,0.12)] text-[#c4c4e0] hover:bg-white/5`;

const STATE_MOVES: { action: CardmarketAction; label: string; state: ReturnType<typeof cardmarketQueueState> }[] = [
  { action: 'send', label: 'Queue', state: 'queued' },
  { action: 'ready', label: 'Ready', state: 'ready' },
  { action: 'paid', label: 'Paid', state: 'paid' },
  { action: 'reset', label: 'Idle', state: 'idle' },
];

/** Every state is reachable from every other state. The current one is shown and cannot be clicked. */
function MoveState({
  state,
  busy,
  onAction,
}: {
  state: ReturnType<typeof cardmarketQueueState>;
  busy: boolean;
  onAction: (action: CardmarketAction) => void;
}) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {STATE_MOVES.map((move) => (
        <button
          key={move.action}
          type="button"
          disabled={busy || move.state === state}
          onClick={() => onAction(move.action)}
          className={`${move.state === state ? btnPrimary : btnGhost} !px-2 !py-1 !text-xs`}
        >
          {move.label}
        </button>
      ))}
    </span>
  );
}

/** Buttons / badge on the order row, depending on where the order is in the Cardmarket flow. */
export function CardmarketRowActions({
  order,
  worker,
  busy,
  onAction,
}: {
  order: CardmarketOrder;
  worker: CardmarketWorker | null;
  busy: boolean;
  onAction: (action: CardmarketAction) => void;
}) {
  const state = cardmarketQueueState(order);
  const open = order.status === 'PENDING' || order.status === 'PROCESSING';
  const cartUrl = order.cardmarketResult?.cartUrl ?? CARDMARKET_CART_URL;

  if (order.assignedShopId) {
    return state === 'idle' && open ? (
      <span className="text-xs text-[#8888aa] px-2">Shop assigned — unassign for Cardmarket</span>
    ) : null;
  }

  if (!open && state === 'idle') return null;

  const queuedNote =
    state === 'queued'
      ? worker?.blockedBy && worker.blockedBy.orderId !== order.id
        ? `Waiting until order ${shortId(worker.blockedBy.orderId)} is paid`
        : worker && !worker.online
          ? 'Worker offline'
          : worker && worker.state !== 'idle' && worker.state !== 'working'
            ? 'Worker needs you'
            : 'Queued'
      : null;

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {state === 'running' && (
        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-sky-500/15 text-sky-200">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          Filling cart…
        </span>
      )}
      {state === 'error' && (
        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-red-500/15 text-red-300">
          <AlertTriangle className="w-3.5 h-3.5" />
          Failed
        </span>
      )}
      {queuedNote && (
        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-sky-500/15 text-sky-200">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          {queuedNote}
        </span>
      )}
      {state === 'ready' && (
        <a href={cartUrl} target="_blank" rel="noopener noreferrer" className={btnPrimary}>
          <ExternalLink className="w-4 h-4" />
          Check cart &amp; pay
        </a>
      )}
      <MoveState state={state} busy={busy || (state === 'idle' && order.items.length === 0)} onAction={onAction} />
    </span>
  );
}

/** Expanded order: what went wrong / what is in the cart, and the per-card printing + product link. */
export function CardmarketOrderDetails({
  order,
  busy,
  onAction,
  onSaveProductUrl,
}: {
  order: CardmarketOrder;
  busy: boolean;
  onAction: (action: CardmarketAction) => void;
  onSaveProductUrl: (itemId: string, productUrl: string) => Promise<boolean>;
}) {
  const state = cardmarketQueueState(order);
  const result = order.cardmarketResult;
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);

  if (order.assignedShopId) return null;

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

  return (
    <div className="bg-sky-950/30 border border-sky-500/30 rounded-xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-semibold text-white flex items-center gap-2">
          <ShoppingCart className="w-4 h-4 text-sky-400" />
          Cardmarket
        </h4>
        <p className="text-xs text-[#8888aa]">
          {order.cardmarketQueuedAt && `sent ${new Date(order.cardmarketQueuedAt).toLocaleString('de-DE')}`}
          {order.cardmarketPreparedAt &&
            ` · cart filled ${new Date(order.cardmarketPreparedAt).toLocaleString('de-DE')}`}
          {order.cardmarketPaidAt && ` · paid ${new Date(order.cardmarketPaidAt).toLocaleString('de-DE')}`}
        </p>
      </div>

      {state === 'error' && order.cardmarketLastError && (
        <div className="rounded-lg border border-red-500/40 bg-red-950/40 p-3 text-sm text-red-200">
          <p className="font-semibold">The cart was not filled:</p>
          <p className="mt-1 whitespace-pre-wrap break-words">{order.cardmarketLastError}</p>
        </div>
      )}

      {result && result.warnings.length > 0 && (state === 'ready' || state === 'paid') && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-950/30 p-3 text-sm text-amber-100">
          <p className="font-semibold">Check before paying:</p>
          <ul className="mt-1 list-disc pl-5 space-y-1">
            {result.warnings.map((w, i) => (
              <li key={i} className="break-words">{w}</li>
            ))}
          </ul>
        </div>
      )}

      {result && result.lines.length > 0 && (state === 'ready' || state === 'paid') && (
        <div className="text-sm">
          <p className="text-[#8888aa] mb-1">
            In the cart{result.cart.totalLabel ? ` — ${result.cart.totalLabel}` : ''}:
          </p>
          <ul className="space-y-1">
            {result.lines.map((line, i) => (
              <li key={line.itemId ?? i} className="text-[#c4c4e0] break-words">
                <span className="text-white font-medium">{line.cardName}</span>
                {line.priceLabel && <span> · {line.priceLabel}</span>}
                {line.seller && (
                  <span>
                    {' '}· {line.seller}
                    {line.salesCount != null ? ` (${line.salesCount} sales)` : ''}
                    {line.itemLocation ? `, ${line.itemLocation}` : ''}
                  </span>
                )}
                <span>
                  {' '}· {line.condition ?? 'condition not read'}, {line.language ?? 'language not read'}
                </span>
                {line.matchedBy && (
                  <span className="text-[#8888aa]"> · matched by {MATCH_LABELS[line.matchedBy] ?? line.matchedBy}</span>
                )}
                {line.productUrl && (
                  <a
                    href={line.productUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="ml-2 text-sky-300 hover:text-sky-200 inline-flex items-center gap-1"
                  >
                    product <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <p className="text-xs text-[#8888aa] mb-2">
          Printing per card. If the worker picks the wrong version or cannot decide, open the right card on
          cardmarket.com, paste its address here and retry.
        </p>
        <div className="space-y-2">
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
            return (
              <div key={item.id} className="flex flex-col gap-1 lg:flex-row lg:items-center lg:gap-3">
                <div className="lg:w-1/3 min-w-0">
                  <p className="text-sm text-white truncate" title={item.cardName}>{item.cardName}</p>
                  <p className={`text-xs truncate ${printing ? 'text-[#8888aa]' : 'text-amber-300'}`}>
                    {printing || 'no set stored (old order) — a product link is recommended'}
                  </p>
                </div>
                <div className="flex flex-1 gap-2">
                  <input
                    type="url"
                    value={value}
                    placeholder="https://www.cardmarket.com/en/…/Products/Singles/<Set>/<Card> (optional)"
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
                    Save
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {(state === 'ready' || state === 'paid') && (
        <div className="flex justify-end">
          <button type="button" disabled={busy} onClick={() => onAction('reset')} className={`${btnGhost} !text-xs`}>
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Cardmarket state
          </button>
        </div>
      )}
    </div>
  );
}
