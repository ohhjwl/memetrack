import type { ProDesk } from "@/lib/desk-mode-core";
import { cn } from "@/lib/utils";

/** Spot | Perps, the strip across the top of Pro Mode. */
export function DeskSwitch({ desk, onDesk }: { desk: ProDesk; onDesk: (desk: ProDesk) => void }) {
  return (
    <div role="group" aria-label="Pro desk" className="flex h-9 shrink-0 items-center gap-1 border-b border-line bg-panel px-2">
      {(["spot", "perps"] as const).map((id) => (
        <button key={id} type="button" aria-pressed={desk === id} onClick={() => onDesk(id)} className={cn("h-7 rounded-md px-3 text-xs font-semibold", desk === id ? "bg-chip text-fg" : "text-muted hover:text-fg")}>
          {id === "spot" ? "Spot" : "Perps"}
        </button>
      ))}
      {desk === "perps" ? <span className="ml-1 truncate text-xs text-faint">Long or short with leverage, on paper</span> : null}
    </div>
  );
}
