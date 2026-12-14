import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { clearClientError, listClientErrors, type ClientErrorRow } from "@/lib/client-errors-admin";
import { cn } from "@/lib/utils";

function ago(iso: string) {
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms)) return "";
  const min = Math.round(ms / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}

function browser(ua: string) {
  const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
  const name = /Edg\//.test(ua) ? "Edge" : /CriOS|Chrome\//.test(ua) ? "Chrome" : /FxiOS|Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  return os ? `${name} · ${os}` : name;
}

/** Admin desk > Errors: crashes visitors hit, grouped, newest first. */
export function ErrorsDesk() {
  const list = useServerFn(listClientErrors);
  const clear = useServerFn(clearClientError);
  const [days, setDays] = useState(7);
  const [data, setData] = useState<{ rows: ClientErrorRow[]; last24h: number } | null>(null);
  const [open, setOpen] = useState("");
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    void list({ data: days })
      .then((res) => {
        setData(res);
        setFailed(false);
      })
      .catch(() => setFailed(true));
  }, [list, days]);

  useEffect(() => {
    load();
    const id = window.setInterval(load, 60_000);
    return () => window.clearInterval(id);
  }, [load]);

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="font-display text-[1.625rem] font-bold leading-tight tracking-[-0.03em]">Errors</h2>
          <p className="text-sm text-muted">
            Crashes visitors' browsers sent in, grouped by kind. No names, emails, wallet addresses or links with codes are kept.
            {data ? ` ${data.last24h} kind${data.last24h === 1 ? "" : "s"} seen in the last 24 h.` : ""}
          </p>
        </div>
        <div className="flex gap-1">
          {[1, 7, 30].map((d) => (
            <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)} className={cn("h-8 rounded-full px-3 text-xs font-medium", days === d ? "bg-fg text-bg" : "border border-line text-muted hover:bg-raise")}>
              {d === 1 ? "24 h" : `${d} days`}
            </button>
          ))}
        </div>
      </div>
      {failed ? <p className="text-sm text-down">Couldn't load errors. Is the database migrated (0037)?</p> : null}
      {data && data.rows.length === 0 ? (
        <p className="rounded-2xl border border-line bg-panel p-5 text-sm text-muted">No crashes reported in this period.</p>
      ) : null}
      {data?.rows.map((row) => (
        <article key={row.fingerprint} className="rounded-2xl border border-line bg-panel p-3">
          <div className="flex items-start justify-between gap-3">
            <button type="button" aria-expanded={open === row.fingerprint} onClick={() => setOpen(open === row.fingerprint ? "" : row.fingerprint)} className="min-w-0 flex-1 text-left">
              <p className="break-words font-mono text-[13px] text-fg">{row.message}</p>
              <p className="mt-1 text-xs text-faint">
                <span className="font-semibold text-down tabular-nums">{row.count.toLocaleString()}×</span> · last {ago(row.lastSeen)} · first {ago(row.firstSeen)} · {row.url || "?"} · {browser(row.userAgent)}
                {row.release ? ` · build ${row.release}` : ""} · {row.source}
              </p>
            </button>
            <button
              type="button"
              onClick={() =>
                void clear({ data: row.fingerprint })
                  .then(() => {
                    toast("Marked fixed. It comes back if it happens again.");
                    load();
                  })
                  .catch(() => toast("Could not clear it"))
              }
              className="h-8 shrink-0 rounded-full border border-line px-3 text-xs font-medium text-muted hover:bg-raise hover:text-fg"
            >
              Mark fixed
            </button>
          </div>
          {open === row.fingerprint ? (
            <pre tabIndex={0} className="mt-2 max-h-72 overflow-auto rounded-xl bg-bg p-3 font-mono text-[11px] leading-relaxed text-muted">{row.stack || "No stack trace sent."}{`\n\n${row.userAgent}`}</pre>
          ) : null}
        </article>
      ))}
    </>
  );
}
