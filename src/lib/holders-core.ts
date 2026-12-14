/**
 * Top holders and the dev wallet, pure rules (tested in holders-core.test.ts).
 *
 * The server (holders.server.ts) reads a coin's biggest holders on chain: on Solana the 20
 * largest token accounts (getTokenLargestAccounts, grouped by owner), on Base / BNB the top
 * holders GoPlus lists with each balance re-read live over RPC. This file decides what each
 * holder is (dev, bundle, sniper, dev-funded, linked, pool, burn, locker, exchange…), keeps a
 * short history of their share so the desk can say "top 10 sold 3% in the last hour", and
 * reads whether the dev wallet is holding, selling, moving coins away or sold out.
 *
 * On Solana the dev part comes from the live rug watch (rug-watch-core.ts), which already
 * follows every move of the deployer's coins; on EVM chains it comes from the creator's live
 * balance plus its Transfer logs. Nothing here touches the network.
 */

/* ---------- tags ---------- */

export type HolderTag =
  | "dev"
  | "bundle"
  | "sniper"
  | "dev-funded"
  | "linked"
  | "insider"
  | "pool"
  | "burn"
  | "locker"
  | "exchange"
  | "contract"
  | "new";

export const TAG_TEXT: Record<HolderTag, string> = {
  dev: "Dev",
  bundle: "Bundle",
  sniper: "Sniper",
  "dev-funded": "Dev-funded",
  linked: "Linked",
  insider: "Insider",
  pool: "Pool",
  burn: "Burn",
  locker: "Locked",
  exchange: "Exchange",
  contract: "Contract",
  new: "New",
};

/** Tags that mean "this holder is close to the team": counted together as insiders. */
export const INSIDER_TAGS: HolderTag[] = ["dev", "bundle", "sniper", "dev-funded", "linked", "insider"];
/** Tags that mean "not a trader": pools, burns, lockers, exchanges. Left out of the top 10 share. */
export const NOT_PEOPLE: HolderTag[] = ["pool", "burn", "locker", "exchange"];

const EXCHANGES = /\b(binance|coinbase|okx|okex|bybit|gate\.?io|gate|mexc|bitget|kucoin|kraken|htx|huobi|crypto\.com|bitmart|lbank|upbit|bithumb)\b/i;
const POOLS = /(uniswap|pancake|aerodrome|sushi|raydium|orca|meteora|pump\.?fun|pumpswap|bonding curve|curve|balancer|velodrome|baseswap|thena|biswap|camelot|trader ?joe|lfj|amm|pool|pair|lp\b|v2|v3|v4)/i;
const LOCKERS = /(lock|team\.finance|unicrypt|pinksale|streamflow|vesting|vault)/i;

const BURN_ADDRESSES = new Set([
  "0x0000000000000000000000000000000000000000",
  "0x000000000000000000000000000000000000dead",
  "1nc1nerator11111111111111111111111111111111",
]);

export function isBurnAddress(address: string): boolean {
  return BURN_ADDRESSES.has(address.toLowerCase()) || BURN_ADDRESSES.has(address);
}

/** A name from RugCheck's known accounts or a GoPlus tag, turned into a tag. */
export function tagFromName(name: string | null | undefined, type?: string | null): HolderTag | null {
  const text = `${name ?? ""} ${type ?? ""}`.trim();
  if (!text) return null;
  if (/burn|dead|incinerator/i.test(text)) return "burn";
  if (EXCHANGES.test(text)) return "exchange";
  if (LOCKERS.test(text)) return "locker";
  if (POOLS.test(text)) return "pool";
  return null;
}

/* ---------- holders ---------- */

/** One holder as read from chain, before tagging. `address` is the wallet (owner), not a token account. */
export type RawHolder = {
  address: string;
  /** Share of total supply, 0–100. */
  pct: number;
  /** Not a person's wallet: a program account (Solana, off curve) or a contract (EVM). */
  program: boolean;
  /** Name from RugCheck known accounts or the GoPlus tag. */
  name?: string | null;
  /** RugCheck: linked to other top holders. GoPlus: the locker flag. */
  insider?: boolean;
  locked?: boolean;
};

