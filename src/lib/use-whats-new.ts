import { useEffect } from "react";
import { toast } from "sonner";
import { CHANGELOG, SEEN_KEY, whatsNew } from "@/lib/changelog-core";

/** One toast on the desk when a new changelog entry shipped since this device last looked. */
export function useWhatsNewToast(enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    const timer = window.setTimeout(() => {
      let seen: string | null = null;
      try {
        // The welcome sheet is still due on this device: don't stack a toast on it, ask again next visit.
        if (!localStorage.getItem("mt-onboarding")) return;
        seen = localStorage.getItem(SEEN_KEY);
      } catch {
        return;
      }
      const { show, count, latest } = whatsNew(CHANGELOG, seen);
      try {
        if (latest) localStorage.setItem(SEEN_KEY, latest);
      } catch {
        /* private mode: just don't remember */
      }
      if (!show) return;
      toast(`New: ${show.title}`, {
        description: count > 1 ? `${show.points[0]} (+${count - 1} more update${count > 2 ? "s" : ""})` : show.points[0],
        duration: 12_000,
        action: { label: "What's new", onClick: () => window.location.assign("/changelog") },
      });
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [enabled]);
}
