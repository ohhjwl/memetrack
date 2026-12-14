/**
 * Admin announcements ("MemeTrack news") by push and Telegram. Pure rules, tested.
 * Server side lives in news.ts; opt-out is alert_prefs.news_on (migration 0039).
 */

export const NEWS_TITLE_MAX = 60;
export const NEWS_BODY_MAX = 180;
/** Least time between two different announcements. */
export const NEWS_COOLDOWN_MS = 24 * 60 * 60 * 1000;
/** Users handled per server call; the admin desk keeps calling until none remain. */
export const NEWS_BATCH = 150;

export type NewsDraft = { title: string; body: string; path: string };
export type NewsLast = { id: string; at: string; title: string };

function oneLine(text: unknown, max: number): string {
  return String(text ?? "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** A same-site path only ("/app?tab=portfolio"); anything else becomes /app. */
export function cleanNewsPath(raw: unknown): string {
  const text = String(raw ?? "").trim();
  if (!text.startsWith("/") || text.startsWith("//") || text.includes("\\") || /\s/.test(text)) return "/app";
  return text.slice(0, 200);
}

export function cleanNews(input: Partial<Record<keyof NewsDraft, unknown>>): NewsDraft {
  return {
    title: oneLine(input.title, NEWS_TITLE_MAX),
    body: oneLine(input.body, NEWS_BODY_MAX),
    path: cleanNewsPath(input.path),
  };
}

/** Why the draft can't go out, or "". */
export function newsProblem(draft: NewsDraft): string {
  if (draft.title.length < 3) return "Add a title.";
  if (draft.body.length < 5) return "Add a short message.";
  return "";
}

/** Milliseconds until a new announcement may go out (0 = now). */
export function cooldownLeft(last: NewsLast | null, now = Date.now()): number {
  if (!last) return 0;
  const at = Date.parse(last.at);
  if (!Number.isFinite(at)) return 0;
  return Math.max(0, at + NEWS_COOLDOWN_MS - now);
}

export function parseNewsLast(raw: unknown): NewsLast | null {
  if (typeof raw !== "string") return null;
  try {
    const value = JSON.parse(raw) as Partial<NewsLast>;
    if (typeof value.id !== "string" || typeof value.at !== "string") return null;
    return { id: value.id, at: value.at, title: typeof value.title === "string" ? value.title : "" };
  } catch {
    return null;
  }
}

export function hoursLabel(ms: number): string {
  const hours = Math.ceil(ms / 3_600_000);
  return hours <= 1 ? "1 hour" : `${hours} hours`;
}
