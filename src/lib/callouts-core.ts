/**
 * Callouts rules, kept pure so they can be tested: which coins get called and why, how a call is
 * followed afterwards (peak, low, path), and how the feed filters and sums them up.
 *
 * A callout is a fact about a coin's last hour, written down with the market cap at that moment.
 * It is not a tip: big falls are called as well as big rises.
 */
import type { Token } from "@/lib/market";

/** A coin has to be among the top HOT_RANK movers of the last hour… */
export const HOT_RANK = 10;
/** …have moved at least this much… */
export const MIN_MOVE_PCT = 8;
/** …and have a pool deep enough for the move to mean something. */
export const MIN_LIQUIDITY = 5_000;
/** The same coin isn't called again within this window. */
export const RECALL_MS = 2 * 60 * 60 * 1000;
/** Calls older than this drop off. */
export const KEEP_MS = 24 * 60 * 60 * 1000;
export const MAX_CALLS = 60;
/** Market cap samples kept per call. */
export const MAX_PATH = 48;
const PATH_STEP_MS = 60_000;

export type CallKind = "runner" | "fast-up" | "buyers" | "dump" | "fast-down";

export const CALL_KINDS: Record<CallKind, { label: string; up: boolean }> = {
  runner: { label: "Runner", up: true },
  "fast-up": { label: "Moving fast", up: true },
  buyers: { label: "Buyers in control", up: true },
  dump: { label: "Falling", up: false },
  "fast-down": { label: "Dropping fast", up: false },
};

/** The numbers a coin showed when it was called. */
export type CallSnap = { h1: number; m5: number; h24: number; volume: number; liquidity: number; buys5: number; sells5: number };

export type Call = {
  /** Unique per call: "<token id>@<time>". */
  key: string;
  /** Token id ("chain:address"). A coin can be called more than once. */
  id: string;
  /** When it was called (ms). */
  at: number;
  kind: CallKind;
  mcAt: number;
  priceAt: number;
  snap: CallSnap;
  /** Highest and lowest market cap seen since, while a desk was open to see it. */
  peakMc: number;
  peakAt: number;
  lowMc: number;
  /** [ms, market cap] samples since the call. */
  path: [number, number][];
  /** Part of the quiet first fill, not a fresh call. */
  seed?: boolean;
  /** Last known coin data, so a call still renders after the coin leaves the trending list. */
  token: Token;
};

const num = (value: unknown, fallback = 0) => (typeof value === "number" && Number.isFinite(value) ? value : fallback);

export function kindOf(token: Pick<Token, "change" | "buys5" | "sells5">): CallKind {
  const { h1, m5 } = token.change;
  if (h1 < 0) return m5 <= -10 ? "fast-down" : "dump";
  if (m5 >= 10) return "fast-up";
  const trades = token.buys5 + token.sells5;
  if (trades >= 20 && token.buys5 / trades >= 0.65) return "buyers";
  return "runner";
}

export function snapOf(token: Token): CallSnap {
  return {
    h1: num(token.change.h1),
    m5: num(token.change.m5),
    h24: num(token.change.h24),
    volume: num(token.volume),
    liquidity: num(token.liquidity),
    buys5: num(token.buys5),
    sells5: num(token.sells5),
  };
}

export function makeCall(token: Token, at: number, seed = false): Call {
  return {
    key: `${token.id}@${at}`,
    id: token.id,
    at,
    kind: kindOf(token),
    mcAt: token.marketCap,
    priceAt: token.price,
    snap: snapOf(token),
    peakMc: token.marketCap,
    peakAt: at,
    lowMc: token.marketCap,
    path: token.marketCap > 0 ? [[at, token.marketCap]] : [],
    ...(seed ? { seed: true } : {}),
    token,
  };
}

/** The coins that would be called right now, biggest 1h move first. */
export function hotList(pool: Token[]): Token[] {
  return pool
    .filter((token) => token.price > 0 && token.liquidity >= MIN_LIQUIDITY && Number.isFinite(token.change.h1) && Math.abs(token.change.h1) >= MIN_MOVE_PCT)
    .sort((a, b) => Math.abs(b.change.h1) - Math.abs(a.change.h1))
    .slice(0, HOT_RANK);
}

