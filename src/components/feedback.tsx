import { useCallback, useEffect, useId, useState } from "react";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { Segmented } from "@/components/controls";
import { FEEDBACK_KINDS, FEEDBACK_MAX, feedbackProblem, kindLabel, type FeedbackKind, type FeedbackStatus } from "@/lib/feedback-core";
import { listFeedback, sendFeedback, setFeedbackStatus, type FeedbackInbox } from "@/lib/feedback";
import { cn } from "@/lib/utils";

/** Settings > Account: "Send feedback". The note lands in the admin desk's Feedback tab. */
export function FeedbackCard() {
  const id = useId();
  const [kind, setKind] = useState<FeedbackKind>("bug");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const send = useServerFn(sendFeedback);

  async function submit() {
    const problem = feedbackProblem(message);
    if (problem) {
      toast(problem);
      return;
    }
    setBusy(true);
    try {
      const result = await send({
        data: { kind, message, page: window.location.pathname, agent: navigator.userAgent },
      });
      if (!result.ok) {
        toast(result.error);
        return;
      }
      setMessage("");
      setSent(true);
      toast("Thanks, we got it");
    } catch {
      toast("Could not send that. Try again in a minute.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section data-find="Send feedback" className="rounded-2xl border border-line bg-panel p-5">
      <h3 className="font-display text-[1.5rem] font-bold leading-tight tracking-[-0.03em]">Send feedback</h3>
      <p className="mt-1 text-sm text-muted">Found a bug, a wrong price, or have an idea? Tell us here. We read every note.</p>
      <div className="mt-4 flex flex-col gap-3">
        <Segmented label="What is it about?" options={FEEDBACK_KINDS.map((k) => ({ id: k.id, label: k.label }))} value={kind} onChange={setKind} columns={2} />
        <label htmlFor={id} className="sr-only">
          Your message
        </label>
        <textarea
          id={id}
          value={message}
          maxLength={FEEDBACK_MAX}
          rows={4}
          onChange={(event) => {
            setMessage(event.target.value);
            setSent(false);
          }}
          placeholder={kind === "bug" ? "What happened, and what did you expect?" : kind === "coin" ? "Which coin, and what looks wrong?" : "Tell us more…"}
          className="w-full resize-y rounded-xl border border-line bg-raise px-3 py-2.5 text-sm text-fg placeholder:text-faint focus:border-hot focus:outline-none"
        />
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-faint">{sent ? "Sent. Thank you!" : "Never include a seed phrase or private key."}</span>
          <button
            type="button"
            disabled={busy || !message.trim()}
            onClick={() => void submit()}
            className="h-10 shrink-0 rounded-full bg-hot px-4 text-sm font-semibold text-bg disabled:opacity-50"
          >
            {busy ? "Sending…" : "Send"}
          </button>
        </div>
      </div>
    </section>
  );
}

const STATUS_TABS: { id: FeedbackStatus; label: string }[] = [
  { id: "new", label: "New" },
  { id: "done", label: "Done" },
  { id: "archived", label: "Archived" },
];

function when(at: string): string {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/** Admin desk "Feedback" tab. */
export function FeedbackDesk() {
  const [status, setStatus] = useState<FeedbackStatus>("new");
  const [inbox, setInbox] = useState<FeedbackInbox | null>(null);
  const [error, setError] = useState("");
  const load = useServerFn(listFeedback);
  const mark = useServerFn(setFeedbackStatus);

  const refresh = useCallback(() => {
    void load({ data: { status } })
      .then((next) => {
        setInbox(next);
        setError("");
      })
      .catch(() => setError("Could not load feedback."));
  }, [load, status]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  function move(id: string, next: FeedbackStatus) {
    void mark({ data: { id, status: next } })
      .then(refresh)
      .catch(() => toast("Could not update that note"));
  }

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-[1.625rem] font-bold leading-tight tracking-[-0.03em]">Feedback</h2>
          <p className="text-sm text-muted">Notes people sent from Settings. Mark them done when handled.</p>
        </div>
        <div role="tablist" aria-label="Feedback status" className="flex rounded-full border border-line bg-raise p-0.5">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={status === tab.id}
              onClick={() => setStatus(tab.id)}
              className={cn("h-7 rounded-full px-3 text-xs font-medium", status === tab.id ? "bg-hot text-bg" : "text-muted hover:text-fg")}
            >
              {tab.label}
              {inbox ? <span className="ml-1 tabular-nums opacity-70">{inbox.counts[tab.id]}</span> : null}
            </button>
          ))}
        </div>
      </div>
      {error ? <p className="text-sm text-down">{error}</p> : null}
      {inbox && inbox.rows.length === 0 ? (
        <p className="rounded-2xl border border-line bg-panel p-5 text-sm text-muted">{status === "new" ? "No new feedback. All caught up." : "Nothing here."}</p>
      ) : null}
      {inbox?.rows.map((row) => (
        <article key={row.id} className="rounded-2xl border border-line bg-panel p-4">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
            <span className={cn("rounded-full px-2 py-0.5 font-medium", row.kind === "bug" ? "bg-down/15 text-down" : row.kind === "idea" ? "bg-hot/15 text-hot" : "bg-chip text-fg")}>
              {kindLabel(row.kind)}
            </span>
            <span className="font-medium text-fg">{row.who}</span>
            {row.email ? <span className="text-faint">{row.email}</span> : null}
            {row.plan !== "free" ? <span className="text-faint">· {row.plan}</span> : null}
            <span className="ml-auto text-faint">{when(row.at)}</span>
          </div>
          <p className="mt-2 whitespace-pre-wrap break-words text-sm text-fg">{row.message}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-faint">
            {row.page ? <span>{row.page}</span> : null}
            {row.agent ? <span>· {row.agent}</span> : null}
            {row.release ? <span>· build {row.release}</span> : null}
            <span className="ml-auto flex gap-2">
              {row.status !== "done" ? (
                <button type="button" onClick={() => move(row.id, "done")} className="h-8 rounded-full border border-line px-3 font-medium text-muted hover:bg-raise hover:text-fg">
                  Mark done
                </button>
              ) : null}
              {row.status !== "archived" ? (
                <button type="button" onClick={() => move(row.id, "archived")} className="h-8 rounded-full border border-line px-3 font-medium text-muted hover:bg-raise hover:text-fg">
                  Archive
                </button>
              ) : null}
              {row.status !== "new" ? (
                <button type="button" onClick={() => move(row.id, "new")} className="h-8 rounded-full border border-line px-3 font-medium text-muted hover:bg-raise hover:text-fg">
                  Move to new
                </button>
              ) : null}
            </span>
          </div>
        </article>
      ))}
    </>
  );
}
