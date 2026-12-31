import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import { weakPasswordProblem } from "@/lib/password-policy-core";
import {
  EMAIL_RESET_MINUTES,
  EMAIL_RESET_PREFIX,
  RESET_PREFIX,
  RESET_TTL_MS,
  RESET_WINDOW_SEC,
  cleanEmail,
  isExpired,
  looksLikeToken,
  passwordProblem,
  resetEmailBlock,
  resetIdentifier,
  resetPath,
} from "@/lib/password-reset-core";

/**
 * Password reset links, emailed to the owner or made by an admin. See password-reset-core.ts.
 * The link's token is never stored, only its sha256.
 */

async function sha256(token: string): Promise<string> {
  const { createHash } = await import("node:crypto");
  return createHash("sha256").update(token).digest("hex");
}

async function newToken(): Promise<string> {
  const { randomBytes } = await import("node:crypto");
  return randomBytes(32).toString("base64url");
}

type Sql = Awaited<ReturnType<typeof getSql>>;

async function findReset(sql: Sql, token: unknown) {
  if (!looksLikeToken(token)) return null;
  const hash = await sha256(token);
  const rows = await sql<{ id: string; value: string; expiresAt: unknown }>`
    select "id", "value", "expiresAt" from "verification"
    where "identifier" in (${resetIdentifier(hash)}, ${resetIdentifier(hash, EMAIL_RESET_PREFIX)}) limit 1
  `;
  const row = rows[0];
  if (!row || isExpired(row.expiresAt as string)) return null;
  return row;
}

/** Store a new link for an account and return its token. */
async function storeLink(sql: Sql, userId: string, prefix: string, expiresAt: Date): Promise<string> {
  const { randomUUID } = await import("node:crypto");
  const token = await newToken();
  await sql`
    insert into "verification" ("id", "identifier", "value", "expiresAt", "createdAt", "updatedAt")
    values (${randomUUID()}, ${resetIdentifier(await sha256(token), prefix)}, ${userId}, ${expiresAt.toISOString()}, now(), now())
  `;
  return token;
}

/** Public: can people reset by email right now? (Off until Resend is set up in Vercel.) */
export const resetByEmailOn = createServerFn({ method: "GET" }).handler(async (): Promise<{ on: boolean }> => {
  const { emailConfigured } = await import("@/lib/email/send.server");
  return { on: emailConfigured() };
});

/** Email a link if the address has an account. Earlier links stay good until one is used. */
async function emailLink(email: string): Promise<void> {
  try {
    const sql = await getSql();
    const rows = await sql<{ id: string; email: string }>`
      select u."id", u."email" from "user" u
      join "account" a on a."userId" = u."id" and a."providerId" = 'credential'
      where lower(u."email") = ${email} limit 1
    `;
    const user = rows[0];
    if (!user) return;
    await sql`delete from "verification" where "identifier" like ${`${EMAIL_RESET_PREFIX}%`} and "expiresAt" < now()`;
    const token = await storeLink(sql, user.id, EMAIL_RESET_PREFIX, new Date(Date.now() + EMAIL_RESET_MINUTES * 60_000));
    const [{ emailSiteUrl, sendEmail }, { resetPasswordEmail }] = await Promise.all([import("@/lib/email/send.server"), import("@/lib/email/email-core")]);
    const site = emailSiteUrl();
    await sendEmail({ to: user.email, tag: "password-reset", ...resetPasswordEmail({ site, url: `${site}${resetPath(token)}`, minutes: EMAIL_RESET_MINUTES }) });
  } catch (err) {
    console.error("[password-reset] email link failed", err instanceof Error ? err.message : err);
  }
}

/**
 * Public: "Forgot password?". The answer and its timing are the same whether or not the address has
 * an account, so this can't be used to find out who is on MemeTrack.
 */
export const requestResetLink = createServerFn({ method: "POST" })
  .validator((input: { email?: string }) => ({ email: String(input?.email ?? "").slice(0, 300) }))
  .handler(async ({ data }): Promise<{ ok: true } | { ok: false; reason: string }> => {
    const email = cleanEmail(data.email);
    if (!email) return { ok: false, reason: "Enter the email address you signed up with." };
    const { emailConfigured, keepAlive } = await import("@/lib/email/send.server");
    if (!emailConfigured()) return { ok: false, reason: "Reset emails are off right now. Message MemeTrack on Instagram instead." };

    const [{ countAttempt }, { networkOf }, { addressFrom }, { getRequest }] = await Promise.all([
      import("@/lib/auth/attempts.server"),
      import("@/lib/security-core"),
      import("@/lib/security-events-core"),
      import("@tanstack/react-start/server"),
    ]);
    const network = networkOf(addressFrom(getRequest().headers));
    const networkCount = network ? await countAttempt(`reset-net:${network}`, RESET_WINDOW_SEC) : 0;
    // A network over its limit stops here, so it can't use up someone else's three emails.
    const blocked = resetEmailBlock({ emailCount: 0, networkCount }) || resetEmailBlock({ emailCount: await countAttempt(`reset:${email}`, RESET_WINDOW_SEC), networkCount });
    if (blocked) return { ok: false, reason: blocked };

    const work = emailLink(email);
    if (!keepAlive(work)) await work;
    return { ok: true };
  });

