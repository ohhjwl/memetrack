/**
 * Launch-day controls an admin can flip without a redeploy: a banner across the
 * desk (news, an incident, a promo) and a pause for wallet trading (swaps and
 * on-chain orders) while something upstream is broken. Paper trading never
 * pauses. Stored as one JSON value in `alert_state` ('site_controls'). Pure + tests.
 */

export type NoticeTone = "info" | "warn" | "good";

export type SiteControls = {
  notice: { id: string; text: string; tone: NoticeTone; link: string } | null;
  walletPaused: boolean;
  pauseReason: string;
  /** Who can launch real coins from Create coin. Starts at admin so the owner can test it first. */
  realLaunch: LaunchAccess;
  updatedAt: string;
};

export type LaunchAccess = "off" | "admin" | "all";
const cleanAccess = (value: unknown): LaunchAccess => (value === "all" || value === "off" ? value : "admin");

export const NO_CONTROLS: SiteControls = { notice: null, walletPaused: false, pauseReason: "", realLaunch: "admin", updatedAt: "" };
export const CONTROLS_KEY = "site_controls";
export const NOTICE_MAX = 200;
export const REASON_MAX = 140;
export const DISMISS_KEY = "mt-notice-dismissed";

const TONES = new Set<NoticeTone>(["info", "warn", "good"]);

/** One line of plain text: no control characters or angle brackets, collapsed spaces, capped. */
export function cleanLine(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value
    // eslint-disable-next-line no-control-regex -- stripping control characters is the point
    .replace(/[\u0000-\u001f\u007f<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** Only https links, or a path on this site. */
export function cleanLink(value: unknown): string {
  if (typeof value !== "string") return "";
  const v = value.trim();
  if (/^\/(?!\/)[\w\-./?=&%#~+]*$/.test(v) && v.length <= 300) return v;
  try {
    const url = new URL(v);
    return url.protocol === "https:" && v.length <= 300 ? url.toString() : "";
  } catch {
    return "";
  }
}

/** Notice id changes whenever the text does, so a new notice shows again to people who closed the last one. */
export function noticeId(text: string, tone: string): string {
  let h = 2166136261;
  for (const ch of `${tone}|${text}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h.toString(36);
}

export function parseControls(raw: unknown): SiteControls {
  let data: Record<string, unknown> | null = null;
  try {
    data = typeof raw === "string" ? (JSON.parse(raw) as Record<string, unknown>) : null;
  } catch {
    data = null;
  }
  if (!data || typeof data !== "object") return NO_CONTROLS;
  const n = (data.notice ?? null) as Record<string, unknown> | null;
  const text = n ? cleanLine(n.text, NOTICE_MAX) : "";
  const tone: NoticeTone = n && TONES.has(n.tone as NoticeTone) ? (n.tone as NoticeTone) : "info";
  return {
    notice: text ? { id: noticeId(text, tone), text, tone, link: cleanLink(n?.link) } : null,
    walletPaused: data.walletPaused === true,
    pauseReason: cleanLine(data.pauseReason, REASON_MAX),
    realLaunch: cleanAccess(data.realLaunch),
    updatedAt: typeof data.updatedAt === "string" ? data.updatedAt.slice(0, 40) : "",
  };
}

/** Admin input -> the stored JSON (cleaned the same way it will be read). */
export function buildControls(input: { text?: unknown; tone?: unknown; link?: unknown; walletPaused?: unknown; pauseReason?: unknown; realLaunch?: unknown }, now = new Date()): string {
  return JSON.stringify({
    notice: { text: cleanLine(input.text, NOTICE_MAX), tone: TONES.has(input.tone as NoticeTone) ? input.tone : "info", link: cleanLink(input.link) },
    walletPaused: input.walletPaused === true,
    pauseReason: cleanLine(input.pauseReason, REASON_MAX),
    realLaunch: cleanAccess(input.realLaunch),
    updatedAt: now.toISOString(),
  });
}

export function pauseMessage(c: Pick<SiteControls, "pauseReason">): string {
  return c.pauseReason ? `Wallet trading is paused: ${c.pauseReason}` : "Wallet trading is paused for a moment";
}
