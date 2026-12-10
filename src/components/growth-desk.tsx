import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { growthReport } from "@/lib/growth";
import { shortDay, weekChange, type DayPoint, type Growth } from "@/lib/growth-core";
import { cn } from "@/lib/utils";

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-2xl border border-line bg-panel p-4">
      <p className="text-xs font-medium text-muted">{label}</p>
      <p className="mt-1 font-display text-[1.75rem] font-bold leading-none tracking-[-0.03em] tabular-nums">{value}</p>
      {note ? <p className="mt-2 text-xs text-faint">{note}</p> : null}
    </div>
  );
}

/** 30 daily columns; hover or tap a column for its value. */
function Days({ title, points, color, unit }: { title: string; points: DayPoint[]; color: string; unit: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...points.map((p) => p.value));
  const shown = hover !== null ? points[hover] : points[points.length - 1];
  const total = points.reduce((n, p) => n + p.value, 0);
  return (
    <section className="rounded-2xl border border-line bg-panel p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        <p className="text-xs tabular-nums text-muted">
          {shown ? `${hover !== null ? shortDay(shown.day) : "Today"}: ${shown.value.toLocaleString()} ${unit}` : ""}
        </p>
      </div>
      <div className="mt-3 flex h-28 items-end gap-[2px]" onMouseLeave={() => setHover(null)}>
        {points.map((p, i) => (
          <button
            key={p.day}
            type="button"
            aria-label={`${shortDay(p.day)}: ${p.value} ${unit}`}
            onMouseEnter={() => setHover(i)}
            onFocus={() => setHover(i)}
            onClick={() => setHover(i)}
            className={cn("flex h-full min-w-0 flex-1 items-end rounded-t-[3px]", hover === i && "bg-fg/[0.05]")}
          >
            <span className="block w-full rounded-t-[3px]" style={{ height: `${(p.value / max) * 100}%`, minHeight: p.value > 0 ? 2 : 0, background: color }} />
          </button>
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-[0.6875rem] text-faint">
        <span>{points[0] ? shortDay(points[0].day) : ""}</span>
        <span>{total.toLocaleString()} in 30 days</span>
        <span>Today</span>
      </div>
    </section>
  );
}

/** Admin desk > Growth: sign-ups, active traders, the first-30-days funnel and retention. */
export function GrowthDesk() {
  const load = useServerFn(growthReport);
  const [data, setData] = useState<Growth | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const run = () =>
      void load()
        .then((res) => {
          setData(res);
          setFailed(false);
        })
        .catch(() => setFailed(true));
    run();
    const id = window.setInterval(run, 120_000);
    return () => window.clearInterval(id);
  }, [load]);

  return (
    <>
      <div>
        <h2 className="font-display text-[1.625rem] font-bold leading-tight tracking-[-0.03em]">Growth</h2>
        <p className="text-sm text-muted">Sign-ups and who keeps trading. Active means made a paper trade that day (UTC). Only admins can see this.</p>
      </div>
      {failed ? <p className="text-sm text-down">Couldn't load growth numbers.</p> : null}
      {!data && !failed ? <p className="text-sm text-muted">Loading…</p> : null}
      {data ? (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="Accounts" value={data.users.toLocaleString()} note={`${data.signups7.toLocaleString()} new this week${weekChange(data.signups7, data.signupsPrev7) ? `, ${weekChange(data.signups7, data.signupsPrev7)}` : ""}`} />
            <Stat label="Active today" value={data.dau.toLocaleString()} />
            <Stat label="Active 7 days" value={data.wau.toLocaleString()} note={data.mau ? `${Math.round((data.wau / data.mau) * 100)}% of 30-day actives` : undefined} />
            <Stat label="Active 30 days" value={data.mau.toLocaleString()} note={data.users ? `${Math.round((data.mau / data.users) * 100)}% of accounts` : undefined} />
          </div>
          <div className="grid gap-2 lg:grid-cols-2">
            <Days title="Sign-ups per day" points={data.signupsByDay} color="#c8f169" unit="sign-ups" />
            <Days title="Active traders per day" points={data.activeByDay} color="#3ee08f" unit="traders" />
          </div>
          <section className="rounded-2xl border border-line bg-panel p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold">Accounts made in the last 30 days</h3>
              <p className="text-xs text-faint">{data.referred30.toLocaleString()} came from an invite link</p>
            </div>
            <ol className="mt-3 grid gap-2">
              {data.funnel.map((step) => (
                <li key={step.id} className="grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)_auto] items-center gap-3 text-sm">
                  <span className="truncate text-muted">{step.label}</span>
                  <span className="h-6 overflow-hidden rounded-md bg-raise">
                    <span className="block h-full rounded-md bg-hot/80" style={{ width: `${Math.min(100, step.ofAll)}%`, minWidth: step.count > 0 ? 3 : 0 }} />
                  </span>
                  <span className="w-28 text-right tabular-nums">
                    <span className="font-semibold">{step.count.toLocaleString()}</span>
                    <span className="text-faint"> · {step.ofAll}%</span>
                  </span>
                </li>
              ))}
            </ol>
          </section>
          <div className="grid grid-cols-2 gap-2">
            <Stat label="Came back day 1" value={`${data.d1.pct}%`} note={`${data.d1.kept.toLocaleString()} of ${data.d1.cohort.toLocaleString()} traded 24–48 h after signing up`} />
            <Stat label="Came back week 2" value={`${data.d7.pct}%`} note={`${data.d7.kept.toLocaleString()} of ${data.d7.cohort.toLocaleString()} traded on days 7–13`} />
          </div>
        </>
      ) : null}
    </>
  );
}
