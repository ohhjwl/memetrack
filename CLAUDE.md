# MemeTrack — project brief for Claude

Non-custodial Solana memecoin desk. Paper trading + real wallet swaps through Jupiter. TanStack Start + React 19 + Tailwind v4. Deployed by dragging the folder onto Vercel (not the zip).

## Stack

- TanStack Start 1.168.60, React 19, Vite, Tailwind v4
- Better Auth (email/password). First account is admin.
- Neon Postgres for accounts (`DATABASE_URL`) and the paper-trading leaderboard ledger. The paper book shown on the desk, theme, wallets, and settings stay in localStorage.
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
| `STRIPE_SECRET_KEY` | Secret. Stripe `sk_live_…` (or `sk_test_…`). Without it the card buttons hide and only SOL/USDC shows. |
| `STRIPE_WEBHOOK_SECRET` | Secret. `whsec_…` from the webhook endpoint `https://www.memetrack.lol/api/stripe/webhook`. |
| `PAYMENTS_SOL_WALLET` | Public wallet that receives SOL/USDC plan payments. Falls back to the fee wallet. |
| `SOLANA_RPC_URL` | Optional paid RPC for payment checks. Public RPCs are the fallback. |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | Web push keys for alerts. Make once with `npx web-push generate-vapid-keys`. Private key is a Secret. |
| `VAPID_SUBJECT` | Optional. `mailto:you@example.com` or the site URL. |
| `CRON_SECRET` | Random string. Protects `/api/alerts/run`. |
| `TELEGRAM_BOT_TOKEN` | Optional. From @BotFather. Turns on Telegram alerts. Secret. |
| `TELEGRAM_BOT_USERNAME` | Optional. Bot username without @. Looked up from the token if unset. |

Neon project: `crimson-grass-44692187` in org `org-lingering-frost-54079152`.

## Key files

- `src/components/discover.tsx` — main desk (token list, filters, search, header, views)
- `src/components/coin-chart.tsx` — full chart. Right axis and OHLC strip are market cap.
- `src/components/trade-ticket.tsx` — buy/sell ticket (SOL presets for wallet, dollar presets for paper)
- `src/components/paper-desk.tsx` — Portfolio view (paper equity, calendar, fills, CSV, connected SOL)
- `src/components/trader-panel.tsx` — trader profile from the leaderboard (paper P&L, calendar, open positions, recent paper trades)
- `src/components/leaderboard.tsx` — Traders board, `useLeaderboard`, leaderboard privacy card in Settings
- `src/lib/leaderboard.ts` / `paper-ledger.server.ts` / `leaderboard-core.ts` — server ledger and ranking; `paper-sync.ts` mirrors new paper fills to it
- `src/components/wallet-bar.tsx` — multi-wallet switcher
- `src/lib/jupiter.ts` — quote, swap, fee, priority fee, RPC fallbacks, SOL price
- `src/lib/paper.ts` — paper book, alerts, fills
- `src/lib/market.ts` — DexScreener trending, search, rug
- `migrations/` — auth, profiles, plans, social, payments (0006), paper leaderboard (0007), alerts (0008), referrals (0009)
- `src/lib/referrals.server.ts` / `referrals.ts` / `referrals-core.ts` — referral program. Invite link `/r/<code>` (`src/routes/r.$code.tsx`) saves the code; the desk claims it after sign-in (`src/lib/referral-claim.ts`). Inviter gets 3 plan days per friend signup (max 5 a month, one per network, no own accounts, account must be under 7 days old) and 50% of the friend's first payment as plan days (7–90). Card subscribers get a Stripe balance credit instead of days. Full Stripe refund reverses the upgrade reward. Settings card: `src/components/referral-card.tsx`
- `src/routes/pricing.tsx` + `src/components/pricing-board.tsx` — Plans page: card checkout, SOL/USDC checkout, billing status, payment history
- `src/components/revenue-desk.tsx` + `src/lib/revenue.ts` / `payments/revenue.server.ts` — Admin desk Revenue tab (admin-only server fn): sign-ups, active plans by tier, card/SOL/USDC revenue, run-rate, Stripe refunds (live from Stripe), swap fee collected (read from the fee wallet wSOL account on chain). No new tables or env vars.
- `src/lib/billing.ts` — plan checkout server functions
- `src/lib/payments/` — `grant.server.ts` (the one place payments become plan time), `stripe.server.ts` (fetch-based Stripe, webhook verify), `solana.server.ts` (on-chain verification by reference key), `wallet-pay.ts` (browser transfer)
- `src/routes/api/stripe/webhook.ts` — Stripe webhook
- `src/components/share-card.tsx` — Share sheet (Share to X, Copy link, Download image) on Portfolio and your own trader card
- `src/lib/share.ts` / `share-card-core.ts` / `share-image.server.tsx` — share-card data (from the leaderboard ledger) and the server-rendered 1200x630 PNG (satori + @resvg/resvg-js, bundled Inter/Newsreader fonts)
- `src/routes/s/$id.tsx` — public share page with X/OG preview tags; `src/routes/api/share-image/$id.ts` — the PNG
- `DEPLOY.txt` — Vercel drag-and-drop steps

