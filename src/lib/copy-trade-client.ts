import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { answerCopyPrompt, deleteCopyRule, getCopyState, saveCopyRule, syncCopy, type CopyState } from "@/lib/copy-trade";
import { FEED_OFF, type CopyFeed } from "@/lib/copy-feed-core";
import type { CopyRule, CopyTrade, RuleInput } from "@/lib/copy-trade-core";

const APPLIED = "mt-copy-applied";
const POLL_MS = 6_000;
const HIDDEN_POLL_MS = 30_000;

function readApplied(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(APPLIED) || "[]") as unknown;
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string").slice(0, 300) : [];
  } catch {
    return [];
  }
}

function writeApplied(ids: string[]) {
  try {
    localStorage.setItem(APPLIED, JSON.stringify(ids.slice(0, 300)));
  } catch {
    /* storage blocked: worst case a copy shows twice on this device */
  }
}

/**
 * Copy trading for the signed-in trader. Rules and copies live on the server;
 * while the desk is open this asks the server to read the copied sources every
 * few seconds, hands each new paper copy to `onPaperFill` once (so this device's
 * paper book mirrors it), and exposes wallet prompts waiting for approval.
 */
export function useCopyTrading(enabled: boolean, onPaperFill: (trade: CopyTrade) => boolean) {
  const sync = useServerFn(syncCopy);
  const load = useServerFn(getCopyState);
  const save = useServerFn(saveCopyRule);
  const remove = useServerFn(deleteCopyRule);
  const answer = useServerFn(answerCopyPrompt);
  const [rules, setRules] = useState<CopyRule[]>([]);
  const [trades, setTrades] = useState<CopyTrade[]>([]);
  const [feed, setFeed] = useState<CopyFeed>(FEED_OFF);
  const [ready, setReady] = useState(false);
  const fill = useRef(onPaperFill);
  fill.current = onPaperFill;
  const busy = useRef(false);

  const take = useCallback((next: CopyState) => {
    setRules(next.rules);
    setTrades(next.trades);
    setFeed(next.feed);
    setReady(true);
    const applied = readApplied();
    const seen = new Set(applied);
    const fresh = next.trades.filter((trade) => trade.mode === "paper" && trade.status === "filled" && trade.fillPrice && !seen.has(trade.id)).reverse();
    if (!fresh.length) return;
    const done: string[] = [];
    for (const trade of fresh) if (fill.current(trade)) done.push(trade.id);
    if (done.length) writeApplied([...done, ...applied]);
  }, []);

  const refresh = useCallback(
    (quiet = false) => {
      if (!enabled || busy.current) return;
      busy.current = true;
      // With no rules there is nothing to read; a plain load is cheaper.
      void (quiet ? load() : sync())
        .then(take)
        .catch(() => {
          /* offline or signed out: next tick */
        })
        .finally(() => {
          busy.current = false;
        });
    },
    [enabled, load, sync, take],
  );

  const hasRules = rules.some((rule) => rule.enabled);
  useEffect(() => {
    if (!enabled) {
      setRules([]);
      setTrades([]);
      setReady(false);
      return;
    }
    refresh(true);
  }, [enabled, refresh]);

  useEffect(() => {
    if (!enabled || !hasRules) return;
    let timer = 0;
    const tick = () => {
      refresh();
      timer = window.setTimeout(tick, document.visibilityState === "visible" ? POLL_MS : HIDDEN_POLL_MS);
    };
    timer = window.setTimeout(tick, 500);
    const wake = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", wake);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [enabled, hasRules, refresh]);

  return {
    rules,
    trades,
    feed,
    ready,
    pending: trades.filter((trade) => trade.status === "pending" && (!trade.expiresAt || trade.expiresAt > Date.now())),
    refresh,
    save: async (input: RuleInput): Promise<{ ok: true } | { ok: false; reason: string }> => {
      try {
        const result = await save({ data: input });
        if (!result.ok) return result;
        take(result);
        return { ok: true };
      } catch (err) {
        return { ok: false, reason: err instanceof Error && err.message ? err.message : "Couldn't reach the server. Try again." };
      }
    },
    remove: async (id: string) => take(await remove({ data: { id } })),
    answer: async (id: string, input: { answer: "sent" | "dismissed" | "failed"; signature?: string; price?: number; reason?: string }) =>
      take(await answer({ data: { id, ...input } })),
  };
}

export type CopyTrading = ReturnType<typeof useCopyTrading>;
