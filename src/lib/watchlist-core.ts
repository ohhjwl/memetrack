/** Pure watchlist rules, shared by the server function, the desk and tests. */

export const WATCH_MAX = 200;
const ID_RE = /^[a-z0-9-]{2,20}:[A-Za-z0-9]{20,64}$/;

/** Keep only well-formed "chain:address" ids, first occurrence wins, capped. */
export function cleanWatchIds(value: unknown, max = WATCH_MAX): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || !ID_RE.test(item) || seen.has(item)) continue;
    seen.add(item);
    out.push(item);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Apply a change to a saved list: drop `remove`, then append any `add` not
 * already there, keeping existing order. Adds past the cap are dropped.
 */
export function applyWatchChange(base: string[], add: string[], remove: string[], max = WATCH_MAX): string[] {
  const gone = new Set(remove);
  const next = base.filter((id) => !gone.has(id));
  const have = new Set(next);
  for (const id of add) {
    if (next.length >= max) break;
    if (have.has(id) || gone.has(id)) continue;
    have.add(id);
    next.push(id);
  }
  return next;
}

/** What to send so the server's list becomes `local`. */
export function diffWatch(server: string[], local: string[]): { add: string[]; remove: string[] } {
  const s = new Set(server);
  const l = new Set(local);
  return { add: local.filter((id) => !s.has(id)), remove: server.filter((id) => !l.has(id)) };
}

export const sameWatch = (a: string[], b: string[]) => a.length === b.length && a.every((id, i) => id === b[i]);
