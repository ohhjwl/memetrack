/**
 * "What's new": the product changelog behind /changelog and the one-time desk
 * toast. Pure (tests import it directly). Add an entry at the TOP when a
 * user-facing feature merges; ids must be unique and never reused.
 */

export type ChangelogEntry = {
  id: string;
  /** YYYY-MM-DD (the day it went live). */
  date: string;
  title: string;
  points: string[];
  /** Where "Try it" goes on the desk. */
  path?: string;
};

export const CHANGELOG: ChangelogEntry[] = [
  {
    id: "2026-12-31-new-look",
    date: "2026-12-31",
    title: "A new look",
    points: [
      "The homepage is rebuilt around live prices. Tick the problems a coin might have and see what they do to its safety score.",
      "The desk is quieter: charcoal and pale pink, square corners, lines instead of boxes, and one typeface throughout.",
      "Prefer the old colours? Pick Lime in Settings > Display. There is also a light one called Pink sheet.",
    ],
    path: "/app?tab=settings",
  },
  {
    id: "2026-12-31-trade-journal",
    date: "2026-12-31",
    title: "Trade journal",
    points: [
      "Put tags and a note on any paper trade or wallet swap, from the coin page or Portfolio. Tag a buy and the sell carries it.",
      "Portfolio shows which of your habits make money and which cost you: your own tags, plus patterns it spots by itself, like buying right after a loss or averaging down.",
      "Your journal is private and follows your account to every device.",
    ],
    path: "/app?tab=portfolio",
  },
  {
    id: "2026-12-31-recurring-buys",
    date: "2026-12-31",
    title: "Recurring buys",
    points: [
      "Buy a coin on a schedule: every 4 hours, day, week, 2 weeks or month. Open a coin, press Buy, then Recurring.",
      "Paper buys fill by themselves. For a real wallet you get an alert and an Approve card when a buy is due, and nothing is bought until your wallet signs.",
      "Portfolio lists every plan with what you've spent and your average price. Pause, resume or delete them there.",
    ],
    path: "/app?tab=portfolio",
  },
  {
    id: "2026-12-31-compare-coins",
    date: "2026-12-31",
    title: "Compare coins side by side",
    points: [
      "The new Compare page puts two or three coins next to each other on safety, holders, volume and size, and marks which one is ahead on each figure.",
      "One chart draws them all from the same starting point, over 1 hour to 30 days, so a $50K coin and a $500M coin can be compared fairly.",
      "Start from the Compare button on any coin page, or search for coins by name, ticker or address. Copy link shares the comparison.",
    ],
    path: "/app?tab=compare",
  },
  {
    id: "2026-12-23-market-callouts",
    date: "2026-12-23",
    title: "Market and Callouts pages, your own layouts, deeper settings",
    points: [
      "A tab bar under the header reaches every section, and keys 1 to 9 switch between them. New: Market (heatmap, gainers and losers, chains) and Callouts (a scoreboard of every call and what happened after).",
      "Five new desk layouts, two new panels, and you can save your own. The coin list has a cards view, sortable columns and compact rows.",
      "Settings has a Desk tab for your start page, tabs and columns. Trading adds automatic exits on paper buys and a second check before big wallet buys. Display adds blue and orange colours, bigger buttons, roomier text and a largest text size.",
      "MemeTrack profiles have Insights and Compare tabs. Paper positions keep a live price, and their stops keep working, after a coin leaves the trending list.",
    ],
    path: "/app?tab=market",
  },
  {
    id: "2026-12-23-chart-callouts",
    date: "2026-12-23",
    title: "Faster charts, and callouts on them",
    points: [
      "Charts open faster, and going back to a coin or interval you just looked at is instant. If our server can't reach the candle feed, your browser asks it directly.",
      "While candles load the chart says \"Loading chart…\" and keeps trying. A rough dashed line only shows for coins that really have no candles, and says so.",
      "Callouts are marked on the chart where they happened, with a bar above it to jump between called coins.",
      "The Callouts panel says why each coin was called and how it has done since, with filters, sorting and details per call.",
    ],
    path: "/app",
  },
  {
    id: "2026-12-23-create-coin",
    date: "2026-12-23",
    title: "Create your own coin",
    points: [
      "The new Create page makes a paper coin in seconds: name, ticker, picture and supply. Everyone on MemeTrack can find it, chart it and trade it with paper dollars.",
      "Created in the coin list shows every coin made here. They don't count on the leaderboard or in contests.",
      "The live rug watch and the wallet tracker now read newer pump.fun coins (Token-2022) correctly.",
    ],
    path: "/app?tab=create",
  },
  {
    id: "2026-12-22-more-detail",
    date: "2026-12-22",
    title: "More detail on every page",
    points: [
      "Coin pages now show price, volume, buys and sells over 5 minutes, 1 hour, 6 hours and 24 hours, an estimate of how far your trade size moves the price, and the full market and contract facts.",
      "Portfolio shows where your book sits, what happens if every stop loss hits, and break-even, hold time and share of book for each position. Fills can be filtered to buys or sells.",
      "The coin list adds volume, liquidity, buy share and age, and the Traders boards show the middle trader, the average win rate and how far ahead first place is.",
    ],
    path: "/app",
  },
  {
    id: "2026-12-20-digest-track-record",
    date: "2026-12-20",
    title: "Daily digest, rug-watch track record and season cards",
    points: [
      "Settings > Alerts > Daily digest: one push or Telegram note a day with your biggest watchlist moves, rug flags on coins you follow, your paper book and when the season ends. Off until you turn it on.",
      "The new Track record page shows every rug-watch flag and how the coin did a day later, so you can see how far to trust a red flag.",
      "The Contest view has a four-step checklist for winning the season, and each finished season in Your seasons has a Share button for a result card.",
    ],
    path: "/app?tab=contest",
  },
  {
    id: "2026-12-18-glance-quick-buy",
    date: "2026-12-18",
    title: "Your book at a glance, and B for quick buy",
    points: [
      "The Book chip in the header now shows your paper equity and how it moved over the last 24 hours. Hover it for the details.",
      "Press B anywhere (or pick Quick buy in the command palette) to open the quick buy sheet.",
      "An empty Portfolio now has a Start here card with the three steps of a first paper trade.",
    ],
    path: "/app",
  },
  {
    id: "2026-12-17-command-palette",
    date: "2026-12-17",
    title: "Command palette and live price flashes",
    points: [
      "Press Ctrl K (Cmd K on a Mac) anywhere to jump to a coin, a view or an action. Coins you opened recently come first.",
      "Market cap on coin rows now flashes green or red for a moment when it ticks (Reduce motion turns it off).",
      "The coin list shows placeholder rows while it loads instead of a blank line, and the Guides sheet lists the keyboard shortcuts.",
    ],
    path: "/app",
  },
  {
    id: "2026-12-17-account-security",
    date: "2026-12-17",
    title: "Safer sign-in and a look at your account activity",
    points: [
      "Settings > Account > Security now lists the devices you're signed in on (sign any of them out) and your recent sign-ins, wrong-password tries and password changes.",
      "Passwords on the lists attackers try first (password123, qwerty and the like) are refused when you set or change one.",
      "Paper sells can't be paid twice if two arrive at the same moment, and dollar amounts no longer show $NaN or 1000K.",
      "Wrong passwords now lock only the network they come from, so nobody can lock you out of your own account by guessing.",
      "Weekly contest: one coin can take at most 5% of its pool's liquidity in your contest book, so tiny pools can't be gamed.",
      "Screen readers can now use the star, copy and follow buttons on coin and trader rows, and the first-trade guide is smaller on phones.",
    ],
    path: "/app",
  },
  {
    id: "2026-12-16-learn",
    date: "2026-12-16",
    title: "The Learn course is open",
    points: [
      "Learn sits in the header: eight short modules on sizing, exits and reading a launch, each with a quiz and a paper drill.",
      "Your first 30 minutes are free. Plans keep it open, with flashcards, retakes and a review log on the bigger plans.",
    ],
    path: "/app?tab=learn",
  },
  {
    id: "2026-12-14-orders",
    date: "2026-12-14",
    title: "Wallet stop losses, sharper charts and weekly seasons",
    points: [
      "Stop loss, trailing stop, take profit and limit buys on your real wallet, watched around the clock; you approve each one when it hits.",
      "Charts add seconds candles, indicators (MA, EMA, Bollinger, VWAP, RSI, MACD) and your trades at their fill price.",
      "Coin pages show the top holders and what the dev wallet is doing, and starred coins get their own price and volume alerts.",
      "Weekly contests are now numbered seasons with public standings and a hall of fame.",
      "Also new: Ethereum, Arbitrum and Avalanche coins, a Help page and a Telegram bot that answers /price, /trending and paper trades.",
    ],
    path: "/app",
  },
  {
    id: "2026-12-09-tax",
    date: "2026-12-09",
    title: "Tax report and trade export",
    points: [
      "Portfolio has a tax report for your wallet trades: FIFO, HIFO or average cost, short and long term.",
      "Download every trade, a gains file laid out like Form 8949, a summary, or a printable PDF.",
    ],
    path: "/app?tab=portfolio",
  },
  {
    id: "2026-12-04-chains",
    date: "2026-12-04",
    title: "Base, BNB Chain and a live rug watch",
    points: [
      "Base and BNB Chain coins sit beside Solana, with safety checks and wallet swaps.",
      "Live rug watch follows the dev, bundle and sniper wallets of a coin and warns when they sell or liquidity is pulled.",
      "Portfolio adds trading analytics and one view of all your wallets.",
    ],
    path: "/app",
  },
  {
    id: "2026-12-03-share",
    date: "2026-12-03",
    title: "Share cards, launch sniper and narratives",
    points: [
      "Share your results or a single trade as an image with its own public page.",
      "Launch sniper rules buy new launches that pass your safety and liquidity filters, on paper or with your approval.",
      "The Narratives panel shows which themes (dogs, AI, politics…) are heating up.",
      "A public status page shows the health of every data source.",
    ],
    path: "/app",
  },
  {
    id: "2026-12-02-alerts",
    date: "2026-12-02",
    title: "Phone alerts, copy trading and the new look",
    points: [
      "Alerts by push and Telegram for starred coins, price targets, launches and followed wallets.",
      "Copy a wallet or a MemeTrack trader on paper, or approve each copy from your wallet.",
      "Full on-chain wallet history, a P&L calendar, resizable desk panels and the Ink & Lime look.",
    ],
    path: "/app",
  },
];

