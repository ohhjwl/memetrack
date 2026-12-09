/**
 * Public safety read for one coin (`/api/v1/safety/{chain}/{address}`): pure shaping, no I/O.
 * Used by the browser extension (extension/) and anyone else on the public API.
 *
 * The server scores the coin exactly as the desk does (`scoreRug` in src/lib/safety.ts with the
 * RugCheck / GoPlus report, our launch check and the live rug watch) and passes the parts here.
 * Only data that is already public goes out: chain data, RugCheck, GoPlus and DexScreener.
 */
import type { LaunchCheck } from "./launch-check-core";
import type { RugWatch } from "./rug-watch-core";
import { liquidityDrain, readFunding, readWatch } from "./rug-watch-core.ts";

/** Chains with a safety source: RugCheck + our chain reads on Solana, GoPlus on Base and BNB. */
export const SAFETY_CHAINS = ["solana", "base", "bsc"] as const;
export type SafetyChain = (typeof SAFETY_CHAINS)[number];

export function isSafetyChain(value: unknown): value is SafetyChain {
  return typeof value === "string" && (SAFETY_CHAINS as readonly string[]).includes(value);
}

/** Live rug-watch flags urgent enough for a red banner (same list as the buy ticket's Rug warning). */
export const URGENT_FLAGS = ["Liquidity drained", "Dev selling", "Dev moving coins", "Bundle dumping", "Dev-funded wallets"];

type SafetyLike = {
  score: number | null;
  grade: string;
  parts: { id: string; title: string; score: number | null; notes: string[] }[];
  flags: string[];
};

type RugLike = {
  label: string;
  locked: number | null;
  totalHolders: number | null;
  mintOn: boolean | null;
  freezeOn: boolean | null;
  wallets?: { address: string; pct: number; insider: boolean }[];
  holders: { address: string; pct: number }[];
  insiders?: number | null;
  creator?: string | null;
  devPct?: number | null;
  devLaunches?: number | null;
  rugged?: boolean;
  tax?: { buy: number | null; sell: number | null };
  honeypot?: boolean;
};

type TokenLike = {
  id: string;
  chain: string;
  address: string;
  pair: string;
  symbol: string;
  name: string;
  image?: string;
  price: number;
  change: { h1: number; h24: number };
  volume: number;
  liquidity: number;
  marketCap: number;
  dex: string;
  created?: number;
};

export type ApiSafety = {
  chain: string;
  address: string;
  coin: {
    symbol: string;
    name: string;
    image: string | null;
    priceUsd: number;
    marketCap: number;
    liquidity: number;
    volume24h: number;
    change1h: number;
    change24h: number;
    dex: string;
    pair: string;
    createdAt: string | null;
  } | null;
  /** 0–100, higher is safer. Null when there is no report yet. */
  score: number | null;
  grade: string;
  flags: string[];
  /** Live flags worth a red banner right now. */
  warnings: string[];
  /** The one line that explains the first warning, when there is one. */
  warningNote: string | null;
  parts: { id: string; title: string; score: number | null; notes: string[] }[];
  checks: {
    label: string;
    mintOn: boolean | null;
    freezeOn: boolean | null;
    lpLockedPct: number | null;
    rugged: boolean;
    honeypot: boolean | null;
    buyTax: number | null;
    sellTax: number | null;
  } | null;
  holders: {
    total: number | null;
    topPct: number | null;
    top10Pct: number | null;
    insiders: number | null;
    /** Biggest holders, pools and lockers removed. */
    wallets: { address: string; pct: number; insider: boolean }[];
  } | null;
  dev: {
    wallet: string | null;
    /** Share of supply the deployer holds now (live when the watch ran, else RugCheck). */
    holdsPct: number | null;
    launchPct: number | null;
    soldPct: number | null;
    sentPct: number | null;
    lastSellAt: string | null;
    otherCoins: number | null;
    deadCoins: number | null;
    ruggedBefore: boolean;
    moves: { kind: string; pct: number; sol: number | null; at: string | null; signature: string }[];
  } | null;
  launch: {
    status: string;
    bundleWallets: number;
    bundlePct: number;
    bundleNowPct: number | null;
    sniperWallets: number;
    sniperPct: number;
    sniperNowPct: number | null;
    /** Dev + bundle + snipers, share held now. */
    insiderNowPct: number | null;
    devFundedWallets: number;
    linkedClusters: number;
    freshWallets: number;
  } | null;
  liquidity: { usd: number | null; drainedPct: number | null } | null;
  /** Parts still being read; ask again in a few seconds for a fuller answer. */
  pending: string[];
  checkedAt: string;
  url: string;
};

