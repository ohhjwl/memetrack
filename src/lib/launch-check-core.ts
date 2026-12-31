/**
 * Launch forensics, pure rules (tested in launch-check-core.test.ts). The server reads the chain and
 * DexScreener (launch-check.server.ts); everything that decides what counts as a bundle, a sniper or a
 * dead coin lives here so it can be tested without a network.
 *
 *   Bundled launch   wallets (other than the deployer) that got the coin in the very first trading
 *                    slot, or that the deployer sent coins to before trading opened. On Solana that is
 *                    almost always a Jito bundle the deployer paid for.
 *   Snipers          wallets that bought in the next few slots (about 2 seconds) after trading opened.
 *   Deployer history the deployer's earlier coins (from RugCheck), priced on DexScreener. A coin that is
 *                    older than a day and now worth under $5k with under $2k of liquidity counts as dead.
 */

/** Slots after the opening slot that still count as sniping. A slot is about 0.4 s. */
export const SNIPE_SLOTS = 5;
/** Early transactions read per coin, oldest first. */
/** 2: reads version 1 transactions, and history older than a day (2026-12-31). */
export const SCAN_VERSION = 2;
export const MAX_EARLY_TXS = 80;
export const DEAD_MC = 5_000;
export const DEAD_LIQ = 2_000;
export const DEAD_AFTER_MS = 24 * 3_600_000;

type TokenBal = { mint?: string; owner?: string; uiTokenAmount?: { uiAmount?: number | null; uiAmountString?: string } };
type Key = string | { pubkey?: string; signer?: boolean };

/** The jsonParsed shape of getTransaction, only the parts read here, plus the slot. */
export type EarlyTx = {
  slot: number;
  blockTime?: number | null;
  meta?: { err?: unknown; preTokenBalances?: TokenBal[]; postTokenBalances?: TokenBal[] } | null;
  transaction?: { message?: { accountKeys?: Key[] } };
};

export type EarlyWallet = { owner: string; pct: number };

export type LaunchScan = {
  /** done: the scan reached the coin's first transaction. busy: too many trades to walk back to it. */
  status: "done" | "busy" | "none";
  deployer: string | null;
  /** Slot where outside wallets could first buy, and its time (ms). */
  openSlot: number | null;
  openAt: number | null;
  devPct: number;
  bundle: EarlyWallet[];
  bundlePct: number;
  snipers: EarlyWallet[];
  sniperPct: number;
  /** SCAN_VERSION it was read with. Older scans missed trades and are read again. */
  v?: number;
  /** Some opening trades couldn't be read; tried again later. */
  partial?: boolean;
};

export type PastCoin = { mint: string; marketCap: number; liquidity: number; createdAt: number | null; found: boolean };

export type DevHistory = {
  deployer: string;
  /** Earlier coins looked at (most recent first, capped). */
  checked: number;
  /** How many coins RugCheck lists for this deployer in total. */
  total: number;
  dead: number;
  /** Best market cap among the earlier coins, to show a dev who has shipped something real. */
  bestMc: number;
  ruggedFlag: boolean;
};

export type LaunchCheck = {
  mint: string;
  scan: LaunchScan | null;
  dev: DevHistory | null;
  checkedAt: number;
};

const keyOf = (key: Key | undefined) => (typeof key === "string" ? key : (key?.pubkey ?? ""));

function amount(row: TokenBal) {
  const ui = row.uiTokenAmount;
  const n = ui?.uiAmount ?? Number(ui?.uiAmountString);
  return Number.isFinite(n) ? Number(n) : 0;
}

/** Net change of `mint` per owner across one transaction. */
export function mintDeltas(tx: EarlyTx, mint: string) {
  const map = new Map<string, number>();
  const add = (rows: TokenBal[] | undefined, sign: 1 | -1) => {
    for (const row of rows ?? []) {
      if (row.mint !== mint || !row.owner) continue;
      map.set(row.owner, (map.get(row.owner) ?? 0) + sign * amount(row));
    }
  };
  add(tx.meta?.preTokenBalances, -1);
  add(tx.meta?.postTokenBalances, 1);
  return map;
}

function addTo(map: Map<string, number>, owner: string, value: number) {
  map.set(owner, (map.get(owner) ?? 0) + value);
}

function toWallets(map: Map<string, number>, supply: number): EarlyWallet[] {
  return [...map.entries()]
    .filter(([, value]) => value > 0)
    .map(([owner, value]) => ({ owner, pct: supply > 0 ? (value / supply) * 100 : 0 }))
    .sort((a, b) => b.pct - a.pct);
}

const sumPct = (rows: EarlyWallet[]) => rows.reduce((total, row) => total + row.pct, 0);

/**
 * Reads the coin's earliest transactions (any order) into bundle and sniper wallets.
 * `isWallet` says whether an owner is a person's wallet (on the ed25519 curve) rather than a pool,
 * bonding curve or other program account. `deployer` is RugCheck's creator when known, otherwise the
 * fee payer of the first transaction.
 */
