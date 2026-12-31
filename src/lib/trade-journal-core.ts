/**
 * Trade journal rules: notes and tags on trades, and which habits make or lose money.
 * Pure, so node --test can load it directly.
 *
 * A "trade" is one sell, the same unit the P&L calendar and Trading analytics use. Notes and tags
 * can sit on a buy or a sell; a sell also carries the tags of the buys it sold, so tagging "FOMO"
 * when you buy counts once you get out.
 *
 * Habits come from two places: the tags people pick, and patterns the fills show by themselves
 * (`spotHabits`): buying right after a loss, averaging down, oversized buys, time of day...
 */
import { fillKey, type AnalyticsSource, type AnalyzedTrade } from "./portfolio-analytics-core.ts";

export const MAX_TAGS = 8;
export const MAX_TAG_LENGTH = 24;
export const MAX_NOTE = 1000;
export const MAX_ENTRIES = 5000;
export const SAVE_BATCH = 50;
/** Fewer trades than this say nothing about a habit, so it never makes the headline. */
export const MIN_TRADES = 3;

export type JournalTrade = {
  side: "buy" | "sell";
  source: AnalyticsSource;
  tokenId: string;
  symbol: string;
  time: number;
  /** Dollars bought or sold. */
  usd: number;
  /** Sells only. */
  pnl: number | null;
  cost: number;
  holdMs: number | null;
  /** Keys of the buys a sell sold. */
  buys: string[];
  /** Spotted habits, or null when the entry was written from a list that doesn't know them yet. */
  spotted: string[] | null;
};

export type JournalEntry = {
  key: string;
  tags: string[];
  note: string;
  trade: JournalTrade | null;
  /** Browser clock, ms. The newest edit wins. */
  at: number;
};

export type JournalEntries = Record<string, JournalEntry>;

export const TAG_GROUPS: { label: string; tags: string[] }[] = [
  { label: "Why you got in", tags: ["Planned", "Breakout", "Bought the dip", "New launch", "Copied someone", "Callout or news"] },
  { label: "How you felt", tags: ["Patient", "FOMO", "Revenge", "Impulse", "Bored"] },
  { label: "How you got out", tags: ["Followed the plan", "Sold too early", "Held too long", "Panic sold"] },
];
const PRESETS = new Map(TAG_GROUPS.flatMap((group) => group.tags).map((tag) => [tag.toLowerCase(), tag]));

const str = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");
const finite = (value: unknown, fallback = 0) => (typeof value === "number" && Number.isFinite(value) ? value : fallback);

export const tagId = (tag: string) => tag.toLowerCase();

/** One tag, tidied: single spaces, no leading #, presets keep their own spelling. "" when empty. */
export function cleanTag(value: unknown): string {
  if (typeof value !== "string") return "";
  const text = [...value.replace(/\s+/g, " ").trim().replace(/^#+\s*/, "")].slice(0, MAX_TAG_LENGTH).join("").trim();
  return PRESETS.get(text.toLowerCase()) ?? text;
}

export function cleanTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out = new Map<string, string>();
  for (const item of value) {
    const tag = cleanTag(item);
    if (tag && !out.has(tagId(tag))) out.set(tagId(tag), tag);
    if (out.size >= MAX_TAGS) break;
  }
  return [...out.values()];
}

export const cleanNote = (value: unknown) => str(value, MAX_NOTE).replace(/\r\n/g, "\n").trim();

export function isFillKey(value: unknown): value is string {
  return typeof value === "string" && /^[pw]:[\x21-\x7e]{1,140}$/.test(value);
}

const cleanKeys = (value: unknown, max: number) => (Array.isArray(value) ? value.filter(isFillKey).slice(0, max) : []);

function cleanTrade(value: unknown): JournalTrade | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Partial<JournalTrade>;
  const tokenId = str(row.tokenId, 140);
  const time = finite(row.time);
  if (!tokenId || !(time > 0) || (row.side !== "buy" && row.side !== "sell")) return null;
  const pnl = row.side === "sell" && typeof row.pnl === "number" && Number.isFinite(row.pnl) ? row.pnl : null;
  return {
    side: row.side,
    source: row.source === "wallet" ? "wallet" : "paper",
    tokenId,
    symbol: str(row.symbol, 40) || "?",
    time,
    usd: Math.max(0, finite(row.usd)),
    pnl,
    cost: Math.max(0, finite(row.cost)),
    holdMs: typeof row.holdMs === "number" && row.holdMs >= 0 && Number.isFinite(row.holdMs) ? row.holdMs : null,
    buys: cleanKeys(row.buys, 60),
    spotted: Array.isArray(row.spotted) ? row.spotted.filter((id): id is string => typeof id === "string" && SPOTTED.has(id)) : null,
  };
}

