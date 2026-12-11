#!/usr/bin/env tsx
/**
 * Run on your PC: npm run cardmarket:local-bridge
 * Admin → Automate Cardmarket order (POST preferred; GET /fill/ still runs fill for legacy links).
 */
import dotenv from 'dotenv';
import { resolve } from 'path';

dotenv.config({ path: resolve(process.cwd(), '.env.local') });
dotenv.config();

/** Local bridge waits for manual login in agent Chrome instead of failing immediately. */
process.env.CARDMARKET_AUTO_WAIT_LOGIN = 'true';

import { createServer, type IncomingMessage, type ServerResponse } from 'http';
import {
  fetchShipmentFromPullforge,
  fulfillPullforgeOrderLocally,
  markOrderPreparedOnPullforge,
} from '../src/lib/cardmarket-browser/fulfill-order-locally';
import { ensureCdpChrome } from './cardmarket-ensure-cdp';

const PORT = Number.parseInt(process.env.CARDMARKET_LOCAL_BRIDGE_PORT ?? '3847', 10);
const BASE = process.env.PULLFORGE_URL?.trim() ?? 'https://pack-attack.de';

const CORS_ORIGINS = new Set([
  'https://pack-attack.de',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
]);

function applyCors(req: IncomingMessage, res: ServerResponse): void {
  const origin = req.headers.origin;
  if (origin && CORS_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
}

function requireFulfillmentKey(): string {
  const k = process.env.FULFILLMENT_SCRIPT_KEY?.trim();
  if (!k) {
    console.error('Missing FULFILLMENT_SCRIPT_KEY in .env.local (same value as on the server).');
    process.exit(1);
  }
  return k;
}

const FULFILLMENT_KEY = requireFulfillmentKey();

async function runFill(orderId: string): Promise<{ success: true; cartUrl: string } | { success: false; error: string }> {
  try {
    console.log(`[cardmarket-bridge] Filling order ${orderId}…`);
    await ensureCdpChrome();
    const shipment = await fetchShipmentFromPullforge(BASE, orderId, FULFILLMENT_KEY);
    const { cartUrl } = await fulfillPullforgeOrderLocally(shipment);
    await markOrderPreparedOnPullforge(BASE, orderId, FULFILLMENT_KEY, cartUrl);
    console.log(`[cardmarket-bridge] Done → ${cartUrl}`);
    return { success: true, cartUrl };
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Fill failed';
    console.error('[cardmarket-bridge]', message);
    return { success: false, error: message };
  }
}

function htmlPage(title: string, body: string): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${title}</title>
<style>body{font-family:system-ui;max-width:32rem;margin:3rem auto;padding:0 1rem;color:#111}
.err{color:#b91c1c}.ok{color:#15803d}p{line-height:1.5}</style></head>
<body>${body}</body></html>`;
}

function wantsJson(req: IncomingMessage): boolean {
  const accept = req.headers.accept ?? '';
  return accept.includes('application/json') || req.headers['sec-fetch-mode'] === 'cors';
}

async function respondFill(
  req: IncomingMessage,
  res: ServerResponse,
  orderId: string
): Promise<void> {
  const result = await runFill(orderId);
  applyCors(req, res);

  if (wantsJson(req) || req.method === 'POST') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(result));
    return;
  }

  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  if (result.success) {
    res.end(
      htmlPage(
        'Cart ready',
        `<p class="ok">Cart filled in agent Chrome (one tab). Finish checkout there.</p>
         <p>You can close this page.</p>`
      )
    );
  } else {
    res.end(
      htmlPage(
        'Cart fill failed',
        `<p class="err">${result.error.replace(/</g, '&lt;')}</p>
         <p>Run <code>npm run cardmarket:agent</code>, sign in in that Chrome, then retry from Admin.</p>`
      )
    );
  }
}

const server = createServer(async (req, res) => {
  applyCors(req, res);

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORT}`);

  const goMatch = url.pathname.match(/^\/go\/([^/]+)$/);
  if (req.method === 'GET' && goMatch) {
    const orderId = encodeURIComponent(decodeURIComponent(goMatch[1]!));
    res.writeHead(302, { Location: `/fill/${orderId}` });
    res.end();
    return;
  }

  const fillMatch = url.pathname.match(/^\/fill\/([^/]+)$/);
  if (fillMatch && (req.method === 'POST' || req.method === 'GET')) {
    const orderId = decodeURIComponent(fillMatch[1]!);
    await respondFill(req, res, orderId);
    return;
  }

  if (req.method === 'GET' && url.pathname === '/health') {
    let cdp = false;
    try {
      const r = await fetch('http://127.0.0.1:9222/json/version', { signal: AbortSignal.timeout(1500) });
      cdp = r.ok;
    } catch {
      cdp = false;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, hasKey: true, cdp }));
    return;
  }

  res.writeHead(404);
  res.end('Not found');
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Cardmarket local bridge http://127.0.0.1:${PORT}`);
  console.log('Admin → Automate Cardmarket order (POST). Agent Chrome uses one MKM tab only.');
});
