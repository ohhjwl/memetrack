import { env } from "@/lib/env.server";
import { cachedBoardRow, copyTopHeaders } from "@/lib/platform-board.server";
import type { PlatformId } from "@/lib/platform-board-core";
import {
  parseCopyTopProfile,
  parseHyperliquid,
  parseSearch,
  parseTape,
  parseTrackerProfile,
  TRACKER_CLOSED_MAX,
  TRACKER_OPEN_MAX,
  type PlatformProfile,
  type ProfileAnswer,
  type ProfileTrade,
  type TapeTrade,
  type TraderHit,
} from "@/lib/platform-profile-core";
import { memo, upstreamFetch } from "@/lib/upstream";

/** Profiles are "heavier reads" for copy.top (6 a minute without a key), so everyone shares one read. */
const TTL_MS = 2 * 60_000;
const STALE_MS = 60 * 60_000;

class NotFound extends Error {}

async function json(url: string, headers: Record<string, string>): Promise<unknown> {
  const res = await upstreamFetch(url, { headers: { accept: "application/json", ...headers }, timeoutMs: 12_000 });
  if (res.status === 404) throw new NotFound();
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return res.json();
}

const COPY_TOP = "https://copy.top/v1";
const TRACKER = "https://data.solanatracker.io/v2/pnl/wallets";

/** Extra parts of a profile. When one fails the profile still shows, just without that part. */
const soft = (url: string, headers: Record<string, string>) =>
  json(url, headers).catch((error: unknown) => {
    const { hostname, pathname } = new URL(url);
    console.warn(`[profile] ${hostname} ${pathname.split("/").pop()} failed: ${error instanceof Error ? error.message || error.name : "unknown"}`);
    return null;
  });

/** Solana Tracker's free plan takes about one call a second, so a profile's calls start a beat apart. */
const TRACKER_GAP_MS = 1_100;
const after = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

async function fromCopyTop(platform: "pumpfun" | "fomo", id: string): Promise<PlatformProfile | null> {
  const headers = copyTopHeaders();
  const at = `${COPY_TOP}/traders/${encodeURIComponent(id)}`;
  const [profile, backtest] = await Promise.all([json(at, headers), soft(`${at}/backtest?window=30d&size_usd=100&delay_s=5`, headers)]);
  const parsed = parseCopyTopProfile(platform, profile, backtest);
  return parsed ? { ...parsed, realized7: cachedBoardRow(platform, "7d", id)?.realized ?? null } : null;
}

async function fromHyperliquid(id: string): Promise<PlatformProfile | null> {
  const headers = copyTopHeaders();
  const [profile, history, closed] = await Promise.all([
    json(`${COPY_TOP}/hyperliquid/traders/${id}`, headers),
    soft(`${COPY_TOP}/hyperliquid/wallets/${id}/history?days=90&limit=90`, headers),
    soft(`${COPY_TOP}/hyperliquid/wallets/${id}/closed?days=30&limit=30`, headers),
  ]);
  return parseHyperliquid(id, profile, history, closed);
}

/** The wallet's latest swaps, read from the chain by the wallet tracker. */
async function walletTrades(address: string): Promise<ProfileTrade[]> {
  const { recentTrades } = await import("@/lib/wallet-tracker.server");
  const { trades } = await recentTrades(address, { limit: 20 });
  return trades.map((row) => ({
    id: row.id,
    time: row.time,
    side: row.side,
    symbol: row.symbol,
    chain: "solana",
    address: row.mint,
    usd: row.usd,
    marketCap: row.marketCap > 0 ? row.marketCap : null,
    pnl: null,
  }));
}

