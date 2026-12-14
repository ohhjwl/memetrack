import { Award, Crown, Flag, Megaphone, Star } from "lucide-react";
import { cn } from "@/lib/utils";
import { inviteBadgeById, type InviteBadgeId } from "@/lib/referrals-core";

const ICONS: Record<InviteBadgeId, typeof Award> = {
  scout: Flag,
  recruiter: Megaphone,
  ambassador: Award,
  captain: Star,
  legend: Crown,
};

const STYLES: Record<InviteBadgeId, string> = {
  scout: "bg-chip text-muted ring-1 ring-inset ring-fg/10",
  recruiter: "bg-hot/15 text-hot ring-1 ring-inset ring-hot/30",
  ambassador: "bg-hot text-bg",
  captain: "bg-hot text-bg shadow-[0_0_12px_rgba(200,241,105,0.55)]",
  legend: "bg-gradient-to-r from-[#ffd36a] to-[#c8f169] text-bg shadow-[0_0_14px_rgba(255,211,106,0.5)]",
};

/**
 * Invite badge: earned by bringing friends who trade. Cosmetic only. `compact`
 * shows just the icon (board rows on narrow panels), with the name as a tooltip.
 */
export function InviteBadgeChip({ id, compact = false, className }: { id: InviteBadgeId | null | undefined; compact?: boolean; className?: string }) {
  const badge = inviteBadgeById(id);
  if (!badge) return null;
  const Icon = ICONS[badge.id];
  const title = `${badge.label}: invited ${badge.at}+ active ${badge.at === 1 ? "trader" : "traders"} to MemeTrack`;
  return (
    <span
      title={title}
      aria-label={title}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full font-semibold leading-none",
        compact ? "size-[1.125rem] justify-center" : "px-1.5 py-[0.1875rem] text-[0.625rem]",
        STYLES[badge.id],
        className,
      )}
    >
      <Icon aria-hidden className={compact ? "size-2.5" : "size-3"} strokeWidth={2.5} />
      {compact ? null : badge.label}
    </span>
  );
}
