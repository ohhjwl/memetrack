/**
 * Pure rules for real wallet swaps: slippage and priority-fee presets, the "Auto" slippage
 * estimate, plain-English failure messages, the status steps shown while a swap runs, and
 * reading what a landed swap actually paid out. No network, no DOM: see swap-core.test.ts.
 */

// ------------------------------------------------------------------------------ slippage

/** 0 means Auto: MemeTrack picks a tolerance per swap from the pool and the size. */
export const AUTO_SLIPPAGE = 0;
export const MIN_SLIPPAGE_BPS = 10;
export const MAX_SLIPPAGE_BPS = 5_000;
export const DEFAULT_SLIPPAGE = AUTO_SLIPPAGE;

export const SLIPPAGE_PRESETS: { id: number; label: string; hint: string }[] = [
  { id: AUTO_SLIPPAGE, label: "Auto", hint: "Picked per swap from liquidity, size and recent moves" },
  { id: 50, label: "0.5%", hint: "Tight. Fails often on fast coins" },
  { id: 100, label: "1%", hint: "Calm, liquid coins" },
  { id: 300, label: "3%", hint: "Most memecoins" },
  { id: 500, label: "5%", hint: "Fast movers" },
  { id: 1_000, label: "10%", hint: "New launches. You may fill much worse" },
];

/** Slippage setting from storage. Old saved values (50/100/150/300) keep working. */
export function readSlippage(raw: unknown): number {
  if (raw == null) return DEFAULT_SLIPPAGE;
  const text = String(raw).trim().toLowerCase();
  if (text === "" || text === "auto") return DEFAULT_SLIPPAGE;
  const n = Number(text);
  if (!Number.isFinite(n)) return DEFAULT_SLIPPAGE;
  if (n === 0) return AUTO_SLIPPAGE;
  return clampSlippage(n);
}

export function clampSlippage(bps: number): number {
  if (!Number.isFinite(bps)) return MIN_SLIPPAGE_BPS;
  return Math.min(MAX_SLIPPAGE_BPS, Math.max(MIN_SLIPPAGE_BPS, Math.round(bps)));
}

/** "Auto", "0.5%", "12%". */
export function slippageLabel(bps: number): string {
  if (bps === AUTO_SLIPPAGE) return "Auto";
  return `${Number((bps / 100).toFixed(2))}%`;
}

/** A typed percent ("2.5", "2.5%") to basis points, or null if it isn't a usable number. */
export function parseSlippagePercent(text: string): number | null {
  const n = Number(text.replace(/[%\s]/g, ""));
  if (!Number.isFinite(n) || n <= 0) return null;
  return clampSlippage(n * 100);
}

export type AutoSlippageInput = {
  /** Pool liquidity in dollars (0 if unknown). */
  liquidityUsd: number;
  /** Swap size in dollars (0 if unknown). */
  sizeUsd: number;
  /** Recent 5-minute move in percent, positive or negative (0 if unknown). */
  change5m?: number;
  /** Pool age in hours (undefined if unknown). */
  ageHours?: number;
};

/**
 * Auto slippage. Tolerance covers the price moving between the quote and the swap landing, so it
 * grows with how thin the pool is versus the size, how fast the coin is moving, and how new it is.
 * Kept between 1% and 15%: tighter fails constantly on memecoins, wider invites bad fills.
 */
export function autoSlippageBps(input: AutoSlippageInput): number {
  let bps = 150;
  const liq = input.liquidityUsd > 0 ? input.liquidityUsd : 0;
  if (liq === 0) bps += 350;
  else if (liq < 20_000) bps += 250;
  else if (liq < 100_000) bps += 100;
  if (liq > 0 && input.sizeUsd > 0) {
    // Constant-product impact is about twice size/liquidity on one side of the pool. Leave room for
    // that moving by half again before the swap lands.
    const impactBps = ((2 * input.sizeUsd) / liq) * 10_000;
    bps += Math.min(600, impactBps * 0.5);
  }
  const move = Math.abs(input.change5m ?? 0);
  if (move > 0) bps += Math.min(500, move * 15);
  if (input.ageHours != null && input.ageHours < 1) bps += 200;
  return Math.min(1_500, Math.max(100, Math.round(bps / 10) * 10));
}

/** The tolerance actually sent for one swap. */
export function effectiveSlippage(setting: number, input: AutoSlippageInput): number {
  return setting === AUTO_SLIPPAGE ? autoSlippageBps(input) : clampSlippage(setting);
}

/** "Try again with more room": double it, at least 3%, at most 50%. */
export function nextSlippage(usedBps: number): number {
  return clampSlippage(Math.min(MAX_SLIPPAGE_BPS, Math.max(300, Math.round(usedBps * 2))));
}

