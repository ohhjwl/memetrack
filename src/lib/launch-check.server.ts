/**
 * Launch forensics, server side. Reads a coin's first trades from the chain, finds bundle and sniper
 * wallets, and looks up how the deployer's earlier coins ended. Results are shared by every visitor:
 * the launch scan never changes once done, so it is stored for good in `safety_checks`; deployer
 * history is refreshed every few hours.
 */
import { upstreamFetch } from "@/lib/upstream";
import { PublicKey } from "@solana/web3.js";
import { getSql } from "@/lib/db";
import { rpc } from "@/lib/payments/solana.server";
import { TX_READ } from "@/lib/solana-rpc-core";
import { cacheSet } from "@/lib/bounded-cache";
import {
  MAX_EARLY_TXS,
  SCAN_VERSION,
  SNIPE_SLOTS,
  devHistory,
  pastMints,
  scanLaunch,
  type DevHistory,
  type EarlyTx,
  type LaunchCheck,
  type LaunchScan,
  type PastCoin,
} from "./launch-check-core";

/** Signature pages (1,000 each) walked back looking for the first trade. Busy coins stop here. */
const MAX_PAGES = 6;
const PAST_COINS = 20;
const DEV_FRESH_MS = 6 * 3_600_000;
const BUSY_FRESH_MS = 6 * 3_600_000;
const NONE_FRESH_MS = 10 * 60_000;

type Sig = { signature: string; slot: number; err?: unknown };
type Row = { data: unknown; checked_at: string | Date };

const memory = new Map<string, { at: number; value: unknown }>();
const pending = new Map<string, Promise<LaunchCheck>>();
let running = 0;
const MAX_RUNNING = 3;

export function isWallet(owner: string) {
  try {
    return PublicKey.isOnCurve(new PublicKey(owner).toBytes());
  } catch {
    return false;
  }
}

export async function readRow<T>(key: string, freshMs: number): Promise<T | null> {
  const hit = memory.get(key);
  if (hit && Date.now() - hit.at < freshMs) return hit.value as T;
  try {
    const sql = await getSql();
    const rows = await sql<Row>`select data, checked_at from safety_checks where key = ${key}`;
    const row = rows[0];
    if (!row) return null;
    const at = new Date(row.checked_at).getTime();
    if (Date.now() - at >= freshMs) return null;
    cacheSet(memory, key, { at, value: row.data }, 2000);
    return row.data as T;
  } catch {
    return null;
  }
}

export async function writeRow(key: string, value: unknown) {
  cacheSet(memory, key, { at: Date.now(), value }, 2000);
  try {
    const sql = await getSql();
    await sql`insert into safety_checks (key, data, checked_at) values (${key}, ${JSON.stringify(value)}::jsonb, now())
      on conflict (key) do update set data = excluded.data, checked_at = now()`;
  } catch {
    /* the memory copy still spares the RPC for a while */
  }
}

/** Walks the mint's signatures back to its first one. Returns the oldest page or null when too busy. */
async function oldestSigs(mint: string): Promise<{ sigs: Sig[]; complete: boolean }> {
  let before: string | undefined;
  let last: Sig[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const config: Record<string, unknown> = { limit: 1000, commitment: "confirmed" };
    if (before) config.before = before;
    const rows = await rpc<Sig[]>("getSignaturesForAddress", [mint, config]);
    const list = Array.isArray(rows) ? rows : [];
    if (list.length === 0) return { sigs: last, complete: last.length > 0 };
    // Keep the previous page too: the opening slots can straddle a page edge.
    last = page === 0 ? list : [...last.slice(-200), ...list];
    if (list.length < 1000) return { sigs: last, complete: true };
    before = list[list.length - 1].signature;
  }
  return { sigs: [], complete: false };
}

