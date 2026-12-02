import { env } from "@/lib/env.server";
import {
  COPY_TOP_NOTE,
  copyTopUrl,
  emptyBoard,
  parseCopyTop,
  parseTracker,
  PLATFORM_SOURCE,
  trackerUrl,
  type CopyTopAnswer,
  type PlatformBoard,
  type PlatformId,
  type PlatformWindow,
  type TrackerAnswer,
} from "@/lib/platform-board-core";

/** Provider boards move slowly (copy.top caches up to a minute); 3 minutes keeps us well inside free limits. */
const TTL_MS = 3 * 60_000;
/** On a provider outage, keep showing the last good board for up to an hour. */
const STALE_MS = 60 * 60_000;

const cache = new Map<string, { at: number; board: PlatformBoard }>();
const inflight = new Map<string, Promise<PlatformBoard>>();

async function getJson<T>(url: string, headers: Record<string, string> = {}, timeoutMs = 9000): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { accept: "application/json", ...headers },
    });
    if (!res.ok) throw new Error(`Request failed (${res.status})`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

async function fromCopyTop(platform: PlatformId, window: PlatformWindow): Promise<PlatformBoard> {
  const key = env("COPYTOP_API_KEY");
  const headers: Record<string, string> = key ? { authorization: `Bearer ${key}` } : {};
  // Ask for the platform first. If that filter is refused or comes back empty,
  // take the mixed board and keep only rows tagged with this platform.
  let rows = await getJson<CopyTopAnswer>(copyTopUrl(platform, window, true), headers)
    .then((answer) => parseCopyTop(answer, platform))
    .catch(() => []);
  if (rows.length === 0) rows = parseCopyTop(await getJson<CopyTopAnswer>(copyTopUrl(platform, window, false), headers), platform);
  return { ...emptyBoard(platform, window, "ok"), rows, note: COPY_TOP_NOTE };
}

async function fromTracker(window: PlatformWindow): Promise<PlatformBoard> {
  const key = env("SOLANA_TRACKER_API_KEY");
  if (!key) return emptyBoard("axiom", window, "needs-key");
  const rows = parseTracker(await getJson<TrackerAnswer>(trackerUrl(window), { "x-api-key": key }));
  return {
    ...emptyBoard("axiom", window, "ok"),
    rows,
    note: "Realized P&L for wallets Solana Tracker tags as Axiom traders.",
  };
}

function load(platform: PlatformId, window: PlatformWindow) {
  return PLATFORM_SOURCE[platform].name === "Solana Tracker" ? fromTracker(window) : fromCopyTop(platform, window);
}

/** One shared fetch per platform and window for every visitor, with a stale fallback. */
export async function platformBoard(platform: PlatformId, window: PlatformWindow): Promise<PlatformBoard> {
  const id = `${platform}:${window}`;
  const hit = cache.get(id);
  const now = Date.now();
  if (hit && now - hit.at < TTL_MS) return hit.board;
  let pending = inflight.get(id);
  if (!pending) {
    pending = load(platform, window)
      .then((board) => {
        if (board.status === "ok") cache.set(id, { at: Date.now(), board });
        return board;
      })
      .finally(() => inflight.delete(id));
    inflight.set(id, pending);
  }
  try {
    return await pending;
  } catch {
    if (hit && now - hit.at < STALE_MS) return hit.board;
    return emptyBoard(platform, window, "unavailable");
  }
}
