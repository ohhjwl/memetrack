/**
 * The Pro Mode signal feed, pure rules (tested). Every signal comes from data the desk already
 * reads: trending coins, their volume, the chain tracker's big swaps and pool changes, callouts.
 */
import type { Token } from "./market.ts";

export type SignalKind = "volume" | "bonding" | "whale" | "liquidity" | "callout" | "pool";
export type Signal = {
  id: string;
  kind: SignalKind;
  at: number;
  tone: "up" | "down" | "flat";
  text: string;
  coin: { id: string; address: string; chain: string; symbol: string; image?: string; pair: string; price: number; marketCap: number; liquidity: number };
  /** Bonding: 0 to 100. */
  progress?: number;
  wallet?: string;
};

export const SIGNAL_LABEL: Record<SignalKind, string> = { volume: "Volume spike", bonding: "Near graduation", whale: "Big swap", liquidity: "Liquidity", callout: "Callout", pool: "New pool" };

export type SignalFilter = "all" | "volume" | "bonding" | "whale" | "callout";
export const SIGNAL_FILTERS: { id: SignalFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "volume", label: "Volume" },
  { id: "bonding", label: "Graduating" },
  { id: "whale", label: "Money in" },
  { id: "callout", label: "Calls" },
];

const coinOf = (token: Token): Signal["coin"] => ({ id: token.id, address: token.address, chain: token.chain, symbol: token.symbol, image: token.image, pair: token.pair, price: token.price, marketCap: token.marketCap, liquidity: token.liquidity });

/** How many times its own 24h pace a coin traded in the last hour, or 5 minutes. */
export function volumePace(token: Pick<Token, "volumes" | "volume">, window: "m5" | "h1"): number {
  const day = token.volumes?.h24 ?? token.volume;
  const now = token.volumes?.[window] ?? 0;
  if (!(day > 0) || !(now > 0)) return 0;
  return now / (day / (window === "h1" ? 24 : 288));
}

const times = (n: number) => (n >= 10 ? `${Math.round(n)}x` : `${n.toFixed(1)}x`);

export function coinSignals(tokens: Token[], bonding: (token: Token) => number | null, now: number): Signal[] {
  const out: Signal[] = [];
  for (const token of tokens) {
    const five = volumePace(token, "m5");
    const vol5 = token.volumes?.m5 ?? 0;
    if (five >= 4 && vol5 >= 5_000) {
      const up = token.change.m5 >= 0;
      out.push({ id: `volume:${token.id}`, kind: "volume", at: now, tone: up ? "up" : "down", text: `${times(five)} its usual volume in 5 min, price ${up ? "up" : "down"} ${Math.abs(token.change.m5).toFixed(1)}%`, coin: coinOf(token) });
    }
    const progress = bonding(token);
    if (progress != null && progress >= 60 && progress < 100) {
      out.push({ id: `bonding:${token.id}`, kind: "bonding", at: now, tone: "up", text: `About ${Math.round(progress)}% of the way to PumpSwap`, coin: coinOf(token), progress });
    }
  }
  return out;
}

/** Signals keep the time they were first seen; ones that stopped being true drop off after 30 min. */
export function mergeSignals(old: Signal[], fresh: Signal[], now: number, cap = 80): Signal[] {
  const first = new Map(old.map((row) => [row.id, row.at]));
  const ids = new Set(fresh.map((row) => row.id));
  return [...fresh.map((row) => ({ ...row, at: Math.min(row.at, first.get(row.id) ?? row.at) })), ...old.filter((row) => !ids.has(row.id) && now - row.at < 30 * 60_000)]
    .sort((a, b) => b.at - a.at)
    .slice(0, cap);
}

export function passesSignal(row: Signal, filter: SignalFilter) {
  if (filter === "all") return true;
  if (filter === "whale") return row.kind === "whale" || row.kind === "liquidity";
  return row.kind === filter;
}
