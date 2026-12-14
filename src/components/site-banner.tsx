import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Megaphone, PauseCircle, X } from "lucide-react";
import { useSiteControls } from "@/lib/site-controls";
import { DISMISS_KEY, pauseMessage } from "@/lib/site-controls-core";
import { cn } from "@/lib/utils";

/** Admin banner and the wallet-pause strip, above the desk. */
export function SiteBanner() {
  const controls = useSiteControls();
  const [dismissed, setDismissed] = useState("");
  useEffect(() => {
    try {
      setDismissed(localStorage.getItem(DISMISS_KEY) ?? "");
    } catch {
      setDismissed("");
    }
  }, []);

  const notice = controls.notice && controls.notice.id !== dismissed ? controls.notice : null;
  if (!notice && !controls.walletPaused) return null;

  return (
    <div className="shrink-0">
      {controls.walletPaused ? (
        <div role="status" className="flex items-center gap-2 border-b border-down/30 bg-down/10 px-3 py-2 text-sm text-fg sm:px-4">
          <PauseCircle className="size-4 shrink-0 text-down" aria-hidden />
          <p className="min-w-0 flex-1">
            <span className="font-semibold">{pauseMessage(controls)}.</span> <span className="text-muted">Paper trading still works.</span>
          </p>
        </div>
      ) : null}
      {notice ? (
        <div
          role="status"
          className={cn(
            "flex items-center gap-2 border-b px-3 py-2 text-sm sm:px-4",
            notice.tone === "warn" ? "border-[#f0b429]/30 bg-[#f0b429]/10" : notice.tone === "good" ? "border-hot/30 bg-hot/10" : "border-line bg-raise",
          )}
        >
          <Megaphone className={cn("size-4 shrink-0", notice.tone === "warn" ? "text-[#f0b429]" : notice.tone === "good" ? "text-hot" : "text-muted")} aria-hidden />
          <p className="min-w-0 flex-1 text-fg">
            {notice.text}
            {notice.link ? (
              <>
                {" "}
                {notice.link.startsWith("/") ? (
                  <Link to={notice.link} className="font-semibold underline underline-offset-2">
                    More
                  </Link>
                ) : (
                  <a href={notice.link} target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-2">
                    More
                  </a>
                )}
              </>
            ) : null}
          </p>
          <button
            type="button"
            aria-label="Close notice"
            onClick={() => {
              setDismissed(notice.id);
              try {
                localStorage.setItem(DISMISS_KEY, notice.id);
              } catch {
                // Storage blocked: it stays closed until reload.
              }
            }}
            className="tap grid size-7 shrink-0 place-items-center rounded-full text-muted hover:bg-chip hover:text-fg"
          >
            <X className="size-4" />
          </button>
        </div>
      ) : null}
    </div>
  );
}
