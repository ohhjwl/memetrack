/**
 * Live rug watch, pure rules (tested in rug-watch-core.test.ts). The launch check
 * (launch-check-core.ts) reads a coin's first trades once and finds the deployer, the
 * bundle wallets and the snipers. This file follows those same wallets afterwards:
 *
 *   Holdings      what the deployer, the bundle and the snipers hold right now (read from
 *                 their token accounts on chain, every ~15 s while someone is watching).
 *   Dev moves     each transaction where the deployer's balance of the coin changed: a sell
 *                 (coins went to a pool or were burnt), a transfer to another wallet (a classic
 *                 way to hide supply before dumping) or a buy.
 *   History       one point a minute of those holdings, two hours back, so the desk can say
 *                 "bundle sold 6% in the last 15 min".
 *
 * The server (rug-watch.server.ts) does the chain reads; everything that decides what counts
 * as "dev selling" or "bundle dumping" lives here so it can be tested without a network.
 */

import type { EarlyTx, LaunchScan } from "./launch-check-core";
import { mintDeltas } from "./launch-check-core.ts";

/** A dev sell inside this window raises "Dev selling". */
export const DEV_SELL_WINDOW_MS = 30 * 60_000;
/** Bundle or sniper drops are measured over this window. */
export const DUMP_WINDOW_MS = 15 * 60_000;
/** Moves smaller than this share of supply are dust and ignored. */
export const DUST_PCT = 0.05;
/** History kept, and one point per this long. */
export const HISTORY_MS = 2 * 3_600_000;
export const POINT_EVERY_MS = 60_000;
export const MAX_MOVES = 15;

export type MoveKind = "sell" | "transfer" | "buy";

export type DevMove = {
  sig: string;
  /** ms, from the block time. */
  at: number | null;
  kind: MoveKind;
  /** Share of supply that moved. */
  pct: number;
  /** SOL the deployer received (sell) or paid (buy), when it shows in the transaction. */
  sol: number | null;
  /** Transfers: the wallet that got the most of it. */
  to: string | null;
};

export type GroupNow = {
  /** Wallets followed. */
  wallets: number;
  /** Share of supply they got at launch (from the launch check). */
  launchPct: number;
  /** Share they hold now. */
  nowPct: number;
  /** Wallets that hold nothing any more. */
  exited: number;
};

/** `liq`: pool liquidity in dollars (DexScreener), when it was read. */
export type WatchPoint = { at: number; dev: number; bundle: number; snipers: number; liq?: number | null };

/** Liquidity drop inside DUMP_WINDOW_MS that counts as drained: this share of the window's peak, and this many dollars. */
export const DRAIN_SHARE = 0.6;
export const DRAIN_USD = 3_000;
/** A wallet whose first transaction is this close before launch (or after it) counts as brand new. */
export const FRESH_MS = 3 * 86_400_000;
/** Wallets with this many transactions or more are long-lived: their funder isn't looked up. */
export const OLD_WALLET_TXS = 200;

/** Where an early (bundle or sniper) wallet got its first SOL. */
export type FundedWallet = {
  owner: string;
  /** The account that sent the wallet its first SOL. null = not found or an old wallet. */
  funder: string | null;
  /** Time of the wallet's first transaction (ms). */
  firstAt: number | null;
  /** Has OLD_WALLET_TXS+ transactions: an established wallet, not a throwaway. */
  old: boolean;
};

/** `busy`: funders with so many transactions they are an exchange or service, not a person: ignored. */
export type Funding = { checkedAt: number; openAt: number | null; wallets: FundedWallet[]; busy?: string[]; /** SCAN_VERSION it was read with. */ v?: number };

