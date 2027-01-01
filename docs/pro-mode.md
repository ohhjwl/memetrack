# Lite Mode and Pro Mode

Lite Mode is the desk as it has always been. Pro Mode swaps the Desk page for a trading terminal. Both are free, the switch needs no reload, and the open coin stays open.

## How the two are kept apart

One rule: **modes own layout, the desk owns trading.** Every buy, sell, order and wallet call lives in `discover.tsx` and `src/lib`, and both modes call the same functions. Neither mode has its own copy of anything that moves money.

```
Discover (discover.tsx)            state, trades, orders, wallet, sync
├─ ModeToggle                      Lite | Pro, in the header and on the coin page
├─ Lite: DeskGrid + CoinChart      unchanged
└─ Pro:  ProTerminal               its own chunk, never downloaded in Lite
   ├─ TokenBar                     price, moves, MC, liquidity, holders, mint / freeze
   ├─ AlphaRail                    Signals, X, Coins
   ├─ ProChart x 1, 2 or 4         markers, volume delta, RSI, depth strip
   ├─ LiveTabs                     Transactions, Holders & bubble map, My position & orders
   └─ ExecutionPanel               Market, Limit, TP / SL, DCA, Sniper
```

- `src/components/pro/` holds the screens. `src/lib/desk-mode-core.ts` holds the saved choices (`mt-desk-mode`, on the device).
- Rules live in tested `*-core.ts` files: `bracket-core`, `fast-dca-core`, `pro-tape-core`, `pro-signals-core`, `ca-detect-core`, `bubble-core`, `jito-core`.
- Pro's colours are CSS variables on `.pro-mode` in `styles.css`. Shared parts pick them up without knowing which mode they're in.

## Charts

`chart-types-core.ts` (pure, tested) turns the same real candles into the bars each type draws: `shapeBars(type, candles, box)`. `ProChartView` draws them; `ProChart` is the wrapper that reads a coin's candles, so anything else with candles (perps) can use the view on its own. Types the library lacks are drawn in `pro-chart-series.ts`.

- **Candles:** candles, hollow, Heikin Ashi, volume candles, bars, high-low.
- **Lines:** line, line with markers, step, area, HLC area, baseline, columns.
- **Price only:** Renko, range bars, line break, Kagi, point & figure. A box is a percent of the price on one fixed grid, so a coin that does 50x still reads and drawn bricks never move. They are built from candles, so moves inside one candle are a best guess at the order.
- **Order flow:** volume footprint, for the open coin only. It comes from the swap feed (about the last 300 swaps), so older candles show no numbers.

Each chart keeps its own type. Indicators (EMA 9 / 21, Bollinger, VWAP, volume profile) apply to every chart; the panes (delta, cumulative delta, RSI, MACD, depth) sit under the main one. The volume profile spreads each candle's volume over its range, so it's an estimate. The dotted line is always the live price, whatever the bars show.

### Intervals, zoom and drawing

- **Intervals:** one dropdown (`frame-menu.tsx`), 1 second to 10 years, plus a custom box. An interval is a string such as `4s`, `7m` or `2Y` (`AnyFrame` in `chart-core.ts`; `m` is minutes, `M` months). Lite's fixed list (`FrameId`) is unchanged. Anything else is built from the biggest GeckoTerminal candles that fit into it. Seconds come from the pool's latest 300 swaps, so they only cover recent trading. A coin with fewer than four candles on an interval gets a line saying so.
- **Zoom:** buttons for taller, shorter, wider and narrower candles, and one to fit. The wheel zooms sideways, Shift + wheel stretches the price, and both scales can be dragged. Scrolling or zooming past the oldest candle loads older ones, up to 6,000.
- **Refresh:** reads the candles again now. The server shares one read for up to 20 seconds (a minute for hours and up), so several presses in a row can return the same candles.
- **Drawing:** `pro-draw.tsx` (toolbar and layer), `use-drawings.ts` (state) and `draw-core.ts` (pure, tested). Saved on the device under the same key as Lite's, `mt-draw:<coin>`, by time and price, so a drawing shows in both modes and on every interval. Side charts show drawings but don't edit them.

## The bare look

IBM Plex Mono, hairlines, tighter rows with a mouse (`.pro-raw` and `.pro-dense` in `styles.css`). Buttons are round unless Settings > Display > Button shape is Square. With the default theme (Ink) Pro is black; any other theme or custom colour sets `data-theme` on `<html>` (`applyTheme`) and Pro wears that theme, perps and charts included. Don't write fixed colours in Pro: use the theme's, and `proExtras` for the picked outline and chart grid.

