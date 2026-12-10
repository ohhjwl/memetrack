import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql } from "@/lib/db";
import {
  FEEDBACK_DAILY,
  agentLabel,
  cleanMessage,
  cleanPage,
  feedbackProblem,
  isFeedbackKind,
  isFeedbackStatus,
  type FeedbackKind,
  type FeedbackStatus,
} from "@/lib/feedback-core";

/**
 * In-app feedback: anyone signed in can send a note (Settings > Account), and
 * the admin reads them in the admin desk's Feedback tab. Table from migration 0038.
 */

export type FeedbackRow = {
  id: string;
  kind: FeedbackKind;
  message: string;
  page: string | null;
  release: string | null;
  agent: string | null;
  status: FeedbackStatus;
  at: string;
  userId: string;
  who: string;
  email: string;
  plan: string;
};

export type FeedbackInbox = { rows: FeedbackRow[]; counts: Record<FeedbackStatus, number> };

async function requireAdmin(userId: string) {
  const sql = await getSql();
  const me = await sql<{ role: string }>`select role from profiles where user_id = ${userId}`;
  if (me[0]?.role !== "admin") throw new Error("Forbidden");
  return sql;
}

function iso(value: unknown): string {
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

export const sendFeedback = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { kind?: string; message?: string; page?: string; agent?: string }) => ({
    kind: isFeedbackKind(input?.kind) ? input.kind : ("other" as FeedbackKind),
    message: cleanMessage(String(input?.message ?? "")),
    page: cleanPage(input?.page),
    agent: agentLabel(input?.agent),
  }))
  .handler(async ({ context, data }): Promise<{ ok: true } | { ok: false; error: string }> => {
    const problem = feedbackProblem(data.message);
    if (problem) return { ok: false, error: problem };
    const sql = await getSql();
    const recent = await sql<{ n: number | string }>`
      select count(*) as n from feedback where user_id = ${context.userId} and created_at > now() - interval '24 hours'
    `;
    if (Number(recent[0]?.n ?? 0) >= FEEDBACK_DAILY) {
      return { ok: false, error: "That's a lot of notes today. Try again tomorrow." };
    }
    const release = (process.env.VERCEL_GIT_COMMIT_SHA ?? "").slice(0, 7) || null;
    await sql`
      insert into feedback (user_id, kind, message, page, release, agent)
      values (${context.userId}, ${data.kind}, ${data.message}, ${data.page}, ${release}, ${data.agent})
    `;
    return { ok: true };
  });

export const listFeedback = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((input: { status?: string } | undefined) => ({
    status: isFeedbackStatus(input?.status) ? input.status : ("new" as FeedbackStatus),
  }))
  .handler(async ({ context, data }): Promise<FeedbackInbox> => {
    const sql = await requireAdmin(context.userId);
    const rows = await sql<{
      id: number | string;
      kind: string;
      message: string;
      page: string | null;
      release: string | null;
      agent: string | null;
      status: string;
      created_at: unknown;
      user_id: string;
      name: string | null;
      email: string | null;
      display_name: string | null;
      handle: string | null;
      plan: string | null;
    }>`
      select f.id, f.kind, f.message, f.page, f.release, f.agent, f.status, f.created_at, f.user_id,
        u.name, u.email, p.display_name, p.handle,
        case when p.plan_expires_at is not null and p.plan_expires_at <= now() then 'free' else coalesce(p.plan, 'free') end as plan
      from feedback f
      left join "user" u on u.id = f.user_id
      left join profiles p on p.user_id = f.user_id
      where f.status = ${data.status}
      order by f.created_at desc
      limit 200
    `;
    const counts = await sql<{ status: string; n: number | string }>`select status, count(*) as n from feedback group by status`;
    const byStatus: Record<FeedbackStatus, number> = { new: 0, done: 0, archived: 0 };
    for (const row of counts) if (isFeedbackStatus(row.status)) byStatus[row.status] = Number(row.n);
    return {
      counts: byStatus,
      rows: rows.map((row) => ({
        id: String(row.id),
        kind: isFeedbackKind(row.kind) ? row.kind : "other",
        message: row.message,
        page: row.page,
        release: row.release,
        agent: row.agent,
        status: isFeedbackStatus(row.status) ? row.status : "new",
        at: iso(row.created_at),
        userId: row.user_id,
        who: row.display_name || (row.handle ? `@${row.handle}` : "") || row.name || "Deleted account",
        email: row.email ?? "",
        plan: row.plan ?? "free",
      })),
    };
  });

export const setFeedbackStatus = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { id?: string; status?: string }) => ({
    id: String(input?.id ?? "").replace(/\D/g, ""),
    status: isFeedbackStatus(input?.status) ? input.status : null,
  }))
  .handler(async ({ context, data }) => {
    if (!data.id || !data.status) throw new Error("Bad request");
    const sql = await requireAdmin(context.userId);
    await sql`update feedback set status = ${data.status} where id = ${Number(data.id)}`;
    return { ok: true };
  });