export type RugWatch = {
  mint: string;
  checkedAt: number;
  supply: number;
  deployer: string | null;
  dev: {
    launchPct: number;
    /** null when the deployer is unknown. */
    nowPct: number | null;
    /** Total sold / sent away / bought since the moves we have seen. */
    soldPct: number;
    sentPct: number;
    boughtPct: number;
    lastSellAt: number | null;
    moves: DevMove[];
  };
  bundle: GroupNow;
  snipers: GroupNow;
  /** owner → % of supply held now, for every followed wallet (bundle and snipers). */
  holdings: Record<string, number>;
  points: WatchPoint[];
  /** Pool liquidity now in dollars (all pools), null when DexScreener didn't answer. */
  liquidity?: number | null;
  /** First funding of the biggest early wallets (read once per coin). */
  funding?: Funding | null;
};

type Key = string | { pubkey?: string };
const keyOf = (key: Key | undefined) => (typeof key === "string" ? key : (key?.pubkey ?? ""));

/** A getTransaction (jsonParsed) result plus its signature: only the parts read here. */
export type MoveTx = EarlyTx & {
  signature: string;
  meta?: (EarlyTx["meta"] & { preBalances?: number[]; postBalances?: number[]; fee?: number }) | null;
};

/**
 * Reads one transaction that touched the deployer's token account. Returns null when the
 * deployer's balance didn't change (or only by dust). `isWallet` tells people (on curve) from
 * pools and programs (off curve).
 */
export function classifyMove(tx: MoveTx, mint: string, deployer: string, supply: number, isWallet: (owner: string) => boolean): DevMove | null {
  if (!tx || tx.meta?.err) return null;
  const deltas = mintDeltas(tx, mint);
  const mine = deltas.get(deployer) ?? 0;
  const pct = supply > 0 ? (Math.abs(mine) / supply) * 100 : 0;
  if (mine === 0 || pct < DUST_PCT) return null;
  const at = tx.blockTime ? tx.blockTime * 1000 : null;
  const keys = tx.transaction?.message?.accountKeys ?? [];
  const index = keys.findIndex((key) => keyOf(key) === deployer);
  const pre = tx.meta?.preBalances?.[index];
  const post = tx.meta?.postBalances?.[index];
  // Lamports moved for the deployer, fee added back when they paid it (they are the first key).
  let lamports: number | null = index >= 0 && pre != null && post != null ? post - pre : null;
  if (lamports != null && index === 0) lamports += tx.meta?.fee ?? 0;
  const sol = lamports != null ? Math.abs(lamports) / 1e9 : null;
  if (mine > 0) return { sig: tx.signature, at, kind: "buy", pct, sol: sol && sol > 0.0001 ? sol : null, to: null };
  // Where did the coins go? Another person's wallet = a transfer; a pool, curve or a burn = a sell.
  let to: string | null = null;
  let toAmount = 0;
  for (const [owner, value] of deltas) {
    if (owner === deployer || value <= 0 || !isWallet(owner)) continue;
    if (value > toAmount) {
      to = owner;
      toAmount = value;
    }
  }
  const poolGot = [...deltas.entries()].some(([owner, value]) => value > 0 && !isWallet(owner));
  // A transfer when most of what left went to people and the deployer got no SOL for it.
  const transfer = to != null && toAmount >= Math.abs(mine) * 0.5 && !poolGot && !(lamports != null && lamports > 1_000_000);
  if (transfer) return { sig: tx.signature, at, kind: "transfer", pct, sol: null, to };
  return { sig: tx.signature, at, kind: "sell", pct, sol: sol && lamports != null && lamports > 0 ? sol : null, to: null };
}

/** Newest first, one row per signature, capped. */
export function mergeMoves(old: DevMove[], fresh: DevMove[]): DevMove[] {
  const bySig = new Map<string, DevMove>();
  for (const move of [...old, ...fresh]) bySig.set(move.sig, move);
  return [...bySig.values()].sort((a, b) => (b.at ?? 0) - (a.at ?? 0)).slice(0, MAX_MOVES);
}

/** Adds a point, one a minute at most (a newer read replaces the last point), two hours kept. */
export function addPoint(points: WatchPoint[], point: WatchPoint): WatchPoint[] {
  const kept = points.filter((row) => point.at - row.at < HISTORY_MS && row.at <= point.at);
  const last = kept[kept.length - 1];
  if (last && point.at - last.at < POINT_EVERY_MS && kept.length > 1) kept[kept.length - 1] = { ...point, at: last.at };
  else kept.push(point);
  return kept.slice(-150);
}

