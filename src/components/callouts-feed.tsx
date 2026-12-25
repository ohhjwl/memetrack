import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Pause, Play } from "lucide-react";
import { CallMark, CallSpark } from "@/components/call-parts";
import { RowButton } from "@/components/controls";
import { prefetchCandles } from "@/lib/candle-client";
import {
  CALL_KINDS,
  agoLabel,
  callReason,
  feedRows,
  moveLabel,
  moveTone,
  readCallView,
  sinceCall,
  summarizeCalls,
  DEFAULT_CALL_VIEW,
  type CallFilter,
  type CallSort,
  type CallView,
  type FeedRow,
} from "@/lib/callouts-core";
import { useCallouts } from "@/lib/callouts-store";
import type { Token } from "@/lib/market";
import { cn, money, pct, price } from "@/lib/utils";

/** New callouts stay highlighted this long. */
const FRESH_MS = 12_000;
const PAUSE_KEY = "mt-callouts-paused";
const VIEW_KEY = "mt-callouts-view";

const FILTERS: { id: CallFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "up", label: "Up" },
  { id: "down", label: "Down" },
];

function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage blocked: the choice lasts for this visit.
  }
}

/**
 * Callouts: coins making the biggest 1h moves, written down as they happen and followed after.
 * The list itself lives in callouts-store (shared with the chart). Pause, or hovering / focusing
 * the list, holds new callouts back so rows never jump under the cursor; prices keep updating.
 */
