import { useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { refreshTokens, type Token } from "@/lib/market";
import { cn, money, pct, price } from "@/lib/utils";

/** How often the feed re-prices its coins and looks for new callouts. */
const REFRESH_MS = 15_000;
/** A coin becomes a callout when it is in the top HOT_RANK by 1h move. */
const HOT_RANK = 10;
/** The same coin isn't called again within this window. */
const RECALL_MS = 2 * 60 * 60 * 1000;
/** Calls older than this drop off the feed. */
const KEEP_MS = 24 * 60 * 60 * 1000;
const MAX_CALLS = 20;
/** New callouts stay highlighted this long. */
const FRESH_MS = 12_000;
const STORE_KEY = "mt-callouts";
const PAUSE_KEY = "mt-callouts-paused";

type Call = {
  id: string;
  /** When the coin was called. */
  at: number;
  /** Market cap at the moment it was called. */
  mcAt: number;
  /** Last known token data, so a call still renders after the coin leaves the trending feed. */
  token: Token;
};

function readCalls(): Call[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) ?? "[]") as unknown;
    if (!Array.isArray(raw)) return [];
    const cutoff = Date.now() - KEEP_MS;
    return raw
      .filter((item): item is Call => !!item && typeof item.id === "string" && typeof item.at === "number" && !!item.token)
      .filter((item) => item.at >= cutoff)
      .slice(0, MAX_CALLS);
  } catch {
    return [];
  }
}

function writeCalls(calls: Call[]) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(calls.slice(0, MAX_CALLS)));
  } catch {
    // Storage full or blocked: the feed still works for this visit.
  }
}

function ago(ts: number, now: number) {
  const secs = Math.max(0, Math.round((now - ts) / 1000));
  if (secs < 45) return "just now";
  const mins = Math.max(1, Math.round(secs / 60));
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  return `${hours}h ago`;
}

/** Compact move label: +184% / +12% / +4.2%. */
function move(value: number) {
  const abs = Math.abs(value);
  const text = abs >= 10 ? abs.toFixed(0) : abs.toFixed(1);
  return `${value >= 0 ? "+" : "-"}${text}%`;
}

function hotList(pool: Token[]) {
  return [...pool]
    .filter((token) => token.price > 0 && Number.isFinite(token.change.h1))
    .sort((a, b) => Math.abs(b.change.h1) - Math.abs(a.change.h1))
    .slice(0, HOT_RANK);
}

/**
 * Callouts: coins making the biggest 1h moves, as a feed that keeps itself current.
 * Every 15s it re-prices every coin on the desk plus every coin already called, so prices
 * tick in place and a coin that breaks into the top 10 movers shows up at the top,
 * highlighted. Pause (or hovering / focusing the list) holds new callouts in a queue so
 * the list never jumps under the cursor; prices keep updating while held.
 */
