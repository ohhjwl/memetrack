/**
 * Wallet history, server side: walk a wallet's whole transaction history on chain, keep the swaps
 * in `wallet_swaps`, and hand them back as dollar fills. Reading is done a slice at a time (each
 * call stops after a few seconds) so a big wallet is read over several calls and public RPCs are
 * not flooded. A lease on the scan row keeps two requests from reading the same wallet at once.
 */
import { getSql } from "@/lib/db";
import { rpc } from "@/lib/payments/solana.server";
import { TX_READ } from "@/lib/solana-rpc-core";
import { upstreamFetch } from "@/lib/upstream";
import { parseSwap, type ParsedTx, type RawSwap } from "./wallet-tracker-core";
import { coinMeta, signatures, solUsd } from "./wallet-tracker.server";
import {
  HISTORY_FILL_CAP,
  HISTORY_TX_CAP,
  historyFills,
  utcDay,
  type HistoryFill,
  type HistoryStatus,
  type StoredSwap,
} from "./wallet-history-core";

/** Signatures read per page while walking back. Progress is saved per page, and full history allows about 3 reads a second. */
const PAGE = 24;
/** Time one scan step may spend. */
const BUDGET_MS = 8_000;
/** A finished wallet is checked for new swaps at most this often. */
const CATCH_UP_MS = 45_000;
/** Full history answers in about 4 seconds, so several reads wait at once (upstreamFetch paces them). */
const CONCURRENCY = 12;

type ScanRow = {
  address: string;
  newest_sig: string;
  oldest_sig: string;
  done: boolean;
  capped: boolean;
  tx_seen: number;
  swaps: number;
  lease_until: Date | string | null;
  updated_at: Date | string;
};

type Sig = { signature: string; blockTime?: number | null; err?: unknown };

const time = (value: Date | string | null | undefined) => (value ? new Date(value).getTime() : 0);

function status(row: ScanRow | undefined, address: string, extra: Partial<HistoryStatus> = {}): HistoryStatus {
  return {
    address,
    done: Boolean(row?.done),
    capped: Boolean(row?.capped),
    txSeen: Number(row?.tx_seen) || 0,
    swaps: Number(row?.swaps) || 0,
    added: 0,
    busy: false,
    error: "",
    updatedAt: time(row?.updated_at),
    ...extra,
  };
}

export async function scanRow(address: string) {
  const sql = await getSql();
  const rows = await sql<ScanRow>`select * from wallet_history_scans where address = ${address}`;
  return rows[0];
}

export async function historyStatus(address: string) {
  return status(await scanRow(address), address);
}

/** Read a slice of transactions. Throws if the RPC failed on any of them, so the cursor is not moved past it. */
async function readSwaps(address: string, sigs: Sig[]) {
  const out: RawSwap[] = [];
  let failed = 0;
  let next = 0;
  const worker = async () => {
    while (next < sigs.length) {
      const row = sigs[next++];
      if (!row?.signature || row.err) continue;
      let tx: ParsedTx | null = null;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          tx = await rpc<ParsedTx | null>("getTransaction", [
            row.signature,
            TX_READ,
          ]);
          break;
        } catch {
          if (attempt === 1) failed += 1;
        }
      }
      // A null transaction is one the RPC has pruned or not indexed; nothing to read there.
      const swap = tx ? parseSwap(tx, address, row.signature) : null;
      if (swap) out.push(swap);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, sigs.length) }, worker));
  if (failed) throw new Error("Solana RPC is busy");
  return out;
}

async function saveSwaps(address: string, swaps: RawSwap[]) {
  if (!swaps.length) return 0;
  const meta = await coinMeta(swaps.map((swap) => swap.mint)).catch(() => new Map());
  const sql = await getSql();
  let added = 0;
  for (const swap of swaps) {
    const rows = await sql<{ signature: string }>`
      insert into wallet_swaps (address, signature, time_ms, side, mint, qty, sol, stable, symbol)
      values (${address}, ${swap.id}, ${swap.time}, ${swap.side}, ${swap.mint}, ${swap.qty}, ${swap.sol}, ${swap.stable},
              ${meta.get(swap.mint)?.symbol ?? ""})
      on conflict do nothing
      returning signature
    `;
    added += rows.length;
  }
  return added;
}

/**
 * One scan step: first any transactions newer than the last read (oldest first), then keep walking
 * back through history until the time budget runs out.
 */