/** Read an entry from storage, the browser or the database. Null when it isn't one. */
export function cleanEntry(value: unknown): JournalEntry | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Partial<JournalEntry>;
  if (!isFillKey(row.key)) return null;
  return { key: row.key, tags: cleanTags(row.tags), note: cleanNote(row.note), trade: cleanTrade(row.trade), at: Math.max(0, finite(row.at)) };
}

export const hasContent = (entry: Pick<JournalEntry, "tags" | "note"> | undefined) => Boolean(entry && (entry.tags.length || entry.note));

/** Nothing to keep: no words, and not a snapshot that lets a sell inherit its buy's tags. */
export const isBlank = (entry: JournalEntry) => !hasContent(entry) && !entry.trade?.buys.length;

/* ---------- sync ---------- */

export type JournalStore = { entries: JournalEntries; pending: string[] };

/**
 * The account's entries with this device's unsent edits on top. An entry the account doesn't have
 * and this device has nothing unsent for was removed elsewhere, so it goes here too.
 */
export function mergeEntries(remote: JournalEntry[], local: JournalStore): JournalStore {
  const entries: JournalEntries = {};
  for (const entry of remote) entries[entry.key] = entry;
  const pending: string[] = [];
  for (const key of local.pending) {
    const mine = local.entries[key];
    if (!mine) continue;
    if (entries[key] && entries[key].at > mine.at) continue;
    entries[key] = mine;
    pending.push(key);
  }
  return { entries, pending };
}

/* ---------- habits the fills show by themselves ---------- */

export type HabitInfo = {
  id: string;
  label: string;
  hint: string;
  /** Says how the trade ended, so it wins or loses by definition. Listed, never a headline. */
  outcome?: boolean;
};

export const REVENGE_MS = 15 * 60_000;
export const OVERSIZE = 2;

export const SPOTTED_HABITS: HabitInfo[] = [
  { id: "after-loss", label: "Bought right after a loss", hint: "First buy within 15 minutes of a losing sell" },
  { id: "avg-down", label: "Averaged down", hint: "Bought more of a coin below your average price" },
  { id: "oversize", label: "Double your usual size", hint: "At least twice your typical size up to then" },
  { id: "copied", label: "Copy trade", hint: "Opened by a copy rule" },
  { id: "sniped", label: "Launch sniper", hint: "Opened by a sniper rule" },
  { id: "night", label: "Bought at night", hint: "Midnight to 6 am, your time" },
  { id: "morning", label: "Bought in the morning", hint: "6 am to noon, your time" },
  { id: "afternoon", label: "Bought in the afternoon", hint: "Noon to 6 pm, your time" },
  { id: "evening", label: "Bought in the evening", hint: "6 pm to midnight, your time" },
  { id: "took-profit", label: "Take profit hit", hint: "Closed by a take profit order", outcome: true },
  { id: "stopped", label: "Stop loss hit", hint: "Closed by a stop loss order", outcome: true },
];
const SPOTTED = new Map(SPOTTED_HABITS.map((habit) => [habit.id, habit]));

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Which habits each trade shows, by the trade's fill key. Paper and wallet are read apart: a paper
 * loss doesn't make a wallet buy a revenge trade, and their sizes don't compare.
 */
export function spotHabits(trades: AnalyzedTrade[], hourOf: (time: number) => number = (time) => new Date(time).getHours()): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const source of ["paper", "wallet"] as const) {
    const own = trades.filter((trade) => trade.source === source).sort((a, b) => a.closedAt - b.closedAt);
    const losses = own.filter((trade) => trade.pnl < 0).map((trade) => trade.closedAt);
    // Each position's size once, however many sells it took to get out, in the order they opened.
    const sizes = new Map<string, { time: number; usd: number }>();
    const sizeOf = (trade: AnalyzedTrade) => trade.buys.reduce((sum, buy) => sum + buy.usd, 0);
    for (const trade of own) {
      const first = trade.buys[0];
      if (!first) continue;
      const prev = sizes.get(first.fill);
      sizes.set(first.fill, { time: first.time, usd: Math.max(prev?.usd ?? 0, sizeOf(trade)) });
    }
    const opened = [...sizes.values()];
    for (const trade of own) {
      const ids: string[] = [];
      const first = trade.buys[0];
      if (first) {
        if (losses.some((time) => time <= first.time && first.time - time <= REVENGE_MS)) ids.push("after-loss");
        let qty = 0;
        let cost = 0;
        for (const buy of trade.buys) {
          if (qty > 0 && buy.price < (cost / qty) * 0.99) {
            ids.push("avg-down");
            break;
          }
          if (buy.price > 0) {
            qty += buy.usd / buy.price;
            cost += buy.usd;
          }
        }
        const before = opened.filter((row) => row.time < first.time).map((row) => row.usd);
        if (before.length >= 5 && sizeOf(trade) >= median(before) * OVERSIZE) ids.push("oversize");
        if (trade.buys.some((buy) => buy.via === "copy" || buy.via === "wallet")) ids.push("copied");
        if (trade.buys.some((buy) => buy.via === "snipe")) ids.push("sniped");
        const hour = hourOf(first.time);
        ids.push(hour < 6 ? "night" : hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening");
      }
      if (trade.via === "tp") ids.push("took-profit");
      if (trade.via === "sl") ids.push("stopped");
      out.set(trade.fill, ids);
    }
  }
  return out;
}

