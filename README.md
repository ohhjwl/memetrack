# MemeTrack

Live memecoin terminal. Trending coins, a full candle chart, paper trading, a wallet tracker, and a buy ticket that books a paper trade or opens Axiom, Pump, or Fomo.

## Deploy

The site runs on Vercel at https://www.memetrack.lol and deploys from this GitHub repo:

- Every push to `main` deploys to production.
- Every pull request gets its own preview link from Vercel.

Environment variables live in Vercel (Settings → Environment Variables), never in this repo. `.env.example` lists every name; `DEPLOY.txt` explains each one, the Stripe webhook, and the alerts scheduler.

Use https://www.memetrack.lol to sign in. A `….vercel.app` preview link cannot log in, because `BETTER_AUTH_URL` points at the real domain.

## Adding a feature

1. Make a branch from `main`.
2. Commit the change (or apply a patch file with `git apply feature.patch`).
3. Open a pull request. Vercel posts a preview link on it.
4. Merge when it looks right. Production redeploys on its own.

## Run it

```bash
npm install
cp .env.example .env   # then fill in DATABASE_URL etc.
npm run dev
```

Then open http://localhost:8080

## What’s in the box

- Click a coin for the full candle chart. Intervals run from 1m to 1W. The left rail has trend lines, rays, rectangles, arrows, free draw, fib, text, and emoji.
- The buy ticket matches a standard amount panel: Buy / Sell, a dollar field, $10 / $100 / $500 / $1000, and a blue confirm button. It fills the paper book. No card is charged.
- Settings gear on the ticket: quick fills, percent sells, stops, alert, venue, wallet swap.
- Paper trading, the rug check, and the live tape are free. Paper starts on.
- Learn is eight modules with quizzes, flashcards, and paper drills. It is free for 30 minutes of use, then it stops.
- Plans: Starter $5/mo (first 3 modules and quizzes), Desk $10/mo (full course, cards, drills), Unlimited $20/mo (adds the review log). 3 months is 10% off, 6 months is 15% off, a year is 20% off. Card checkout is not connected. An admin can set the plan.
- The first account is the admin. Admin lists every account, and can ban a member, clear a bio, or grant free Learn.
- Sign-in shows a follow popup for Instagram. It is optional.
- Pulse columns split new, almost-bonded, and graduated coins. Bonding percent on pump coins is an estimate.
- Live tape of recent buys and sells, plus new launches. The bell opens the notification list; a popup can be tapped to open the coin.
- Wallet tracker for a Solana address, with copy filters. A wallet buy can raise an alert.
- Theme presets: Dark, Light, Purple, Blue, Amber, Mint.
- A Solana wallet in the browser can sign a Jupiter swap. If none is injected, use Open Axiom / Pump / Fomo. No keys are stored.
- Real swaps carry a 0.5% platform fee, taken in SOL through Jupiter. Jupiter pays it into the fee wallet's wrapped SOL token account, not the wallet itself, so that account has to exist. The admin desk shows whether the fee is collecting and has an "Open fee account" button that creates it (one-time, about 0.002 SOL). Until it exists, swaps go through with no fee and the ticket says "no platform fee". Once it exists, a swap Jupiter will not build with the fee is stopped with Jupiter's reason; it is never retried without the fee. Paper trades and venue links are free.

Paper trades, watchlist, theme, venue, and alerts stay on the device. Your saved wallets (public addresses and names only) are kept on your account. Nothing in paper is a real order.

Market data comes from DexScreener. Chart candles come from the pool feed when it answers; otherwise the chart draws an estimated path from the live price.
Safety is a note only. Risky and Bad coins can still be paper-bought.
