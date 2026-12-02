import { useEffect, useMemo, useRef, useState } from "react";
import { useModal } from "@/lib/a11y";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { followTrader, getTraderCard, type TraderCard } from "@/lib/leaderboard";
import { money, pnl } from "@/lib/utils";
import { ShareResultsButton } from "@/components/share-card";

function ago(time: number) {
  const mins = Math.max(1, Math.round((Date.now() - time) / 60_000));
  if (mins < 60) return `${mins}m`;
  if (mins < 60 * 24) return `${Math.round(mins / 60)}h`;
  return `${Math.round(mins / 1440)}d`;
}

function since(time: number) {
  if (!time) return "";
  return new Date(time).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

/** A MemeTrack trader's paper-trading record, from the server ledger. */
export function TraderPanel({
  id,
  followed,
  onClose,
  onLocal,
}: {
  id: string;
  followed: boolean;
  onClose: () => void;
  onLocal: (on: boolean) => void;
}) {
  const screenRef = useRef<HTMLDivElement>(null);
  useModal(screenRef, true, onClose);
  const load = useServerFn(getTraderCard);
  const follow = useServerFn(followTrader);
  const [card, setCard] = useState<TraderCard | null>(null);
  const [failed, setFailed] = useState(false);
  const [day, setDay] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    setCard(null);
    setFailed(false);
    setDay(null);
    void load({ data: id })
      .then((next) => {
        if (live) setCard(next);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [id, load]);

  const curve = useMemo(() => {
    let run = 0;
    return (card?.days ?? []).map((value) => {
      run += value;
      return run;
    });
  }, [card?.days]);

  useEffect(() => {
    // Keep the desk's follow list in step with a follow made elsewhere.
    if (card?.followingThem && !followed) onLocal(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card]);

  const name = card?.found ? card.name : "Trader";
  const picked = day == null || !card ? null : card.days[day];

  function onFollow() {
    const next = !followed;
    onLocal(next);
    void follow({ data: { id, on: next } })
      .then((result) => {
        if (result.ok) toast(result.following ? `Following ${name}` : `Unfollowed ${name}`);
      })
      .catch(() => toast(next ? "Followed on this desk" : "Unfollowed on this desk"));
  }

  return (
    <div ref={screenRef} role="dialog" aria-modal="true" aria-label="Trader profile" tabIndex={-1} className="pb-safe px-safe fixed inset-0 z-40 flex flex-col bg-bg text-fg outline-none">
      <header className="flex shrink-0 items-center gap-3 border-b border-line px-3 py-3 sm:px-4">
        <button type="button" onClick={onClose} className="h-9 rounded-full border border-line px-3.5 text-sm font-medium text-muted hover:bg-raise hover:text-fg">
          Back
        </button>
        {card?.avatar ? (
          <img src={card.avatar} alt="" className="size-11 shrink-0 rounded-full object-cover" />
        ) : (
          <span className="grid size-11 shrink-0 place-items-center rounded-full bg-chip font-display font-bold text-xl ring-1 ring-inset ring-fg/10">
            {(name || "?").slice(0, 1).toUpperCase()}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-lg font-semibold tracking-tight">{name}</span>
            {card?.me ? <span className="shrink-0 rounded-full bg-chip px-2 py-0.5 text-xs font-semibold text-muted">You</span> : null}
          </div>
          <div className="truncate text-xs text-faint">
            {card?.startedAt ? `Paper trading since ${since(card.startedAt)}` : "Paper trader"}
          </div>
        </div>
        {card?.found && !card.me ? (
          <button
            type="button"
            onClick={onFollow}
            className={`h-9 shrink-0 rounded-full px-4 text-sm font-semibold ${followed ? "border border-line text-fg hover:bg-raise" : "bg-fg text-bg hover:opacity-90"}`}
          >
            {followed ? "Following" : "Follow"}
          </button>
        ) : null}
        {card?.found && card.me ? <ShareResultsButton className="h-9 shrink-0 px-4" label="Share" /> : null}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-3xl flex-col gap-4 p-3 sm:p-6">
          {failed ? (
            <section className="rounded-2xl border border-line bg-panel p-5 text-sm text-muted">Couldn&apos;t load this trader. Try again in a moment.</section>
          ) : !card ? (
            <section className="h-64 animate-pulse rounded-2xl border border-line bg-panel" />
          ) : !card.found ? (
            <section className="rounded-2xl border border-line bg-panel p-5 text-sm text-muted">
              This trader isn&apos;t on the board. They may have hidden their results.
            </section>
          ) : (
            <>
              <section className="rounded-2xl border border-line bg-panel p-5">
                <p className="eyebrow">Paper P&amp;L, all time</p>
                <p className={`mt-2 font-display text-5xl font-extrabold tracking-[-0.04em] tabular-nums ${card.pnl >= 0 ? "text-up" : "text-down"}`}>{pnl(card.pnl)}</p>
                <p className="mt-1 text-sm text-muted tabular-nums">
                  {card.returnPct >= 0 ? "+" : ""}
                  {card.returnPct.toFixed(1)}% on $10,000 · equity {money(card.equity)}
                </p>
                <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  <Stat label="Win rate" value={card.winRate == null ? "—" : `${card.winRate}%`} />
                  <Stat label="Trades" value={String(card.trades)} />
                  <Stat label="Closed P&L" value={pnl(card.realized)} />
                  <Stat label="Open P&L" value={pnl(card.unrealized)} />
                  <Stat label="Best trade" value={card.sells ? pnl(card.bestTrade) : "—"} />
                  <Stat label="Worst trade" value={card.sells ? pnl(card.worstTrade) : "—"} />
                </div>
                <p className="mt-3 text-xs leading-relaxed text-faint">
                  Paper trades on MemeTrack, priced by the server from live DexScreener quotes. No real money. Open
                  positions are valued at the latest price.
                </p>
                {card.bio ? <p className="mt-3 text-sm leading-relaxed text-muted">{card.bio}</p> : null}
              </section>

              <section className="rounded-2xl border border-line bg-panel p-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold tracking-tight">Closed P&amp;L curve</h2>
                  <span className="text-xs text-faint">Last 12 weeks</span>
                </div>
                {curve.some((value) => value !== 0) ? (
                  <PnlChart points={curve} />
                ) : (
                  <p className="mt-3 text-sm text-muted">No closed trades in the last 12 weeks.</p>
                )}
              </section>

              <section className="rounded-2xl border border-line bg-panel p-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold tracking-tight">Calendar</h2>
                  <span className="text-xs text-faint">{picked == null || day == null
                      ? "Tap a day"
                      : `${new Date(Date.now() - (card.days.length - 1 - day) * 86_400_000).toLocaleDateString(undefined, { month: "short", day: "numeric" })}: ${pnl(picked)} closed`}</span>
                </div>
                <div className="mt-3 grid grid-cols-7 gap-1 sm:grid-cols-14">
                  {card.days.map((value, index) => (
                    <button
                      key={index}
                      type="button"
                      onClick={() => setDay(index)}
                      aria-label={`${pnl(value)} closed`}
                      className={`aspect-square rounded-md ${day === index ? "ring-2 ring-fg" : ""}`}
                      style={{
                        background:
                          value === 0
                            ? "var(--color-chip)"
                            : value > 0
                              ? `color-mix(in srgb, var(--color-up) ${30 + Math.min(60, Math.log10(1 + value) * 20)}%, var(--color-chip))`
                              : `color-mix(in srgb, var(--color-down) ${30 + Math.min(60, Math.log10(1 - value) * 20)}%, var(--color-chip))`,
                      }}
                    />
                  ))}
                </div>
              </section>

              {card.open.length ? (
                <section className="rounded-2xl border border-line bg-panel p-5">
                  <h2 className="text-sm font-semibold tracking-tight">Open positions</h2>
                  <div className="mt-2 divide-y divide-line">
                    {card.open.map((row) => (
                      <div key={`${row.chain}:${row.address}`} className="flex items-center gap-2 py-2">
                        <span className="min-w-0 flex-1 truncate text-sm font-semibold">{row.symbol}</span>
                        <span className="text-xs text-faint tabular-nums">{money(row.value)}</span>
                        <span className={`w-20 text-right text-xs font-semibold tabular-nums ${row.pnl >= 0 ? "text-up" : "text-down"}`}>{pnl(row.pnl)}</span>
                      </div>
                    ))}
                  </div>
                </section>
              ) : null}

              <section className="rounded-2xl border border-line bg-panel p-5">
                <h2 className="text-sm font-semibold tracking-tight">Recent paper trades</h2>
                <div className="mt-2 divide-y divide-line">
                  {card.recent.length === 0 ? (
                    <p className="py-4 text-sm text-muted">No trades yet.</p>
                  ) : (
                    card.recent.map((trade) => (
                      <div key={trade.id} className="flex items-center gap-2 py-2">
                        <span className={`w-10 text-xs font-semibold ${trade.side === "buy" ? "text-up" : "text-down"}`}>{trade.side === "buy" ? "Buy" : "Sell"}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold">{trade.symbol}</span>
                          <span className="block text-xs text-faint">
                            {money(trade.usd)} · {ago(trade.time)} ago
                          </span>
                        </span>
                        {trade.side === "sell" ? (
                          <span className={`text-xs font-semibold tabular-nums ${trade.pnl >= 0 ? "text-up" : "text-down"}`}>{pnl(trade.pnl)}</span>
                        ) : null}
                      </div>
                    ))
                  )}
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function PnlChart({ points }: { points: number[] }) {
  if (points.length < 2) return null;
  const min = Math.min(...points, 0);
  const max = Math.max(...points, 0);
  const span = max - min || 1;
  const w = 320;
  const h = 120;
  const coords = points.map((value, index) => {
    const x = (index / (points.length - 1)) * w;
    const y = h - ((value - min) / span) * (h - 8) - 4;
    return [x, y] as const;
  });
  const line = coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const area = `0,${h} ${line} ${w},${h}`;
  const up = points[points.length - 1] >= 0;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="mt-3 h-32 w-full" role="img" aria-label="Closed P&L curve" preserveAspectRatio="none">
      <polygon points={area} fill={up ? "color-mix(in srgb, var(--color-up) 28%, transparent)" : "color-mix(in srgb, var(--color-down) 28%, transparent)"} />
      <polyline points={line} fill="none" stroke={up ? "var(--color-up)" : "var(--color-down)"} strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-raise px-3 py-2">
      <div className="text-xs text-faint">{label}</div>
      <div className="mt-0.5 text-sm font-semibold tabular-nums">{value}</div>
    </div>
  );
}
