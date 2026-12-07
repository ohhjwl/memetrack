/**
 * Referral rules shared by the server and the Settings card. Pure functions
 * only, so they can be unit tested without a database.
 */

/** Plan time the inviter gets when a friend signs up through their link. */
export const SIGNUP_REWARD_DAYS = 3;
/** Signup rewards paid per inviter in any rolling 30 days. Stops farming with throwaway emails. */
export const SIGNUP_REWARDS_PER_30D = 5;
/** A friend's account must be this new to be claimed by an invite link. */
export const CLAIM_WINDOW_DAYS = 7;
/** Share of the friend's first payment the inviter gets back, as plan time. Under 1, so paying for a fake friend never pays off. */
export const UPGRADE_SHARE = 0.5;
export const UPGRADE_MIN_DAYS = 7;
export const UPGRADE_MAX_DAYS = 90;
/** Plan an inviter on the free plan gets their signup days on. */
export const REFERRAL_FREE_PLAN = "desk" as const;

const CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

export function newRefCode(random: () => number = Math.random) {
  let out = "";
  for (let i = 0; i < 8; i += 1) out += CODE_ALPHABET[Math.floor(random() * CODE_ALPHABET.length)];
  return out;
}

export function cleanRefCode(value: unknown) {
  const code = String(value ?? "").trim().toLowerCase();
  return /^[a-z0-9]{6,16}$/.test(code) ? code : "";
}

/**
 * Days the inviter earns from a friend's first payment: half of what the friend
 * paid, priced at the plan the days are added to.
 */
export function upgradeRewardDays(paidUsd: number, monthlyUsd: number) {
  if (!(paidUsd > 0) || !(monthlyUsd > 0)) return 0;
  const days = Math.round(((paidUsd * UPGRADE_SHARE) / monthlyUsd) * 30);
  return Math.min(UPGRADE_MAX_DAYS, Math.max(UPGRADE_MIN_DAYS, days));
}

/** Dollar value of plan days, used when the inviter pays by card and gets a Stripe credit instead. */
export function daysToCreditUsd(days: number, monthlyUsd: number) {
  return Math.round(((days * monthlyUsd) / 30) * 100) / 100;
}

/**
 * Lower-cased email with Gmail-style dots and every "+tag" removed, so
 * me+1@gmail.com and m.e@gmail.com count as the same person as me@gmail.com.
 */
export function emailIdentity(email: string) {
  const [local = "", domain = ""] = email.trim().toLowerCase().split("@");
  const base = local.split("+")[0] ?? "";
  const gmail = domain === "gmail.com" || domain === "googlemail.com";
  return `${gmail ? base.replace(/\./g, "") : base}@${gmail ? "gmail.com" : domain}`;
}

export type ClaimStatus = "claimed" | "invalid" | "self" | "already" | "too_old" | "paid_before" | "banned";

export function claimMessage(status: ClaimStatus, inviter: string) {
  switch (status) {
    case "claimed":
      return `You joined through ${inviter}'s invite.`;
    case "self":
      return "You can't use your own invite link.";
    case "already":
      return "This account already joined through an invite.";
    case "too_old":
      return `Invite links only work for accounts made in the last ${CLAIM_WINDOW_DAYS} days.`;
    case "paid_before":
      return "Invite links only work before your first plan payment.";
    case "banned":
      return "This invite link no longer works.";
    default:
      return "That invite link isn't valid.";
  }
}

export type ReferralFriend = {
  name: string;
  joinedAt: string;
  upgraded: boolean;
  /** Days earned from this friend so far (signup + upgrade). */
  days: number;
  creditUsd: number;
  note: string;
  /** Made ACTIVE_FRIEND_TRADES or more paper trades. */
  active: boolean;
};

export type ReferralStats = {
  code: string;
  invited: number;
  upgraded: number;
  daysEarned: number;
  creditUsd: number;
  signupRewardsLeft: number;
  friends: ReferralFriend[];
  /** Unique visits to the invite link (one per visitor per day). */
  visits: number;
  /** Visits in the last 30 days. */
  visits30d: number;
  /** Friends with ACTIVE_FRIEND_TRADES or more paper trades. */
  active: number;
};

export function signupNote(status: string) {
  if (status === "capped") return `Signup reward skipped: ${SIGNUP_REWARDS_PER_30D} a month already earned`;
  if (status === "same_device") return "Signup reward skipped: same network as another invite";
  if (status === "banned") return "No reward";
  return "";
}

/* ------------------------------------------------------------------------ */
/* Invite badges, perks and the top inviters board. Nothing here is money:   */
/* the swap fee is never shared and badges carry no plan time.              */
/* ------------------------------------------------------------------------ */

/**
 * A friend counts as "active" once they have made this many paper trades on
 * the server ledger. Badges and the inviters board only count active friends,
 * so a pile of empty sign-ups earns nothing.
 */
