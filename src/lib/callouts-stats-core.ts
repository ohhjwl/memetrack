/**
 * The Callouts page's scoreboard: how every saved call did since it was made. Reads the same device
 * list the Callouts panel writes (`mt-callouts`) and treats every newer field as optional. Pure, tested.
 */
import type { Token } from "@/lib/market";

export const CALLS_KEY = "mt-callouts";

export type SavedCall = {
  /** Unique per call. The same coin can be called more than once. */
  key: string;
  id: string;
  at: number;
  mcAt: number;
  token: Token;
  kind?: string;
  peakMc?: number;
  peakAt?: number;
  lowMc?: number;
  path?: [number, number][];
  snap?: { h1?: number; m5?: number; volume?: number; liquidity?: number };
};

const positive = (value: unknown): number | undefined => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined);

export function parseCalls(text: string | null): SavedCall[] {
  let raw: unknown;
  try {
    raw = JSON.parse(text || "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: SavedCall[] = [];
  for (const item of raw as Partial<SavedCall>[]) {
    if (!item || typeof item.id !== "string" || !positive(item.at) || !item.token || typeof item.token !== "object" || !item.token.change) continue;
    const key = typeof item.key === "string" ? item.key : `${item.id}@${item.at}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      key,
      id: item.id,
      at: item.at!,
      mcAt: positive(item.mcAt) ?? 0,
      token: item.token,
      kind: typeof item.kind === "string" ? item.kind : undefined,
      peakMc: positive(item.peakMc),
      peakAt: positive(item.peakAt),
      lowMc: positive(item.lowMc),
      path: Array.isArray(item.path) ? item.path.filter((point) => Array.isArray(point) && positive(point[0]) && positive(point[1])) : undefined,
      snap: item.snap && typeof item.snap === "object" ? item.snap : undefined,
    });
  }
  return out;
}

export type ScoredCall = SavedCall & {
  mcNow: number;
  /** % since the call. Null when either market cap is missing. */
  since: number | null;
  /** Best and worst % seen since the call, never better than what was actually observed. */
  best: number | null;
  worst: number | null;
};

export function scoreCall(call: SavedCall, live?: Token): ScoredCall {
  const token = live ?? call.token;
  const mcNow = positive(token.marketCap) ?? 0;
  const move = (mc?: number) => (call.mcAt > 0 && mc ? ((mc - call.mcAt) / call.mcAt) * 100 : null);
  const since = move(mcNow);
  return {
    ...call,
    token,
    mcNow,
    since,
    best: since === null ? null : Math.max(0, since, move(call.peakMc) ?? 0),
    worst: since === null ? null : Math.min(0, since, move(call.lowMc) ?? 0),
  };
}

export type CallBoard = {
  calls: number;
  scored: number;
  up: number;
  hitRate: number | null;
  median: number | null;
  average: number | null;
  /** Calls that were at some point 50%+ over the call. */
  ran50: number;
  best: ScoredCall | null;
  worst: ScoredCall | null;
  /** What $100 on every scored call would be worth now, before fees and slippage. */
  evenStake: { put: number; now: number } | null;
};

export function callBoard(rows: ScoredCall[]): CallBoard {
  const scored = rows.filter((row) => row.since !== null).sort((a, b) => b.since! - a.since!);
  const n = scored.length;
  const moves = scored.map((row) => row.since!);
  const mid = Math.floor(n / 2);
  const sum = moves.reduce((total, move) => total + move, 0);
  const up = moves.filter((move) => move > 0).length;
  return {
    calls: rows.length,
    scored: n,
    up,
    hitRate: n ? (up / n) * 100 : null,
    median: n ? (n % 2 ? moves[mid] : (moves[mid - 1] + moves[mid]) / 2) : null,
    average: n ? sum / n : null,
    ran50: scored.filter((row) => (row.best ?? 0) >= 50).length,
    best: scored[0] ?? null,
    worst: scored[n - 1] ?? null,
    evenStake: n ? { put: n * 100, now: n * 100 + sum } : null,
  };
}

export type CallSort = "newest" | "best" | "worst" | "move" | "volume";
export type CallShow = "all" | "up" | "down" | "starred";

export function filterCalls(rows: ScoredCall[], opts: { show: CallShow; sort: CallSort; query: string; chain: string; starred: ReadonlySet<string> }): ScoredCall[] {
  const q = opts.query.trim().toLowerCase().replace(/^\$/, "");
  const score: Record<CallSort, (row: ScoredCall) => number> = {
    newest: (row) => row.at,
    best: (row) => row.since ?? -Infinity,
    worst: (row) => (row.since === null ? -Infinity : -row.since),
    move: (row) => Math.abs(row.token.change.h1 || 0),
    volume: (row) => row.token.volume || 0,
  };
  return rows
    .filter((row) => {
      if (opts.show === "up" && !((row.since ?? 0) > 0)) return false;
      if (opts.show === "down" && !((row.since ?? 0) < 0)) return false;
      if (opts.show === "starred" && !opts.starred.has(row.id)) return false;
      if (opts.chain !== "all" && row.token.chain !== opts.chain) return false;
      return !q || `${row.token.symbol} ${row.token.name} ${row.token.address}`.toLowerCase().includes(q);
    })
    .sort((a, b) => {
      const x = score[opts.sort](a);
      const y = score[opts.sort](b);
      return x === y ? b.at - a.at : y > x ? 1 : -1;
    });
}
