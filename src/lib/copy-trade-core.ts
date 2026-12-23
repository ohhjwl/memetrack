/**
 * Copy trading: pure rules shared by the browser, the server and `node --test`.
 * No imports with runtime effects.
 *
 * A copy rule follows one source (a Solana wallet, a MemeTrack paper trader, or a
 * pump.fun / Fomo trader)
 * and mirrors its buys, sized and limited by the rule. Paper rules are filled
 * by the server. Wallet rules can only ask: the user's wallet signs every swap.
 */

/** platform = a pump.fun or Fomo trader, `sourceId` "pumpfun:<handle>" or "fomo:<handle>". */
export type CopySourceKind = "wallet" | "trader" | "platform";
export type CopyMode = "paper" | "wallet";
export type CopySizeKind = "fixed" | "ratio";

export type CopyRule = {
  id: string;
  sourceKind: CopySourceKind;
  sourceId: string;
  label: string;
  mode: CopyMode;
  enabled: boolean;
  sizeKind: CopySizeKind;
  /** Fixed size per copy. Paper: dollars. Wallet: SOL. */
  amount: number;
  /** Ratio sizing: this % of the source's buy, in dollars. */
  ratio: number;
  /** Most one copy may spend (same unit as amount). 0 = no cap. */
  maxPerTrade: number;
  /** Most all copies of this rule may spend per UTC day. 0 = no cap. */
  dailyCap: number;
  /** Most coins held from this rule at once. 0 = no cap. */
  maxOpen: number;
  /** Ignore source buys smaller than this many dollars. */
  minSourceUsd: number;
  minLiquidity: number;
  minMcap: number;
  maxMcap: number;
  /** Sell the copied amount when it falls this % below the copy price. 0 = off. */
  stopLossPct: number;
  /** Sell the copied amount when it rises this % above the copy price. 0 = off. */
  takeProfitPct: number;
  /** Sell the same share of the copy when the source sells. */
  copySells: boolean;
  /** Skip a buy when this rule already holds a copy of that coin. */
  oncePerCoin: boolean;
  createdAt: number;
};

export type CopyStatus = "filled" | "skipped" | "failed" | "pending" | "sent" | "dismissed" | "expired";

export type CopyTrade = {
  id: string;
  ruleId: string;
  side: "buy" | "sell";
  tokenId: string;
  chain: string;
  address: string;
  symbol: string;
  mode: CopyMode;
  status: CopyStatus;
  reason: string | null;
  sourceUsd: number;
  sourceFraction: number;
  usd: number;
  sol: number;
  fillPrice: number | null;
  fillQty: number | null;
  fillPnl: number | null;
  signature: string | null;
  expiresAt: number | null;
  createdAt: number;
};

/** One trade made by a source, as the copy run sees it. */
export type SourceTrade = {
  /** Unique per source: a signature, or 'pt:<paper trade id>'. */
  ref: string;
  time: number;
  side: "buy" | "sell";
  tokenId: string;
  chain: string;
  address: string;
  symbol: string;
  /** Dollar size of their trade. */
  usd: number;
  price: number;
  marketCap: number;
  liquidity: number;
  /** Sells: share of their position they sold, 0 to 1 (1 when unknown). */
  fraction: number;
};

export const MAX_RULES = 10;
/** Wallet prompts older than this are dropped: a late copy of a memecoin buy is a bad copy. */
export const PROMPT_TTL_MS = 3 * 60_000;
/** Source trades older than this when first seen are not copied. */
export const COPY_FRESH_MS = 10 * 60_000;
export const MIN_PAPER_USD = 5;
export const MIN_WALLET_SOL = 0.001;
export const MAX_PAPER_USD = 5_000;
export const MAX_WALLET_SOL = 50;

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const PUBLIC_ID = /^[a-f0-9]{12}$/;
const PLATFORM_ID = /^(pumpfun|fomo):(?!\.+$)[A-Za-z0-9_.-]{1,64}$/;

