import { useEffect } from "react";
import { reportError } from "@/lib/client-errors";
import type { ErrorComponentProps } from "@tanstack/react-router";
import { Link } from "@tanstack/react-router";
import { Compass, RotateCw, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

const FALLBACK_MESSAGE = "An unexpected error occurred. Try reloading the page.";

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return FALLBACK_MESSAGE;
}

/** A chunk that failed to load after a new deploy: a reload fetches the new files. */
function isStaleChunk(error: unknown): boolean {
  const text = errorMessage(error);
  return /dynamically imported module|Importing a module script failed|Loading chunk|ChunkLoadError|Failed to fetch dynamically/i.test(text);
}

/** Full-page shell in the Ink & Lime look, used by the error and 404 pages. */
function Shell({ icon, title, body, children }: { icon: ReactNode; title: string; body: ReactNode; children: ReactNode }) {
  return (
    <main
      id="main"
      className="flex min-h-screen flex-col items-center justify-center gap-4 bg-bg px-6 text-center text-fg"
    >
      <span className="grid size-14 place-items-center rounded-2xl border border-line bg-panel" aria-hidden="true">
        {icon}
      </span>
      <h1 className="font-display text-2xl font-bold">{title}</h1>
      <div className="max-w-md text-sm text-muted">{body}</div>
      <div className="mt-2 flex flex-wrap items-center justify-center gap-2">{children}</div>
    </main>
  );
}

const PRIMARY =
  "inline-flex min-h-11 items-center gap-2 rounded-xl bg-hot px-4 text-sm font-semibold text-bg hover:brightness-110";
const SECONDARY =
  "inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-panel px-4 text-sm font-semibold text-fg hover:bg-raise";

export function AppErrorComponent({ error, reset }: ErrorComponentProps) {
  useEffect(() => reportError(error, "boundary"), [error]);
  const stale = isStaleChunk(error);
  return (
    <Shell
      icon={<TriangleAlert className="size-7 text-down" strokeWidth={2} />}
      title={stale ? "MemeTrack was updated" : "Something went wrong"}
      body={
        stale ? (
          <p>A new version is live. Reload to get it.</p>
        ) : (
          <>
            <p>This page hit an error. Your paper book, wallets and settings are safe on this device.</p>
            <details className="mt-3 text-left text-xs text-faint">
              <summary className="cursor-pointer text-center">Details</summary>
              <p className="mt-2 break-words rounded-lg border border-line bg-panel p-3 font-mono">{errorMessage(error)}</p>
            </details>
          </>
        )
      }
    >
      <button type="button" className={PRIMARY} onClick={() => window.location.reload()}>
        <RotateCw className="size-4" aria-hidden="true" /> Reload
      </button>
      {!stale && (
        <button type="button" className={SECONDARY} onClick={() => reset()}>
          Try again
        </button>
      )}
      <a href="/app" className={SECONDARY}>
        Open the desk
      </a>
    </Shell>
  );
}

export function NotFoundPage() {
  return (
    <Shell
      icon={<Compass className="size-7 text-hot" strokeWidth={2} />}
      title="Page not found"
      body={<p>That link doesn&apos;t go anywhere. The coin or trader may have moved, or the address has a typo.</p>}
    >
      <Link to="/app" className={PRIMARY}>
        Open the desk
      </Link>
      <Link to="/" className={SECONDARY}>
        Home
      </Link>
    </Shell>
  );
}
