# MemeTrack — project brief for Claude

Non-custodial Solana memecoin desk. Paper trading + real wallet swaps through Jupiter. TanStack Start + React 19 + Tailwind v4. Deployed by dragging the folder onto Vercel (not the zip).

## Stack

- TanStack Start 1.168.60, React 19, Vite, Tailwind v4
- Better Auth (email and password only; no Google/X). The oldest account is admin. Handles are unique.
- Neon Postgres for accounts (`DATABASE_URL`), the paper-trading leaderboard ledger, paper orders, weekly contests, saved wallets (public address + name only), followed wallets and starred coins. The paper book shown on the desk, theme, and settings stay in localStorage.
- Jupiter lite swap API for real SOL buys/sells. User wallet signs every tx. No keys are stored.
- DexScreener for market data. lightweight-charts for the candle chart.
- `@solana/web3.js` for the signed transaction.

## How to run

```bash
npm install
npm run dev
```

Open http://localhost:8080

## Environment variables

These live in Vercel project settings (or a local `.env.local` that is not in this zip):

| Name | Notes |
| --- | --- |
| `DATABASE_URL` | Neon `postgresql://` string. Accounts need this. |
| `BETTER_AUTH_SECRET` | 32+ random characters. |
| `BETTER_AUTH_URL` | Exact site origin, no trailing slash. Production is `https://www.memetrack.lol`. A bare `.vercel.app` URL fails login. |
| `VITE_AUTH_ENABLED` | `true` |
| `VITE_JUPITER_FEE_WALLET` | Public wallet that receives the 0.5% swap fee (old name `VITE_JUPITER_FEE_ACCOUNT` still read). Jupiter pays its wrapped SOL token account, which must exist: the admin desk "Swap fee" card checks it and can open it. Set Type to Config, not Secret. No code fallback: unset means no swap fee and no SOL/USDC plan checkout. |
| `VITE_SWAP_FEE_BPS` | Optional. Swap fee in basis points, default 50 (0.5%), 0 = off, capped at 200. The one setting for the rate (`src/lib/swap-fee.ts`); every label reads it. |
| `JUPITER_API_KEY` | Optional. Secret. Free key from portal.jup.ag. Turns on `/api/jupiter/*` (`src/routes/api/jupiter/$.ts`), a relay for quote/swap/price only; the browser tries it first and falls back to lite-api.jup.ag, then api.jup.ag. |
| `STRIPE_SECRET_KEY` | Secret. Stripe `sk_live_…` (or `sk_test_…`). Without it the card buttons hide and only SOL/USDC shows. |
| `STRIPE_WEBHOOK_SECRET` | Secret. `whsec_…` from the webhook endpoint `https://www.memetrack.lol/api/stripe/webhook`. |
| `PAYMENTS_SOL_WALLET` | Public wallet that receives SOL/USDC plan payments. Falls back to the fee wallet. |
| `SOLANA_RPC_URL` | Optional paid RPC for payment checks. Public RPCs are the fallback. |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | Web push keys for alerts. Make once with `npx web-push generate-vapid-keys`. Private key is a Secret. |
| `VAPID_SUBJECT` | Optional. `mailto:you@example.com` or the site URL. |
| `CRON_SECRET` | Random string. Protects `/api/alerts/run`. |
| `TELEGRAM_BOT_TOKEN` | Optional. From @BotFather. Turns on Telegram alerts. Secret. |
| `TELEGRAM_BOT_USERNAME` | Optional. Bot username without @. Looked up from the token if unset. |
| `SOLANA_TRACKER_API_KEY` | Optional. Secret. Free Solana Tracker data API key. Turns on the Axiom tab of the Traders board (`/v2/pnl/leaderboard/top?platform=axiom`). Unset: the tab says it needs the key. |
| `COPYTOP_API_KEY` | Optional. Secret. copy.top key (free, by email). pump.fun and Fomo tabs work without it at about 20 calls a minute; the server caches each board 3 minutes. |

Neon project: `crimson-grass-44692187` in org `org-lingering-frost-54079152`.

## Key files

