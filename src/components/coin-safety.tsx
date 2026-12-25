import { useEffect, useRef, useState } from "react";
import { isSafetyChain, type ApiSafety } from "@/lib/safety-api-core";
import { cn } from "@/lib/utils";

/**
 * The safety score on the public coin page, read from the public safety API once the card is near
 * the screen. A first answer can still be missing the slower chain reads, so it asks again a couple
 * of times until nothing is pending.
 */
const RETRY_MS = 8_000;
const MAX_READS = 3;

type State = { status: "loading" | "ok" | "failed"; data: ApiSafety | null };

const toneOf = (score: number | null) => (score == null ? "text-white/55" : score >= 75 ? "text-up" : score >= 40 ? "text-hot" : "text-down");
const barOf = (score: number | null) => (score == null ? "" : score >= 75 ? "bg-up" : score >= 40 ? "bg-hot" : "bg-down");

export function CoinSafety({ chain, address }: { chain: string; address: string }) {
  const ref = useRef<HTMLElement>(null);
  const [state, setState] = useState<State>({ status: "loading", data: null });
  const covered = isSafetyChain(chain);

  useEffect(() => {
    const node = ref.current;
    if (!node || !covered) return;
    setState({ status: "loading", data: null });
    const stop = new AbortController();
    let timer = 0;
    let reads = 0;
    const read = async () => {
      reads += 1;
      try {
        const res = await fetch(`/api/v1/safety/${chain}/${encodeURIComponent(address)}`, { signal: stop.signal });
        if (!res.ok) throw new Error(String(res.status));
        const { data } = (await res.json()) as { data: ApiSafety };
        if (stop.signal.aborted) return;
        setState({ status: "ok", data });
        if (data.pending.length && reads < MAX_READS) timer = window.setTimeout(() => void read(), RETRY_MS);
      } catch {
        // Keep a score that already loaded.
        if (!stop.signal.aborted) setState((now) => (now.data ? now : { status: "failed", data: null }));
      }
    };
    let seen: IntersectionObserver | null = null;
    if (typeof IntersectionObserver === "undefined") void read();
    else {
      seen = new IntersectionObserver(
        (entries) => {
          if (!entries.some((entry) => entry.isIntersecting)) return;
          seen?.disconnect();
          void read();
        },
        { rootMargin: "200px" },
      );
      seen.observe(node);
    }
    return () => {
      stop.abort();
      seen?.disconnect();
      window.clearTimeout(timer);
    };
  }, [chain, address, covered]);

  const { data } = state;
  return (
    <section ref={ref} className="min-w-0 rounded-2xl bg-white/[0.04] p-4 ring-1 ring-inset ring-white/10 sm:p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-semibold tracking-tight">Safety score</h2>
        {data?.score != null ? (
          <p className={cn("font-display text-2xl font-bold leading-none tabular-nums", toneOf(data.score))}>
            {data.score}
            <span className="ml-1.5 text-xs font-semibold">{data.grade}</span>
          </p>
        ) : null}
      </div>
      {!covered ? (
        <p className="mt-2 text-xs leading-relaxed text-white/70">Open the coin on the desk to see its safety check.</p>
      ) : state.status === "failed" ? (
        <p className="mt-2 text-xs leading-relaxed text-white/70">The safety check isn&apos;t answering right now. Reload in a minute, or open the coin on the desk.</p>
      ) : !data ? (
        <div role="status" className="mt-3 space-y-3">
          <span className="sr-only">Checking this coin…</span>
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className="block h-7 animate-pulse rounded-lg bg-white/[0.06]" />
          ))}
        </div>
      ) : data.score == null ? (
        <p className="mt-2 text-xs leading-relaxed text-white/70">There&apos;s no report for this coin yet. Very new coins can take a few minutes.</p>
      ) : (
        <>
          {data.flags.length ? (
            <ul className="mt-2.5 flex flex-wrap gap-1">
              {data.flags.map((flag) => (
                <li key={flag} className="rounded-full bg-down/15 px-2 py-0.5 text-[0.6875rem] font-medium text-down">
                  {flag}
                </li>
              ))}
            </ul>
          ) : null}
          <ul className="mt-3 space-y-2.5">
            {data.parts.map((part) => (
              <li key={part.id} className="text-xs">
                <span className="flex justify-between gap-3">
                  <span className="font-medium">{part.title}</span>
                  <span className={cn("font-semibold tabular-nums", toneOf(part.score))}>{part.score ?? "—"}</span>
                </span>
                <span aria-hidden className="mt-1 block h-1 overflow-hidden rounded-full bg-white/10">
                  <span className={cn("block h-full rounded-full", barOf(part.score))} style={{ width: `${part.score ?? 0}%` }} />
                </span>
                {part.notes.length ? <span className="mt-1 block text-[0.6875rem] leading-snug text-white/60">{part.notes.slice(0, 2).join(" · ")}</span> : null}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[0.6875rem] text-white/55">{data.pending.length ? "Still reading the launch and early wallets." : "Higher is safer. Information, not a promise."}</p>
        </>
      )}
    </section>
  );
}