export async function scanStep(address: string, opts: { force?: boolean } = {}): Promise<HistoryStatus> {
  const sql = await getSql();
  await sql`insert into wallet_history_scans (address) values (${address}) on conflict do nothing`;
  const current = await scanRow(address);
  if (current?.done && current.newest_sig && !opts.force && Date.now() - time(current.updated_at) < CATCH_UP_MS) {
    return status(current, address);
  }
  const leased = await sql<ScanRow>`
    update wallet_history_scans set lease_until = now() + interval '30 seconds'
    where address = ${address} and (lease_until is null or lease_until < now())
    returning *
  `;
  const row = leased[0];
  if (!row) return status(current, address, { busy: true });

  const deadline = Date.now() + BUDGET_MS;
  const state = {
    newest: row.newest_sig,
    oldest: row.oldest_sig,
    done: row.done && Boolean(row.newest_sig),
    capped: row.capped,
    txSeen: Number(row.tx_seen) || 0,
    swaps: Number(row.swaps) || 0,
  };
  let added = 0;
  let error = "";
  const save = async () => {
    await sql`
      update wallet_history_scans set
        newest_sig = ${state.newest}, oldest_sig = ${state.oldest}, done = ${state.done}, capped = ${state.capped},
        tx_seen = ${state.txSeen}, swaps = ${state.swaps}, updated_at = now(),
        lease_until = now() + interval '30 seconds'
      where address = ${address}
    `;
  };

  try {
    // 1. Catch up: everything after the newest signature read, oldest first.
    if (state.newest) {
      const fresh: Sig[] = [];
      let before: string | undefined;
      for (let page = 0; page < 3; page += 1) {
        const rows = await signatures(address, { limit: 1000, until: state.newest, before });
        fresh.push(...rows);
        if (rows.length < 1000) break;
        before = rows[rows.length - 1]?.signature;
      }
      fresh.reverse();
      for (let at = 0; at < fresh.length && Date.now() < deadline; at += PAGE) {
        const slice = fresh.slice(at, at + PAGE);
        const got = await readSwaps(address, slice);
        const n = await saveSwaps(address, got);
        added += n;
        state.swaps += n;
        state.txSeen += slice.length;
        state.newest = slice[slice.length - 1].signature;
        await save();
      }
    }

    // 2. Walk back through older history.
    while (!state.done && Date.now() < deadline) {
      const page = await signatures(address, { limit: PAGE, before: state.oldest || undefined });
      if (!state.newest && page[0]) state.newest = page[0].signature;
      if (page.length) {
        const got = await readSwaps(address, page);
        const n = await saveSwaps(address, got);
        added += n;
        state.swaps += n;
        state.txSeen += page.length;
        state.oldest = page[page.length - 1].signature;
      }
      if (page.length < PAGE) state.done = true;
      else if (state.txSeen >= HISTORY_TX_CAP) {
        state.done = true;
        state.capped = true;
      }
      await save();
    }
  } catch (err) {
    error = err instanceof Error ? err.message : "Solana RPC is busy";
  } finally {
    await sql`update wallet_history_scans set lease_until = null, updated_at = now() where address = ${address}`;
  }
  return status(await scanRow(address), address, { added, error });
}

/** Forget a wallet's history so it is read again from scratch. */
export async function resetHistory(address: string) {
  const sql = await getSql();
  await sql`delete from wallet_swaps where address = ${address}`;
  await sql`delete from wallet_history_scans where address = ${address}`;
}

// ------------------------------------------------------------ SOL price by day

const memo = new Map<string, number>();

type KrakenBody = { error?: string[]; result?: Record<string, unknown> };

/** Daily SOL/USD for the last ~720 days from Kraken (day average price). */
async function fromKraken() {
  const out = new Map<string, number>();
  const res = await upstreamFetch("https://api.kraken.com/0/public/OHLC?pair=SOLUSD&interval=1440");
  if (!res.ok) return out;
  const body = (await res.json()) as KrakenBody;
  for (const [key, rows] of Object.entries(body.result ?? {})) {
    if (key === "last" || !Array.isArray(rows)) continue;
    for (const row of rows as unknown[][]) {
      const day = utcDay(Number(row[0]) * 1000);
      const vwap = Number(row[5]);
      const close = Number(row[4]);
      const usd = vwap > 0 ? vwap : close;
      if (usd > 0) out.set(day, usd);
    }
  }
  return out;
}

