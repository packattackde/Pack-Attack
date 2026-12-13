# Pullforge → Cardmarket fulfillment flow

## How it works

1. A customer completes a **Pullforge** order. Each order line stores the exact printing
   (game, set, set code, collector number) copied from the card at checkout.
2. An **admin** opens [Order Management](/admin/orders) and clicks **Send to Cardmarket** on a
   pending order that is not assigned to a shop. The order is now *queued*.
3. The **Cardmarket worker** (`scripts/cardmarket-worker.ts`) takes one queued order at a time and,
   in a real Chrome that is logged in to Cardmarket:
   - empties the cart,
   - finds the product for each line in the right game catalogue and the right set
     (see “Finding the printing”),
   - adds the cheapest offer that satisfies the seller rules,
   - sets the ship-to address,
   - reports back what it put in the cart (product, seller, price, condition, language).
   - **It never pays.**
4. Admins get an email, and the order shows **Check cart & pay**. Open the cart (any browser
   logged in to the same Cardmarket account), check it, pay on Cardmarket.
5. Click **Mark paid**. Only then does the worker start the next queued order — there is one
   Cardmarket account and one cart, and starting an order empties the cart.

If something goes wrong the order shows **Cardmarket failed** with the reason, and admins get an
email. Fix the cause, click **Retry**.

| State   | Meaning | Buttons |
|---------|---------|---------|
| idle    | not sent | Send to Cardmarket |
| queued  | waiting for the worker (or for the previous cart to be paid) | Cancel |
| running | worker is filling the cart (a few minutes, stopped after 8) | – |
| ready   | cart filled, not paid | Check cart & pay · Mark paid · Fill again |
| error   | not filled, reason shown | Retry · Reset |
| paid    | admin confirmed payment | Reset |

Columns on `Order`: `cardmarketQueuedAt`, `cardmarketStartedAt`, `cardmarketPreparedAt`,
`cardmarketPaidAt`, `cardmarketLastError`, `cardmarketResult`. Logic: `src/lib/cardmarket-queue.ts`.

## Finding the printing

`src/lib/cardmarket-browser/product-match.ts` (unit-tested in `tests/cardmarket/product-match.test.ts`):

- The game comes from the order line (`POKEMON` → `/Pokemon/`, …), not from the card name.
- Pullforge names are cleaned before searching: `Esper Sentinel (Showcase)` → `Esper Sentinel`,
  `Mewtwo ex - 157/128` → `Mewtwo ex`, set `SWSH06: Chilling Reign` → `Chilling Reign`.
- The search results are matched on card name **and** set name / set code; the collector number
  decides between several versions in one set.
- The collector number is confirmed in one of two places (checked on the live site, Dec 2026):
  - **Pokémon** result titles carry it — `Charizard ex (OBF 125)`. The title wins over the link
    slug (Cardmarket has slugs that disagree with their title).
  - **Magic** result titles are just the name, and the regular and `…: Extras` printings are both
    called `Esper Sentinel`. There the worker opens the product page and compares its
    **Number** field; if it differs it tries the sister sets (`…: Extras`, `…: Promos`), at most
    six product pages.
- A **special version** (`(Showcase)`, `(Borderless)`, `(Alternate Art)`, …) is only bought when
  the collector number confirms the product. Otherwise it fails rather than buy the regular,
  cheaper printing.
- Not stored on a Pullforge card, so not matched: foil / reverse-holo finish. Flesh and Blood
  sells "Regular" and "Rainbow Foil" as separate products — those lines need a product link.
- When it cannot decide (other sets only, several versions, old order line without a set) it
  **fails with the list of what it saw** instead of buying the first hit.
- An admin can paste the Cardmarket product address on the order line (expand the order →
  Cardmarket → Printing per card). That link is then used as is.

## Seller rules

Defaults: seller in **Germany**, **≥ 100 sales**, condition **Near Mint or better**, and the
**language of that card** (English when the card has none stored), cheapest offer that fits.
A German card in the pack is bought in German; an English card is bought in English. Do not
weaken the country, sales, or condition rules without the owner's explicit approval.

On an order with several cards, shipping is **8 € per seller**. The worker buys both cards from
one seller only when that seller actually lists every card in the right language and the total,
including that one shipment, is lower than buying each card at its own lowest price (two
shipments would be 16 €).

| Env | Default | |
|-----|---------|-|
| `CARDMARKET_SELLER_COUNTRIES` | `Germany` | comma-separated |
| `CARDMARKET_MIN_SELLER_SALES` | `100` | |
| `CARDMARKET_MIN_CONDITION` | `Near Mint` | `Mint` … `Poor`, or `any` |
| `CARDMARKET_LANGUAGES` | `English` | fallback when a card has no language; the card's own language wins |

