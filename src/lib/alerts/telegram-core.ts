/**
 * Telegram bot commands (pure, tested). The bot understands:
 *   /start <code>     link this chat to the MemeTrack account that made the code
 *   /stop, /pause     pause alerts in this chat (the link stays)
 *   /resume, /start   resume alerts
 *   /status           say whether alerts are on
 *   /price <coin>     price, market cap, moves, liquidity (anyone)
 *   /trending         top coins on the desk right now (anyone)
 *   /buy <coin> <$>   paper buy, e.g. /buy wif 50 (linked private chat)
 *   /sell <coin> <%>  paper sell, e.g. /sell wif 50% or /sell wif all (linked private chat)
 *   /portfolio        paper cash, positions and P&L (linked private chat)
 *   /watch <coin>, /unwatch <coin>, /watchlist   starred coins (linked private chat)
 *   /help             list the commands
 * `/cmd@BotName` (how commands arrive in groups) works too. A coin is a ticker
 * (`wif`, `$wif`), a Solana mint, a 0x address, or `chain:address`.
 */

export type BotCommand =
  | { kind: "link"; code: string }
  | { kind: "stop" }
  | { kind: "resume" }
  | { kind: "status" }
  | { kind: "help" }
  | { kind: "price"; coin: string }
  | { kind: "trending" }
  | { kind: "buy"; coin: string; usd: number }
  | { kind: "sell"; coin: string; fraction: number }
  | { kind: "portfolio" }
  | { kind: "watch"; coin: string }
  | { kind: "unwatch"; coin: string }
  | { kind: "watchlist" }
  /** A known command used the wrong way: reply with how to use it. */
  | { kind: "usage"; text: string };

export const USAGE = {
  price: "Send /price and a coin, e.g. /price wif or /price <mint address>.",
  buy: "Send /buy, a coin and a dollar amount, e.g. /buy wif 50. Paper money only.",
  sell: "Send /sell, a coin and how much, e.g. /sell wif 50% or /sell wif all. Paper only.",
  watch: "Send /watch and a coin, e.g. /watch bonk.",
  unwatch: "Send /unwatch and a coin, e.g. /unwatch bonk.",
} as const;

/** Smallest and largest paper buy from the bot, in dollars. */
export const BOT_MIN_USD = 5;
export const BOT_MAX_USD = 100_000;

export function parseBotCommand(text: string | undefined | null): BotCommand | null {
  const match = /^\/([a-z]+)(?:@[A-Za-z0-9_]+)?(?:\s+(.*))?$/is.exec(String(text ?? "").trim());
  if (!match) return null;
  const name = match[1].toLowerCase();
  const args = (match[2] ?? "").trim().split(/\s+/).filter(Boolean);
  const arg = args[0] ?? "";
  switch (name) {
    case "start":
      if (args.length === 1 && /^[a-z0-9]{6,32}$/i.test(arg)) return { kind: "link", code: arg.toLowerCase() };
      return { kind: "resume" };
    case "stop":
    case "pause":
    case "mute":
      return { kind: "stop" };
    case "resume":
    case "unmute":
      return { kind: "resume" };
    case "status":
      return { kind: "status" };
    case "help":
    case "commands":
      return { kind: "help" };
    case "price":
    case "p":
    case "coin": {
      const coin = cleanCoin(arg);
      return coin ? { kind: "price", coin } : { kind: "usage", text: USAGE.price };
    }
    case "trending":
    case "hot":
    case "top":
      return { kind: "trending" };
    case "buy": {
      const coin = cleanCoin(arg);
      const usd = parseUsd(args.slice(1).join(""));
      if (!coin || usd === null) return { kind: "usage", text: USAGE.buy };
      if (usd < BOT_MIN_USD) return { kind: "usage", text: `The smallest paper buy is $${BOT_MIN_USD}.` };
      if (usd > BOT_MAX_USD) return { kind: "usage", text: `The largest paper buy from the bot is $${BOT_MAX_USD.toLocaleString("en-US")}.` };
      return { kind: "buy", coin, usd };
    }
    case "sell": {
      const coin = cleanCoin(arg);
      const fraction = parseFraction(args.slice(1).join(" ") || "all");
      if (!coin || fraction === null) return { kind: "usage", text: USAGE.sell };
      return { kind: "sell", coin, fraction };
    }
    case "portfolio":
    case "pnl":
    case "balance":
    case "bag":
    case "bags":
      return { kind: "portfolio" };
    case "watch":
    case "star": {
      const coin = cleanCoin(arg);
      return coin ? { kind: "watch", coin } : { kind: "usage", text: USAGE.watch };
    }
    case "unwatch":
    case "unstar": {
      const coin = cleanCoin(arg);
      return coin ? { kind: "unwatch", coin } : { kind: "usage", text: USAGE.unwatch };
    }
    case "watchlist":
    case "list":
    case "stars":
      return { kind: "watchlist" };
    default:
      return null;
  }
}

