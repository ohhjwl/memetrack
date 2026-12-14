/**
 * Top holders and the dev wallet, server side. One read per coin every FRESH_MS at most, shared
 * by every visitor; the last board (with its 6 h of holder history) is kept in `safety_checks`
 * under `holders:<chain>:<address>`, so no new table.
 *
 * Solana  getTokenLargestAccounts (20 biggest token accounts) → owners via getMultipleAccounts,
 *         grouped by wallet. Tags from the launch check (deployer, bundle, snipers), the rug
 *         watch (dev-funded and linked wallets) and RugCheck (pool names, insiders). The dev
 *         part is the live rug watch's: every move of the deployer's coins.
 *         When the RPC fails, RugCheck's own top holders list is shown instead.
 * Base/BNB GoPlus lists the top holders and the creator (refreshed every 10 min); every balance
 *         and the total supply are re-read live over a public RPC, and the creator's Transfer
 *         logs since the last read become the dev's moves (to a contract = sell, to a person =
 *         transfer, to 0x…dead = burn).
 */
import { rpc } from "@/lib/payments/solana.server";
import { upstreamFetch } from "@/lib/upstream";
import { CHAINS, isEvmChain } from "@/lib/chains";
import { erc20, readUint } from "@/lib/evm-swap-core";
import type { GoPlusResponse, GoPlusToken } from "@/lib/evm-safety-core";
import { pickGoPlus } from "@/lib/evm-safety-core";
import { isWallet, launchCheck, readRow, writeRow } from "./launch-check.server";
import { rugWatch } from "./rug-watch.server";
import { changeOver, readFunding } from "./rug-watch-core";
import {
  CHANGE_MS,
  addressTopic,
  buildBoard,
  evmDevMoves,
  mergeActivity,
  TRANSFER_TOPIC,
  type DevActivity,
  type HolderBoard,
  type HolderContext,
  type RawHolder,
  type TransferLog,
} from "./holders-core";

const FRESH_MS = 30_000;
const GOPLUS_FRESH_MS = 10 * 60_000;
const RUGCHECK_FRESH_MS = 10 * 60_000;
const MAX_RUNNING = 4;

/** Public RPCs per EVM chain, tried in order. Add a chain here to give it holders. */
export const EVM_RPCS: Record<string, string[]> = {
  base: ["https://base-rpc.publicnode.com", "https://mainnet.base.org"],
  bsc: ["https://bsc-rpc.publicnode.com", "https://bsc-dataseed.bnbchain.org"],
  ethereum: ["https://ethereum-rpc.publicnode.com", "https://eth.llamarpc.com"],
  arbitrum: ["https://arbitrum-one-rpc.publicnode.com", "https://arb1.arbitrum.io/rpc"],
  avalanche: ["https://avalanche-c-chain-rpc.publicnode.com", "https://api.avax.network/ext/bc/C/rpc"],
};
/** Seconds per block, to turn a log's block number into a time without another call. */
const BLOCK_SECONDS: Record<string, number> = { base: 2, bsc: 0.75, ethereum: 12, arbitrum: 0.25, avalanche: 2 };
/** Most blocks one getLogs call may ask for (public RPCs refuse wide ranges). */
const MAX_LOG_BLOCKS = 5_000;

type EvmExtra = { goplus: GoPlusToken | null; goplusAt: number; lastBlock: number | null; creatorContract: boolean | null; contracts: Record<string, boolean> };
type Saved = { board: HolderBoard; evm?: EvmExtra };

const pending = new Map<string, Promise<HolderBoard | null>>();
let running = 0;

/* ---------- Solana ---------- */

type Parsed = { owner?: string; data?: { parsed?: { info?: { owner?: string; tokenAmount?: { uiAmount?: number | null; uiAmountString?: string }; supply?: string; decimals?: number } } } } | null;
type Largest = { address: string; uiAmount?: number | null; uiAmountString?: string };
type RugRaw = {
  totalHolders?: number;
  topHolders?: { address?: string; owner?: string; pct?: number; insider?: boolean }[];
  knownAccounts?: Record<string, { name?: string; type?: string }> | null;
  markets?: { pubkey?: string; marketType?: string; lp?: { lpLockedPct?: number } }[];
};

const rugMemory = new Map<string, { at: number; value: RugRaw | null }>();

