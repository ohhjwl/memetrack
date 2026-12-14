import { isSafeAvatar } from "@/lib/security-core";
import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { bioProblem, nameProblem } from "@/lib/identity-guard-core";
import { authMiddleware } from "@/lib/auth/middleware";
import { FREE_LEARN_MS, effectivePlan, isPlanId, isTermId, learnOpen, type PlanId } from "@/lib/pricing";
import { tierAllows } from "@/lib/learn";
import { PAGE_SIZE, accountWhere, parseAccountQuery } from "@/lib/account-search-core";

export type Me = {
  userId: string;
  name: string;
  email: string;
  handle: string;
  bio: string;
  role: "admin" | "member";
  banned: boolean;
  plan: PlanId;
  learnUsedMs: number;
  learnOpen: boolean;
  discordJoined: boolean;
  avatar: string;
  location: string;
  displayName: string;
  followers: number;
  following: number;
};

export type AccountRow = {
  userId: string;
  name: string;
  email: string;
  handle: string;
  bio: string;
  role: string;
  banned: boolean;
  plan: PlanId;
  requestedPlan: string;
  requestedTerm: string;
  /** End of paid access (ISO). Empty for free or a manual grant. */
  planUntil: string;
  /** "stripe", "crypto", or "" for a manual grant. */
  planSource: string;
  learnUsedMs: number;
  createdAt: string;
};

function stamp(value: unknown) {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function slug(name: string, id: string) {
  const clean = name.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 16);
  // A sign-up name like "MemeTrack Support" must not become the public handle.
  const base = clean && !nameProblem(clean) && !nameProblem(name) ? clean : "trader";
  return `${base}${id.slice(0, 4)}`;
}

function asPlan(plan: string | null, grant: boolean): PlanId {
  return effectivePlan(grant ? "unlimited" : (plan ?? "free"), false);
}

export const getMe = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<Me> => {
    const sql = await getSql();
    const users = await sql<{ id: string; name: string; email: string }>`
      select id, name, email from "user" where id = ${context.userId} limit 1
    `;
    const user = users[0] ?? { id: context.userId, name: "Trader", email: "" };
    // "First account is admin" means the oldest account, not whoever loads the desk first while
    // no admin profile exists (the old check let any later sign-up race the owner to admin).
    await sql`
      insert into profiles (user_id, handle, role)
      values (
        ${user.id},
        ${slug(user.name, user.id)},
        case
          when not exists (select 1 from profiles where role = 'admin')
            and ${user.id} = (select id from "user" order by "createdAt" asc, id asc limit 1)
          then 'admin'
          else 'member'
        end
      )
      on conflict (user_id) do nothing
    `;
    const rows = await sql<{
      handle: string;
      bio: string;
      role: string;
      banned: boolean;
      learn_grant: boolean;
      plan: string;
      learn_used_ms: number;
      discord_joined: boolean;
      avatar: string;
      location: string;
      display_name: string;
    }>`
      select handle, bio, role, banned, learn_grant, case when plan_expires_at is not null and plan_expires_at <= now() then 'free' else plan end as plan, learn_used_ms, discord_joined, avatar, location, display_name
      from profiles where user_id = ${user.id}
    `;
    const row = rows[0];
    const used = Math.max(0, Number(row?.learn_used_ms) || 0);
    const plan = row?.role === "admin" ? "unlimited" : asPlan(row?.plan ?? "free", row?.learn_grant === true);
    const followers = await sql<{ n: number }>`select count(*)::int as n from follows where following_id = ${user.id}`;
    const following = await sql<{ n: number }>`select count(*)::int as n from follows where follower_id = ${user.id}`;
    return {
      userId: user.id,
      name: user.name,
      email: user.email,
      handle: row?.handle ?? "",
      bio: row?.bio ?? "",
      role: row?.role === "admin" ? "admin" : "member",
      banned: row?.banned === true,
      plan,
      learnUsedMs: used,
      learnOpen: learnOpen(plan, used),
      discordJoined: row?.discord_joined === true,
      avatar: row?.avatar ?? "",
      location: row?.location ?? "",
      displayName: row?.display_name ?? "",
      followers: followers[0]?.n ?? 0,
      following: following[0]?.n ?? 0,
    };
  });

export const confirmDiscord = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await sql`update profiles set discord_joined = true where user_id = ${context.userId}`;
    return { discordJoined: true as const };
  });

