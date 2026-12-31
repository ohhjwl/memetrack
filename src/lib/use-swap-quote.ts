import { useEffect, useRef, useState } from "react";
import type { TicketLive } from "@/components/trade-ticket";
import type { SwapPreview } from "@/lib/jupiter";

/** Live Jupiter quote for a size, 450 ms after typing stops. `key` empty = nothing to quote. */
export function useSwapQuote(live: TicketLive | undefined, key: string, side: "buy" | "sell", amount: number) {
  const [quote, setQuote] = useState<{ key: string; result: SwapPreview | null } | null>(null);
  const [quoting, setQuoting] = useState(false);
  const fetchRef = useRef(live?.preview);
  fetchRef.current = live?.preview;
  const slippage = live?.prefs?.slippage;
  useEffect(() => {
    if (!key) {
      setQuoting(false);
      return;
    }
    const ctrl = new AbortController();
    setQuoting(true);
    const timer = window.setTimeout(() => {
      void Promise.resolve(fetchRef.current?.(side, amount, ctrl.signal) ?? null)
        .catch(() => null)
        .then((result) => {
          if (ctrl.signal.aborted) return;
          setQuote({ key, result });
          setQuoting(false);
        });
    }, 450);
    return () => {
      ctrl.abort();
      window.clearTimeout(timer);
    };
  }, [key, side, amount, slippage]);
  return { quote: quote && quote.key === key ? quote.result : null, quoting };
}
