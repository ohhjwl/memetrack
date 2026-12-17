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

/**
 * True when the account for `email` signed in from this network (IPv6 /64) in the last
 * TRUSTED_NETWORK_DAYS: such a device skips the per-account sign-in cap, so strangers guessing
 * from many networks can't lock the owner out at home.
 */
export async function signedInFromNetwork(email: unknown, ip: string): Promise<boolean> {
  const { networkOf, TRUSTED_NETWORK_DAYS } = await import("../security-core");
  const network = networkOf(ip);
  if (!network) return false;
  const userId = await userIdForEmail(email);
  if (!userId) return false;
  try {
    const sql = await getSql();
    const rows = await sql<{ ip: string }>`
      select distinct ip from security_events
      where user_id = ${userId} and kind = 'sign_in' and ip <> ''
        and created_at > now() - (${TRUSTED_NETWORK_DAYS}::int * interval '1 day')
      limit 100
    `;
    return rows.some((row) => networkOf(row.ip) === network);
  } catch {
    return false;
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
