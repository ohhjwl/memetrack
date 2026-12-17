/**
 * Better Auth for MemeTrack (server-only): email and password, sessions in Postgres
 * (`DATABASE_URL`), or the embedded PGLite database in local dev. Sign-in is on unless
 * `VITE_AUTH_ENABLED=false`. NEVER import this from client code.
 */
import { betterAuth } from "better-auth";
import { pgConnectionString } from "../../../scripts/pg-url.mjs";
import { bearer, twoFactor } from "better-auth/plugins";
import { createAuthMiddleware, APIError } from "better-auth/api";
import { tanstackStartCookies } from "better-auth/tanstack-start";
import { getCookie } from "@tanstack/react-start/server";
import { randomBytes } from "node:crypto";
import { eventForPath } from "../security-events-core";
import { Pool } from "pg";
import { ensureDbReady, getPglite } from "../db";
import { emailAndPasswordEnabled } from "./email-password";
import { pgliteDialect } from "./pglite-dialect";

// Kick (and share) PGLite bootstrap as soon as the auth server module loads.
void ensureDbReady();

/**
 * Preview secret must outlive module reloads: PGLite (and its session rows) is
 * stored on `globalThis`, so an HMR re-eval of this file must NOT mint a new
 * signing secret or every existing session becomes invalid mid-dev. Process
 * restart clears both the secret and PGLite together.
 */
const globalAuthRef = globalThis as typeof globalThis & {
  __grokAuthPreviewSecret__?: string;
};
function previewAuthSecret(): string {
  globalAuthRef.__grokAuthPreviewSecret__ ??= randomBytes(32).toString("hex");
  return globalAuthRef.__grokAuthPreviewSecret__;
}

/** Read an env var, treating empty/whitespace as unset. */
const env = (key: string): string | undefined => {
  const value = process.env[key]?.trim();
  return value ? value : undefined;
};

// Explicit off-switch. The deployer sets `VITE_AUTH_ENABLED=true` when it
// provisions auth; set it to "false" to force auth off everywhere (dev user).
const authDisabled = env("VITE_AUTH_ENABLED") === "false";

// MemeTrack signs people in with email and password only. The Grok export also federated Google
// and X through Grok's shared auth broker (auth.grok.me) using a client secret committed in this
// repo, and trusted that broker's identities to take over any existing account with the same
// email. That broker never worked on memetrack.lol and handing it account access was a takeover
// risk, so it is gone, along with the x-grok-identity gate sessions.

/** True when sign-in is enforced (everything except an explicit VITE_AUTH_ENABLED=false). */
export const authConfigured = !authDisabled;

// This app's own Better Auth origin. When deployed the deployer injects the
// public URL. In the sandbox live preview there's no fixed URL (each preview gets
// a dynamic `*.grok-sandbox.com` host), so we hand Better Auth a dynamic baseURL:
// it derives the origin per-request from the (proxied) host, validated against the
// preview allowlist, which makes the OAuth `redirect_uri` the concrete preview URL
// the broker's preview client accepts.
const explicitBaseURL = env("BETTER_AUTH_URL");
// Explicit `string[]` (not a readonly tuple) — Better Auth's DynamicBaseURLConfig
// requires a mutable `allowedHosts: string[]`.
const previewAllowedHosts: string[] = [];
// Local `npm run dev` (port 8080 contract). Browsers may send Origin as any of
// these for the same server — trusting only `localhost` rejects `127.0.0.1` and
// breaks email/password with "Invalid origin".
const LOCAL_DEV_ORIGINS: string[] = [
  "http://localhost:8080",
  "http://127.0.0.1:8080",
  "http://[::1]:8080",
];
const baseURL = explicitBaseURL ?? {
  // Include loopback hosts so dynamic baseURL resolves for local email/password
  // (not only the preview wildcard).
  allowedHosts: [...previewAllowedHosts, "localhost", "127.0.0.1", "[::1]"],
  // `auto` → trust both http:// and https:// expansions of allowedHosts
  // (preview is https; local dev is http).
  protocol: "auto" as const,
  fallback: "http://localhost:8080",
};

// Origins Better Auth accepts on credentialed POSTs (sign-up/sign-in, etc.).
// Missing entries here surface as FORBIDDEN "Invalid origin".
// Production trusts only its own origin: a page on someone's localhost:8080 must not be able to
// post sign-ins to the live site.
const isProduction = process.env.NODE_ENV === "production";
const trustedOrigins: string[] = explicitBaseURL
  ? [explicitBaseURL, ...(isProduction ? [] : LOCAL_DEV_ORIGINS)]
  : [
      // Host wildcards (matched against Origin's host)
      ...previewAllowedHosts,
      // Full-origin wildcards (matched against Origin)
      ...previewAllowedHosts.flatMap((host) => [`https://${host}`, `http://${host}`]),
      ...LOCAL_DEV_ORIGINS,
    ];

