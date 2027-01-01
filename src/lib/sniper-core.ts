/**
 * Launch sniper: pure rules shared by the browser, the server and `node --test`.
 * No imports with runtime effects.
 *
 * A sniper rule watches the Launches feed (brand-new Solana pools) and buys a
 * coin once when it passes the rule's filters and safety floor, never spending
 * more than the rule's hard daily cap. Paper rules are filled by the server.
 * Wallet rules can only ask: the user's wallet signs every swap.
 */

export type SnipeMode = "paper" | "wallet";
/** "migrated": new PumpSwap pools, where a pump.fun coin goes when its bonding curve fills. */
export type SnipeVenue = "all" | "pump" | "dex" | "migrated";

export function readVenue(value: unknown): SnipeVenue {
  return value === "pump" || value === "dex" || value === "migrated" ? value : "all";
}

export type SnipeRule = {
  id: string;
  label: string;
  mode: SnipeMode;
  enabled: boolean;
  /** Size of each buy. Paper: dollars. Wallet: SOL. */
  amount: number;
  /** Hard cap on what this rule spends per UTC day, same unit. Always > 0. */
  dailyCap: number;
  /** Most buys per rolling hour. */
  maxPerHour: number;
  /** Most coins held from this rule at once. 0 = no cap. */
  maxOpen: number;
  /** Safety score floor, 0 to 100. 0 = any (still needs a RugCheck report). */
  minScore: number;
  /** Wait for the launch check (bundles, snipers, deployer history) and skip flagged coins. */
  deepCheck: boolean;
  /** Wait for the live rug watch and skip coins whose dev is selling or moving coins, or whose
   * bundle or snipers are dumping. */
  liveWatch: boolean;
  /** Skip when the dev, bundle and snipers together still hold more than this % of supply. 0 = off. */
  maxInsiderPct: number;
  minLiquidity: number;
  minMcap: number;
  maxMcap: number;
  /** Only coins younger than this many minutes. */
  maxAgeMin: number;
  venue: SnipeVenue;
  /** Buys in the last 5 minutes at least this many. 0 = any. */
  minBuys5: number;
  /** Sell when it falls this % below the buy price. 0 = off. */
  stopLossPct: number;
  /** Sell when it rises this % above the buy price. 0 = off. */
  takeProfitPct: number;
  createdAt: number;
};

export type SnipeStatus = "filled" | "skipped" | "failed" | "pending" | "sent" | "dismissed" | "expired";

export type SnipeBuy = {
  id: string;
  ruleId: string;
  tokenId: string;
  chain: string;
  address: string;
  symbol: string;
  mode: SnipeMode;
  status: SnipeStatus;
  reason: string | null;
  score: number | null;
  marketCap: number;
  liquidity: number;
  usd: number;
  sol: number;
  fillPrice: number | null;
  fillQty: number | null;
  signature: string | null;
  expiresAt: number | null;
  createdAt: number;
};

/** What a rule has used up, for the desk and for the next decision. */
export type SnipeUsage = { spentToday: number; lastHour: number; open: number };

/** The bits of a launch the sniper looks at (a `Launch` from launches-core fits). */
export type SnipeLaunch = {
  id: string;
  chain: string;
  address: string;
  symbol: string;
  price: number;
  liquidity: number;
  marketCap: number;
  dex: string;
  created?: number;
  buys5?: number;
};

/** What the safety check said about a coin. `score` null = RugCheck has no report yet. */
export type SnipeSafety = {
  score: number | null;
  flags: string[];
  /** The launch check (bundles / snipers / deployer) has finished for this coin. */
  deepDone: boolean;
  /** The live rug watch has read this coin (holdings now, dev moves). */
  liveDone?: boolean;
  /** Dev + bundle + snipers, share of supply held now (from the live watch). */
  insiderPct?: number | null;
};

export const MAX_SNIPE_RULES = 5;
/** Wallet prompts older than this are dropped: a late snipe is not a snipe. */
export const SNIPE_PROMPT_TTL_MS = 2 * 60_000;
export const MIN_PAPER_USD = 5;
export const MIN_WALLET_SOL = 0.01;
export const MAX_PAPER_USD = 5_000;
export const MAX_WALLET_SOL = 10;
/** Daily caps can't go above this many buys' worth, so a typo can't empty a wallet. */
export const MAX_DAILY_PAPER = 50_000;
export const MAX_DAILY_SOL = 50;
export const MAX_AGE_STEPS = [2, 5, 10, 15, 30, 60] as const;
export const HOURLY_STEPS = [1, 3, 5, 10, 20] as const;

