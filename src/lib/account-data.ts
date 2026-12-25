import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import {
  EXPORT_ROW_CAP,
  cleanRow,
  deletePlan,
  deleteProblem,
  ownerColumns,
  type OwnerColumn,
} from "@/lib/account-data-core";

/** Settings > Privacy & data: download everything the account holds, or delete it. See account-data-core.ts. */

type Sql = Awaited<ReturnType<typeof getSql>>;

async function userTables(sql: Sql): Promise<OwnerColumn[]> {
  const rows = await sql<{ table_name: string; column_name: string }>`
    select table_name, column_name from information_schema.columns
    where table_schema = 'public' and column_name in ('user_id', 'follower_id')
  `;
  return ownerColumns(rows);
}

export const exportMyData = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<string> => {
    const sql = await getSql();
    const user = await sql<Record<string, unknown>>`
      select "id", "name", "email", "emailVerified", "createdAt" from "user" where "id" = ${context.userId}
    `;
    const tables: Record<string, Record<string, unknown>[]> = {};
    for (const { table, column } of await userTables(sql)) {
      const rows = await sql.query<Record<string, unknown>>(
        `select * from "${table}" where "${column}" = $1 limit ${EXPORT_ROW_CAP}`,
        [context.userId],
      );
      if (rows.length)
        tables[column === "user_id" ? table : `${table} (${column})`] = rows.map(cleanRow);
    }
    console.info("[account-data] export", {
      user: context.userId,
      tables: Object.keys(tables).length,
    });
    return JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        site: "MemeTrack",
        note: "Everything MemeTrack's server holds for your account. Settings, theme and the paper book on each device live in that browser (Settings > Privacy & data > Backup). Push keys are left out.",
        account: user[0] ? cleanRow(user[0]) : null,
        tables,
      },
      null,
      2,
    );
  });

export const deleteMyAccount = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { password?: string; phrase?: string }) => ({
    password: typeof input?.password === "string" ? input.password.slice(0, 200) : "",
    phrase: typeof input?.phrase === "string" ? input.phrase.slice(0, 20) : "",
  }))
  .handler(async ({ data, context }): Promise<{ ok: true } | { ok: false; reason: string }> => {
    const problem = deleteProblem(data);
    if (problem) return { ok: false, reason: problem };
    const sql = await getSql();
    const userId = context.userId;

    const profile = await sql<{ role: string | null; stripe_subscription_id: string | null }>`
      select role, stripe_subscription_id from profiles where user_id = ${userId}
    `;
    if (profile[0]?.role === "admin")
      return { ok: false, reason: "The admin account can't be deleted here. It runs the site." };

    const login = await sql<{ password: string | null }>`
      select "password" from "account" where "userId" = ${userId} and "providerId" = 'credential' limit 1
    `;
    const hash = login[0]?.password;
    if (!hash) return { ok: false, reason: "This account has no password to check" };
    // This form checks the password like the sign-in page does, so it is counted like it: five
    // wrong tries in 15 minutes and it stops (someone on a borrowed session can't guess here).
    const { countAttempt, clearAttempts } = await import("@/lib/auth/attempts.server");
    const attemptKey = `delete:${userId}`;
    if ((await countAttempt(attemptKey, 15 * 60)) > 5)
      return { ok: false, reason: "Too many wrong passwords. Wait 15 minutes and try again." };
    const { verifyPassword } = await import("better-auth/crypto");
    if (!(await verifyPassword({ hash, password: data.password })))
      return { ok: false, reason: "That password isn't right" };
    await clearAttempts(attemptKey);

    // Stop card billing first. If Stripe won't cancel, keep the account so nobody is billed for a deleted one.
    const subId = profile[0]?.stripe_subscription_id ?? "";
    if (subId) {
      const { stripe, stripeReady } = await import("@/lib/payments/stripe.server");
      if (!stripeReady())
        return {
          ok: false,
          reason: "Cancel your card plan in Billing first, then delete the account",
        };
      try {
        await stripe("DELETE", `subscriptions/${encodeURIComponent(subId)}`);
      } catch {
        return {
          ok: false,
          reason: "Could not cancel your card plan. Cancel it in Billing, then try again.",
        };
      }
    }

    for (const { table, column } of deletePlan(await userTables(sql))) {
      await sql.query(`delete from "${table}" where "${column}" = $1`, [userId]);
    }
    // Coins other people hold, and real coins whose on-chain link points here, outlive the account.
    await sql`update paper_coins set creator_id = '' where creator_id = ${userId}`;
    await sql`update coin_launches set owner_id = '', wallet = '' where owner_id = ${userId}`;
    // People who followed this account: drop those rows too so counts stay true.
    await sql`delete from follows where following_id = ${userId}`.catch(() => undefined);
    // Sessions and the password login go with the user row (on delete cascade).
    await sql`delete from "user" where "id" = ${userId}`;
    console.info("[account-data] deleted", { user: userId, hadSubscription: Boolean(subId) });
    return { ok: true };
  });
