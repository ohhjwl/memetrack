import { useEffect, useRef } from "react";
import { useServerFn } from "@tanstack/react-start";
import type { Book } from "@/lib/paper";
import { fillsToSync, MAX_FILL_AGE_MS, MAX_SYNC_BATCH, type SyncFill } from "@/lib/leaderboard-core";
import { resetPaperLedger, syncPaperFills } from "@/lib/leaderboard";

const OUTBOX = "mt-paper-outbox";

function readOutbox(): SyncFill[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(OUTBOX) || "[]") as unknown;
    return Array.isArray(parsed) ? (parsed as SyncFill[]).filter((fill) => fill && typeof fill.id === "string") : [];
  } catch {
    return [];
  }
}

function writeOutbox(fills: SyncFill[]) {
  try {
    if (fills.length) localStorage.setItem(OUTBOX, JSON.stringify(fills.slice(-200)));
    else localStorage.removeItem(OUTBOX);
  } catch {
    /* storage blocked: the in-memory queue still sends */
  }
}

/**
 * Mirror new paper fills to the server ledger that powers the leaderboard.
 * The browser book stays the source for the desk; the server re-prices each
 * fill itself. Fills wait in a small outbox while offline and are retried.
 *
 * `ready` should be true once the stored book has loaded and the user is
 * signed in, so a book restored from storage isn't mistaken for new trades.
 */
export function usePaperSync(book: Book, ready: boolean, onSynced?: () => void) {
  const send = useServerFn(syncPaperFills);
  const wipe = useServerFn(resetPaperLedger);
  const prev = useRef<Book | null>(null);
  const queue = useRef<SyncFill[]>([]);
  const busy = useRef(false);
  const synced = useRef(onSynced);
  synced.current = onSynced;

  const flush = useRef<() => void>(() => {});
  flush.current = () => {
    if (busy.current || !queue.current.length) return;
    const now = Date.now();
    queue.current = queue.current.filter((fill) => !(fill.time > 0 && now - fill.time > MAX_FILL_AGE_MS));
    writeOutbox(queue.current);
    const batch = queue.current.slice(0, MAX_SYNC_BATCH);
    if (!batch.length) return;
    busy.current = true;
    void send({ data: batch })
      .then((result) => {
        const done = new Set([...result.accepted, ...result.skipped.map((row) => row.id)]);
        queue.current = queue.current.filter((fill) => !done.has(fill.id));
        writeOutbox(queue.current);
        if (result.accepted.length) synced.current?.();
      })
      .catch(() => {
        /* offline or signed out: keep the outbox and retry later */
      })
      .finally(() => {
        busy.current = false;
        if (queue.current.length && queue.current.length !== batch.length) flush.current();
      });
  };

  useEffect(() => {
    if (!ready) return;
    if (!prev.current) {
      prev.current = book;
      queue.current = readOutbox();
      flush.current();
      return;
    }
    if (prev.current === book) return;
    const fresh = fillsToSync(prev.current, book);
    prev.current = book;
    if (!fresh.length) return;
    queue.current = [...queue.current, ...fresh];
    writeOutbox(queue.current);
    flush.current();
  }, [book, ready]);

  useEffect(() => {
    if (!ready) return;
    const id = window.setInterval(() => flush.current(), 30_000);
    const online = () => flush.current();
    window.addEventListener("online", online);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("online", online);
    };
  }, [ready]);

  /** Reset the server record too, and drop anything still queued. */
  return {
    reset: () => {
      queue.current = [];
      writeOutbox([]);
      return wipe().then(() => synced.current?.());
    },
  };
}
