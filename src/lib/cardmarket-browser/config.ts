import { existsSync } from 'fs';
import { resolve } from 'path';
import {
  DEFAULT_SELLER_RULES,
  parseCondition,
  type CardmarketCondition,
  type SellerRules,
} from './seller-rules';

/** `CARDMARKET_MIN_CONDITION`: a condition name or abbreviation ("Near Mint", "EX"); "any"/"off" disables. */
function minConditionFromEnv(): CardmarketCondition | null {
  const raw = process.env.CARDMARKET_MIN_CONDITION?.trim();
  if (!raw) return DEFAULT_SELLER_RULES.minCondition ?? null;
  if (/^(any|off|none)$/i.test(raw)) return null;
  const parsed = parseCondition(raw);
  if (!parsed) {
    throw new Error(
      `CARDMARKET_MIN_CONDITION="${raw}" is not a Cardmarket condition (use e.g. "Near Mint", "EX", or "any").`
    );
  }
  return parsed;
}

/** `CARDMARKET_LANGUAGES`: comma-separated Cardmarket language names; "any" disables. */
function languagesFromEnv(): string[] {
  const raw = process.env.CARDMARKET_LANGUAGES?.trim();
  if (!raw) return DEFAULT_SELLER_RULES.languages ?? [];
  if (/^(any|off|none)$/i.test(raw)) return [];
  return raw
    .split(',')
    .map((l) => l.trim())
    .filter(Boolean);
}

export type CardmarketBrowserConfig = {
  /** Playwright storageState JSON (login once via npm run cardmarket:login). */
  storageStatePath: string;
  /** e.g. https://www.cardmarket.com/en/Magic */
  gameBasePath: string;
  headless: boolean;
  /** Never true in automation unless explicitly placing orders. */
  allowCheckout: boolean;
  sellerRules: SellerRules;
  /** Datacenter Playwright hits MKM bot checks — default off on server. */
  allowServerAutomation: boolean;
  /** Real Chrome remote debugging (npm run cardmarket:chrome-debug). */
  cdpUrl: string;
  /**
   * Copy cookies from the saved storageState file into Chrome before the first page is used.
   * The queue worker turns this off: its Chrome keeps its own profile, and an old cookie file
   * would overwrite a fresh login.
   */
  applyStoredSession: boolean;
};

const DEFAULT_GAME_BASE = 'https://www.cardmarket.com/en/Magic';

export function loadCardmarketBrowserConfigFromEnv(): CardmarketBrowserConfig {
  const storageStatePath = resolve(
    process.cwd(),
    process.env.CARDMARKET_BROWSER_STORAGE ?? '.cardmarket/storage.json'
  );
  const countriesRaw = process.env.CARDMARKET_SELLER_COUNTRIES ?? 'Germany';
  const sellerCountries = countriesRaw
    .split(',')
    .map((c) => c.trim())
    .filter(Boolean);

  const minSalesRaw = process.env.CARDMARKET_MIN_SELLER_SALES ?? '100';
  const minSellerSales = Number.parseInt(minSalesRaw, 10);

  const allowServerAutomation = process.env.CARDMARKET_SERVER_AUTOMATION === 'true';

  return {
    storageStatePath,
    gameBasePath: process.env.CARDMARKET_BROWSER_GAME_BASE ?? DEFAULT_GAME_BASE,
    headless: process.env.CARDMARKET_BROWSER_HEADLESS !== 'false',
    allowCheckout: process.env.CARDMARKET_ALLOW_CHECKOUT === 'true',
    allowServerAutomation,
    cdpUrl: process.env.CARDMARKET_CDP_URL?.trim() ?? 'http://127.0.0.1:9222',
    applyStoredSession: process.env.CARDMARKET_APPLY_STORED_SESSION !== 'false',
    sellerRules: {
      sellerCountries: sellerCountries.length > 0 ? sellerCountries : DEFAULT_SELLER_RULES.sellerCountries,
      minSellerSales: Number.isFinite(minSellerSales)
        ? minSellerSales
        : DEFAULT_SELLER_RULES.minSellerSales,
      minCondition: minConditionFromEnv(),
      languages: languagesFromEnv(),
    },
  };
}

export function isCardmarketBrowserConfigured(config?: CardmarketBrowserConfig): boolean {
  const c = config ?? loadCardmarketBrowserConfigFromEnv();
  return existsSync(c.storageStatePath);
}

export function assertCheckoutAllowed(config: CardmarketBrowserConfig): void {
  if (!config.allowCheckout) {
    throw new Error(
      'Cardmarket checkout is disabled. Set CARDMARKET_ALLOW_CHECKOUT=true only when intentionally placing orders.'
    );
  }
}
