import { createHash } from "node:crypto";
import { getRequest } from "@tanstack/react-start/server";
import { getSql, type Sql } from "@/lib/db";
import { env } from "@/lib/env.server";
import { publicName } from "@/lib/leaderboard-core";
import {
  ACTIVE_FRIEND_TRADES,
  badgeFor,
  rankInviters,
  type InviteBadgeId,
  type InviterBoard,
  type InviterInput,
  type InviterWindow,
} from "@/lib/referrals-core";

/**
 * Invite badges, link visits and the Top inviters board. All cosmetic: no
 * plan time, no money, and nothing touches the swap fee.
 *
 * "Active friend" = a referred account that is not banned, wasn't flagged as
 * the inviter's own network, and has made ACTIVE_FRIEND_TRADES paper trades.
 */

const TTL_MS = 60_000;

const cache: {
  counts: { at: number; byTid: Map<string, number>; byUser: Map<string, number> } | null;
  boards: Map<InviterWindow, { at: number; people: InviterInput[] }>;
} = { counts: null, boards: new Map() };

/** Drop cached numbers (after a claim, so a new friend shows up quickly). */
export function forgetInvites() {
  cache.counts = null;
  cache.boards.clear();
}

function ms(value: unknown) {
  if (!value) return 0;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? 0 : date.getTime();
}

/** Salted hash of the visitor (IP + browser) so one person counts once a day and nothing raw is stored. */
function visitorHash() {
  const headers = getRequest()?.headers;
  const ip = (headers?.get("x-forwarded-for")?.split(",")[0] || headers?.get("x-real-ip") || "").trim();
  const agent = headers?.get("user-agent") || "";
  if (!ip && !agent) return "";
  return createHash("sha256")
    .update(`${env("BETTER_AUTH_SECRET") ?? "memetrack"}|invite-visit|${ip}|${agent}`)
    .digest("hex")
    .slice(0, 32);
}

/** Bots and link previews (X, Telegram, Discord…) open the link too; they aren't people. */
function looksLikeBot() {
  const agent = getRequest()?.headers?.get("user-agent") || "";
  return !agent || /bot|crawl|spider|preview|facebookexternalhit|slurp|embedly|discord|telegram|whatsapp|headless/i.test(agent);
}

/** Records one visit to /r/<code>. Unknown or banned codes record nothing. */
export async function recordInviteVisit(code: string) {
  if (!code || looksLikeBot()) return false;
  const visitor = visitorHash();
  if (!visitor) return false;
  const sql = await getSql();
  const rows = await sql<{ code: string }>`
    insert into referral_visits (code, visitor)
    select ${code}, ${visitor}
    where exists (select 1 from profiles where ref_code = ${code} and banned = false)
    on conflict do nothing
    returning code
  `;
  return rows.length > 0;
}

export async function inviteVisits(sql: Sql, code: string) {
  const rows = await sql<{ total: number; recent: number }>`
    select count(*)::int as total,
           count(*) filter (where day > (now() at time zone 'utc')::date - 30)::int as recent
    from referral_visits where code = ${code}
  `;
  return { visits: Number(rows[0]?.total) || 0, visits30d: Number(rows[0]?.recent) || 0 };
}

/** Referees of `userId` that count as active. */
export async function activeFriendIds(sql: Sql, userId: string) {
  const rows = await sql<{ referee_id: string }>`
    select r.referee_id
    from referrals r
    join profiles f on f.user_id = r.referee_id and f.banned = false
    where r.referrer_id = ${userId}
      and r.signup_status not in ('same_device', 'banned')
      and (select count(*) from paper_trades t where t.user_id = r.referee_id) >= ${ACTIVE_FRIEND_TRADES}
  `;
  return new Set(rows.map((row) => row.referee_id));
}

