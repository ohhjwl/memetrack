import { useEffect, useRef, useState } from "react";
import { useModal } from "@/lib/a11y";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Segmented } from "@/components/controls";
import { getMyPositionShare, getMySeasonShare, getMyShare, getMyTradeShare, type ShareBundle } from "@/lib/share";
import { SHARE_PERIODS, xIntentUrl, type SharePeriod } from "@/lib/share-card-core";
import { cn } from "@/lib/utils";

/** What a share sheet shows: your results for a period, one closed sell, or an open position. */
export type ShareTarget =
  | { kind: "results" }
  | { kind: "trade"; fillId?: string; tradeId?: string; symbol?: string }
  | { kind: "position"; tokenId: string; symbol?: string }
  | { kind: "season"; week: string; season: number };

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
      {open ? <ShareSheet target={{ kind: "results" }} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/**
 * Small "Share" button for a closed sell or an open position. `fallback` saves a
 * plain on-device card when the server card can't be made (signed out, or the
 * fill hasn't reached the ledger yet).
 */
export function ShareCardButton({
  target,
  fallback,
  className,
  label = "Share",
}: {
  target: Exclude<ShareTarget, { kind: "results" }>;
  fallback?: () => void;
  className?: string;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={target.kind === "season" ? `Share Season ${target.season} result` : target.symbol ? `Share ${target.symbol} card` : "Share card"}
        className={cn("inline-flex h-8 items-center gap-1 rounded-full border border-line px-3 text-xs font-medium hover:bg-raise", className)}
      >
        <ShareIcon />
        {label}
      </button>
      {open ? <ShareSheet target={target} fallback={fallback} onClose={() => setOpen(false)} /> : null}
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

const TITLES: Record<ShareTarget["kind"], string> = {
  results: "Share your results",
  trade: "Share this trade",
  position: "Share this position",
  season: "Share your season",
};

function ShareSheet({ target, onClose, fallback }: { target: ShareTarget; onClose: () => void; fallback?: () => void }) {
  const loadResults = useServerFn(getMyShare);
  const loadTrade = useServerFn(getMyTradeShare);
  const loadPosition = useServerFn(getMyPositionShare);
  const loadSeason = useServerFn(getMySeasonShare);
  const [period, setPeriod] = useState<SharePeriod>("all");
  const [bundles, setBundles] = useState<Partial<Record<string, ShareBundle>>>({});
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState<"" | "link" | "profile">("");
  const key = target.kind === "results" ? `results:${period}` : target.kind === "season" ? `season:${target.week}` : target.kind;
  const data = bundles[key] ?? null;

  useEffect(() => {
    if (bundles[key]) return;
    let live = true;
    setFailed(false);
    const run =
      target.kind === "results"
        ? loadResults({ data: { period } })
        : target.kind === "trade"
          ? loadTrade({ data: { fillId: target.fillId, tradeId: target.tradeId } })
          : target.kind === "season"
            ? loadSeason({ data: { season: target.week } })
            : loadPosition({ data: { tokenId: target.tokenId } });
    void run
      .then((next) => {
        if (live) setBundles((prev) => ({ ...prev, [key]: next }));
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const sheetRef = useRef<HTMLDivElement>(null);
  useModal(sheetRef, true, onClose);

  const ready = data?.state === "ok";
  const link = ready ? data.link : "";
  const text = data?.text ?? "";
  const fileName =
    target.kind === "results"
      ? `memetrack-results${period === "all" ? "" : `-${period}`}.png`
      : target.kind === "season"
        ? `memetrack-season-${target.season}.png`
        : `memetrack-${(data?.trade?.symbol || target.symbol || "coin").toLowerCase().replace(/[^a-z0-9]+/g, "")}-${target.kind}.png`;

  async function copy(value: string, which: "link" | "profile") {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(which);
      toast(which === "link" ? "Link copied" : "Profile link copied");
      globalThis.setTimeout(() => setCopied(""), 2000);
    } catch {
      toast("Couldn't copy. Press and hold the link to copy it.");
    }
  }

  function download() {
    if (!data?.image) return;
    const a = document.createElement("a");
    a.href = data.image;
    a.download = fileName;
    a.click();
  }

  async function nativeShare() {
    if (!data?.image) return;
    try {
      const blob = await (await fetch(data.image)).blob();
      const file = new File([blob], fileName, { type: "image/png" });
      const payload: ShareData = link ? { text, url: link, files: [file] } : { text, files: [file] };
      if (navigator.canShare && !navigator.canShare(payload)) {
        await navigator.share(link ? { text, url: link } : { text });
      } else {
        await navigator.share(payload);
      }
    } catch {
      /* closed the share sheet */
    }
  }

  const canNativeShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const subtitle =
    target.kind === "results"
      ? period === "all"
        ? "From the leaderboard ledger: server prices, all-time paper P&L."
        : "Closed paper trades in this window, priced by the server."
      : target.kind === "trade"
        ? "This sell from the leaderboard ledger, at the server's price."
        : target.kind === "season"
          ? "Your final result that week, from the season's settled standings."
          : "Your open paper position, marked to the live price.";
  const emptyText =
    target.kind === "results"
      ? period === "all"
        ? "Make a paper trade first. Your card fills in once the server has priced your first fill."
        : "No paper trades in this window yet. Pick a longer one."
      : target.kind === "trade"
        ? "This sell isn't on the server ledger yet. Give it a few seconds, or save a simple card instead."
        : target.kind === "season"
          ? "No result was kept for you that season."
          : "This position isn't on the server ledger yet. Give it a few seconds, or save a simple card instead.";

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div
        ref={sheetRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={TITLES[target.kind]}
        onClick={(event) => event.stopPropagation()}
        className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl border border-line bg-panel p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-fg shadow-pop sm:rounded-3xl sm:p-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-[1.5rem] font-bold leading-tight tracking-[-0.03em]">{TITLES[target.kind]}</h2>
            <p className="mt-0.5 text-xs text-faint">{subtitle}</p>
          </div>
          <button type="button" onClick={onClose} className="h-8 shrink-0 rounded-full border border-line px-3 text-sm font-medium text-muted hover:bg-raise hover:text-fg">
            Close
          </button>
        </div>

        {target.kind === "results" ? (
          <div className="mt-3">
            <Segmented label="Period" options={SHARE_PERIODS.map((item) => ({ id: item.id, label: item.label }))} value={period} onChange={setPeriod} />
          </div>
        ) : null}

        <div className="mt-3 overflow-hidden rounded-2xl ring-1 ring-line">
          {data?.image ? (
            <img src={data.image} alt={`Your MemeTrack ${target.kind === "results" ? "results" : target.kind === "season" ? `Season ${target.season} result` : target.kind} card`} width={1200} height={630} className="block h-auto w-full" />
          ) : (
            <div className={cn("grid aspect-[1200/630] w-full place-items-center bg-raise px-6 text-center text-sm text-muted", !failed && !data && "animate-pulse")}>
              {failed
                ? fallback
                  ? "Sign in to make a server-priced card, or save a simple one below."
                  : "Couldn't make your card. Try again in a moment."
                : data
                  ? "Nothing to show yet."
                  : "Making your card…"}
            </div>
          )}
        </div>

        {data && !ready ? <p className="mt-3 rounded-xl bg-raise px-3 py-2 text-sm text-muted">{emptyText}</p> : null}
        {ready && data.hidden ? (
          <p className="mt-3 rounded-xl bg-raise px-3 py-2 text-sm text-muted">
            You&apos;re hidden from the leaderboard, so your public links are off and nobody can open them. You can still
            download the image. To share a link, turn on <span className="font-semibold text-fg">Settings → Trader leaderboard</span>.
          </p>
        ) : null}

        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
          <a
            href={link ? xIntentUrl(text, link) : undefined}
            target="_blank"
            rel="noopener noreferrer"
            aria-disabled={!link}
            onClick={(event) => {
              if (!link) event.preventDefault();
            }}
            className={cn(
              "col-span-2 inline-flex h-10 items-center justify-center gap-2 rounded-full bg-hot text-sm font-semibold text-bg sm:col-span-1",
              link ? "hover:opacity-90" : "pointer-events-none opacity-40",
            )}
          >
            <XIcon />
            Share to X
          </a>
          <button
            type="button"
            disabled={!link}
            onClick={() => void copy(link, "link")}
            className="inline-flex h-10 items-center justify-center rounded-full border border-line text-sm font-semibold hover:bg-raise disabled:opacity-40 disabled:hover:bg-transparent"
          >
            {copied === "link" ? "Copied" : "Copy link"}
          </button>
          <button
            type="button"
            disabled={!ready || !data?.image}
            onClick={download}
            className="inline-flex h-10 items-center justify-center rounded-full border border-line text-sm font-semibold hover:bg-raise disabled:opacity-40 disabled:hover:bg-transparent"
          >
            Download image
          </button>
        </div>
        {canNativeShare && ready && data?.image ? (
          <button type="button" onClick={() => void nativeShare()} className="mt-2 h-10 w-full rounded-full border border-line text-sm font-semibold hover:bg-raise sm:hidden">
            More apps…
          </button>
        ) : null}
        {fallback && (failed || (data && !ready)) ? (
          <button
            type="button"
            onClick={fallback}
            className="mt-2 h-10 w-full rounded-full border border-line text-sm font-semibold hover:bg-raise"
          >
            Save a simple card
          </button>
        ) : null}

        {link ? (
          <div className="mt-3 flex items-center gap-2 rounded-xl bg-raise px-3 py-2">
            <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted">{link}</span>
          </div>
        ) : null}
        {data?.profile && data.profile !== link ? (
          <button
            type="button"
            onClick={() => void copy(data.profile, "profile")}
            className="mt-2 flex w-full items-center justify-between gap-2 rounded-xl border border-line px-3 py-2 text-left text-sm hover:bg-raise"
          >
            <span className="min-w-0">
              <span className="block font-semibold">Your public profile</span>
              <span className="block truncate font-mono text-xs text-muted">{data.profile}</span>
            </span>
            <span className="shrink-0 text-xs font-semibold text-hot">{copied === "profile" ? "Copied" : "Copy"}</span>
          </button>
        ) : null}
        <p className="mt-3 text-[0.6875rem] leading-relaxed text-faint">
          Anyone with a link sees your board name, rank, paper P&amp;L, win rate, open positions and closed trades. Never
          your email or wallets. Hiding yourself from the board turns every link off.
        </p>
      </div>
    </div>
  );
}
