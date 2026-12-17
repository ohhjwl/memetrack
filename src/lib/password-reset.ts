import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import { weakPasswordProblem } from "@/lib/password-policy-core";
import { RESET_PREFIX, RESET_TTL_MS, isExpired, looksLikeToken, passwordProblem, resetIdentifier, resetPath } from "@/lib/password-reset-core";

/**
 * Admin-made password reset links (there is no email sender). See
 * password-reset-core.ts. The link's token is never stored, only its sha256.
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
  const rows = await sql<{ id: string; value: string; expiresAt: unknown }>`
    select "id", "value", "expiresAt" from "verification" where "identifier" = ${resetIdentifier(await sha256(token))} limit 1
  `;
  const row = rows[0];
  if (!row || isExpired(row.expiresAt as string)) return null;
  return row;
}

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
    const token = await newToken();
    const expiresAt = new Date(Date.now() + RESET_TTL_MS);
    const { randomUUID } = await import("node:crypto");
    await sql`
      insert into "verification" ("id", "identifier", "value", "expiresAt", "createdAt", "updatedAt")
      values (${randomUUID()}, ${resetIdentifier(await sha256(token))}, ${data.userId}, ${expiresAt.toISOString()}, now(), now())
    `;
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
    console.info("[password-reset] password set", { for: row.value });
    return { ok: true };
  });