async function fetchTxs(sigs: Sig[], onMiss: () => void): Promise<EarlyTx[]> {
  const out: EarlyTx[] = [];
  let next = 0;
  const worker = async () => {
    while (next < sigs.length) {
      const row = sigs[next++];
      const read = () => rpc<Omit<EarlyTx, "slot"> | null>("getTransaction", [row.signature, TX_READ]);
      try {
        const tx = await read().catch(async () => {
          await new Promise((resolve) => setTimeout(resolve, 1_500));
          return read();
        });
        if (tx) out.push({ ...tx, slot: row.slot });
      } catch {
        onMiss(); // the scan still counts, but is read again later
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(8, sigs.length) }, worker));
  return out;
}

async function supplyOf(mint: string) {
  const result = await rpc<{ value?: { uiAmount?: number | null; uiAmountString?: string } }>("getTokenSupply", [mint]);
  const n = result?.value?.uiAmount ?? Number(result?.value?.uiAmountString);
  return Number.isFinite(n) ? Number(n) : 0;
}

async function scan(mint: string, deployer: string | null): Promise<LaunchScan> {
  let missed = false;
  const result = await readLaunch(mint, deployer, () => {
    missed = true;
  });
  return { ...result, v: SCAN_VERSION, ...(missed ? { partial: true } : {}) };
}

async function readLaunch(mint: string, deployer: string | null, onMiss: () => void): Promise<LaunchScan> {
  const { sigs, complete } = await oldestSigs(mint);
  if (!complete) return scanLaunch({ mint, txs: [], supply: 0, isWallet, deployer, complete: false });
  // Oldest first, successful only, up to the sniping window after the first slot that has trades.
  // The RPC lists newest first; reversed then stably sorted keeps the order inside a slot.
  const ordered = sigs
    .filter((sig) => !sig.err)
    .reverse()
    .sort((a, b) => a.slot - b.slot);
  const early: Sig[] = [];
  for (const sig of ordered) {
    if (early.length >= MAX_EARLY_TXS) break;
    early.push(sig);
  }
  const [txs, supply] = await Promise.all([fetchTxs(early, onMiss), supplyOf(mint)]);
  const result = scanLaunch({ mint, txs, supply, isWallet, deployer, complete: true });
  // If trading opened late (a pool added hours after the mint), read the window around the open.
  if (result.openSlot == null && ordered.length > early.length) {
    const later = await fetchTxs(ordered.slice(early.length, early.length + MAX_EARLY_TXS), onMiss);
    return scanLaunch({ mint, txs: [...txs, ...later], supply, isWallet, deployer, complete: true });
  }
  if (result.openSlot != null) {
    const end = result.openSlot + SNIPE_SLOTS;
    const missing = ordered.filter((sig) => sig.slot <= end && !early.includes(sig)).slice(0, MAX_EARLY_TXS);
    if (missing.length > 0) {
      const more = await fetchTxs(missing, onMiss);
      return scanLaunch({ mint, txs: [...txs, ...more], supply, isWallet, deployer, complete: true });
    }
  }
  return result;
}

type RugLite = { creator?: string | null; creatorTokens?: unknown; rugged?: boolean };

async function rugReport(mint: string): Promise<RugLite | null> {
  try {
    const res = await upstreamFetch(`https://api.rugcheck.xyz/v1/tokens/${mint}/report`, { headers: { accept: "application/json" } });
    if (!res.ok) return null;
    return (await res.json()) as RugLite;
  } catch {
    return null;
  }
}

type Pair = { baseToken?: { address?: string }; marketCap?: number; fdv?: number; liquidity?: { usd?: number }; pairCreatedAt?: number };

