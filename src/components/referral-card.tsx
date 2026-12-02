import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Copy, Share2 } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { getReferrals, type ReferralStats } from "@/lib/referrals";
import { SIGNUP_REWARDS_PER_30D, SIGNUP_REWARD_DAYS, UPGRADE_SHARE } from "@/lib/referrals-core";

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
  const [stats, setStats] = useState<ReferralStats | null>(null);
  const [failed, setFailed] = useState(false);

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
        first payment back as plan days when they upgrade.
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

      <dl className="mt-3 grid grid-cols-3 gap-2">
        <Stat label="Joined" value={String(stats.invited)} />
        <Stat label="Upgraded" value={String(stats.upgraded)} />
        <Stat label="Days earned" value={String(stats.daysEarned)} />
      </dl>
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
                <p className="truncate text-sm font-medium">{friend.name}</p>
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

      <p className="mt-3 text-xs leading-relaxed text-faint">
        Days go on your current plan, or on Desk if you're on the free plan. Card plans get the same value as a credit on the next bill.
        Signup rewards are capped at {SIGNUP_REWARDS_PER_30D} a month ({stats.signupRewardsLeft === 0 ? "reached for now" : `${stats.signupRewardsLeft} left`}).
        Your own accounts and refunded payments don't count.
      </p>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-line/60 bg-raise px-3 py-2.5">
      <dt className="text-xs text-faint">{label}</dt>
      <dd className="mt-0.5 text-lg font-semibold tabular-nums">{value}</dd>
    </div>
  );
}
