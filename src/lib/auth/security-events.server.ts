import { getSql } from "../db";
import { EVENT_LABEL, addressFrom, deviceLabel, type EventKind, type SecurityEvent } from "../security-events-core";

/**
 * Append one row to the account security log. Never throws: a logging problem must not break
 * sign-in. Old rows (90 days) are cleared now and then.
 */
export async function recordSecurityEvent(userId: string, kind: EventKind, headers: { get(name: string): string | null } | null | undefined) {
  try {
    const sql = await getSql();
    const ua = (headers?.get("user-agent") ?? "").slice(0, 300);
    await sql`
      insert into security_events (user_id, kind, ip, user_agent)
      values (${userId}, ${kind}, ${addressFrom(headers)}, ${ua})
    `;
    if (Math.random() < 0.02) await sql`delete from security_events where created_at < now() - interval '90 days'`;
  } catch (err) {
    console.error("[security-events] could not record", err instanceof Error ? err.message : err);
  }
}

export async function userIdForEmail(email: unknown): Promise<string | null> {
  if (typeof email !== "string" || !email.includes("@") || email.length > 254) return null;
  try {
    const sql = await getSql();
    const rows = await sql<{ id: string }>`select "id" from "user" where lower("email") = ${email.trim().toLowerCase()} limit 1`;
    return rows[0]?.id ?? null;
  } catch {
    return null;
  }
}

export async function listSecurityEvents(userId: string, limit = 30): Promise<SecurityEvent[]> {
  const sql = await getSql();
  const rows = await sql<{ id: string | number; kind: string; ip: string; user_agent: string; created_at: Date | string }>`
    select id, kind, ip, user_agent, created_at from security_events
    where user_id = ${userId} order by created_at desc, id desc limit ${limit}
  `;
  return rows
    .filter((row) => row.kind in EVENT_LABEL)
    .map((row) => ({
      id: String(row.id),
      kind: row.kind as EventKind,
      label: EVENT_LABEL[row.kind as EventKind],
      device: deviceLabel(row.user_agent),
      ip: row.ip,
      at: new Date(row.created_at).toISOString(),
    }));
}
