import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { Fill } from "@/lib/paper";
import type { LiveFill } from "@/lib/live-fills";
import { cn, money, pnl } from "@/lib/utils";
import {
  dayKey,
  daysInMonth,
  daysInYear,
  groupByDay,
  intensity,
  keyOf,
  monthWeeks,
  paperClosed,
  periodStats,
  walletClosed,
  weekdayLabels,
  type ClosedTrade,
  type DayStat,
  type PeriodStats,
} from "@/lib/pnl-calendar-core";

type Source = "all" | "paper" | "wallet";
type Mode = "month" | "year";
type Prefs = { source: Source; weekStart: 0 | 1 };

const PREFS_KEY = "mt-pnl-cal";

function readPrefs(): Prefs {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}") as Partial<Prefs>;
    return {
      source: raw.source === "paper" || raw.source === "wallet" ? raw.source : "all",
      weekStart: raw.weekStart === 1 ? 1 : 0,
    };
  } catch {
    return { source: "all", weekStart: 0 };
  }
}

function savePrefs(prefs: Prefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* optional */
  }
}

/** Signed short dollars for small cells: +$1.2K, -$40. */
function short(n: number) {
  return n >= 0 ? `+${money(n)}` : money(n);
}

/** Tightest form for phone cells, no dollar sign: +161, -1.2K. */
function tiny(n: number) {
  const v = Math.abs(n);
  const body = v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : v >= 1_000 ? `${(v / 1_000).toFixed(1)}K` : v >= 10 ? v.toFixed(0) : v.toFixed(1);
  return `${n < 0 ? "-" : "+"}${body}`;
}

function tint(value: number, scale: number) {
  const strength = intensity(value, scale);
  if (!strength) return undefined;
  const pct = Math.round(12 + strength * 48);
  return `color-mix(in srgb, var(${value > 0 ? "--color-up" : "--color-down"}) ${pct}%, var(--color-raise))`;
}

const MONTHS = Array.from({ length: 12 }, (_, month) => new Date(2026, month, 1).toLocaleString(undefined, { month: "short" }));

/**
 * Realized P&L by day for the paper book and for real wallet swaps (saved wallets' on-chain history
 * plus swaps logged on this device).
 * Month view with weekly totals and a day drill-down, and a year view of all twelve months.
 */