/** New calls for a re-priced pool. An empty feed is filled quietly (`seed`). */
export function pickCalls(pool: Token[], calls: Call[], now: number): Call[] {
  const recent = new Set(calls.filter((call) => now - call.at < RECALL_MS).map((call) => call.id));
  return hotList(pool)
    .filter((token) => !recent.has(token.id))
    .map((token) => makeCall(token, now, calls.length === 0));
}

/** Newest first, old ones dropped, capped. */
export function addCalls(calls: Call[], incoming: Call[], now: number): Call[] {
  return [...incoming, ...calls].filter((call) => now - call.at < KEEP_MS).slice(0, MAX_CALLS);
}

/** Follow every call with the latest prices. Returns the same array when nothing changed. */
export function trackCalls(calls: Call[], live: ReadonlyMap<string, Token>, now: number): Call[] {
  let changed = false;
  const next = calls.map((call) => {
    const token = live.get(call.id);
    if (!token || token === call.token) return call;
    changed = true;
    const mc = token.marketCap;
    if (!(mc > 0)) return { ...call, token };
    const lastAt = call.path[call.path.length - 1]?.[0] ?? 0;
    let path = call.path;
    if (now - lastAt >= PATH_STEP_MS) {
      path = [...path, [now, mc]];
      // Full: drop every other sample (keeping the first), so the path always spans the whole call.
      if (path.length > MAX_PATH) path = path.filter((_, i) => i % 2 === 0 || i === path.length - 1);
    }
    const higher = mc > call.peakMc;
    return { ...call, token, path, peakMc: higher ? mc : call.peakMc, peakAt: higher ? now : call.peakAt, lowMc: call.lowMc > 0 ? Math.min(call.lowMc, mc) : mc };
  });
  return changed ? next : calls;
}

/** Percent from the call's market cap to `mc`. Null when either is unknown. */
export function sinceCall(call: Pick<Call, "mcAt">, mc: number): number | null {
  return call.mcAt > 0 && mc > 0 ? ((mc - call.mcAt) / call.mcAt) * 100 : null;
}