const databaseUrl = env("DATABASE_URL");

// Real Postgres when `DATABASE_URL` is set (deployed apps), else the app's
// embedded PGLite (preview) via a Kysely dialect — so Better Auth persists to the
// SAME DB as app data, including email/password users. Both use the Better Auth
// schema from `migrations/auth/0001_auth.sql`, copied into `migrations/` when
// the app turns sign-in on.
const database = databaseUrl
  ? new Pool({ connectionString: pgConnectionString(databaseUrl) })
  : { dialect: pgliteDialect(() => getPglite()), type: "postgres" as const };

/** Session token cookie name — also read by the live-preview popup completion page. */
export const SESSION_TOKEN_COOKIE = "__Host-grok-auth.session_token";

// A missing BETTER_AUTH_SECRET in production would silently fall back to a per-instance random
// secret, so every serverless instance would reject the others' sessions (random sign-outs).
const authSecret = env("BETTER_AUTH_SECRET");
if (!authSecret && databaseUrl) {
  console.error(
    "[auth] BETTER_AUTH_SECRET is not set. Sessions will not survive across server instances. " +
      "Set a 32+ character secret in Vercel and redeploy.",
  );
}

export const auth = betterAuth({
  baseURL,
  // Deployed apps inject BETTER_AUTH_SECRET. Preview: process-stable secret on
  // globalThis so HMR doesn't invalidate PGLite-backed sessions (see above).
  secret: authSecret ?? previewAuthSecret(),
  database,

  // CSRF / origin check for credentialed auth POSTs (email sign-up/sign-in, …).
  // See `trustedOrigins` construction above — must cover live preview hosts AND
  // local loopback variants, or clients get "Invalid origin".
  trustedOrigins,

  appName: "MemeTrack",

  // Sign-in, sign-up and 2FA limits per IP, kept in the database ("rateLimit" table, migration
  // 0029) so they hold across serverless instances. Better Auth's own defaults apply on top:
  // 3 tries per 10 s on sign-in / sign-up / change-password, 3 per 10 s on /two-factor/*.
  rateLimit: {
    enabled: true,
    storage: "database",
    window: 60,
    max: 120,
    customRules: {
      "/sign-in/email": { window: 60, max: 5 },
      "/sign-up/email": { window: 60, max: 3 },
      "/change-password": { window: 60, max: 5 },
      // The desk reads the session often; the request limiter in src/start.ts caps it instead.
      "/get-session": false,
    },
  },

  // Wrong-password limits: per email + network, and a looser per-email cap from anywhere that the
  // owner's own networks skip (rules in signInBlock, security-core.ts).
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      // Passwords on the lists attackers try first are refused when one is set or changed.
      if (ctx.path === "/sign-up/email" || ctx.path === "/change-password" || ctx.path === "/reset-password") {
        const body = (ctx.body ?? {}) as { password?: unknown; newPassword?: unknown; email?: unknown; name?: unknown };
        const candidate = ctx.path === "/sign-up/email" ? body.password : body.newPassword;
        const { weakPasswordProblem } = await import("../password-policy-core");
        const problem = weakPasswordProblem(candidate, {
          email: typeof body.email === "string" ? body.email : ctx.context.session?.user?.email,
          name: typeof body.name === "string" ? body.name : ctx.context.session?.user?.name,
        });
        if (problem) throw new APIError("BAD_REQUEST", { message: problem, code: "PASSWORD_TOO_WEAK" });
      }
      if (ctx.path !== "/sign-in/email") return;
      const sec = await import("../security-core");
      const email = (ctx.body as { email?: unknown } | undefined)?.email;
      const accountKey = sec.signInKey(email);
      if (!accountKey) return;
      const { addressFrom } = await import("../security-events-core");
      const ip = addressFrom(ctx.request?.headers ?? ctx.headers);
      const pairKey = sec.signInPairKey(email, ip);
      const { countAttempt } = await import("./attempts.server");
      const [pairCount, accountCount] = await Promise.all([
        pairKey ? countAttempt(pairKey, sec.SIGN_IN_WINDOW_SEC) : Promise.resolve(0),
        countAttempt(accountKey, sec.SIGN_IN_WINDOW_SEC),
      ]);
      // Only look up the owner's networks when the account cap is actually in play.
      const trustedNetwork =
        accountCount > sec.SIGN_IN_MAX_PER_EMAIL && pairCount <= sec.SIGN_IN_MAX_PER_PAIR
          ? await (await import("./security-events.server")).signedInFromNetwork(email, ip)
          : false;
      const problem = sec.signInBlock({ pairCount, accountCount, trustedNetwork });
      if (problem) throw new APIError("TOO_MANY_REQUESTS", { message: problem });
    }),
    // The account security log, and a good sign-in clears the per-email attempt counter so a
    // person who signs in from many devices is never locked out by their own successful logins.
    after: createAuthMiddleware(async (ctx) => {
      const failed = ctx.context.returned instanceof Error;
      const kind = eventForPath(ctx.path, !failed);
      if (!kind) return;
      const headers = ctx.request?.headers ?? ctx.headers;
      const body = (ctx.body ?? {}) as { email?: unknown };
      const userId = failed
        ? await (await import("./security-events.server")).userIdForEmail(body.email)
        : (ctx.context.newSession?.user.id ?? ctx.context.session?.user.id ?? null);
      if (!userId) return;
      const { recordSecurityEvent } = await import("./security-events.server");
      await recordSecurityEvent(userId, kind, headers);
      if (kind === "sign_in") {
        // Two-step sign-in finishes on /two-factor/verify-*, which has no email in the body.
        const email = typeof body.email === "string" ? body.email : ctx.context.newSession?.user.email;
        const { signInKey, signInPairKey } = await import("../security-core");
        const { addressFrom } = await import("../security-events-core");
        const { clearAttempts } = await import("./attempts.server");
        const keys = [signInKey(email), signInPairKey(email, addressFrom(headers))];
        await Promise.all(keys.filter((key): key is string => !!key).map((key) => clearAttempts(key)));
      }
    }),
  },

  // No social providers, so no account linking: one email, one password, one account.
  account: {
    accountLinking: { enabled: false },
  },

  // Cache the session in the short-lived signed `session_data` cookie so reads
  // (incl. the client's `/get-session`) skip the DB — this shrinks the "loading"
  // window and reduces auth flicker. See the `auth` skill for the full
  // flicker-prevention guidance (gate on `isPending`; SSR the session).
  session: { cookieCache: { enabled: true, maxAge: 300 } },

  // Local email/password — toggled only via `./email-password` (not a plugin).
  ...(emailAndPasswordEnabled
    ? { emailAndPassword: { enabled: true, minPasswordLength: 8, maxPasswordLength: 128, revokeSessionsOnPasswordReset: true } }
    : {}),

  // `__Host-` prefixed cookies: the browser REFUSES any same-named cookie that
  // carries a `Domain` attribute, so a sibling `*.grok.me` app cannot "toss" a
  // `Domain=.grok.me` session cookie onto this app. `__Host-` requires Secure +
  // Path=/ + no Domain; Better Auth otherwise uses `__Secure-` (which permits
  // Domain), so we drop its auto prefix (`useSecureCookies: false`) and set
  // Secure + the names ourselves. (Browsers allow Secure cookies on
  // `http://localhost`, so local dev still works.)
  advanced: {
    useSecureCookies: false,
    defaultCookieAttributes: { secure: true, sameSite: "lax", path: "/" },
    cookies: {
      session_token: { name: SESSION_TOKEN_COOKIE },
      session_data: { name: "__Host-grok-auth.session_data" },
      account_data: { name: "__Host-grok-auth.account_data" },
      dont_remember: { name: "__Host-grok-auth.dont_remember" },
      two_factor: { name: "__Host-grok-auth.two_factor" },
      trust_device: { name: "__Host-grok-auth.trust_device" },
    },
    // Vercel sets these to the caller's real address and overwrites anything the caller sent.
    ipAddress: { ipAddressHeaders: ["x-real-ip", "x-vercel-forwarded-for", "x-forwarded-for"] },
  },

  plugins: [
    // Optional two-factor sign-in (authenticator app codes + 10 one-time backup codes), set up in
    // Settings > Account > Security. The TOTP secret is stored encrypted with BETTER_AUTH_SECRET,
    // and 2FA attempts lock the account briefly after repeated wrong codes.
    twoFactor({ issuer: "MemeTrack" }),

    // Accept `Authorization: Bearer <session-token>` as an alternative to the
    // cookie. Only for the old sandbox LIVE PREVIEW (partitioned iframe cookies).
    // Off on the deployed site (BETTER_AUTH_URL set): there the session lives only
    // in an HttpOnly cookie, and no response hands a session token to page script.
    ...(explicitBaseURL ? [] : [bearer()]),

    // Bridges Better Auth's Set-Cookie into TanStack Start responses. MUST be
    // last so it runs after every other plugin's hooks.
    tanstackStartCookies(),
  ],
});

export function readSessionToken(): string | null {
  return getCookie(SESSION_TOKEN_COOKIE) ?? null;
}

// Re-exported for convenience; the array lives in the dependency-free
// `providers.ts` so the client can import it too.
export { GROK_PROVIDERS } from "./providers";