export const tickLearn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((ms: number) => Math.min(15000, Math.max(1000, Math.round(Number(ms) || 0))))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const rows = await sql<{ plan: string; learn_grant: boolean; learn_used_ms: number; banned: boolean; role: string }>`
      select case when plan_expires_at is not null and plan_expires_at <= now() then 'free' else plan end as plan, learn_grant, learn_used_ms, banned, role from profiles where user_id = ${context.userId}
    `;
    const row = rows[0];
    if (!row || row.banned) return { learnUsedMs: FREE_LEARN_MS, learnOpen: false, plan: "free" as PlanId };
    const plan = row.role === "admin" ? "unlimited" : asPlan(row.plan, row.learn_grant);
    const used = Math.max(0, Number(row.learn_used_ms) || 0);
    if (plan !== "free") return { learnUsedMs: used, learnOpen: true, plan };
    const next = Math.min(FREE_LEARN_MS, used + data);
    await sql`update profiles set learn_used_ms = ${next} where user_id = ${context.userId}`;
    return { learnUsedMs: next, learnOpen: next < FREE_LEARN_MS, plan };
  });

export const requestPlan = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { plan?: string; term?: string }) => ({
    plan: String(input?.plan ?? ""),
    term: String(input?.term ?? "month"),
  }))
  .handler(async ({ context, data }) => {
    if (!isPlanId(data.plan) || data.plan === "free" || !isTermId(data.term)) return { ok: false as const };
    const sql = await getSql();
    await sql`
      update profiles set requested_plan = ${data.plan}, requested_term = ${data.term}
      where user_id = ${context.userId} and banned = false
    `;
    return { ok: true as const };
  });


export const saveProfile = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { handle?: string; bio?: string; location?: string; displayName?: string; avatar?: string }) => ({
    handle: String(input?.handle ?? "").replace(/[^a-zA-Z0-9_]/g, "").slice(0, 24),
    bio: String(input?.bio ?? "").trim().slice(0, 280),
    location: String(input?.location ?? "").trim().slice(0, 48),
    displayName: String(input?.displayName ?? "").trim().slice(0, 40),
    // Raster data URLs only (no SVG, no remote URLs); anything else clears the avatar.
    avatar: isSafeAvatar(input?.avatar) ? input.avatar : "",
  }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    if (!data.handle) return { ok: false as const, reason: "Pick a handle (letters, numbers, _)" };
    const roles = await sql<{ role: string }>`select role from profiles where user_id = ${context.userId}`;
    if (roles[0]?.role !== "admin") {
      // Staff look-alikes are how scams start: the team's own account is the only exception.
      const problem = nameProblem(data.handle) || nameProblem(data.displayName) || bioProblem(data.bio);
      if (problem) return { ok: false as const, reason: problem };
    }
    // Handles are how people find and follow each other, so two accounts can't share one.
    const taken = await sql<{ n: number }>`
      select count(*)::int as n from profiles
      where lower(handle) = lower(${data.handle}) and user_id <> ${context.userId}
    `;
    if ((taken[0]?.n ?? 0) > 0) return { ok: false as const, reason: "That handle is taken" };
    await sql`
      update profiles
      set handle = ${data.handle}, bio = ${data.bio}, location = ${data.location}, display_name = ${data.displayName}, avatar = ${data.avatar}
      where user_id = ${context.userId} and banned = false
    `;
    return { ok: true as const };
  });

export type PublicTrader = {
  found: boolean;
  userId: string;
  handle: string;
  bio: string;
  avatar: string;
  location: string;
  displayName: string;
  followers: number;
  following: number;
  followingThem: boolean;
};

export const lookupTrader = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((handle: string) => String(handle ?? "").replace(/[^a-zA-Z0-9_]/g, "").slice(0, 24))
  .handler(async ({ context, data }): Promise<PublicTrader> => {
    const empty: PublicTrader = {
      found: false,
      userId: "",
      handle: data,
      bio: "",
      avatar: "",
      location: "",
      displayName: "",
      followers: 0,
      following: 0,
      followingThem: false,
    };
    if (!data) return empty;
    const sql = await getSql();
    const rows = await sql<{ user_id: string; handle: string; bio: string; avatar: string; location: string; display_name: string }>`
      select user_id, handle, bio, avatar, location, display_name from profiles
      where lower(handle) = lower(${data}) and banned = false
      limit 1
    `;
    const row = rows[0];
    if (!row) return empty;
    const followers = await sql<{ n: number }>`select count(*)::int as n from follows where following_id = ${row.user_id}`;
    const following = await sql<{ n: number }>`select count(*)::int as n from follows where follower_id = ${row.user_id}`;
    const mine = await sql<{ n: number }>`
      select count(*)::int as n from follows where follower_id = ${context.userId} and following_id = ${row.user_id}
    `;
    return {
      found: true,
      userId: row.user_id,
      handle: row.handle,
      bio: row.bio,
      avatar: row.avatar,
      location: row.location,
      displayName: row.display_name,
      followers: followers[0]?.n ?? 0,
      following: following[0]?.n ?? 0,
      followingThem: (mine[0]?.n ?? 0) > 0,
    };
  });

