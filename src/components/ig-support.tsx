import { INSTAGRAM_HANDLE, INSTAGRAM_URL } from "@/lib/instagram";

export function InstagramSupport({ open, onDismiss, onFollow }: { open: boolean; onDismiss: () => void; onFollow: () => void }) {
  if (!open) return null;
  return (
    <div className="shadow-pop fixed right-4 bottom-4 left-4 z-40 max-w-xs rounded-2xl border border-line bg-panel p-5 text-left sm:left-auto sm:w-full">
      <p className="eyebrow">Show support</p>
      <h2 className="mt-1 font-display text-2xl font-normal tracking-tight">Follow on Instagram</h2>
      <p className="mt-1 text-sm leading-relaxed text-muted">
        MemeTrack stays free. A follow on {INSTAGRAM_HANDLE} is the support that actually helps.
      </p>
      <a
        href={INSTAGRAM_URL}
        target="_blank"
        rel="noreferrer"
        onClick={onFollow}
        className="mt-4 grid h-10 place-items-center rounded-full bg-pay text-sm font-semibold text-fg hover:opacity-90"
      >
        Follow {INSTAGRAM_HANDLE}
      </a>
      <button type="button" onClick={onDismiss} className="mt-1 h-9 w-full rounded-full text-sm text-muted hover:text-fg">
        Not now
      </button>
    </div>
  );
}
