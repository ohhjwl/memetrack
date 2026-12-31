import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getJournal, saveJournal } from "@/lib/trade-journal";
import { cleanEntry, isBlank, mergeEntries, SAVE_BATCH, type JournalEntries, type JournalEntry, type JournalStore } from "@/lib/trade-journal-core";

/**
 * The trade journal for whoever is signed in.
 *
 * - Signed in: saved on the account (`trade_journal`) and cached per user on the device
 *   (`mt-journal:<userId>`), so it shows at once and unsent edits survive a reload or no signal.
 * - Signed out: on this device only (`mt-journal`). The first sign-in moves those entries over.
 */
const BASE_KEY = "mt-journal";
const RETRY_MS = 30_000;
const EMPTY: JournalStore = { entries: {}, pending: [] };

const keyFor = (userId: string | null) => (userId ? `${BASE_KEY}:${userId}` : BASE_KEY);

function readStore(key: string): JournalStore {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || "null") as Partial<JournalStore> | null;
    if (!raw || typeof raw !== "object") return EMPTY;
    const entries: JournalEntries = {};
    for (const value of Object.values(raw.entries ?? {})) {
      const entry = cleanEntry(value);
      if (entry) entries[entry.key] = entry;
    }
    return { entries, pending: Array.isArray(raw.pending) ? raw.pending.filter((id) => typeof id === "string" && id in entries) : [] };
  } catch {
    return EMPTY;
  }
}

function writeStore(key: string, store: JournalStore) {
  try {
    if (Object.keys(store.entries).length) localStorage.setItem(key, JSON.stringify(store));
    else localStorage.removeItem(key);
  } catch {
    /* storage full or blocked: the entries still save to the account */
  }
}

export type JournalApi = {
  entries: JournalEntries;
  /** The account copy is loaded (or nobody is signed in), so what's missing is really missing. */
  ready: boolean;
  /** Edits not on the account yet (no signal). Always 0 when signed out. */
  unsaved: number;
  /** The account holds as many entries as it can; new ones are not being kept. */
  full: boolean;
  put: (entries: JournalEntry[]) => void;
};

export function useTradeJournal(userId: string | null, meReady: boolean): JournalApi {
  const [store, setStore] = useState<JournalStore>(EMPTY);
  const [ready, setReady] = useState(false);
  const [full, setFull] = useState(false);
  const storeRef = useRef(store);
  const owner = useRef<string | null>(null);
  const loaded = useRef(false);
  const busy = useRef(false);

  const commit = useCallback((next: JournalStore) => {
    storeRef.current = next;
    writeStore(keyFor(owner.current), next);
    setStore(next);
  }, []);

  const flush = useCallback(async () => {
    const user = owner.current;
    if (!user || !loaded.current || busy.current) return;
    busy.current = true;
    try {
      while (owner.current === user && storeRef.current.pending.length) {
        const sent = storeRef.current.pending.slice(0, SAVE_BATCH).map((key) => storeRef.current.entries[key]);
        const res = await saveJournal({ data: { entries: sent } });
        if (owner.current !== user) return;
        setFull(res.full);
        const now = storeRef.current;
        // An entry edited again while it was on its way stays in the queue.
        const done = new Set(sent.filter((entry) => now.entries[entry.key] === entry).map((entry) => entry.key));
        const entries = { ...now.entries };
        for (const key of done) if (isBlank(entries[key])) delete entries[key];
        commit({ entries, pending: now.pending.filter((key) => !done.has(key)) });
      }
    } catch {
      /* offline: the queue is on the device and is tried again */
    } finally {
      busy.current = false;
    }
  }, [commit]);

  const load = useCallback(async () => {
    const user = owner.current;
    if (!user || busy.current) return;
    busy.current = true;
    try {
      const { entries } = await getJournal();
      if (owner.current !== user) return;
      loaded.current = true;
      commit(mergeEntries(entries, storeRef.current));
      setReady(true);
    } catch {
      /* the device copy still works; tried again on focus and by the timer */
    } finally {
      busy.current = false;
    }
    void flush();
  }, [commit, flush]);

  useEffect(() => {
    if (!meReady) return;
    owner.current = userId;
    loaded.current = false;
    setReady(!userId);
    let next = readStore(keyFor(userId));
    if (userId) {
      const guest = readStore(BASE_KEY);
      const moved = Object.values(guest.entries).filter((entry) => !next.entries[entry.key]);
      if (moved.length) {
        const entries = { ...next.entries };
        for (const entry of moved) entries[entry.key] = entry;
        next = { entries, pending: [...next.pending, ...moved.map((entry) => entry.key)] };
      }
    }
    commit(next);
    if (!userId) return;
    writeStore(BASE_KEY, EMPTY);
    void load();
    const retry = window.setInterval(() => {
      if (!loaded.current) void load();
      else if (storeRef.current.pending.length) void flush();
    }, RETRY_MS);
    const refresh = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    return () => {
      window.clearInterval(retry);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [userId, meReady, commit, load, flush]);

  const put = useCallback(
    (list: JournalEntry[]) => {
      if (!list.length) return;
      const now = storeRef.current;
      const entries = { ...now.entries };
      const pending = new Set(now.pending);
      for (const entry of list) {
        if (owner.current) {
          entries[entry.key] = entry;
          pending.add(entry.key);
        } else if (isBlank(entry)) delete entries[entry.key];
        else entries[entry.key] = entry;
      }
      commit({ entries, pending: [...pending] });
      void flush();
    },
    [commit, flush],
  );

  return useMemo(() => ({ entries: store.entries, ready, unsaved: store.pending.length, full, put }), [store, ready, full, put]);
}
