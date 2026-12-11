const DEFAULT_BRIDGE = 'http://127.0.0.1:3847';

async function runFill(orderId) {
  const { bridgeUrl } = await chrome.storage.sync.get({ bridgeUrl: DEFAULT_BRIDGE });
  const base = (bridgeUrl || DEFAULT_BRIDGE).replace(/\/$/, '');
  try {
    const res = await fetch(`${base}/fill/${encodeURIComponent(orderId)}`, { method: 'POST' });
    return await res.json();
  } catch {
    return {
      success: false,
      error:
        'Bridge not reachable. Run npm run cardmarket:agent in C:\\PA\\Pack-Attack and leave it open.',
    };
  }
}

function handleFulfill(message, sendResponse) {
  if (message?.type !== 'FULFILL_ORDER' || !message.orderId) {
    sendResponse({ success: false, error: 'Invalid message' });
    return false;
  }
  runFill(message.orderId).then(sendResponse);
  return true;
}

chrome.runtime.onMessage.addListener(handleFulfill);

chrome.runtime.onMessageExternal.addListener((message, _sender, sendResponse) =>
  handleFulfill(message, sendResponse)
);
