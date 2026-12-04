/**
 * Real wallet swaps made from MemeTrack, kept on this device so the chart can draw where you
 * bought. The price is the DexScreener price when the swap was sent, so the entry is close to,
 * not exactly, the on-chain fill. Swaps made outside MemeTrack are not known here.
 */
export type LiveFill = {
  id: string;
  time: number;
  wallet: string;
  tokenId: string;
  symbol: string;
  side: "buy" | "sell";
  price: number;
  usd: number;
  signature: string;
  /** MemeTrack platform fee on this swap, in dollars (0 when Jupiter didn't take one). */
  platformFeeUsd?: number;
  /** Solana network + priority fee the wallet paid, in dollars, when the confirmed tx was read. */
  networkFeeUsd?: number;
};

const KEY = "mt-live-fills";
const MAX = 400;
const EVENT = "mt-live-fills";

export function readLiveFills(): LiveFill[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const rows = JSON.parse(localStorage.getItem(KEY) || "[]") as unknown;
    if (!Array.isArray(rows)) return [];
    return rows.filter(
      (row): row is LiveFill =>
        Boolean(row) &&
        typeof row.tokenId === "string" &&
        typeof row.wallet === "string" &&
        (row.side === "buy" || row.side === "sell") &&
        Number(row.price) > 0 &&
        Number(row.usd) > 0 &&
        Number(row.time) > 0,
    );
  } catch {
    return [];
  }
}

export function recordLiveFill(fill: Omit<LiveFill, "id">) {
  if (typeof localStorage === "undefined") return;
  if (!(fill.price > 0) || !(fill.usd > 0)) return;
  const row: LiveFill = { ...fill, id: `${fill.time}-${fill.signature.slice(0, 8)}` };
  try {
    const next = [row, ...readLiveFills()].slice(0, MAX);
    localStorage.setItem(KEY, JSON.stringify(next));
    window.dispatchEvent(new Event(EVENT));
  } catch {
    /* storage is optional */
  }
}

export function onLiveFills(listener: () => void) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(EVENT, listener);
  const storage = (event: StorageEvent) => {
    if (event.key === KEY) listener();
  };
  window.addEventListener("storage", storage);
  return () => {
    window.removeEventListener(EVENT, listener);
    window.removeEventListener("storage", storage);
  };
}

/**
 * Average entry of what is still held, walking the fills oldest first. Sells take cost off at
 * the running average, and a sell that empties the position starts the next buy fresh.
 */
export function averageEntry(fills: Pick<LiveFill, "time" | "side" | "price" | "usd">[]) {
  let qty = 0;
  let cost = 0;
  for (const fill of [...fills].sort((a, b) => a.time - b.time)) {
    const units = fill.usd / fill.price;
    if (fill.side === "buy") {
      qty += units;
      cost += fill.usd;
      continue;
    }
    if (qty <= 0) continue;
    const out = Math.min(units, qty);
    if (out >= qty * 0.995) {
      qty = 0;
      cost = 0;
      continue;
    }
    cost -= (cost / qty) * out;
    qty -= out;
  }
  return qty > 0 && cost > 0 ? { entry: cost / qty, qty, cost } : null;
}
