/**
 * Following pump.fun and Fomo traders: pure rules for the copy.top trade feed. No I/O, tested with
 * node --test.
 *
 * One `/v1/trades?traders=a,b,c` call covers up to 25 traders, and all of MemeTrack shares it, so
 * the number of calls doesn't grow with the number of people copying. Trades can show up in the feed
 * a little after they happened, so each read looks back over the last two minutes again and a
 * trader's cursor remembers what was already handled.
 */
import type { TapeTrade } from "./platform-profile-core.ts";

/** copy.top takes at most this many traders in one call, and answers with at most this many trades. */
export const FEED_TRADERS = 25;
export const FEED_ROWS = 30;
/** One shared read this often: 2 calls a minute, 2,880 a day (the free key allows 60 and 5,000). */
export const FEED_EVERY_MS = 30_000;
/** Calls one read may use when a page comes back full and has to be split. */
export const FEED_CALLS = 5;
/** How late a trade may appear in the feed and still be picked up. */
export const FEED_OVERLAP_MS = 2 * 60_000;

// ---------------------------------------------------------------- a trader's cursor

export type FeedCursor = {
  /** Following started here: nothing from before it is ever copied. */
  from: number;
  /** Trades already handled in the look-back window: ref → time. */
  seen: Record<string, number>;
};

/** Null when this trader hasn't been read before. Also reads the older cursor, a plain time. */
export function readFeedCursor(text: string): FeedCursor | null {
  if (/^\d+$/.test(text)) return { from: Number(text), seen: {} };
  try {
    const raw = JSON.parse(text) as { from?: unknown; seen?: unknown } | null;
    if (!raw || typeof raw.from !== "number" || !Number.isFinite(raw.from)) return null;
    const seen: Record<string, number> = {};
    if (raw.seen && typeof raw.seen === "object") for (const [ref, time] of Object.entries(raw.seen)) if (typeof time === "number") seen[ref] = time;
    return { from: raw.from, seen };
  } catch {
    return null;
  }
}

/** Read this trader's trades after this time. `freshMs` = how old a trade may be and still be copied. */
export function feedSince(cursor: FeedCursor, now: number, freshMs: number) {
  const last = Math.max(cursor.from, ...Object.values(cursor.seen));
  return Math.max(cursor.from, last - FEED_OVERLAP_MS, now - freshMs);
}

/** The trades not handled yet, and the cursor to save. `trades` are the ones after `since`. */
export function takeFresh(cursor: FeedCursor, trades: TapeTrade[], since: number): { fresh: TapeTrade[]; next: FeedCursor } {
  const fresh = trades.filter((trade) => trade.time > since && !(trade.ref in cursor.seen));
  const seen: Record<string, number> = {};
  const all = [...Object.entries(cursor.seen), ...fresh.map((trade) => [trade.ref, trade.time] as const)];
  const last = Math.max(cursor.from, ...all.map(([, time]) => time));
  for (const [ref, time] of all) if (time > last - FEED_OVERLAP_MS) seen[ref] = time;
  return { fresh, next: { from: cursor.from, seen } };
}

// ---------------------------------------------------------------- is it working

/**
 * off = no key on the server; waiting = nothing read yet; ok = the last read worked;
 * bad-key / limited / down = why the last read failed.
 */
export type FeedStatus = "off" | "waiting" | "ok" | "bad-key" | "limited" | "down";
export type CopyFeed = { status: FeedStatus; /** Last read that worked (ms). */ readAt: number | null };

export const FEED_OFF: CopyFeed = { status: "off", readAt: null };

export function feedStatusOf(httpStatus: number): FeedStatus {
  if (httpStatus >= 200 && httpStatus < 300) return "ok";
  if (httpStatus === 401 || httpStatus === 403) return "bad-key";
  return httpStatus === 429 ? "limited" : "down";
}

export function readFeedState(text: string | null | undefined): CopyFeed {
  try {
    const raw = JSON.parse(text || "null") as { status?: unknown; readAt?: unknown } | null;
    const status = raw?.status;
    if (status !== "ok" && status !== "bad-key" && status !== "limited" && status !== "down") return { status: "waiting", readAt: null };
    return { status, readAt: typeof raw?.readAt === "number" ? raw.readAt : null };
  } catch {
    return { status: "waiting", readAt: null };
  }
}

/** Longer than this without a good read and copies are being missed. */
const QUIET_MS = 5 * 60_000;

/** One label and one sentence for people. `live` = copies are really happening. */
export function feedText(feed: CopyFeed, now: number): { live: boolean; label: string; detail: string } {
  const read = feed.readAt == null ? "" : ` Last read ${agoText(now - feed.readAt)}.`;
  switch (feed.status) {
    case "off":
      return { live: false, label: "Off", detail: "This site isn't connected to the pump.fun and Fomo trade feed yet, so these traders can't be copied by name." };
    case "waiting":
      return { live: false, label: "Starting", detail: "Waiting for the first read of their trades. It takes up to a minute." };
    case "bad-key":
      return { live: false, label: "Not working", detail: `The trade feed refused this site's key, so nothing is being copied.${read}` };
    case "limited":
      return { live: false, label: "Paused", detail: `The trade feed's call limit is used up. Copying picks up again by itself.${read}` };
    case "down":
      return { live: false, label: "Not answering", detail: `The trade feed isn't answering. MemeTrack keeps trying.${read}` };
    default:
      return feed.readAt != null && now - feed.readAt > QUIET_MS
        ? { live: false, label: "Quiet", detail: `Their trades haven't been read for a while.${read} It starts again while your desk is open.` }
        : { live: true, label: "Live", detail: `Their trades are read about every 30 seconds.${read}` };
  }
}

function agoText(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 90) return `${s}s ago`;
  const m = Math.round(s / 60);
  return m < 90 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
}
