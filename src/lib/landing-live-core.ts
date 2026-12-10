import type { Token } from "@/lib/market";

/** Live rows for the landing page preview (real trending coins). Pure + tests. */

export type PreviewRow = { sym: string; name: string; ch: number; pts: number[]; coin: string };

export function compactUsd(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "";
  if (n >= 1e9) return `$${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e8) return `$${Math.round(n / 1e6)}M`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `$${Math.round(n / 1e3)}K`;
  return `$${Math.round(n)}`;
}

/** Price path from the 24h / 6h / 1h / 5m changes, oldest first, ending at the price now. */
export function pathFromChanges(price: number, change: Token["change"]): number[] {
  const at = (pct: number) => {
    const back = price / (1 + (Number.isFinite(pct) ? pct : 0) / 100);
    return Number.isFinite(back) && back > 0 ? back : price;
  };
  return [at(change.h24), at(change.h6), at(change.h1), at(change.m5), price];
}

const PLAIN = /^[\p{L}\p{N} .,'&$!?+-]{1,40}$/u;

/**
 * Up to `max` coins worth showing a first-time visitor: priced, $50k+ liquidity,
 * $100k+ market cap, a sane 24h move, and a plain name (no links or odd symbols).
 */
export function toPreviewRows(tokens: Token[], max = 5): PreviewRow[] {
  const out: PreviewRow[] = [];
  const seen = new Set<string>();
  for (const t of tokens) {
    if (out.length >= max) break;
    const sym = (t.symbol ?? "").trim().toUpperCase().slice(0, 12);
    if (!sym || seen.has(sym) || !PLAIN.test(t.symbol) || !PLAIN.test(t.name ?? "")) continue;
    if (!(t.price > 0) || !(t.liquidity >= 50_000) || !(t.marketCap >= 100_000)) continue;
    const ch = Number(t.change?.h24);
    if (!Number.isFinite(ch) || ch < -95 || ch > 5000) continue;
    seen.add(sym);
    const mc = compactUsd(t.marketCap);
    out.push({
      sym,
      name: `${t.name.trim().slice(0, 24)}${mc ? ` · ${mc}` : ""}`,
      ch: Math.round(ch * 10) / 10,
      pts: pathFromChanges(t.price, t.change),
      coin: `${t.chain}:${t.address}`,
    });
  }
  return out;
}