export function CalloutsFeed({ onPick }: { onPick: (token: Token) => void }) {
  const { calls, updated, failed } = useCallouts();
  const [view, setViewState] = useState<CallView>(DEFAULT_CALL_VIEW);
  const [paused, setPaused] = useState(false);
  const [holding, setHolding] = useState(false);
  /** While held: only calls up to this moment are listed. */
  const [cut, setCut] = useState<number | null>(null);
  /** Calls let through after a hold are highlighted as new too. */
  const [released, setReleased] = useState({ from: Infinity, until: 0 });
  const [now, setNow] = useState(() => Date.now());
  const [open, setOpen] = useState<string | null>(null);
  const held = paused || holding;

  useEffect(() => {
    try {
      setViewState(readCallView(localStorage.getItem(VIEW_KEY)));
      setPaused(localStorage.getItem(PAUSE_KEY) === "1");
    } catch {
      // Storage blocked: defaults.
    }
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (held) setCut((at) => at ?? Date.now());
    else release(null);
  }, [held]);

  /** Let waiting calls in. `next` is the new cut-off (still paused) or null (live). */
  function release(next: number | null) {
    setCut((at) => {
      if (at !== null) setReleased({ from: at, until: Date.now() + FRESH_MS });
      return next;
    });
  }

  function setView(patch: Partial<CallView>) {
    const next = { ...view, ...patch };
    setViewState(next);
    remember(VIEW_KEY, JSON.stringify(next));
  }

  function togglePause() {
    setPaused(!paused);
    remember(PAUSE_KEY, paused ? "0" : "1");
  }

  const listed = useMemo(() => (cut === null ? calls : calls.filter((call) => call.at <= cut || call.seed)), [calls, cut]);
  const waiting = calls.length - listed.length;
  const rows = useMemo(() => feedRows(listed, view), [listed, view]);
  const summary = useMemo(() => summarizeCalls(calls), [calls]);
  const clock = Math.max(now, updated);
  const isFresh = (at: number) => clock - at < FRESH_MS || (at > released.from && clock < released.until);

  // Read out each new call once.
  const newest = listed[0];
  const announce = newest && !newest.seed && isFresh(newest.at) ? `New callout: ${newest.token.symbol}, ${callReason(newest)}` : "";

  const status = paused ? "Paused" : failed ? "Reconnecting…" : updated ? `Live · ${Math.max(0, Math.round((clock - updated) / 1000))}s` : "Live";

  return (
    <div className="@container flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-3 pt-3 pb-2">
        <h2 id="callouts-title" className="text-sm font-semibold tracking-tight">
          Callouts
        </h2>
        <button
          type="button"
          onClick={togglePause}
          aria-pressed={paused}
          aria-label={paused ? "Resume live callouts" : "Pause live callouts"}
          title={paused ? "Resume: new callouts go straight into the list" : "Pause: hold new callouts so the list stays put"}
          className={cn(
            "flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[0.6875rem] font-medium tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fg",
            paused ? "border-hot/50 bg-hot/10 text-hot" : "border-line/70 bg-raise text-muted hover:bg-chip hover:text-fg",
          )}
        >
          {paused ? (
            <Pause className="size-3" aria-hidden />
          ) : (
            <span className="relative flex size-2" aria-hidden>
              <span className={cn("absolute inline-flex size-full rounded-full opacity-60", failed ? "bg-hot" : "bg-up motion-safe:animate-ping")} />
              <span className={cn("relative inline-flex size-2 rounded-full", failed ? "bg-hot" : "bg-up")} />
            </span>
          )}
          <span>{status}</span>
          {paused ? <Play className="size-3 opacity-70" aria-hidden /> : null}
        </button>
      </div>

      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {announce}
      </p>

      {waiting > 0 ? (
        <button
          type="button"
          onClick={() => release(held ? Date.now() : null)}
          className="mx-3 mb-2 flex items-center justify-center gap-1.5 rounded-full border border-hot/40 bg-hot/10 py-1.5 text-xs font-semibold text-hot hover:bg-hot/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-hot"
        >
          <span aria-hidden>↑</span>
          {waiting === 1 ? "1 new callout" : `${waiting} new callouts`} · Show
        </button>
      ) : null}

      <ul
        aria-labelledby="callouts-title"
        className="min-h-0 flex-1 overflow-y-auto"
        onPointerEnter={(event) => {
          if (event.pointerType === "mouse") setHolding(true);
        }}
        onPointerLeave={() => setHolding(false)}
        onFocus={() => setHolding(true)}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHolding(false);
        }}
      >
        {/* Scrolls away with the list, so a short panel still has room for calls. */}
        <li className="px-3 pb-2.5">
          <div className="flex items-center justify-between gap-2">
            <div role="group" aria-label="Which callouts" className="flex items-center gap-0.5">
              {FILTERS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={view.filter === item.id}
                  onClick={() => setView({ filter: item.id })}
                  className={cn("tap h-7 rounded-full px-2.5 text-xs font-medium", view.filter === item.id ? "bg-fg text-bg" : "text-muted hover:bg-chip hover:text-fg")}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <select
              aria-label="Sort callouts"
              value={view.sort}
              onChange={(event) => setView({ sort: event.target.value as CallSort })}
              className="h-7 min-w-0 rounded-full border border-line/70 bg-raise px-2 text-xs font-medium text-fg"
            >
              <option value="new">Newest</option>
              <option value="since">Best since call</option>
              <option value="peak">Highest peak</option>
            </select>
          </div>
          {summary.total > 0 ? (
            <p className="mt-2 text-[0.6875rem] text-faint tabular-nums" title="Every callout in the last 24 hours, measured from the market cap it was called at">
              <span className="font-medium text-fg">
                {summary.up} of {summary.total}
              </span>{" "}
              up since called
              {summary.median !== null ? (
                <>
                  {" · middle "}
                  <span className={cn("font-medium", moveTone(summary.median))}>{moveLabel(summary.median)}</span>
                </>
              ) : null}
              {summary.best && summary.bestPct !== null ? (
                <>
                  {` · top ${summary.best.token.symbol} `}
                  <span className="font-medium text-up">{moveLabel(summary.bestPct)}</span>
                </>
              ) : null}
            </p>
          ) : null}
        </li>
        {rows.length === 0 ? (
          <li className="px-3 py-8 text-center text-xs text-faint">
            {calls.length === 0 ? "Watching for coins moving 8% or more in an hour." : view.filter === "up" ? "No rising coins called in the last 24 hours." : "No falling coins called in the last 24 hours."}
          </li>
        ) : null}
        {rows.map((row) => (
          <CallRow
            key={row.call.key}
            row={row}
            now={clock}
            fresh={!row.call.seed && isFresh(row.call.at)}
            open={open === row.call.key}
            onToggle={() => setOpen(open === row.call.key ? null : row.call.key)}
            onPick={onPick}
          />
        ))}
      </ul>
    </div>
  );
}

