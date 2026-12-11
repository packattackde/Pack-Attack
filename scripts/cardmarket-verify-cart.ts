#!/usr/bin/env tsx
/** After fill: verify cart line count + ship-to name visible in agent Chrome. */
import dotenv from 'dotenv';
import { resolve } from 'path';
import { chromium } from 'playwright';
import { loadCardmarketBrowserConfigFromEnv } from '../src/lib/cardmarket-browser';
import { cardmarketShoppingCartUrl } from '../src/lib/cardmarket-browser/links';
import { assertSingleCardmarketGame } from '../src/lib/cardmarket-browser/cardmarket-game';

dotenv.config({ path: resolve(process.cwd(), '.env.local') });

const game = assertSingleCardmarketGame([process.argv[2] ?? 'Beckoning Hunger (Yellow)']);
const expectName = process.env.CARDMARKET_PROCUREMENT_NAME?.trim() ?? '';

const config = loadCardmarketBrowserConfigFromEnv();
const browser = await chromium.connectOverCDP(config.cdpUrl, { timeout: 10_000 });
const page = browser.contexts()[0]?.pages().find((p) => p.url().includes('cardmarket.com'))
  ?? browser.contexts()[0]!.pages()[0]!;

await page.goto(cardmarketShoppingCartUrl({ game }), { waitUntil: 'domcontentloaded' });
const body = await page.locator('body').innerText();
const singles = body.match(/Singles\s*\((\d+)\)/i)?.[1] ?? '?';
console.log('Cart singles count:', singles);
console.log('Procurement name on page:', expectName ? body.includes(expectName) : 'n/a');
console.log('URL:', page.url());

await browser.close();
