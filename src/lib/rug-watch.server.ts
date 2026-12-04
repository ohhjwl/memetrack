/**
 * Live rug watch, server side. Follows the wallets the launch check found (deployer, bundle,
 * snipers) on chain: what they hold now, and every move of the deployer's coins. One read per
 * coin every WATCH_FRESH_MS at most, shared by every visitor and the launch sniper; the last
 * watch (with its history and dev moves) is kept in `safety_checks` under `watch:<mint>`.
 *
 * Holdings are read from each wallet's associated token account (one getMultipleAccounts call
 * for up to ~50 wallets). Coins a wallet keeps in some other token account are not seen; that is
 * rare for people and never true of pump.fun buys.
 */
import { PublicKey } from "@solana/web3.js";
import { rpc } from "@/lib/payments/solana.server";
import { ATA_PROGRAM, TOKEN_2022_PROGRAM, TOKEN_PROGRAM } from "@/lib/solana-programs";
import { isWallet, launchCheck, readRow, writeRow } from "./launch-check.server";
import { upstreamFetch } from "@/lib/upstream";
import { OLD_WALLET_TXS, buildWatch, classifyMove, funderOf, type DevMove, type FundedWallet, type Funding, type MoveTx, type RugWatch } from "./rug-watch-core";
import type { LaunchScan } from "./launch-check-core";

const WATCH_FRESH_MS = 15_000;
/** New dev transactions read per refresh. Older ones are picked up on the next refresh. */
const MAX_NEW_TXS = 6;
const MAX_RUNNING = 4;
/** Early wallets whose first funding is looked up, biggest first. Read once per coin. */
const FUND_WALLETS = 12;
/** A funder with this many transactions is an exchange or a service, not a person. */
const BUSY_FUNDER_TXS = 1000;

type Saved = { watch: RugWatch; seen: string[] };
type Sig = { signature: string; slot: number; err?: unknown; blockTime?: number | null };
type Parsed = { owner?: string; data?: { parsed?: { info?: { tokenAmount?: { uiAmount?: number | null; uiAmountString?: string }; supply?: string; decimals?: number } } } } | null;

const programs = new Map<string, string>();
const pending = new Map<string, Promise<RugWatch | null>>();
let running = 0;

const ataCache = new Map<string, string | null>();

async function ata(owner: string, mint: string, program: string) {
  const key = `${owner}:${mint}`;
  if (ataCache.has(key)) return ataCache.get(key) ?? null;
  let address: string | null = null;
  try {
    const [found] = await PublicKey.findProgramAddress([new PublicKey(owner).toBytes(), new PublicKey(program).toBytes(), new PublicKey(mint).toBytes()], new PublicKey(ATA_PROGRAM));
    address = found.toBase58();
  } catch {
    address = null;
  }
  if (ataCache.size > 20_000) ataCache.clear();
  ataCache.set(key, address);
  return address;
}

function uiAmount(row: Parsed) {
  const amount = row?.data?.parsed?.info?.tokenAmount;
  const n = amount?.uiAmount ?? Number(amount?.uiAmountString);
  return Number.isFinite(n) ? Number(n) : 0;
}

function supplyOf(row: Parsed) {
  const info = row?.data?.parsed?.info;
  const raw = Number(info?.supply);
  const decimals = Number(info?.decimals);
  return Number.isFinite(raw) && Number.isFinite(decimals) ? raw / 10 ** decimals : 0;
}

/** The token program that owns the mint, cached for good (it never changes). */
async function programOf(mint: string): Promise<string | null> {
  const known = programs.get(mint);
  if (known) return known;
  const info = await rpc<{ value?: Parsed }>("getAccountInfo", [mint, { encoding: "jsonParsed", commitment: "confirmed" }]);
  const owner = info?.value?.owner;
  if (owner !== TOKEN_PROGRAM && owner !== TOKEN_2022_PROGRAM) return null;
  if (programs.size > 5000) programs.clear();
  programs.set(mint, owner);
  return owner;
}

async function devMoves(devAccount: string, mint: string, deployer: string, supply: number, seen: Set<string>): Promise<{ moves: DevMove[]; read: string[] }> {
  const sigs = await rpc<Sig[]>("getSignaturesForAddress", [devAccount, { limit: 20, commitment: "confirmed" }]).catch(() => [] as Sig[]);
  const fresh = (Array.isArray(sigs) ? sigs : []).filter((sig) => !sig.err && !seen.has(sig.signature));
  // Oldest unseen first, so a burst of sells is read in order across refreshes.
  const batch = fresh.slice(-MAX_NEW_TXS).reverse();
  const moves: DevMove[] = [];
  const read: string[] = [];
  await Promise.all(
    batch.map(async (sig) => {
      try {
        const tx = await rpc<Omit<MoveTx, "slot" | "signature"> | null>("getTransaction", [
          sig.signature,
          { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 },
        ]);
        read.push(sig.signature);
        if (!tx) return;
        const move = classifyMove({ ...tx, slot: sig.slot, signature: sig.signature, blockTime: tx.blockTime ?? sig.blockTime }, mint, deployer, supply, isWallet);
        if (move) moves.push(move);
      } catch {
        /* retried next refresh */
      }
    }),
  );
  return { moves, read };
}

