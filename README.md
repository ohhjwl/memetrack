# MemeTrack

A non-custodial memecoin desk for Solana, with Base, BNB Chain, Ethereum, Arbitrum and Avalanche coins alongside. Track what is moving, check a coin's safety before you touch it, practise on a free $10,000 paper book, and swap for real with your own wallet when you are ready. MemeTrack never holds keys or funds: your wallet signs every transaction.

Live at **https://www.memetrack.lol**

![The MemeTrack desk: trending coins, narratives, watchlist, live tape and callouts](docs/images/desk.png)

_Screenshots use made-up demo coins, not live market data._

## What it does

- **Live desk.** Trending, new, graduated and bonding coins, narratives (themed coin groups with a heat score), a live trade tape and a callouts feed of the biggest movers. Panels resize, hide and reorder.
- **Command palette.** Press `Ctrl K` (or `Cmd K`) to jump to a coin, a view or an action without touching the mouse. Recently opened coins come first.
- **Quick buy and portfolio glance.** Press `B` to open quick buy from anywhere. The header Book chip shows your paper equity and its 24 hour move, and an empty portfolio walks you through a first paper trade.
- **Charts.** Candles from 1 second to 1 month, market cap or price on the right axis, indicators (MA, EMA, Bollinger, VWAP, RSI, MACD), drawing tools, and your own fills drawn on the chart with entry lines and live P&L.
- **Safety score.** Every coin gets a 0 to 100 score from the rug check, holder spread, dev wallet and launch analysis (bundles, snipers, the deployer's past coins), plus a live rug watch that follows the dev and early wallets.
- **Paper trading.** A free $10,000 book with market, limit, stop and take-profit orders filled on the server, a P&L calendar, trading analytics and tax-style CSV exports.
- **Real swaps.** Solana swaps through Jupiter and EVM swaps through KyberSwap, with slippage and priority-fee controls, a live quote and price-impact guard. Every swap is checked before your wallet is asked to sign it.
- **Wallets.** Save up to eight wallets (public addresses only), see them combined in one portfolio, and follow any wallet for buy alerts.
- **Copy trading and sniping.** Rules that copy a wallet or a leaderboard trader, and a launch sniper. Paper versions fill on the server; wallet versions ask you to approve each trade.
- **Leaderboard and contests.** A paper-trading board, weekly contests (numbered seasons) and public share cards.
- **Alerts.** Web push and Telegram alerts for price targets, starred coins, new launches, rug warnings and followed wallets.
- **Public API, widgets and a Chrome extension.** `/api/v1` and embeddable widgets (see `/developers`), and a safety panel for pump.fun, DexScreener, Birdeye and more (`extension/`).
- **Installable app, accessible by default.** Works as a PWA on phones, with text size, high contrast and reduce-motion settings.

| Coin page | Phone |
| --- | --- |
| ![A coin page with chart and buy ticket](docs/images/coin.png) | ![The desk on a phone](docs/images/phone.png) |

![The command palette searching for a coin](docs/images/command-palette.png)

## Tech stack

- [TanStack Start](https://tanstack.com/start) (React 19, Vite) and Tailwind CSS v4
- [Better Auth](https://www.better-auth.com) (email and password, optional authenticator-app 2FA)
- Postgres on [Neon](https://neon.tech) (an embedded PGLite database is used for local development)
- [Jupiter](https://jup.ag) and [KyberSwap](https://kyberswap.com) for swaps, DexScreener and GeckoTerminal for market data, [lightweight-charts](https://github.com/tradingview/lightweight-charts) for candles
- Deployed on Vercel

## Run it locally

You need Node.js 22.6 or newer.

```bash
git clone https://github.com/ohhjwl/memetrack.git
cd memetrack
npm install
cp .env.example .env
```

Fill in at least `BETTER_AUTH_SECRET` (32 or more random characters) and leave `DATABASE_URL` empty to use the built-in local database. Then:

```bash
npm run dev
```

Open http://localhost:8080. The first account you create is the admin.

Everything else in `.env.example` is optional and turns a feature on: the swap fee wallet, Stripe, push and Telegram alerts, a paid Solana RPC and so on. `DEPLOY.txt` explains each variable. Nothing secret is stored in this repo; production values live in Vercel.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server on port 8080 |
| `npm run build` | Production build, then runs database migrations |
| `npm test` | Unit tests (Node's built-in test runner) |
| `npm run typecheck` | TypeScript check |
| `npm run lint` | ESLint |
| `npm run ci` | The full check: migrations, typecheck, tests, lint (GitHub Actions runs the same steps) |

## Project layout

```
src/routes/       pages and API routes (TanStack Start file routes)
src/components/   the desk, charts, tickets and every view
src/lib/          logic; pure rules live in *-core.ts files with a *.test.ts beside them
migrations/       numbered SQL migrations, applied once each at build time
extension/        the Chrome safety extension (plain JS, no build)
scripts/          build, migration and tooling scripts
docs/             screenshots and notes
```

Rules that matter (ranking, risk checks, order logic, fee handling) are kept as small pure functions with tests, so they can be changed with confidence. `CLAUDE.md` is a long, detailed map of how each feature works.

## Security and money

MemeTrack is non-custodial: it never sees a private key and refuses to save one. Real swaps are built from Jupiter or KyberSwap, checked by `checkSwapMessage` (Solana) or a router allow-list (EVM) and then signed by your own wallet. Details, past findings and how to report a problem are in [SECURITY.md](SECURITY.md).

Real swaps carry a small platform fee (0.5% by default, set with `VITE_SWAP_FEE_BPS`). Paper trading and tracking are free.

## Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first; it covers setup, the checks to run and the conventions.

## Disclaimer

MemeTrack is a tool, not financial advice. Memecoins are extremely risky and most lose nearly all of their value. A safety score is a guide, never a guarantee. Only trade what you can afford to lose.

## License

[MIT](LICENSE) © 2026 jwl
