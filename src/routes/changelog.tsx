import { createFileRoute, Link } from "@tanstack/react-router";
import { LogoMark } from "@/components/logo";
import { LegalLinks } from "@/components/legal";
import { CHANGELOG, SEEN_KEY, formatDay } from "@/lib/changelog-core";
import { useEffect } from "react";

const DESCRIPTION = "What's new on MemeTrack: every feature as it ships.";

export const Route = createFileRoute("/changelog")({
  head: () => ({
    meta: [
      { title: "What's new · MemeTrack" },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: "What's new · MemeTrack" },
      { property: "og:description", content: DESCRIPTION },
    ],
  }),
  component: ChangelogPage,
});

function ChangelogPage() {
  useEffect(() => {
    try {
      if (CHANGELOG[0]) localStorage.setItem(SEEN_KEY, CHANGELOG[0].id);
    } catch {
      /* ignore */
    }
  }, []);

  return (
    <div className="min-h-dvh bg-bg px-4 py-8 text-fg sm:px-6 sm:py-12">
      <main id="main" className="mx-auto max-w-2xl">
        <div className="flex items-center justify-between gap-3">
          <Link to="/" className="inline-flex items-center gap-2 text-sm font-semibold tracking-tight">
            <LogoMark size={22} className="shrink-0" />
            MemeTrack
          </Link>
          <Link to="/app" className="text-sm text-muted hover:text-fg">
            Open the desk →
          </Link>
        </div>
        <h1 className="mt-8 font-display text-[2.5rem] font-bold leading-none tracking-[-0.04em] sm:text-5xl">What's new</h1>
        <p className="mt-3 text-sm text-muted">New features as they go live. We ship something most days.</p>
        <ol className="mt-8 flex flex-col gap-4">
          {CHANGELOG.map((entry) => (
            <li key={entry.id} id={entry.id} className="rounded-2xl border border-line bg-panel p-5">
              <time dateTime={entry.date} className="text-xs font-medium uppercase tracking-wide text-faint">
                {formatDay(entry.date)}
              </time>
              <h2 className="mt-1 font-display text-[1.375rem] font-bold leading-tight tracking-[-0.03em]">{entry.title}</h2>
              <ul className="mt-3 flex list-disc flex-col gap-1.5 pl-5 text-sm text-muted marker:text-hot">
                {entry.points.map((point) => (
                  <li key={point}>{point}</li>
                ))}
              </ul>
              {entry.path ? (
                <a href={entry.path} className="mt-3 inline-flex min-h-9 items-center text-sm font-semibold text-hot hover:underline">
                  Try it →
                </a>
              ) : null}
            </li>
          ))}
        </ol>
        <LegalLinks className="mt-10" />
      </main>
    </div>
  );
}
