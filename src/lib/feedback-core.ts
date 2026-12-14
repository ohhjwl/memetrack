/**
 * In-app feedback rules (pure, tested). The form lives in Settings > Account,
 * the inbox in the admin desk's Feedback tab (feedback.ts, migration 0038).
 */

export const FEEDBACK_KINDS = [
  { id: "bug", label: "Something broke" },
  { id: "idea", label: "Idea" },
  { id: "coin", label: "Coin or data issue" },
  { id: "other", label: "Other" },
] as const;

export type FeedbackKind = (typeof FEEDBACK_KINDS)[number]["id"];
export type FeedbackStatus = "new" | "done" | "archived";

export const FEEDBACK_MIN = 5;
export const FEEDBACK_MAX = 2000;
/** Messages one account can send in 24 hours. */
export const FEEDBACK_DAILY = 10;

export function isFeedbackKind(value: unknown): value is FeedbackKind {
  return FEEDBACK_KINDS.some((k) => k.id === value);
}

export function isFeedbackStatus(value: unknown): value is FeedbackStatus {
  return value === "new" || value === "done" || value === "archived";
}

export function kindLabel(kind: string): string {
  return FEEDBACK_KINDS.find((k) => k.id === kind)?.label ?? "Other";
}

/** Trims, drops control characters (keeps new lines and tabs) and squeezes runs of blank lines. */
export function cleanMessage(raw: string): string {
  return (
    raw
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")
      .replace(/\r\n?/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
  );
}

/** Why a message can't be sent, or "" when it's fine. */
export function feedbackProblem(message: string): string {
  const text = cleanMessage(message);
  if (text.length < FEEDBACK_MIN) return "Write a few words first.";
  if (text.length > FEEDBACK_MAX) return `Keep it under ${FEEDBACK_MAX.toLocaleString("en-US")} characters.`;
  return "";
}

/** Only the path of the page the person was on: no query string (it can hold codes or addresses). */
export function cleanPage(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.startsWith("/")) return null;
  const path = raw.split(/[?#]/)[0];
  return path.slice(0, 200) || null;
}

/** A short browser label from a user agent, e.g. "Chrome on iPhone". Never the full string. */
export function agentLabel(ua: unknown): string | null {
  if (typeof ua !== "string" || !ua) return null;
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\//.test(ua)
      ? "Opera"
      : /CriOS|Chrome\//.test(ua)
        ? "Chrome"
        : /FxiOS|Firefox\//.test(ua)
          ? "Firefox"
          : /Safari\//.test(ua)
            ? "Safari"
            : "Browser";
  const os = /iPhone/.test(ua)
    ? "iPhone"
    : /iPad/.test(ua)
      ? "iPad"
      : /Android/.test(ua)
        ? "Android"
        : /Mac OS X/.test(ua)
          ? "Mac"
          : /Windows/.test(ua)
            ? "Windows"
            : /Linux/.test(ua)
              ? "Linux"
              : "";
  return os ? `${browser} on ${os}` : browser;
}
