import { useEffect, useRef, type ReactNode } from "react";
import { Activity, BookOpen, Briefcase, ShieldCheck, Copy, GitCompareArrows, LayoutDashboard, TrendingUp, Medal, Megaphone, Plus, Wallet, type LucideIcon } from "lucide-react";
import type { DeskTabId } from "@/lib/desk-prefs-core";
import { cn } from "@/lib/utils";

/** The desk's tabs plus the admin desk, which only admins get. */
export type ViewTab = { id: DeskTabId | "admin"; label: string; blurb: string };

const ICONS: Record<ViewTab["id"], LucideIcon> = {
  admin: ShieldCheck,
  discover: LayoutDashboard,
  market: TrendingUp,
  callouts: Megaphone,
  paper: Briefcase,
  wallets: Wallet,
  chain: Activity,
  copy: Copy,
  contest: Medal,
  learn: BookOpen,
  create: Plus,
  compare: GitCompareArrows,
};

/** Every section of the site in one strip under the header. Phones scroll it sideways. */
export function ViewTabs({
  tabs,
  active,
  onPick,
  badges,
  aside,
}: {
  tabs: ViewTab[];
  active: string;
  onPick: (id: ViewTab["id"]) => void;
  /** Things waiting on a tab, such as copy trades to approve. */
  badges?: Partial<Record<ViewTab["id"], number>>;
  aside?: ReactNode;
}) {
  const strip = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const box = strip.current;
    const node = box?.querySelector<HTMLElement>("[aria-current]");
    if (box && node) box.scrollLeft = node.offsetLeft - (box.clientWidth - node.offsetWidth) / 2;
    // The tab count changes once the account loads, which moves the open tab along.
  }, [active, tabs.length]);

  return (
    <nav aria-label="Sections" className="flex shrink-0 items-center gap-4 border-b border-line bg-bg">
        <ul ref={strip} className="no-scrollbar relative flex min-w-0 flex-1 overflow-x-auto px-2 sm:px-3">
          {tabs.map((tab) => {
            const on = tab.id === active;
            const Icon = ICONS[tab.id];
            const waiting = badges?.[tab.id] ?? 0;
            return (
              <li key={tab.id} className="shrink-0">
                <button
                  type="button"
                  aria-current={on ? "page" : undefined}
                  title={tab.blurb}
                  onClick={() => onPick(tab.id)}
                  className={cn(
                    "relative flex h-10 items-center gap-1.5 px-3 text-[0.8125rem] font-medium focus-visible:-outline-offset-2",
                    on ? "font-semibold text-fg" : "text-muted hover:text-fg",
                  )}
                >
                  <Icon aria-hidden className={cn("size-4", on ? "text-hot" : "text-faint")} />
                  {tab.label}
                  {waiting ? (
                    <span className="rounded-full bg-hot px-1.5 text-[0.6875rem] font-bold tabular-nums text-bg">
                      {waiting}
                      <span className="sr-only"> waiting</span>
                    </span>
                  ) : null}
                  <span aria-hidden className={cn("absolute inset-x-3 bottom-0 h-0.5 rounded-full", on ? "bg-hot" : "bg-transparent")} />
                </button>
              </li>
            );
          })}
        </ul>
      {aside}
    </nav>
  );
}