/** RugCheck's report, only the holder parts. Cached 10 min per coin in memory. */
async function rugcheck(mint: string): Promise<RugRaw | null> {
  const hit = rugMemory.get(mint);
  if (hit && Date.now() - hit.at < RUGCHECK_FRESH_MS) return hit.value;
  let value: RugRaw | null = null;
  try {
    const res = await upstreamFetch(`https://api.rugcheck.xyz/v1/tokens/${mint}/report`, { timeoutMs: 8000 });
    if (res.ok) value = (await res.json()) as RugRaw;
  } catch {
    value = null;
  }
  if (rugMemory.size > 2000) rugMemory.clear();
  // Keep a failed read only briefly.
  rugMemory.set(mint, { at: value ? Date.now() : Date.now() - RUGCHECK_FRESH_MS + 60_000, value });
  return value;
}

function uiAmount(amount: { uiAmount?: number | null; uiAmountString?: string } | undefined) {
  const n = amount?.uiAmount ?? Number(amount?.uiAmountString);
  return Number.isFinite(n) ? Number(n) : 0;
}

/** Names for pools and other known accounts, from RugCheck. Keys are owners and token accounts. */
function namesOf(rug: RugRaw | null): Map<string, string> {
  const names = new Map<string, string>();
  for (const [key, known] of Object.entries(rug?.knownAccounts ?? {})) {
    if (!known) continue;
    const type = (known.type ?? "").toUpperCase();
    if (type === "CREATOR") continue;
    names.set(key, known.name || (type === "AMM" ? "Pool" : type.toLowerCase()) || "Known account");
  }
  for (const market of rug?.markets ?? []) if (market.pubkey && !names.has(market.pubkey)) names.set(market.pubkey, `${market.marketType ?? "Pool"} pool`);
  return names;
}

async function solanaHolders(mint: string): Promise<{ holders: RawHolder[]; source: HolderBoard["source"]; total: number | null; rug: RugRaw | null }> {
  const rug = await rugcheck(mint);
  const names = namesOf(rug);
  const insiders = new Set((rug?.topHolders ?? []).filter((row) => row.insider && row.owner).map((row) => row.owner as string));
  const total = typeof rug?.totalHolders === "number" ? rug.totalHolders : null;
  try {
    const largest = await rpc<{ value?: Largest[] }>("getTokenLargestAccounts", [mint, { commitment: "confirmed" }]);
    const accounts = (largest?.value ?? []).filter((row) => row.address);
    if (accounts.length === 0) throw new Error("no accounts");
    const info = await rpc<{ value?: Parsed[] }>("getMultipleAccounts", [[mint, ...accounts.map((row) => row.address)], { encoding: "jsonParsed", commitment: "confirmed" }]);
    const rows = info?.value ?? [];
    const mintInfo = rows[0]?.data?.parsed?.info;
    const supply = Number(mintInfo?.supply) / 10 ** Number(mintInfo?.decimals);
    if (!(supply > 0)) throw new Error("no supply");
    const holders: RawHolder[] = accounts.map((row, i) => {
      const owner = rows[i + 1]?.data?.parsed?.info?.owner ?? row.address;
      return {
        address: owner,
        pct: (uiAmount(row) / supply) * 100,
        program: !isWallet(owner),
        name: names.get(owner) ?? names.get(row.address) ?? null,
        insider: insiders.has(owner),
      };
    });
    return { holders, source: "chain", total, rug };
  } catch {
    // RPC busy: RugCheck's list (a few minutes old) is better than nothing.
    const holders: RawHolder[] = (rug?.topHolders ?? [])
      .filter((row) => typeof row.pct === "number" && (row.owner || row.address))
      .map((row) => {
        const owner = (row.owner || row.address) as string;
        return { address: owner, pct: row.pct as number, program: !isWallet(owner), name: names.get(owner) ?? names.get(row.address ?? "") ?? null, insider: row.insider === true };
      });
    if (holders.length === 0) throw new Error("No holder data right now");
    return { holders, source: "report", total, rug };
  }
}