export function scanLaunch(input: {
  mint: string;
  txs: EarlyTx[];
  supply: number;
  isWallet: (owner: string) => boolean;
  deployer?: string | null;
  complete: boolean;
}): LaunchScan {
  const txs = input.txs.filter((tx) => tx && !tx.meta?.err && Number.isFinite(tx.slot)).sort((a, b) => a.slot - b.slot);
  const empty: LaunchScan = {
    status: input.complete ? "none" : "busy",
    deployer: input.deployer ?? null,
    openSlot: null,
    openAt: null,
    devPct: 0,
    bundle: [],
    bundlePct: 0,
    snipers: [],
    sniperPct: 0,
  };
  if (!input.complete || txs.length === 0) return empty;
  // Without RugCheck's creator, the deployer paid for the creation: the first transaction in which
  // nobody held the coin before (transactions in one slot can arrive in any order).
  const first = txs.filter((tx) => tx.slot === txs[0].slot);
  const creation = first.find((tx) => !(tx.meta?.preTokenBalances ?? []).some((row) => row.mint === input.mint && amount(row) > 0)) ?? first[0];
  const deployer = input.deployer || keyOf(creation.transaction?.message?.accountKeys?.[0]) || null;

  // Trading opens in the first transaction where a wallet other than the deployer gets coins out of a
  // pool or curve (a program-owned account that loses coins in the same transaction).
  let openSlot: number | null = null;
  let openAt: number | null = null;
  for (const tx of txs) {
    const deltas = mintDeltas(tx, input.mint);
    const fromPool = [...deltas.entries()].some(([owner, value]) => value < 0 && !input.isWallet(owner));
    const toWallet = [...deltas.entries()].some(([owner, value]) => value > 0 && owner !== deployer && input.isWallet(owner));
    if (fromPool && toWallet) {
      openSlot = tx.slot;
      openAt = tx.blockTime ? tx.blockTime * 1000 : null;
      break;
    }
  }
  if (openSlot == null) return { ...empty, status: "done", deployer };

  const dev = new Map<string, number>();
  const bundle = new Map<string, number>();
  const snipers = new Map<string, number>();
  for (const tx of txs) {
    if (tx.slot > openSlot + SNIPE_SLOTS) break;
    const deltas = mintDeltas(tx, input.mint);
    const fromDeployer = deployer != null && (deltas.get(deployer) ?? 0) < 0;
    for (const [owner, value] of deltas) {
      if (value <= 0 || !input.isWallet(owner)) continue;
      if (owner === deployer) {
        if (tx.slot <= openSlot) addTo(dev, owner, value);
        continue;
      }
      // Coins handed out by the deployer before trading, or bought in the opening slot.
      if (tx.slot < openSlot ? fromDeployer : tx.slot === openSlot) addTo(bundle, owner, value);
      else if (tx.slot > openSlot && !bundle.has(owner)) addTo(snipers, owner, value);
    }
  }
  const bundleRows = toWallets(bundle, input.supply);
  const sniperRows = toWallets(snipers, input.supply);
  return {
    status: "done",
    deployer,
    openSlot,
    openAt,
    devPct: sumPct(toWallets(dev, input.supply)),
    bundle: bundleRows.slice(0, 25),
    bundlePct: sumPct(bundleRows),
    snipers: sniperRows.slice(0, 25),
    sniperPct: sumPct(sniperRows),
  };
}

/** The deployer's earlier coins from a RugCheck report's `creatorTokens`, newest first, without this coin. */
export function pastMints(raw: unknown, self: string): { mint: string; createdAt: number | null }[] {
  if (!Array.isArray(raw)) return [];
  const rows: { mint: string; createdAt: number | null }[] = [];
  for (const item of raw) {
    const mint = typeof item === "string" ? item : typeof item === "object" && item ? String((item as { mint?: unknown; address?: unknown }).mint ?? (item as { address?: unknown }).address ?? "") : "";
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint) || mint === self) continue;
    const at = typeof item === "object" && item ? Date.parse(String((item as { createdAt?: unknown }).createdAt ?? "")) : NaN;
    if (!rows.some((row) => row.mint === mint)) rows.push({ mint, createdAt: Number.isFinite(at) ? at : null });
  }
  return rows.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
}

/** A past coin is dead when it is over a day old and both its value and its pool are tiny (or gone). */
export function isDead(coin: PastCoin, now = Date.now()) {
  if (coin.createdAt != null && now - coin.createdAt < DEAD_AFTER_MS) return false;
  if (!coin.found) return true;
  return coin.marketCap < DEAD_MC && coin.liquidity < DEAD_LIQ;
}

export function devHistory(deployer: string, coins: PastCoin[], total: number, ruggedFlag = false, now = Date.now()): DevHistory {
  const judged = coins.filter((coin) => coin.createdAt == null || now - coin.createdAt >= DEAD_AFTER_MS);
  return {
    deployer,
    checked: judged.length,
    total: Math.max(total, coins.length),
    dead: judged.filter((coin) => isDead(coin, now)).length,
    bestMc: coins.reduce((best, coin) => Math.max(best, coin.marketCap), 0),
    ruggedFlag,
  };
}

