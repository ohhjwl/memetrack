import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { getMyShare, type ShareStats } from "@/lib/share";
import { sharePath, shareText, xIntentUrl } from "@/lib/share-card-core";
import { cn } from "@/lib/utils";

type Loaded = { stats: ShareStats; origin: string; image: string };

/** "Share results" pill. Opens the share sheet for the signed-in trader's own card. */
export function ShareResultsButton({ className, label = "Share results" }: { className?: string; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn("inline-flex h-8 items-center gap-1.5 rounded-full bg-fg px-3.5 text-sm font-semibold text-bg hover:opacity-90", className)}
      >
        <ShareIcon />
        {label}
      </button>
      {open ? <ShareSheet onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function ShareIcon() {
  return (
    <svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10 13V3M6 7l4-4 4 4" />
      <path d="M4 11v4.5A1.5 1.5 0 0 0 5.5 17h9a1.5 1.5 0 0 0 1.5-1.5V11" />
    </svg>
  );
}

function XIcon() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
      <path d="M17.75 3h3.07l-6.7 7.66L22 21h-6.17l-4.83-6.32L5.47 21H2.4l7.17-8.2L2 3h6.33l4.37 5.77L17.75 3Zm-1.08 16.2h1.7L7.4 4.73H5.58L16.67 19.2Z" />
    </svg>
  );
}

function ShareSheet({ onClose }: { onClose: () => void }) {
  const load = useServerFn(getMyShare);
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let live = true;
    void load()
      .then((next) => {
        if (live) setData(next);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [load]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const stats = data?.stats;
  const hasTrades = Boolean(stats?.found && stats.trades > 0);
  const linkOn = hasTrades && !stats?.hidden;
  const link = data && stats ? `${data.origin}${sharePath(stats.id)}` : "";
  const text = stats ? shareText(stats) : "";

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      toast("Link copied");
      globalThis.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast("Couldn't copy. Press and hold the link to copy it.");
    }
  }

  function download() {
    if (!data) return;
    const a = document.createElement("a");
    a.href = data.image;
    a.download = "memetrack-results.png";
    a.click();
  }

  async function nativeShare() {
    if (!data) return;
    try {
      const blob = await (await fetch(data.image)).blob();
      const file = new File([blob], "memetrack-results.png", { type: "image/png" });
      const payload: ShareData = linkOn ? { text, url: link, files: [file] } : { text, files: [file] };
      if (navigator.canShare && !navigator.canShare(payload)) {
        await navigator.share(linkOn ? { text, url: link } : { text });
      } else {
        await navigator.share(payload);
      }
    } catch {
      /* closed the share sheet */
    }
  }

  const canNativeShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Share your results"
        onClick={(event) => event.stopPropagation()}
        className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl border border-line bg-panel p-4 text-fg shadow-pop sm:rounded-3xl sm:p-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-[1.5rem] font-normal leading-tight tracking-tight">Share your results</h2>
            <p className="mt-0.5 text-xs text-faint">From the leaderboard ledger: server prices, all-time paper P&amp;L.</p>
          </div>
          <button type="button" onClick={onClose} className="h-8 shrink-0 rounded-full border border-line px-3 text-sm font-medium text-muted hover:bg-raise hover:text-fg">
            Close
          </button>
        </div>

        <div className="mt-4 overflow-hidden rounded-2xl ring-1 ring-line">
          {data ? (
            <img src={data.image} alt="Your MemeTrack results card" width={1200} height={630} className="block h-auto w-full" />
          ) : (
            <div className={cn("grid aspect-[1200/630] w-full place-items-center bg-raise text-sm text-muted", !failed && "animate-pulse")}>
              {failed ? "Couldn't make your card. Try again in a moment." : "Making your card…"}
            </div>
          )}
        </div>

        {data && !hasTrades ? (
          <p className="mt-3 rounded-xl bg-raise px-3 py-2 text-sm text-muted">
            Make a paper trade first. Your card fills in once the server has priced your first fill.
          </p>
        ) : null}
        {data && hasTrades && stats?.hidden ? (
          <p className="mt-3 rounded-xl bg-raise px-3 py-2 text-sm text-muted">
            You&apos;re hidden from the leaderboard, so your public link is off and nobody can open it. You can still
            download the image. To share a link, turn on <span className="font-semibold text-fg">Settings → Trader leaderboard</span>.
          </p>
        ) : null}

        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
          <a
            href={linkOn ? xIntentUrl(text, link) : undefined}
            target="_blank"
            rel="noopener noreferrer"
            aria-disabled={!linkOn}
            onClick={(event) => {
              if (!linkOn) event.preventDefault();
            }}
            className={cn(
              "col-span-2 inline-flex h-10 items-center justify-center gap-2 rounded-full bg-fg text-sm font-semibold text-bg sm:col-span-1",
              linkOn ? "hover:opacity-90" : "pointer-events-none opacity-40",
            )}
          >
            <XIcon />
            Share to X
          </a>
          <button
            type="button"
            disabled={!linkOn}
            onClick={() => void copyLink()}
            className="inline-flex h-10 items-center justify-center rounded-full border border-line text-sm font-semibold hover:bg-raise disabled:opacity-40 disabled:hover:bg-transparent"
          >
            {copied ? "Copied" : "Copy link"}
          </button>
          <button
            type="button"
            disabled={!data || !hasTrades}
            onClick={download}
            className="inline-flex h-10 items-center justify-center rounded-full border border-line text-sm font-semibold hover:bg-raise disabled:opacity-40 disabled:hover:bg-transparent"
          >
            Download image
          </button>
        </div>
        {canNativeShare && data && hasTrades ? (
          <button type="button" onClick={() => void nativeShare()} className="mt-2 h-10 w-full rounded-full border border-line text-sm font-semibold hover:bg-raise sm:hidden">
            More apps…
          </button>
        ) : null}

        {linkOn ? (
          <div className="mt-3 flex items-center gap-2 rounded-xl bg-raise px-3 py-2">
            <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted">{link}</span>
          </div>
        ) : null}
        <p className="mt-3 text-[11px] leading-relaxed text-faint">
          Anyone with the link sees your board name, rank, paper P&amp;L, win rate and best trade. Never your email or wallets.
          Hiding yourself from the board turns the link off.
        </p>
      </div>
    </div>
  );
}
