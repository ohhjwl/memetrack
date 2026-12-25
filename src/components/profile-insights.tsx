import { useMemo, type ReactNode } from "react";
import { dayText } from "@/components/pnl-curve";
import { hold, signedMoney, signedPct, toneOf } from "@/components/profile-parts";
import type { DayPnl, PerpStyle, PlatformProfile } from "@/lib/platform-profile-core";
import { closedBook, dayBreakdown, openBook, tradeFlow } from "@/lib/profile-insights-core";
import { cn, money } from "@/lib/utils";

// The detail sections under a platform trader's chart. All of it is worked out from the profile that
// is already loaded; a section with too little to say doesn't render.

const share = (value: number) => `${Math.round(value * 100)}%`;
const times = (value: number) => (value >= 100 ? "100x+" : `${value.toFixed(value >= 10 ? 0 : 2)}x`);
const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

export function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="min-w-0 rounded-2xl border border-line bg-panel p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="text-sm font-semibold tracking-tight">{title}</h2>
        {aside ? <span className="text-xs text-faint tabular-nums">{aside}</span> : null}
      </div>
      {children}
    </section>
  );
}

type Fact = { label: string; value: string; hint?: string; tone?: string };

export function Facts({ rows }: { rows: (Fact | null)[] }) {
  return (
    <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3.5 sm:grid-cols-4">
      {rows
        .filter((row): row is Fact => row !== null)
        .map((row) => (
          <div key={row.label} className="min-w-0">
            <dt className="text-xs text-faint">{row.label}</dt>
            <dd className={cn("mt-0.5 truncate text-sm font-semibold tabular-nums", row.tone)}>{row.value}</dd>
            {row.hint ? <dd className="mt-0.5 text-xs text-muted tabular-nums">{row.hint}</dd> : null}
          </div>
        ))}
    </dl>
  );
}

function Sub({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <h3 className="text-xs font-medium text-muted">{title}</h3>
      {children}
    </div>
  );
}

type Bar = { label: string; value: number; text: string; note?: string; signed?: boolean };