// -------------------------------------------------------------------------- priority fee

export type PriorityLevel = "off" | "auto" | "fast" | "turbo";
/** A preset, or a fixed tip in lamports. */
export type PrioritySetting = PriorityLevel | number;

export const DEFAULT_PRIORITY: PrioritySetting = "auto";
export const MAX_PRIORITY_LAMPORTS = 10_000_000; // 0.01 SOL

export const PRIORITY_PRESETS: { id: PriorityLevel; label: string; hint: string }[] = [
  { id: "off", label: "Off", hint: "Base network fee only. Can be slow when Solana is busy" },
  { id: "auto", label: "Auto", hint: "Market rate, up to 0.0005 SOL" },
  { id: "fast", label: "Fast", hint: "High rate, up to 0.002 SOL" },
  { id: "turbo", label: "Turbo", hint: "Top rate, up to 0.005 SOL" },
];

const PRIORITY_CAPS: Record<Exclude<PriorityLevel, "off">, { level: "medium" | "high" | "veryHigh"; max: number }> = {
  auto: { level: "medium", max: 500_000 },
  fast: { level: "high", max: 2_000_000 },
  turbo: { level: "veryHigh", max: 5_000_000 },
};

/**
 * Priority setting from storage. Old saved values were lamports ("0", "50000", ...): 0 is Off and
 * the rest keep their exact tip.
 */
export function readPriority(raw: unknown): PrioritySetting {
  if (raw == null) return DEFAULT_PRIORITY;
  const text = String(raw).trim().toLowerCase();
  if (text === "off" || text === "auto" || text === "fast" || text === "turbo") return text;
  if (text === "") return DEFAULT_PRIORITY;
  const n = Number(text);
  if (!Number.isFinite(n) || n < 0) return DEFAULT_PRIORITY;
  if (n === 0) return "off";
  return Math.min(MAX_PRIORITY_LAMPORTS, Math.round(n));
}

export function writePriority(setting: PrioritySetting): string {
  return typeof setting === "number" ? String(Math.round(setting)) : setting;
}

export function priorityLabel(setting: PrioritySetting): string {
  if (typeof setting === "number") return `${trimSol(setting / 1e9)} SOL`;
  return PRIORITY_PRESETS.find((row) => row.id === setting)?.label ?? "Auto";
}

/** A typed SOL tip ("0.001") to lamports, or null. */
export function parsePrioritySol(text: string): number | null {
  const n = Number(text.replace(/[\s]|sol/gi, ""));
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.min(MAX_PRIORITY_LAMPORTS, Math.round(n * 1e9));
}

/** The `prioritizationFeeLamports` field for Jupiter's /swap, or undefined for none. */
export function priorityFeeParam(
  setting: PrioritySetting,
): number | { priorityLevelWithMaxLamports: { priorityLevel: string; maxLamports: number } } | undefined {
  if (typeof setting === "number") return setting > 0 ? Math.min(MAX_PRIORITY_LAMPORTS, Math.round(setting)) : undefined;
  if (setting === "off") return undefined;
  const cap = PRIORITY_CAPS[setting] ?? PRIORITY_CAPS.auto;
  return { priorityLevelWithMaxLamports: { priorityLevel: cap.level, maxLamports: cap.max } };
}

/** "Land it faster next time": one step up, Turbo stays Turbo. */
export function nextPriority(setting: PrioritySetting): PrioritySetting {
  if (typeof setting === "number") return setting < PRIORITY_CAPS.fast.max ? "fast" : "turbo";
  if (setting === "off" || setting === "auto") return "fast";
  return "turbo";
}

// -------------------------------------------------------------------------------- errors

export type SwapFix = "slippage" | "priority" | "retry" | "sol" | "size" | "wallet" | "none";

export type SwapError = {
  /** Short headline, like "Price moved past your 3% slippage". */
  title: string;
  /** One or two sentences: what happened and whether money moved. */
  detail: string;
  /** What the trader can do about it; drives the retry button. */
  fix: SwapFix;
  /** Raw text kept for support and the console. */
  raw: string;
};

export type SwapErrorStage = "wallet" | "quote" | "build" | "sign" | "send" | "chain";

const NOTHING_MOVED = "Nothing was swapped and no SOL left your wallet.";

