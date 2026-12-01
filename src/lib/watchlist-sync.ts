import { useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import { changeWatchlist, getWatchlist } from "@/lib/watchlist";
import { diffWatch, sameWatch } from "@/lib/watchlist-core";

const mergedKey = (userId: string) => `mt-watch-merged:${userId}`;
const POLL_MS = 60_000;

/**
 * Keep the desk's starred coins in step with the account.
 *
 * - First sign-in on this device: this device's stars are added to the
 *   account's (nothing is dropped), then the merged list is shown.
 * - Later: the account is the source of truth. Starring or unstarring sends
 *   just that change, and the list is re-read when the tab comes back into
 *   view and once a minute, so a star on your phone shows up on your laptop.
 * - Signed out: stars stay on this device only, as before.
 */
export function useWatchlistSync(
  userId: string | null,
  ready: boolean,
  watch: string[],
  setWatch: Dispatch<SetStateAction<string[]>>,
) {
  const server = useRef<string[] | null>(null);
  const watchRef = useRef(watch);
  const inflight = useRef(false);
  watchRef.current = watch;

  // Load (and on a device's first sign-in, merge) when the account is known.
  useEffect(() => {
    server.current = null;
    if (!userId || !ready) return;
    let cancel = false;
    const firstTime = (() => {
      try {
        return localStorage.getItem(mergedKey(userId)) !== "1";
      } catch {
        return true;
      }
    })();
    const load = firstTime
      ? changeWatchlist({ data: { add: watchRef.current, remove: [] } })
      : getWatchlist();
    load
      .then((res) => {
        if (cancel) return;
        try {
          localStorage.setItem(mergedKey(userId), "1");
        } catch {
          /* private mode: we merge again next time, which is harmless */
        }
        server.current = res.ids;
        setWatch(res.ids);
      })
      .catch(() => undefined);
    return () => {
      cancel = true;
    };
  }, [userId, ready, setWatch]);

  // Push local stars/unstars as a change.
  useEffect(() => {
    if (!userId || !ready || server.current == null || inflight.current) return;
    if (sameWatch(server.current, watch)) return;
    const timer = window.setTimeout(() => {
      const base = server.current;
      if (!base) return;
      const sent = watchRef.current;
      const change = diffWatch(base, sent);
      if (!change.add.length && !change.remove.length) return;
      inflight.current = true;
      changeWatchlist({ data: change })
        .then((res) => {
          server.current = res.ids;
          // Only take the server's list if nothing changed here meanwhile;
          // otherwise the next pass sends the newer change on top.
          if (sameWatch(watchRef.current, sent)) setWatch(res.ids);
          else setWatch((current) => [...current]);
        })
        .catch(() => {
          // Leave the star on this device; the next change or refresh retries.
        })
        .finally(() => {
          inflight.current = false;
        });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [userId, ready, watch, setWatch]);

  // Pick up changes made on other devices.
  useEffect(() => {
    if (!userId || !ready) return;
    const refresh = () => {
      if (document.visibilityState !== "visible" || server.current == null || inflight.current) return;
      if (!sameWatch(server.current, watchRef.current)) return; // a local change is on its way
      getWatchlist()
        .then((res) => {
          if (inflight.current || server.current == null || !sameWatch(server.current, watchRef.current)) return;
          server.current = res.ids;
          setWatch(res.ids);
        })
        .catch(() => undefined);
    };
    const timer = window.setInterval(refresh, POLL_MS);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [userId, ready, setWatch]);
}
