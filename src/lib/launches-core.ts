import type { Token } from "./market.ts";

/**
 * Launch feed: brand-new Solana pools, newest first.
 * Two public sources, merged by token address:
 *   GeckoTerminal  /networks/solana/new_pools   every new pool on every Solana dex, incl. pump.fun
 *   DexScreener    /token-profiles/latest/v1    coins that just set up a profile (image, socials)
 * Pure helpers live here so they can be unit tested without the network.
 */

export type Launch = Token & {
  /** Where we first saw it. */
  source: "gecko" | "dex" | "both";
  /** 5 minute volume in USD, when the source reports it. */
  vol5: number;
};

export const LAUNCH_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const LAUNCH_LIMIT = 80;

/** Quote and stable mints. A pool whose base token is one of these is not a new coin. */
const NOT_NEW = new Set([
  "So11111111111111111111111111111111111111112",
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
]);

function num(value: unknown) {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** Dex ids differ between sources. "pumpfun" matches the rest of the app (bonding estimate, pulse). */
export function normDex(id: string | undefined | null) {
  const raw = String(id || "").toLowerCase();
  if (raw === "pump-fun" || raw === "pumpfun" || raw === "pump_fun") return "pumpfun";
  if (raw === "pumpswap" || raw === "pump-swap" || raw === "pumpfun-amm") return "pumpswap";
  if (raw.startsWith("raydium-launch") || raw === "launchlab") return "launchlab";
  if (raw.startsWith("raydium")) return "raydium";
  if (raw.startsWith("meteora")) return "meteora";
  if (raw.startsWith("orca")) return "orca";
  return raw || "dex";
}

const DEX_LABEL: Record<string, string> = {
  pumpfun: "pump.fun",
  pumpswap: "PumpSwap",
  launchlab: "LaunchLab",
  raydium: "Raydium",
  meteora: "Meteora",
  orca: "Orca",
  moonshot: "Moonshot",
};

export function dexLabel(dex: string) {
  return DEX_LABEL[dex] ?? (dex ? dex.charAt(0).toUpperCase() + dex.slice(1) : "Dex");
}

/* ---------- GeckoTerminal ---------- */

type GeckoPool = {
  id?: string;
  attributes?: {
    name?: string;
    address?: string;
    base_token_price_usd?: string | null;
    pool_created_at?: string | null;
    fdv_usd?: string | null;
    market_cap_usd?: string | null;
    reserve_in_usd?: string | null;
    price_change_percentage?: Partial<Record<"m5" | "h1" | "h6" | "h24", string | number | null>>;
    transactions?: Partial<Record<"m5" | "h1" | "h24", { buys?: number; sells?: number }>>;
    volume_usd?: Partial<Record<"m5" | "h1" | "h6" | "h24", string | number | null>>;
  };
  relationships?: {
    base_token?: { data?: { id?: string } };
    dex?: { data?: { id?: string } };
  };
};

type GeckoToken = {
  id?: string;
  attributes?: { address?: string; name?: string; symbol?: string; image_url?: string | null };
};

export type GeckoNewPools = { data?: GeckoPool[]; included?: GeckoToken[] };

function geckoAddress(id: string | undefined) {
  if (!id) return "";
  const at = id.indexOf("_");
  return at >= 0 ? id.slice(at + 1) : id;
}

export function parseGecko(body: GeckoNewPools): Launch[] {
  const tokens = new Map<string, GeckoToken["attributes"]>();
  for (const item of body.included ?? []) {
    const address = item.attributes?.address || geckoAddress(item.id);
    if (address) tokens.set(address, item.attributes);
  }
  const out: Launch[] = [];
  for (const pool of body.data ?? []) {
    const a = pool.attributes;
    const address = geckoAddress(pool.relationships?.base_token?.data?.id);
    if (!a || !address || NOT_NEW.has(address)) continue;
    const price = num(a.base_token_price_usd);
    if (!(price > 0)) continue;
    const meta = tokens.get(address);
    const [nameSym] = String(a.name || "").split(" / ");
    const symbol = meta?.symbol || nameSym || "?";
    const created = a.pool_created_at ? Date.parse(a.pool_created_at) : NaN;
    const image = meta?.image_url && !/missing/i.test(meta.image_url) ? meta.image_url : undefined;
    out.push({
      id: `solana:${address}`,
      chain: "solana",
      address,
      pair: a.address || "",
      symbol,
      name: meta?.name || symbol,
      image,
      price,
      change: {
        m5: num(a.price_change_percentage?.m5),
        h1: num(a.price_change_percentage?.h1),
        h6: num(a.price_change_percentage?.h6),
        h24: num(a.price_change_percentage?.h24),
      },
      volume: num(a.volume_usd?.h24),
      vol5: num(a.volume_usd?.m5),
      liquidity: num(a.reserve_in_usd),
      marketCap: num(a.market_cap_usd) || num(a.fdv_usd),
      url: a.address ? `https://www.geckoterminal.com/solana/pools/${a.address}` : "",
      dex: normDex(pool.relationships?.dex?.data?.id),
      created: Number.isFinite(created) ? created : undefined,
      buys24: a.transactions?.h24?.buys ?? 0,
      sells24: a.transactions?.h24?.sells ?? 0,
      buys5: a.transactions?.m5?.buys ?? 0,
      sells5: a.transactions?.m5?.sells ?? 0,
      source: "gecko",
    });
  }
  return out;
}

/* ---------- DexScreener ---------- */

export type DexProfile = { chainId?: string; tokenAddress?: string; icon?: string; header?: string; description?: string };

export type DexPairLite = {
  chainId?: string;
  dexId?: string;
  url?: string;
  pairAddress?: string;
  baseToken?: { address?: string; name?: string; symbol?: string };
  priceUsd?: string;
  volume?: Partial<Record<"m5" | "h1" | "h6" | "h24", number>>;
  priceChange?: Partial<Record<"m5" | "h1" | "h6" | "h24", number>>;
  liquidity?: { usd?: number };
  marketCap?: number;
  fdv?: number;
  pairCreatedAt?: number;
  info?: { imageUrl?: string; header?: string };
  txns?: Partial<Record<"m5" | "h24", { buys?: number; sells?: number }>>;
};

/** Newest Solana profile addresses, in feed order, deduped. */
export function profileAddresses(profiles: DexProfile[], limit = 30) {
  const seen: string[] = [];
  for (const row of profiles) {
    if (row.chainId !== "solana" || !row.tokenAddress || NOT_NEW.has(row.tokenAddress)) continue;
    if (!seen.includes(row.tokenAddress)) seen.push(row.tokenAddress);
    if (seen.length >= limit) break;
  }
  return seen;
}

export function parseDexPairs(pairs: DexPairLite[], profiles: DexProfile[] = []): Launch[] {
  const meta = new Map(profiles.filter((row) => row.tokenAddress).map((row) => [row.tokenAddress as string, row]));
  // Most liquid pool per coin, but the earliest pool decides the age.
  const best = new Map<string, DexPairLite>();
  const born = new Map<string, number>();
  for (const pair of pairs) {
    const address = pair.baseToken?.address;
    if (!address || pair.chainId !== "solana" || NOT_NEW.has(address)) continue;
    const prev = best.get(address);
    if (!prev || num(pair.liquidity?.usd) > num(prev.liquidity?.usd)) best.set(address, pair);
    if (pair.pairCreatedAt) born.set(address, Math.min(born.get(address) ?? Infinity, pair.pairCreatedAt));
  }
  const out: Launch[] = [];
  for (const [address, pair] of best) {
    const price = num(pair.priceUsd);
    if (!(price > 0)) continue;
    const profile = meta.get(address);
    const symbol = pair.baseToken?.symbol || "?";
    out.push({
      id: `solana:${address}`,
      chain: "solana",
      address,
      pair: pair.pairAddress || "",
      symbol,
      name: pair.baseToken?.name || symbol,
      image: pair.info?.imageUrl || profile?.icon,
      header: pair.info?.header || profile?.header,
      description: profile?.description,
      price,
      change: {
        m5: num(pair.priceChange?.m5),
        h1: num(pair.priceChange?.h1),
        h6: num(pair.priceChange?.h6),
        h24: num(pair.priceChange?.h24),
      },
      volume: num(pair.volume?.h24),
      vol5: num(pair.volume?.m5),
      liquidity: num(pair.liquidity?.usd),
      marketCap: num(pair.marketCap) || num(pair.fdv),
      url: pair.url || "",
      dex: normDex(pair.dexId),
      created: born.get(address),
      buys24: pair.txns?.h24?.buys ?? 0,
      sells24: pair.txns?.h24?.sells ?? 0,
      buys5: pair.txns?.m5?.buys ?? 0,
      sells5: pair.txns?.m5?.sells ?? 0,
      source: "dex",
    });
  }
  return out;
}

/* ---------- merge + filter ---------- */

/** Merges both sources by address. DexScreener wins on looks (image, header), the earliest age wins. */
export function mergeLaunches(lists: Launch[][], now = Date.now(), limit = LAUNCH_LIMIT): Launch[] {
  const map = new Map<string, Launch>();
  for (const list of lists) {
    for (const row of list) {
      const prev = map.get(row.address);
      if (!prev) {
        map.set(row.address, row);
        continue;
      }
      const dexRow = row.source === "dex" ? row : prev.source === "dex" ? prev : null;
      const fresh = row.liquidity >= prev.liquidity ? row : prev;
      map.set(row.address, {
        ...fresh,
        image: dexRow?.image || prev.image || row.image,
        header: dexRow?.header || prev.header || row.header,
        description: prev.description || row.description,
        created: Math.min(prev.created ?? Infinity, row.created ?? Infinity) || undefined,
        source: prev.source === row.source ? prev.source : "both",
      });
    }
  }
  return [...map.values()]
    .map((row) => (row.created === Infinity ? { ...row, created: undefined } : row))
    .filter((row) => row.created != null && now - row.created < LAUNCH_MAX_AGE_MS && row.created <= now + 60_000)
    .sort((a, b) => (b.created ?? 0) - (a.created ?? 0))
    .slice(0, limit);
}

export type LaunchVenue = "all" | "pump" | "dex";

export type LaunchFilters = {
  /** 0 = any. Otherwise rows hide once their safety score is known and below this. */
  minScore: number;
  minLiq: number;
  /** Minutes. */
  maxAge: number;
  venue: LaunchVenue;
};

export const DEFAULT_LAUNCH_FILTERS: LaunchFilters = { minScore: 0, minLiq: 0, maxAge: 60, venue: "all" };

export const SCORE_STEPS = [0, 40, 60, 75] as const;
export const LIQ_STEPS = [0, 2_000, 5_000, 10_000, 25_000] as const;
export const AGE_STEPS = [5, 15, 60, 360, 1440] as const;

export function cleanFilters(raw: unknown): LaunchFilters {
  const value = (raw && typeof raw === "object" ? raw : {}) as Partial<LaunchFilters>;
  const pick = <T extends number>(steps: readonly T[], v: unknown, fallback: T) => (steps.includes(v as T) ? (v as T) : fallback);
  return {
    minScore: pick(SCORE_STEPS, value.minScore, 0),
    minLiq: pick(LIQ_STEPS, value.minLiq, 0),
    maxAge: pick(AGE_STEPS, value.maxAge, 60),
    venue: value.venue === "pump" || value.venue === "dex" ? value.venue : "all",
  };
}

/** Pump venues: the bonding curve and the pump AMM it graduates into. */
export function isPumpVenue(dex: string) {
  return dex === "pumpfun" || dex === "pumpswap";
}

/** Everything except the safety floor, which needs a RugCheck report per row. */
export function passesBasic(row: Pick<Launch, "liquidity" | "created" | "dex">, filters: LaunchFilters, now = Date.now()) {
  if (filters.minLiq > 0 && row.liquidity < filters.minLiq) return false;
  if (!row.created || now - row.created > filters.maxAge * 60_000) return false;
  if (filters.venue === "pump" && !isPumpVenue(row.dex)) return false;
  if (filters.venue === "dex" && isPumpVenue(row.dex)) return false;
  return true;
}

/** Short age for a live feed: 8s, 4m, 2h. */
export function ageShort(created: number | undefined, now = Date.now()) {
  if (!created) return "—";
  const secs = Math.max(0, Math.floor((now - created) / 1000));
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  return `${hours}h`;
}

export function ageLabel(minutes: number) {
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 1440) return `${minutes / 60}h`;
  return `${minutes / 1440}d`;
}

