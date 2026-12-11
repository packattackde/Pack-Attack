/** Runs Cardmarket fill from Admin — HTTPS pages cannot call http://127.0.0.1 directly. */
const FILL = 'PULLFORGE_CARDMARKET_FILL';
const RESULT = 'PULLFORGE_CARDMARKET_FILL_RESULT';
const PING = 'PULLFORGE_CARDMARKET_PING';
const PONG = 'PULLFORGE_CARDMARKET_PONG';

function toast(message, ok) {
  const el = document.createElement('div');
  el.textContent = message;
  el.style.cssText =
    'position:fixed;bottom:24px;right:24px;z-index:2147483647;padding:14px 18px;background:' +
    (ok ? '#15803d' : '#991b1b') +
    ';color:#fff;border-radius:10px;max-width:min(420px,calc(100vw - 32px));font:14px/1.4 system-ui,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.35)';
  document.body.appendChild(el);
  setTimeout(() => el.remove(), ok ? 10_000 : 20_000);
}

async function resolveOrderId(button) {
  const fromBtn = button.dataset.pullforgeOrderId;
  if (fromBtn) return fromBtn;

  const fromCard = button.closest('[data-pullforge-order-id]')?.dataset?.pullforgeOrderId;
  if (fromCard) return fromCard;

  const card = button.closest('.rounded-xl') || button.closest('[class*="rounded-xl"]');
  const heading = card?.querySelector('p.font-semibold')?.textContent ?? '';
  const suffix = heading.match(/#([A-Z0-9]+)/i)?.[1]?.toLowerCase();
  if (!suffix) return null;

  try {
    const res = await fetch('/api/admin/orders?limit=100', { credentials: 'include' });
    if (!res.ok) return null;
    const data = await res.json();
    const orders = Array.isArray(data.orders) ? data.orders : Array.isArray(data) ? data : [];
    const match = orders.find(
      (o) =>
        o.id &&
        (o.id.slice(-8).toLowerCase() === suffix || o.id.toLowerCase().endsWith(suffix))
    );
    return match?.id ?? null;
  } catch {
    return null;
  }
}

function isAutomateButton(el) {
  if (!(el instanceof HTMLButtonElement)) return false;
  return /Automate Cardmarket order/i.test(el.textContent || '');
}

document.addEventListener(
  'click',
  (event) => {
    const button = event.target.closest('button');
    if (!button || !isAutomateButton(button) || button.disabled) return;

    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();

    void (async () => {
      const orderId = await resolveOrderId(button);
      if (!orderId) {
        toast('Could not read order id. Reload Admin or update Pullforge + extension.', false);
        return;
      }

      const prevLabel = button.textContent;
      button.disabled = true;
      button.textContent = 'Automating… (1–3 min)';

      chrome.runtime.sendMessage({ type: 'FULFILL_ORDER', orderId }, (response) => {
        button.disabled = false;
        button.textContent = prevLabel;

        const payload = response ?? {
          success: false,
          error:
            chrome.runtime.lastError?.message ??
            'No response — run npm run cardmarket:agent on this PC',
        };

        if (payload.success) {
          toast(
            payload.message ||
              'Cart filled in agent Chrome. Finish checkout there (one MKM tab).',
            true
          );
        } else {
          toast(payload.error || 'Fill failed', false);
        }
      });
    })();
  },
  true
);

window.addEventListener('message', (event) => {
  if (event.source !== window) return;

  if (event.data?.type === PING) {
    window.postMessage({ type: PONG }, window.location.origin);
    return;
  }

  if (event.data?.type !== FILL || !event.data.orderId) return;

  const orderId = event.data.orderId;
  chrome.runtime.sendMessage({ type: 'FULFILL_ORDER', orderId }, (response) => {
    const payload = response ?? {
      success: false,
      error: chrome.runtime.lastError?.message ?? 'Extension could not reach local bridge',
    };
    window.postMessage({ type: RESULT, orderId, ...payload }, window.location.origin);
  });
});