export function CalloutsFeed({ tokens, onPick }: { tokens: Token[]; onPick: (token: Token) => void }) {
  const [calls, setCalls] = useState<Call[]>([]);
  const [queued, setQueued] = useState<Call[]>([]);
  const [pool, setPool] = useState<Token[]>([]);
  const [paused, setPaused] = useState(false);
  const [holding, setHolding] = useState(false);
  const [updated, setUpdated] = useState(0);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [fresh, setFresh] = useState<Record<string, number>>({});
  const [flash, setFlash] = useState<Record<string, "up" | "down">>({});
  const [announce, setAnnounce] = useState("");

  const loaded = useRef(false);
  const callsRef = useRef<Call[]>([]);
  const queuedRef = useRef<Call[]>([]);
  const basisRef = useRef<Token[]>(tokens);
  const lastPrice = useRef(new Map<string, number>());
  const held = paused || holding;
  const heldRef = useRef(held);
  heldRef.current = held;
  callsRef.current = calls;
  queuedRef.current = queued;

  // Restore the feed and the pause switch from this device.
  useEffect(() => {
    setCalls(readCalls());
    try {
      setPaused(localStorage.getItem(PAUSE_KEY) === "1");
    } catch {
      // ignore
    }
    loaded.current = true;
  }, []);

  // The desk's trending pull (every 45s) is the candidate pool.
  useEffect(() => {
    basisRef.current = tokens;
    if (tokens.length === 0) return;
    setPool(tokens);
    setUpdated(Date.now());
  }, [tokens]);

  // Fast re-price of the desk coins plus every called coin. Skipped while the tab is hidden.
  useEffect(() => {
    let stop = false;
    let busy = false;
    const pull = () => {
      if (busy || document.visibilityState === "hidden") return;
      const basis = basisRef.current;
      if (basis.length === 0) return;
      const ids = new Set(basis.map((token) => token.id));
      const extra = [...callsRef.current, ...queuedRef.current].map((call) => call.token).filter((token) => !ids.has(token.id));
      busy = true;
      refreshTokens([...basis, ...extra])
        .then((rows) => {
          if (stop) return;
          setPool(rows);
          setUpdated(Date.now());
          setFailed(false);
        })
        .catch(() => {
          if (!stop) setFailed(true);
        })
        .finally(() => {
          busy = false;
        });
    };
    const id = window.setInterval(pull, REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") pull();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stop = true;
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  // Clock for the "updated 8s ago" / "called 3m ago" labels.
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, []);

  const live = useMemo(() => new Map(pool.map((token) => [token.id, token])), [pool]);

  // Price ticks: flash green/red on the coins whose price moved since the last pull.
  useEffect(() => {
    if (pool.length === 0) return;
    const moved: Record<string, "up" | "down"> = {};
    for (const token of pool) {
      const before = lastPrice.current.get(token.id);
      if (before && before !== token.price) moved[token.id] = token.price > before ? "up" : "down";
      lastPrice.current.set(token.id, token.price);
    }
    if (Object.keys(moved).length === 0) return;
    setFlash(moved);
    const id = window.setTimeout(() => setFlash({}), 1400);
    return () => window.clearTimeout(id);
  }, [pool]);

  // Find new callouts each time the pool is re-priced.
  useEffect(() => {
    if (!loaded.current || pool.length === 0) return;
    const at = Date.now();
    const hot = hotList(pool);
    const existing = callsRef.current;
    if (existing.length === 0 && queuedRef.current.length === 0) {
      // First visit: seed the feed quietly with today's top movers.
      const seed = hot.map((token) => ({ id: token.id, at, mcAt: token.marketCap, token }));
      setCalls(seed);
      writeCalls(seed);
      return;
    }
    const recent = new Set(
      [...existing, ...queuedRef.current].filter((call) => at - call.at < RECALL_MS).map((call) => call.id),
    );
    const incoming = hot
      .filter((token) => !recent.has(token.id))
      .map((token) => ({ id: token.id, at, mcAt: token.marketCap, token }));
    if (incoming.length === 0) return;
    if (heldRef.current) setQueued((current) => [...incoming, ...current].slice(0, MAX_CALLS));
    else deliver(incoming);
  }, [pool]);

  // Keep stored token snapshots current, so a reload shows the last known prices.
  useEffect(() => {
    if (!loaded.current || calls.length === 0 || pool.length === 0) return;
    writeCalls(calls.map((call) => ({ ...call, token: live.get(call.id) ?? call.token })));
  }, [calls, live, pool.length]);

  function deliver(incoming: Call[]) {
    if (incoming.length === 0) return;
    const ids = new Set(incoming.map((call) => call.id));
    const cutoff = Date.now() - KEEP_MS;
    const next = [...incoming, ...callsRef.current.filter((call) => !ids.has(call.id) && call.at >= cutoff)].slice(0, MAX_CALLS);
    callsRef.current = next;
    setCalls(next);
    writeCalls(next);
    const stamp = Date.now();
    setFresh((current) => {
      const out: Record<string, number> = {};
      for (const [id, until] of Object.entries(current)) if (until > stamp) out[id] = until;
      for (const call of incoming) out[call.id] = stamp + FRESH_MS;
      return out;
    });
    setAnnounce(
      incoming.length === 1
        ? `New callout: ${incoming[0].token.symbol} ${move(incoming[0].token.change.h1)} in the last hour`
        : `${incoming.length} new callouts`,
    );
  }

  function release() {
    const waiting = queuedRef.current;
    queuedRef.current = [];
    setQueued([]);
    deliver(waiting);
  }

  // Letting go of a hover/focus hold releases the queue, unless the feed is paused.
  useEffect(() => {
    if (!held && queuedRef.current.length > 0) release();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [held]);

  // Drop expired highlights.
  useEffect(() => {
    const ids = Object.keys(fresh);
    if (ids.length === 0) return;
    const soonest = Math.min(...Object.values(fresh));
    const id = window.setTimeout(() => {
      const stamp = Date.now();
      setFresh((current) => Object.fromEntries(Object.entries(current).filter(([, until]) => until > stamp)));
    }, Math.max(200, soonest - Date.now()));
    return () => window.clearTimeout(id);
  }, [fresh]);

  function togglePause() {
    const next = !paused;
    setPaused(next);
    try {
      localStorage.setItem(PAUSE_KEY, next ? "1" : "0");
    } catch {
      // ignore
    }
  }

  const status = paused
    ? "Paused"
    : failed
      ? "Reconnecting…"
      : updated
        ? `Live · ${Math.max(0, Math.round((now - updated) / 1000))}s`
        : "Live";

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-line bg-panel">
      <div className="flex items-center justify-between gap-2 px-3 pt-3 pb-2.5">
        <h2 id="callouts-title" className="text-sm font-semibold tracking-tight">
          Callouts
        </h2>
        <div className="flex items-center gap-1.5">
          <span className="hidden text-[0.6875rem] text-faint sm:inline">Top 1h movers</span>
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
      </div>

      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {announce}
      </p>

      {queued.length > 0 ? (
        <button
          type="button"
          onClick={release}
          className="mx-3 mb-2 flex items-center justify-center gap-1.5 rounded-full border border-hot/40 bg-hot/10 py-1.5 text-xs font-semibold text-hot hover:bg-hot/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-hot"
        >
          <span aria-hidden>↑</span>
          {queued.length === 1 ? "1 new callout" : `${queued.length} new callouts`} · Show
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
        {calls.length === 0 ? (
          <li className="flex items-center justify-center gap-2 px-3 py-8 text-center text-xs text-faint">
            <span className="size-1.5 rounded-full bg-up motion-safe:animate-pulse" aria-hidden />
            Watching for big movers…
          </li>
        ) : null}
        {calls.map((call) => {
          const token = live.get(call.id) ?? call.token;
          const since = call.mcAt > 0 && token.marketCap > 0 ? ((token.marketCap - call.mcAt) / call.mcAt) * 100 : null;
          const isFresh = !!fresh[call.id];
          const tick = flash[call.id];
          return (
            <li key={call.id} className={cn("border-t border-line/60", isFresh && "callout-fresh")}>
              <button
                type="button"
                onClick={() => onPick(token)}
                aria-label={`${token.name} (${token.symbol}), ${move(token.change.h1)} in 1 hour, ${money(token.marketCap)} market cap. Open chart`}
                className="group block w-full px-3 py-3.5 text-left hover:bg-raise focus-visible:bg-raise focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-fg"
              >
                <span className="flex items-center gap-2">
                  <Mark token={token} className="size-7" />
                  <span className="text-sm font-semibold">{token.symbol}</span>
                  {isFresh ? (
                    <span className="rounded-full bg-hot px-1.5 py-px text-[0.625rem] font-bold tracking-wide text-bg uppercase">New</span>
                  ) : null}
                  <span className={cn("text-xs font-medium whitespace-nowrap tabular-nums", token.change.h1 >= 0 ? "text-up" : "text-down")}>
                    {move(token.change.h1)} 1h
                  </span>
                  <span className="ml-auto text-[0.6875rem] font-semibold whitespace-nowrap text-pay opacity-80 group-hover:opacity-100">Open chart →</span>
                </span>
                <span className="mt-1.5 flex flex-wrap items-center gap-x-1.5 text-[0.6875rem] text-faint tabular-nums">
                  <span>
                    Called {ago(call.at, now)}
                    {call.mcAt > 0 ? ` at ${money(call.mcAt)} MC` : ""}
                  </span>
                  {since !== null && Math.abs(since) >= 0.05 ? (
                    <span className={cn("font-medium", since >= 0 ? "text-up" : "text-down")}>· {move(since)} since</span>
                  ) : null}
                </span>
                <span className="mt-2 block text-[0.8125rem] leading-relaxed text-muted">
                  {token.description ||
                    `${token.name} is ${pct(token.change.h1)} over the last hour, sitting at ${money(token.marketCap)} market cap.`}
                </span>
                {token.header ? (
                  <img src={token.header} alt="" loading="lazy" className="mt-2.5 h-32 w-full rounded-xl object-cover ring-1 ring-line" />
                ) : null}
                <span className="mt-2.5 flex items-center justify-between rounded-xl border border-line/60 bg-raise px-2.5 py-2 group-hover:bg-chip">
                  <span className="flex items-center gap-2">
                    <Mark token={token} className="size-8" />
                    <span>
                      <span className="block text-sm font-medium">{token.name}</span>
                      <span className="block text-xs text-faint">
                        {token.symbol} · {money(token.marketCap)} MC
                      </span>
                    </span>
                  </span>
                  <span className="text-right">
                    <span
                      className={cn(
                        "block rounded px-1 text-sm tabular-nums transition-colors duration-700",
                        tick === "up" && "bg-up/20 text-up",
                        tick === "down" && "bg-down/20 text-down",
                      )}
                    >
                      {price(token.price)}
                    </span>
                    <span className={cn("block text-xs font-medium", token.change.h24 >= 0 ? "text-up" : "text-down")}>
                      {pct(token.change.h24)} 24h
                    </span>
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Same coin mark as the desk list. */
function Mark({ token, className }: { token: Pick<Token, "symbol" | "image">; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (!token.image || failed) {
    return (
      <span
        aria-hidden
        className={cn(
          "grid shrink-0 place-items-center rounded-full bg-chip text-xs font-semibold text-fg ring-1 ring-inset ring-fg/10",
          className,
        )}
      >
        {(token.symbol || "?").slice(0, 1).toUpperCase()}
      </span>
    );
  }
  return (
    <img
      src={token.image}
      alt=""
      loading="lazy"
      className={cn("shrink-0 rounded-full object-cover ring-1 ring-fg/10", className)}
      onError={() => setFailed(true)}
    />
  );
}