/** Held now minus held `ms` ago (negative = sold). null without a point that old. */
export function changeOver(points: WatchPoint[], field: "dev" | "bundle" | "snipers", ms: number, now: number): number | null {
  const last = points[points.length - 1];
  if (!last) return null;
  // The oldest point inside the window; needs to be at least a third of the window old to mean anything.
  const start = points.find((row) => now - row.at <= ms);
  if (!start || start === last || last.at - start.at < ms / 3) return null;
  return last[field] - start[field];
}

function group(rows: { owner: string; pct: number }[], held: Map<string, number | null>, supply: number): GroupNow {
  let nowAmount = 0;
  let exited = 0;
  for (const row of rows) {
    const amount = held.get(row.owner) ?? 0;
    nowAmount += amount ?? 0;
    if (!amount) exited += 1;
  }
  return {
    wallets: rows.length,
    launchPct: rows.reduce((sum, row) => sum + row.pct, 0),
    nowPct: supply > 0 ? (nowAmount / supply) * 100 : 0,
    exited,
  };
}

/**
 * Builds the watch from a fresh read. `held` maps owner → tokens now (0 or null = nothing).
 * `prev` is the last saved watch for this coin (keeps moves and history).
 */
export function buildWatch(input: {
  mint: string;
  scan: LaunchScan | null;
  deployer: string | null;
  supply: number;
  held: Map<string, number | null>;
  moves: DevMove[];
  prev: RugWatch | null;
  now: number;
  liquidity?: number | null;
  funding?: Funding | null;
}): RugWatch {
  const { scan, supply, held, now } = input;
  const bundleRows = scan?.bundle ?? [];
  const sniperRows = scan?.snipers ?? [];
  const bundle = group(bundleRows, held, supply);
  const snipers = group(sniperRows, held, supply);
  const devAmount = input.deployer ? (held.get(input.deployer) ?? 0) : null;
  const devNow = devAmount == null || supply <= 0 ? null : (devAmount / supply) * 100;
  const moves = mergeMoves(input.prev?.dev.moves ?? [], input.moves);
  const total = (kind: MoveKind) => moves.filter((move) => move.kind === kind).reduce((sum, move) => sum + move.pct, 0);
  const holdings: Record<string, number> = {};
  for (const row of [...bundleRows, ...sniperRows]) holdings[row.owner] = supply > 0 ? ((held.get(row.owner) ?? 0) / supply) * 100 : 0;
  const prevPoints = input.prev?.mint === input.mint ? input.prev.points : [];
  return {
    mint: input.mint,
    checkedAt: now,
    supply,
    deployer: input.deployer,
    dev: {
      launchPct: scan?.devPct ?? 0,
      nowPct: devNow,
      soldPct: total("sell"),
      sentPct: total("transfer"),
      boughtPct: total("buy"),
      lastSellAt: moves.find((move) => move.kind === "sell")?.at ?? null,
      moves,
    },
    bundle,
    snipers,
    holdings,
    points: addPoint(prevPoints, { at: now, dev: devNow ?? 0, bundle: bundle.nowPct, snipers: snipers.nowPct, liq: input.liquidity ?? null }),
    liquidity: input.liquidity ?? null,
    funding: input.funding ?? input.prev?.funding ?? null,
  };
}

/* ---------- reading the watch ---------- */

export type WatchRead = {
  flags: string[];
  notes: string[];
  /** Points off the Dev wallet part and the Launch part. */
  devMinus: number;
  launchMinus: number;
  /** Highest the total score may be. */
  cap: number | null;
  /** Dev + bundle + snipers, share of supply held now. */
  insiderPct: number;
  /** Share of supply the dev sold or sent away inside DEV_SELL_WINDOW_MS. */
  devRecentPct: number;
};

const pct = (value: number) => (value >= 10 ? `${value.toFixed(0)}%` : `${value.toFixed(1)}%`);