The rules are applied twice: as a filter on the product page and again on the offer row that is
about to be bought. If a row does not show its condition or language, the result carries a warning
(“check them in the cart”).

## Where the worker runs

### Server (default)

- Chrome runs on the app server inside a virtual screen: systemd units in `deploy/cardmarket/`
  (`pullforge-mkm-display`, `-wm`, `-chrome`, `-vnc`, `-novnc`). Everything listens on
  `127.0.0.1` only. Chrome keeps its login in `/home/packattack/cardmarket-chrome-profile`.
- The worker runs under pm2:
  `sudo -u packattack pm2 start ecosystem.cardmarket-worker.config.cjs && sudo -u packattack pm2 save`.
  It restarts itself after a deploy (new `.next/BUILD_ID`). Logs: `pm2 logs cardmarket-worker`.
- Secrets live in the app `.env` only: `FULFILLMENT_SCRIPT_KEY`, and optionally
  `CARDMARKET_BROWSER_USERNAME` / `CARDMARKET_BROWSER_PASSWORD` so the worker can sign in by
  itself after a logout (one attempt per logout).
- **Looking at that Chrome** (to sign in, or to pass Cardmarket's “Verify you are human” check):
  on your PC run `npm run cardmarket:remote-view`. It opens an SSH tunnel and the remote view in
  your browser. Keep exactly one tab open in that Chrome.
  The server's `/etc/ssh/sshd_config` allows exactly this one forward
  (`AllowTcpForwarding local` + `PermitOpen 127.0.0.1:6080`); everything else stays refused.
- The worker never clicks or works around the security check. While it is shown — or while the
  browser is logged out — the worker waits, the orders page says so, and admins get one email.

### PC (fallback, if Cardmarket does not accept the server)

- Stop the server worker (`pm2 stop cardmarket-worker`) — only one worker may run.
- `.env.local`: `FULFILLMENT_SCRIPT_KEY` (same as the server) and `PULLFORGE_URL=https://pack-attack.de`.
- Try it: `npm run cardmarket:worker` (opens the agent Chrome, profile `.cardmarket/chrome-mkm-profile`).
- Start it automatically at Windows logon:
  `powershell -ExecutionPolicy Bypass -File scripts\cardmarket-worker-autostart.ps1 -Install`
  (`-Remove` to undo).

## Shipping address

- EU / UK / CH destinations: the customer address is set on the cart.
- Other countries (Cardmarket cannot ship there): with `CARDMARKET_PROCUREMENT_NAME/_STREET/_ZIP/_CITY/_COUNTRY`
  set, the cart ships to that warehouse address; without it the cart is filled, ship-to is left
  alone and the order carries a warning.
- `CARDMARKET_SHIP_MODE=manual` never sets the address.

## One cart, one order

Cardmarket's cart is split by seller, with one shipping address per seller block, and a checkout
settles everything in the cart. The worker therefore handles **one Pullforge order per cart** and
waits for **Mark paid** before the next. All lines of an order must be the same game.

## API

| | |
|-|-|
| `POST /api/admin/orders/:id/cardmarket` | queue / retry / fill again (admin) |
| `GET /api/admin/orders/:id/cardmarket` | state, error, result (admin) |
| `DELETE /api/admin/orders/:id/cardmarket` | take the order out of the flow (admin) |
| `POST /api/admin/orders/:id/cardmarket/paid` | mark the filled cart as paid (admin) |
| `POST /api/admin/orders/:id/cardmarket/product-url` | pin a line to a product page (admin) |
| `GET /api/admin/cardmarket/worker` | worker status, queue length, what blocks the cart (admin) |
| `POST /api/internal/cardmarket/poll` | worker heartbeat + job hand-out (`x-fulfillment-key`) |
| `POST /api/internal/cardmarket/result` | worker reports the outcome (`x-fulfillment-key`) |

## Tools

- `npm run test:cardmarket:unit` — matching, seller rules, ship-to, batching.
- `npm run cardmarket:dry-run -- --game POKEMON --name "Umbreon VMAX" --set "SWSH07: Evolving Skies" --number 095/203`
  (or a `cards.json` list) — runs the worker's real search, printing match and offer selection
  on Cardmarket and prints what it would buy. **Nothing is put in the cart.** Same single tab as
  the worker, so not while a cart is being filled.
- `npm run cardmarket:probe -- <url> [search|product|none] [screenshot.png]` — read-only look at
  a Cardmarket page through the attached Chrome (what links / rows / filters the code sees).
  Use it after Cardmarket changes its pages.

## Superseded

The Chrome extension (`extensions/pullforge-cardmarket`) and the local bridge
(`npm run cardmarket:local-bridge`, `npm run cardmarket:agent`) are no longer used by the admin
page. The extension can be removed from Chrome.