/* ---------- the journal ---------- */

export type JournalRow = {
  key: string;
  trade: JournalTrade & { pnl: number };
  /** Tags on the sell itself. */
  own: string[];
  /** Tags carried over from its buys. */
  inherited: string[];
  /** Both, without repeats. */
  tags: string[];
  note: string;
  /** Notes written on its buys. */
  buyNotes: string[];
  spotted: string[];
};

const snapshot = (trade: AnalyzedTrade, spotted: string[]): JournalTrade & { pnl: number } => ({
  side: "sell",
  source: trade.source,
  tokenId: trade.tokenId,
  symbol: trade.symbol,
  time: trade.closedAt,
  usd: trade.proceeds,
  pnl: trade.pnl,
  cost: trade.cost,
  holdMs: trade.holdMs,
  buys: trade.buys.map((buy) => buy.fill).slice(0, 60),
  spotted,
});

function toRow(key: string, trade: JournalTrade & { pnl: number }, entries: JournalEntries): JournalRow {
  const entry = entries[key];
  const own = entry?.tags ?? [];
  const buys = trade.buys.map((id) => entries[id]).filter((row): row is JournalEntry => Boolean(row));
  const mine = new Set(own.map(tagId));
  const inherited = new Map<string, string>();
  for (const buy of buys) for (const tag of buy.tags) if (!mine.has(tagId(tag))) inherited.set(tagId(tag), tag);
  return {
    key,
    trade,
    own,
    inherited: [...inherited.values()],
    tags: [...own, ...inherited.values()],
    note: entry?.note ?? "",
    buyNotes: buys.map((buy) => buy.note).filter(Boolean),
    spotted: trade.spotted ?? [],
  };
}

export const isJournaled = (row: JournalRow) => row.tags.length > 0 || Boolean(row.note) || row.buyNotes.length > 0;

/**
 * Every closed trade, newest first: the ones this device can see, plus journaled ones it can't
 * (older than the paper book keeps, or made on another device) from their saved snapshot.
 */
export function journalRows(trades: AnalyzedTrade[], entries: JournalEntries, spotted: Map<string, string[]> = spotHabits(trades)): JournalRow[] {
  const rows = trades.map((trade) => toRow(trade.fill, snapshot(trade, spotted.get(trade.fill) ?? []), entries));
  const seen = new Set(rows.map((row) => row.key));
  for (const entry of Object.values(entries)) {
    const trade = entry.trade;
    if (!trade || trade.side !== "sell" || trade.pnl == null || seen.has(entry.key)) continue;
    const row = toRow(entry.key, { ...trade, pnl: trade.pnl }, entries);
    if (isJournaled(row)) rows.push(row);
  }
  return rows.sort((a, b) => b.trade.time - a.trade.time);
}

/**
 * Snapshots to save so journaled trades outlive the paper book's 200 fills: sells that carry a
 * buy's words but have no entry, and entries still missing what only the full list knows. They
 * keep an old edit time, so they can never beat something a person wrote on another device.
 */
export function missingSnapshots(rows: JournalRow[], entries: JournalEntries): JournalEntry[] {
  const out: JournalEntry[] = [];
  for (const row of rows) {
    if (!isJournaled(row)) continue;
    const entry = entries[row.key];
    if (entry?.trade?.spotted) continue;
    out.push(entry ? { ...entry, trade: row.trade } : { key: row.key, tags: [], note: "", trade: row.trade, at: row.trade.time });
  }
  return out;
}

export type HabitStat = {
  id: string;
  label: string;
  hint?: string;
  kind: "tag" | "spotted";
  outcome: boolean;
  trades: number;
  wins: number;
  winRate: number;
  pnl: number;
  avg: number;
  /** Average P&L of every other trade in the period, or null when there are none. */
  others: number | null;
};