- `src/components/discover.tsx` — main desk (token list, filters, search, header, views)
- `src/components/coin-chart.tsx` — full chart. Right axis is market cap or price (MC/Price switch, saved on device). Draws your fills as B/S markers, a solid entry line per position (paper amber, wallet green, with live P&L chip), a live MC line, and dashed order lines (`orders: ChartOrderLine[]`). Price/MC refresh from DexScreener every 5s, candles every 30s.
- `src/lib/live-fills.ts` — real wallet swaps made on MemeTrack, logged on this device (price at send time) so the chart can show wallet entry. Merged with the on-chain history below (chain copy wins by signature).
- Wallet history (full on-chain trade history): `src/lib/wallet-history-core.ts` (pure, tests), `wallet-history.server.ts` (scan + SOL daily prices), `wallet-history.ts` (server fns, sign-in and wallet in `saved_wallets` required), `use-wallet-history.ts` (desk hook), `src/components/wallet-history-card.tsx` (Portfolio card with per-wallet status, realized P&L, Read again). Migration `0016_wallet_history.sql`: `wallet_history_scans` (cursor per address, lease), `wallet_swaps` (address + signature, no user id), `sol_daily_prices`. Each scan step reads ~8 s of transactions (new ones first, then walks back), cap 20,000 transactions per wallet; an RPC failure keeps the cursor so nothing is skipped. Swaps are decoded with `parseSwap` from wallet-tracker-core; SOL is valued at that UTC day's SOL price (Kraken daily, Coinbase for older days), USDC/USDT at face. Coin-for-coin swaps and coins received by transfer have no cost and are left out of P&L. The desk merges these fills with `live-fills` in discover.tsx (`mergeWalletFills`), so the P&L calendar, Portfolio and the chart's wallet entry line all use them. `SOLANA_RPC_URL` (paid RPC) makes big wallets read much faster.
- `src/components/trade-ticket.tsx` — buy/sell ticket (SOL presets for wallet, dollar presets for paper)
- `src/components/paper-desk.tsx` — Portfolio view (paper equity, calendar, fills, CSV, connected SOL)
- `src/components/pnl-calendar.tsx` + `src/lib/pnl-calendar-core.ts` (tests) — P&L calendar on Portfolio: All / Paper / Wallet source, Month view (tinted day cells, weekly totals column, day drill-down with each closed trade, arrow keys) and Year view (12 mini heatmaps). Stats: period P&L, win rate, best/worst day, green days, avg day, green streak, trades/day. Wallet P&L is estimated from `live-fills` (average cost per wallet + coin, sells of coins bought elsewhere skipped). Source and week start (Sun/Mon) saved in `mt-pnl-cal`.
- `src/components/trader-panel.tsx` — trader profile from the leaderboard (paper P&L, calendar, open positions, recent paper trades)
- `src/components/leaderboard.tsx` — Traders board, `useLeaderboard`, leaderboard privacy card in Settings
- `src/components/platform-board.tsx` + `src/lib/platform-board*.ts` — pump.fun / Axiom / Fomo tabs on the Traders board (tab picked is saved in `mt-trader-source`). Real third-party data only: pump.fun and Fomo from copy.top `/v1/traders` (free, rows split by their `platforms` tag), Axiom from Solana Tracker (needs `SOLANA_TRACKER_API_KEY`). None of the three platforms has its own public leaderboard API. Windows 7D / 30D, top 50 by realized P&L, cached 3 min on the server with a 1 h stale fallback. Axiom rows open the wallet in the wallet tracker; pump.fun / Fomo rows link to the copy.top profile (no wallet given).
- `src/lib/leaderboard.ts` / `paper-ledger.server.ts` / `leaderboard-core.ts` — server ledger and ranking; `paper-sync.ts` mirrors new paper fills to it
- `src/components/wallet-bar.tsx` — Wallets: `WalletManager` (connect, paste, rename, switch, remove with confirm + Undo) shared by the header Wallets dialog and Settings > Wallets
- `src/lib/saved-wallets.ts` / `saved-wallets-core.ts` / `use-saved-wallets.ts` — saved wallets on the account (migration `0011_saved_wallets.sql`). Max 8. Refuses private keys and seed phrases in the browser and on the server. First sign-in on a device merges that device's list into the account; after that the account wins. Deleting a connected wallet also disconnects it, and it is not re-added on the next visit.
- `src/components/launch-feed.tsx` + `src/lib/launches.ts` / `launches-core.ts` — Launches tab: live feed of new Solana pools (GeckoTerminal new_pools + DexScreener latest profiles, merged, under 24h), polled every 8s through a server function with a 6s shared cache (falls back to direct browser fetch). Filters: min safety score, min liquidity, max age, pump vs other dex (saved on device). Quick buy in paper dollars or wallet SOL. Pause holds the list still.
- `src/components/settings-page.tsx` — Settings, in tabs: Account, Wallets, Trading, Alerts, Layout, Display, Privacy & data (last tab saved in `mt-settings-tab`). Search box at the top (index in `src/lib/settings-tools.ts`, `searchSettings`); a result switches tab and flashes the card (`data-find` on Card/SettingRow). Privacy & data has Backup and reset: download/restore a JSON of this browser's settings and reset them (`DEVICE_SETTING_KEYS`; never the paper book or wallets).
- Desk layout (resizable, show/hide panels): `src/lib/desk-layout-core.ts` (panel catalog `DESK_PANELS`, layout rules, presets, tests), `src/components/desk-layout.tsx` (`DeskGrid` with drag/keyboard splitters, `LayoutRail` sidebar, `LayoutDrawer`/`LayoutEditor`), `src/lib/use-desk-layout.ts` (saved per user: device cache `mt-desk-layout[:userId]` + account table `desk_layouts`, migration `0015_desk_layouts.sql`, server fns in `src/lib/desk-layout.ts`). To add a desk panel: add an entry to `DESK_PANELS`, a case in `renderDeskPanel()` in discover.tsx, and optionally an icon in `PANEL_ICONS`; saved layouts get it in its home column automatically. Phones ignore the layout and show panels by their `pane` (bottom tab). Press `L` for the layout sidebar. Panels: Hot, Traders, Coins, Your positions, Trade tape, Callouts, plus Platform traders (`PlatformPanel` in platform-board.tsx, a pump.fun / Axiom / Fomo board on its own, pick saved in `mt-platform-panel`) and P&L calendar (`PnlCalendar bare`); those two start hidden. The trader profile viewer stays an overlay opened from any board row.
- `src/components/controls.tsx` — accessible `Switch` (role=switch), `Segmented` (radio group, arrow keys) and `SettingRow`
- `src/lib/a11y.ts` — display prefs (`mt-a11y`: text size, higher contrast, reduce motion) applied as `data-text` / `data-contrast` / `data-motion` on `<html>` by an inline script in `__root`; `withContrast()` lifts faint text and borders to WCAG AA without changing the palette; `useModal()` gives overlays Escape, focus trap and focus return
- `src/lib/jupiter.ts` — quote, swap, fee, priority fee, RPC fallbacks, SOL price
- `src/lib/paper.ts` — paper book, alerts, fills
- `src/lib/market.ts` — DexScreener trending, search, rug
- `src/components/callouts-feed.tsx` — Callouts panel: the biggest 1h movers as a feed that re-prices every 15 s; new calls slide in highlighted
- Orders: `src/lib/orders-core.ts` (pure rules + tests), `src/lib/paper-orders.server.ts` (server order book and execution), `src/lib/orders.ts` (server fns), `src/lib/orders-client.ts` (desk polling, wallet stops), `src/components/order-ticket.tsx` (Limit / Stop tabs in the ticket and the Orders list), Jupiter Trigger client at the bottom of `src/lib/jupiter.ts`, migration `0010_orders.sql`
- `migrations/` — auth, profiles, plans, social, payments (0006), paper leaderboard (0007), alerts (0008), referrals (0009), orders (0010), saved wallets (0011), wallet follows (0012), watchlists (0013), weekly contests (0014), desk layouts (0015), launch alerts (0016). `scripts/migrate.mjs` runs them by file name on build, once each.
- `src/components/wallet-desk.tsx` + `src/lib/wallet-tracker*.ts` — Wallet tracker (Wallets view): paste any Solana wallet to see SOL, priced holdings and recent swaps (decoded from chain via the RPCs in `payments/solana.server.ts`, priced by DexScreener). Follow list lives in `wallet_follows` when signed in (merged with the device list), up to 25. `src/lib/alerts/wallets.server.ts` sends "<wallet> bought <coin>" alerts from `/api/alerts/run` (cursor per wallet in `wallet_cursors`, first sight announces nothing, buys older than 20 min skipped, optional min $ size). `/app?wallet=<address>` opens a wallet.
- `src/lib/referrals.server.ts` / `referrals.ts` / `referrals-core.ts` — referral program. Invite link `/r/<code>` (`src/routes/r.$code.tsx`) saves the code; the desk claims it after sign-in (`src/lib/referral-claim.ts`). Inviter gets 3 plan days per friend signup (max 5 a month, one per network, no own accounts, account must be under 7 days old) and 50% of the friend's first payment as plan days (7–90). Card subscribers get a Stripe balance credit instead of days. Full Stripe refund reverses the upgrade reward. Settings card: `src/components/referral-card.tsx`
- `src/lib/contest-core.ts` / `contest.server.ts` / `contest.ts` + `src/components/contest-desk.tsx` — weekly paper-trading contest (Contest view, strip above the Traders board)
- `src/routes/pricing.tsx` + `src/components/pricing-board.tsx` — Plans page: card checkout, SOL/USDC checkout, billing status, payment history
- `src/components/revenue-desk.tsx` + `src/lib/revenue.ts` / `payments/revenue.server.ts` — Admin desk Revenue tab (admin-only server fn): sign-ups, active plans by tier, card/SOL/USDC revenue, run-rate, Stripe refunds (live from Stripe), swap fee collected (read from the fee wallet wSOL account on chain). No new tables or env vars.
- `src/lib/billing.ts` — plan checkout server functions
- `src/lib/payments/` — `grant.server.ts` (the one place payments become plan time), `stripe.server.ts` (fetch-based Stripe, webhook verify), `solana.server.ts` (on-chain verification by reference key), `wallet-pay.ts` (browser transfer)
- `src/routes/api/stripe/webhook.ts` — Stripe webhook
- `src/components/share-card.tsx` — Share sheet (Share to X, Copy link, Download image) on Portfolio and your own trader card
- `src/lib/share.ts` / `share-card-core.ts` / `share-image.server.tsx` — share-card data (from the leaderboard ledger) and the server-rendered 1200x630 PNG (satori + @resvg/resvg-js, bundled Inter/Bricolage Grotesque fonts)
- `src/routes/s/$id.tsx` — public share page with X/OG preview tags; `src/routes/api/share-image/$id.ts` — the PNG
- `DEPLOY.txt` — Vercel drag-and-drop steps
- Installable app (PWA): `public/manifest.webmanifest` (start `/app`, shortcuts `?tab=tokens|traders|portfolio`), `public/sw.js` (offline page, cached `/assets/`, web push; bump `VERSION` when the precache list changes), `public/offline.html`, maskable icons, `public/splash/` iOS launch screens (`node scripts/make-app-icons.mjs "$PWD"`, list in `src/lib/pwa-splash.ts`). `src/lib/pwa.ts` registers the worker and holds the install prompt; `src/components/install-app.tsx` has the desk install banner (second visit, snoozes 14 days) and the Settings "MemeTrack app" card. `src/components/bottom-nav.tsx` is the phone/tablet tab bar (below `lg`); `src/lib/back-close.ts` makes phone Back close the coin, trader card or open view. Safe-area helpers `pt-safe`/`pb-safe`/`px-safe` in `styles.css`.