## Current behavior

- Paper starts with $10,000. Persists across reloads. Free.
- Real swaps: Jupiter, 0.5% platform fee in SOL (`platformFeeBps=50`). Fee falls back to no-fee if the fee account fails.
- Priority fee presets in Settings: Off / Low / Med / High. Saved on device.
- Chart shows market cap on the right scale. Intervals 1m to 1W. Drawing tools on the left.
- Token list filters: trending, new, held, graduated, bonding, pulse, watchlist, perps. Min/Max MC (`50k`, `1.2m`, `2b`).
- Multi-wallet: Phantom, Solflare, Backpack. Active signer must match the selected address.
- Trader leaderboard: real MemeTrack accounts ranked by paper trading. Each paper fill is mirrored to the server (`paper_trades`, `paper_positions`, `paper_accounts`), which re-prices it from DexScreener, so the board can't be edited from the browser. "All" = total P&L since the paper account started, open positions marked to market. "7D" = closed P&L in the last 7 days. Shown as the display name, or "Trader XXXX" if none is set; account names and default handles are never shown. Settings has a switch to hide yourself. Reset paper account also resets the board record.
- Share cards: `/s/<board id>` is a public page (no sign-in) showing a trader's rank, all-time paper P&L %, win rate and best trade from the server ledger, with a big X preview image from `/api/share-image/<id>`. Hidden or banned traders get a neutral MemeTrack card and a "results are private" page, so hiding yourself turns your link off (edge cache up to ~5 min). Pages that set their own preview add `<meta name="share-card" content="own">` so the PWA head middleware keeps their og/twitter tags.
- Rug check is informational only. Risky and Bad do not block trades.
- Price or MC alerts (a number much larger than price is treated as MC). Solscan link on successful swaps.
- Server alerts (`src/lib/alerts/`, `src/components/alerts-card.tsx`, migration `0008_alerts.sql`): starred-coin moves, armed price/MC targets, and pump.fun coins near graduation, sent by web push and Telegram. `/api/alerts/run` does one check; a scheduler must call it every minute or two with `Authorization: Bearer $CRON_SECRET` or `?key=$CRON_SECRET`. Alert links open `/app?coin=chain:address`. Graduation progress is estimated as market cap / (410 SOL x SOL price).
- Press `P` to open Portfolio. Press `/` to focus search.
- Sign-in shows an optional Instagram follow popup for `https://instagram.com/oh.jwl`. Discord is not required.
- Theme default is grey/black. Settings persist.
- Footer has one perp marquee.
- Paid plans: Stripe subscriptions (monthly, 3, 6 or 12 month billing) or one-off SOL/USDC payments for a period. Paid time lives in `profiles.plan_expires_at` (period end + 2 days grace); an expired plan reads as free everywhere. A plan set by an admin has no end date. Every payment is recorded in `payments`, keyed by Stripe invoice id or `sol:<signature>`, so retries never double-grant. You can't switch to a different plan while paid time on another is left; same-plan payments stack.

## Intentionally not in the product

- Learn modules are not linked from the live desk yet. Plans (what they unlock is Learn) are sold at `/pricing`.
- No site-held funds. No private keys. No mandatory Discord.

## Deploy

Unzip, then drag the `memetrack` folder (the one with `package.json`) onto vercel.com/new. Do not drag the zip. Set the env vars above, then redeploy. See `DEPLOY.txt`.