export const SEEN_KEY = "mt-changelog-seen";

/**
 * What the desk should announce. A device with no record is a first visit: it
 * is marked up to date and shown nothing (new people get the welcome sheet).
 * Otherwise the newest entry after the one last seen, with how many are new.
 */
export function whatsNew(entries: ChangelogEntry[], seen: string | null): { show: ChangelogEntry | null; count: number; latest: string | null } {
  const latest = entries[0]?.id ?? null;
  if (!latest || seen === null) return { show: null, count: 0, latest };
  const at = entries.findIndex((entry) => entry.id === seen);
  // An id we no longer know (entry removed): treat as up to date rather than replaying history.
  if (at === -1 || at === 0) return { show: null, count: 0, latest };
  return { show: entries[0], count: at, latest };
}

export function formatDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  if (!y || !m || !d) return date;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** Problems with the list itself (used by the tests so a bad edit fails CI). */
export function changelogProblems(entries: ChangelogEntry[]): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  let prev = "9999-12-31";
  for (const entry of entries) {
    if (ids.has(entry.id)) problems.push(`duplicate id ${entry.id}`);
    ids.add(entry.id);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.date)) problems.push(`bad date ${entry.id}`);
    if (entry.date > prev) problems.push(`not newest first: ${entry.id}`);
    prev = entry.date;
    if (!entry.title.trim() || entry.points.length === 0) problems.push(`empty entry ${entry.id}`);
    if (entry.path && (!entry.path.startsWith("/") || entry.path.startsWith("//"))) problems.push(`bad path ${entry.id}`);
  }
  return problems;
}