export function PnlCalendar({
  fills,
  liveFills = [],
  bare = false,
}: {
  fills: Fill[];
  liveFills?: LiveFill[];
  /** Inside a desk panel: no card border of its own. */
  bare?: boolean;
}) {
  const titleId = useId();
  const [prefs, setPrefs] = useState<Prefs>({ source: "all", weekStart: 0 });
  useEffect(() => setPrefs(readPrefs()), []);
  const update = (next: Partial<Prefs>) =>
    setPrefs((current) => {
      const merged = { ...current, ...next };
      savePrefs(merged);
      return merged;
    });

  const [mode, setMode] = useState<Mode>("month");
  const [cursor, setCursor] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [picked, setPicked] = useState<string | null>(null);

  const paper = useMemo(() => paperClosed(fills), [fills]);
  const wallet = useMemo(() => walletClosed(liveFills), [liveFills]);
  const hasWallet = wallet.length > 0;
  const trades = useMemo<ClosedTrade[]>(
    () => (prefs.source === "paper" ? paper : prefs.source === "wallet" ? wallet : [...paper, ...wallet]),
    [paper, wallet, prefs.source],
  );
  const days = useMemo(() => groupByDay(trades), [trades]);

  const now = new Date();
  const todayKey = dayKey(now);
  const atCurrentMonth = cursor.year === now.getFullYear() && cursor.month === now.getMonth();
  const atCurrentYear = cursor.year === now.getFullYear();

  const monthDays = useMemo(() => daysInMonth(days, cursor.year, cursor.month), [days, cursor.year, cursor.month]);
  const yearDays = useMemo(() => daysInYear(days, cursor.year), [days, cursor.year]);
  const stats = useMemo(() => periodStats(mode === "month" ? monthDays : yearDays), [mode, monthDays, yearDays]);

  function move(delta: number) {
    setPicked(null);
    setCursor((current) => {
      const date = mode === "month" ? new Date(current.year, current.month + delta, 1) : new Date(current.year + delta, current.month, 1);
      return { year: date.getFullYear(), month: date.getMonth() };
    });
  }

  function jumpToday() {
    setCursor({ year: now.getFullYear(), month: now.getMonth() });
    setMode("month");
    setPicked(days.has(todayKey) ? todayKey : null);
  }

  const title = mode === "month" ? new Date(cursor.year, cursor.month, 1).toLocaleString(undefined, { month: "long", year: "numeric" }) : String(cursor.year);
  const nextDisabled = mode === "month" ? atCurrentMonth : atCurrentYear;
  const pickedDay = picked ? days.get(picked) ?? null : null;

  return (
    <section className={bare ? "p-3" : "rounded-2xl border border-line bg-panel p-3 sm:p-4"} aria-labelledby={titleId}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={titleId} className="text-sm font-semibold tracking-tight">
          P&amp;L calendar
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          <Pills
            label="Source"
            value={prefs.source}
            onChange={(source) => {
              setPicked(null);
              update({ source });
            }}
            options={[
              { id: "all", label: "All" },
              { id: "paper", label: "Paper" },
              { id: "wallet", label: "Wallet" },
            ]}
          />
          <Pills
            label="View"
            value={mode}
            onChange={(next) => {
              setPicked(null);
              setMode(next);
            }}
            options={[
              { id: "month", label: "Month" },
              { id: "year", label: "Year" },
            ]}
          />
        </div>
      </div>

      <div className="mt-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <NavButton label={mode === "month" ? "Previous month" : "Previous year"} onClick={() => move(-1)}>
            ‹
          </NavButton>
          <span className="min-w-[8.5rem] text-center font-display text-lg font-bold tracking-[-0.02em]" aria-live="polite">
            {title}
          </span>
          <NavButton label={mode === "month" ? "Next month" : "Next year"} onClick={() => move(1)} disabled={nextDisabled}>
            ›
          </NavButton>
        </div>
        <button
          type="button"
          onClick={jumpToday}
          disabled={mode === "month" && atCurrentMonth && (!days.has(todayKey) || picked === todayKey)}
          className="h-8 rounded-full border border-line px-3 text-xs font-medium text-muted hover:bg-raise hover:text-fg disabled:opacity-40 disabled:hover:bg-transparent"
        >
          Today
        </button>
      </div>

      <Summary stats={stats} period={mode} />

      {mode === "month" ? (
        <MonthGrid
          year={cursor.year}
          month={cursor.month}
          weekStart={prefs.weekStart}
          days={days}
          monthDays={monthDays}
          todayKey={todayKey}
          picked={picked}
          onPick={setPicked}
        />
      ) : (
        <YearGrid
          year={cursor.year}
          days={days}
          yearDays={yearDays}
          now={now}
          onOpen={(month) => {
            setCursor({ year: cursor.year, month });
            setMode("month");
          }}
        />
      )}

      {mode === "month" ? <DayDetail dayKey={picked} day={pickedDay} onClose={() => setPicked(null)} /> : null}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-faint">
        <p className="max-w-prose leading-relaxed">
          Closed trades only.{" "}
          {prefs.source !== "paper"
            ? hasWallet
              ? liveFills.some((fill) => "source" in fill)
                ? "Wallet P&L comes from your saved wallets' on-chain swaps, at average cost, with SOL at that day's price."
                : "Wallet P&L is estimated from swaps made on MemeTrack on this device. Sign in to read your wallets' full history."
              : "Wallet P&L shows once a saved wallet has bought and sold a coin."
            : "Paper P&L comes from your paper sells."}
        </p>
        <Pills
          label="Week starts on"
          value={prefs.weekStart === 1 ? "mon" : "sun"}
          onChange={(id) => update({ weekStart: id === "mon" ? 1 : 0 })}
          options={[
            { id: "sun", label: "Sun" },
            { id: "mon", label: "Mon" },
          ]}
          small
        />
      </div>
    </section>
  );
}

function Summary({ stats, period }: { stats: PeriodStats; period: Mode }) {
  const empty = stats.trades === 0;
  return (
    <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
      <Tile label={period === "month" ? "Month P&L" : "Year P&L"} value={empty ? "—" : pnl(stats.pnl)} tone={empty ? undefined : stats.pnl} hint={empty ? "no closed trades" : `${stats.trades} closed · ${money(stats.volume)} sold`} />
      <Tile
        label="Win rate"
        value={stats.winRate == null ? "—" : `${Math.round(stats.winRate)}%`}
        hint={empty ? " " : `${stats.wins}W · ${stats.losses}L`}
        bar={stats.winRate}
      />
      <Tile label="Best day" value={stats.best ? short(stats.best.pnl) : "—"} tone={stats.best?.pnl} hint={stats.best ? dateLabel(stats.best.key) : " "} />
      <Tile label="Worst day" value={stats.worst ? short(stats.worst.pnl) : "—"} tone={stats.worst?.pnl} hint={stats.worst ? dateLabel(stats.worst.key) : " "} />
      <Tile
        extra
        label="Green days"
        value={empty ? "—" : `${stats.greenDays}/${stats.tradingDays}`}
        hint={empty ? " " : `${stats.redDays} red`}
      />
      <Tile extra label="Avg day" value={empty ? "—" : short(stats.avgDay)} tone={empty ? undefined : stats.avgDay} hint="per trading day" />
      <Tile extra label="Green streak" value={empty ? "—" : `${stats.greenStreak}d`} hint="longest in a row" />
      <Tile extra label="Trades / day" value={empty ? "—" : (stats.trades / stats.tradingDays).toFixed(1)} hint={empty ? " " : `${stats.tradingDays} days traded`} />
    </div>
  );
}

