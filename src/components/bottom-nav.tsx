import type { ComponentType } from "react";
import { Briefcase, Flame, LineChart, Radio, Trophy, Zap } from "lucide-react";
import { cn } from "@/lib/utils";

export type BottomTab = "hot" | "tokens" | "buy" | "feed" | "traders" | "portfolio";

const TABS: { id: BottomTab; label: string; icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }> }[] = [
  { id: "hot", label: "Hot", icon: Flame },
  { id: "tokens", label: "Coins", icon: LineChart },
  { id: "buy", label: "Buy", icon: Zap },
  { id: "feed", label: "Tape", icon: Radio },
  { id: "traders", label: "Traders", icon: Trophy },
  { id: "portfolio", label: "Portfolio", icon: Briefcase },
];

/** Phone tab bar. Sits under the desk and above the home indicator; hidden from lg up (where every pane shows at once). */
export function BottomNav({
  active,
  onPick,
  badge,
}: {
  active: BottomTab | null;
  onPick: (tab: BottomTab) => void;
  badge?: Partial<Record<BottomTab, string>>;
}) {
  return (
    <nav aria-label="Desk sections" className="bottom-nav relative z-30 shrink-0 border-t border-line bg-bg lg:hidden">
      <ul className="grid h-14 grid-cols-6">
        {TABS.map(({ id, label, icon: Icon }) => {
          const on = active === id;
          if (id === "buy") {
            // Quick buy opens a screen over the desk rather than switching panes.
            return (
              <li key={id} className="grid min-w-0 place-items-center">
                <button
                  type="button"
                  onClick={() => onPick(id)}
                  aria-label="Quick buy"
                  className="flex h-11 w-[3.25rem] flex-col items-center justify-center gap-0.5 rounded-2xl bg-hot text-[0.6875rem] font-bold text-bg shadow-sm active:scale-95"
                >
                  <Icon className="size-[18px]" aria-hidden />
                  <span className="leading-none">{label}</span>
                </button>
              </li>
            );
          }
          return (
            <li key={id} className="min-w-0">
              <button
                type="button"
                aria-current={on ? "page" : undefined}
                data-tour-target={id === "portfolio" ? "portfolio" : undefined}
                onClick={() => onPick(id)}
                className={cn(
                  "relative flex h-full w-full flex-col items-center justify-center gap-1 text-[0.6875rem] font-medium",
                  on ? "text-fg" : "text-faint hover:text-muted",
                )}
              >
                <span className={cn("grid h-7 w-12 place-items-center rounded-full", on ? "bg-hot/15" : "")}>
                  <Icon className={cn("size-[18px]", on ? "text-hot" : "")} aria-hidden />
                </span>
                <span className="max-w-full truncate px-1 leading-none">{label}</span>
                {badge?.[id] ? (
                  <span className="absolute top-1 left-1/2 ml-2.5 rounded-full bg-chip px-1.5 text-[9px] font-semibold leading-4 tabular-nums text-fg">
                    {badge[id]}
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
