#!/usr/bin/env tsx
/** Fill one order without Admin UI: npm run cardmarket:fill -- <orderId> */
import dotenv from 'dotenv';
import { resolve } from 'path';

dotenv.config({ path: resolve(process.cwd(), '.env.local') });
dotenv.config();

async function main() {
  const orderId = process.argv[2]?.trim();
  if (!orderId) {
    console.error('Usage: npm run cardmarket:fill -- <orderId>');
    process.exit(1);
  }

  const BRIDGE = process.env.CARDMARKET_LOCAL_BRIDGE_PORT
    ? `http://127.0.0.1:${process.env.CARDMARKET_LOCAL_BRIDGE_PORT}`
    : 'http://127.0.0.1:3847';

  const res = await fetch(`${BRIDGE}/fill/${encodeURIComponent(orderId)}`, {
    method: 'POST',
    signal: AbortSignal.timeout(600_000),
  });
  const data = (await res.json()) as { success: boolean; error?: string; cartUrl?: string };
  console.log(JSON.stringify(data, null, 2));
  process.exit(data.success ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