async function fromTracker(wallet: string, key: string): Promise<PlatformProfile | null> {
  const headers = { "x-api-key": key };
  const [performance, positions, holding, trades] = await Promise.all([
    json(`${TRACKER}/${wallet}/performance?days=90`, headers),
    after(TRACKER_GAP_MS).then(() => soft(`${TRACKER}/${wallet}/positions?period=30d&sort=realized&direction=desc&limit=${TRACKER_CLOSED_MAX}`, headers)),
    after(2 * TRACKER_GAP_MS).then(() => soft(`${TRACKER}/${wallet}/positions?filter=holding&sort=value&direction=desc&limit=${TRACKER_OPEN_MAX}`, headers)),
    walletTrades(wallet).catch(() => []),
  ]);
  const parsed = parseTrackerProfile(wallet, performance, positions, holding, trades);
  // The board knows a busy wallet's real win rate; its best 100 trades don't.
  return parsed && parsed.winRate == null ? { ...parsed, winRate: cachedBoardRow("axiom", "30d", wallet)?.winRate ?? null } : parsed;
}

/** Pictures and today's market for the Solana coins on the profile (one DexScreener call, 30 coins). */
async function withCoins(profile: PlatformProfile): Promise<PlatformProfile> {
  const rows = [...profile.top.slice(0, 4), ...profile.open.slice(0, 8), ...profile.trades.slice(0, 10), ...profile.theses, ...profile.worst.slice(0, 4), ...profile.open.slice(8), ...profile.closedPositions.slice(0, 8)];
  const mints = [...new Set(rows.filter((row) => row.chain === "solana" && row.address).map((row) => row.address as string))].slice(0, 30);
  if (!mints.length) return profile;
  const { coinMeta } = await import("@/lib/wallet-tracker.server");
  const meta = await coinMeta(mints).catch(() => null);
  const images: Record<string, string> = {};
  const coins: PlatformProfile["coins"] = {};
  for (const [mint, info] of meta ?? []) {
    if (info.image?.startsWith("https://")) images[mint] = info.image;
    if (info.marketCap > 0) coins[mint] = { marketCap: info.marketCap, liquidity: info.liquidity, change24: info.change24 };
  }
  return { ...profile, images, coins };
}

function canCopy(platform: PlatformId) {
  // Axiom traders are Solana wallets, copied from the chain. copy.top needs a key to follow one trader's tape.
  return platform === "axiom" || (platform !== "hyperliquid" && Boolean(env("COPYTOP_API_KEY")));
}

export async function platformProfile(platform: PlatformId, id: string): Promise<ProfileAnswer> {
  const copy = canCopy(platform);
  const tracker = env("SOLANA_TRACKER_API_KEY");
  if (platform === "axiom" && !tracker) return { status: "needs-key", profile: null, canCopy: copy };
  try {
    const profile = await memo(`profile:${platform}:${id}`, TTL_MS, STALE_MS, async () => {
      const read = await (platform === "axiom" ? fromTracker(id, tracker ?? "") : platform === "hyperliquid" ? fromHyperliquid(id) : fromCopyTop(platform, id));
      return read ? withCoins(read) : null;
    });
    return profile ? { status: "ok", profile, canCopy: copy } : { status: "not-found", profile: null, canCopy: copy };
  } catch (error) {
    return { status: error instanceof NotFound ? "not-found" : "unavailable", profile: null, canCopy: copy };
  }
}

export async function searchTraders(query: string): Promise<TraderHit[]> {
  return memo(`trader-search:${query.toLowerCase()}`, 5 * 60_000, STALE_MS, async () => parseSearch(await json(`${COPY_TOP}/search?query=${encodeURIComponent(query)}`, copyTopHeaders())));
}

/** New trades by one pump.fun / Fomo trader since `after` (ms), oldest first. Needs the copy.top key. */
export async function traderTape(handle: string, after: number): Promise<TapeTrade[]> {
  if (!env("COPYTOP_API_KEY")) return [];
  const params = new URLSearchParams({ traders: handle, since: new Date(after).toISOString(), limit: "30" });
  return parseTape(await json(`${COPY_TOP}/trades?${params}`, copyTopHeaders()), handle, after);
}

export function canCopyPlatform(platform: PlatformId) {
  return canCopy(platform);
}