/** Admin only: send yourself a test email and see exactly what Resend says. */
export const sendTestEmail = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<{ ok: true; to: string } | { ok: false; reason: string }> => {
    const sql = await getSql();
    const me = await sql<{ role: string; email: string }>`
      select p.role, u."email" from profiles p join "user" u on u."id" = p.user_id where p.user_id = ${context.userId}
    `;
    if (me[0]?.role !== "admin") throw new Error("Forbidden");
    const [{ emailSiteUrl, sendEmail }, { testEmail }] = await Promise.all([import("@/lib/email/send.server"), import("@/lib/email/email-core")]);
    const res = await sendEmail({ to: me[0].email, tag: "test", ...testEmail({ site: emailSiteUrl() }) });
    return res.sent ? { ok: true, to: me[0].email } : { ok: false, reason: res.error };
  });

/** Admin only: make a fresh link for an account. Earlier links for it stop working. */
export const createResetLink = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { userId?: string }) => ({ userId: String(input?.userId ?? "").slice(0, 200) }))
  .handler(async ({ data, context }): Promise<{ ok: true; path: string; expiresAt: string } | { ok: false; reason: string }> => {
    const sql = await getSql();
    const me = await sql<{ role: string }>`select role from profiles where user_id = ${context.userId}`;
    if (me[0]?.role !== "admin") throw new Error("Forbidden");
    if (!data.userId) return { ok: false, reason: "Pick an account" };
    if (data.userId === context.userId) return { ok: false, reason: "Change your own password in Settings > Account" };
    const login = await sql<{ id: string }>`
      select "id" from "account" where "userId" = ${data.userId} and "providerId" = 'credential' limit 1
    `;
    if (!login[0]) return { ok: false, reason: "That account has no password login" };
    await sql`delete from "verification" where "identifier" like ${`${RESET_PREFIX}%`} and "value" = ${data.userId}`;
    const expiresAt = new Date(Date.now() + RESET_TTL_MS);
    const token = await storeLink(sql, data.userId, RESET_PREFIX, expiresAt);
    console.info("[password-reset] link made", { by: context.userId, for: data.userId });
    return { ok: true, path: resetPath(token), expiresAt: expiresAt.toISOString() };
  });

/** Public: is this link still good? Returns the account's first name to reassure the owner. */
export const checkResetLink = createServerFn({ method: "POST" })
  .validator((input: { token?: string }) => ({ token: String(input?.token ?? "") }))
  .handler(async ({ data }): Promise<{ ok: true; name: string } | { ok: false }> => {
    const sql = await getSql();
    const row = await findReset(sql, data.token);
    if (!row) return { ok: false };
    const user = await sql<{ name: string }>`select "name" from "user" where "id" = ${row.value}`;
    return { ok: true, name: (user[0]?.name ?? "").split(/\s+/)[0]?.slice(0, 40) ?? "" };
  });

/** Log it, lift any sign-in pause on the account, and tell the owner in case it wasn't them. */
async function afterReset(userId: string, email: string): Promise<void> {
  const [{ getRequest }, { recordSecurityEvent }, { clearAttempts }, sec, { addressFrom }, mail, { passwordChangedEmail }] = await Promise.all([
    import("@tanstack/react-start/server"),
    import("@/lib/auth/security-events.server"),
    import("@/lib/auth/attempts.server"),
    import("@/lib/security-core"),
    import("@/lib/security-events-core"),
    import("@/lib/email/send.server"),
    import("@/lib/email/email-core"),
  ]);
  const { headers } = getRequest();
  await recordSecurityEvent(userId, "password_reset", headers);
  const keys = [sec.signInKey(email), sec.signInPairKey(email, addressFrom(headers))];
  await Promise.all(keys.filter((key): key is string => !!key).map((key) => clearAttempts(key)));
  if (!mail.emailConfigured()) return;
  const work = mail.sendEmail({ to: email, tag: "password-changed", ...passwordChangedEmail({ site: mail.emailSiteUrl() }) });
  if (!mail.keepAlive(work)) await work;
}

/** Public: set a new password with a good link. Signs the account out everywhere. */
export const applyResetLink = createServerFn({ method: "POST" })
  .validator((input: { token?: string; password?: string }) => ({
    token: String(input?.token ?? ""),
    password: typeof input?.password === "string" ? input.password : "",
  }))
  .handler(async ({ data }): Promise<{ ok: true } | { ok: false; reason: string }> => {
    const problem = passwordProblem(data.password) || weakPasswordProblem(data.password);
    if (problem) return { ok: false, reason: problem };
    const sql = await getSql();
    const row = await findReset(sql, data.token);
    if (!row) return { ok: false, reason: "This link has expired or was already used. Ask for a new one." };
    const user = (await sql<{ email: string; name: string }>`select "email", "name" from "user" where "id" = ${row.value}`)[0];
    const weak = weakPasswordProblem(data.password, { email: user?.email, name: user?.name });
    if (weak) return { ok: false, reason: weak };
    // Burn the link first so two quick submits can't both use it.
    const burned = await sql<{ id: string }>`delete from "verification" where "id" = ${row.id} returning "id"`;
    if (!burned[0]) return { ok: false, reason: "This link was already used. Ask for a new one." };
    const { hashPassword } = await import("better-auth/crypto");
    const hash = await hashPassword(data.password);
    const updated = await sql<{ id: string }>`
      update "account" set "password" = ${hash}, "updatedAt" = now()
      where "userId" = ${row.value} and "providerId" = 'credential' returning "id"
    `;
    if (!updated[0]) return { ok: false, reason: "That account has no password login" };
    await sql`delete from "session" where "userId" = ${row.value}`;
    // Any other link for this account stops working too.
    await sql`
      delete from "verification" where "value" = ${row.value}
        and ("identifier" like ${`${RESET_PREFIX}%`} or "identifier" like ${`${EMAIL_RESET_PREFIX}%`})
    `;
    console.info("[password-reset] password set", { for: row.value });
    if (user) await afterReset(row.value, user.email);
    return { ok: true };
  });