async function solanaBoard(mint: string, prev: HolderBoard | null): Promise<Saved> {
  const [read, check, watch] = await Promise.all([solanaHolders(mint), launchCheck(mint).catch(() => null), rugWatch(mint).catch(() => null)]);
  const scan = check?.scan ?? null;
  const deployer = watch?.deployer ?? check?.dev?.deployer ?? scan?.deployer ?? null;
  const links = watch ? readFunding(watch.funding ?? null, watch.deployer, watch.holdings) : null;
  const ctx: HolderContext = {
    dev: deployer,
    bundle: (scan?.bundle ?? []).map((row) => row.owner),
    snipers: (scan?.snipers ?? []).map((row) => row.owner),
    devFunded: links?.devFunded ?? [],
    linked: (links?.clusters ?? []).flatMap((cluster) => cluster.owners),
  };
  const moves: DevActivity[] = (watch?.dev.moves ?? []).map((move) => ({ sig: move.sig, at: move.at, kind: move.kind, pct: move.pct, native: move.sol, to: move.to }));
  // Dev share: the watch reads the deployer's own token account; else whatever the top list says.
  const fromList = deployer ? read.holders.filter((row) => row.address === deployer).reduce((sum, row) => sum + row.pct, 0) : 0;
  const nowPct = watch?.dev.nowPct ?? (deployer && read.source === "chain" ? fromList : null);
  const change = watch ? changeOver(watch.points, "dev", CHANGE_MS, Date.now()) : undefined;
  const board = buildBoard({
    chain: "solana",
    address: mint,
    source: read.source,
    holders: read.holders,
    ctx,
    totalHolders: read.total,
    prev,
    dev: { address: deployer, nowPct, startPct: watch?.dev.launchPct ?? scan?.devPct ?? null, moves, ...(change !== undefined ? { change } : {}) },
    now: Date.now(),
  });
  return { board };
}

/* ---------- Base / BNB ---------- */

let rpcId = 0;

async function evmRpc<T>(chain: string, method: string, params: unknown[]): Promise<T> {
  let last = "RPC did not answer";
  for (const url of EVM_RPCS[chain] ?? []) {
    try {
      const res = await upstreamFetch(url, {
        source: "evm-rpc",
        timeoutMs: 8000,
        maxWaitMs: 2000,
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
      });
      const body = (await res.json()) as { result?: T; error?: { message?: string } };
      if (res.ok && !body.error) return body.result as T;
      last = body.error?.message || `RPC ${res.status}`;
    } catch (error) {
      last = error instanceof Error ? error.message : last;
    }
  }
  throw new Error(last);
}

const call = (chain: string, to: string, data: string) => evmRpc<string>(chain, "eth_call", [{ to, data }, "latest"]);
const TOTAL_SUPPLY = "0x18160ddd";

async function goplusRow(chain: string, address: string): Promise<GoPlusToken | null> {
  const id = CHAINS[chain as "base" | "bsc"]?.goplus;
  if (!id) return null;
  const res = await upstreamFetch(`https://api.gopluslabs.io/api/v1/token_security/${id}?contract_addresses=${encodeURIComponent(address.toLowerCase())}`, { timeoutMs: 8000 });
  if (!res.ok) throw new Error(`GoPlus ${res.status}`);
  const body = (await res.json()) as GoPlusResponse;
  if (body.code !== 1) throw new Error("GoPlus busy");
  return pickGoPlus(body, address);
}

async function isContract(chain: string, address: string, known: Record<string, boolean>): Promise<boolean> {
  const key = address.toLowerCase();
  if (key in known) return known[key];
  const code = await evmRpc<string>(chain, "eth_getCode", [address, "latest"]).catch(() => null);
  if (code == null) return false;
  known[key] = code !== "0x" && code !== "0x0";
  return known[key];
}

const share = (raw: bigint, supply: bigint) => (supply > 0n ? Number((raw * 100_000_000n) / supply) / 1_000_000 : 0);

