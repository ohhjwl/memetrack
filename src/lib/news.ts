import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql } from "@/lib/db";
import { NEWS_BATCH, cleanNews, cooldownLeft, hoursLabel, newsProblem, parseNewsLast, type NewsLast } from "@/lib/news-core";

/**
 * Admin announcements ("MemeTrack news"). Goes to everyone who has push or
 * Telegram alerts on and didn't switch off Settings > Alerts "MemeTrack news".
 * Each user is claimed in alert_log as news:<id> before delivery, so a send that
 * is resumed (or clicked twice) reaches nobody twice.
 */

export type NewsStatus = {
  audience: number;
  pushReady: boolean;
  telegramReady: boolean;
  last: NewsLast | null;
  /** Users the last announcement hasn't reached yet (a send that stopped part way). */
  lastRemaining: number;
  cooldownMs: number;
};

export type NewsSendResult = { ok: true; id: string; sent: number; reached: number; remaining: number } | { ok: false; error: string };

const LAST_KEY = "news:last";
/** Stop starting new deliveries after this long, so one call stays well inside the function limit. */
const CALL_BUDGET_MS = 40_000;

async function requireAdmin(userId: string) {
  const sql = await getSql();
  const me = await sql<{ role: string }>`select role from profiles where user_id = ${userId}`;
  if (me[0]?.role !== "admin") throw new Error("Forbidden");
  return sql;
}

type Sql = Awaited<ReturnType<typeof getSql>>;

async function readLast(sql: Sql): Promise<NewsLast | null> {
  const rows = await sql<{ value: string }>`select value from alert_state where key = ${LAST_KEY}`;
  return parseNewsLast(rows[0]?.value);
}

type Recipient = { user_id: string; push_on: boolean; tg_on: boolean; tg_chat_id: string | null };

/** People who would get news: alerts on (push with a device, or a linked Telegram) and news not switched off. */
async function recipients(sql: Sql, id: string | null, limit: number): Promise<Recipient[]> {
  return sql<Recipient>`
    select p.user_id, p.push_on, p.tg_on, p.tg_chat_id
    from alert_prefs p
    left join profiles pr on pr.user_id = p.user_id
    where p.news_on is not false
      and coalesce(pr.banned, false) = false
      and (
        (p.push_on and exists (select 1 from push_subs s where s.user_id = p.user_id))
        or (p.tg_on and p.tg_chat_id is not null)
      )
      and (${id}::text is null or not exists (select 1 from alert_log l where l.user_id = p.user_id and l.key = 'news:' || ${id}::text))
    order by p.user_id
    limit ${limit}
  `;
}

async function countRecipients(sql: Sql, id: string | null): Promise<number> {
  const rows = await sql<{ n: number | string }>`
    select count(*) as n
    from alert_prefs p
    left join profiles pr on pr.user_id = p.user_id
    where p.news_on is not false
      and coalesce(pr.banned, false) = false
      and (
        (p.push_on and exists (select 1 from push_subs s where s.user_id = p.user_id))
        or (p.tg_on and p.tg_chat_id is not null)
      )
      and (${id}::text is null or not exists (select 1 from alert_log l where l.user_id = p.user_id and l.key = 'news:' || ${id}::text))
  `;
  return Number(rows[0]?.n ?? 0);
}

export const newsStatus = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<NewsStatus> => {
    const sql = await requireAdmin(context.userId);
    const { pushConfigured, telegramConfigured } = await import("@/lib/alerts/engine.server");
    const last = await readLast(sql);
    return {
      audience: await countRecipients(sql, null),
      pushReady: pushConfigured(),
      telegramReady: telegramConfigured(),
      last,
      lastRemaining: last ? await countRecipients(sql, last.id) : 0,
      cooldownMs: cooldownLeft(last),
    };
  });

