/**
 * Account security log rules: which Better Auth calls are recorded, how they read to the owner,
 * and how an address and browser string are cleaned before they are stored. Pure, tested in
 * security-events-core.test.ts.
 */

export const EVENT_KINDS = [
  "sign_up",
  "sign_in",
  "sign_in_failed",
  "password_changed",
  "password_reset",
  "two_factor_on",
  "two_factor_off",
  "sessions_revoked",
] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export const EVENT_LABEL: Record<EventKind, string> = {
  sign_up: "Account created",
  sign_in: "Signed in",
  sign_in_failed: "Wrong password tried",
  password_changed: "Password changed",
  password_reset: "Password set from a reset link",
  two_factor_on: "Two-step sign-in turned on",
  two_factor_off: "Two-step sign-in turned off",
  sessions_revoked: "Other devices signed out",
};

/** Which Better Auth endpoint (and outcome) is worth recording. Null = not recorded. */
export function eventForPath(path: string, ok: boolean): EventKind | null {
  switch (path) {
    case "/sign-up/email":
      return ok ? "sign_up" : null;
    case "/sign-in/email":
      return ok ? "sign_in" : "sign_in_failed";
    case "/two-factor/verify-totp":
    case "/two-factor/verify-backup-code":
      return ok ? "sign_in" : null;
    case "/change-password":
      return ok ? "password_changed" : null;
    case "/two-factor/enable":
      return ok ? "two_factor_on" : null;
    case "/two-factor/disable":
      return ok ? "two_factor_off" : null;
    case "/revoke-other-sessions":
    case "/revoke-sessions":
      return ok ? "sessions_revoked" : null;
    default:
      return null;
  }
}

/** The caller's address from the platform headers (Vercel overwrites these), or "". */
export function addressFrom(headers: { get(name: string): string | null } | null | undefined): string {
  if (!headers) return "";
  const raw = headers.get("x-real-ip") ?? headers.get("x-vercel-forwarded-for") ?? (headers.get("x-forwarded-for") ?? "").split(",")[0] ?? "";
  const clean = raw.trim().slice(0, 64);
  return /^[0-9a-fA-F:.]+$/.test(clean) ? clean : "";
}

/** A short device label from a User-Agent string: "Chrome on Windows". Never the raw string. */
export function deviceLabel(userAgent: string | null | undefined): string {
  const ua = String(userAgent ?? "");
  if (!ua) return "Unknown device";
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\/|Opera/.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) || /CriOS\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Windows/.test(ua)
    ? "Windows"
    : /iPhone|iPad|iPod/.test(ua)
      ? "iOS"
      : /Android/.test(ua)
        ? "Android"
        : /Mac OS X|Macintosh/.test(ua)
          ? "macOS"
          : /Linux|X11/.test(ua)
            ? "Linux"
            : "";
  return os ? `${browser} on ${os}` : browser;
}

export type SecurityEvent = { id: string; kind: EventKind; label: string; device: string; ip: string; at: string };

/** Hide the last part of an address: 203.0.113.42 -> 203.0.113.x, 2001:db8:1:2::3 -> 2001:db8:1:x. */
export function maskAddress(ip: string): string {
  if (!ip) return "";
  if (ip.includes(":")) return `${ip.split(":").slice(0, 3).join(":")}:x`;
  const parts = ip.split(".");
  return parts.length === 4 ? `${parts.slice(0, 3).join(".")}.x` : "";
}

/** Several wrong passwords in a row read as one line: "Wrong password tried (3 times)". */
export function groupEvents(rows: SecurityEvent[]): (SecurityEvent & { count: number })[] {
  const out: (SecurityEvent & { count: number })[] = [];
  for (const row of rows) {
    const last = out[out.length - 1];
    if (last && row.kind === "sign_in_failed" && last.kind === "sign_in_failed" && last.device === row.device) {
      last.count += 1;
      continue;
    }
    out.push({ ...row, count: 1 });
  }
  return out;
}
