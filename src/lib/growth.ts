import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import { fillDays, funnel, retention, type Growth } from "@/lib/growth-core";

/**
 * Admin desk > Growth. "Active" = made a paper trade (any source) that UTC day.
 * Funnel cohort = accounts created in the last 30 days. Admin only.
 */
export const growthReport = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<Growth> => {
    const sql = await getSql();
    const me = await sql<{ role: string }>`select role from profiles where user_id = ${context.userId}`;
    if (me[0]?.role !== "admin") throw new Error("Forbidden");
    const n = (rows: { n: number | string }[]) => Number(rows[0]?.n ?? 0);
    // Optional tables (an older database may miss one): count 0 instead of failing the page.
    const safe = <T,>(p: Promise<T[]>) =>
      p.catch((err: unknown) => {
        console.error("[growth] query failed", err instanceof Error ? err.message : err);
        return [] as T[];
      });

    const [users, dau, wau, mau, s7, sp7, signupRows, activeRows] = await Promise.all([
      sql<{ n: number }>`select count(*) as n from "user"`,
      safe(sql<{ n: number }>`select count(distinct user_id) as n from paper_trades where created_at >= date_trunc('day', now())`),
      safe(sql<{ n: number }>`select count(distinct user_id) as n from paper_trades where created_at > now() - interval '7 days'`),
      safe(sql<{ n: number }>`select count(distinct user_id) as n from paper_trades where created_at > now() - interval '30 days'`),
      sql<{ n: number }>`select count(*) as n from "user" where "createdAt" > now() - interval '7 days'`,
      sql<{ n: number }>`select count(*) as n from "user" where "createdAt" > now() - interval '14 days' and "createdAt" <= now() - interval '7 days'`,
      sql<{ day: string; n: number }>`
        select to_char(date_trunc('day', "createdAt" at time zone 'UTC'), 'YYYY-MM-DD') as day, count(*) as n
        from "user" where "createdAt" > now() - interval '31 days' group by 1
      `,
      safe(
        sql<{ day: string; n: number }>`
          select to_char(date_trunc('day', created_at at time zone 'UTC'), 'YYYY-MM-DD') as day, count(distinct user_id) as n
          from paper_trades where created_at > now() - interval '31 days' group by 1
        `,
      ),
    ]);

    const cohortWhere = `"createdAt" > now() - interval '30 days'`;
    const count = async (extra: string) =>
      n(await safe(sql.query<{ n: number }>(`select count(*) as n from "user" u where ${cohortWhere} and ${extra}`, [])));
    const [cohort, traded, wallet, alerts, paid, referred] = await Promise.all([
      count("true"),
      count("exists (select 1 from paper_trades t where t.user_id = u.id)"),
      count("exists (select 1 from saved_wallets w where w.user_id = u.id)"),
      count("(exists (select 1 from alert_prefs a where a.user_id = u.id and coalesce(a.tg_chat_id, '') <> '') or exists (select 1 from push_subs s where s.user_id = u.id))"),
      count("exists (select 1 from payments pay where pay.user_id = u.id)"),
      count("exists (select 1 from referrals r where r.referee_id = u.id)"),
    ]);

    // D1: signed up 2-31 days ago, traded on day 1 (24-48 h after). D7: signed up 8-37 days ago, traded on days 7-13.
    const keptQuery = (from: number, to: number, a: number, b: number) =>
      safe(
        sql.query<{ cohort: number; kept: number }>(
          `select count(*) as cohort,
             count(*) filter (where exists (
               select 1 from paper_trades t where t.user_id = u.id
               and t.created_at >= u."createdAt" + make_interval(days => $3) and t.created_at < u."createdAt" + make_interval(days => $4)
             )) as kept
           from "user" u where u."createdAt" <= now() - make_interval(days => $1) and u."createdAt" > now() - make_interval(days => $2)`,
          [from, to, a, b],
        ),
      );
    const [d1, d7] = await Promise.all([keptQuery(2, 31, 1, 2), keptQuery(8, 37, 7, 14)]);

    return {
      users: n(users),
      dau: n(dau),
      wau: n(wau),
      mau: n(mau),
      signups7: n(s7),
      signupsPrev7: n(sp7),
      signupsByDay: fillDays(signupRows, 30),
      activeByDay: fillDays(activeRows, 30),
      funnel: funnel([
        { id: "signup", label: "Signed up", count: cohort },
        { id: "trade", label: "Made a paper trade", count: traded },
        { id: "wallet", label: "Saved a wallet", count: wallet },
        { id: "alerts", label: "Turned on phone alerts", count: alerts },
        { id: "paid", label: "Paid for a plan", count: paid },
      ]),
      d1: retention(Number(d1[0]?.cohort ?? 0), Number(d1[0]?.kept ?? 0)),
      d7: retention(Number(d7[0]?.cohort ?? 0), Number(d7[0]?.kept ?? 0)),
      referred30: referred,
      generatedAt: new Date().toISOString(),
    };
  });
