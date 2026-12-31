/**
 * Email through Resend (https://resend.com), server-only, plain fetch.
 *
 * Off unless both `RESEND_API_KEY` and `EMAIL_FROM` are set in Vercel. While it is off, "Forgot
 * password?" keeps pointing people to a message to MemeTrack, and an admin can still make a link.
 * Sending never throws: the result says what went wrong, in Resend's own words.
 */
import { env } from "@/lib/env.server";
import { explainEmailError, type Email } from "./email-core";

const TIMEOUT_MS = 8_000;

export type SendResult = { sent: true } | { sent: false; error: string };

export function emailConfigured(): boolean {
  return Boolean(env("RESEND_API_KEY") && env("EMAIL_FROM"));
}

/** Origin used in email links. Always from settings, never from the request's Host header. */
export function emailSiteUrl(): string {
  return (env("BETTER_AUTH_URL") ?? "https://www.memetrack.lol").replace(/\/+$/, "");
}

export async function sendEmail(email: Email & { to: string; tag: string }): Promise<SendResult> {
  const key = env("RESEND_API_KEY");
  const from = env("EMAIL_FROM");
  if (!key || !from) return { sent: false, error: "Email is off: RESEND_API_KEY and EMAIL_FROM are not both set." };
  const replyTo = env("EMAIL_REPLY_TO");
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "User-Agent": "memetrack-email/1" },
      body: JSON.stringify({
        from,
        to: [email.to],
        subject: email.subject,
        html: email.html,
        text: email.text,
        ...(replyTo ? { reply_to: replyTo } : {}),
        tags: [{ name: "type", value: email.tag }],
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.ok) return { sent: true };
    const data = (await res.json().catch(() => ({}))) as { message?: string };
    const error = explainEmailError(res.status, data.message ?? "");
    console.error(`[email] ${email.tag} failed: ${res.status} ${data.message ?? ""}`);
    return { sent: false, error };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[email] ${email.tag} failed: ${message}`);
    return { sent: false, error: "Couldn't reach Resend. Try again in a minute." };
  }
}

type VercelContext = { get?: () => { waitUntil?: (work: Promise<unknown>) => void } | undefined };

/**
 * Finish `work` after the response has gone out. On Vercel the function would otherwise be frozen
 * as soon as it answers; a normal Node server just keeps running. Returns false when nothing can
 * keep the work alive, so the caller must wait for it.
 */
export function keepAlive(work: Promise<unknown>): boolean {
  const context = (globalThis as Record<symbol, unknown>)[Symbol.for("@vercel/request-context")] as VercelContext | undefined;
  const waitUntil = context?.get?.()?.waitUntil;
  if (waitUntil) {
    waitUntil(work);
    return true;
  }
  return !env("VERCEL");
}