/** Results per habit, most money made first. A trade counts under each habit it shows. */
export function habitStats(rows: JournalRow[], kind: "tag" | "spotted"): HabitStat[] {
  const total = rows.reduce((sum, row) => sum + row.trade.pnl, 0);
  const map = new Map<string, HabitStat>();
  for (const row of rows) {
    for (const name of kind === "tag" ? row.tags : row.spotted) {
      const id = kind === "tag" ? tagId(name) : name;
      const info = kind === "spotted" ? SPOTTED.get(id) : undefined;
      const stat: HabitStat = map.get(id) ?? {
        id,
        label: info?.label ?? name,
        hint: info?.hint,
        kind,
        outcome: Boolean(info?.outcome),
        trades: 0,
        wins: 0,
        winRate: 0,
        pnl: 0,
        avg: 0,
        others: null,
      };
      stat.trades += 1;
      stat.pnl += row.trade.pnl;
      if (row.trade.pnl > 0) stat.wins += 1;
      map.set(id, stat);
    }
  }
  for (const stat of map.values()) {
    const rest = rows.length - stat.trades;
    stat.winRate = (stat.wins / stat.trades) * 100;
    stat.avg = stat.pnl / stat.trades;
    stat.others = rest > 0 ? (total - stat.pnl) / rest : null;
  }
  return [...map.values()].sort((a, b) => b.pnl - a.pnl || b.trades - a.trades);
}

/**
 * The habit that made the most and the one that lost the most. Needs `MIN_TRADES` trades, and the
 * habit has to do better (or worse) than the rest of the trades: a habit on every trade says nothing.
 */
export function headlines(stats: HabitStat[]): { best: HabitStat | null; worst: HabitStat | null } {
  const fair = stats.filter((stat) => !stat.outcome && stat.trades >= MIN_TRADES && stat.others != null);
  const best = fair.filter((stat) => stat.pnl > 0 && stat.avg > (stat.others ?? 0)).sort((a, b) => b.pnl - a.pnl)[0] ?? null;
  const worst = fair.filter((stat) => stat.pnl < 0 && stat.avg < (stat.others ?? 0)).sort((a, b) => a.pnl - b.pnl)[0] ?? null;
  return { best, worst };
}

/** Tags this person made up themselves, most used first, for the picker. */
export function customTags(entries: JournalEntries, limit = 16): string[] {
  const count = new Map<string, { tag: string; n: number }>();
  for (const entry of Object.values(entries)) {
    for (const tag of entry.tags) {
      if (PRESETS.has(tagId(tag))) continue;
      const row = count.get(tagId(tag)) ?? { tag, n: 0 };
      row.n += 1;
      count.set(tagId(tag), row);
    }
  }
  return [...count.values()].sort((a, b) => b.n - a.n).slice(0, limit).map((row) => row.tag);
}

/** Does a row match the search box? Coin, tags and notes. */
export function matchesSearch(row: JournalRow, query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [row.trade.symbol, ...row.tags, row.note, ...row.buyNotes].some((text) => text.toLowerCase().includes(q));
}

/* ---------- what the editor opens on ---------- */

export type JournalTarget = { key: string; trade: JournalTrade };

type FillLike = { id: string; signature?: string; time: number; side: "buy" | "sell"; tokenId: string; symbol: string; usd: number };

/** Each fill as something to write about, in the same order. Sells get their P&L from `closed`. */
export function fillTargets(source: AnalyticsSource, fills: FillLike[], closed: AnalyzedTrade[]): JournalTarget[] {
  const sells = new Map(closed.map((trade) => [trade.fill, trade]));
  return fills.map((fill) => {
    const key = fillKey(source, fill);
    const trade = sells.get(key);
    if (trade) return { key, trade: { ...snapshot(trade, []), spotted: null } };
    return {
      key,
      trade: { side: fill.side, source, tokenId: fill.tokenId, symbol: fill.symbol, time: fill.time, usd: fill.usd, pnl: null, cost: fill.side === "buy" ? fill.usd : 0, holdMs: null, buys: [], spotted: null },
    };
  });
}

/** The entry a Save in the editor writes. Cleared words leave nothing behind unless a buy still speaks for the sell. */
export function editedEntry(target: JournalTarget, tags: string[], note: string, entries: JournalEntries, now = Date.now()): JournalEntry {
  const entry: JournalEntry = { key: target.key, tags: cleanTags(tags), note: cleanNote(note), trade: null, at: now };
  const old = entries[target.key]?.trade ?? null;
  if (hasContent(entry) || target.trade.buys.some((id) => hasContent(entries[id]))) entry.trade = target.trade.spotted ? target.trade : (old ?? target.trade);
  return entry;
}
