/**
 * Password help without email: an admin makes a one-time reset link for an
 * account and sends it to the owner (DM, Telegram...). Pure rules + tests.
 * Tokens live in Better Auth's own `verification` table, hashed, so no
 * migration is needed and a database leak doesn't hand out working links.
 */

export const RESET_PREFIX = "mt-admin-reset:";
export const RESET_TTL_MS = 24 * 60 * 60 * 1000;
export const MIN_PASSWORD = 8;
export const MAX_PASSWORD = 128;

/** Identifier stored in `verification.identifier` for a token's hash. */
export function resetIdentifier(tokenHash: string): string {
  return `${RESET_PREFIX}${tokenHash}`;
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
