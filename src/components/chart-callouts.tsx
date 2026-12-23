import { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import { Switch } from "@/components/controls";
import { CallMark } from "@/components/call-parts";
import { prefetchCandles } from "@/lib/candle-client";
import { CALL_KINDS, DEFAULT_CALL_VIEW, agoLabel, callReason, feedRows, moveLabel, moveTone, sinceCall, type Call } from "@/lib/callouts-core";
import type { Token } from "@/lib/market";
import { cn, money } from "@/lib/utils";

/** Callouts on the coin chart: a strip to jump between called coins, a chip and a menu for this one. */

type Prefs = { marks: boolean; strip: boolean };

function useNow(ms: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return now;
}

/** The latest callouts, one per coin, above the chart. Tap one to switch the chart to it. */
export function CalloutsStrip({ calls, currentId, onPick }: { calls: Call[]; currentId: string; onPick: (token: Token) => void }) {
  const rows = useMemo(() => feedRows(calls, DEFAULT_CALL_VIEW).slice(0, 12), [calls]);
  if (!rows.length) return null;
  return (
    <nav aria-label="Latest callouts" className="flex shrink-0 items-center gap-1.5 border-b border-line px-2 py-1.5">
      <span className="eyebrow shrink-0 pr-0.5">Callouts</span>
      <ul className="no-scrollbar flex min-w-0 items-center gap-1 overflow-x-auto">
        {rows.map(({ call }) => {
          const here = call.id === currentId;
          const since = sinceCall(call, call.token.marketCap);
          return (
            <li key={call.key} className="shrink-0">
              <button
                type="button"
                aria-current={here ? "true" : undefined}
                aria-label={`${call.token.symbol}, called at ${money(call.mcAt)}${since === null ? "" : `, ${moveLabel(since)} since`}. Show chart`}
                onPointerEnter={() => prefetchCandles(call.token)}
                onClick={() => {
                  if (!here) onPick(call.token);
                }}
                className={cn(
                  "flex h-7 items-center gap-1.5 rounded-full border pr-2.5 pl-1 text-xs tabular-nums",
                  here ? "border-hot/60 bg-hot/10" : "border-line/70 hover:bg-raise",
                )}
              >
                <CallMark token={call.token} className="size-5" />
                <span className="font-semibold">{call.token.symbol}</span>
                {since !== null ? <span className={cn("font-medium", moveTone(since))}>{moveLabel(since)}</span> : null}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Over the plot: when this coin was last called and how it has done since. */
export function CoinCallChip({ call, mc, onOpen }: { call: Call; mc: number; onOpen: () => void }) {
  const now = useNow(15_000);
  const [closed, setClosed] = useState<string | null>(null);
  if (closed === call.key) return null;
  const since = sinceCall(call, mc);
  return (
    <div className="absolute top-2 right-24 z-[5] flex max-w-[calc(100%-11rem)] items-center rounded-full border border-line bg-bg/85 text-[0.6875rem] tabular-nums shadow-sm backdrop-blur">
      <button type="button" data-menu-trigger onClick={onOpen} className="flex h-7 min-w-0 items-center gap-1.5 rounded-full pl-2.5 hover:text-fg">
        <span className={cn("size-1.5 shrink-0 rounded-full", CALL_KINDS[call.kind].up ? "bg-hot" : "bg-down")} aria-hidden="true" />
        <span className="truncate text-muted">
          Called <span className="hidden sm:inline">{agoLabel(call.at, now)} </span>at {money(call.mcAt)}
        </span>
        {since !== null ? <span className={cn("shrink-0 font-semibold", moveTone(since))}>{moveLabel(since)}</span> : null}
      </button>
      <button type="button" aria-label="Hide this callout" onClick={() => setClosed(call.key)} className="tap grid size-7 shrink-0 place-items-center rounded-full text-faint hover:text-fg">
        <X className="size-3" aria-hidden="true" />
      </button>
    </div>
  );
}

/** The chart's Callouts menu: what to show, and every call on this coin in the last 24 hours. */
export function CalloutsMenu({
  token,
  coinCalls,
  prefs,
  onPrefs,
  onJump,
}: {
  token: Token;
  coinCalls: Call[];
  prefs: Prefs;
  onPrefs: (patch: Partial<Prefs>) => void;
  /** Scroll the chart to a call. Left out when there are no candles to scroll. */
  onJump?: (call: Call) => void;
}) {
  const now = useNow(15_000);
  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <div>
          <p id="mt-chart-call-marks" className="text-sm font-semibold">
            Mark callouts on the chart
          </p>
          <p className="text-xs text-faint">A dot on the candle where the coin was called</p>
        </div>
        <Switch on={prefs.marks} onChange={(marks) => onPrefs({ marks })} labelledBy="mt-chart-call-marks" />
      </div>
      <div className="mt-3 flex items-center justify-between gap-3">
        <div>
          <p id="mt-chart-call-strip" className="text-sm font-semibold">
            Latest callouts bar
          </p>
          <p className="text-xs text-faint">Jump between called coins above the chart</p>
        </div>
        <Switch on={prefs.strip} onChange={(strip) => onPrefs({ strip })} labelledBy="mt-chart-call-strip" />
      </div>
      <p className="eyebrow mt-4">{token.symbol} in the last 24h</p>
      {coinCalls.length ? (
        <ul className="mt-1.5 space-y-1.5">
          {coinCalls.map((call) => {
            const since = sinceCall(call, token.marketCap);
            const peak = sinceCall(call, call.peakMc);
            return (
              <li key={call.key} className="rounded-xl border border-line bg-raise p-2.5 text-xs tabular-nums">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{CALL_KINDS[call.kind].label}</span>
                  <span className="text-faint">{agoLabel(call.at, now)}</span>
                </div>
                <p className="mt-1 leading-snug text-muted">{callReason(call)}</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="text-faint">
                    At <span className="font-medium text-fg">{money(call.mcAt)}</span>
                  </span>
                  {since !== null ? (
                    <span className="text-faint">
                      Since <span className={cn("font-medium", moveTone(since))}>{moveLabel(since)}</span>
                    </span>
                  ) : null}
                  {peak !== null ? (
                    <span className="text-faint">
                      High <span className="font-medium text-fg">{moveLabel(peak)}</span>
                    </span>
                  ) : null}
                  {onJump ? (
                    <button type="button" onClick={() => onJump(call)} className="ml-auto h-7 rounded-full bg-chip px-2.5 font-medium hover:bg-line">
                      Show
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-1.5 text-xs text-faint">Not called. A coin is called when it&apos;s one of the ten biggest 1h moves on the desk, up or down.</p>
      )}
    </>
  );
}
