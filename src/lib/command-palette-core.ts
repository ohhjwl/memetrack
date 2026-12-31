/**
 * Rules for the command palette (Ctrl/Cmd + K): fuzzy matching, ordering and the recent-coins list.
 * Pure, so it is tested without a browser.
 */

export type PaletteCommand = {
  id: string;
  label: string;
  /** Group heading in the list. */
  group: "Go to" | "Actions";
  /** Extra words that should also match ("pnl" finds Portfolio). */
  keywords?: string;
  /** Shortcut shown on the right, when there is one. */
  shortcut?: string;
};

export type PaletteCoin = {
  id: string;
  symbol: string;
  name: string;
  marketCap: number;
};

/** What the palette can do. The desk maps each id to a view switch or action. */
export const PALETTE_COMMANDS: PaletteCommand[] = [
  { id: "coins", label: "Coins", group: "Go to", keywords: "desk home trending tokens" },
  { id: "launches", label: "Launches", group: "Go to", keywords: "new pools sniper" },
  { id: "traders", label: "Traders", group: "Go to", keywords: "leaderboard board" },
  { id: "market", label: "Market", group: "Go to", keywords: "heatmap gainers losers movers breadth map" },
  { id: "callouts", label: "Callouts", group: "Go to", keywords: "calls signals scoreboard hit rate" },
  { id: "portfolio", label: "Portfolio", group: "Go to", keywords: "paper pnl positions fills tax", shortcut: "P" },
  { id: "recurring", label: "Recurring buys", group: "Go to", keywords: "dca schedule repeat weekly daily average auto" },
  { id: "journal", label: "Trade journal", group: "Go to", keywords: "notes tags habits mistakes diary log" },
  { id: "wallets", label: "Wallets", group: "Go to", keywords: "wallet tracker connect" },
  { id: "chain", label: "Chain tracker", group: "Go to", keywords: "whales on-chain solana" },
  { id: "copy", label: "Copy trading", group: "Go to", keywords: "copy follow" },
  { id: "contest", label: "Weekly contest", group: "Go to", keywords: "season prize" },
  { id: "create", label: "Create a coin", group: "Go to", keywords: "make launch mint pump paper real token" },
  { id: "compare", label: "Compare coins", group: "Go to", keywords: "versus vs side by side difference" },
  { id: "learn", label: "Learn course", group: "Go to", keywords: "lessons tutorial quiz" },
  { id: "settings", label: "Settings", group: "Go to", keywords: "preferences account display alerts" },
  { id: "quickbuy", label: "Quick buy", group: "Actions", keywords: "buy trade paper wallet", shortcut: "B" },
  { id: "guides", label: "Guides and shortcuts", group: "Actions", keywords: "help tutorial keyboard", shortcut: "?" },
  { id: "layout", label: "Customize desk layout", group: "Actions", keywords: "panels columns presets", shortcut: "L" },
  { id: "desk-settings", label: "Desk settings", group: "Actions", keywords: "start page tabs density cards columns wide" },
  { id: "display-settings", label: "Accessibility and display", group: "Actions", keywords: "text size contrast colour blind motion spacing" },
  { id: "search", label: "Search coins and traders", group: "Actions", keywords: "find", shortcut: "/" },
];

const norm = (text: string) => text.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").trim();

/**
 * How well `query` matches `text`: 0 = no match, higher is better.
 * Whole match > prefix > start of a word > anywhere inside > letters in order (a typo-tolerant fallback).
 */
export function scoreMatch(query: string, text: string): number {
  const q = norm(query);
  const t = norm(text);
  if (!q) return 1;
  if (!t) return 0;
  if (t === q) return 100;
  if (t.startsWith(q)) return 80 - Math.min(t.length - q.length, 20) * 0.5;
  const words = t.split(/[^a-z0-9$]+/).filter(Boolean);
  if (words.some((word) => word.startsWith(q))) return 60;
  if (t.includes(q)) return 40;
  // Letters in order, e.g. "pfl" finds "portfolio". Needs 3+ letters so two-letter queries stay precise.
  if (q.length >= 3) {
    let at = 0;
    for (const ch of q) {
      at = t.indexOf(ch, at);
      if (at < 0) return 0;
      at += 1;
    }
    return 15;
  }
  return 0;
}

/** Commands that match the query, best first. An empty query keeps the original order. */
export function filterCommands(commands: readonly PaletteCommand[], query: string): PaletteCommand[] {
  if (!query.trim()) return [...commands];
  return commands
    .map((command, index) => ({
      command,
      index,
      score: Math.max(scoreMatch(query, command.label), scoreMatch(query, command.keywords ?? "") * 0.8),
    }))
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((row) => row.command);
}

/**
 * Coins for the palette. With no query: the recently opened ones, newest first. With a query: symbol and
 * name matches, ticker first, bigger market cap breaking ties, recently opened coins lifted a little.
 */
export function rankCoins<T extends PaletteCoin>(coins: readonly T[], query: string, recentIds: readonly string[], limit = 8): T[] {
  const q = query.trim().replace(/^\$/, "");
  if (!q) {
    const byId = new Map(coins.map((coin) => [coin.id, coin]));
    return recentIds.flatMap((id) => (byId.has(id) ? [byId.get(id) as T] : [])).slice(0, limit);
  }
  return coins
    .map((coin) => {
      const base = Math.max(scoreMatch(q, coin.symbol) * 1.2, scoreMatch(q, coin.name));
      const recent = recentIds.indexOf(coin.id);
      return { coin, score: base > 0 && recent >= 0 ? base + 6 - Math.min(recent, 5) : base };
    })
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score || (b.coin.marketCap || 0) - (a.coin.marketCap || 0))
    .slice(0, limit)
    .map((row) => row.coin);
}

/** The recent-coins list after opening `id`: newest first, no repeats, at most `max`. */
export function pushRecent(list: readonly string[], id: string, max = 8): string[] {
  if (!id) return [...list].slice(0, max);
  return [id, ...list.filter((item) => item !== id)].slice(0, max);
}

/** Read the saved recent list defensively (storage can hold anything). */
export function parseRecent(raw: string | null, max = 8): string[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is string => typeof item === "string" && item.length > 0 && item.length < 120).slice(0, max);
  } catch {
    return [];
  }
}
