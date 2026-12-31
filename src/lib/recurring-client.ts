import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { addRecurring, answerRecurringBuy, claimRecurringBuy, editRecurring, syncRecurring } from "@/lib/recurring";
import { awaitingRun, type NewRecurring, type RecurringPlan, type RecurringRun } from "@/lib/recurring-core";

const APPLIED = "mt-recurring-applied";
const POLL_MS = 20_000;
const HIDDEN_POLL_MS = 60_000;

function readApplied(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(APPLIED) || "[]") as unknown;
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string").slice(0, 300) : [];
  } catch {
    return [];
  }
}

/**
 * Recurring buys for the signed-in trader. The server keeps the schedule; this keeps
 * the list fresh while the desk is open and hands each paper fill to `onFilled` once,
 * so this device's paper book can mirror it (false = try again later).
 */
export function useRecurring(enabled: boolean, onFilled: (run: RecurringRun) => boolean) {
  const sync = useServerFn(syncRecurring);
  const add = useServerFn(addRecurring);
  const edit = useServerFn(editRecurring);
  const claim = useServerFn(claimRecurringBuy);
  const answer = useServerFn(answerRecurringBuy);
  const [plans, setPlans] = useState<RecurringPlan[]>([]);
  const [runs, setRuns] = useState<RecurringRun[]>([]);
  const filled = useRef(onFilled);
  filled.current = onFilled;
  const busy = useRef(false);

  const take = useCallback((state: { plans: RecurringPlan[]; runs: RecurringRun[] }) => {
    setPlans(state.plans);
    setRuns(state.runs);
    const applied = readApplied();
    const seen = new Set(applied);
    const done = state.runs
      .filter((run) => run.mode === "paper" && run.status === "filled" && !seen.has(run.id))
      .reverse()
      .filter((run) => filled.current(run))
      .map((run) => run.id);
    if (!done.length) return;
    try {
      localStorage.setItem(APPLIED, JSON.stringify([...done, ...applied].slice(0, 300)));
    } catch {
      /* storage blocked: the paper book itself still refuses a fill id it has */
    }
  }, []);

  const refresh = useCallback(() => {
    if (!enabled || busy.current) return;
    busy.current = true;
    void sync()
      .then(take)
      .catch(() => {
        /* offline or signed out: next tick */
      })
      .finally(() => {
        busy.current = false;
      });
  }, [enabled, sync, take]);

  useEffect(() => {
    if (!enabled) {
      setPlans([]);
      setRuns([]);
      return;
    }
    refresh();
  }, [enabled, refresh]);

  const live = plans.some((plan) => plan.status === "active") || runs.some((run) => run.status === "due" || run.status === "sending");
  useEffect(() => {
    if (!enabled || !live) return;
    let timer = 0;
    const next = () => {
      timer = window.setTimeout(tick, document.visibilityState === "visible" ? POLL_MS : HIDDEN_POLL_MS);
    };
    const tick = () => {
      refresh();
      next();
    };
    next();
    const wake = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", wake);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [enabled, live, refresh]);

  const now = Date.now();
  return {
    plans,
    runs,
    refresh,
    awaiting: runs.filter((run) => awaitingRun(run, now)),
    add: async (input: Omit<NewRecurring, "tokenId">): Promise<{ ok: true } | { ok: false; reason: string }> => {
      try {
        const result = await add({ data: input });
        if (!result.ok) return result;
        take(result.state);
        return { ok: true };
      } catch {
        return { ok: false, reason: "Couldn't reach the server. Check you're signed in and try again." };
      }
    },
    edit: async (id: string, action: "pause" | "resume" | "delete") => take(await edit({ data: { id, action } })),
    claim: async (id: string) => {
      const { ok } = await claim({ data: { id } });
      if (ok) setRuns((current) => current.map((run) => (run.id === id ? { ...run, status: "sending" } : run)));
      return ok;
    },
    answer: async (id: string, data: { answer: "sent" | "failed" | "skipped"; signature?: string; price?: number; usd?: number; reason?: string }) =>
      take(await answer({ data: { id, ...data } })),
  };
}

export type RecurringApi = ReturnType<typeof useRecurring>;
