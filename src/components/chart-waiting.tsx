import { useEffect, useState } from "react";

/**
 * What the chart area says when there are no real candles in it. Loading and retrying never draw a
 * line: a made-up shape on a trading chart reads as a price. "estimated" is only for coins
 * GeckoTerminal has no candles for, and says so above the dashed path.
 */
export type WaitingState = "loading" | "retrying" | "empty" | "estimated";

export function ChartWaiting({
  state,
  symbol,
  frame,
  seconds,
  onRetry,
  onMinutes,
}: {
  state: WaitingState;
  symbol: string;
  frame: string;
  /** A seconds interval: empty means no recent swaps, not a coin without candles. */
  seconds: boolean;
  onRetry: () => void;
  onMinutes: () => void;
}) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (state !== "loading") return;
    const id = window.setTimeout(() => setSlow(true), 4_000);
    return () => window.clearTimeout(id);
  }, [state, symbol, frame]);

  if (state === "estimated") {
    return (
      <div role="status" className="pointer-events-none absolute inset-x-2 top-12 z-10 flex justify-center lg:top-2">
        <p className="max-w-md rounded-xl border border-line bg-bg/90 px-3 py-2 text-center text-xs text-muted shadow-sm backdrop-blur">
          <span className="font-semibold text-fg">No candles for {symbol} yet.</span> The dashed line is a rough path from its reported price changes, not real trades.
        </p>
      </div>
    );
  }

  const busy = state !== "empty";
  return (
    <div role="status" className="absolute inset-0 z-[3] grid place-items-center px-6">
      <div className="flex max-w-xs flex-col items-center gap-2 text-center">
        {busy ? <span className="size-7 animate-spin rounded-full border-2 border-line border-t-hot" aria-hidden="true" /> : null}
        <p className="text-sm font-semibold">{busy ? "Loading chart…" : seconds ? "No swaps in the last day" : "No candles yet"}</p>
        <p className="text-xs text-faint">
          {state === "retrying"
            ? "The candle feed isn't answering. Trying again on its own."
            : state === "empty"
              ? seconds
                ? `${frame} candles are built from recent swaps, and ${symbol} has none.`
                : `${symbol} is too new to chart. Candles show here as soon as there are any.`
              : slow
                ? "Taking longer than usual."
                : `${symbol} · ${frame}`}
        </p>
        {state === "retrying" ? (
          <button type="button" onClick={onRetry} className="mt-1 h-9 rounded-full border border-line px-4 text-xs font-medium hover:bg-raise">
            Try now
          </button>
        ) : null}
        {state === "empty" && seconds ? (
          <button type="button" onClick={onMinutes} className="mt-1 h-9 rounded-full border border-line px-4 text-xs font-medium hover:bg-raise">
            Switch to 1m
          </button>
        ) : null}
      </div>
    </div>
  );
}