async function run(mint: string): Promise<RugWatch | null> {
  const key = `watch:${mint}`;
  const prev = await readRow<Saved>(key, Number.POSITIVE_INFINITY);
  const check = await launchCheck(mint).catch(() => null);
  const scan = check?.scan ?? null;
  const deployer = check?.dev?.deployer ?? scan?.deployer ?? null;
  const program = await programOf(mint);
  if (!program) return prev?.watch ?? null;

  const owners = [...new Set([deployer, ...(scan?.bundle ?? []).map((row) => row.owner), ...(scan?.snipers ?? []).map((row) => row.owner)].filter(Boolean) as string[])].slice(0, 90);
  const accounts = await Promise.all(owners.map((owner) => ata(owner, mint, program)));
  const result = await rpc<{ value?: Parsed[] }>("getMultipleAccounts", [[mint, ...accounts.filter(Boolean)], { encoding: "jsonParsed", commitment: "confirmed" }]);
  const rows = result?.value ?? [];
  const supply = supplyOf(rows[0] ?? null);
  if (!(supply > 0)) return prev?.watch ?? null;
  const held = new Map<string, number | null>();
  let at = 1;
  owners.forEach((owner, i) => {
    if (!accounts[i]) {
      held.set(owner, null);
      return;
    }
    held.set(owner, uiAmount(rows[at] ?? null));
    at += 1;
  });

  const seen = new Set(prev?.seen ?? []);
  const devAccount = deployer ? accounts[0] : null;
  const { moves, read } = deployer && devAccount ? await devMoves(devAccount, mint, deployer, supply, seen) : { moves: [], read: [] };
  const [liquidity, funding] = await Promise.all([
    liquidityOf(mint),
    prev?.watch.funding ? Promise.resolve(prev.watch.funding) : fundingOf(scan).catch(() => null),
  ]);
  const watch = buildWatch({ mint, scan, deployer, supply, held, moves, prev: prev?.watch ?? null, now: Date.now(), liquidity, funding });
  await writeRow(key, { watch, seen: [...read, ...(prev?.seen ?? [])].slice(0, 200) } satisfies Saved);
  return watch;
}

/** Liquidity of every pool for the coin on DexScreener, summed. null when it didn't answer. */
async function liquidityOf(mint: string): Promise<number | null> {
  try {
    const res = await upstreamFetch(`https://api.dexscreener.com/tokens/v1/solana/${mint}`);
    if (!res.ok) return null;
    const pairs = (await res.json()) as { baseToken?: { address?: string }; liquidity?: { usd?: number } }[];
    if (!Array.isArray(pairs)) return null;
    return pairs.filter((pair) => pair.baseToken?.address === mint).reduce((sum, pair) => sum + (Number(pair.liquidity?.usd) || 0), 0);
  } catch {
    return null;
  }
}

/** First transaction of a wallet (when it has fewer than OLD_WALLET_TXS) and who funded it. */
async function firstFunding(owner: string): Promise<FundedWallet> {
  const sigs = await rpc<Sig[]>("getSignaturesForAddress", [owner, { limit: OLD_WALLET_TXS, commitment: "confirmed" }]);
  const list = Array.isArray(sigs) ? sigs : [];
  if (list.length >= OLD_WALLET_TXS) return { owner, funder: null, firstAt: null, old: true };
  const first = list[list.length - 1];
  if (!first) return { owner, funder: null, firstAt: null, old: false };
  const tx = await rpc<Omit<MoveTx, "slot" | "signature"> | null>("getTransaction", [
    first.signature,
    { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 },
  ]).catch(() => null);
  const firstAt = (tx?.blockTime ?? first.blockTime ?? null) != null ? Number(tx?.blockTime ?? first.blockTime) * 1000 : null;
  return { owner, funder: tx ? funderOf({ ...tx, slot: first.slot, signature: first.signature }, owner) : null, firstAt, old: false };
}

/**
 * Who funded the biggest early wallets. Wallets don't change their past, so this runs once per
 * coin (kept with the watch). Funders shared by 3+ wallets are checked for being an exchange.
 */
async function fundingOf(scan: LaunchScan | null): Promise<Funding | null> {
  if (!scan || scan.status !== "done") return null;
  const early = [...scan.bundle, ...scan.snipers].sort((a, b) => b.pct - a.pct).slice(0, FUND_WALLETS);
  if (early.length === 0) return { checkedAt: Date.now(), openAt: scan.openAt, wallets: [] };
  const wallets: FundedWallet[] = [];
  for (let i = 0; i < early.length; i += 4) {
    const batch = await Promise.all(early.slice(i, i + 4).map((row) => firstFunding(row.owner).catch(() => ({ owner: row.owner, funder: null, firstAt: null, old: false }))));
    wallets.push(...batch);
  }
  const counts = new Map<string, number>();
  for (const row of wallets) if (row.funder && row.funder !== scan.deployer) counts.set(row.funder, (counts.get(row.funder) ?? 0) + 1);
  const busy: string[] = [];
  for (const [funder, n] of counts) {
    if (n < 3) continue;
    const sigs = await rpc<Sig[]>("getSignaturesForAddress", [funder, { limit: BUSY_FUNDER_TXS, commitment: "confirmed" }]).catch(() => [] as Sig[]);
    if (Array.isArray(sigs) && sigs.length >= BUSY_FUNDER_TXS) busy.push(funder);
  }
  return { checkedAt: Date.now(), openAt: scan.openAt, wallets, busy };
}

/** The live watch for a coin: shared, at most one chain read per coin every 15 s. */
export async function rugWatch(mint: string): Promise<RugWatch | null> {
  const saved = await readRow<Saved>(`watch:${mint}`, WATCH_FRESH_MS);
  if (saved) return saved.watch;
  const open = pending.get(mint);
  if (open) return open;
  if (running >= MAX_RUNNING) {
    const stale = await readRow<Saved>(`watch:${mint}`, Number.POSITIVE_INFINITY);
    if (stale) return stale.watch;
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