## Current behavior

- Paper starts with $10,000. Persists across reloads. Free.
- Real swaps: Jupiter, 0.5% platform fee in SOL (`platformFeeBps` from `VITE_SWAP_FEE_BPS`, default 50). The fee goes to the fee wallet's wrapped SOL account. If that account doesn't exist yet the swap runs with no fee and the ticket says "no platform fee"; if it exists and Jupiter won't build the swap with the fee, the swap is stopped, never retried fee-free. `feeTaken` on a swap result is true only when Jupiter's quote echoed the fee.
- Priority fee presets in Settings: Off / Low / Med / High. Saved on device.
- Chart shows market cap (or price) on the right scale. Intervals 1m to 1W. Drawing tools on the left. The old random "bubbles" (made-up trader tags) are gone; markers are only your own fills.
- Multi-wallet: Phantom, Solflare, Backpack, or a pasted public address. Saved to the account, so they follow you across devices. Delete asks to confirm and has Undo. Active signer must match the selected address.
- Chart shows market cap on the right scale. Intervals 1m to 1W. Drawing tools on the left.
- Token list filters: trending, new, launches, held, graduated, bonding, pulse, watchlist, perps. Min/Max MC (`50k`, `1.2m`, `2b`).
- Traders board tabs: MemeTrack (paper accounts, below), pump.fun, Axiom, Fomo (real traders from copy.top / Solana Tracker, not MemeTrack accounts; no follow button on those).
- Trader leaderboard: real MemeTrack accounts ranked by paper trading. Each paper fill is mirrored to the server (`paper_trades`, `paper_positions`, `paper_accounts`), which re-prices it from DexScreener, so the board can't be edited from the browser. "All" = total P&L since the paper account started, open positions marked to market. "7D" = closed P&L in the last 7 days. Shown as the display name, or "Trader XXXX" if none is set; account names and default handles are never shown. Settings has a switch to hide yourself. Reset paper account also resets the board record.
- Weekly contests: Monday 00:00 to Sunday 23:59 UTC. Every fill the leaderboard ledger accepts is also copied into a fresh $10,000 contest book for that week (`contest_accounts`, `contest_positions`), at the server price; buys are capped at contest cash, and sells of coins bought before the week are ignored. Score = contest equity minus $10,000, open positions marked to market. Finished weeks are settled once (by `/api/alerts/run` or the next Contest view load): standings go to `contest_results`, and the top 3 eligible traders get 14 / 7 / 3 plan days through the referral reward path (`grantPlanDays`, Stripe credit for card subscribers). Eligible = visible on the board, 3+ closed trades that week, finished up, account 3+ days old, one prize per email identity. Resetting the paper account doesn't restart the week. Winners who later hide show as "Private trader" in history.
- Share cards: `/s/<board id>` is a public page (no sign-in) showing a trader's rank, all-time paper P&L %, win rate and best trade from the server ledger, with a big X preview image from `/api/share-image/<id>`. Hidden or banned traders get a neutral MemeTrack card and a "results are private" page, so hiding yourself turns your link off (edge cache up to ~5 min). Pages that set their own preview add `<meta name="share-card" content="own">` so the PWA head middleware keeps their og/twitter tags.
- Orders (ticket tabs Market / Limit / Stop; on Sell they read Take profit / Stop loss, on Buy Limit / Breakout). Trigger typed as MC (default) or price; MC is turned into a price with the supply seen when placing.
  - Paper: stored in `paper_orders` and filled on the server through the same ledger as paper trades (`paper_trades.client_id = 'ord:<id>'`), at the live DexScreener price when the trigger is crossed (can be past the level on a fast move). Checked by `/api/alerts/run` (all users, fresh prices) and by an open desk every 5 s (that user). The desk mirrors fills into the local book under the same fill id. Sells sell the token amount picked when placed (% of bag then), capped at what's held. A take profit can carry a stop loss in the same group (one cancels the other). A full sell cancels other sells on that coin. Expire after 1/7/30/90 days. Max 40 open. Reset paper account cancels them. Fills send a push/Telegram note if alerts are on. Needs sign-in.
  - Wallet limit buy / take profit: Jupiter Trigger v1 on-chain orders (`/trigger/v1/createOrder`, `execute`, `cancelOrder`, `getTriggerOrders`), signed by the wallet. Funds sit in Jupiter's order account until filled or cancelled. Trigger is the SOL rate. No MemeTrack fee on these (Trigger fees need a Jupiter referral account). Min $5.
  - Wallet stop loss: Trigger v1 can't do stops, and Trigger v2 holds funds in a custodial vault and needs an API key, so stops are watched by the open desk (localStorage `mt-wallet-stops`, DexScreener every 10 s) and ask the wallet to approve a market sell when hit; a server price alert is armed too. Breakout buys are paper only.
  - The chart draws a solid entry line per position and a dashed line for every open order on the coin (paper TP/SL/limit, wallet Trigger orders, wallet stops), passed as `orders: ChartOrderLine[]` from `chartOrderLines()` in discover.tsx.
