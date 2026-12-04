import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Download, MoreVertical, PlusSquare, Share, X } from "lucide-react";
import { LogoMark } from "@/components/logo";
import { cn } from "@/lib/utils";
import { useModal } from "@/lib/a11y";
import {
  countVisit,
  deviceKind,
  dismissInstallNudge,
  installNudgeDismissed,
  iosNonSafari,
  promptInstall,
  useInstallState,
  type DeviceKind,
} from "@/lib/pwa";

/** Settings card: install button where the browser offers one, steps everywhere else. */
export function InstallAppCard() {
  const { canPrompt, installed } = useInstallState();
  const [kind, setKind] = useState<DeviceKind>("other");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => setKind(deviceKind()), []);

  async function install() {
    setBusy(true);
    try {
      await promptInstall();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="install-card-title" className="rounded-2xl border border-line bg-panel p-4">
      <div className="flex items-start gap-3">
        <LogoMark size={44} className="shrink-0 rounded-xl" />
        <div className="min-w-0 flex-1">
          <h2 id="install-card-title" className="text-sm font-semibold tracking-tight">
            MemeTrack app
          </h2>
          <p className="mt-0.5 text-sm text-muted">
            {installed
              ? "Installed on this device. It opens full screen from your home screen or dock."
              : "Add MemeTrack to your home screen. It opens full screen like a phone app, and iPhone price alerts need it."}
          </p>
        </div>
      </div>
      {installed ? null : (
        <div className="mt-3 flex flex-wrap gap-2">
          {canPrompt ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void install()}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-fg px-4 text-sm font-semibold text-bg disabled:opacity-60"
            >
              <Download className="size-4" aria-hidden />
              {busy ? "Installing…" : "Install app"}
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="inline-flex h-10 items-center rounded-full border border-line px-4 text-sm font-medium text-muted hover:bg-raise hover:text-fg"
          >
            {kind === "ios" ? "Show me how" : canPrompt ? "Other devices" : "How to install"}
          </button>
        </div>
      )}
      {open ? <InstallSheet kind={kind} onClose={() => setOpen(false)} /> : null}
    </section>
  );
}

/**
 * The nudge on the desk. Shows to a returning visitor (second visit, or after
 * 40 seconds) who hasn't installed and hasn't said no in the last 14 days.
 * Android and desktop Chrome/Edge get the browser's own install dialog; iPhone
 * gets the Share → Add to Home Screen steps.
 */
export function InstallBanner({ suppress = false }: { suppress?: boolean } = {}) {
  const { canPrompt, installed } = useInstallState();
  const [ready, setReady] = useState(false);
  const [hidden, setHidden] = useState(true);
  const [kind, setKind] = useState<DeviceKind>("other");
  const [sheet, setSheet] = useState(false);

  useEffect(() => {
    setKind(deviceKind());
    setHidden(installNudgeDismissed());
    const visits = countVisit();
    if (visits >= 2) {
      const t = window.setTimeout(() => setReady(true), 4000);
      return () => window.clearTimeout(t);
    }
    const t = window.setTimeout(() => setReady(true), 40_000);
    return () => window.clearTimeout(t);
  }, []);

  const ios = kind === "ios";
  const eligible = !installed && !hidden && ready && !suppress && (canPrompt || ios);
  if (!eligible && !sheet) return null;

  function close() {
    dismissInstallNudge();
    setHidden(true);
  }

  return (
    <>
      {eligible ? (
        <div
          role="region"
          aria-label="Install MemeTrack"
          className={cn(
            "shadow-pop fixed z-40 flex items-center gap-3 rounded-2xl border border-line bg-panel p-3",
            "inset-x-3 bottom-[calc(var(--bottom-nav-h)+0.75rem)] md:inset-x-auto md:right-4 md:bottom-14 md:w-[22rem]",
          )}
        >
          <LogoMark size={40} className="shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold leading-tight">Get the MemeTrack app</p>
            <p className="mt-0.5 text-xs leading-snug text-muted">Full screen, one tap from your home screen.</p>
          </div>
          <button
            type="button"
            onClick={() => (canPrompt ? void promptInstall() : setSheet(true))}
            className="h-9 shrink-0 rounded-full bg-fg px-3.5 text-xs font-semibold text-bg"
          >
            {canPrompt ? "Install" : "How"}
          </button>
          <button
            type="button"
            aria-label="Not now"
            onClick={close}
            className="-mr-1 grid size-9 shrink-0 place-items-center rounded-full text-faint hover:bg-raise hover:text-fg"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
      ) : null}
      {sheet ? (
        <InstallSheet
          kind={kind}
          onClose={() => {
            setSheet(false);
            close();
          }}
        />
      ) : null}
    </>
  );
}