export const sendNews = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { title?: string; body?: string; path?: string; test?: boolean; resume?: string }) => ({
    draft: cleanNews(input ?? {}),
    test: input?.test === true,
    resume: typeof input?.resume === "string" ? input.resume.replace(/[^a-z0-9]/gi, "").slice(0, 40) : "",
  }))
  .handler(async ({ context, data }): Promise<NewsSendResult> => {
    const sql = await requireAdmin(context.userId);
    const { deliver } = await import("@/lib/alerts/engine.server");
    const started = Date.now();

    if (data.test) {
      const problem = newsProblem(data.draft);
      if (problem) return { ok: false, error: problem };
      await sql`insert into alert_prefs (user_id) values (${context.userId}) on conflict (user_id) do nothing`;
      const rows = await sql<Recipient>`select user_id, push_on, tg_on, tg_chat_id from alert_prefs where user_id = ${context.userId}`;
      const me = rows[0];
      if (!me || (!me.push_on && !(me.tg_on && me.tg_chat_id))) {
        return { ok: false, error: "Turn on phone or Telegram alerts for your own account first (Settings > Alerts)." };
      }
      const sent = await deliver(context.userId, me, { title: data.draft.title, body: data.draft.body, path: data.draft.path });
      return sent > 0 ? { ok: true, id: "test", sent, reached: 1, remaining: 0 } : { ok: false, error: "Nothing was delivered to your devices." };
    }

    let last = await readLast(sql);
    let id: string;
    let message: { title: string; body: string; path: string };
    if (data.resume) {
      // Carry on the announcement that is already going out, with its stored text.
      if (!last || last.id !== data.resume) return { ok: false, error: "That announcement can't be resumed." };
      const stored = await sql<{ value: string }>`select value from alert_state where key = ${`news:${last.id}`}`;
      const draft = stored[0] ? cleanNews(JSON.parse(stored[0].value) as Record<string, unknown>) : null;
      if (!draft || newsProblem(draft)) return { ok: false, error: "That announcement's text is missing." };
      id = last.id;
      message = draft;
    } else {
      const problem = newsProblem(data.draft);
      if (problem) return { ok: false, error: problem };
      const wait = cooldownLeft(last);
      if (wait > 0) return { ok: false, error: `One announcement a day. The next can go out in ${hoursLabel(wait)}.` };
      id = `n${started.toString(36)}`;
      last = { id, at: new Date(started).toISOString(), title: data.draft.title };
      // Take the slot only if nobody else took it since we read it.
      const taken = await sql<{ key: string }>`
        insert into alert_state (key, value) values (${LAST_KEY}, ${JSON.stringify(last)})
        on conflict (key) do update set value = excluded.value
        where (alert_state.value::jsonb ->> 'at')::timestamptz < now() - interval '24 hours'
        returning key
      `;
      if (taken.length === 0) return { ok: false, error: "Another announcement just went out." };
      await sql`
        insert into alert_state (key, value) values (${`news:${id}`}, ${JSON.stringify(data.draft)})
        on conflict (key) do update set value = excluded.value
      `;
      message = data.draft;
      console.log("[news] announcement started", id);
    }

    let sent = 0;
    let reached = 0;
    while (Date.now() - started < CALL_BUDGET_MS) {
      const batch = await recipients(sql, id, NEWS_BATCH);
      if (batch.length === 0) break;
      for (let i = 0; i < batch.length && Date.now() - started < CALL_BUDGET_MS; i += 10) {
        await Promise.all(
          batch.slice(i, i + 10).map(async (person) => {
            const claimed = await sql<{ key: string }>`
              insert into alert_log (user_id, key) values (${person.user_id}, ${`news:${id}`})
              on conflict do nothing returning key
            `;
            if (claimed.length === 0) return;
            const n = await deliver(person.user_id, person, { title: message.title, body: message.body, path: message.path });
            sent += n;
            if (n > 0) reached += 1;
          }),
        );
      }
    }
    const remaining = await countRecipients(sql, id);
    console.log("[news] batch", id, "reached", reached, "remaining", remaining);
    return { ok: true, id, sent, reached, remaining };
  });