function num(value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER) {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

export function isSourceId(kind: CopySourceKind, id: string) {
  return kind === "wallet" ? BASE58.test(id) : kind === "platform" ? PLATFORM_ID.test(id) : PUBLIC_ID.test(id);
}

export function cleanSourceKind(value: unknown): CopySourceKind {
  return value === "trader" || value === "platform" ? value : "wallet";
}

export function defaultRule(mode: CopyMode): Omit<CopyRule, "id" | "sourceKind" | "sourceId" | "label" | "createdAt"> {
  return {
    mode,
    enabled: true,
    sizeKind: "fixed",
    amount: mode === "wallet" ? 0.1 : 100,
    ratio: 10,
    maxPerTrade: mode === "wallet" ? 0.5 : 250,
    dailyCap: mode === "wallet" ? 2 : 1000,
    maxOpen: 5,
    minSourceUsd: 50,
    minLiquidity: 5_000,
    minMcap: 0,
    maxMcap: 0,
    stopLossPct: 30,
    takeProfitPct: 100,
    copySells: true,
    oncePerCoin: true,
  };
}

/**
 * A pump.fun coin on its bonding curve has no pool, so data providers give no liquidity. The curve
 * itself fixes it: it starts from 30 virtual SOL against 1.073B virtual coins, so the SOL inside
 * follows from the market cap (about 85 SOL when it fills). Counted on both sides, like a pool.
 */
export function curveLiquidity(marketCapUsd: number, solUsd: number) {
  if (!(marketCapUsd > 0) || !(solUsd > 0)) return 0;
  const inside = Math.sqrt((marketCapUsd / solUsd) * 30 * 1.073) - 30;
  return Math.min(85, Math.max(0, inside)) * 2 * solUsd;
}

/** A Solana wallet from a pasted address, or from a pump.fun, Solscan or GMGN profile link. */
export function walletFromText(text: string): string | null {
  const value = text.trim();
  if (BASE58.test(value)) return value;
  if (!/^(https?:\/\/)?(www\.)?(pump\.fun|solscan\.io|gmgn\.ai)\//i.test(value)) return null;
  const path = value.split(/[?#]/)[0].split("/");
  const at = path.findIndex((part) => part === "profile" || part === "account" || part === "address");
  // gmgn.ai links put a referral in front: "abc_<wallet>".
  const id = at < 0 ? "" : (path[at + 1] ?? "").replace(/^[^_]*_/, "");
  return BASE58.test(id) ? id : null;
}

export type RuleInput = Omit<CopyRule, "id" | "createdAt"> & { id?: string };

/** Validate a rule from the browser. Returns null when it can't be used. */
export function cleanRule(input: unknown): RuleInput | null {
  if (!input || typeof input !== "object") return null;
  const row = input as Record<string, unknown>;
  const sourceKind = cleanSourceKind(row.sourceKind);
  const sourceId = String(row.sourceId ?? "").trim();
  if (!isSourceId(sourceKind, sourceId)) return null;
  const mode: CopyMode = row.mode === "wallet" ? "wallet" : "paper";
  const wallet = mode === "wallet";
  const unitMax = wallet ? MAX_WALLET_SOL : MAX_PAPER_USD;
  const sizeKind: CopySizeKind = row.sizeKind === "ratio" ? "ratio" : "fixed";
  const amount = num(row.amount, 0, unitMax);
  const ratio = num(row.ratio, 0, 500);
  if (sizeKind === "fixed" && amount < (wallet ? MIN_WALLET_SOL : MIN_PAPER_USD)) return null;
  if (sizeKind === "ratio" && !(ratio > 0)) return null;
  const id = typeof row.id === "string" && /^[a-f0-9-]{36}$/.test(row.id) ? row.id : undefined;
  return {
    id,
    sourceKind,
    sourceId,
    label: String(row.label ?? "")
      .replace(/[<>]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 24),
    mode,
    enabled: row.enabled !== false,
    sizeKind,
    amount,
    ratio,
    maxPerTrade: num(row.maxPerTrade, 0, unitMax),
    dailyCap: num(row.dailyCap, 0, unitMax * 20),
    maxOpen: Math.round(num(row.maxOpen, 0, 50)),
    minSourceUsd: num(row.minSourceUsd, 0, 1e7),
    minLiquidity: num(row.minLiquidity, 0, 1e10),
    minMcap: num(row.minMcap, 0, 1e12),
    maxMcap: num(row.maxMcap, 0, 1e12),
    stopLossPct: num(row.stopLossPct, 0, 95),
    takeProfitPct: num(row.takeProfitPct, 0, 10_000),
    copySells: row.copySells !== false,
    oncePerCoin: row.oncePerCoin !== false,
  };
}

/** What the rule state looks like when a source buy arrives. */
export type BuyContext = {
  /** Spent by this rule today (UTC), same unit as the rule's amount. Pending wallet prompts count. */
  spentToday: number;
  /** Coins this rule holds a copy of right now. */
  openCoins: string[];
  /** SOL price in dollars, for ratio sizing in wallet mode. */
  solUsd: number;
  /** Cash for paper rules (server ledger). Infinity when unknown or wallet. */
  cash: number;
  now: number;
};

export type BuyPlan = { ok: true; size: number; usd: number } | { ok: false; reason: string };

/** Size of one copy before limits, in the rule's unit (paper $, wallet SOL). */
export function rawSize(rule: Pick<CopyRule, "mode" | "sizeKind" | "amount" | "ratio">, sourceUsd: number, solUsd: number) {
  if (rule.sizeKind === "fixed") return rule.amount;
  const usd = (sourceUsd * rule.ratio) / 100;
  if (rule.mode === "paper") return usd;
  return solUsd > 0 ? usd / solUsd : 0;
}

/**
 * Decide whether to copy a source buy and how big. Pure: every limit on the
 * rule is checked here, in the order a person would explain it.
 */
export function planCopyBuy(rule: CopyRule, trade: SourceTrade, ctx: BuyContext): BuyPlan {
  if (!rule.enabled) return { ok: false, reason: "rule is paused" };
  if (trade.side !== "buy") return { ok: false, reason: "not a buy" };
  if (ctx.now - trade.time > COPY_FRESH_MS) return { ok: false, reason: "seen too late to copy" };
  if (rule.mode === "wallet" && trade.chain !== "solana") return { ok: false, reason: "wallet copies are Solana only" };
  if (rule.minSourceUsd > 0 && trade.usd > 0 && trade.usd < rule.minSourceUsd) {
    return { ok: false, reason: `their buy was under $${fmt(rule.minSourceUsd)}` };
  }
  if (!(trade.liquidity > 0) && !(trade.marketCap > 0) && (rule.minLiquidity > 0 || rule.minMcap > 0 || rule.maxMcap > 0)) {
    return { ok: false, reason: "no market data for this coin yet" };
  }
  if (rule.minLiquidity > 0 && trade.liquidity < rule.minLiquidity) return { ok: false, reason: `liquidity under $${fmt(rule.minLiquidity)}` };
  if (rule.minMcap > 0 && trade.marketCap < rule.minMcap) return { ok: false, reason: `market cap under $${fmt(rule.minMcap)}` };
  if (rule.maxMcap > 0 && trade.marketCap > rule.maxMcap) return { ok: false, reason: `market cap over $${fmt(rule.maxMcap)}` };
  const holds = ctx.openCoins.includes(trade.tokenId);
  if (holds && rule.oncePerCoin) return { ok: false, reason: "already holding a copy of this coin" };
  if (!holds && rule.maxOpen > 0 && ctx.openCoins.length >= rule.maxOpen) return { ok: false, reason: `already ${rule.maxOpen} open copies` };

  let size = rawSize(rule, trade.usd, ctx.solUsd);
  if (!(size > 0)) return { ok: false, reason: "couldn't size it (no price for their buy)" };
  if (rule.maxPerTrade > 0) size = Math.min(size, rule.maxPerTrade);
  if (rule.dailyCap > 0) {
    const left = rule.dailyCap - ctx.spentToday;
    if (left <= 0) return { ok: false, reason: "daily limit reached" };
    size = Math.min(size, left);
  }
  if (rule.mode === "paper") {
    if (ctx.cash < size) size = Math.floor(ctx.cash * 100) / 100;
    size = Math.round(size * 100) / 100;
    if (size < MIN_PAPER_USD) return { ok: false, reason: ctx.cash < MIN_PAPER_USD ? "not enough paper cash" : "copy size under $5" };
    return { ok: true, size, usd: size };
  }
  size = Math.floor(size * 1e4) / 1e4;
  if (size < MIN_WALLET_SOL) return { ok: false, reason: "copy size under 0.001 SOL" };
  return { ok: true, size, usd: size * ctx.solUsd };
}

/** Share of a copied position to sell when the source sells, or 0 to do nothing. */
export function planCopySell(rule: Pick<CopyRule, "enabled" | "copySells">, trade: Pick<SourceTrade, "side" | "fraction">, copiedQty: number) {
  if (!rule.enabled || !rule.copySells || trade.side !== "sell" || !(copiedQty > 0)) return 0;
  const share = trade.fraction > 0 ? Math.min(1, trade.fraction) : 1;
  return share >= 0.95 ? 1 : share;
}

/** Share of their position a wallet sold: sold / (sold + left after). */
export function soldShare(sold: number, left: number) {
  if (!(sold > 0)) return 0;
  if (!(left > 0)) return 1;
  return sold / (sold + left);
}

/** Start of the UTC day containing `now`. Daily caps reset here. */
export function utcDayStart(now: number) {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

/** Stop loss / take profit trigger prices for a copy filled at `price`. */
export function exitPrices(rule: Pick<CopyRule, "stopLossPct" | "takeProfitPct">, price: number) {
  return {
    stop: rule.stopLossPct > 0 && price > 0 ? price * (1 - rule.stopLossPct / 100) : 0,
    take: rule.takeProfitPct > 0 && price > 0 ? price * (1 + rule.takeProfitPct / 100) : 0,
  };
}

export function sizeText(rule: Pick<CopyRule, "mode" | "sizeKind" | "amount" | "ratio" | "maxPerTrade">) {
  const unit = (n: number) => (rule.mode === "wallet" ? `${trim(n)} SOL` : `$${fmt(n)}`);
  if (rule.sizeKind === "fixed") return `${unit(rule.amount)} per buy`;
  return `${trim(rule.ratio)}% of their buy${rule.maxPerTrade > 0 ? `, max ${unit(rule.maxPerTrade)}` : ""}`;
}

/** What kind of source this is, for people. */
export function sourceKindText(rule: Pick<CopyRule, "sourceKind" | "sourceId">) {
  if (rule.sourceKind === "wallet") return "Wallet";
  if (rule.sourceKind === "trader") return "MemeTrack trader";
  return rule.sourceId.startsWith("fomo:") ? "Fomo trader" : "pump.fun trader";
}

export function sourceText(rule: Pick<CopyRule, "label" | "sourceKind" | "sourceId">) {
  if (rule.label) return rule.label;
  if (rule.sourceKind === "platform") return rule.sourceId.slice(rule.sourceId.indexOf(":") + 1);
  return rule.sourceKind === "wallet" ? `${rule.sourceId.slice(0, 4)}…${rule.sourceId.slice(-4)}` : `Trader ${rule.sourceId.slice(0, 4).toUpperCase()}`;
}

function trim(n: number) {
  return Number(n.toFixed(4)).toString();
}

function fmt(n: number) {
  if (n >= 1e9) return `${trim(n / 1e9)}B`;
  if (n >= 1e6) return `${trim(n / 1e6)}M`;
  if (n >= 1e3) return `${trim(n / 1e3)}K`;
  return trim(n);
}