export function ago(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86_400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86_400)}d ago`;
}

/** What the live watch says: flags, notes and how much it should cost the safety score. */
export function readWatch(watch: RugWatch | null, now = Date.now()): WatchRead {
  const out: WatchRead = { flags: [], notes: [], devMinus: 0, launchMinus: 0, cap: null, insiderPct: 0, devRecentPct: 0 };
  if (!watch) return out;
  const capAt = (value: number) => {
    out.cap = out.cap == null ? value : Math.min(out.cap, value);
  };
  const recent = watch.dev.moves.filter((move) => move.kind !== "buy" && move.at != null && now - move.at <= DEV_SELL_WINDOW_MS);
  const recentSold = recent.filter((move) => move.kind === "sell");
  const recentSent = recent.filter((move) => move.kind === "transfer");
  out.devRecentPct = recent.reduce((sum, move) => sum + move.pct, 0);

  if (recentSold.length > 0) {
    const sold = recentSold.reduce((sum, move) => sum + move.pct, 0);
    out.flags.push("Dev selling");
    out.notes.push(`Dev sold ${pct(sold)} of supply, last ${ago(now - (recentSold[0].at ?? now))}`);
    out.devMinus += Math.min(40, 15 + sold * 3);
    // A dev selling right now is never "Safe".
    capAt(sold >= 5 ? 45 : 65);
  }
  if (recentSent.length > 0) {
    const sent = recentSent.reduce((sum, move) => sum + move.pct, 0);
    const wallets = new Set(recentSent.map((move) => move.to)).size;
    out.flags.push("Dev moving coins");
    out.notes.push(`Dev sent ${pct(sent)} to ${wallets} other wallet${wallets === 1 ? "" : "s"}`);
    out.devMinus += Math.min(35, 15 + sent * 2);
    capAt(sent >= 5 ? 45 : 65);
  }
  const devStart = Math.max(watch.dev.launchPct, watch.dev.soldPct + watch.dev.sentPct);
  if (watch.dev.nowPct != null && devStart >= 1 && watch.dev.nowPct < DUST_PCT && watch.dev.soldPct + watch.dev.sentPct > 0) {
    out.flags.push("Dev sold out");
    out.notes.push("Dev holds none of it now");
    out.devMinus += 10;
  } else if (watch.dev.nowPct != null && watch.dev.nowPct >= DUST_PCT) {
    out.notes.push(`Dev holds ${pct(watch.dev.nowPct)} now`);
  }

  for (const [field, name, flag] of [
    ["bundle", "Bundle", "Bundle dumping"],
    ["snipers", "Snipers", "Snipers dumping"],
  ] as const) {
    const now_ = watch[field];
    if (now_.wallets === 0) continue;
    const change = changeOver(watch.points, field, DUMP_WINDOW_MS, now);
    // Dumping: a fifth of what they held 15 min ago (and 2%+ of supply) sold inside the window.
    const before = change != null ? now_.nowPct - change : 0;
    if (change != null && -change >= 2 && -change >= before * 0.2) {
      out.flags.push(flag);
      out.notes.push(`${name} sold ${pct(-change)} of supply in the last 15 min`);
      out.launchMinus += Math.min(35, 10 + -change * 2);
      if (field === "bundle" && -change >= 5) capAt(45);
    }
    out.notes.push(
      now_.nowPct >= DUST_PCT
        ? `${name} hold ${pct(now_.nowPct)} now (got ${pct(now_.launchPct)}), ${now_.exited} of ${now_.wallets} out`
        : `${name} wallets are all out`,
    );
  }

  const drain = liquidityDrain(watch.points, now);
  if (drain) {
    out.flags.unshift("Liquidity drained");
    out.notes.unshift(`Liquidity fell ${Math.round(drain.share * 100)}% (${usd(drain.lost)}) in the last 15 min`);
    out.launchMinus += 45;
    capAt(20);
  }

  const links = readFunding(watch.funding ?? null, watch.deployer, watch.holdings, now);
  if (links.devFunded.length > 0) {
    const n = links.devFunded.length;
    out.flags.push("Dev-funded wallets");
    out.notes.push(`${n} early wallet${n === 1 ? " was" : "s were"} funded by the dev${links.devFundedPct >= DUST_PCT ? `, holding ${pct(links.devFundedPct)} now` : ""}`);
    out.launchMinus += Math.min(35, 15 + n * 4 + links.devFundedPct * 2);
    if (links.devFundedPct >= 5 || n >= 3) capAt(45);
  }
  const biggest = links.clusters[0];
  if (biggest) {
    out.flags.push("Linked wallets");
    out.notes.push(`${biggest.owners.length} early wallets share one funder${biggest.nowPct >= DUST_PCT ? `, holding ${pct(biggest.nowPct)} now` : ""}`);
    out.launchMinus += Math.min(25, 8 + biggest.owners.length * 2 + biggest.nowPct);
  }
  if (links.checked >= 4 && links.fresh / links.checked >= 0.6) {
    out.notes.push(`${links.fresh} of ${links.checked} early wallets are brand new`);
    out.launchMinus += 8;
  }

  out.insiderPct = (watch.dev.nowPct ?? 0) + watch.bundle.nowPct + watch.snipers.nowPct;
  if (out.insiderPct >= 25) {
    out.flags.push(`Insiders hold ${Math.round(out.insiderPct)}%`);
    out.launchMinus += Math.min(25, (out.insiderPct - 20) * 0.8);
  }
  return out;
}

/** owner → % of supply now, for launchPart's "still held" maths (better than RugCheck's top 20). */
export function holdingsMap(watch: RugWatch | null): Map<string, number> | null {
  if (!watch) return null;
  // Every followed wallet has a row, 0 when it sold out, so "out" reads as known.
  return new Map(Object.entries(watch.holdings));
}

const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(1)}K` : `$${Math.round(n)}`);