export function liqLabel(usd: number) {
  if (usd <= 0) return "Any";
  return `$${usd >= 1000 ? `${usd / 1000}k` : usd}`;
}

/* ---------- launch alerts (push / Telegram, sent by the server) ---------- */

/** A launch is only announced while it is this new, so a late or missed run never sends stale coins. */
export const LAUNCH_ALERT_FRESH_MIN = 15;
export const LAUNCH_ALERT_CAPS = [3, 10, 30] as const;

export type LaunchAlertRule = {
  /** 0 = any. Otherwise the coin needs a known safety score at or above this. */
  minScore: number;
  minLiq: number;
  venue: LaunchVenue;
  /** Most launch alerts per rolling hour. */
  cap: number;
};

export const DEFAULT_LAUNCH_ALERT: LaunchAlertRule = { minScore: 60, minLiq: 5_000, venue: "all", cap: 10 };

export function cleanLaunchAlertRule(raw: unknown): LaunchAlertRule {
  const value = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const pick = <T extends number>(steps: readonly T[], v: unknown, fallback: T): T => {
    const n = Number(v);
    return (steps as readonly number[]).includes(n) ? (n as T) : fallback;
  };
  return {
    minScore: pick(SCORE_STEPS, value.minScore, 60),
    minLiq: pick(LIQ_STEPS, value.minLiq, 5_000),
    venue: value.venue === "pump" || value.venue === "dex" ? value.venue : "all",
    cap: pick(LAUNCH_ALERT_CAPS, value.cap, 10),
  };
}

