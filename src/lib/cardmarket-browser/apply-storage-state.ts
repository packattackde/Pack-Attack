import { existsSync, readFileSync } from 'fs';
import type { BrowserContext } from 'playwright';

type StorageState = { cookies?: Array<Record<string, unknown>> };

export async function applyStorageStateFile(
  context: BrowserContext,
  storageStatePath: string
): Promise<boolean> {
  if (!existsSync(storageStatePath)) {
    return false;
  }
  try {
    const raw = readFileSync(storageStatePath, 'utf8');
    const state = JSON.parse(raw) as StorageState;
    if (!state.cookies?.length) {
      return false;
    }
    await context.addCookies(
      state.cookies.map((c) => ({
        name: String(c.name),
        value: String(c.value),
        domain: String(c.domain),
        path: String(c.path ?? '/'),
        expires: typeof c.expires === 'number' ? c.expires : -1,
        httpOnly: Boolean(c.httpOnly),
        secure: Boolean(c.secure),
        sameSite: (c.sameSite as 'Strict' | 'Lax' | 'None') ?? 'Lax',
      }))
    );
    return true;
  } catch {
    return false;
  }
}
