import { chmodSync, existsSync, mkdirSync } from 'fs';
import { dirname } from 'path';
import type { BrowserContext } from 'playwright';

export async function persistCardmarketStorageState(
  context: BrowserContext,
  storageStatePath: string
): Promise<void> {
  mkdirSync(dirname(storageStatePath), { recursive: true });
  await context.storageState({ path: storageStatePath });
  try {
    chmodSync(storageStatePath, 0o600);
  } catch {
    /* Windows dev */
  }
}

export function cardmarketStorageStateExists(storageStatePath: string): boolean {
  return existsSync(storageStatePath);
}