/** Flatten an on-chain `err` (e.g. {InstructionError:[3,{Custom:6001}]}) or anything else to text. */
export function errorText(err: unknown): string {
  if (err == null) return "";
  if (typeof err === "string") return err;
  const anyErr = err as { message?: unknown; code?: unknown };
  if (typeof anyErr.message === "string" && anyErr.message) {
    return typeof anyErr.code === "number" ? `${anyErr.message} (${anyErr.code})` : anyErr.message;
  }
  if (err instanceof Error) return err.name;
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

/** The Custom program error number in an on-chain error or a simulation log, if any. */
export function customErrorCode(text: string): number | null {
  const custom = /"?Custom"?\s*[:=]\s*(\d+)/.exec(text);
  if (custom) return Number(custom[1]);
  const hex = /custom program error:\s*0x([0-9a-f]+)/i.exec(text);
  if (hex) return parseInt(hex[1], 16);
  return null;
}

/**
 * Turn whatever went wrong into a message a trader can act on. `stage` says where it failed: a
 * failure before "chain" never moved any money, which the message says plainly.
 */
export function explainSwapError(stage: SwapErrorStage, err: unknown, ctx: { slippageBps?: number } = {}): SwapError {
  const raw = errorText(err).slice(0, 400);
  const text = raw.toLowerCase();
  const code = customErrorCode(raw);
  const slip = ctx.slippageBps ? slippageLabel(ctx.slippageBps) : "";
  const onChain = stage === "chain";
  const make = (title: string, detail: string, fix: SwapFix): SwapError => ({ title, detail, fix, raw });

  // The pre-sign check in jupiter.ts (checkSwapMessage) refused the transaction Jupiter built.
  if (text.startsWith("memetrack stopped this transaction"))
    return make("MemeTrack stopped this swap", `${raw.replace(/^MemeTrack stopped this transaction before signing: /, "The transaction Jupiter sent back didn't look like a normal swap: ")} ${NOTHING_MOVED}`, "none");
  if (/^private send refused|^this wallet can't sign without/.test(text))
    return make("Couldn't send it privately", `${raw.replace(/^Private send refused: /i, "Jito said: ").replace(/([^.])$/, "$1.")} ${NOTHING_MOVED} Try again, or turn Anti-MEV off.`, "retry");
  if (/user rejected|rejected the request|user denied|declined|cancell?ed|4001|closed the (popup|window)/.test(text))
    return make("You cancelled in your wallet", NOTHING_MOVED, "none");
  if (stage === "wallet" || /not the one you selected|wallet is not connected|no-wallet/.test(text)) {
    if (/not the one you selected/.test(text))
      return make("Wrong wallet in the browser", "Your browser wallet is a different address from the one picked on MemeTrack. Switch accounts in the wallet or pick it in Wallets.", "wallet");
    return make("Wallet not connected", "Connect Phantom, Solflare or Backpack and try again.", "wallet");
  }
  // Jupiter program 6001 (0x1771) is SlippageToleranceExceeded. Others in the 6000s from the same
  // program mean the route went bad between quote and landing, which more room usually fixes too.
  if (code === 6001 || /slippage ?tolerance ?exceeded|exceeds desired slippage|slippage/.test(text))
    return make(
      slip ? `Price moved past your ${slip} slippage` : "Price moved past your slippage",
      onChain
        ? "The coin moved before the swap landed, so Solana rejected it. Only the network fee was spent. Try again with more slippage."
        : `The coin is moving faster than your tolerance allows. ${NOTHING_MOVED}`,
      "slippage",
    );
  if (code === 1 || /insufficient (lamports|funds)|insufficientfundsforrent|no record of a prior credit|not enough sol/.test(text))
    return make(
      "Not enough SOL",
      `Keep about 0.01 SOL spare for network fees and the coin's token account. ${onChain ? "Only the network fee was spent." : NOTHING_MOVED}`,
      "sol",
    );
  if (/blockhash not found|block height exceeded|blockhash.*expired|expired/.test(text))
    return make(
      "The swap expired before it landed",
      `Solana was busy and the transaction timed out. ${NOTHING_MOVED} A higher priority fee helps it land.`,
      "priority",
    );
  if (/could.?not.?find.?any.?route|no.?routes?.?found|no route|route not found|cannot compute/.test(text))
    return make("No route for this coin right now", `Jupiter can't find a pool to trade it. It may be brand new, migrating off pump.fun, or empty. ${NOTHING_MOVED}`, "none");
  if (/token.?not.?tradable|not tradable|not tradeable/.test(text))
    return make("Jupiter can't trade this coin", `The coin is marked not tradable (often frozen or a scam token). ${NOTHING_MOVED}`, "none");
  if (/route_plan_does_not_consume_all|circular_arbitrage|amount.*too (small|large)|too small/.test(text))
    return make("That size doesn't work for this pool", `Try a different amount. ${NOTHING_MOVED}`, "size");
  if (/429|rate.?limit|too many requests/.test(text))
    return make("Jupiter is busy", `Too many requests right now. Wait a few seconds and try again. ${NOTHING_MOVED}`, "retry");
  if (/did not answer|failed to fetch|network ?error|networkerror|timeout|timed out|load failed|5\d\d\b/.test(text))
    return make(stage === "send" ? "Couldn't reach Solana" : "Couldn't reach Jupiter", `Check your connection and try again. ${NOTHING_MOVED}`, "retry");
  if (onChain)
    return make(
      "The swap failed on chain",
      code != null
        ? `Solana rejected it (program error ${code}). Only the network fee was spent. Check Solscan for details, or try again with more slippage.`
        : "Solana rejected it. Only the network fee was spent. Check Solscan for details.",
      code != null ? "slippage" : "retry",
    );
  if (/simulation failed|custom program error|instructionerror/.test(text))
    return make("The swap would fail", `A test run of the swap failed, so it wasn't sent. ${NOTHING_MOVED} More slippage often fixes this.`, "slippage");
  if (stage === "quote") return make("Couldn't get a price", `Jupiter didn't return a quote. ${NOTHING_MOVED}`, "retry");
  if (stage === "build") return make("Couldn't build the swap", `Jupiter couldn't put the transaction together. ${NOTHING_MOVED}`, "retry");
  if (stage === "sign") return make("The wallet didn't sign", NOTHING_MOVED, "retry");
  return make("The swap didn't go through", `${NOTHING_MOVED}${raw ? ` (${raw.slice(0, 120)})` : ""}`, "retry");
}

/** Why a wallet didn't sign a coin launch, in the wallet's own words when we don't know the error. */
export function walletProblem(err: unknown): string {
  const known = explainSwapError("sign", err);
  if (known.title === "You cancelled in your wallet") return "You cancelled in your wallet. Nothing was spent.";
  const raw = known.raw && known.raw !== "{}" ? known.raw.slice(0, 160) : "";
  return raw ? `Your wallet didn't sign. It said: "${raw}". Nothing was spent.` : "Your wallet didn't sign and gave no reason. Nothing was spent.";
}

// ------------------------------------------------------------------------------- status

export type SwapStage = "quote" | "sign" | "send" | "confirm" | "done" | "failed" | "expired" | "unknown";

export type StepState = "done" | "active" | "todo" | "error";

export const SWAP_STEPS = [
  { id: "quote", label: "Price" },
  { id: "sign", label: "Approve" },
  { id: "send", label: "Send" },
  { id: "confirm", label: "Confirm" },
] as const;

/**
 * State of each of the four steps. `failedAt` is the step that was running when it failed
 * (needed because "failed" alone doesn't say which step broke).
 */
export function stepStates(stage: SwapStage, failedAt?: SwapStage): StepState[] {
  const order = ["quote", "sign", "send", "confirm"];
  if (stage === "done") return order.map(() => "done");
  if (stage === "failed" || stage === "expired" || stage === "unknown") {
    const at = order.indexOf(failedAt ?? "confirm");
    const broke = at < 0 ? 3 : at;
    return order.map((_, i) => (i < broke ? "done" : i === broke ? (stage === "unknown" ? "active" : "error") : "todo"));
  }
  const at = order.indexOf(stage);
  return order.map((_, i) => (i < at ? "done" : i === at ? "active" : "todo"));
}

export function stageHeadline(stage: SwapStage, side: "buy" | "sell"): string {
  const verb = side === "buy" ? "Buy" : "Sell";
  switch (stage) {
    case "quote":
      return "Finding the best price…";
    case "sign":
      return "Approve it in your wallet";
    case "send":
      return "Sending to Solana…";
    case "confirm":
      return "Waiting for Solana to confirm…";
    case "done":
      return `${verb} confirmed`;
    case "expired":
      return `${verb} expired`;
    case "unknown":
      return `${verb} not confirmed yet`;
    default:
      return `${verb} failed`;
  }
}

// --------------------------------------------------------------------------- quote view

export type QuoteLike = {
  inAmount?: string;
  outAmount?: string;
  otherAmountThreshold?: string;
  priceImpactPct?: string | number;
  slippageBps?: number;
  routePlan?: { swapInfo?: { label?: string } }[];
};

export type QuoteView = {
  /** Expected output in whole units. */
  out: number;
  /** Least you'll get at this slippage, in whole units. */
  minOut: number;
  /** Price impact in percent (0.8 = 0.8%). */
  impactPct: number;
  /** Venues the route goes through, deduped ("Raydium", "Pump.fun AMM"). */
  route: string[];
  slippageBps: number;
};

export function quoteView(quote: QuoteLike, outDecimals: number): QuoteView | null {
  const out = Number(quote.outAmount ?? NaN);
  if (!Number.isFinite(out) || out <= 0) return null;
  const scale = 10 ** Math.max(0, Math.min(18, outDecimals));
  const min = Number(quote.otherAmountThreshold ?? NaN);
  const impact = Math.abs(Number(quote.priceImpactPct ?? 0)) * 100;
  const route: string[] = [];
  for (const leg of quote.routePlan ?? []) {
    const label = leg.swapInfo?.label?.trim();
    if (label && !route.includes(label)) route.push(label);
  }
  return {
    out: out / scale,
    minOut: Number.isFinite(min) && min > 0 ? min / scale : out / scale,
    impactPct: Number.isFinite(impact) ? impact : 0,
    route,
    slippageBps: Number(quote.slippageBps ?? 0),
  };
}

export type ImpactLevel = "ok" | "warn" | "high";

/** Over 3% is worth a note; 10% or more asks for a second press before sending. */
export function impactLevel(pct: number): ImpactLevel {
  if (pct >= 10) return "high";
  if (pct >= 3) return "warn";
  return "ok";
}

// --------------------------------------------------------------------------- fill read

type TokenBalance = { accountIndex?: number; mint?: string; owner?: string; uiTokenAmount?: { amount?: string; decimals?: number } };

export type ParsedTxLike = {
  meta?: {
    err?: unknown;
    fee?: number;
    preBalances?: number[];
    postBalances?: number[];
    preTokenBalances?: TokenBalance[];
    postTokenBalances?: TokenBalance[];
  } | null;
  transaction?: { message?: { accountKeys?: (string | { pubkey?: string })[] } };
};

function ownerTokenTotal(rows: TokenBalance[] | undefined, owner: string, mint: string): { raw: bigint; decimals: number } {
  let raw = 0n;
  let decimals = 0;
  for (const row of rows ?? []) {
    if (row.owner !== owner || row.mint !== mint) continue;
    raw += BigInt(row.uiTokenAmount?.amount ?? "0");
    decimals = row.uiTokenAmount?.decimals ?? decimals;
  }
  return { raw, decimals };
}

/**
 * What the owner actually got and gave in a landed swap, in whole units: the coin's change and
 * SOL's change (native SOL plus wrapped SOL, network fee added back so a buy shows what it cost).
 * Null when the transaction can't be read.
 */
/**
 * What a confirmed swap moved for the owner: coins, SOL (network fee added back, so it is the
 * swap itself) and the network fee the owner paid (base + priority, in SOL; 0 when someone else
 * paid it).
 */
export function fillFromTx(
  tx: ParsedTxLike | null | undefined,
  owner: string,
  mint: string,
  solMint: string,
): { token: number; sol: number; networkFee: number } | null {
  const meta = tx?.meta;
  if (!meta) return null;
  const pre = ownerTokenTotal(meta.preTokenBalances, owner, mint);
  const post = ownerTokenTotal(meta.postTokenBalances, owner, mint);
  const decimals = post.decimals || pre.decimals;
  const token = Number(post.raw - pre.raw) / 10 ** decimals;
  const keys = tx?.transaction?.message?.accountKeys ?? [];
  const index = keys.findIndex((key) => (typeof key === "string" ? key : key?.pubkey) === owner);
  let lamports = 0;
  let feeLamports = 0;
  if (index >= 0 && meta.preBalances && meta.postBalances) {
    lamports = (meta.postBalances[index] ?? 0) - (meta.preBalances[index] ?? 0);
    if (index === 0) {
      feeLamports = meta.fee ?? 0;
      lamports += feeLamports;
    }
  }
  const wPre = ownerTokenTotal(meta.preTokenBalances, owner, solMint);
  const wPost = ownerTokenTotal(meta.postTokenBalances, owner, solMint);
  lamports += Number(wPost.raw - wPre.raw);
  return { token, sol: lamports / 1e9, networkFee: feeLamports / 1e9 };
}

// ------------------------------------------------------------------------------ helpers

function trimSol(sol: number): string {
  return String(Number(sol.toFixed(6)));
}

/** "1.23M", "45.6K", "0.0123" — compact amounts for coin counts. */
export function compactAmount(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (abs >= 1e4) return `${(n / 1e3).toFixed(1)}K`;
  if (abs >= 1) return n.toFixed(2);
  if (abs === 0) return "0";
  return n.toPrecision(3);
}