/** Fresh enough to announce and passing liquidity and venue. The score is checked separately. */
export function launchAlertCandidate(row: Pick<Launch, "liquidity" | "created" | "dex">, rule: LaunchAlertRule, now = Date.now()) {
  return passesBasic(row, { minScore: rule.minScore, minLiq: rule.minLiq, maxAge: LAUNCH_ALERT_FRESH_MIN, venue: rule.venue }, now);
}

/**
 * Launches to announce to one user, newest first, at most what the hourly cap leaves.
 * `scoreOf` gives the safety score, or null while RugCheck has no report yet (the coin waits for a later run).
 * `sentLastHour` is how many launch alerts the user already got in the past hour.
 */
export function pickLaunchAlerts<T extends Pick<Launch, "address" | "liquidity" | "created" | "dex">>(
  rows: T[],
  rule: LaunchAlertRule,
  scoreOf: (address: string) => number | null,
  sentLastHour: number,
  now = Date.now(),
): T[] {
  const room = Math.max(0, rule.cap - sentLastHour);
  if (room === 0) return [];
  return rows
    .filter((row) => launchAlertCandidate(row, rule, now))
    .filter((row) => {
      if (rule.minScore <= 0) return true;
      const score = scoreOf(row.address);
      return score != null && score >= rule.minScore;
    })
    .sort((a, b) => (b.created ?? 0) - (a.created ?? 0))
    .slice(0, room);
}

function usdShort(n: number) {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${Math.round(n)}`;
}

/** Title and body of a launch alert. */
export function launchAlertText(
  row: Pick<Launch, "symbol" | "name" | "dex" | "marketCap" | "liquidity" | "created">,
  score: number | null,
  now = Date.now(),
) {
  const bits = [`MC ${usdShort(row.marketCap)}`, `Liq ${usdShort(row.liquidity)}`];
  if (score != null) bits.push(`Safety ${Math.round(score)}`);
  bits.push(`${ageShort(row.created, now)} old`);
  const name = row.name && row.name !== row.symbol ? ` (${row.name})` : "";
  return { title: `New launch: ${row.symbol}${name} on ${dexLabel(row.dex)}`, body: bits.join(" · ") };
}
