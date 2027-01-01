import type { DeskMode } from "@/lib/desk-mode-core";
import { cn } from "@/lib/utils";

const MODES: { id: DeskMode; label: string; hint: string }[] = [
  { id: "lite", label: "Lite", hint: "The simple desk" },
  { id: "pro", label: "Pro", hint: "The full trading terminal. Free." },
];

/** Lite Mode | Pro Mode. `short` drops the word "Mode" at every width. */
export function ModeToggle({ mode, onMode, short, className }: { mode: DeskMode; onMode: (mode: DeskMode) => void; short?: boolean; className?: string }) {
  return (
    <div role="group" aria-label="Desk mode" className={cn("flex h-8 shrink-0 items-center rounded-full border border-line bg-raise p-0.5", className)}>
      {MODES.map((item) => {
        const on = mode === item.id;
        return (
          <button
            key={item.id}
            type="button"
            aria-pressed={on}
            aria-label={`${item.label} Mode`}
            title={item.hint}
            onClick={() => onMode(item.id)}
            className={cn("h-full whitespace-nowrap rounded-full px-2.5 text-xs font-semibold", on ? (item.id === "pro" ? "bg-up text-bg" : "bg-fg text-bg") : "text-muted hover:text-fg")}
          >
            {item.label}
            {short ? null : <span className="hidden xl:inline"> Mode</span>}
          </button>
        );
      })}
    </div>
  );
}