export const ACTIVE_FRIEND_TRADES = 3;

export type InviteBadgeId = "scout" | "recruiter" | "ambassador" | "captain" | "legend";

export type InviteBadge = {
  id: InviteBadgeId;
  label: string;
  /** Active friends needed. */
  at: number;
  /** What this tier unlocks. Cosmetic only. */
  perk: string;
};

export const INVITE_BADGES: readonly InviteBadge[] = [
  { id: "scout", label: "Scout", at: 1, perk: "Scout badge by your name on the Traders board and your profile, and a spot on the Top inviters board" },
  { id: "recruiter", label: "Recruiter", at: 3, perk: "Recruiter badge" },
  { id: "ambassador", label: "Ambassador", at: 10, perk: "Ambassador badge, and your name in lime on every board" },
  { id: "captain", label: "Captain", at: 25, perk: "Captain badge with a glow on your public profile" },
  { id: "legend", label: "Legend", at: 50, perk: "Legend badge, the top tier" },
] as const;

/** Active friends needed to show on the Top inviters board. */
export const INVITER_BOARD_MIN = INVITE_BADGES[0].at;

export function isInviteBadgeId(value: unknown): value is InviteBadgeId {
  return INVITE_BADGES.some((badge) => badge.id === value);
}

export function inviteBadgeById(id: InviteBadgeId | null | undefined) {
  return INVITE_BADGES.find((badge) => badge.id === id) ?? null;
}

/** The highest badge earned with `active` friends, or null below the first tier. */
export function badgeFor(active: number): InviteBadge | null {
  let best: InviteBadge | null = null;
  for (const badge of INVITE_BADGES) if (active >= badge.at) best = badge;
  return best;
}

/** True when the badge tier shows the trader's name in lime on boards. */
export function limeName(id: InviteBadgeId | null | undefined) {
  const badge = inviteBadgeById(id);
  return Boolean(badge && badge.at >= 10);
}

/** Progress toward the next badge: 0..1, and how many more active friends it takes. */
export function badgeProgress(active: number) {
  const count = Math.max(0, Math.floor(active));
  const current = badgeFor(count);
  const next = INVITE_BADGES.find((badge) => badge.at > count) ?? null;
  if (!next) return { current, next: null, need: 0, pct: 1 };
  const from = current?.at ?? 0;
  return { current, next, need: next.at - count, pct: Math.min(1, Math.max(0, (count - from) / (next.at - from))) };
}

export type InviterWindow = "30d" | "all";

export type InviterInput = {
  userId: string;
  /** Public id (same as the Traders board). */
  id: string;
  name: string;
  hidden: boolean;
  /** Active friends that joined inside the window. */
  active: number;
  /** All friends that joined inside the window. */
  joined: number;
  /** Time of the latest active friend, ms; earlier wins a tie. */
  lastAt: number;
  /** Active friends of all time, for the badge. */
  activeAll: number;
};

export type InviterRow = {
  rank: number;
  id: string;
  name: string;
  active: number;
  joined: number;
  badge: InviteBadgeId | null;
  me: boolean;
};

export type InviterBoard = {
  window: InviterWindow;
  rows: InviterRow[];
  mine: { rank: number | null; active: number; joined: number; hidden: boolean; badge: InviteBadgeId | null } | null;
  updatedAt: number;
};

/**
 * Ranks inviters by active friends (then total friends, then whoever got
 * there first). Hidden traders are left out of the rows but still get their
 * own standing in `mine`. Below INVITER_BOARD_MIN active friends nobody is ranked.
 */
export function rankInviters(people: InviterInput[], window: InviterWindow, viewerId: string, limit = 50, now = Date.now()): InviterBoard {
  const sorted = [...people].sort((a, b) => b.active - a.active || b.joined - a.joined || a.lastAt - b.lastAt || a.id.localeCompare(b.id));
  const ranked = sorted.filter((p) => !p.hidden && p.active >= INVITER_BOARD_MIN);
  const rows = ranked.slice(0, limit).map((p, i) => ({
    rank: i + 1,
    id: p.id,
    name: p.name,
    active: p.active,
    joined: p.joined,
    badge: badgeFor(p.activeAll)?.id ?? null,
    me: p.userId === viewerId,
  }));
  const own = people.find((p) => p.userId === viewerId);
  const at = own ? ranked.findIndex((p) => p.userId === viewerId) : -1;
  return {
    window,
    rows,
    mine: own
      ? { rank: at >= 0 ? at + 1 : null, active: own.active, joined: own.joined, hidden: own.hidden, badge: badgeFor(own.activeAll)?.id ?? null }
      : null,
    updatedAt: now,
  };
}

/** Share of link visits that became accounts, as a whole percent; null with no visits. */
export function joinRate(visits: number, joined: number) {
  if (!(visits > 0)) return null;
  return Math.min(100, Math.round((joined / visits) * 100));
}
