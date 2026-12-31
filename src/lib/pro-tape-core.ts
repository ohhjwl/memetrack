/**
 * The live tape of one coin (Pro Mode), pure rules (tested): GeckoTerminal's latest pool swaps,
 * who made them, quick filters, and buy minus sell volume per candle.
 */

export type TapeRow = {
  id: string;
  tx: string;
  at: number;
  side: "buy" | "sell";
  usd: number;
  price: number;
  amount: number;
  wallet: string;
};

export type TapeTag = "you" | "dev" | "insider" | "sniper" | "whale";
export const TAPE_TAGS: Record<TapeTag, string> = { you: "You", dev: "Dev", insider: "Insider", sniper: "Sniper", whale: "Whale" };
export type TapeFilter = "all" | "buys" | "sells" | TapeTag;
export const TAPE_FILTERS: { id: TapeFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "buys", label: "Buys" },
  { id: "sells", label: "Sells" },
  { id: "whale", label: "Whales" },
  { id: "dev", label: "Dev" },
  { id: "sniper", label: "Snipers" },
  { id: "insider", label: "Insiders" },
  { id: "you", label: "Yours" },
];

type Raw = {
  id?: string;
  attributes?: Record<string, unknown>;
};

const num = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};
const same = (a: unknown, b: string) => typeof a === "string" && (a === b || (b.startsWith("0x") && a.toLowerCase() === b.toLowerCase()));

/** Newest first. `address` is the coin, so a pool quoted the other way round still reads right. */
export function parseTape(body: unknown, address: string): TapeRow[] {
  const data = (body as { data?: Raw[] } | null)?.data;
  if (!Array.isArray(data)) return [];
  const rows: TapeRow[] = [];
  for (const item of data) {
    const a = item?.attributes;
    if (!a) continue;
    const at = Date.parse(String(a.block_timestamp ?? ""));
    const usd = num(a.volume_in_usd);
    const tx = String(a.tx_hash ?? "");
    if (!Number.isFinite(at) || !(usd > 0) || !/^[A-Za-z0-9]{20,100}$/.test(tx)) continue;
    let side: TapeRow["side"] = a.kind === "sell" ? "sell" : "buy";
    if (same(a.to_token_address, address)) side = "buy";
    else if (same(a.from_token_address, address)) side = "sell";
    const amount = num(side === "buy" ? a.to_token_amount : a.from_token_amount);
    const price = num(side === "buy" ? a.price_to_in_usd : a.price_from_in_usd);
    rows.push({ id: String(item.id ?? `${tx}:${rows.length}`), tx, at, side, usd, price: price > 0 ? price : amount > 0 ? usd / amount : 0, amount, wallet: String(a.tx_from_address ?? "") });
  }
  return rows.sort((a, b) => b.at - a.at);
}

/** New rows on top of the ones already on screen. */
export function mergeTape(old: TapeRow[], fresh: TapeRow[], cap = 400): TapeRow[] {
  const seen = new Set(fresh.map((row) => row.id));
  return [...fresh, ...old.filter((row) => !seen.has(row.id))].sort((a, b) => b.at - a.at).slice(0, cap);
}

export type TapeWho = { dev: string | null; insiders: ReadonlySet<string>; snipers: ReadonlySet<string>; mine: ReadonlySet<string> };

/** A single swap is a whale's when it's $5k+, or $1k+ and 2%+ of the pool. */
export function isWhale(usd: number, liquidity: number) {
  return usd >= 5_000 || (usd >= 1_000 && liquidity > 0 && usd / liquidity >= 0.02);
}

export function tapeTags(row: Pick<TapeRow, "wallet" | "usd">, who: TapeWho, liquidity: number): TapeTag[] {
  const tags: TapeTag[] = [];
  if (who.mine.has(row.wallet)) tags.push("you");
  if (who.dev && row.wallet === who.dev) tags.push("dev");
  else if (who.insiders.has(row.wallet)) tags.push("insider");
  if (who.snipers.has(row.wallet)) tags.push("sniper");
  if (isWhale(row.usd, liquidity)) tags.push("whale");
  return tags;
}

export function passesTape(row: TapeRow, tags: TapeTag[], filter: TapeFilter, minUsd: number) {
  if (row.usd < minUsd) return false;
  if (filter === "all") return true;
  if (filter === "buys") return row.side === "buy";
  if (filter === "sells") return row.side === "sell";
  return tags.includes(filter);
}

export type DeltaBar = { time: number; delta: number };

/** Buy dollars minus sell dollars per candle. `bucketOf` turns seconds into the candle's start. */
export function volumeDelta(rows: TapeRow[], bucketOf: (seconds: number) => number): DeltaBar[] {
  const map = new Map<number, number>();
  for (const row of rows) {
    const time = bucketOf(Math.floor(row.at / 1000));
    map.set(time, (map.get(time) ?? 0) + (row.side === "buy" ? row.usd : -row.usd));
  }
  return [...map].sort((a, b) => a[0] - b[0]).map(([time, delta]) => ({ time, delta }));
}

export function tapeTotals(rows: TapeRow[]) {
  let buy = 0;
  let sell = 0;
  for (const row of rows) {
    if (row.side === "buy") buy += row.usd;
    else sell += row.usd;
  }
  return { buy, sell, net: buy - sell, share: buy + sell > 0 ? buy / (buy + sell) : 0.5 };
}