/* ---------- scoring ---------- */

export type LaunchPart = { score: number | null; notes: string[]; flags: string[] };

const pct = (value: number) => (value >= 10 ? `${value.toFixed(0)}%` : `${value.toFixed(1)}%`);
const clamp = (value: number) => Math.max(0, Math.min(100, Math.round(value)));

/**
 * How much of a wallet list still sits in the top holders. RugCheck's top holders are owners' token
 * accounts; `holders` maps owner → % of supply. Wallets outside the top 20 hold less than the 20th.
 */
export function stillHeld(rows: EarlyWallet[], holders: Map<string, number>) {
  let pctHeld = 0;
  let count = 0;
  for (const row of rows) {
    const held = holders.get(row.owner);
    if (held != null && held > 0) {
      pctHeld += held;
      count += 1;
    }
  }
  return { pct: pctHeld, count };
}

/** Launch part of the safety score: bundles and snipers, weighted by what they still hold when known. */
export function launchPart(scan: LaunchScan | null, holders: Map<string, number> | null): LaunchPart {
  if (!scan || scan.status === "busy") {
    return { score: null, notes: [scan ? "Too many trades to read back to launch" : "Open the coin to read its launch"], flags: [] };
  }
  if (scan.status === "none" || scan.openSlot == null) {
    return { score: null, notes: ["No opening trades found on chain"], flags: [] };
  }
  const notes: string[] = [];
  const flags: string[] = [];
  let score = 100;
  const known = holders != null && holders.size > 0;

  if (scan.bundle.length > 0) {
    const held = known ? stillHeld(scan.bundle, holders) : null;
    // What still sits in bundle wallets is the dump risk; what they already sold matters less.
    const weight = held ? Math.max(held.pct * 1.6, scan.bundlePct * 0.6) : scan.bundlePct;
    score -= Math.min(55, weight * 1.4 + Math.min(15, scan.bundle.length * 2));
    notes.push(`Bundled: ${scan.bundle.length} wallet${scan.bundle.length === 1 ? "" : "s"} got ${pct(scan.bundlePct)} at launch`);
    if (held) notes.push(held.count > 0 ? `${held.count} bundle wallet${held.count === 1 ? "" : "s"} still hold ${pct(held.pct)}` : "Bundle wallets are out of the top holders");
    if (scan.bundlePct >= 10 || scan.bundle.length >= 4) flags.push("Bundled launch");
  } else notes.push("No bundle at launch");

  if (scan.snipers.length > 0) {
    const held = known ? stillHeld(scan.snipers, holders) : null;
    const weight = held ? Math.max(held.pct * 1.3, scan.sniperPct * 0.4) : scan.sniperPct * 0.8;
    score -= Math.min(40, weight + Math.min(10, scan.snipers.length));
    notes.push(`${scan.snipers.length} sniper${scan.snipers.length === 1 ? "" : "s"} took ${pct(scan.sniperPct)} in the first 2 s`);
    if (held && held.count > 0) notes.push(`Snipers still hold ${pct(held.pct)}`);
    if (scan.sniperPct >= 20 || scan.snipers.length >= 10 || (held != null && held.pct >= 10)) flags.push("Sniper-heavy");
  } else notes.push("No snipers in the first 2 s");

  if (scan.devPct >= 10) notes.push(`Dev bought ${pct(scan.devPct)} at launch`);
  return { score: clamp(score), notes, flags };
}

/** Deployer history adjustment for the Dev wallet part: points off, plus notes and flags. */
export function devHistoryPenalty(dev: DevHistory | null): { minus: number; notes: string[]; flags: string[]; cap: number | null } {
  if (!dev || dev.checked === 0) return { minus: 0, notes: [], flags: [], cap: null };
  const share = dev.dead / dev.checked;
  const notes = [`${dev.dead} of ${dev.checked} earlier coin${dev.checked === 1 ? "" : "s"} from this dev ${dev.dead === 1 ? "is" : "are"} dead`];
  const flags: string[] = [];
  let minus = 0;
  let cap: number | null = null;
  if (dev.ruggedFlag) {
    minus = 60;
    cap = 30;
    notes.unshift("A coin from this dev is marked rugged");
    flags.push("Dev rugged before");
  } else if (dev.dead >= 3 && share >= 0.6) {
    minus = 45;
    cap = 45;
    flags.push("Dev's past coins died");
  } else if (dev.dead >= 1 && share >= 0.5) minus = 20;
  else if (dev.dead >= 1) minus = 8;
  if (dev.bestMc >= 1_000_000) notes.push(`Best earlier coin reached $${(dev.bestMc / 1_000_000).toFixed(1)}M`);
  return { minus, notes, flags, cap };
}