export type HolderRow = {
  address: string;
  pct: number;
  tags: HolderTag[];
  name: string | null;
  /** Counted as a trader (not a pool, burn, locker or exchange). */
  person: boolean;
  /** Share of supply bought (+) or sold (−) over `HolderBoard.window`; null without history. */
  change: number | null;
};

/** Who the launch check and the rug watch found. All sets hold wallet addresses. */
export type HolderContext = {
  dev: string | null;
  bundle?: Iterable<string>;
  snipers?: Iterable<string>;
  devFunded?: Iterable<string>;
  linked?: Iterable<string>;
};

const same = (a: string, b: string | null | undefined) => Boolean(b) && (a === b || a.toLowerCase() === (b as string).toLowerCase());

/** Tags each holder and merges rows for the same wallet. Sorted by share, biggest first. */
export function tagHolders(raw: RawHolder[], ctx: HolderContext): Omit<HolderRow, "change">[] {
  const lower = (values?: Iterable<string>) => new Set([...(values ?? [])].map((value) => value.toLowerCase()));
  const bundle = lower(ctx.bundle);
  const snipers = lower(ctx.snipers);
  const devFunded = lower(ctx.devFunded);
  const linked = lower(ctx.linked);
  const merged = new Map<string, RawHolder>();
  for (const row of raw) {
    if (!row.address || !(row.pct >= 0)) continue;
    const key = row.address.toLowerCase();
    const prev = merged.get(key);
    merged.set(key, prev ? { ...prev, pct: prev.pct + row.pct, name: prev.name ?? row.name, insider: prev.insider || row.insider } : { ...row });
  }
  const rows = [...merged.values()].map((row) => {
    const key = row.address.toLowerCase();
    const tags: HolderTag[] = [];
    if (same(row.address, ctx.dev)) tags.push("dev");
    if (bundle.has(key)) tags.push("bundle");
    if (snipers.has(key)) tags.push("sniper");
    if (devFunded.has(key)) tags.push("dev-funded");
    if (linked.has(key)) tags.push("linked");
    if (row.insider && !tags.some((tag) => INSIDER_TAGS.includes(tag))) tags.push("insider");
    const named = isBurnAddress(row.address) ? "burn" : row.locked ? "locker" : tagFromName(row.name);
    if (named) tags.push(named);
    else if (row.program && tags.length === 0) {
      // An unnamed program account is almost always a pool or bonding curve on Solana; on EVM
      // it can be anything, so it stays a plain contract.
      tags.push(row.address.startsWith("0x") ? "contract" : "pool");
    }
    const person = !tags.some((tag) => NOT_PEOPLE.includes(tag)) && !(row.program && !tags.includes("dev"));
    return { address: row.address, pct: row.pct, tags, name: row.name ?? null, person };
  });
  return rows.sort((a, b) => b.pct - a.pct);
}

/* ---------- history ---------- */

/** owner → % of supply at one moment. Only the top holders are kept. */
export type HolderSnap = { at: number; pcts: Record<string, number>; dev?: number | null };

/** Change is measured over this window. */
export const CHANGE_MS = 60 * 60_000;
/** Snapshots: one per 5 min for the last hour, one per 30 min back to 6 h. */
export const SNAP_FINE_MS = 5 * 60_000;
export const SNAP_COARSE_MS = 30 * 60_000;
export const SNAP_KEEP_MS = 6 * 3_600_000;
export const SNAP_HOLDERS = 25;

const round = (value: number) => Math.round(value * 10_000) / 10_000;

/** Adds a snapshot: replaces the last one if it is too recent, thins old ones, keeps 6 h. */
export function addSnap(snaps: HolderSnap[], rows: { address: string; pct: number }[], now: number, dev: number | null = null): HolderSnap[] {
  const pcts: Record<string, number> = {};
  for (const row of rows.slice(0, SNAP_HOLDERS)) pcts[row.address] = round(row.pct);
  const snap: HolderSnap = { at: now, pcts, dev: dev == null ? null : round(dev) };
  const kept = snaps.filter((row) => row.at <= now && now - row.at < SNAP_KEEP_MS);
  const last = kept[kept.length - 1];
  if (last && now - last.at < SNAP_FINE_MS && kept.length > 1) kept[kept.length - 1] = { ...snap, at: last.at };
  else kept.push(snap);
  // Older than an hour: one per half hour is enough.
  const out: HolderSnap[] = [];
  for (const row of kept) {
    const prev = out[out.length - 1];
    if (prev && now - row.at > CHANGE_MS && row.at - prev.at < SNAP_COARSE_MS) continue;
    out.push(row);
  }
  return out;
}