/** All-time active friends per inviter, by public id and by account id. Cached a minute. */
async function activeCounts(sql: Sql) {
  const now = Date.now();
  if (cache.counts && now - cache.counts.at < TTL_MS) return cache.counts;
  const rows = await sql<{ referrer_id: string; tid: string; active: number }>`
    select r.referrer_id, left(md5(r.referrer_id), 12) as tid, count(*)::int as active
    from referrals r
    join profiles p on p.user_id = r.referrer_id and p.banned = false
    join profiles f on f.user_id = r.referee_id and f.banned = false
    where r.signup_status not in ('same_device', 'banned')
      and (select count(*) from paper_trades t where t.user_id = r.referee_id) >= ${ACTIVE_FRIEND_TRADES}
    group by r.referrer_id
  `;
  const byTid = new Map<string, number>();
  const byUser = new Map<string, number>();
  for (const row of rows) {
    byTid.set(row.tid, Number(row.active) || 0);
    byUser.set(row.referrer_id, Number(row.active) || 0);
  }
  cache.counts = { at: now, byTid, byUser };
  return cache.counts;
}

/** Badge ids for the given public ids (Traders board rows, profile). Never throws. */
export async function badgesForIds(ids: string[]): Promise<Map<string, InviteBadgeId>> {
  const out = new Map<string, InviteBadgeId>();
  if (!ids.length) return out;
  try {
    const sql = await getSql();
    const counts = await activeCounts(sql);
    for (const id of ids) {
      const badge = badgeFor(counts.byTid.get(id) ?? 0);
      if (badge) out.set(id, badge.id);
    }
  } catch (err) {
    // Badges are decoration: a missing table or a slow query must not break the board.
    console.error("[invites] badges failed", err);
  }
  return out;
}

async function loadInviters(sql: Sql, window: InviterWindow): Promise<InviterInput[]> {
  const days = window === "30d" ? 30 : 36_500;
  const rows = await sql<{
    referrer_id: string;
    tid: string;
    display_name: string | null;
    hidden: boolean;
    joined: number;
    active: number;
    last_at: unknown;
  }>`
    with friends as (
      select r.referrer_id, r.referee_id, r.created_at,
        (r.signup_status not in ('same_device', 'banned')
          and f.banned = false
          and (select count(*) from paper_trades t where t.user_id = r.referee_id) >= ${ACTIVE_FRIEND_TRADES}) as active
      from referrals r
      left join profiles f on f.user_id = r.referee_id
      where r.created_at > now() - (${days}::int * interval '1 day')
    )
    select fr.referrer_id, left(md5(fr.referrer_id), 12) as tid, p.display_name, p.leaderboard_hidden as hidden,
      count(*)::int as joined,
      count(*) filter (where fr.active)::int as active,
      max(fr.created_at) filter (where fr.active) as last_at
    from friends fr
    join profiles p on p.user_id = fr.referrer_id and p.banned = false
    group by fr.referrer_id, p.display_name, p.leaderboard_hidden
  `;
  const counts = await activeCounts(sql);
  return rows.map((row) => ({
    userId: row.referrer_id,
    id: row.tid,
    name: publicName(row.display_name, row.tid),
    hidden: row.hidden === true,
    joined: Number(row.joined) || 0,
    active: Number(row.active) || 0,
    lastAt: ms(row.last_at),
    activeAll: counts.byUser.get(row.referrer_id) ?? 0,
  }));
}

export async function buildInviterBoard(window: InviterWindow, viewerId: string): Promise<InviterBoard> {
  const sql = await getSql();
  const now = Date.now();
  let entry = cache.boards.get(window);
  if (!entry || now - entry.at > TTL_MS) {
    entry = { at: now, people: await loadInviters(sql, window) };
    cache.boards.set(window, entry);
  }
  const board = rankInviters(entry.people, window, viewerId, 50, entry.at);
  if (!board.mine && viewerId) {
    // No friends in this window: still say where the viewer stands.
    const counts = await activeCounts(sql);
    const hidden = await sql<{ hidden: boolean }>`select leaderboard_hidden as hidden from profiles where user_id = ${viewerId}`;
    board.mine = { rank: null, active: 0, joined: 0, hidden: hidden[0]?.hidden === true, badge: badgeFor(counts.byUser.get(viewerId) ?? 0)?.id ?? null };
  }
  return board;
}
