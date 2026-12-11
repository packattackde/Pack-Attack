import { mkdirSync, writeFileSync, chmodSync } from 'fs';
import { dirname } from 'path';
import type { CardmarketBrowserConfig } from './config';

/** Pull Playwright storageState from Pullforge server (same key as shipment API). */
export async function syncCardmarketSessionFromServer(
  config: CardmarketBrowserConfig
): Promise<boolean> {
  const base = process.env.PULLFORGE_URL?.trim() ?? 'https://pack-attack.de';
  const key = process.env.FULFILLMENT_SCRIPT_KEY?.trim();
  if (!key) {
    return false;
  }

  const url = `${base.replace(/\/$/, '')}/api/admin/cardmarket/session-file`;
  const res = await fetch(url, { headers: { 'x-fulfillment-key': key } });
  if (!res.ok) {
    return false;
  }

  const data = (await res.json()) as { storageState?: unknown };
  if (!data.storageState || typeof data.storageState !== 'object') {
    return false;
  }

  mkdirSync(dirname(config.storageStatePath), { recursive: true });
  writeFileSync(config.storageStatePath, JSON.stringify(data.storageState), 'utf8');
  try {
    chmodSync(config.storageStatePath, 0o600);
  } catch {
    /* Windows */
  }
  return true;
}