async function pastCoins(list: { mint: string; createdAt: number | null }[]): Promise<PastCoin[]> {
  const best = new Map<string, Pair>();
  for (let i = 0; i < list.length; i += 30) {
    const chunk = list.slice(i, i + 30).map((row) => row.mint).join(",");
    try {
      const res = await upstreamFetch(`https://api.dexscreener.com/tokens/v1/solana/${chunk}`);
      const pairs = res.ok ? ((await res.json()) as Pair[]) : null;
      // An outage must not read as "every coin is dead": give up on history instead.
      if (!Array.isArray(pairs)) throw new Error("DexScreener did not answer");
      for (const pair of pairs) {
        const mint = pair.baseToken?.address;
        if (!mint) continue;
        const prev = best.get(mint);
        if (!prev || (pair.liquidity?.usd ?? 0) > (prev.liquidity?.usd ?? 0)) best.set(mint, pair);
      }
    } catch {
      return [];
    }
  }
  return list.map((row) => {
    const pair = best.get(row.mint);
    return {
      mint: row.mint,
      marketCap: Number(pair?.marketCap ?? pair?.fdv ?? 0) || 0,
      liquidity: Number(pair?.liquidity?.usd ?? 0) || 0,
      createdAt: row.createdAt ?? (pair?.pairCreatedAt || null),
      found: Boolean(pair),
    };
  });
}

async function history(mint: string, deployer: string, rug: RugLite | null): Promise<DevHistory | null> {
  const key = `dev:${deployer}`;
  const saved = await readRow<DevHistory>(key, DEV_FRESH_MS);
  if (saved) return saved;
  const all = pastMints(rug?.creatorTokens, mint);
  if (all.length === 0) {
    const value = devHistory(deployer, [], 0);
    await writeRow(key, value);
    return value;
  }
  const coins = await pastCoins(all.slice(0, PAST_COINS));
  if (coins.length === 0) return null;
  // RugCheck marks a coin "rugged" when liquidity was pulled. Check the dead ones, a few at most.
  let ruggedFlag = false;
  for (const coin of coins.filter((row) => !row.found || row.liquidity < 2_000).slice(0, 3)) {
    const report = await rugReport(coin.mint);
    if (report?.rugged === true) {
      ruggedFlag = true;
      break;
    }
  }
  const value = devHistory(deployer, coins, all.length, ruggedFlag);
  await writeRow(key, value);
  return value;
}

async function run(mint: string): Promise<LaunchCheck> {
  const launchKey = `launch:${mint}`;
  let saved = await readRow<LaunchScan>(launchKey, Number.POSITIVE_INFINITY);
  if (saved && saved.v !== SCAN_VERSION) saved = null;
  if (saved && (saved.status !== "done" || saved.partial)) {
    // Busy, empty and partial scans are retried later; finished ones never change.
    const fresh = await readRow<LaunchScan>(launchKey, saved.status === "busy" ? BUSY_FRESH_MS : NONE_FRESH_MS);
    if (!fresh) saved = null;
  }
  if (saved?.deployer) {
    const dev = await readRow<DevHistory>(`dev:${saved.deployer}`, DEV_FRESH_MS);
    if (dev) return { mint, scan: saved, dev, checkedAt: Date.now() };
  }
  const rug = await rugReport(mint);
  const creator = typeof rug?.creator === "string" && rug.creator ? rug.creator : null;
  let launch = saved;
  if (!launch) {
    launch = await scan(mint, creator);
    await writeRow(launchKey, launch);
  }
  const deployer = creator ?? launch.deployer;
  const dev = deployer ? await history(mint, deployer, rug).catch(() => null) : null;
  return { mint, scan: launch, dev, checkedAt: Date.now() };
}

/** One check per coin at a time, and only a few coins at once per server instance. */
export async function launchCheck(mint: string): Promise<LaunchCheck> {
  const open = pending.get(mint);
  if (open) return open;
  if (running >= MAX_RUNNING) {
    const scanOnly = await readRow<LaunchScan>(`launch:${mint}`, Number.POSITIVE_INFINITY);
    if (scanOnly) return { mint, scan: scanOnly, dev: null, checkedAt: Date.now() };
    throw new Error("Busy, try again in a moment");
  }
  running += 1;
  const job = run(mint).finally(() => {
    running -= 1;
    pending.delete(mint);
  });
  pending.set(mint, job);
  return job;
}