/** The snapshot to compare against: the oldest inside `ms`, if it is at least a third of `ms` old. */
export function baseSnap(snaps: HolderSnap[], ms: number, now: number): HolderSnap | null {
  const start = snaps.find((row) => now - row.at <= ms);
  if (!start || now - start.at < ms / 3) return null;
  return start;
}

/* ---------- the board ---------- */

export type DevState = "holding" | "selling" | "moved" | "sold-out" | "buying" | "launchpad" | "unknown";

export type DevActivity = {
  /** Transaction id (Solana signature / EVM tx hash). */
  sig: string;
  at: number | null;
  kind: "sell" | "transfer" | "buy" | "burn";
  pct: number;
  /** Native coin received on a Solana sell. */
  native: number | null;
  to: string | null;
};

export type DevRead = {
  address: string | null;
  state: DevState;
  /** One line in plain words for the card. */
  headline: string;
  nowPct: number | null;
  /** Highest share we know the dev had (at launch or since). */
  startPct: number | null;
  /** Change over the window (negative = sold or sent away). */
  change: number | null;
  /** Sold + sent inside the last 30 min. */
  recentOutPct: number;
  lastSellAt: number | null;
  moves: DevActivity[];
};

export type HolderBoard = {
  chain: string;
  address: string;
  checkedAt: number;
  /** "chain": read live from chain; "report": RugCheck / GoPlus list only (chain read failed). */
  source: "chain" | "report";
  totalHolders: number | null;
  rows: HolderRow[];
  /** How far back `change` looks, ms (0 = no history yet). */
  window: number;
  snaps: HolderSnap[];
  dev: DevRead;
};

/** A dev sell or transfer inside this window means "Selling" / "Moved coins". */
export const DEV_RECENT_MS = 30 * 60_000;
/** Share-of-supply moves smaller than this are dust. */
export const DUST = 0.05;

const pctText = (value: number) => (value >= 10 ? `${value.toFixed(0)}%` : value >= 1 ? `${value.toFixed(1)}%` : `${value.toFixed(2)}%`);

