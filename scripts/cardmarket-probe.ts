#!/usr/bin/env tsx
/**
 * Diagnostic: can the Chrome on this machine (CDP :9222) open Cardmarket, and what does the page look like?
 *
 *   npx tsx scripts/cardmarket-probe.ts <url> [search|product|none] [screenshot.png]
 *
 * Read-only: it only navigates and reads the page. It never logs in, clicks, or touches the cart.
 */
import { chromium } from 'playwright';

const url = process.argv[2] ?? 'https://www.cardmarket.com/en/Magic';
const mode = (process.argv[3] ?? 'none') as 'search' | 'product' | 'none';
const shot = process.argv[4] ?? '/tmp/mkm-probe.png';
const cdp = process.env.CARDMARKET_CDP_URL?.trim() ?? 'http://127.0.0.1:9222';

async function main(): Promise<void> {
  const browser = await chromium.connectOverCDP(cdp, { timeout: 8000 });
  const context = browser.contexts()[0];
  if (!context) throw new Error('Chrome has no browser context');
  const page = context.pages().find((p) => !p.isClosed()) ?? (await context.newPage());

  await page
    .goto(url, { waitUntil: 'domcontentloaded', timeout: 45_000 })
    .catch((e: Error) => console.log('goto error:', e.message));

  let title = '';
  for (let i = 0; i < 8; i++) {
    await page.waitForTimeout(4000);
    title = await page.title().catch(() => '');
    console.log(`[${i}] title=${JSON.stringify(title)} url=${page.url()}`);
    if (!/just a moment|security verification/i.test(title)) break;
  }

  const blocked = /just a moment|security verification|attention required/i.test(title);
  console.log(`BOT_CHECK=${blocked ? 'yes' : 'no'}`);
  await page.screenshot({ path: shot }).catch((e: Error) => console.log('screenshot error:', e.message));
  console.log(`screenshot=${shot}`);

  if (!blocked && mode === 'search') {
    const rows = await page.evaluate(() => {
      const links = [...document.querySelectorAll('a[href*="/Products/Singles/"]')] as HTMLAnchorElement[];
      return links.slice(0, 40).map((a) => {
        const row = a.closest('[id^="productRow"], .row, tr');
        const tips = row
          ? [...row.querySelectorAll('[data-bs-original-title], [title], [aria-label]')]
              .map(
                (el) =>
                  el.getAttribute('data-bs-original-title') ||
                  el.getAttribute('title') ||
                  el.getAttribute('aria-label')
              )
              .filter(Boolean)
              .slice(0, 6)
          : [];
        return {
          href: a.getAttribute('href'),
          text: (a.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 80),
          rowId: row?.id ?? null,
          rowClass: row?.className?.toString().slice(0, 60) ?? null,
          rowText: (row?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 160),
          tips,
        };
      });
    });
    console.log('SEARCH_ROWS=' + JSON.stringify(rows, null, 1));
    const pager = await page.evaluate(() =>
      [...document.querySelectorAll('a[href*="site="], [aria-label*="page" i]')]
        .slice(0, 8)
        .map((el) => ({
          tag: el.tagName,
          href: el.getAttribute('href'),
          label: el.getAttribute('aria-label'),
          text: (el.textContent ?? '').trim().slice(0, 30),
        }))
    );
    console.log('PAGER=' + JSON.stringify(pager));
  }

  if (!blocked && mode === 'product') {
    const info = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('.article-row')].slice(0, 6).map((row) => ({
        tips: [...row.querySelectorAll('[data-bs-original-title], [title]')]
          .map((el) => el.getAttribute('data-bs-original-title') || el.getAttribute('title'))
          .filter(Boolean),
        seller: row.querySelector('a[href*="/Users/"]')?.textContent?.trim() ?? null,
        condition: row.querySelector('.article-condition')?.textContent?.trim() ?? null,
        price:
          row.querySelector('.price-container')?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
        cartButton: Boolean(row.querySelector('button[aria-label="Put in shopping cart"]')),
        buttons: [...row.querySelectorAll('button')].map((b) => b.getAttribute('aria-label')),
      }));
      const filterFields = [...document.querySelectorAll('form input[name], form select[name]')]
        .map((el) => `${el.tagName}:${el.getAttribute('name')}=${(el as HTMLInputElement).value}`)
        .slice(0, 80);
      const info = [...document.querySelectorAll('.info-list-container dt, .info-list-container dd')]
        .map((el) => (el.textContent ?? '').replace(/\s+/g, ' ').trim())
        .slice(0, 30);
      return {
        h1: document.querySelector('h1')?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
        articleRows: document.querySelectorAll('.article-row').length,
        rows,
        filterFields,
        info,
      };
    });
    console.log('PRODUCT=' + JSON.stringify(info, null, 1));
  }

  await browser.close(); // disconnects only; Chrome keeps running
}

main().catch((e) => {
  console.error('probe failed:', e instanceof Error ? e.message : e);
  process.exit(1);
});