const round = (value: number | null | undefined, digits = 2) => {
  if (value == null || !Number.isFinite(value)) return null;
  const f = 10 ** digits;
  return Math.round(value * f) / f;
};

const iso = (ms: number | null | undefined) => (ms != null && Number.isFinite(ms) ? new Date(ms).toISOString() : null);

const sig = (value: number) => (Number.isFinite(value) && value > 0 ? Number(value.toPrecision(6)) : 0);

const safeImage = (url: unknown) => (typeof url === "string" && /^https:\/\/[^\s"'<>]+$/i.test(url) ? url : null);

export function safetyCoinUrl(origin: string, chain: string, address: string) {
  return `${origin}/app?coin=${encodeURIComponent(`${chain}:${address}`)}`;
}

export function apiSafety(input: {
  chain: string;
  address: string;
  token: TokenLike | null;
  safety: SafetyLike;
  rug: RugLike | null;
  check: LaunchCheck | null;
  watch: RugWatch | null;
  pending?: string[];
  origin: string;
  now?: number;
}): ApiSafety {
  const { chain, address, token, safety, rug, check, watch } = input;
  const now = input.now ?? Date.now();
  const live = readWatch(watch, now);
  const warnings = live.flags.filter((flag) => URGENT_FLAGS.includes(flag));
  const warningNote = warnings.length > 0 ? (live.notes.find((line) => /^(Liquidity fell|Dev sold|Dev sent|Bundle sold|Snipers sold|\d+ early wallets? (was|were) funded)/.test(line)) ?? null) : null;

  const wallets = rug ? (rug.wallets ?? rug.holders.map((row) => ({ ...row, insider: false }))) : [];
  const topPct = wallets[0]?.pct ?? null;
  const top10 = wallets.length > 0 ? wallets.slice(0, 10).reduce((sum, row) => sum + row.pct, 0) : null;

  const scan = check?.scan ?? null;
  const history = check?.dev ?? null;
  const funding = watch ? readFunding(watch.funding ?? null, watch.deployer, watch.holdings, now) : null;
  const drain = watch ? liquidityDrain(watch.points, now) : null;

  const devWallet = watch?.deployer ?? rug?.creator ?? scan?.deployer ?? null;
  const hasDev = Boolean(devWallet || rug?.devPct != null || history);

  return {
    chain,
    address,
    coin: token
      ? {
          symbol: token.symbol,
          name: token.name,
          image: safeImage(token.image),
          priceUsd: sig(token.price),
          marketCap: Math.round(token.marketCap || 0),
          liquidity: Math.round(token.liquidity || 0),
          volume24h: Math.round(token.volume || 0),
          change1h: round(token.change.h1) ?? 0,
          change24h: round(token.change.h24) ?? 0,
          dex: token.dex,
          pair: token.pair,
          createdAt: iso(token.created),
        }
      : null,
    score: safety.score,
    grade: safety.grade,
    flags: safety.flags,
    warnings,
    warningNote,
    parts: safety.parts.map((part) => ({ id: part.id, title: part.title, score: part.score, notes: part.notes.slice(0, 4) })),
    checks: rug
      ? {
          label: rug.label,
          mintOn: rug.mintOn,
          freezeOn: rug.freezeOn,
          lpLockedPct: round(rug.locked, 1),
          rugged: rug.rugged === true,
          honeypot: rug.honeypot ?? null,
          buyTax: round(rug.tax?.buy ?? null, 2),
          sellTax: round(rug.tax?.sell ?? null, 2),
        }
      : null,
    holders: rug
      ? {
          total: rug.totalHolders,
          topPct: round(topPct),
          top10Pct: round(top10),
          insiders: rug.insiders ?? null,
          wallets: wallets.slice(0, 10).map((row) => ({ address: row.address, pct: round(row.pct) ?? 0, insider: row.insider })),
        }
      : null,
    dev: hasDev
      ? {
          wallet: devWallet,
          holdsPct: round(watch?.dev.nowPct ?? rug?.devPct ?? null),
          launchPct: round(watch?.dev.launchPct ?? scan?.devPct ?? null),
          soldPct: watch ? round(watch.dev.soldPct) : null,
          sentPct: watch ? round(watch.dev.sentPct) : null,
          lastSellAt: iso(watch?.dev.lastSellAt ?? null),
          otherCoins: history?.total ?? rug?.devLaunches ?? null,
          deadCoins: history && history.checked > 0 ? history.dead : null,
          ruggedBefore: history?.ruggedFlag === true,
          moves: (watch?.dev.moves ?? []).slice(0, 5).map((move) => ({ kind: move.kind, pct: round(move.pct) ?? 0, sol: round(move.sol, 3), at: iso(move.at), signature: move.sig })),
        }
      : null,
    launch: scan
      ? {
          status: scan.status,
          bundleWallets: scan.bundle.length,
          bundlePct: round(scan.bundlePct) ?? 0,
          bundleNowPct: watch ? round(watch.bundle.nowPct) : null,
          sniperWallets: scan.snipers.length,
          sniperPct: round(scan.sniperPct) ?? 0,
          sniperNowPct: watch ? round(watch.snipers.nowPct) : null,
          insiderNowPct: watch ? round(live.insiderPct) : null,
          devFundedWallets: funding?.devFunded.length ?? 0,
          linkedClusters: funding?.clusters.length ?? 0,
          freshWallets: funding?.fresh ?? 0,
        }
      : null,
    liquidity: watch || token ? { usd: round(watch?.liquidity ?? token?.liquidity ?? null, 0), drainedPct: drain ? Math.round(drain.share * 100) : null } : null,
    pending: input.pending ?? [],
    checkedAt: new Date(now).toISOString(),
    url: safetyCoinUrl(input.origin, token?.chain ?? chain, token?.address ?? address),
  };
}

/* ---------- reading coin pages (shared with the extension) ---------- */

const SOL = "[1-9A-HJ-NP-Za-km-z]{32,44}";
const EVM = "0x[0-9a-fA-F]{40}";

export type PageCoin = { chain: SafetyChain; address: string; site: string };

const CHAIN_ALIASES: Record<string, SafetyChain> = {
  solana: "solana",
  sol: "solana",
  base: "base",
  bsc: "bsc",
  bnb: "bsc",
  "bnb-chain": "bsc",
};

/**
 * Which coin a page is about, from its URL. Addresses can be a token or a pair (DexScreener,
 * Axiom); the API resolves pairs. Kept in step with extension/src/sites.js (tested here).
 */
export function coinFromUrl(href: string): PageCoin | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\./, "");
  const path = url.pathname;
  const match = (re: RegExp) => path.match(re)?.[1] ?? null;
  const sol = (site: string, re: RegExp): PageCoin | null => {
    const address = match(re);
    return address ? { chain: "solana", address, site } : null;
  };

  if (host === "pump.fun" || host.endsWith(".pump.fun")) return sol("pump.fun", new RegExp(`^/(?:coin/)?(${SOL})(?:/|$)`));
  if (host === "dexscreener.com") {
    const m = path.match(new RegExp(`^/([a-z-]+)/(${SOL}|${EVM})(?:/|$)`));
    const chain = m ? CHAIN_ALIASES[m[1]] : undefined;
    return m && chain ? { chain, address: m[2], site: "DexScreener" } : null;
  }
  if (host === "birdeye.so") {
    const m = path.match(new RegExp(`^/(?:([a-z-]+)/)?token/(${SOL}|${EVM})(?:/|$)`));
    if (!m) return null;
    const chain = CHAIN_ALIASES[(url.searchParams.get("chain") ?? m[1] ?? "solana").toLowerCase()];
    return chain ? { chain, address: m[2], site: "Birdeye" } : null;
  }
  if (host === "gmgn.ai") {
    const m = path.match(new RegExp(`^/([a-z]+)/token/(?:[A-Za-z0-9]+_)?(${SOL}|${EVM})(?:/|$)`));
    const chain = m ? CHAIN_ALIASES[m[1]] : undefined;
    return m && chain ? { chain, address: m[2], site: "GMGN" } : null;
  }
  if (host === "axiom.trade") return sol("Axiom", new RegExp(`^/meme/(${SOL})(?:/|$)`));
  if (host === "photon-sol.tinyastro.io") return sol("Photon", new RegExp(`^/[a-z]{2}/lp/(${SOL})(?:/|$)`));
  if (host === "solscan.io") return sol("Solscan", new RegExp(`^/token/(${SOL})(?:/|$)`));
  if (host === "jup.ag") {
    const m = path.match(new RegExp(`^/(?:tokens|swap)/(?:SOL-)?(${SOL})(?:/|$)`));
    return m && !m[1].startsWith("So1111") ? { chain: "solana", address: m[1], site: "Jupiter" } : null;
  }
  if (host === "basescan.org") {
    const address = match(new RegExp(`^/token/(${EVM})(?:/|$)`));
    return address ? { chain: "base", address, site: "BaseScan" } : null;
  }
  if (host === "bscscan.com") {
    const address = match(new RegExp(`^/token/(${EVM})(?:/|$)`));
    return address ? { chain: "bsc", address, site: "BscScan" } : null;
  }
  return null;
}