/** Liquidity now against the peak of the last 15 min. Returns the drop when it counts as drained. */
export function liquidityDrain(points: WatchPoint[], now: number): { share: number; lost: number; peak: number } | null {
  const last = points[points.length - 1];
  if (!last || last.liq == null) return null;
  let peak = 0;
  for (const row of points) if (now - row.at <= DUMP_WINDOW_MS && row.liq != null) peak = Math.max(peak, row.liq);
  const lost = peak - last.liq;
  if (peak <= 0 || lost < DRAIN_USD || lost / peak < DRAIN_SHARE) return null;
  return { share: lost / peak, lost, peak };
}

/**
 * The account that sent `wallet` its SOL in this transaction (the one whose balance fell the most),
 * or null when the wallet didn't receive SOL here.
 */
export function funderOf(tx: MoveTx | null, wallet: string): string | null {
  if (!tx || tx.meta?.err) return null;
  const keys = (tx.transaction?.message?.accountKeys ?? []).map(keyOf);
  const pre = tx.meta?.preBalances ?? [];
  const post = tx.meta?.postBalances ?? [];
  const me = keys.indexOf(wallet);
  if (me < 0 || (post[me] ?? 0) - (pre[me] ?? 0) <= 0) return null;
  let funder: string | null = null;
  let most = 0;
  keys.forEach((key, i) => {
    if (i === me) return;
    const lost = (pre[i] ?? 0) - (post[i] ?? 0);
    if (lost > most) {
      most = lost;
      funder = key;
    }
  });
  return funder;
}

export type FundingRead = {
  checked: number;
  fresh: number;
  devFunded: string[];
  devFundedPct: number;
  /** Groups of 3+ early wallets with the same funder (not the dev), biggest first. */
  clusters: { funder: string; owners: string[]; nowPct: number }[];
};

