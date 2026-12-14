import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { NEWS_BODY_MAX, NEWS_TITLE_MAX, cleanNews, hoursLabel, newsProblem } from "@/lib/news-core";
import { newsStatus, sendNews, type NewsStatus } from "@/lib/news";
import { cn } from "@/lib/utils";

const field = "w-full rounded-xl border border-line bg-raise px-3 py-2.5 text-sm text-fg placeholder:text-faint focus:border-hot focus:outline-none";

/** Admin desk: send a "MemeTrack news" push / Telegram note to everyone with alerts on. */
export function NewsCard() {
  const [status, setStatus] = useState<NewsStatus | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [path, setPath] = useState("/app");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState("");
  const load = useServerFn(newsStatus);
  const send = useServerFn(sendNews);

  const refresh = useCallback(() => {
    void load()
      .then(setStatus)
      .catch(() => setStatus(null));
  }, [load]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const draft = cleanNews({ title, body, path });
  const problem = newsProblem(draft);
  const channelsReady = Boolean(status && (status.pushReady || status.telegramReady));
  const canResume = Boolean(status?.last && status.lastRemaining > 0 && status.cooldownMs > 0);

  async function runAll(first: Parameters<typeof send>[0]["data"]) {
    let input = first;
    let reached = 0;
    for (let round = 0; round < 50; round += 1) {
      const result = await send({ data: input });
      if (!result.ok) {
        toast(result.error);
        return;
      }
      reached += result.reached;
      setBusy(result.remaining > 0 ? `Sending… ${reached} reached, ${result.remaining} left` : "");
      if (result.remaining === 0) break;
      input = { resume: result.id };
    }
    toast(`Sent to ${reached} ${reached === 1 ? "person" : "people"}`);
    setTitle("");
    setBody("");
    setConfirming(false);
  }

  async function go(kind: "test" | "all" | "resume") {
    setBusy(kind === "test" ? "Sending test…" : "Sending…");
    try {
      if (kind === "test") {
        const result = await send({ data: { ...draft, test: true } });
        toast(result.ok ? "Test sent to your devices" : result.error);
      } else if (kind === "resume" && status?.last) {
        await runAll({ resume: status.last.id });
      } else {
        await runAll({ ...draft });
      }
    } catch {
      toast("Could not send. Try again.");
    } finally {
      setBusy("");
      refresh();
    }
  }

  return (
    <section className="rounded-2xl border border-line bg-panel p-5">
      <h3 className="font-display text-[1.5rem] font-bold leading-tight tracking-[-0.03em]">Announce</h3>
      <p className="mt-1 text-sm text-muted">
        A push and Telegram note to everyone with alerts on who kept "MemeTrack news" on
        {status ? ` (${status.audience.toLocaleString("en-US")} ${status.audience === 1 ? "person" : "people"} now)` : ""}. One a day, for real news only.
      </p>
      {status && !channelsReady ? <p className="mt-2 text-sm text-down">Push and Telegram aren't set up, so nothing can be sent.</p> : null}
      {status?.last ? (
        <p className="mt-2 text-xs text-faint">
          Last: "{status.last.title}" on {new Date(status.last.at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
          {status.cooldownMs > 0 ? `. Next one in ${hoursLabel(status.cooldownMs)}.` : "."}
        </p>
      ) : null}
      {canResume ? (
        <button
          type="button"
          disabled={Boolean(busy)}
          onClick={() => void go("resume")}
          className="mt-3 h-10 rounded-full border border-hot px-4 text-sm font-semibold text-hot disabled:opacity-50"
        >
          Finish sending ({status?.lastRemaining} left)
        </button>
      ) : null}
      <div className="mt-4 flex flex-col gap-3">
        <input
          aria-label="Title"
          value={title}
          maxLength={NEWS_TITLE_MAX}
          onChange={(e) => {
            setTitle(e.target.value);
            setConfirming(false);
          }}
          placeholder="Title, e.g. Weekly seasons are live"
          className={field}
        />
        <textarea
          aria-label="Message"
          value={body}
          maxLength={NEWS_BODY_MAX}
          rows={2}
          onChange={(e) => {
            setBody(e.target.value);
            setConfirming(false);
          }}
          placeholder="One or two short sentences."
          className={cn(field, "resize-none")}
        />
        <input aria-label="Opens" value={path} onChange={(e) => setPath(e.target.value)} placeholder="/app" className={field} />
        {title || body ? (
          <div className="rounded-xl border border-line/60 bg-raise px-3.5 py-3" aria-label="Preview">
            <p className="text-sm font-semibold">{draft.title || "Title"}</p>
            <p className="text-xs text-muted">{draft.body || "Message"}</p>
            <p className="mt-1 text-[0.6875rem] text-faint">Opens {draft.path}</p>
          </div>
        ) : null}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {busy ? <span className="mr-auto text-xs text-faint">{busy}</span> : null}
          <button
            type="button"
            disabled={Boolean(busy) || Boolean(problem) || !channelsReady}
            onClick={() => void go("test")}
            className="h-10 rounded-full border border-line px-4 text-sm font-medium text-muted hover:bg-raise hover:text-fg disabled:opacity-50"
          >
            Send test to me
          </button>
          {confirming ? (
            <button
              type="button"
              disabled={Boolean(busy)}
              onClick={() => void go("all")}
              className="h-10 rounded-full bg-down px-4 text-sm font-semibold text-bg disabled:opacity-50"
            >
              Yes, send to {status?.audience ?? 0}
            </button>
          ) : (
            <button
              type="button"
              disabled={Boolean(busy) || Boolean(problem) || !channelsReady || !status?.audience || (status?.cooldownMs ?? 0) > 0}
              onClick={() => setConfirming(true)}
              className="h-10 rounded-full bg-hot px-4 text-sm font-semibold text-bg disabled:opacity-50"
            >
              Send to everyone…
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