/** Daily SOL/USD from Coinbase, 300 days a request, for days older than Kraken keeps. */
async function fromCoinbase(from: number, to: number) {
  const out = new Map<string, number>();
  for (let start = from; start < to; start += 300 * 86_400_000) {
    const end = Math.min(to, start + 299 * 86_400_000);
    const url = `https://api.exchange.coinbase.com/products/SOL-USD/candles?granularity=86400&start=${new Date(start).toISOString()}&end=${new Date(end).toISOString()}`;
    const res = await upstreamFetch(url, { headers: { "user-agent": "memetrack" } }).catch(() => null);
    if (!res?.ok) continue;
    const rows = (await res.json().catch(() => [])) as number[][];
    for (const row of Array.isArray(rows) ? rows : []) {
      // [time, low, high, open, close, volume]
      const usd = (Number(row[1]) + Number(row[2]) + Number(row[4])) / 3;
      if (usd > 0) out.set(utcDay(Number(row[0]) * 1000), usd);
    }
  }
  return out;
}

/** SOL price for each UTC day asked for. Past days are kept in `sol_daily_prices`; today is not stored. */
export async function solDaily(days: string[]) {
  const today = utcDay(Date.now());
  const want = [...new Set(days)].filter((day) => day < today);
  const out = new Map<string, number>();
  const missing = want.filter((day) => {
    const hit = memo.get(day);
    if (hit) out.set(day, hit);
    return !hit;
  });
  if (!missing.length) return out;
  const sql = await getSql();
  const stored = await sql<{ day: string; usd: number }>`select day, usd from sol_daily_prices where day = any(${missing})`;
  for (const row of stored) {
    out.set(row.day, Number(row.usd));
    memo.set(row.day, Number(row.usd));
  }
  let gaps = missing.filter((day) => !out.has(day));
  if (!gaps.length) return out;

  const fetched = new Map<string, number>();
  const kraken = await fromKraken().catch(() => new Map<string, number>());
  for (const [day, usd] of kraken) fetched.set(day, usd);
  gaps = gaps.filter((day) => !fetched.has(day));
  if (gaps.length) {
    const sorted = [...gaps].sort();
    const from = Date.parse(`${sorted[0]}T00:00:00Z`);
    const to = Date.parse(`${sorted[sorted.length - 1]}T00:00:00Z`) + 86_400_000;
    const coinbase = await fromCoinbase(from, to).catch(() => new Map<string, number>());
    for (const [day, usd] of coinbase) fetched.set(day, usd);
  }
  for (const [day, usd] of fetched) {
    if (day >= today) continue;
    memo.set(day, usd);
    if (want.includes(day)) out.set(day, usd);
  }
  // Store everything fetched (cheap, and the next wallet probably needs nearby days).
  for (const [day, usd] of fetched) {
    if (day >= today) continue;
    await sql`insert into sol_daily_prices (day, usd) values (${day}, ${usd}) on conflict (day) do nothing`;
  }
  return out;
}

type SwapRow = { signature: string; time_ms: number | string; side: string; mint: string; qty: number; sol: number; stable: number; symbol: string };

/** The wallet's stored swaps as dollar fills, newest first. */
export async function historyFillsFor(address: string): Promise<HistoryFill[]> {
  const sql = await getSql();
  const rows = await sql<SwapRow>`
    select signature, time_ms, side, mint, qty, sol, stable, symbol from wallet_swaps
    where address = ${address} order by time_ms desc limit ${HISTORY_FILL_CAP}
  `;
  const swaps: StoredSwap[] = rows.map((row) => ({
    signature: row.signature,
    time: Number(row.time_ms),
    side: row.side === "sell" ? "sell" : "buy",
    mint: row.mint,
    qty: Number(row.qty),
    sol: Number(row.sol),
    stable: Number(row.stable),
    symbol: row.symbol,
  }));
  const [prices, now] = await Promise.all([
    solDaily(swaps.filter((swap) => swap.sol > 0).map((swap) => utcDay(swap.time))).catch(() => new Map<string, number>()),
    solUsd().catch(() => 0),
  ]);
  if (now > 0) prices.set(utcDay(Date.now()), now);
  return historyFills(address, swaps, prices, now);
}
