import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Check, Copy, Share2 } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { InviteBadgeChip } from "@/components/invite-badge";
import { getInviterBoard, getReferrals, type InviterBoard, type ReferralStats } from "@/lib/referrals";
import {
  ACTIVE_FRIEND_TRADES,
  INVITE_BADGES,
  SIGNUP_REWARDS_PER_30D,
  SIGNUP_REWARD_DAYS,
  UPGRADE_SHARE,
  badgeProgress,
  joinRate,
} from "@/lib/referrals-core";
import { cn } from "@/lib/utils";

function inviteUrl(code: string) {
  const origin = typeof window === "undefined" ? "https://www.memetrack.lol" : window.location.origin;
  return `${origin}/r/${code}`;
}

function day(iso: string) {
  return iso ? new Date(iso).toLocaleDateString([], { month: "short", day: "numeric" }) : "";
}

/** Settings card: the caller's invite link, what invites earn, and stats. */
export function ReferralCard() {
  const load = useServerFn(getReferrals);
  const loadTop = useServerFn(getInviterBoard);
  const [stats, setStats] = useState<ReferralStats | null>(null);
  const [top, setTop] = useState<InviterBoard | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    void loadTop({ data: "30d" })
      .then(setTop)
      .catch(() => setTop(null));
  }, [loadTop]);

  useEffect(() => {
    void load()
      .then((next) => {
        setStats(next);
        setFailed(false);
      })
      .catch(() => setFailed(true));
  }, [load]);

  const title = <h2 className="font-display text-[1.625rem] font-bold leading-tight tracking-[-0.03em]">Invite friends</h2>;

  if (!stats) {
    return (
      <section className="rounded-2xl border border-line bg-panel p-5">
        {title}
        <p className="mt-1 text-sm text-muted">{failed ? "Couldn't load your invite link. Reopen Settings to try again." : "Loading…"}</p>
      </section>
    );
  }

  const url = inviteUrl(stats.code);
  const rate = joinRate(stats.visits, stats.invited);
  const share = typeof navigator !== "undefined" && typeof navigator.share === "function";

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      toast("Invite link copied");
    } catch {
      toast("Couldn't copy. Press and hold the link to copy it.");
    }
  }

  return (
    <section className="rounded-2xl border border-line bg-panel p-5">
      {title}
      <p className="mt-1 text-sm text-muted">
        Get {SIGNUP_REWARD_DAYS} free plan days when a friend joins with your link, and {Math.round(UPGRADE_SHARE * 100)}% of their
        first payment back as plan days when they upgrade. Friends who start trading also earn you badges and a spot on the Top
        inviters board.
      </p>

      <div className="mt-4 flex items-center gap-2 rounded-xl border border-line/60 bg-raise py-1.5 pl-3.5 pr-1.5">
        <span className="min-w-0 flex-1 truncate text-sm font-medium tabular-nums" title={url}>
          {url.replace(/^https?:\/\//, "")}
        </span>
        {share ? (
          <button
            type="button"
            aria-label="Share invite link"
            onClick={() => void navigator.share({ title: "MemeTrack", text: "Track memecoins with me on MemeTrack", url }).catch(() => undefined)}
            className="grid size-8 shrink-0 place-items-center rounded-full text-muted hover:bg-panel hover:text-fg"
          >
            <Share2 className="size-4" />
          </button>
        ) : null}
        <button type="button" onClick={() => void copy()} className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-fg px-3.5 text-xs font-semibold text-bg">
          <Copy className="size-3.5" />
          Copy
        </button>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Link visits" value={String(stats.visits)} hint={stats.visits30d ? `${stats.visits30d} in 30 days` : undefined} />
        <Stat label="Joined" value={String(stats.invited)} hint={rate === null ? undefined : `${rate}% of visits`} />
        <Stat label="Active" value={String(stats.active)} hint={`${ACTIVE_FRIEND_TRADES}+ paper trades`} />
        <Stat label="Upgraded" value={String(stats.upgraded)} hint={stats.daysEarned ? `${stats.daysEarned} plan days earned` : undefined} />
      </dl>

      <BadgeProgress active={stats.active} />
      {stats.creditUsd > 0 ? (
        <p className="mt-2 text-xs text-faint">
          ${stats.creditUsd.toFixed(2)} of that came off your card bill instead, since your card plan renews on its own.
        </p>
      ) : null}

      {stats.friends.length ? (
        <ul className="mt-3 divide-y divide-line/60 rounded-xl border border-line/60">
          {stats.friends.map((friend, i) => (
            <li key={`${friend.name}-${i}`} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate text-sm font-medium">{friend.name}</span>
                  {friend.active ? <span className="shrink-0 rounded-full bg-hot/15 px-1.5 py-px text-[0.625rem] font-semibold text-hot">Active</span> : null}
                </p>
                <p className="text-xs leading-snug text-faint">
                  Joined {day(friend.joinedAt)}
                  {friend.upgraded ? " · upgraded" : ""}
                  {friend.note ? ` · ${friend.note}` : ""}
                </p>
              </div>
              <span className={friend.days ? "shrink-0 text-sm font-semibold text-up" : "shrink-0 text-sm text-faint"}>
                {friend.days ? `+${friend.days}d` : "—"}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-xs text-faint">No one has joined with your link yet.</p>
      )}

      <TopInviters board={top} />

      <p className="mt-3 text-xs leading-relaxed text-faint">
        Badges and the Top inviters board count friends who made {ACTIVE_FRIEND_TRADES}+ paper trades. They&apos;re for show: they
        don&apos;t change fees or plan time, and they follow your Trader leaderboard privacy switch. Days go on your current plan, or on Desk if you're on the free plan. Card plans get the same value as a credit on the next bill.
        Signup rewards are capped at {SIGNUP_REWARDS_PER_30D} a month ({stats.signupRewardsLeft === 0 ? "reached for now" : `${stats.signupRewardsLeft} left`}).
        Your own accounts and refunded payments don't count.
      </p>
    </section>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-line/60 bg-raise px-3 py-2.5">
      <dt className="text-xs text-faint">{label}</dt>
      <dd className="mt-0.5 text-lg font-semibold tabular-nums">{value}</dd>
      {hint ? <dd className="truncate text-[0.6875rem] text-faint">{hint}</dd> : null}
    </div>
  );
}

/** Current badge, a bar to the next one, and the full ladder with each tier's perk. */
function BadgeProgress({ active }: { active: number }) {
  const progress = badgeProgress(active);
  return (
    <div className="mt-4 rounded-xl border border-line/60 p-3.5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold">Invite badges</p>
          <p className="text-xs text-faint">
            {progress.next
              ? `${progress.need} more active ${progress.need === 1 ? "friend" : "friends"} to ${progress.next.label}`
              : "Top tier reached. Thanks for spreading the word."}
          </p>
        </div>
        {progress.current ? <InviteBadgeChip id={progress.current.id} /> : <span className="text-xs text-faint">No badge yet</span>}
      </div>
      <div
        className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-chip"
        role="progressbar"
        aria-label="Progress to the next badge"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress.pct * 100)}
      >
        <div className="h-full rounded-full bg-hot transition-[width]" style={{ width: `${Math.round(progress.pct * 100)}%` }} />
      </div>
      <ol className="mt-3 space-y-1.5">
        {INVITE_BADGES.map((badge) => {
          const got = active >= badge.at;
          return (
            <li key={badge.id} className="flex items-start gap-2.5 text-xs">
              <span className={cn("mt-px grid size-4 shrink-0 place-items-center rounded-full", got ? "bg-hot text-bg" : "bg-chip text-faint")}>
                {got ? <Check className="size-3" strokeWidth={3} /> : null}
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn("font-semibold", got ? "text-fg" : "text-muted")}>
                  {badge.label} · {badge.at}
                </span>
                <span className="text-faint"> — {badge.perk}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Top 5 inviters this month, plus where the caller stands. Full list is the Traders board "Inviters" tab. */
function TopInviters({ board }: { board: InviterBoard | null }) {
  if (!board) return null;
  const rows = board.rows.slice(0, 5);
  const mine = board.mine;
  return (
    <div className="mt-4 rounded-xl border border-line/60">
      <div className="flex items-baseline justify-between gap-3 border-b border-line/60 px-3.5 py-2.5">
        <p className="text-sm font-semibold">Top inviters, 30 days</p>
        <p className="text-xs text-faint">
          {mine?.hidden ? "You're hidden" : mine?.rank ? `You're #${mine.rank}` : "You're not ranked yet"}
        </p>
      </div>
      {rows.length ? (
        <ol>
          {rows.map((row) => (
            <li key={row.id} className={cn("flex items-center gap-2.5 px-3.5 py-2", row.me && "bg-raise/60")}>
              <span className="w-4 shrink-0 text-center text-xs tabular-nums text-faint">{row.rank}</span>
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{row.name}</span>
              <InviteBadgeChip id={row.badge} compact />
              <span className="shrink-0 text-xs tabular-nums text-muted">{row.active} active</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="px-3.5 py-3 text-xs text-faint">No one has an active invite this month yet. Be the first.</p>
      )}
      <p className="border-t border-line/60 px-3.5 py-2 text-[0.6875rem] text-faint">Full list: Traders board, Inviters tab.</p>
    </div>
  );
}
