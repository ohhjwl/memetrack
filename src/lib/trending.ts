import { createServerFn } from "@tanstack/react-start";
import { loadTrending, type Token } from "@/lib/market";
import { memo } from "@/lib/upstream";

/**
 * The desk's trending list, built once on the server for every visitor (DexScreener boosts +
 * profiles, then a token lookup per chain: two round trips) and kept 20 s, with the CDN in front.
 * The browser shows its last copy from this device straight away, then asks the server, and
 * only builds the list itself if the server can't answer.
 */

const TTL_MS = 20_000;
/** On a DexScreener outage, keep serving the last list for this long. */
const STALE_MS = 10 * 60_000;

export function sharedTrending(): Promise<Token[]> {
  return memo("trending", TTL_MS, STALE_MS, async () => {
    const rows = await loadTrending();
    // An empty answer is a failed answer: don't let it replace a good list.
    if (!rows.length) throw new Error("No trending coins came back");
    return rows;
  });
}

export const loadTrendingShared = createServerFn({ method: "GET" }).handler(async () => {
  const { cdnCache } = await import("./edge-cache.server");
  cdnCache(15, 60);
  return sharedTrending();
});

/* ---------- browser ---------- */

const DEVICE_KEY = "mt-trending-cache";
/** A device copy older than this isn't shown even as a placeholder. */
const DEVICE_MAX_AGE_MS = 30 * 60_000;

/** The last list this device saw, for an instant first paint. Null if none or too old. */
export function cachedTrending(): Token[] | null {
  try {
    const raw = localStorage.getItem(DEVICE_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as { at?: number; rows?: Token[] };
    if (!saved?.at || Date.now() - saved.at > DEVICE_MAX_AGE_MS) return null;
    return Array.isArray(saved.rows) && saved.rows.length ? saved.rows : null;
  } catch {
    return null;
  }
}

function remember(rows: Token[]) {
  try {
    localStorage.setItem(DEVICE_KEY, JSON.stringify({ at: Date.now(), rows }));
  } catch {
    /* storage full or blocked: no device copy */
  }
}

function withTimeout<T>(job: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms);
    job.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** Server first (shared + CDN cached), then DexScreener straight from the browser. */
export async function loadTrendingFast(): Promise<Token[]> {
  let rows: Token[] = [];
  try {
    rows = await withTimeout(loadTrendingShared(), 7_000);
  } catch {
    rows = [];
  }
  if (!rows.length) rows = await loadTrending();
  if (rows.length) remember(rows);
  return rows;
}
