import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { loadTokensByIds, type Token } from "@/lib/market";
import { getWatchAlerts, removeWatchAlert, saveWatchAlert } from "@/lib/watch-alerts";
import type { WatchAlertRule } from "@/lib/watch-alerts-core";

const TOKENS_KEY = "mt-watch-tokens";
const RULES_KEY = (userId: string) => `mt-watch-alerts:${userId}`;
const REFRESH_MS = 30_000;

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: the in-memory copy still works.
  }
}

/**
 * Every starred coin as a Token, in the order it was starred. Coins in the
 * desk's list are used as they are; the rest (not trending right now) are
 * looked up on DexScreener every 30 s, and the last copy is kept on the device
 * so the Watchlist never shows a starred coin as missing.
 */
export function useWatchedTokens(watch: string[], tokens: Token[]): { list: Token[]; loading: boolean } {
  const [extra, setExtra] = useState<Record<string, Token>>({});
  const [loading, setLoading] = useState(false);
  const known = useMemo(() => new Map(tokens.map((token) => [token.id, token])), [tokens]);
  const missing = useMemo(() => watch.filter((id) => !known.has(id)), [watch, known]);
  const missingKey = missing.join(",");

  useEffect(() => {
    setExtra(readJson<Record<string, Token>>(TOKENS_KEY, {}));
  }, []);

  useEffect(() => {
    if (!missingKey) return;
    let stop = false;
    const ids = missingKey.split(",");
    const run = () => {
      if (document.visibilityState === "hidden") return;
      setLoading(true);
      loadTokensByIds(ids)
        .then((found) => {
          if (stop || !found.length) return;
          setExtra((current) => {
            const next = { ...current };
            for (const token of found) next[token.id] = token;
            // Keep the cache to starred coins only.
            const keep: Record<string, Token> = {};
            for (const id of ids) if (next[id]) keep[id] = next[id];
            writeJson(TOKENS_KEY, keep);
            return next;
          });
        })
        .finally(() => !stop && setLoading(false));
    };
    run();
    const timer = window.setInterval(run, REFRESH_MS);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, [missingKey]);

  const list = useMemo(
    () => watch.map((id) => known.get(id) ?? extra[id]).filter((token): token is Token => Boolean(token)),
    [watch, known, extra],
  );
  return { list, loading: loading && list.length < watch.length };
}

/** The account's per-coin alert rules, with optimistic save / remove. Signed out = none. */
export function useWatchAlerts(userId: string | null) {
  const [rules, setRules] = useState<Record<string, WatchAlertRule>>({});
  const userRef = useRef(userId);
  userRef.current = userId;

  useEffect(() => {
    if (!userId) {
      setRules({});
      return;
    }
    setRules(readJson<Record<string, WatchAlertRule>>(RULES_KEY(userId), {}));
    let stop = false;
    const load = () =>
      getWatchAlerts()
        .then((res) => {
          if (stop) return;
          const next: Record<string, WatchAlertRule> = {};
          for (const rule of res.rules) next[rule.tokenId] = rule;
          setRules(next);
          writeJson(RULES_KEY(userId), next);
        })
        .catch(() => undefined);
    void load();
    const onFocus = () => document.visibilityState === "visible" && void load();
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      stop = true;
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [userId]);

  const commit = useCallback((next: Record<string, WatchAlertRule>) => {
    setRules(next);
    if (userRef.current) writeJson(RULES_KEY(userRef.current), next);
  }, []);

  const save = useCallback(
    async (rule: WatchAlertRule) => {
      const before = rules;
      commit({ ...rules, [rule.tokenId]: rule });
      try {
        await saveWatchAlert({ data: rule });
      } catch (err) {
        commit(before);
        throw err;
      }
    },
    [rules, commit],
  );

  const remove = useCallback(
    async (tokenId: string) => {
      const before = rules;
      const next = { ...rules };
      delete next[tokenId];
      commit(next);
      try {
        await removeWatchAlert({ data: { tokenId } });
      } catch (err) {
        commit(before);
        throw err;
      }
    },
    [rules, commit],
  );

  return { rules, save, remove };
}