/** Flags that always stop a snipe, whatever the score. */
export const ALWAYS_BLOCK = ["Rugged", "Freeze on", "Mint on"] as const;
/** Flags from the launch check that stop a deep-checked snipe. */
export const DEEP_BLOCK = ["Bundled launch", "Sniper-heavy", "Dev rugged before", "Dev's past coins died"] as const;
/** Flags from the live rug watch that stop a snipe with the live watch on. */
export const LIVE_BLOCK = ["Liquidity drained", "Dev selling", "Dev moving coins", "Dev sold out", "Bundle dumping", "Snipers dumping", "Dev-funded wallets", "Linked wallets"] as const;
export const INSIDER_STEPS = [0, 10, 20, 30, 50] as const;

function num(value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER) {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function step<T extends number>(steps: readonly T[], value: unknown, fallback: T): T {
  const n = Number(value);
  return (steps as readonly number[]).includes(n) ? (n as T) : fallback;
}

export function defaultSnipeRule(mode: SnipeMode): Omit<SnipeRule, "id" | "createdAt"> {
  return {
    label: "",
    mode,
    enabled: true,
    amount: mode === "wallet" ? 0.05 : 50,
    dailyCap: mode === "wallet" ? 0.5 : 500,
    maxPerHour: 3,
    maxOpen: 5,
    minScore: 60,
    deepCheck: true,
    liveWatch: true,
    maxInsiderPct: 30,
    minLiquidity: 5_000,
    minMcap: 0,
    maxMcap: 0,
    maxAgeMin: 10,
    venue: "all",
    minBuys5: 10,
    stopLossPct: 40,
    takeProfitPct: 100,
  };
}

export type SnipeRuleInput = Omit<SnipeRule, "id" | "createdAt"> & { id?: string };

/**
 * Validate a rule from the browser. Returns a reason when it can't be used:
 * the daily cap is mandatory and has to cover at least one buy.
 */
export function cleanSnipeRule(input: unknown): { ok: true; rule: SnipeRuleInput } | { ok: false; reason: string } {
  if (!input || typeof input !== "object") return { ok: false, reason: "Nothing to save" };
  const row = input as Record<string, unknown>;
  const mode: SnipeMode = row.mode === "wallet" ? "wallet" : "paper";
  const wallet = mode === "wallet";
  const amount = num(row.amount, 0, wallet ? MAX_WALLET_SOL : MAX_PAPER_USD);
  const min = wallet ? MIN_WALLET_SOL : MIN_PAPER_USD;
  if (amount < min) return { ok: false, reason: wallet ? `Each buy has to be at least ${MIN_WALLET_SOL} SOL` : `Each buy has to be at least $${MIN_PAPER_USD}` };
  const dailyCap = num(row.dailyCap, 0, wallet ? MAX_DAILY_SOL : MAX_DAILY_PAPER);
  if (!(dailyCap > 0)) return { ok: false, reason: "Set a daily spend limit. Auto-buy never runs without one." };
  if (dailyCap < amount) return { ok: false, reason: "The daily limit has to cover at least one buy" };
  const minMcap = num(row.minMcap, 0, 1e12);
  const maxMcap = num(row.maxMcap, 0, 1e12);
  if (maxMcap > 0 && maxMcap < minMcap) return { ok: false, reason: "Max market cap is below the min" };
  const id = typeof row.id === "string" && /^[a-f0-9-]{36}$/.test(row.id) ? row.id : undefined;
  return {
    ok: true,
    rule: {
      id,
      label: String(row.label ?? "")
        .replace(/[<>]/g, "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 24),
      mode,
      enabled: row.enabled !== false,
      amount: wallet ? Math.floor(amount * 1e4) / 1e4 : Math.round(amount * 100) / 100,
      dailyCap,
      maxPerHour: step(HOURLY_STEPS, row.maxPerHour, 3),
      maxOpen: Math.round(num(row.maxOpen, 0, 50)),
      minScore: Math.round(num(row.minScore, 0, 95)),
      deepCheck: row.deepCheck !== false,
      liveWatch: row.liveWatch !== false,
      maxInsiderPct: step(INSIDER_STEPS, row.maxInsiderPct, 0),
      minLiquidity: num(row.minLiquidity, 0, 1e9),
      minMcap,
      maxMcap,
      maxAgeMin: step(MAX_AGE_STEPS, row.maxAgeMin, 10),
      venue: readVenue(row.venue),
      minBuys5: Math.round(num(row.minBuys5, 0, 10_000)),
      stopLossPct: num(row.stopLossPct, 0, 95),
      takeProfitPct: num(row.takeProfitPct, 0, 10_000),
    },
  };
}

function isPump(dex: string) {
  return dex === "pumpfun" || dex === "pumpswap";
}

/**
 * Cheap market filters, before any safety lookup. Most launches fail these, so
 * a failure here is not recorded anywhere: the coin just isn't a candidate.
 */
export function screenLaunch(rule: SnipeRule, row: SnipeLaunch, now: number): { ok: true } | { ok: false; reason: string } {
  if (row.chain !== "solana") return { ok: false, reason: "not Solana" };
  if (!row.created || now - row.created > rule.maxAgeMin * 60_000) return { ok: false, reason: "too old" };
  if (!(row.price > 0)) return { ok: false, reason: "no price" };
  if (rule.venue === "pump" && !isPump(row.dex)) return { ok: false, reason: "not on pump.fun" };
  if (rule.venue === "migrated" && row.dex !== "pumpswap") return { ok: false, reason: "not a PumpSwap pool" };
  if (rule.venue === "dex" && isPump(row.dex)) return { ok: false, reason: "on pump.fun" };
  if (rule.minLiquidity > 0 && row.liquidity < rule.minLiquidity) return { ok: false, reason: "liquidity too low" };
  if (rule.minMcap > 0 && row.marketCap < rule.minMcap) return { ok: false, reason: "market cap too low" };
  if (rule.maxMcap > 0 && row.marketCap > rule.maxMcap) return { ok: false, reason: "market cap too high" };
  if (rule.minBuys5 > 0 && (row.buys5 ?? 0) < rule.minBuys5) return { ok: false, reason: "not enough buyers yet" };
  return { ok: true };
}

/**
 * Safety verdict. "wait" means a report isn't in yet: the coin stays a
 * candidate for the next run (while it is still young enough).
 */
/** Whether a rule needs the live rug watch read before it can decide. */
export function needsLive(rule: Pick<SnipeRule, "liveWatch" | "maxInsiderPct">) {
  return rule.liveWatch === true || (rule.maxInsiderPct ?? 0) > 0;
}

export function judgeSafety(
  rule: Pick<SnipeRule, "minScore" | "deepCheck"> & Partial<Pick<SnipeRule, "liveWatch" | "maxInsiderPct">>,
  safety: SnipeSafety | null,
): "wait" | { ok: true } | { ok: false; reason: string } {
  if (!safety || safety.score == null) return "wait";
  if (rule.deepCheck && !safety.deepDone) return "wait";
  const live = needsLive({ liveWatch: rule.liveWatch ?? false, maxInsiderPct: rule.maxInsiderPct ?? 0 });
  if (live && !safety.liveDone) return "wait";
  const blocked: string[] = [...ALWAYS_BLOCK];
  if (rule.deepCheck) blocked.push(...DEEP_BLOCK);
  if (rule.liveWatch) blocked.push(...LIVE_BLOCK);
  const hit = safety.flags.find((flag) => blocked.includes(flag));
  if (hit) return { ok: false, reason: `flagged: ${hit.toLowerCase()}` };
  const cap = rule.maxInsiderPct ?? 0;
  if (cap > 0 && safety.insiderPct != null && safety.insiderPct > cap) {
    return { ok: false, reason: `insiders hold ${Math.round(safety.insiderPct)}%, over ${cap}%` };
  }
  if (safety.score < rule.minScore) return { ok: false, reason: `safety ${Math.round(safety.score)} under ${rule.minScore}` };
  return { ok: true };
}

export type SnipeContext = SnipeUsage & {
  /** Paper cash on the server ledger. Infinity for wallet rules. */
  cash: number;
  /** SOL price in dollars, for showing wallet buys in dollars. */
  solUsd: number;
};

export type SnipePlan = { ok: true; size: number; usd: number } | { ok: false; reason: string; rule: true };

/**
 * Size of one snipe after every rule-wide limit. A failure here is about the
 * rule (cap hit, cash gone), not the coin, so the run stops for this rule and
 * the coin may still be bought later if room frees up while it is fresh.
 */
export function planSnipe(rule: SnipeRule, ctx: SnipeContext): SnipePlan {
  if (!rule.enabled) return { ok: false, reason: "paused", rule: true };
  // Rounded so 0.12 - 0.1 is 0.02, not 0.0199999.
  const left = Math.round((rule.dailyCap - ctx.spentToday) * 1e8) / 1e8;
  const min = rule.mode === "paper" ? MIN_PAPER_USD : MIN_WALLET_SOL;
  if (!(rule.dailyCap > 0) || left < min) return { ok: false, reason: "daily limit reached", rule: true };
  if (ctx.lastHour >= rule.maxPerHour) return { ok: false, reason: "hourly limit reached", rule: true };
  if (rule.maxOpen > 0 && ctx.open >= rule.maxOpen) return { ok: false, reason: `already ${rule.maxOpen} open`, rule: true };
  let size = Math.min(rule.amount, left);
  if (rule.mode === "paper") {
    size = Math.floor(Math.min(size, ctx.cash) * 100) / 100;
    if (size < MIN_PAPER_USD) return { ok: false, reason: "not enough paper cash", rule: true };
    return { ok: true, size, usd: size };
  }
  size = Math.floor(size * 1e4) / 1e4;
  if (size < MIN_WALLET_SOL) return { ok: false, reason: "daily limit reached", rule: true };
  return { ok: true, size, usd: size * ctx.solUsd };
}

/** Statuses that count against the daily cap and hourly limit. */
export const SPENDING: SnipeStatus[] = ["filled", "pending", "sent"];

/** Start of the UTC day containing `now`. Daily caps reset here. */
export function utcDayStart(now: number) {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

/** What a rule has used, from its buys. Wallet buys count as open for a day (the server can't see the balance). */
export function usageOf(rule: Pick<SnipeRule, "id" | "mode">, buys: Pick<SnipeBuy, "ruleId" | "status" | "usd" | "sol" | "createdAt" | "tokenId">[], openPaper: Set<string>, now: number): SnipeUsage {
  const day = utcDayStart(now);
  let spentToday = 0;
  let lastHour = 0;
  const open = new Set<string>();
  for (const buy of buys) {
    if (buy.ruleId !== rule.id || !SPENDING.includes(buy.status)) continue;
    if (buy.createdAt >= day) spentToday += rule.mode === "paper" ? buy.usd : buy.sol;
    if (now - buy.createdAt < 3_600_000) lastHour += 1;
    if (rule.mode === "paper" ? buy.status === "filled" && openPaper.has(buy.tokenId) : now - buy.createdAt < 86_400_000) open.add(buy.tokenId);
  }
  return { spentToday: Math.round(spentToday * 1e4) / 1e4, lastHour, open: open.size };
}

/** Stop loss / take profit trigger prices for a buy filled at `price`. */
export function snipeExits(rule: Pick<SnipeRule, "stopLossPct" | "takeProfitPct">, price: number) {
  return {
    stop: rule.stopLossPct > 0 && price > 0 ? price * (1 - rule.stopLossPct / 100) : 0,
    take: rule.takeProfitPct > 0 && price > 0 ? price * (1 + rule.takeProfitPct / 100) : 0,
  };
}

export function unitText(mode: SnipeMode, n: number) {
  return mode === "wallet" ? `${Number(n.toFixed(4))} SOL` : `$${usdShort(n)}`;
}

export function ruleName(rule: Pick<SnipeRule, "label" | "mode">, index = 0) {
  return rule.label || `${rule.mode === "wallet" ? "Wallet" : "Paper"} sniper${index > 0 ? ` ${index + 1}` : ""}`;
}

/** One line describing a rule: "$50 a buy · $500/day · safety 60+ · deep check · under 10m". */
export function ruleSummary(rule: SnipeRule) {
  const bits = [`${unitText(rule.mode, rule.amount)} a buy`, `${unitText(rule.mode, rule.dailyCap)}/day`, rule.minScore > 0 ? `safety ${rule.minScore}+` : "any safety"];
  if (rule.deepCheck) bits.push("launch check");
  if (rule.liveWatch) bits.push("rug watch");
  if (rule.maxInsiderPct > 0) bits.push(`insiders ≤${rule.maxInsiderPct}%`);
  bits.push(`under ${rule.maxAgeMin}m`);
  if (rule.minLiquidity > 0) bits.push(`liq $${usdShort(rule.minLiquidity)}+`);
  if (rule.venue !== "all") bits.push(rule.venue === "pump" ? "pump.fun only" : "no pump.fun");
  if (rule.stopLossPct > 0) bits.push(`SL -${rule.stopLossPct}%`);
  if (rule.takeProfitPct > 0) bits.push(`TP +${rule.takeProfitPct}%`);
  return bits.join(" · ");
}

function usdShort(n: number) {
  const trim = (v: number) => Number(v.toFixed(2)).toString();
  if (n >= 1e9) return `${trim(n / 1e9)}B`;
  if (n >= 1e6) return `${trim(n / 1e6)}M`;
  if (n >= 1e3) return `${trim(n / 1e3)}K`;
  return trim(n);
}
