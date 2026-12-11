#!/usr/bin/env tsx
/**
 * Dry run: which Cardmarket product and which listing would be bought for a card?
 * It searches, matches the printing and reads the listings exactly like the worker does, but
 * puts NOTHING in the cart.
 *
 *   npm run cardmarket:dry-run -- --game POKEMON --name "Umbreon VMAX" --set "SWSH07: Evolving Skies" --number 095/203
 *   npm run cardmarket:dry-run -- cards.json
 *
 * cards.json: [{ "cardName": "…", "sourceGame": "MAGIC_THE_GATHERING", "setName": "…", "setCode": "…", "collectorNumber": "…" }]
 *
 * Needs the Cardmarket Chrome (remote debugging) with a signed-in session, like the worker.
 * It uses the same single tab, so do not run it while the worker is filling a cart.
 */
import dotenv from 'dotenv';
import { readFileSync } from 'fs';
import { resolve } from 'path';

dotenv.config({ path: resolve(process.cwd(), '.env.local') });
dotenv.config();

import { loadCardmarketBrowserConfigFromEnv } from '../src/lib/cardmarket-browser/config';
import {
  CardmarketBrowserFulfillment,
  CardmarketProductMatchError,
} from '../src/lib/cardmarket-browser/fulfillment';
import { CardmarketBotCheckError } from '../src/lib/cardmarket-browser/bot-guard';
import { cardmarketGameSlugFor } from '../src/lib/cardmarket-browser/cardmarket-game';

type Card = {
  cardName: string;
  sourceGame?: string | null;
  setName?: string | null;
  setCode?: string | null;
  collectorNumber?: string | null;
  cardmarketProductUrl?: string | null;
};

function cardsFromArgs(argv: string[]): Card[] {
  if (argv[0]?.endsWith('.json')) {
    const parsed: unknown = JSON.parse(readFileSync(resolve(process.cwd(), argv[0]), 'utf8'));
    if (!Array.isArray(parsed)) throw new Error('The JSON file must contain a list of cards.');
    return parsed as Card[];
  }
  const flag = (name: string): string | null => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? (argv[i + 1] ?? null) : null;
  };
  const cardName = flag('name');
  if (!cardName) {
    throw new Error('Usage: cardmarket-dry-run --name "<card>" [--game POKEMON] [--set "<set>"] [--number 123] | cards.json');
  }
  return [
    {
      cardName,
      sourceGame: flag('game'),
      setName: flag('set'),
      setCode: flag('code'),
      collectorNumber: flag('number'),
      cardmarketProductUrl: flag('url'),
    },
  ];
}

async function main(): Promise<void> {
  const cards = cardsFromArgs(process.argv.slice(2));
  // Like the worker: this Chrome keeps its own profile, never overwrite its cookies from a file.
  const config = { ...loadCardmarketBrowserConfigFromEnv(), applyStoredSession: false };
  const fulfillment = new CardmarketBrowserFulfillment(config);

  let failed = 0;
  try {
    const session = await fulfillment.checkSession({ navigate: false });
    if (session.state !== 'ok') {
      throw new Error(
        session.state === 'bot_check'
          ? 'Cardmarket shows its security check — pass it by hand in the Cardmarket browser first.'
          : 'The Cardmarket browser is not signed in.'
      );
    }
    console.log(`Signed in${session.username ? ` as ${session.username}` : ''}. Dry run — the cart is not touched.\n`);

    for (const card of cards) {
      const label = [card.cardName, card.setName, card.collectorNumber ? `#${card.collectorNumber}` : null]
        .filter(Boolean)
        .join(' · ');
      try {
        const game = cardmarketGameSlugFor(card.sourceGame ?? null, card.cardName, card.cardmarketProductUrl);
        const found = await fulfillment.previewPrinting(
          {
            cardName: card.cardName,
            setName: card.setName,
            setCode: card.setCode,
            collectorNumber: card.collectorNumber,
            productUrl: card.cardmarketProductUrl,
          },
          game
        );
        const l = found.selectedListing;
        console.log(`OK    ${label}`);
        console.log(`      product: ${found.productUrl}  (matched by ${found.matchedBy})`);
        console.log(
          `      listing: ${l.priceLabel ?? '?'} · ${l.seller ?? '?'} · ${l.itemLocation ?? '?'} · ${l.salesCount ?? '?'} sales · ${l.condition ?? 'condition ?'} · ${l.language ?? 'language ?'}\n`
        );
      } catch (error) {
        if (error instanceof CardmarketBotCheckError) throw error;
        failed++;
        const kind = error instanceof CardmarketProductMatchError ? 'NO MATCH' : 'FAILED';
        console.log(`${kind} ${label}`);
        console.log(`      ${error instanceof Error ? error.message : String(error)}\n`);
      }
    }
  } finally {
    await fulfillment.close();
  }
  console.log(`${cards.length - failed} of ${cards.length} card(s) resolved.`);
  if (failed > 0) process.exitCode = 2;
}

main().catch((error) => {
  console.error('dry run stopped:', error instanceof Error ? error.message : error);
  process.exit(1);
});
