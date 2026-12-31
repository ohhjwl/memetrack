/**
 * Live trades read straight from Solana (Pro Mode), pure rules (tested). A log subscription on
 * the coin delivers each transaction about a second after it lands. pump.fun and PumpSwap write
 * the whole trade into the log, so those need no second request; other pools' transactions are
 * read one by one with `swapRow`.
 */
import { encodeBase58 } from "./solana-rpc-core.ts";
import { parseSwap, swapUsd, type ParsedTx } from "./wallet-tracker-core.ts";
import type { TapeRow } from "./pro-tape-core.ts";

export type LiveCoin = { address: string; pair: string; price: number; solUsd: number };

const PUMP_TRADE = "bddb7fd34ee661ee";
const AMM_BUY = "67f4521f2cf57777";
const AMM_SELL = "3e2f370aa503dc2a";
const LOG = "Program data: ";
/** Coins on both venues have 6 decimals; SOL has 9. */
const COIN = 1e6;
const SOL = 1e9;

export const isPumpVenue = (dex: string) => dex === "pumpfun" || dex === "pumpswap";
/** What to listen to: the coin itself on pump.fun venues, else its main pool. */
export const watchedAddress = (coin: { dex: string; address: string; pair: string }) => (isPumpVenue(coin.dex) ? coin.address : coin.pair);

function bytesOf(line: string): Uint8Array | null {
  try {
    return Uint8Array.from(atob(line.slice(LOG.length).trim()), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

/** Trades of one coin in a transaction's log lines. `unsure` means one is there but its price makes no sense. */
export function tradesFromLogs(logs: readonly string[], signature: string, coin: LiveCoin): { rows: TapeRow[]; unsure: boolean } {
  const rows: TapeRow[] = [];
  let unsure = false;
  for (const line of logs) {
    if (!line.startsWith(LOG)) continue;
    const b = bytesOf(line);
    if (!b || b.length < 97) continue;
    const kind = [...b.subarray(0, 8)].map((n) => n.toString(16).padStart(2, "0")).join("");
    const view = new DataView(b.buffer);
    const u64 = (at: number) => Number(view.getBigUint64(at, true));
    const key = (at: number) => encodeBase58(b.subarray(at, at + 32));
    let trade: { side: TapeRow["side"]; amount: number; sol: number; wallet: string; at: number } | null = null;
    if (kind === PUMP_TRADE) {
      if (key(8) === coin.address) trade = { side: b[56] ? "buy" : "sell", sol: u64(40) / SOL, amount: u64(48) / COIN, wallet: key(57), at: u64(89) * 1000 };
    } else if ((kind === AMM_BUY || kind === AMM_SELL) && b.length >= 184) {
      if (key(120) === coin.pair) trade = { side: kind === AMM_BUY ? "buy" : "sell", amount: u64(16) / COIN, sol: u64(64) / SOL, wallet: key(152), at: u64(8) * 1000 };
    }
    if (!trade || !(trade.amount > 0) || !(trade.sol > 0) || !(coin.solUsd > 0)) continue;
    const usd = trade.sol * coin.solUsd;
    const price = usd / trade.amount;
    // A pool priced in something other than SOL, or the other way round, would read wildly wrong.
    if (!(coin.price > 0) || price > coin.price * 20 || price < coin.price / 20) {
      unsure = true;
      continue;
    }
    rows.push({ id: `live:${signature}:${rows.length}`, tx: signature, at: trade.at, side: trade.side, usd, price, amount: trade.amount, wallet: trade.wallet });
  }
  return { rows, unsure };
}

/** The same row from a whole transaction, for pools that don't log their trades in a known shape. */
export function swapRow(tx: ParsedTx | null | undefined, signature: string, coin: LiveCoin): TapeRow | null {
  const first = tx?.transaction?.message?.accountKeys?.[0];
  const wallet = typeof first === "string" ? first : first?.pubkey;
  if (!wallet) return null;
  const swap = parseSwap(tx, wallet, signature);
  if (!swap || swap.mint !== coin.address || !(swap.qty > 0)) return null;
  const usd = swapUsd(swap, coin.solUsd, coin.price);
  if (!(usd > 0)) return null;
  return { id: `live:${signature}:0`, tx: signature, at: swap.time, side: swap.side, usd, price: usd / swap.qty, amount: swap.qty, wallet };
}

/** One message off the log socket: the signature and its log lines, or null for anything else. */
export function readLogMessage(text: string): { signature: string; logs: string[] } | null {
  try {
    const value = (JSON.parse(text) as { params?: { result?: { value?: { signature?: unknown; err?: unknown; logs?: unknown } } } }).params?.result?.value;
    if (!value || value.err || typeof value.signature !== "string" || !Array.isArray(value.logs)) return null;
    return { signature: value.signature, logs: value.logs.filter((line): line is string => typeof line === "string") };
  } catch {
    return null;
  }
}