function CallRow({ row, now, fresh, open, onToggle, onPick }: { row: FeedRow; now: number; fresh: boolean; open: boolean; onToggle: () => void; onPick: (token: Token) => void }) {
  const { call, times } = row;
  const { token } = call;
  const kind = CALL_KINDS[call.kind];
  const since = sinceCall(call, token.marketCap);
  const peak = sinceCall(call, call.peakMc);
  const low = sinceCall(call, call.lowMc);
  const tick = useTick(token.price);
  const detailId = `call-${call.key}`;
  const detail = useRef<HTMLDivElement>(null);
  // The panel can be short: bring the details into view when they open.
  useEffect(() => {
    if (open) detail.current?.scrollIntoView({ block: "nearest" });
  }, [open]);
  return (
    <li className={cn("border-t border-line/60", fresh && "callout-fresh")}>
      <div className="group relative px-3 py-2.5 hover:bg-raise">
        <RowButton
          label={`${token.name} (${token.symbol}). ${kind.label}. Called ${agoLabel(call.at, now)} at ${money(call.mcAt)} market cap${since === null ? "" : `, ${moveLabel(since)} since`}. Open chart`}
          onClick={() => onPick(token)}
          onIntent={() => prefetchCandles(token)}
        />
        <div className="flex items-start gap-2.5">
          <CallMark token={token} className="mt-0.5 size-8" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-sm font-semibold">{token.symbol}</span>
              {fresh ? <span className="shrink-0 rounded-full bg-hot px-1.5 py-px text-[0.625rem] font-bold tracking-wide text-bg uppercase">New</span> : null}
              <span className={cn("shrink-0 rounded-full px-1.5 py-px text-[0.6875rem] font-medium", kind.up ? "bg-up/10 text-up" : "bg-down/10 text-down")}>{kind.label}</span>
            </div>
            <p className="mt-0.5 text-[0.6875rem] text-faint tabular-nums">
              Called {agoLabel(call.at, now)} at {money(call.mcAt)}
              {times > 1 ? ` · ${times} calls today` : ""}
            </p>
          </div>
          <CallSpark call={call} className="mt-1 hidden h-7 w-16 shrink-0 @xs:block" />
          <div className="shrink-0 text-right tabular-nums">
            <p className={cn("text-sm font-semibold", since === null ? "text-faint" : moveTone(since))}>{since === null ? "—" : moveLabel(since)}</p>
            <p className={cn("rounded px-1 text-[0.6875rem] text-faint transition-colors duration-700", tick === "up" && "bg-up/20 text-up", tick === "down" && "bg-down/20 text-down")}>
              {money(token.marketCap)}
            </p>
          </div>
        </div>
        <div className="mt-0.5 flex items-center justify-between gap-2 pl-[2.625rem]">
          <p className="text-xs leading-relaxed text-muted">{callReason(call, false)}</p>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={detailId}
            aria-label={`${open ? "Hide" : "Show"} details for ${token.symbol}`}
            onClick={onToggle}
            className="tap relative z-10 grid size-7 shrink-0 place-items-center rounded-full text-faint hover:bg-chip hover:text-fg"
          >
            <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} aria-hidden="true" />
          </button>
        </div>
      </div>
      {open ? (
        <div ref={detail} id={detailId} className="px-3 pb-3.5 text-xs">
          {token.header ? <img src={token.header} alt="" loading="lazy" className="mb-2.5 h-24 w-full rounded-xl object-cover ring-1 ring-line" /> : null}
          <CallSpark call={call} className="mb-2.5 h-14 w-full @xs:hidden" />
          <table className="w-full tabular-nums">
            <thead>
              <tr className="text-right text-[0.6875rem] text-faint">
                <th scope="col" className="text-left font-normal">
                  <span className="sr-only">Number</span>
                </th>
                <th scope="col" className="py-1 font-normal">
                  At the call
                </th>
                <th scope="col" className="py-1 font-normal">
                  Now
                </th>
              </tr>
            </thead>
            <tbody>
              <Line label="Market cap" was={money(call.mcAt)} is={money(token.marketCap)} />
              <Line label="Price" was={price(call.priceAt)} is={price(token.price)} />
              <Line label="Liquidity" was={money(call.snap.liquidity)} is={money(token.liquidity)} />
              <Line label="1h move" was={pct(call.snap.h1)} is={pct(token.change.h1)} />
              <Line label="24h volume" was={money(call.snap.volume)} is={money(token.volume)} />
              <Line label="5m buys / sells" was={`${call.snap.buys5} / ${call.snap.sells5}`} is={`${token.buys5} / ${token.sells5}`} />
            </tbody>
          </table>
          <p className="mt-2 text-muted tabular-nums">
            {peak !== null && low !== null ? (
              <>
                Highest seen since: {money(call.peakMc)} ({moveLabel(peak)}). Lowest: {money(call.lowMc)} ({moveLabel(low)}).{" "}
              </>
            ) : null}
            <span className="text-faint">Seen while your desk was open.</span>
          </p>
          {token.description ? <p className="mt-2 line-clamp-4 leading-relaxed break-words text-muted">{token.description}</p> : null}
          <button type="button" onClick={() => onPick(token)} className="mt-3 h-9 w-full rounded-full bg-chip text-xs font-semibold hover:bg-line">
            Open {token.symbol} chart
          </button>
        </div>
      ) : null}
    </li>
  );
}

/** Which way the price just went, for a moment after each change. */
function useTick(value: number) {
  const last = useRef(value);
  const [tick, setTick] = useState<"up" | "down" | null>(null);
  useEffect(() => {
    if (value === last.current) return;
    setTick(value > last.current ? "up" : "down");
    last.current = value;
    const id = window.setTimeout(() => setTick(null), 1400);
    return () => window.clearTimeout(id);
  }, [value]);
  return tick;
}

function Line({ label, was, is }: { label: string; was: string; is: string }) {
  return (
    <tr className="border-t border-line/50 text-right">
      <th scope="row" className="py-1.5 text-left font-normal text-faint">
        {label}
      </th>
      <td className="py-1.5 text-muted">{was}</td>
      <td className="py-1.5 font-medium">{is}</td>
    </tr>
  );
}