export const toggleFollow = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((handle: string) => String(handle ?? "").replace(/[^a-zA-Z0-9_]/g, "").slice(0, 24))
  .handler(async ({ context, data }) => {
    if (!data) return { ok: false as const, reason: "No handle" };
    const sql = await getSql();
    const rows = await sql<{ user_id: string }>`
      select user_id from profiles where lower(handle) = lower(${data}) and banned = false limit 1
    `;
    const target = rows[0]?.user_id;
    if (!target) return { ok: false as const, reason: "That account is not on MemeTrack yet" };
    if (target === context.userId) return { ok: false as const, reason: "You can't follow yourself" };
    const existing = await sql<{ n: number }>`
      select count(*)::int as n from follows where follower_id = ${context.userId} and following_id = ${target}
    `;
    if ((existing[0]?.n ?? 0) > 0) {
      await sql`delete from follows where follower_id = ${context.userId} and following_id = ${target}`;
      return { ok: true as const, following: false };
    }
    await sql`insert into follows (follower_id, following_id) values (${context.userId}, ${target})`;
    return { ok: true as const, following: true };
  });

type AccountDbRow = {
      id: string;
      name: string;
      email: string;
      handle: string | null;
      bio: string | null;
      role: string | null;
      banned: boolean | null;
      learn_grant: boolean | null;
      plan: string | null;
      learn_used_ms: number | null;
      requested_plan: string | null;
      requested_term: string | null;
      plan_expires_at: unknown;
      plan_source: string | null;
      created_at: unknown;
    };

const toAccountRow = (row: AccountDbRow): AccountRow => ({
      userId: row.id,
      name: row.name,
      email: row.email,
      handle: row.handle ?? "",
      bio: row.bio ?? "",
      role: row.role ?? "member",
      banned: row.banned === true,
      plan: asPlan(row.plan, row.learn_grant === true),
      requestedPlan: row.requested_plan ?? "",
      requestedTerm: row.requested_term ?? "",
      planUntil: stamp(row.plan_expires_at) ?? "",
      planSource: row.plan_source ?? "",
      learnUsedMs: Math.max(0, Number(row.learn_used_ms) || 0),
      createdAt: stamp(row.created_at) ?? "",
    });

const ACCOUNT_COLUMNS = `u.id, u.name, u.email, p.handle, p.bio, p.role, p.banned, p.learn_grant,
  case when p.plan_expires_at is not null and p.plan_expires_at <= now() then 'free' else p.plan end as plan,
  p.learn_used_ms, p.requested_plan, p.requested_term, p.plan_expires_at, p.plan_source, u."createdAt" as created_at`;

export const listAccounts = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<AccountRow[]> => {
    const sql = await getSql();
    const me = await sql<{ role: string }>`select role from profiles where user_id = ${context.userId}`;
    if (me[0]?.role !== "admin") throw new Error("Forbidden");
    const rows = await sql<AccountDbRow>`
      select u.id, u.name, u.email, p.handle, p.bio, p.role, p.banned, p.learn_grant,
        case when p.plan_expires_at is not null and p.plan_expires_at <= now() then 'free' else p.plan end as plan,
        p.learn_used_ms, p.requested_plan, p.requested_term, p.plan_expires_at, p.plan_source, u."createdAt" as created_at
      from "user" u
      left join profiles p on p.user_id = u.id
      order by u."createdAt" desc
      limit 200
    `;
    return rows.map(toAccountRow);
  });