/** Labelled bars. Signed ones grow left or right of a middle line. */
export function Bars({ rows }: { rows: Bar[] }) {
  const peak = Math.max(...rows.map((row) => Math.abs(row.value)), 1e-9);
  return (
    <ul className="mt-2 flex flex-col gap-1.5">
      {rows.map((row) => {
        const size = (Math.abs(row.value) / peak) * 100;
        return (
          <li key={row.label} className="grid grid-cols-[6.25rem_minmax(0,1fr)_auto] items-center gap-2.5 text-xs">
            <span className="truncate text-muted">{row.label}</span>
            {row.signed ? (
              <span className="relative h-2" aria-hidden>
                <span className="absolute inset-y-0 left-1/2 w-px bg-line" />
                {row.value !== 0 ? (
                  <span
                    className={cn("absolute inset-y-0 min-w-0.5", row.value > 0 ? "left-1/2 rounded-r bg-up" : "right-1/2 rounded-l bg-down")}
                    style={{ width: `${size / 2}%` }}
                  />
                ) : null}
              </span>
            ) : (
              <span className="h-2" aria-hidden>
                {row.value > 0 ? <span className="block h-full min-w-0.5 rounded-r bg-muted" style={{ width: `${size}%` }} /> : null}
              </span>
            )}
            <span className="min-w-16 text-right tabular-nums">
              <span className={cn("font-semibold", row.signed && toneOf(row.value))}>{row.text}</span>
              {row.note ? <span className="ml-1.5 text-faint">{row.note}</span> : null}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

const counted = (rows: { label: string; count: number }[]): Bar[] => rows.map((row) => ({ label: row.label, value: row.count, text: String(row.count) }));

/** Two parts of a whole, both labelled. */
function Split({ left, right }: { left: { label: string; value: number; text: string; className: string }; right: { label: string; value: number; text: string; className: string } }) {
  const total = left.value + right.value;
  if (total <= 0) return null;
  return (
    <div className="mt-3">
      <div className="flex h-2 gap-0.5" aria-hidden>
        {[left, right].map((part) => (part.value > 0 ? <span key={part.label} className={cn("min-w-1 rounded-sm", part.className)} style={{ width: `${(part.value / total) * 100}%` }} /> : null))}
      </div>
      <div className="mt-1.5 flex justify-between gap-3 text-xs tabular-nums">
        {[left, right].map((part) => (
          <span key={part.label} className="flex items-center gap-1.5">
            <span className={cn("size-2 rounded-sm", part.className)} aria-hidden />
            <span className="text-muted">{part.label}</span>
            <span className="font-semibold">{part.text}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- days

export function DayDetail({ days, real, range }: { days: DayPnl[]; real: boolean; range: number }) {
  const view = useMemo(() => dayBreakdown(days), [days]);
  if (!view) return null;
  return (
    <Section title={real ? "Results in detail" : "Copy simulation in detail"} aside={`${count(view.active, "day")} with a result, last ${range}`}>
      <Facts
        rows={[
          { label: "Average day", value: signedMoney(view.avg), tone: toneOf(view.avg), hint: `Median ${signedMoney(view.median)}` },
          { label: "Green days", value: share(view.greenRate), hint: view.avgGreen != null ? `Avg ${signedMoney(view.avgGreen)}` : undefined },
          view.avgRed != null ? { label: "Average red day", value: signedMoney(view.avgRed), tone: toneOf(view.avgRed) } : null,
          view.profitFactor != null ? { label: "Profit factor", value: times(view.profitFactor), hint: "Won per $1 lost, by day" } : null,
          { label: "Longest green run", value: count(view.greenRun, "day") },
          { label: "Longest red run", value: count(view.redRun, "day") },
          { label: "Biggest drop", value: view.drawdown > 0 ? `-${money(view.drawdown)}` : "—", hint: "From a high" },
          view.bestShare != null ? { label: "From the best day", value: share(view.bestShare), hint: "Of all green-day money" } : null,
        ]}
      />
      {view.active >= 10 || view.weeks.length > 1 ? (
        <div className="mt-5 grid gap-5 border-t border-line pt-4 md:grid-cols-2">
          {view.active >= 10 ? (
            <Sub title="Average by weekday (UTC)">
              <Bars rows={view.weekdays.map((row) => ({ label: row.name, value: row.avg, text: row.days ? signedMoney(row.avg) : "—", note: row.days ? `${row.green}/${row.days}` : undefined, signed: true }))} />
              <p className="mt-2 text-xs text-faint">The small numbers are green days out of days traded.</p>
            </Sub>
          ) : null}
          {view.weeks.length > 1 ? (
            <Sub title="Week by week">
              <Bars
                rows={view.weeks.slice(0, 8).map((row) => ({
                  label: row.from === row.to ? dayText(row.from) : `${dayText(row.from)} – ${row.from.slice(0, 7) === row.to.slice(0, 7) ? Number(row.to.slice(8)) : dayText(row.to)}`,
                  value: row.pnl,
                  text: signedMoney(row.pnl),
                  signed: true,
                }))}
              />
            </Sub>
          ) : null}
        </div>
      ) : null}
    </Section>
  );
}

// ---------------------------------------------------------------- positions

export function OpenDetail({ profile }: { profile: PlatformProfile }) {
  const view = useMemo(() => openBook(profile.open, Date.parse(profile.fetchedAt)), [profile]);
  if (!view) return null;
  const listed = profile.open.length;
  const partial = profile.openCount == null || profile.openCount > listed;
  return (
    <Section title="What they hold" aside={partial ? `Their ${listed} largest positions` : `All ${listed} open positions`}>
      <Facts
        rows={[
          { label: "Value", value: money(view.value), hint: partial ? "Listed positions only" : undefined },
          { label: "In the biggest one", value: share(view.top1), hint: listed > 3 ? `Top 3: ${share(view.top3)}` : undefined },
          view.best?.ret != null ? { label: "Best open", value: signedPct(view.best.ret * 100), tone: toneOf(view.best.ret), hint: view.best.symbol } : null,
          view.worst?.ret != null ? { label: "Worst open", value: signedPct(view.worst.ret * 100), tone: toneOf(view.worst.ret), hint: view.worst.symbol } : null,
        ]}
      />
      <Split
        left={{ label: "In profit", value: view.up, text: String(view.up), className: "bg-up" }}
        right={{ label: "At a loss", value: view.down, text: `${view.down}${view.dead ? ` (${view.dead} dead)` : ""}`, className: "bg-down" }}
      />
      {listed >= 4 ? (
        <div className="mt-5 grid gap-5 border-t border-line pt-4 md:grid-cols-2">
          {view.returns.length ? (
            <Sub title="Open positions by return">
              <Bars rows={counted(view.returns)} />
            </Sub>
          ) : null}
          {view.ages.length ? (
            <Sub title="How long they've held">
              <Bars rows={counted(view.ages)} />
            </Sub>
          ) : null}
        </div>
      ) : null}
    </Section>
  );
}

export function ClosedDetail({ profile }: { profile: PlatformProfile }) {
  // `closed` is empty when we only got a busy wallet's best results: nothing to conclude from those.
  const view = useMemo(() => (profile.closed == null ? null : closedBook(profile.closedPositions)), [profile]);
  if (!view) return null;
  return (
    <Section title="How they trade" aside={`${count(view.count, "closed position")}, last 30 days`}>
      <Facts
        rows={[
          { label: "Average result", value: signedMoney(view.expectancy), tone: toneOf(view.expectancy), hint: "Per closed position" },
          view.avgWin != null ? { label: "Average win", value: signedMoney(view.avgWin), tone: toneOf(view.avgWin), hint: view.winHold != null ? `Held ${hold(view.winHold)}` : undefined } : null,
          view.avgLoss != null ? { label: "Average loss", value: signedMoney(view.avgLoss), tone: toneOf(view.avgLoss), hint: view.lossHold != null ? `Held ${hold(view.lossHold)}` : undefined } : null,
          view.profitFactor != null ? { label: "Profit factor", value: times(view.profitFactor), hint: "Won per $1 lost" } : null,
          view.avgSize != null ? { label: "Average size", value: money(view.avgSize), hint: "Put into each coin" } : null,
          view.top3Share != null ? { label: "From the best 3", value: share(view.top3Share), hint: "Of all winnings" } : null,
        ]}
      />
      <div className="mt-5 grid gap-5 border-t border-line pt-4 md:grid-cols-2">
        <Sub title="Closed positions by return">
          <Bars rows={counted(view.returns)} />
        </Sub>
        {view.holds.length ? (
          <Sub title="Profit by hold time">
            <Bars rows={view.holds.map((row) => ({ label: row.label, value: row.pnl, text: signedMoney(row.pnl), note: `${row.wins}/${row.count}`, signed: true }))} />
            <p className="mt-2 text-xs text-faint">The small numbers are wins out of positions.</p>
          </Sub>
        ) : null}
      </div>
    </Section>
  );
}

// ---------------------------------------------------------------- perps

export function PerpDetail({ perps }: { perps: PerpStyle }) {
  const long = perps.longShare;
  const facts: (Fact | null)[] = [
    perps.leverage != null ? { label: "Usual leverage", value: `${perps.leverage.toFixed(1)}x`, hint: perps.leveragePeak != null ? `Peak ${perps.leveragePeak.toFixed(1)}x` : undefined } : null,
    perps.tradesPerDay != null ? { label: "Trades a day", value: perps.tradesPerDay.toFixed(1) } : null,
    perps.takerShare != null ? { label: "Market orders", value: share(perps.takerShare), hint: "The rest are limit orders" } : null,
    perps.liquidations != null ? { label: "Liquidations, 90D", value: perps.liquidations.toLocaleString("en-US"), tone: perps.liquidations > 0 ? "text-down" : undefined } : null,
    perps.fees != null ? { label: "Trading costs, 90D", value: money(perps.fees) } : null,
    perps.funding != null ? { label: "Funding, 90D", value: signedMoney(perps.funding), tone: toneOf(perps.funding), hint: perps.funding >= 0 ? "Received" : "Paid" } : null,
  ];
  if (!perps.coins.length && long == null && facts.every((fact) => fact === null)) return null;
  return (
    <Section title="How they trade" aside="Account leverage, not per position">
      <Facts rows={facts} />
      {long != null ? (
        <Split left={{ label: "Long", value: long, text: share(long), className: "bg-up" }} right={{ label: "Short", value: Math.max(0, 1 - long), text: share(Math.max(0, 1 - long)), className: "bg-down" }} />
      ) : null}
      {perps.coins.length ? (
        <div className="mt-5 border-t border-line pt-4">
          <Sub title="Closed P&L by market, last 30 days">
            <Bars rows={perps.coins.map((row) => ({ label: row.coin, value: row.pnl, text: signedMoney(row.pnl), note: row.winRate != null ? `${share(row.winRate)} of ${row.closes}` : count(row.closes, "close"), signed: true }))} />
            <p className="mt-2 text-xs text-faint">The small numbers are how many closes made money.</p>
          </Sub>
        </div>
      ) : null}
    </Section>
  );
}

// ---------------------------------------------------------------- trades

/** Sits on top of the latest-trades list. */
export function FlowSummary({ profile }: { profile: PlatformProfile }) {
  const view = useMemo(() => tradeFlow(profile.trades), [profile]);
  if (!view || profile.platform === "hyperliquid") return null;
  const timed = profile.trades.some((row) => row.capAtTrade);
  return (
    <div className="border-b border-line pb-4">
      <Facts
        rows={[
          { label: "Average size", value: money(view.avgUsd) },
          { label: "Biggest", value: money(view.biggest.usd), hint: `${view.biggest.side === "buy" ? "Bought" : "Sold"} ${view.biggest.symbol}` },
          { label: "Coins", value: String(view.coins), hint: `In ${count(profile.trades.length, "trade")}` },
          { label: "Made over", value: hold(view.span / 60_000) },
        ]}
      />
      <Split
        left={{ label: count(view.buys, "buy"), value: view.buyUsd, text: money(view.buyUsd), className: "bg-up" }}
        right={{ label: count(view.sells, "sell"), value: view.sellUsd, text: money(view.sellUsd), className: "bg-down" }}
      />
      {timed && view.caps.length ? (
        <div className="mt-4 max-w-md">
          <Sub title="Market cap when they traded">
            <Bars rows={counted(view.caps)} />
          </Sub>
        </div>
      ) : null}
    </div>
  );
}