function Tile({ label, value, hint, tone, bar, extra }: { label: string; value: string; hint?: string; tone?: number; bar?: number | null; extra?: boolean }) {
  return (
    <div className={cn("rounded-xl bg-raise px-3 py-2.5", extra && "hidden sm:block")}>
      <div className="eyebrow">{label}</div>
      <div className={cn("mt-1 text-base font-semibold tabular-nums tracking-tight", tone !== undefined && tone !== 0 && (tone > 0 ? "text-up" : "text-down"))}>{value}</div>
      {bar != null ? (
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-down/40" aria-hidden>
          <div className="h-full rounded-full bg-up" style={{ width: `${bar}%` }} />
        </div>
      ) : (
        <div className="mt-0.5 truncate text-xs text-faint">{hint || " "}</div>
      )}
    </div>
  );
}

function MonthGrid({
  year,
  month,
  weekStart,
  days,
  monthDays,
  todayKey,
  picked,
  onPick,
}: {
  year: number;
  month: number;
  weekStart: 0 | 1;
  days: Map<string, DayStat>;
  monthDays: DayStat[];
  todayKey: string;
  picked: string | null;
  onPick: (key: string | null) => void;
}) {
  const weeks = useMemo(() => monthWeeks(year, month, weekStart), [year, month, weekStart]);
  const scale = Math.max(0, ...monthDays.map((day) => Math.abs(day.pnl)));
  const weekTotals = weeks.map((week) => {
    let sum = 0;
    let count = 0;
    for (const day of week) {
      const stat = day ? days.get(keyOf(year, month, day)) : undefined;
      if (stat) {
        sum += stat.pnl;
        count += stat.trades;
      }
    }
    return { sum, count };
  });
  const weekScale = Math.max(0, ...weekTotals.map((week) => Math.abs(week.sum)));
  const count = new Date(year, month + 1, 0).getDate();
  const refs = useRef<Map<number, HTMLButtonElement>>(new Map());
  // Arrow keys move the focused day; the focused day is the picked one, or the 1st.
  const pickedDay = picked && picked.startsWith(keyOf(year, month, 1).slice(0, 8)) ? Number(picked.slice(8)) : null;
  const focusDay = pickedDay ?? (todayKey.startsWith(keyOf(year, month, 1).slice(0, 8)) ? Number(todayKey.slice(8)) : 1);

  function onKey(event: KeyboardEvent<HTMLButtonElement>, day: number) {
    const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    let next = event.key in steps ? day + steps[event.key] : event.key === "Home" ? 1 : event.key === "End" ? count : 0;
    if (!next) return;
    event.preventDefault();
    next = Math.min(count, Math.max(1, next));
    onPick(keyOf(year, month, next));
    refs.current.get(next)?.focus();
  }

  return (
    <div className="mt-3" role="grid" aria-label="Daily P&L">
      <div role="row" className="grid grid-cols-7 gap-1 sm:grid-cols-[repeat(7,minmax(0,1fr))_minmax(0,1.15fr)]">
        {weekdayLabels(weekStart).map((name) => (
          <span key={name} role="columnheader" className="pb-1 text-center text-[0.6875rem] font-medium uppercase tracking-wide text-faint">
            <span className="sm:hidden">{name.slice(0, 1)}</span>
            <span className="hidden sm:inline">{name}</span>
          </span>
        ))}
        <span role="columnheader" className="hidden pb-1 text-center text-[0.6875rem] font-medium uppercase tracking-wide text-faint sm:block">
          Week
        </span>
      </div>
      <div className="flex flex-col gap-1">
        {weeks.map((week, row) => (
          <div key={row} role="row" className="grid grid-cols-7 gap-1 sm:grid-cols-[repeat(7,minmax(0,1fr))_minmax(0,1.15fr)]">
            {week.map((day, col) => {
              if (!day) return <span key={col} role="gridcell" aria-hidden className="min-h-14 sm:min-h-[4.5rem]" />;
              const key = keyOf(year, month, day);
              const stat = days.get(key);
              const isToday = key === todayKey;
              const future = key > todayKey;
              const selected = picked === key;
              return (
                <span key={col} role="gridcell" className="contents">
                  <button
                    type="button"
                    ref={(node) => {
                      if (node) refs.current.set(day, node);
                      else refs.current.delete(day);
                    }}
                    tabIndex={day === focusDay ? 0 : -1}
                    onClick={() => onPick(selected ? null : key)}
                    onKeyDown={(event) => onKey(event, day)}
                    aria-pressed={selected}
                    aria-label={`${dateLabel(key)}: ${stat ? `${pnl(stat.pnl)}, ${stat.trades} closed trade${stat.trades === 1 ? "" : "s"}` : "no closed trades"}`}
                    className={cn(
                      "relative flex min-h-14 flex-col justify-between rounded-lg border p-1 text-left transition-colors sm:min-h-[4.5rem] sm:p-2",
                      stat ? "border-transparent" : "border-line/50 bg-raise/50 hover:bg-raise",
                      future && "opacity-45",
                      selected && "ring-2 ring-fg ring-offset-1 ring-offset-panel",
                    )}
                    style={stat ? { background: tint(stat.pnl, scale) ?? "var(--color-raise)" } : undefined}
                  >
                    <span className="flex items-center justify-between gap-1">
                      <span
                        className={cn(
                          "grid size-5 place-items-center rounded-full text-[0.6875rem] tabular-nums",
                          isToday ? "bg-hot font-bold text-bg" : stat ? "text-fg/80" : "text-faint",
                        )}
                      >
                        {day}
                      </span>
                      {stat ? <span className="hidden text-[0.625rem] text-fg/70 tabular-nums sm:inline">{stat.trades}×</span> : null}
                    </span>
                    {stat ? (
                      <span
                        className={cn(
                          "truncate text-[0.6875rem] font-semibold tabular-nums sm:text-xs",
                          // On the strongest tints coloured text loses contrast, so it turns white there.
                          intensity(stat.pnl, scale) > 0.7 ? "text-fg" : stat.pnl > 0 ? "text-up" : stat.pnl < 0 ? "text-down" : "text-muted",
                        )}
                      >
                        <span className="sm:hidden">{tiny(stat.pnl)}</span>
                        <span className="hidden sm:inline">{short(stat.pnl)}</span>
                      </span>
                    ) : null}
                  </button>
                </span>
              );
            })}
            <span
              role="gridcell"
              className="hidden min-h-[4.5rem] flex-col justify-center rounded-lg border border-line/60 px-2 text-right sm:flex"
              style={{ background: weekTotals[row].count ? tint(weekTotals[row].sum, weekScale * 1.4) : undefined }}
            >
              {weekTotals[row].count ? (
                <>
                  <span className={cn("text-xs font-semibold tabular-nums", weekTotals[row].sum >= 0 ? "text-up" : "text-down")}>{short(weekTotals[row].sum)}</span>
                  <span className="text-[0.625rem] text-fg/70">
                    {weekTotals[row].count} trade{weekTotals[row].count === 1 ? "" : "s"}
                  </span>
                </>
              ) : (
                <span className="text-[0.625rem] text-faint">—</span>
              )}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function YearGrid({
  year,
  days,
  yearDays,
  now,
  onOpen,
}: {
  year: number;
  days: Map<string, DayStat>;
  yearDays: DayStat[];
  now: Date;
  onOpen: (month: number) => void;
}) {
  const scale = Math.max(0, ...yearDays.map((day) => Math.abs(day.pnl)));
  return (
    <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
      {MONTHS.map((name, month) => {
        const list = daysInMonth(days, year, month);
        const stats = periodStats(list);
        const future = year > now.getFullYear() || (year === now.getFullYear() && month > now.getMonth());
        // Always six rows so every tile is the same height.
        const cells = monthWeeks(year, month, 0).flat();
        while (cells.length < 42) cells.push(null);
        return (
          <button
            key={name}
            type="button"
            disabled={future}
            onClick={() => onOpen(month)}
            aria-label={`${name} ${year}: ${stats.trades ? `${pnl(stats.pnl)}, ${stats.trades} closed trades` : "no closed trades"}`}
            className="flex flex-col justify-start rounded-xl border border-line/60 bg-raise/50 p-2 text-left hover:bg-raise disabled:opacity-40 disabled:hover:bg-raise/50"
          >
            <div className="flex items-baseline justify-between gap-1">
              <span className="text-sm font-semibold">{name}</span>
              <span className={cn("truncate text-[0.6875rem] font-semibold tabular-nums", !stats.trades ? "text-faint" : stats.pnl >= 0 ? "text-up" : "text-down")}>
                {stats.trades ? short(stats.pnl) : "—"}
              </span>
            </div>
            <div className="mt-2 grid grid-cols-7 gap-[2px]" aria-hidden>
              {cells.map((day, index) => {
                const stat = day ? days.get(keyOf(year, month, day)) : undefined;
                return (
                  <span
                    key={index}
                    className={cn("aspect-square rounded-[2px]", day ? "bg-chip/70" : "")}
                    style={stat ? { background: tint(stat.pnl, scale) } : undefined}
                  />
                );
              })}
            </div>
            <div className="mt-1.5 text-[0.625rem] text-faint">
              {stats.trades ? `${stats.trades} trades · ${Math.round(stats.winRate ?? 0)}%` : " "}
            </div>
          </button>
        );
      })}
    </div>
  );
}

function DayDetail({ dayKey: key, day, onClose }: { dayKey: string | null; day: DayStat | null; onClose: () => void }) {
  if (!key) {
    return <p className="mt-3 text-xs text-faint">Tap a day to see its trades. Arrow keys move between days.</p>;
  }
  return (
    <div className="mt-3 rounded-xl border border-line bg-raise/60 p-3" aria-live="polite">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-sm font-semibold">{dateLabel(key, true)}</div>
          <div className="text-xs text-faint">
            {day ? `${day.trades} closed · ${day.wins}W ${day.losses}L · ${money(day.volume)} sold` : "No closed trades this day."}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {day ? <span className={cn("text-lg font-semibold tabular-nums", day.pnl >= 0 ? "text-up" : "text-down")}>{pnl(day.pnl)}</span> : null}
          <button type="button" onClick={onClose} aria-label="Close day" className="tap grid size-7 place-items-center rounded-full text-muted hover:bg-chip hover:text-fg">
            ×
          </button>
        </div>
      </div>
      {day ? (
        <ul className="mt-2 divide-y divide-line/70">
          {day.items.map((trade) => (
            <li key={trade.id} className="flex items-center gap-2 py-1.5">
              <span className="w-16 shrink-0 whitespace-nowrap text-xs text-faint tabular-nums">
                {new Date(trade.time).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}
              </span>
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{trade.symbol}</span>
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-[0.625rem] font-semibold uppercase tracking-wide",
                  trade.source === "wallet" ? "bg-up/15 text-up" : "bg-hot/15 text-hot",
                )}
              >
                {trade.source === "wallet" ? "Wallet" : "Paper"}
              </span>
              <span className="hidden w-16 text-right text-xs text-faint tabular-nums sm:inline">{money(trade.usd)}</span>
              <span className={cn("w-20 text-right text-sm font-semibold tabular-nums", trade.pnl >= 0 ? "text-up" : "text-down")}>{pnl(trade.pnl)}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function Pills<T extends string>({
  label,
  value,
  options,
  onChange,
  small,
}: {
  label: string;
  value: T;
  options: { id: T; label: string }[];
  onChange: (id: T) => void;
  small?: boolean;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  function onKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const delta = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (!delta) return;
    event.preventDefault();
    const next = (index + delta + options.length) % options.length;
    onChange(options[next].id);
    refs.current[next]?.focus();
  }
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-full border border-line bg-raise/60 p-0.5">
      {options.map((option, index) => {
        const on = option.id === value;
        return (
          <button
            key={option.id}
            ref={(node) => {
              refs.current[index] = node;
            }}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(option.id)}
            onKeyDown={(event) => onKey(event, index)}
            className={cn(
              "rounded-full font-medium transition-colors",
              small ? "h-6 px-2.5 text-[0.6875rem]" : "h-7 px-3 text-xs",
              on ? "bg-hot text-bg" : "text-muted hover:text-fg",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function NavButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className="tap grid size-8 place-items-center rounded-full border border-line text-muted hover:bg-raise hover:text-fg disabled:opacity-35 disabled:hover:bg-transparent"
    >
      {children}
    </button>
  );
}

function dateLabel(key: string, long = false) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, long ? { weekday: "long", month: "long", day: "numeric" } : { month: "short", day: "numeric" });
}