export function agoText(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86_400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86_400)}d ago`;
}

/**
 * What the dev wallet is doing. `moves` newest first. `change` is the dev's share now minus the
 * share at the start of the window (null without history). `launchpad`: the creator is a factory
 * contract (Clanker, four.meme…), so there is no dev wallet to follow.
 */
export function readDev(input: {
  address: string | null;
  nowPct: number | null;
  startPct?: number | null;
  change?: number | null;
  moves?: DevActivity[];
  launchpad?: boolean;
  now: number;
}): DevRead {
  const moves = [...(input.moves ?? [])].sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
  const recent = moves.filter((move) => (move.kind === "sell" || move.kind === "transfer") && move.at != null && input.now - move.at <= DEV_RECENT_MS);
  const recentOutPct = recent.reduce((sum, move) => sum + move.pct, 0);
  const lastSell = moves.find((move) => move.kind === "sell");
  const outTotal = moves.filter((move) => move.kind === "sell" || move.kind === "transfer").reduce((sum, move) => sum + move.pct, 0);
  const startPct = Math.max(input.startPct ?? 0, input.nowPct ?? 0, (input.nowPct ?? 0) + outTotal) || null;
  const base = { address: input.address, nowPct: input.nowPct, startPct, change: input.change ?? null, recentOutPct, lastSellAt: lastSell?.at ?? null, moves: moves.slice(0, 15) };
  if (input.launchpad) return { ...base, state: "launchpad", headline: "Launched from a launchpad contract, no dev wallet to follow" };
  if (!input.address) return { ...base, state: "unknown", headline: "Dev wallet not known yet" };
  if (input.nowPct == null) return { ...base, state: "unknown", headline: "Dev balance couldn't be read right now" };

  const soldNow = recent.filter((move) => move.kind === "sell");
  const sentNow = recent.filter((move) => move.kind === "transfer");
  const dropped = input.change != null && input.change <= -DUST;
  if (input.nowPct < DUST && ((startPct ?? 0) >= 1 || outTotal > 0)) {
    const when = lastSell?.at != null ? `, last sell ${agoText(input.now - lastSell.at)}` : "";
    return { ...base, state: "sold-out", headline: `Dev sold out${when}` };
  }
  if (soldNow.length > 0) {
    const sold = soldNow.reduce((sum, move) => sum + move.pct, 0);
    return { ...base, state: "selling", headline: `Dev sold ${pctText(sold)} of supply in the last 30 min, holds ${pctText(input.nowPct)}` };
  }
  if (sentNow.length > 0) {
    const sent = sentNow.reduce((sum, move) => sum + move.pct, 0);
    return { ...base, state: "moved", headline: `Dev sent ${pctText(sent)} to other wallets in the last 30 min, holds ${pctText(input.nowPct)}` };
  }
  // No move list (or none recent) but the balance fell: still selling, we just didn't see the tx.
  if (dropped) {
    return { ...base, state: "selling", headline: `Dev balance down ${pctText(-(input.change as number))} of supply in the last hour, holds ${pctText(input.nowPct)}` };
  }
  if (input.change != null && input.change >= DUST) return { ...base, state: "buying", headline: `Dev bought ${pctText(input.change)} more, holds ${pctText(input.nowPct)}` };
  if (input.nowPct < DUST) return { ...base, state: "holding", headline: "Dev holds none of it" };
  return { ...base, state: "holding", headline: `Dev holds ${pctText(input.nowPct)}, no sells seen` };
}

/** Builds the board from a fresh read and the last saved one (keeps the history). */
export function buildBoard(input: {
  chain: string;
  address: string;
  source: HolderBoard["source"];
  holders: RawHolder[];
  ctx: HolderContext;
  totalHolders: number | null;
  prev: HolderBoard | null;
  dev: Omit<Parameters<typeof readDev>[0], "now" | "change"> & { change?: number | null };
  now: number;
}): HolderBoard {
  const tagged = tagHolders(input.holders, input.ctx);
  const prevSnaps = input.prev && input.prev.address === input.address ? input.prev.snaps : [];
  const base = baseSnap(prevSnaps, CHANGE_MS, input.now);
  const rows: HolderRow[] = tagged.map((row) => {
    if (!base) return { ...row, change: null };
    const before = base.pcts[row.address];
    const tags = before == null && row.pct >= 0.5 && Object.keys(base.pcts).length >= 10 ? [...row.tags, "new" as const] : row.tags;
    return { ...row, tags, change: before == null ? null : round(row.pct - before) };
  });
  const devChange = input.dev.change !== undefined ? input.dev.change : base && base.dev != null && input.dev.nowPct != null ? round(input.dev.nowPct - base.dev) : null;
  const snaps = input.source === "chain" ? addSnap(prevSnaps, tagged, input.now, input.dev.nowPct) : prevSnaps;
  return {
    chain: input.chain,
    address: input.address,
    checkedAt: input.now,
    source: input.source,
    totalHolders: input.totalHolders,
    rows,
    window: base ? input.now - base.at : 0,
    snaps,
    dev: readDev({ ...input.dev, change: devChange, now: input.now }),
  };
}

/* ---------- reading the board ---------- */

export type BoardRead = {
  /** Top 10 traders (pools, burns, lockers, exchanges left out). */
  top10Pct: number;
  /** Everything in the list that isn't a trader. */
  parkedPct: number;
  insiderPct: number;
  insiders: number;
  /** Net change of the top 10 traders over the window (null without history). */
  top10Change: number | null;
  flags: string[];
  notes: string[];
};

/** Flags and one-line notes for the card and the ticket. */
export function readBoard(board: HolderBoard | null): BoardRead {
  const out: BoardRead = { top10Pct: 0, parkedPct: 0, insiderPct: 0, insiders: 0, top10Change: null, flags: [], notes: [] };
  if (!board) return out;
  const people = board.rows.filter((row) => row.person);
  const top = people.slice(0, 10);
  out.top10Pct = top.reduce((sum, row) => sum + row.pct, 0);
  out.parkedPct = board.rows.filter((row) => !row.person).reduce((sum, row) => sum + row.pct, 0);
  const insiders = board.rows.filter((row) => row.tags.some((tag) => INSIDER_TAGS.includes(tag)));
  out.insiders = insiders.length;
  out.insiderPct = insiders.reduce((sum, row) => sum + row.pct, 0);

  const dev = board.dev;
  if (dev.state === "selling") out.flags.push("Dev selling");
  else if (dev.state === "moved") out.flags.push("Dev moving coins");
  else if (dev.state === "sold-out") out.flags.push("Dev sold out");

  const changes = top.filter((row) => row.change != null);
  if (changes.length >= 3) {
    out.top10Change = changes.reduce((sum, row) => sum + (row.change as number), 0);
    const held = top.reduce((sum, row) => sum + row.pct, 0) - out.top10Change;
    if (out.top10Change <= -2 && -out.top10Change >= held * 0.15) {
      out.flags.push("Top holders selling");
      out.notes.push(`Top 10 sold ${pctText(-out.top10Change)} of supply in the last ${windowText(board.window)}`);
    } else if (out.top10Change >= 2) {
      out.notes.push(`Top 10 added ${pctText(out.top10Change)} of supply in the last ${windowText(board.window)}`);
    }
  }
  if (top[0] && top[0].pct >= 20) out.flags.push(`Top wallet ${Math.round(top[0].pct)}%`);
  if (out.top10Pct >= 50) out.flags.push(`Top 10 hold ${Math.round(out.top10Pct)}%`);
  if (out.insiders >= 2 && out.insiderPct >= 15) out.flags.push(`Insiders hold ${Math.round(out.insiderPct)}%`);
  return out;
}

export function windowText(ms: number) {
  if (ms >= 50 * 60_000) return "hour";
  return `${Math.max(1, Math.round(ms / 60_000))} min`;
}

/* ---------- EVM helpers ---------- */

export const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

/** 32-byte topic for an address. */
export function addressTopic(address: string): string {
  return `0x${address.toLowerCase().replace(/^0x/, "").padStart(64, "0")}`;
}

export function topicAddress(topic: string | undefined): string {
  return topic ? `0x${topic.slice(-40)}`.toLowerCase() : "";
}

export type TransferLog = { transactionHash?: string; blockNumber?: string; topics?: string[]; data?: string };

/**
 * Dev Transfer logs (from = dev) turned into moves. `isContract` tells pools and routers
 * (a send to one is a sell) from people (a transfer). `blockTime` maps a block number to ms.
 */
export function evmDevMoves(
  logs: TransferLog[],
  input: { dev: string; supplyRaw: bigint; isContract: (address: string) => boolean; blockTime: (block: number) => number | null },
): DevActivity[] {
  const byTx = new Map<string, DevActivity>();
  for (const log of logs) {
    if (!log.topics || log.topics[0] !== TRANSFER_TOPIC || topicAddress(log.topics[1]) !== input.dev.toLowerCase()) continue;
    const to = topicAddress(log.topics[2]);
    let amount = 0n;
    try {
      amount = BigInt(log.data && log.data !== "0x" ? log.data.slice(0, 66) : "0x0");
    } catch {
      amount = 0n;
    }
    if (input.supplyRaw <= 0n || amount <= 0n) continue;
    const pct = Number((amount * 1_000_000n) / input.supplyRaw) / 10_000;
    if (pct < DUST) continue;
    const sig = log.transactionHash ?? "";
    const block = Number.parseInt(log.blockNumber ?? "0", 16);
    const kind: DevActivity["kind"] = isBurnAddress(to) ? "burn" : input.isContract(to) ? "sell" : "transfer";
    const prev = byTx.get(sig);
    // One row per transaction: a sell that also pays a tax wallet stays one sell.
    if (prev) {
      prev.pct += pct;
      if (kind === "sell") prev.kind = "sell";
      continue;
    }
    byTx.set(sig, { sig, at: input.blockTime(block), kind, pct, native: null, to: kind === "transfer" ? to : null });
  }
  return [...byTx.values()].sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
}

/** Newest first, one per signature. */
export function mergeActivity(old: DevActivity[], fresh: DevActivity[], max = 15): DevActivity[] {
  const bySig = new Map<string, DevActivity>();
  for (const move of [...old, ...fresh]) if (move.sig) bySig.set(move.sig, move);
  return [...bySig.values()].sort((a, b) => (b.at ?? 0) - (a.at ?? 0)).slice(0, max);
}
