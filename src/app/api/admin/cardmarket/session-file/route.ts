import { NextResponse } from 'next/server';
import { readFileSync } from 'fs';
import { verifyFulfillmentScriptKey } from '@/lib/fulfillment-script-auth';
import {
  loadCardmarketBrowserConfigFromEnv,
  isCardmarketBrowserConfigured,
} from '@/lib/cardmarket-browser';

export const dynamic = 'force-dynamic';

/**
 * Legacy PC scripts: download a storageState file saved on the server (FULFILLMENT_SCRIPT_KEY).
 * The queue worker does not use this — its Chrome keeps its own profile.
 */
export async function GET(request: Request) {
  if (!verifyFulfillmentScriptKey(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const config = loadCardmarketBrowserConfigFromEnv();
  if (!isCardmarketBrowserConfigured(config)) {
    return NextResponse.json({ error: 'No session on server' }, { status: 404 });
  }

  try {
    const raw = readFileSync(config.storageStatePath, 'utf8');
    const storageState = JSON.parse(raw) as unknown;
    return NextResponse.json({ storageState });
  } catch {
    return NextResponse.json({ error: 'Session unreadable' }, { status: 500 });
  }
}