/** Saved calls, including the older {id, at, mcAt, token} shape. Bad rows are dropped. */
export function readCalls(raw: string | null, now: number): Call[] {
  let list: unknown;
  try {
    list = JSON.parse(raw ?? "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  const out: Call[] = [];
  for (const item of list as Partial<Call>[]) {
    const token = item?.token;
    if (!item || typeof item.id !== "string" || typeof item.at !== "number" || !token?.change || typeof token.symbol !== "string") continue;
    if (now - item.at >= KEEP_MS) continue;
    const mcAt = num(item.mcAt);
    const fresh = makeCall(token, item.at);
    const path = Array.isArray(item.path)
      ? item.path.filter((row): row is [number, number] => Array.isArray(row) && num(row[0]) > 0 && num(row[1]) > 0)
      : mcAt > 0
        ? ([[item.at, mcAt]] as [number, number][])
        : [];
    out.push({
      key: typeof item.key === "string" ? item.key : fresh.key,
      id: item.id,
      at: item.at,
      kind: item.kind && item.kind in CALL_KINDS ? item.kind : fresh.kind,
      mcAt,
      priceAt: num(item.priceAt, token.marketCap > 0 ? (token.price * mcAt) / token.marketCap : 0),
      snap: { ...fresh.snap, ...(item.snap ?? {}) },
      peakMc: num(item.peakMc, Math.max(mcAt, num(token.marketCap))),
      peakAt: num(item.peakAt, item.at),
      lowMc: num(item.lowMc, mcAt),
      path,
      ...(item.seed ? { seed: true } : {}),
      token,
    });
    if (out.length >= MAX_CALLS) break;
  }
  return out;
}

export type CallFilter = "all" | "up" | "down";
export type CallSort = "new" | "since" | "peak";
export type CallView = { filter: CallFilter; sort: CallSort };
export const DEFAULT_CALL_VIEW: CallView = { filter: "all", sort: "new" };

export function readCallView(raw: string | null): CallView {
  try {
    const saved = JSON.parse(raw ?? "null") as Partial<CallView> | null;
    return {
      filter: saved?.filter === "up" || saved?.filter === "down" ? saved.filter : "all",
      sort: saved?.sort === "since" || saved?.sort === "peak" ? saved.sort : "new",
    };
  } catch {
    return DEFAULT_CALL_VIEW;
  }
}

export type FeedRow = { call: Call; /** How many times this coin was called in the last 24h. */ times: number };

/** One row per coin (its latest call), filtered and sorted. `calls` is newest first. */
export function feedRows(calls: Call[], view: CallView): FeedRow[] {
  const rows = new Map<string, FeedRow>();
  for (const call of calls) {
    const row = rows.get(call.id);
    if (row) row.times += 1;
    else rows.set(call.id, { call, times: 1 });
  }
  const list = [...rows.values()].filter(({ call }) => view.filter === "all" || CALL_KINDS[call.kind].up === (view.filter === "up"));
  const score = ({ call }: FeedRow) => (view.sort === "since" ? sinceCall(call, call.token.marketCap) : sinceCall(call, call.peakMc)) ?? -Infinity;
  return view.sort === "new" ? list : list.sort((a, b) => score(b) - score(a));
}

export type CallSummary = { total: number; up: number; median: number | null; best: Call | null; bestPct: number | null };

/** How the calls did, all of them, losers included. */
export function summarizeCalls(calls: Call[]): CallSummary {
  const moves = calls.flatMap((call) => sinceCall(call, call.token.marketCap) ?? []).sort((a, b) => a - b);
  let best: Call | null = null;
  let bestPct: number | null = null;
  for (const call of calls) {
    const peak = sinceCall(call, call.peakMc);
    if (peak !== null && peak > 0 && (bestPct === null || peak > bestPct)) {
      best = call;
      bestPct = peak;
    }
  }
  const mid = moves.length >> 1;
  const median = moves.length ? (moves.length % 2 ? moves[mid] : (moves[mid - 1] + moves[mid]) / 2) : null;
  return { total: moves.length, up: moves.filter((move) => move > 0).length, median, best, bestPct };
}

/** Text colour for a move: a coin that hasn't moved is neither green nor red. */
export function moveTone(value: number): string {
  return Math.abs(value) < 0.05 ? "text-muted" : value > 0 ? "text-up" : "text-down";
}

/** One plain sentence on why the coin was called. */
export function callReason(call: Pick<Call, "snap">, withFlow = true): string {
  const { h1, m5, buys5, sells5 } = call.snap;
  const dir = (value: number) => `${value >= 0 ? "up" : "down"} ${amount(value)}`;
  const parts = [`${h1 >= 0 ? "Up" : "Down"} ${amount(h1)} in an hour`];
  if (Math.abs(m5) >= 1) parts.push(`${dir(m5)} in the last 5 minutes`);
  const flow = withFlow && buys5 + sells5 > 0 ? ` ${buys5} buys and ${sells5} sells in those 5 minutes.` : "";
  return `${parts.join(", ")}.${flow}`;
}

function amount(value: number) {
  const abs = Math.abs(value);
  return `${abs >= 10 ? abs.toFixed(0) : abs.toFixed(1)}%`;
}

/** Compact move label: +184% / -12% / +4.2%. */
export function moveLabel(value: number): string {
  if (Math.abs(value) < 0.05) return "0.0%";
  return `${value > 0 ? "+" : "-"}${amount(value)}`;
}

export function agoLabel(ts: number, now: number): string {
  const secs = Math.max(0, Math.round((now - ts) / 1000));
  if (secs < 45) return "just now";
  const mins = Math.max(1, Math.round(secs / 60));
  if (mins < 60) return `${mins}m ago`;
  return `${Math.round(mins / 60)}h ago`;
}
