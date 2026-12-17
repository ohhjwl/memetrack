import { INSTAGRAM_HANDLE, INSTAGRAM_URL } from "@/lib/instagram";

export function InstagramSupport({
  open,
  onDismiss,
  onFollow,
  inline = false,
}: {
  open: boolean;
  onDismiss: () => void;
  onFollow: () => void;
  /** In the page flow (under a form) instead of floating over it. */
  inline?: boolean;
}) {
  if (!open) return null;
  return (
    <aside
      aria-label="Support MemeTrack"
      className={
        inline
          ? "relative z-10 mt-4 rounded-2xl border border-line bg-panel/80 p-5 text-left"
          : "shadow-pop fixed right-4 bottom-[calc(var(--bottom-nav-h)+1rem)] left-4 z-40 max-w-xs rounded-2xl border border-line bg-panel p-5 text-left sm:left-auto sm:w-full"
      }
    >
      <p className="eyebrow">Show support</p>
      <h2 className="mt-1 font-display text-2xl font-bold tracking-[-0.03em]">Follow on Instagram</h2>
      <p className="mt-1 text-sm leading-relaxed text-muted">
        MemeTrack stays free. A follow on {INSTAGRAM_HANDLE} is the support that actually helps.
      </p>
      <a
        href={INSTAGRAM_URL}
        target="_blank"
        rel="noreferrer"
        onClick={onFollow}
        className="mt-4 grid h-11 place-items-center rounded-full bg-pay text-sm font-semibold text-bg hover:opacity-90"
      >
        Follow {INSTAGRAM_HANDLE}
      </a>
      <button type="button" onClick={onDismiss} className="mt-1 h-10 w-full rounded-full text-sm text-muted hover:text-fg">
        Not now
      </button>
    </aside>
  );
}