/** Step-by-step install help, as a bottom sheet on phones and a dialog on wider screens. */
export function InstallSheet({ kind, onClose }: { kind: DeviceKind; onClose: () => void }) {
  const titleId = useId();
  const sheetRef = useRef<HTMLDivElement>(null);
  useModal(sheetRef, true, onClose);

  const wrongBrowser = kind === "ios" && iosNonSafari();

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-bg/70 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
      <div
        ref={sheetRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="shadow-pop pb-safe max-h-[90dvh] w-full outline-none overflow-y-auto rounded-t-3xl border border-line bg-panel p-5 sm:max-w-md sm:rounded-2xl sm:pb-5"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-line sm:hidden" aria-hidden />
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <LogoMark size={40} className="shrink-0 rounded-xl" />
            <h2 id={titleId} className="font-display font-bold text-2xl tracking-[-0.03em]">
              Install MemeTrack
            </h2>
          </div>
          <button
            data-autofocus
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="grid size-9 place-items-center rounded-full text-faint hover:bg-raise hover:text-fg"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>

        {kind === "ios" ? (
          <>
            {wrongBrowser ? (
              <p className="mt-4 rounded-xl border border-hot/40 bg-hot/10 px-3.5 py-3 text-sm">
                Open this page in Safari first. Other browsers on iPhone may not offer Add to Home Screen.
              </p>
            ) : null}
            <ol className="mt-4 space-y-2.5">
              <Step n={1} icon={<Share className="size-4" aria-hidden />} body="Tap the Share button in Safari's toolbar." />
              <Step n={2} icon={<PlusSquare className="size-4" aria-hidden />} body="Scroll down and tap Add to Home Screen." />
              <Step n={3} body="Tap Add. MemeTrack opens full screen from your home screen, and price alerts can reach you." />
            </ol>
          </>
        ) : kind === "android" ? (
          <ol className="mt-4 space-y-2.5">
            <Step n={1} icon={<MoreVertical className="size-4" aria-hidden />} body="Open the browser menu (the three dots)." />
            <Step n={2} body="Tap Install app or Add to Home screen." />
            <Step n={3} body="Confirm. MemeTrack opens full screen from your home screen." />
          </ol>
        ) : (
          <ol className="mt-4 space-y-2.5">
            <Step n={1} body="iPhone or iPad: in Safari, tap Share, then Add to Home Screen." />
            <Step n={2} body="Android: in Chrome, open the menu and tap Install app." />
            <Step n={3} body="Mac: Safari, File, Add to Dock. Chrome or Edge: the install icon in the address bar." />
            <Step n={4} body="Windows: in Chrome or Edge, use the install icon in the address bar, or the menu, then Install MemeTrack." />
          </ol>
        )}
        <p className="mt-4 text-xs text-faint">
          {kind === "ios"
            ? "On iPhone the app keeps its own storage, so sign in once inside it. Your account, plan and leaderboard record come with you."
            : "Your account, plan and leaderboard record come with you. Paper book, watchlist and theme stay on this device."}
        </p>
      </div>
    </div>
  );
}

function Step({ n, body, icon }: { n: number; body: string; icon?: ReactNode }) {
  return (
    <li className="flex items-center gap-3 rounded-xl border border-line/60 bg-raise px-3.5 py-3">
      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-chip text-xs font-semibold tabular-nums" aria-hidden>
        {n}
      </span>
      <span className="min-w-0 flex-1 text-sm">{body}</span>
      {icon ? <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-chip text-fg">{icon}</span> : null}
    </li>
  );
}