## What can't work as the spec asked, and what it does instead

| Asked for | Why not | What Pro does |
| --- | --- | --- |
| Snipe the millisecond a coin launches or migrates | MemeTrack never holds your keys, so a wallet has to approve every trade. New pools are checked about every 6 seconds with MemeTrack open, 15 minutes with it closed | Paper buys by itself. A wallet gets a 2-minute approve prompt |
| Wallet trailing stops, tiered take profits and DCA that run alone | Same reason | Paper fills by itself. A wallet gets an alert and an approve card. Limit orders on Solana do fill by themselves, through Jupiter |
| Live posts from X, follower counts, bio changes, caller records | X charges for every post and profile read | One tap opens X's own newest-first search for the contract, ticker or your callers in a window beside the desk (free). Search by hand and a paste box pick out contracts, with a Buy button |
| Telegram and Discord group calls | Needs a bot inside each group | A paste box that finds the contract in any message |
| Order book depth | These coins trade in pools and have no order book | An estimate from the pool's liquidity. Hidden on bonding curves |
| Tape in real time | The free source is read about every 10 seconds and holds the last 300 swaps | The tape and volume delta cover that window |
| Raydium migration progress | pump.fun coins now go to PumpSwap | Progress to PumpSwap, estimated from market cap |
| Priority fee and Jito tip together | Jupiter takes one or the other | Anti-MEV on uses a tip. Off uses the priority fee |

"Seconds to minutes" DCA runs in the open page and stops if it's closed. "Hours to months" uses recurring buys on the account. Paper trailing highs are only the prices seen at each check, so a spike between checks is missed.

## Private sending (Jito)

Off by default. The wallet signs a swap that carries the tip, the pre-sign check allows exactly one transfer to a known Jito account for no more than the chosen tip (0.02 SOL at most), and `/api/jito` passes the signed bytes on. If Jito doesn't answer, the app follows the signature and never sends the swap publicly.

## Perps (paper)

The `Spot | Perps` strip at the top of Pro Mode opens a second terminal for long and short positions with leverage. It is practice only: its own $10,000, no wallet, nothing sent to an exchange, and nothing counted on the leaderboard or in contests, where leverage would decide the prizes.

- **Data:** Hyperliquid's public market data (prices, funding, order books, candles, margin tiers). The browser reads it directly and falls back to our server.
- **Fills:** the server fills every order at its own prices. A market order walks the live order book, so big orders in thin markets pay more. Fees are Hyperliquid's base rates, 0.045% for market orders and 0.015% for limits.
- **Margin:** isolated only, one position per market. Maintenance margin is half the initial margin at the market's top leverage, with Hyperliquid's size tiers.
- **While you're away:** `/api/alerts/run` settles every account with something open. It replays the 1-minute candles since the last look, so a liquidation or stop between two checks still happens at its own price and time. If one candle touches both a stop and a take profit, the stop wins.
- **Simpler than the real thing:** a liquidation takes the whole margin, and the replay uses trade prices where an exchange uses its mark price.

Real-money perps are deliberately not built. A site would have to connect to an exchange that accepts its users, and the ones with memecoin markets bar US users.

## Live buys and sells

- `src/lib/live-trades.ts` opens a socket to the free public Solana server the browser already uses and listens to the open coin. Measured on real trades on 2026-12-31: about 1.2 s from trade to screen, 1.6 s at the slow end.
- pump.fun and PumpSwap write each trade into the transaction log, so those need no second request (`tradesFromLogs`). Other Solana pools are read one transaction at a time, newest first (`swapRow`), so a very busy one can miss some; GeckoTerminal's list fills them in every 10 s.
- A price more than 20x away from the market is never shown from a log; that transaction is read in full instead.
- Other chains keep the 10 s list. The socket closes while the tab is hidden and reconnects by itself.
- The list holds still under the mouse. "over $X" means the coin trades so fast that the list doesn't reach back that far.

## X, if a paid feed is wanted

Checked 2026-12-31 on docs.x.com: $0.005 per post read, $0.010 per profile, the same post is charged once a day, no minimum, a spending cap can be set, filtered stream takes 1 connection and 1,000 rules with 4 to 5 s delay. X's terms keep this plan for small apps ("limited number of end-users"). Sellers that scrape X are cheaper but its rules don't allow showing posts read outside its API.
