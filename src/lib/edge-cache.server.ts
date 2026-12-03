import { setResponseHeader } from "@tanstack/react-start/server";

/**
 * Let Vercel's CDN keep a public, per-everyone answer (launch feed, trending list, status) for a
 * few seconds, so a crowd of desks polling the same thing costs one function call per region
 * instead of one each. `Vercel-CDN-Cache-Control` is read by Vercel only and never reaches the
 * browser, so browsers still ask every time and always get the CDN's latest copy.
 * Only for answers that are the same for every visitor; never for anything signed-in.
 */
export function cdnCache(seconds: number, staleSeconds = seconds * 4) {
  try {
    setResponseHeader(
      "Vercel-CDN-Cache-Control",
      `public, max-age=${Math.max(1, Math.round(seconds))}, stale-while-revalidate=${Math.max(0, Math.round(staleSeconds))}`,
    );
  } catch {
    /* outside a request (tests, cron helpers): nothing to set */
  }
}
