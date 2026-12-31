/**
 * Desk preferences (Settings > Desk, and the trading safeguards in Settings > Trading): which tabs
 * show, what MemeTrack opens on, how the coin list looks. One JSON value on this device, parsed
 * defensively so a hand-edited or older value never breaks the desk. Pure, tested.
 */

export type DeskTabId = "discover" | "market" | "callouts" | "paper" | "wallets" | "chain" | "copy" | "contest" | "learn" | "create" | "compare";

export type DeskTab = { id: DeskTabId; label: string; blurb: string; /** Needs an account. */ account?: boolean };

/** Every section in the tab bar, in order. Desk always shows. */
export const DESK_TABS: DeskTab[] = [
  { id: "discover", label: "Desk", blurb: "Your panels: coins, tape, traders" },
  { id: "market", label: "Market", blurb: "Heatmap, gainers and losers, where the money is" },
  { id: "callouts", label: "Callouts", blurb: "Live calls and how each one did" },
  { id: "paper", label: "Portfolio", blurb: "Positions, P&L and taxes" },
  { id: "wallets", label: "Wallets", blurb: "Track any Solana wallet" },
  { id: "chain", label: "Chain", blurb: "Whale swaps, new pools, drains" },
  { id: "copy", label: "Copy", blurb: "Copy trading rules", account: true },
  { id: "contest", label: "Contest", blurb: "Weekly paper contest", account: true },
  { id: "learn", label: "Learn", blurb: "The trading course" },
  { id: "create", label: "Create", blurb: "Make your own coin, on paper or for real" },
  { id: "compare", label: "Compare", blurb: "Two or three coins side by side" },
];

export type CoinColumn = "volume" | "liquidity" | "buys" | "age" | "copy";
export const COIN_COLUMN_CHOICES: { id: CoinColumn; label: string }[] = [
  { id: "volume", label: "Volume" },
  { id: "liquidity", label: "Liquidity" },
  { id: "buys", label: "Buy share" },
  { id: "age", label: "Age" },
  { id: "copy", label: "Copy address" },
];

export type CoinView = "table" | "cards";
export type Density = "comfortable" | "compact";
export type PageWidth = "standard" | "wide";
export type StartFilter = "trending" | "new" | "launches" | "held" | "graduated" | "bonding" | "pulse" | "watch";
export type StartWindow = "m5" | "h1" | "h6" | "h24";

export const START_FILTERS: { id: StartFilter; label: string }[] = [
  { id: "trending", label: "Trending" },
  { id: "new", label: "New" },
  { id: "launches", label: "Launches" },
  { id: "held", label: "Deepest pools" },
  { id: "graduated", label: "Graduated" },
  { id: "bonding", label: "Bonding" },
  { id: "pulse", label: "Pulse" },
  { id: "watch", label: "Watchlist" },
];

export type DeskPrefs = {
  /** Section MemeTrack opens on. */
  start: DeskTabId;
  /** Tabs taken out of the tab bar. They still open from the command palette. */
  hiddenTabs: DeskTabId[];
  startFilter: StartFilter;
  startWindow: StartWindow;
  coinView: CoinView;
  density: Density;
  pageWidth: PageWidth;
  hiddenColumns: CoinColumn[];
  /** The scrolling price ticker at the bottom. */
  ticker: boolean;
  /** SOL price, paper cash and fee, next to the tabs. */
  status: boolean;
  /** Exits put on every new paper position, in %. 0 = off. */
  autoStop: number;
  autoTake: number;
  /** Ask again before a real wallet buy above this many dollars. 0 = never. */
  bigBuyUsd: number;
};

export const DEFAULT_DESK_PREFS: DeskPrefs = {
  start: "discover",
  hiddenTabs: [],
  startFilter: "trending",
  startWindow: "h24",
  coinView: "table",
  density: "comfortable",
  pageWidth: "standard",
  hiddenColumns: [],
  ticker: true,
  status: true,
  autoStop: 0,
  autoTake: 0,
  bigBuyUsd: 0,
};

export const DESK_PREFS_KEY = "mt-desk-prefs";

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

function listOf<T extends string>(value: unknown, allowed: readonly T[]): T[] {
  return Array.isArray(value) ? allowed.filter((id) => value.includes(id)) : [];
}

function amount(value: unknown, max: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.min(max, Math.round(n * 100) / 100) : 0;
}

export function cleanDeskPrefs(raw: unknown): DeskPrefs {
  const input = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Partial<Record<keyof DeskPrefs, unknown>>;
  const base = DEFAULT_DESK_PREFS;
  const tabs = DESK_TABS.map((tab) => tab.id);
  return {
    start: oneOf(input.start, tabs, base.start),
    hiddenTabs: listOf(input.hiddenTabs, tabs).filter((id) => id !== "discover"),
    startFilter: oneOf(input.startFilter, START_FILTERS.map((item) => item.id), base.startFilter),
    startWindow: oneOf(input.startWindow, ["m5", "h1", "h6", "h24"], base.startWindow),
    coinView: oneOf(input.coinView, ["table", "cards"], base.coinView),
    density: oneOf(input.density, ["comfortable", "compact"], base.density),
    pageWidth: oneOf(input.pageWidth, ["standard", "wide"], base.pageWidth),
    hiddenColumns: listOf(input.hiddenColumns, COIN_COLUMN_CHOICES.map((item) => item.id)),
    ticker: input.ticker !== false,
    status: input.status !== false,
    // A stop past -95% is no stop at all; the paper book takes profits up to 500%.
    autoStop: amount(input.autoStop, 95),
    autoTake: amount(input.autoTake, 500),
    bigBuyUsd: amount(input.bigBuyUsd, 1_000_000),
  };
}

export function parseDeskPrefs(text: string | null): DeskPrefs {
  if (!text) return { ...DEFAULT_DESK_PREFS };
  try {
    return cleanDeskPrefs(JSON.parse(text));
  } catch {
    return { ...DEFAULT_DESK_PREFS };
  }
}

/** The tabs to draw: hidden ones are left out, except the one that is open right now. */
export function shownTabs(prefs: Pick<DeskPrefs, "hiddenTabs">, signedIn: boolean, open?: string): DeskTab[] {
  return DESK_TABS.filter((tab) => tab.id === open || (!prefs.hiddenTabs.includes(tab.id) && (signedIn || !tab.account)));
}
