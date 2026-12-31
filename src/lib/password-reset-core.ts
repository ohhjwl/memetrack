/**
 * One-time password reset links. Either the owner asks for one by email ("Forgot password?"), or
 * an admin makes one and sends it by hand (DM, Telegram...). Pure rules + tests.
 * Tokens live in Better Auth's own `verification` table, hashed, so no
 * migration is needed and a database leak doesn't hand out working links.
 */

export const RESET_PREFIX = "mt-admin-reset:";
export const RESET_TTL_MS = 24 * 60 * 60 * 1000;
/** Links the owner asked for by email. Shorter lived: they arrive in seconds. */
export const EMAIL_RESET_PREFIX = "mt-email-reset:";
export const EMAIL_RESET_MINUTES = 60;

/** Reset emails per address and per network in one window. The same whether or not the account exists. */
export const RESET_WINDOW_SEC = 60 * 60;
export const RESET_MAX_PER_EMAIL = 3;
export const RESET_MAX_PER_NETWORK = 10;
export const MIN_PASSWORD = 8;
export const MAX_PASSWORD = 128;

/** Identifier stored in `verification.identifier` for a token's hash. */
export function resetIdentifier(tokenHash: string, prefix = RESET_PREFIX): string {
  return `${prefix}${tokenHash}`;
}

/** The typed email, trimmed and lower-cased, or null when it can't be one. */
export function cleanEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const clean = value.trim().toLowerCase();
  return clean.length <= 254 && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(clean) ? clean : null;
}

/** Why no more reset emails go out for now, or "". Counts include this request. */
export function resetEmailBlock(input: { emailCount: number; networkCount: number }): string {
  return input.emailCount > RESET_MAX_PER_EMAIL || input.networkCount > RESET_MAX_PER_NETWORK
    ? "Too many reset emails were asked for. Check your inbox and spam folder, or try again in an hour."
    : "";
}

/** Tokens are 43-char base64url (32 random bytes). Anything else is refused before a DB read. */
export function looksLikeToken(token: unknown): token is string {
  return typeof token === "string" && /^[A-Za-z0-9_-]{43}$/.test(token);
}

export function resetPath(token: string): string {
  return `/reset/${token}`;
}

/** Why a new password is refused, or "" when it is fine. */
export function passwordProblem(password: unknown, confirm?: unknown): string {
  if (typeof password !== "string" || password.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters`;
  if (password.length > MAX_PASSWORD) return `Use at most ${MAX_PASSWORD} characters`;
  if (!password.trim()) return "Use letters, numbers or symbols, not only spaces";
  if (confirm !== undefined && confirm !== password) return "The two passwords don't match";
  return "";
}

export function isExpired(expiresAt: Date | string | number, now = Date.now()): boolean {
  const at = new Date(expiresAt).getTime();
  return !Number.isFinite(at) || at <= now;
}

/** "in 23 h" / "in 40 min" for the admin's copy note. */
export function expiresIn(expiresAt: Date | string | number, now = Date.now()): string {
  const ms = new Date(expiresAt).getTime() - now;
  if (!Number.isFinite(ms) || ms <= 0) return "expired";
  const min = Math.round(ms / 60_000);
  return min >= 90 ? `in ${Math.round(min / 60)} h` : `in ${Math.max(1, min)} min`;
}
