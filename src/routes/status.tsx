import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { LogoMark } from "@/components/logo";
import { LegalLinks } from "@/components/legal";
import { loadStatus, type StatusReport, type StatusRow } from "@/lib/status";
import { HEALTH_TEXT, OVERALL_TEXT, ago, uptimeLabel, type Health, type Overall } from "@/lib/status-core";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/status")({
  head: () => ({
    meta: [
      { title: "Status · MemeTrack" },
      { name: "description", content: "Live status of MemeTrack and the market data, swap and Solana services it uses." },
    ],
  }),
  component: StatusPage,
});

const REFRESH_MS = 60_000;

/* Amber (#f5b84b) for slow / limited: the palette has no warning colour. */
const DOT: Record<Health, string> = {
  up: "bg-up",
  slow: "bg-[#f5b84b]",
  limited: "bg-[#f5b84b]",
  down: "bg-down",
  unknown: "bg-chip",
};

const TEXT: Record<Health, string> = {
  up: "text-up",
  slow: "text-[#f5b84b]",
  limited: "text-[#f5b84b]",
  down: "text-down",
  unknown: "text-faint",
};

const HEADLINE: Record<Overall, { dot: string; ring: string }> = {
  operational: { dot: "bg-up", ring: "border-up/40 bg-up/10" },
  degraded: { dot: "bg-[#f5b84b]", ring: "border-[#f5b84b]/40 bg-[#f5b84b]/10" },
  outage: { dot: "bg-down", ring: "border-down/40 bg-down/10" },
};

function StatusPage() {
  const [report, setReport] = useState<StatusReport | null>(null);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let stop = false;
    const pull = () => {
      if (document.hidden) return;
      loadStatus()
        .then((next) => {
          if (stop) return;
          setReport(next);
          setFailed(false);
        })
        .catch(() => {
          if (!stop) setFailed(true);
        });
    };
    pull();
    const id = window.setInterval(pull, REFRESH_MS);
    const tick = window.setInterval(() => setNow(Date.now()), 5_000);
    const onVisible = () => {
      if (!document.hidden) pull();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stop = true;
      window.clearInterval(id);
      window.clearInterval(tick);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const head = report ? HEADLINE[report.overall] : null;

  return (
    <main id="main" className="min-h-dvh bg-bg px-4 py-8 text-fg sm:px-6 sm:py-12">
      <div className="mx-auto max-w-2xl">
        <div className="flex items-center justify-between gap-3">
          <Link to="/" className="inline-flex items-center gap-2 text-sm font-semibold tracking-tight">
            <LogoMark size={22} className="shrink-0" />
            MemeTrack
          </Link>
          <Link to="/app" className="text-sm text-muted hover:text-fg">
            Open the desk →
          </Link>
        </div>

        <h1 className="mt-8 font-display text-4xl font-bold tracking-[-0.03em] sm:text-5xl">Status</h1>

        <div
          role="status"
          aria-live="polite"
          className={cn(
            "mt-5 flex items-center gap-3 rounded-2xl border px-4 py-4",
            head ? head.ring : failed ? "border-down/40 bg-down/10" : "border-line bg-panel",
          )}
        >
          <span
            aria-hidden
            className={cn("size-3 shrink-0 rounded-full", head ? head.dot : failed ? "bg-down" : "animate-pulse bg-chip")}
          />
          <div className="min-w-0">
            <p className="text-[1.0625rem] font-semibold tracking-tight">
              {report ? OVERALL_TEXT[report.overall] : failed ? "Status check didn't answer" : "Checking…"}
            </p>
            <p className="mt-0.5 text-xs text-faint">
              {report
                ? `Checked ${ago(now - report.checkedAt)}. Refreshes every minute.`
                : failed
                  ? "The site may be having trouble. Try again in a minute."
                  : "Asking each service now."}
            </p>
          </div>
        </div>

        <ul className="mt-6 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-panel">
          {(report?.rows ?? []).map((row) => (
            <Component key={row.id} row={row} history={report?.history ?? false} />
          ))}
          {!report &&
            Array.from({ length: 6 }, (_, index) => (
              <li key={index} className="px-4 py-4">
                <div className="h-4 w-40 animate-pulse rounded bg-raise" />
                <div className="mt-2 h-3 w-56 animate-pulse rounded bg-raise" />
              </li>
            ))}
        </ul>

        {report?.history && (
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-faint">
            <span>Last 7 days, one bar a day (UTC).</span>
            <Legend health="up" label="Normal" />
            <Legend health="slow" label="Slow or limited" />
            <Legend health="down" label="Down" />
            <Legend health="unknown" label="No data" />
          </div>
        )}

        <section className="mt-8 space-y-2.5 text-sm leading-relaxed text-muted">
          <h2 className="text-[0.9375rem] font-semibold tracking-tight text-fg">What this means</h2>
          <p>
            MemeTrack reads prices from free public services. When one of them is slow or limits how often we can ask, the
            desk keeps showing the last good data and catches up on its own. Your paper book and settings live in your
            browser and are never affected.
          </p>
          <p>
            Real swaps go straight from your wallet to Jupiter. If Swaps shows Down, wait before trading: your wallet will
            still ask you to approve every transaction, and nothing is sent without it.
          </p>
          <p className="text-xs text-faint">
            For uptime monitors: <code className="rounded bg-raise px-1 py-0.5 text-[0.75rem]">/api/health</code> answers 200
            while MemeTrack works and 503 when a core part is down.
          </p>
        </section>

        <footer className="mt-12 border-t border-line pt-5">
          <LegalLinks />
          <p className="mt-3 text-xs text-faint">© 2026 MemeTrack. Non-custodial. Not financial advice.</p>
        </footer>
      </div>
    </main>
  );
}

function Component({ row, history }: { row: StatusRow; history: boolean }) {
  return (
    <li className="px-4 py-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold tracking-tight">{row.name}</p>
          <p className="mt-0.5 text-xs text-faint">{row.powers}</p>
        </div>
        <div className="shrink-0 text-right">
          <p className={cn("inline-flex items-center gap-1.5 text-sm font-medium", TEXT[row.health])}>
            <span aria-hidden className={cn("size-2 rounded-full", DOT[row.health])} />
            {HEALTH_TEXT[row.health]}
          </p>
          <p className="mt-0.5 text-xs tabular-nums text-faint">
            {row.note ?? (row.ms !== null ? `${row.ms} ms` : "")}
            {row.note && row.ms !== null ? ` · ${row.ms} ms` : ""}
          </p>
        </div>
      </div>
      {history && row.days.length > 0 && (
        <div className="mt-3 flex items-center gap-3">
          <ol className="flex flex-1 gap-1" aria-label={`${row.name}, last 7 days`}>
            {row.days.map((day) => (
              <li
                key={day.day}
                title={`${day.day}: ${HEALTH_TEXT[day.health]}${day.uptime !== null ? `, ${uptimeLabel(day.uptime)} up` : ""}`}
                className={cn("h-6 flex-1 rounded-[3px]", DOT[day.health], day.health === "unknown" && "opacity-60")}
              >
                <span className="sr-only">
                  {day.day}: {HEALTH_TEXT[day.health]}
                </span>
              </li>
            ))}
          </ol>
          <span className="w-16 shrink-0 text-right text-xs tabular-nums text-muted">{uptimeLabel(row.uptime)}</span>
        </div>
      )}
    </li>
  );
}

function Legend({ health, label }: { health: Health; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className={cn("size-2 rounded-sm", DOT[health])} />
      {label}
    </span>
  );
}