/** A ticker, address or chain:address, trimmed of `$` and stray punctuation. Empty when unusable. */
export function cleanCoin(raw: string): string {
  const text = raw.trim().replace(/^\$/, "");
  if (/^[a-z0-9-]{2,20}:[A-Za-z0-9]{20,64}$/.test(text)) return text;
  if (/^0x[0-9a-fA-F]{40}$/.test(text)) return text.toLowerCase();
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(text)) return text;
  if (/^[A-Za-z0-9._-]{1,20}$/.test(text)) return text.toLowerCase();
  return "";
}

/** "$50", "50", "50usd", "1.5k" -> dollars. Null when it isn't a number. */
export function parseUsd(raw: string): number | null {
  const text = raw.trim().toLowerCase().replace(/^\$/, "").replace(/usd$/, "").replace(/,/g, "");
  const match = /^(\d+(?:\.\d+)?)(k)?$/.exec(text);
  if (!match) return null;
  const n = Number(match[1]) * (match[2] ? 1000 : 1);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

/** "50%", "50", "half", "all", "max" -> share of the bag (0..1]. */
export function parseFraction(raw: string): number | null {
  const text = raw.trim().toLowerCase();
  if (text === "all" || text === "max" || text === "everything" || text === "100%") return 1;
  if (text === "half") return 0.5;
  const match = /^(\d+(?:\.\d+)?)\s*%?$/.exec(text);
  if (!match) return null;
  const pct = Number(match[1]);
  if (!(pct > 0) || pct > 100) return null;
  return Math.round(pct * 100) / 10000;
}

export type CoinLike = { id: string; chain: string; address: string; symbol: string; liquidity: number; volume: number };

/**
 * The coin a query means, from search results: an exact address match wins, then an exact
 * ticker with the most liquidity (Solana first on a tie in tier), then nothing. Coins under
 * $1k liquidity are ignored for tickers, so a copycat with no pool can't hijack `/buy wif`.
 */
export function pickCoin<T extends CoinLike>(query: string, coins: T[]): T | null {
  const q = query.trim();
  if (!q) return null;
  const byAddress = coins.find((c) => c.id === q || c.address === q || c.address.toLowerCase() === q.toLowerCase());
  if (byAddress) return byAddress;
  if (q.includes(":") || q.length >= 32) return null;
  const ticker = q.toLowerCase();
  const matches = coins.filter((c) => c.symbol.toLowerCase().replace(/^\$/, "") === ticker && c.liquidity >= 1000);
  matches.sort((a, b) => b.liquidity - a.liquidity || (a.chain === "solana" ? -1 : 1));
  return matches[0] ?? null;
}

export function fmtUsd(n: number): string {
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e5) return `${sign}$${(abs / 1e3).toFixed(1)}K`;
  return `${sign}$${abs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function fmtPrice(n: number): string {
  if (!(n > 0)) return "$0";
  if (n >= 1) return `$${n.toLocaleString("en-US", { maximumFractionDigits: 4 })}`;
  // 0.0000123 -> $0.0000123 (4 significant figures)
  return `$${Number(n.toPrecision(4)).toFixed(Math.min(12, Math.max(2, 3 - Math.floor(Math.log10(n)))))}`;
}

export function fmtPct(n: number): string {
  if (!Number.isFinite(n)) return "0%";
  return `${n > 0 ? "+" : ""}${n.toFixed(Math.abs(n) >= 100 ? 0 : 1)}%`;
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export type CoinView = CoinLike & { name: string; price: number; marketCap: number; change: { m5: number; h1: number; h24: number } };

/** HTML reply for /price. */
export function coinReply(coin: CoinView, link: string): string {
  const chain = coin.chain === "solana" ? "SOL" : coin.chain === "bsc" ? "BNB" : coin.chain.toUpperCase();
  return [
    `<b>${escapeHtml(coin.symbol)}</b> · ${escapeHtml(coin.name)} · ${chain}`,
    `Price ${fmtPrice(coin.price)} · MC ${fmtUsd(coin.marketCap)}`,
    `5m ${fmtPct(coin.change.m5)} · 1h ${fmtPct(coin.change.h1)} · 24h ${fmtPct(coin.change.h24)}`,
    `Liquidity ${fmtUsd(coin.liquidity)} · Vol 24h ${fmtUsd(coin.volume)}`,
    `<code>${escapeHtml(coin.address)}</code>`,
    `<a href="${link}">Open in MemeTrack</a>`,
  ].join("\n");
}

/** HTML reply for /trending. */
export function trendingReply(coins: CoinView[], link: (coin: CoinView) => string): string {
  if (!coins.length) return "Couldn't load trending coins right now. Try again in a minute.";
  return [
    "<b>Trending on MemeTrack</b>",
    ...coins.map((c, i) => `${i + 1}. <a href="${link(c)}">${escapeHtml(c.symbol)}</a> ${fmtPrice(c.price)} · MC ${fmtUsd(c.marketCap)} · 1h ${fmtPct(c.change.h1)}`),
    "",
    "Send /price &lt;coin&gt; for more, or /buy &lt;coin&gt; &lt;$&gt; to paper trade.",
  ].join("\n");
}

export type BookPosition = { symbol: string; tokenId: string; qty: number; cost: number; price: number };

/** HTML reply for /portfolio. Positions without a live price are marked at cost. */
export function portfolioReply(cash: number, positions: BookPosition[], startCash = 10_000): string {
  const rows = positions
    .filter((p) => p.qty > 0)
    .map((p) => {
      const value = p.price > 0 ? p.qty * p.price : p.cost;
      return { ...p, value, pnl: value - p.cost };
    })
    .sort((a, b) => b.value - a.value);
  const held = rows.reduce((sum, p) => sum + p.value, 0);
  const equity = cash + held;
  const total = equity - startCash;
  const lines = [
    "<b>Paper portfolio</b>",
    `Equity ${fmtUsd(equity)} · ${total >= 0 ? "up" : "down"} ${fmtUsd(Math.abs(total))} (${fmtPct((total / startCash) * 100)})`,
    `Cash ${fmtUsd(cash)}`,
  ];
  if (!rows.length) lines.push("", "No open positions. Try /buy wif 50.");
  else {
    lines.push("");
    for (const p of rows.slice(0, 12)) {
      const pct = p.cost > 0 ? (p.pnl / p.cost) * 100 : 0;
      lines.push(`${escapeHtml(p.symbol)}: ${fmtUsd(p.value)} · ${p.pnl >= 0 ? "+" : ""}${fmtUsd(p.pnl)} (${fmtPct(pct)})`);
    }
    if (rows.length > 12) lines.push(`…and ${rows.length - 12} more on the desk.`);
  }
  return lines.join("\n");
}

/** Fixed-window limit per chat, so one chat can't make the bot hammer DexScreener. */
export class ChatLimiter {
  private hits = new Map<string, { start: number; count: number }>();
  private readonly perWindow: number;
  private readonly windowMs: number;
  constructor(perWindow = 20, windowMs = 60_000) {
    this.perWindow = perWindow;
    this.windowMs = windowMs;
  }
  allow(chat: string, now = Date.now()): boolean {
    const hit = this.hits.get(chat);
    if (!hit || now - hit.start >= this.windowMs) {
      if (this.hits.size > 10_000) this.hits.clear();
      this.hits.set(chat, { start: now, count: 1 });
      return true;
    }
    hit.count += 1;
    return hit.count <= this.perWindow;
  }
}

/** Commands that act on the linked account: only in a private chat with the bot. */
export function needsPrivateLink(command: BotCommand): boolean {
  return ["buy", "sell", "portfolio", "watch", "unwatch", "watchlist"].includes(command.kind);
}

/**
 * Secret for Telegram's `X-Telegram-Bot-Api-Secret-Token` header, derived from the bot token so
 * no new env var is needed. Telegram allows 1-256 characters of A-Z, a-z, 0-9, _ and -.
 */
export function webhookSecretFrom(hexDigest: string): string {
  return hexDigest.replace(/[^0-9a-f]/gi, "").slice(0, 48);
}

/** The list BotFather shows in the chat's command menu. */
export const BOT_MENU: { command: string; description: string }[] = [
  { command: "price", description: "Price and market cap of a coin" },
  { command: "trending", description: "Top coins right now" },
  { command: "buy", description: "Paper buy: /buy wif 50" },
  { command: "sell", description: "Paper sell: /sell wif 50%" },
  { command: "portfolio", description: "Your paper P&L" },
  { command: "watch", description: "Star a coin" },
  { command: "watchlist", description: "Your starred coins" },
  { command: "stop", description: "Pause alerts" },
  { command: "resume", description: "Turn alerts back on" },
  { command: "help", description: "All commands" },
];

export const BOT_HELP = [
  "MemeTrack bot.",
  "",
  "/price wif · price, market cap and moves",
  "/trending · top coins right now",
  "/buy wif 50 · paper buy $50",
  "/sell wif 50% · paper sell half (or all)",
  "/portfolio · paper cash, positions and P&L",
  "/watch bonk · /unwatch bonk · /watchlist",
  "/stop pauses alerts, /resume turns them back on, /status shows which.",
  "",
  "A coin can be a ticker, a Solana mint or a 0x address. Trading here is paper money only; real swaps need your wallet on the desk.",
  "Pick which alerts you get in MemeTrack: Settings > Alerts.",
].join("\n");

/** Telegram refuses a chat for good: the user blocked the bot, deleted the chat, or the bot was removed. */
export function isGoneChatError(message: string) {
  return /forbidden|chat not found|user is deactivated|bot was kicked|have no rights to send/i.test(message);
}