/** Admin: search accounts by email, name, handle or id, with filters and paging (see account-search-core.ts). */
export const searchAccounts = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((input?: { q?: string; filter?: string; offset?: number }) => parseAccountQuery(input))
  .handler(async ({ data, context }): Promise<{ rows: AccountRow[]; total: number; offset: number }> => {
    const sql = await getSql();
    const me = await sql<{ role: string }>`select role from profiles where user_id = ${context.userId}`;
    if (me[0]?.role !== "admin") throw new Error("Forbidden");
    const where = accountWhere(data);
    const from = `from "user" u left join profiles p on p.user_id = u.id ${where.sql}`;
    const n = where.params.length;
    const [rows, count] = await Promise.all([
      sql.query<AccountDbRow>(`select ${ACCOUNT_COLUMNS} ${from} order by u."createdAt" desc limit $${n + 1} offset $${n + 2}`, [...where.params, PAGE_SIZE, data.offset]),
      sql.query<{ n: number | string }>(`select count(*) as n ${from}`, where.params),
    ]);
    return { rows: rows.map(toAccountRow), total: Number(count[0]?.n ?? 0), offset: data.offset };
  });

export const moderateAccount = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { userId?: string; banned?: boolean; plan?: string; clearBio?: boolean }) => ({
    userId: String(input?.userId ?? ""),
    banned: typeof input?.banned === "boolean" ? input.banned : undefined,
    plan: typeof input?.plan === "string" ? input.plan : undefined,
    clearBio: input?.clearBio === true,
  }))
  .handler(async ({ context, data }) => {
    if (!data.userId || data.userId === context.userId) throw new Error("Cannot moderate yourself");
    const sql = await getSql();
    const me = await sql<{ role: string }>`select role from profiles where user_id = ${context.userId}`;
    if (me[0]?.role !== "admin") throw new Error("Forbidden");
    // Accounts that never opened the desk have no profile row yet, so a ban or plan would silently do nothing.
    const target = await sql<{ id: string; name: string }>`select id, name from "user" where id = ${data.userId}`;
    if (!target[0]) throw new Error("No such account");
    await sql`
      insert into profiles (user_id, handle, role) values (${target[0].id}, ${slug(target[0].name, target[0].id)}, 'member')
      on conflict (user_id) do nothing
    `;
    if (data.banned !== undefined) {
      await sql`update profiles set banned = ${data.banned} where user_id = ${data.userId} and role <> 'admin'`;
    }
    if (data.plan && isPlanId(data.plan)) {
      const grant = data.plan === "unlimited";
      await sql`
        update profiles
        set plan = ${data.plan}, learn_grant = ${grant}, requested_plan = '', requested_term = '',
          plan_expires_at = null, plan_source = ''
        where user_id = ${data.userId}
      `;
    }
    if (data.clearBio) {
      await sql`update profiles set bio = '' where user_id = ${data.userId}`;
    }
    return { ok: true as const };
  });

export const readProgress = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const rows = await sql<{ item_id: string; score: number }>`
      select item_id, score from learn_progress where user_id = ${context.userId}
    `;
    return rows;
  });

export const saveProgress = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { itemId?: string; score?: number }) => ({
    itemId: String(input?.itemId ?? "").slice(0, 80),
    score: Math.max(0, Math.min(100, Math.round(Number(input?.score) || 0))),
  }))
  .handler(async ({ context, data }) => {
    if (!data.itemId) return { ok: false as const };
    const sql = await getSql();
    const access = await sql<{ plan: string; learn_grant: boolean; learn_used_ms: number; banned: boolean; role: string }>`
      select case when plan_expires_at is not null and plan_expires_at <= now() then 'free' else plan end as plan, learn_grant, learn_used_ms, banned, role from profiles where user_id = ${context.userId}
    `;
    const row = access[0];
    const plan = row?.role === "admin" ? "unlimited" : asPlan(row?.plan ?? "free", row?.learn_grant === true);
    if (!row || row.banned || !learnOpen(plan, Number(row.learn_used_ms) || 0)) return { ok: false as const };
    if (!tierAllows(plan, data.itemId)) return { ok: false as const };
    if (data.itemId.startsWith("quiz:") && plan !== "unlimited" && plan !== "free") {
      const prior = await sql<{ score: number }>`
        select score from learn_progress where user_id = ${context.userId} and item_id = ${data.itemId}
      `;
      if ((prior[0]?.score ?? 0) >= 2) return { ok: false as const };
    }
    await sql`
      insert into learn_progress (user_id, item_id, score)
      values (${context.userId}, ${data.itemId}, ${data.score})
      on conflict (user_id, item_id) do update set score = excluded.score
    `;
    return { ok: true as const };
  });
