#!/usr/bin/env tsx
/**
 * Save Cardmarket cookies from the same Chrome profile used for auto-fill (CDP :9222).
 * Run while npm run cardmarket:agent is running, or this script will start Chrome for you.
 */
import { mkdirSync } from 'fs';
import { dirname, resolve } from 'path';
import readline from 'readline';
import { chromium } from 'playwright';
import { loadCardmarketBrowserConfigFromEnv } from '../src/lib/cardmarket-browser';
import { CARDMARKET_LOGIN_URL, isCardmarketLoggedIn } from '../src/lib/cardmarket-browser/login-state';
import { acquireSingleCardmarketTab, gotoOnSingleTab } from '../src/lib/cardmarket-browser/single-tab';
import { persistCardmarketStorageState } from '../src/lib/cardmarket-browser/persist-session';
import { ensureCdpChrome } from './cardmarket-ensure-cdp';

async function waitForEnter(prompt: string): Promise<void> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  await new Promise<void>((done) => {
    rl.question(prompt, () => {
      rl.close();
      done();
    });
  });
}

async function main() {
  const config = loadCardmarketBrowserConfigFromEnv();
  mkdirSync(dirname(config.storageStatePath), { recursive: true });

  await ensureCdpChrome();
  const browser = await chromium.connectOverCDP(config.cdpUrl, { timeout: 10_000 });
  const context = browser.contexts()[0];
  if (!context) {
    await browser.close();
    throw new Error('Chrome has no browser context. Restart npm run cardmarket:agent.');
  }

  const page = await acquireSingleCardmarketTab(context);
  if (!(await isCardmarketLoggedIn(page))) {
    await gotoOnSingleTab(page, CARDMARKET_LOGIN_URL);
  }

  console.log('\n1. Sign in to Cardmarket in the Chrome window (same profile as auto-fill).');
  console.log('2. When you see your account / Log out, return here.\n');
  await waitForEnter('Press Enter to save session… ');

  await page.goto(config.gameBasePath, { waitUntil: 'domcontentloaded' });
  if (!(await isCardmarketLoggedIn(page))) {
    await browser.close();
    throw new Error(
      'Still not logged in. Complete login in the agent Chrome window, then run this again.'
    );
  }

  await persistCardmarketStorageState(context, config.storageStatePath);
  await browser.close();
  console.log(`Saved session to ${resolve(config.storageStatePath)}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
