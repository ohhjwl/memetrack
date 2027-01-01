import { useCallback, useEffect, useRef, useState } from "react";
import { afterTurn, outOfBounds, startRun, type DcaPlan, type DcaRun, type TurnResult } from "@/lib/fast-dca-core";
import { loadTokenLive, type Token } from "@/lib/market";

/**
 * Runs one Fast DCA at a time while the desk is open, whichever coin or page is showing. Every turn
 * reads the coin's price again first. `trade` does one order and says how it went; a wallet turn
 * waits there for the owner to approve, so turns never pile up.
 */
export function useFastDca(trade: (run: DcaRun, token: Token) => Promise<TurnResult>) {
  const [run, setRun] = useState<DcaRun | null>(null);
  const tradeRef = useRef(trade);
  tradeRef.current = trade;
  const busy = useRef(false);
  const runRef = useRef(run);
  runRef.current = run;

  const live = run?.status === "running";
  const at = run?.nextAt ?? 0;
  useEffect(() => {
    if (!live) return;
    const timer = window.setTimeout(async () => {
      const cur = runRef.current;
      if (!cur || cur.status !== "running" || busy.current) return;
      busy.current = true;
      let result: TurnResult;
      try {
        const [chain, address] = cur.tokenId.split(":");
        const token = await loadTokenLive(chain, address).catch(() => null);
        const outside = token ? outOfBounds(cur.plan, token.marketCap) : "";
        // Stopped or paused while the price was loading: don't trade.
        const still = runRef.current;
        if (!still || still.id !== cur.id || still.status !== "running") return;
        if (!token || !(token.price > 0)) result = { ok: false, reason: "no live price" };
        else if (outside) result = { ok: false, reason: outside };
        else result = await tradeRef.current(cur, token);
      } catch {
        result = { ok: false, reason: "something went wrong", pause: true };
      } finally {
        busy.current = false;
      }
      setRun((now) => (now && now.id === cur.id ? afterTurn(now, result, Date.now()) : now));
    }, Math.max(0, at - Date.now()));
    return () => window.clearTimeout(timer);
  }, [live, at, run?.id]);

  // Closing the page would end the run without a word.
  useEffect(() => {
    if (!live) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [live]);

  const start = useCallback((plan: DcaPlan, token: { id: string; symbol: string }) => setRun(startRun(plan, token, Date.now())), []);
  const pause = useCallback(() => setRun((cur) => (cur?.status === "running" ? { ...cur, status: "paused", note: "Paused" } : cur)), []);
  const resume = useCallback(() => setRun((cur) => (cur?.status === "paused" ? { ...cur, status: "running", nextAt: Date.now() + 1_000, note: "Running again" } : cur)), []);
  const stop = useCallback(() => setRun((cur) => (cur && cur.status !== "done" ? { ...cur, status: "stopped", note: "Stopped" } : cur)), []);
  const clear = useCallback(() => setRun(null), []);
  return { run, start, pause, resume, stop, clear };
}

export type FastDca = ReturnType<typeof useFastDca>;
