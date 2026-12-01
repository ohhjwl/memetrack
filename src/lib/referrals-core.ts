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
};

export type ReferralStats = {
  code: string;
  invited: number;
  upgraded: number;
  daysEarned: number;
  creditUsd: number;
  signupRewardsLeft: number;
  friends: ReferralFriend[];
};

export function signupNote(status: string) {
  if (status === "capped") return `Signup reward skipped: ${SIGNUP_REWARDS_PER_30D} a month already earned`;
  if (status === "same_device") return "Signup reward skipped: same network as another invite";
  if (status === "banned") return "No reward";
  return "";
}
