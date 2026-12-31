import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, Info, RotateCw, TriangleAlert, XCircle } from "lucide-react";
import { getLaunchReadiness, type Readiness } from "@/lib/readiness";
import { summary, type Check, type Group, type Level } from "@/lib/readiness-core";
import { FeeAccountCard } from "@/components/fee-account-card";
import { sendTestEmail } from "@/lib/password-reset";
import { cn } from "@/lib/utils";

const GROUPS: Group[] = ["Core", "Money", "Alerts", "Data", "Legal"];

const ICON: Record<Level, { Icon: typeof Info; cls: string; word: string }> = {
  ok: { Icon: CheckCircle2, cls: "text-up", word: "OK" },
  warn: { Icon: TriangleAlert, cls: "text-[#f5b84b]", word: "Check" },
  fail: { Icon: XCircle, cls: "text-down", word: "Fix" },
  info: { Icon: Info, cls: "text-faint", word: "Optional" },
};

/** Admin desk "Launch" tab: one list of what's set up and what still needs doing before launch. */
export function LaunchReadiness() {
  const load = useServerFn(getLaunchReadiness);
  const [data, setData] = useState<Readiness | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function refresh() {
    setBusy(true);
    void load()
      .then((next) => {
        setData(next);
        setError("");
      })
      .catch(() => setError("Couldn't run the checks. Only an admin can open this."))
      .finally(() => setBusy(false));
  }

  useEffect(refresh, [load]);

  const totals = data ? summary(data.checks) : null;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="font-display text-[1.625rem] font-bold leading-tight tracking-[-0.03em]">Launch readiness</h2>
          <p className="text-sm text-muted">Everything the live site needs before real users arrive. Secret values are never shown, only whether they look right.</p>
        </div>
        <button
          type="button"
          onClick={refresh}
          disabled={busy}
          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line px-3.5 text-sm font-medium text-muted hover:bg-raise hover:text-fg disabled:opacity-60"
        >
          <RotateCw className={cn("size-3.5", busy && "animate-spin")} aria-hidden="true" /> Check again
        </button>
      </div>

      {error ? <p className="text-sm text-down">{error}</p> : null}

      {totals ? (
        <div
          role="status"
          className={cn(
            "rounded-2xl border p-4",
            totals.ready ? "border-up/40 bg-up/10" : "border-down/40 bg-down/10",
          )}
        >
          <p className="font-display text-lg font-bold">
            {totals.ready
              ? totals.warn
                ? `Ready to launch, ${totals.warn} thing${totals.warn === 1 ? "" : "s"} worth a look`
                : "Ready to launch"
              : `${totals.fail} thing${totals.fail === 1 ? "" : "s"} to fix before launch`}
          </p>
          <p className="text-xs text-muted">
            {totals.ok} OK · {totals.warn} to check · {totals.fail} to fix · {totals.info} optional · {data?.accounts ?? 0} account{data?.accounts === 1 ? "" : "s"} ·
            checked {data ? new Date(data.checkedAt).toLocaleTimeString() : ""}
          </p>
        </div>
      ) : !error ? (
        <p className="text-sm text-muted">Checking…</p>
      ) : null}

      {data
        ? GROUPS.map((group) => {
            const rows = data.checks.filter((c) => c.group === group);
            if (!rows.length) return null;
            return (
              <section key={group} className="rounded-2xl border border-line bg-panel" aria-labelledby={`ready-${group}`}>
                <h3 id={`ready-${group}`} className="border-b border-line px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-faint">
                  {group}
                </h3>
                <ul className="divide-y divide-line">
                  {rows.map((check) => (
                    <CheckRow key={check.id} check={check} />
                  ))}
                </ul>
                {group === "Money" ? (
                  <div className="border-t border-line p-3">
                    <FeeAccountCard />
                  </div>
                ) : null}
              </section>
            );
          })
        : null}
    </div>
  );
}

function CheckRow({ check }: { check: Check }) {
  const { Icon, cls, word } = ICON[check.level];
  return (
    <li className="flex gap-3 px-4 py-3">
      <Icon className={cn("mt-0.5 size-4 shrink-0", cls)} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">
          {check.label} <span className={cn("ml-1 text-xs font-medium", cls)}>{word}</span>
        </p>
        <p className="text-sm text-muted">{check.detail}</p>
        {check.fix && check.level !== "ok" ? <p className="mt-0.5 text-xs text-faint">{check.fix}</p> : null}
        {check.id === "email" && check.level === "ok" ? <TestEmail /> : null}
      </div>
    </li>
  );
}

/** Sends the admin a real email and shows Resend's answer, so a bad key or unverified domain is obvious. */
function TestEmail() {
  const send = useServerFn(sendTestEmail);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          setResult(null);
          void send()
            .then((res) => setResult(res.ok ? { ok: true, text: `Sent to ${res.to}. Check your inbox and spam.` } : { ok: false, text: res.reason }))
            .catch(() => setResult({ ok: false, text: "Couldn't send. Wait a minute and try again." }))
            .finally(() => setBusy(false));
        }}
        className="h-8 rounded-full bg-chip px-3.5 font-medium hover:bg-line disabled:opacity-40"
      >
        {busy ? "Sending…" : "Send me a test email"}
      </button>
      <span role="status" className={result?.ok ? "text-up" : "text-down"}>
        {result?.text}
      </span>
    </div>
  );
}