/** Who funded the early wallets: the dev, one shared funder, and how many are brand new. */
export function readFunding(funding: Funding | null, deployer: string | null, holdings: Record<string, number>, now = Date.now()): FundingRead {
  const out: FundingRead = { checked: 0, fresh: 0, devFunded: [], devFundedPct: 0, clusters: [] };
  if (!funding) return out;
  const anchor = funding.openAt ?? funding.checkedAt ?? now;
  const groups = new Map<string, string[]>();
  const busy = new Set(funding.busy ?? []);
  for (const row of funding.wallets) {
    out.checked += 1;
    if (!row.old && row.firstAt != null && anchor - row.firstAt <= FRESH_MS) out.fresh += 1;
    if (!row.funder || busy.has(row.funder)) continue;
    if (deployer && row.funder === deployer) {
      out.devFunded.push(row.owner);
      out.devFundedPct += holdings[row.owner] ?? 0;
      continue;
    }
    groups.set(row.funder, [...(groups.get(row.funder) ?? []), row.owner]);
  }
  out.clusters = [...groups.entries()]
    .filter(([, owners]) => owners.length >= 3)
    .map(([funder, owners]) => ({ funder, owners, nowPct: owners.reduce((sum, owner) => sum + (holdings[owner] ?? 0), 0) }))
    .sort((a, b) => b.owners.length - a.owners.length || b.nowPct - a.nowPct);
  return out;
}

/* ---------- alerts ---------- */

/** Dev moves older than this aren't news by the time an alert would go out. */
export const ALERT_FRESH_MS = 15 * 60_000;
/** Dev moves smaller than this share of supply don't send an alert. */
export const ALERT_MIN_PCT = 0.5;

export type RugEvent = {
  /** Stable key, so each event is sent once (dev moves by signature, the rest per time bucket). */
  key: string;
  kind: "dev-sell" | "dev-transfer" | "drain" | "bundle-dump";
  title: string;
  body: string;
};

/** What a watch says is worth a push or Telegram alert right now. `symbol` names the coin. */
export function rugEvents(watch: RugWatch | null, symbol: string, now = Date.now()): RugEvent[] {
  if (!watch) return [];
  const out: RugEvent[] = [];
  const devNow = watch.dev.nowPct != null ? ` · dev holds ${pct(watch.dev.nowPct)} now` : "";
  for (const move of watch.dev.moves) {
    if (move.kind === "buy" || move.at == null || now - move.at > ALERT_FRESH_MS || move.pct < ALERT_MIN_PCT) continue;
    if (move.kind === "sell") {
      out.push({
        key: `rug:dev:${move.sig}`,
        kind: "dev-sell",
        title: `${symbol} dev sold ${pct(move.pct)} of supply`,
        body: `${move.sol ? `Got ${move.sol.toFixed(2)} SOL` : "Sold into the pool"}${devNow}`,
      });
    } else {
      out.push({
        key: `rug:dev:${move.sig}`,
        kind: "dev-transfer",
        title: `${symbol} dev moved ${pct(move.pct)} of supply`,
        body: `Sent to ${move.to ? `${move.to.slice(0, 4)}…${move.to.slice(-4)}` : "another wallet"}, often a step before selling${devNow}`,
      });
    }
  }
  const drain = liquidityDrain(watch.points, now);
  if (drain) {
    out.push({
      key: `rug:lp:${watch.mint}:${Math.floor(now / (6 * 3_600_000))}`,
      kind: "drain",
      title: `${symbol} liquidity drained`,
      body: `Liquidity fell ${Math.round(drain.share * 100)}% (${usd(drain.lost)}) in 15 min. Possible rug.`,
    });
  }
  const change = changeOver(watch.points, "bundle", DUMP_WINDOW_MS, now);
  const before = change != null ? watch.bundle.nowPct - change : 0;
  if (watch.bundle.wallets > 0 && change != null && -change >= 2 && -change >= before * 0.2) {
    out.push({
      key: `rug:dump:${watch.mint}:${Math.floor(now / 3_600_000)}`,
      kind: "bundle-dump",
      title: `${symbol} bundle wallets are dumping`,
      body: `Sold ${pct(-change)} of supply in 15 min · they hold ${pct(watch.bundle.nowPct)} now`,
    });
  }
  return out;
}
