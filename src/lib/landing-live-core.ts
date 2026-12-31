import type { Token } from "@/lib/market";
import { CHAIN_LABEL, COIN_PAGE_CHAINS, coinPagePath, compact, priceText } from "./coin-page-core.ts";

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

export type MarketRow = {
  sym: string;
  name: string;
  chain: string;
  /** The public coin page, or the desk for chains that don't have one. */
  href: string;
  price: string;
  h1: number;
  h24: number;
  marketCap: string;
  liquidity: string;
  volume: string;
  /** Buys as a share of the last 24 hours' trades, 0..1. */
  buyShare: number | null;
};

/** Totals cover the whole trending list; the rows are the first few that pass the same checks as the preview. */
export type LandingMarket = { coins: number; up: number; volume: string; trades: string; rows: MarketRow[] };

/** Rows on the homepage sheet: three columns of twelve. */
export const SHEET_ROWS = 36;

export function toLandingMarket(tokens: Token[], max = SHEET_ROWS): LandingMarket | null {
  const byId = new Map(tokens.map((token) => [`${token.chain}:${token.address}`, token]));
  const rows = toPreviewRows(tokens, max).flatMap((pick): MarketRow[] => {
    const token = byId.get(pick.coin);
    if (!token) return [];
    const trades = token.buys24 + token.sells24;
    const publicPage = (COIN_PAGE_CHAINS as readonly string[]).includes(token.chain);
    return [
      {
        sym: pick.sym,
        name: token.name.trim().slice(0, 24),
        chain: CHAIN_LABEL[token.chain] ?? token.chain.slice(0, 1).toUpperCase() + token.chain.slice(1),
        href: publicPage ? coinPagePath(token.chain, token.address) : `/app?coin=${encodeURIComponent(pick.coin)}`,
        price: priceText(token.price),
        h1: Number.isFinite(token.change.h1) ? token.change.h1 : 0,
        h24: pick.ch,
        marketCap: compact(token.marketCap),
        liquidity: compact(token.liquidity),
        volume: compact(token.volume),
        buyShare: trades > 0 ? token.buys24 / trades : null,
      },
    ];
  });
  if (rows.length < 3) return null;
  const sum = (of: (token: Token) => number) => tokens.reduce((total, token) => total + (of(token) || 0), 0);
  return {
    coins: tokens.length,
    up: tokens.filter((token) => token.change.h24 > 0).length,
    volume: compact(sum((token) => token.volume)),
    trades: sum((token) => token.buys24 + token.sells24).toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 }),
    rows,
  };
}
