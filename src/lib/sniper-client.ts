import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { answerSnipePrompt, deleteSniperRule, getSniperState, pauseAllSnipers, saveSniperRule, syncSniper, type SniperState } from "@/lib/sniper";
import type { SnipeBuy, SnipeRule, SnipeRuleInput, SnipeUsage } from "@/lib/sniper-core";

const APPLIED = "mt-snipe-applied";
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
    /* storage blocked: worst case a snipe shows twice on this device */
  }
}

/**
 * Launch sniper for the signed-in trader. Rules and buys live on the server;
 * while the desk is open this asks the server to run them every few seconds,
 * hands each new paper buy to `onPaperFill` once (so this device's paper book
 * mirrors it), and exposes wallet prompts waiting for approval.
 */
export function useSniper(enabled: boolean, onPaperFill: (buy: SnipeBuy) => boolean) {
  const sync = useServerFn(syncSniper);
  const load = useServerFn(getSniperState);
  const save = useServerFn(saveSniperRule);
  const remove = useServerFn(deleteSniperRule);
  const pauseAll = useServerFn(pauseAllSnipers);
  const answer = useServerFn(answerSnipePrompt);
  const [rules, setRules] = useState<SnipeRule[]>([]);
  const [buys, setBuys] = useState<SnipeBuy[]>([]);
  const [usage, setUsage] = useState<Record<string, SnipeUsage>>({});
  const [ready, setReady] = useState(false);
  const fill = useRef(onPaperFill);
  fill.current = onPaperFill;
  const busy = useRef(false);

  const take = useCallback((next: SniperState) => {
    setRules(next.rules);
    setBuys(next.buys);
    setUsage(next.usage);
    setReady(true);
    const applied = readApplied();
    const seen = new Set(applied);
    const fresh = next.buys.filter((buy) => buy.mode === "paper" && buy.status === "filled" && buy.fillPrice && !seen.has(buy.id)).reverse();
    if (!fresh.length) return;
    const done: string[] = [];
    for (const buy of fresh) if (fill.current(buy)) done.push(buy.id);
    if (done.length) writeApplied([...done, ...applied]);
  }, []);

  const refresh = useCallback(
    (quiet = false) => {
      if (!enabled || busy.current) return;
      busy.current = true;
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

  const running = rules.some((rule) => rule.enabled);
  useEffect(() => {
    if (!enabled) {
      setRules([]);
      setBuys([]);
      setUsage({});
      setReady(false);
      return;
    }
    refresh(true);
  }, [enabled, refresh]);

  useEffect(() => {
    if (!enabled || !running) return;
    let timer = 0;
    const tick = () => {
      refresh();
      timer = window.setTimeout(tick, document.visibilityState === "visible" ? POLL_MS : HIDDEN_POLL_MS);
    };
    timer = window.setTimeout(tick, 800);
    const wake = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", wake);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [enabled, running, refresh]);

  return {
    rules,
    buys,
    usage,
    ready,
    running,
    pending: buys.filter((buy) => buy.status === "pending" && (!buy.expiresAt || buy.expiresAt > Date.now())),
    refresh,
    save: async (input: SnipeRuleInput): Promise<{ ok: true } | { ok: false; reason: string }> => {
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
    setAll: async (on: boolean) => take(await pauseAll({ data: { enabled: on } })),
    answer: async (id: string, input: { answer: "sent" | "dismissed" | "failed"; signature?: string; price?: number; reason?: string }) =>
      take(await answer({ data: { id, ...input } })),
  };
}

export type Sniper = ReturnType<typeof useSniper>;