async function evmBoard(chain: string, token: string, prev: Saved | null): Promise<Saved> {
  const now = Date.now();
  const extra: EvmExtra = prev?.evm
    ? { ...prev.evm, contracts: { ...prev.evm.contracts } }
    : { goplus: null, goplusAt: 0, lastBlock: null, creatorContract: null, contracts: {} };
  if (!extra.goplus || now - extra.goplusAt > GOPLUS_FRESH_MS) {
    try {
      extra.goplus = await goplusRow(chain, token);
      extra.goplusAt = now;
    } catch {
      if (!extra.goplus) throw new Error("GoPlus has no holder list for this coin yet");
    }
  }
  const gp = extra.goplus ?? {};
  const listed = (gp.holders ?? []).filter((row) => row.address);
  const creator = gp.creator_address ? gp.creator_address.toLowerCase() : null;
  if (creator && extra.creatorContract == null) extra.creatorContract = await isContract(chain, creator, extra.contracts);
  const launchpad = Boolean(creator && extra.creatorContract);
  const dev = creator && !launchpad ? creator : null;

  // Live balances for every listed holder and the dev, plus total supply and the block number.
  const wallets = [...new Set([...listed.map((row) => (row.address as string).toLowerCase()), ...(dev ? [dev] : [])])];
  let supplyRaw = 0n;
  let live: Map<string, bigint> | null = null;
  let block: number | null = null;
  try {
    const [supplyHex, blockHex, ...balances] = await Promise.all([
      call(chain, token, TOTAL_SUPPLY),
      evmRpc<string>(chain, "eth_blockNumber", []),
      ...wallets.map((wallet) => call(chain, token, erc20.balanceOf(wallet))),
    ]);
    supplyRaw = readUint(supplyHex);
    block = Number.parseInt(blockHex, 16);
    live = new Map(wallets.map((wallet, i) => [wallet, readUint(balances[i])]));
  } catch {
    live = null;
  }

  const holders: RawHolder[] = listed.map((row) => {
    const address = (row.address as string).toLowerCase();
    const contract = row.is_contract === 1 || row.is_contract === "1";
    const locked = row.is_locked === 1 || row.is_locked === "1";
    const pct = live && supplyRaw > 0n ? share(live.get(address) ?? 0n, supplyRaw) : Number(row.percent ?? 0) * 100;
    return { address, pct, program: contract, name: row.tag || null, locked };
  });
  const devPct = dev ? (live && supplyRaw > 0n ? share(live.get(dev) ?? 0n, supplyRaw) : gp.creator_percent != null ? Number(gp.creator_percent) * 100 : null) : null;

  // The dev's Transfer logs since the last read (first read: the last ~hour, capped).
  let moves: DevActivity[] = [];
  if (dev && live && block != null && supplyRaw > 0n) {
    const perHour = Math.round(3600 / (BLOCK_SECONDS[chain] ?? 2));
    const from = Math.max(extra.lastBlock != null ? extra.lastBlock + 1 : block - perHour, block - MAX_LOG_BLOCKS);
    try {
      const logs = await evmRpc<TransferLog[]>(chain, "eth_getLogs", [
        { address: token, fromBlock: `0x${from.toString(16)}`, toBlock: `0x${block.toString(16)}`, topics: [TRANSFER_TOPIC, addressTopic(dev)] },
      ]);
      const targets = [...new Set((logs ?? []).map((log) => `0x${(log.topics?.[2] ?? "").slice(-40)}`.toLowerCase()))].slice(0, 6);
      await Promise.all(targets.map((target) => isContract(chain, target, extra.contracts)));
      moves = evmDevMoves(logs ?? [], {
        dev,
        supplyRaw,
        isContract: (address) => extra.contracts[address.toLowerCase()] === true,
        blockTime: (n) => now - (block - n) * (BLOCK_SECONDS[chain] ?? 2) * 1000,
      });
      extra.lastBlock = block;
    } catch {
      /* logs are a bonus: the balance history still shows a dev selling */
    }
  }
  const knownMoves = mergeActivity(prev?.board.dev.moves ?? [], moves);
  if (Object.keys(extra.contracts).length > 300) extra.contracts = {};

  const board = buildBoard({
    chain,
    address: token,
    source: live ? "chain" : "report",
    holders,
    ctx: { dev },
    totalHolders: gp.holder_count != null ? Math.round(Number(gp.holder_count)) : null,
    prev: prev?.board ?? null,
    dev: { address: dev ?? creator, nowPct: devPct, startPct: prev?.board.dev.startPct ?? null, moves: knownMoves, launchpad },
    now,
  });
  return { board, evm: extra };
}

/* ---------- shared entry ---------- */

async function run(chain: string, address: string): Promise<HolderBoard | null> {
  const key = `holders:${chain}:${address}`;
  const prev = await readRow<Saved>(key, Number.POSITIVE_INFINITY);
  const saved = chain === "solana" ? await solanaBoard(address, prev?.board ?? null) : await evmBoard(chain, address, prev ?? null);
  await writeRow(key, saved);
  return saved.board;
}

/** Top holders and dev read for a coin: shared, at most one chain read per coin every 30 s. */
export async function holderBoard(chain: string, address: string): Promise<HolderBoard | null> {
  if (chain !== "solana" && !(isEvmChain(chain) && EVM_RPCS[chain])) return null;
  const id = chain === "solana" ? address : address.toLowerCase();
  const key = `holders:${chain}:${id}`;
  const fresh = await readRow<Saved>(key, FRESH_MS);
  if (fresh) return fresh.board;
  const open = pending.get(key);
  if (open) return open;
  if (running >= MAX_RUNNING) {
    const stale = await readRow<Saved>(key, Number.POSITIVE_INFINITY);
    if (stale) return stale.board;
    throw new Error("Busy, try again in a moment");
  }
  running += 1;
  const job = run(chain, id).finally(() => {
    running -= 1;
    pending.delete(key);
  });
  pending.set(key, job);
  return job;
}