- Watchlist sync (`src/lib/watchlist.ts`, `watchlist-sync.ts`, `watchlist-core.ts`, migration `0013_watchlists.sql`): starred coins are saved to the account in `watchlists` and follow you across devices. A device's first sign-in adds its local stars to the account (never drops any). Stars/unstars are sent as add/remove changes with a version check, so two devices editing at once keep both. The list refreshes on tab focus and every minute. Signed out, stars stay on the device. Server alerts read `watchlists` first, then the old `alert_prefs.watch` copy.
- Rug check is informational only. Risky and Bad do not block trades.
- Price or MC alerts (a number much larger than price is treated as MC). Solscan link on successful swaps.
- Server alerts (`src/lib/alerts/`, `src/components/alerts-card.tsx`, migrations `0008_alerts.sql`, `0016_launch_alerts.sql`): starred-coin moves, armed price/MC targets, pump.fun coins near graduation, new launches, followed-wallet buys and paper order fills, sent by web push and Telegram. New launches use the Launches feed (`fetchLaunches`): coins under 15 min old that pass the user's min safety score (RugCheck via `scoreRug`, up to 12 lookups a run, cached 10 min; no report yet = wait), min liquidity and venue, capped 3/10/30 an hour (`pickLaunchAlerts` in `launches-core.ts`, tested). Telegram bot understands `/start <code>` (link), `/stop`, `/resume`, `/status`, `/help` (`src/lib/alerts/telegram-core.ts`, tested); a chat that blocked the bot is unlinked on the next send. Each run stores `alert_state.last_run`, shown in Settings as "Last check" (red after 10 min), and logs one `[alerts] run` line. `/api/alerts/run` does one check; a scheduler must call it every minute or two with `Authorization: Bearer $CRON_SECRET` or `?key=$CRON_SECRET`. Alert links open `/app?coin=chain:address`. Graduation progress is estimated as market cap / (410 SOL x SOL price).
- Press `P` to open Portfolio. Press `/` to focus search. Esc closes the chart, trader card, wallets and other dialogs. Shortcuts are ignored while typing or inside a dialog.
- Accessibility: skip link to `#main`, real landmarks, labelled inputs, aria-pressed/expanded on toggles, 44px-ish hit areas on small icon buttons for touch (`.tap`), text sizes are rem so Display > Text size scales the whole desk. Ink text passes AA on its own; Display > Higher contrast lifts other presets (and custom colours) per user.
- Sign-in shows an optional Instagram follow popup for `https://instagram.com/oh.jwl`. Discord is not required.
- Look: "Ink & Lime" (Dec 2026). Default theme Ink: near-black surfaces, lime `hot` accent #c8f169 (primary tabs, filters, nav), Bricolage Grotesque bold display headings (`font-display`), Inter for UI. The old grey is the "Grey" preset. Devices that still had the old grey default saved are moved to Ink once (`mt-theme-v`); picking Grey again sticks. Faint text is #858d9b so it passes WCAG AA on every Ink surface. Settings persist.
- Footer has one perp marquee. On phones the footer's legal links (and Sign out) live at the bottom of Settings; a bottom tab bar (Hot, Coins, Tape, Traders, Portfolio) replaces the old pill row.
- The old builder head middleware (`scripts/grok-pwa-shared.mjs`) only adds OG tags now: no second "Grok App" manifest, no Grok icon, no grok.com extensions script, no `?install=1` Grok tutorial.
- Paid plans: Stripe subscriptions (monthly, 3, 6 or 12 month billing) or one-off SOL/USDC payments for a period. Paid time lives in `profiles.plan_expires_at` (period end + 2 days grace); an expired plan reads as free everywhere. A plan set by an admin has no end date. Every payment is recorded in `payments`, keyed by Stripe invoice id or `sol:<signature>`, so retries never double-grant. You can't switch to a different plan while paid time on another is left; same-plan payments stack.

## Intentionally not in the product

- Learn modules are not linked from the live desk yet. Plans (what they unlock is Learn) are sold at `/pricing`.
- No site-held funds. No private keys. No mandatory Discord.

## Deploy

Unzip, then drag the `memetrack` folder (the one with `package.json`) onto vercel.com/new. Do not drag the zip. Set the env vars above, then redeploy. See `DEPLOY.txt`.
