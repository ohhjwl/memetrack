import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export const chip = (on: boolean, extra = "") =>
  cn("h-7 rounded-md px-2 text-xs font-semibold tabular-nums", on ? "bg-fg text-bg" : "bg-raise text-muted hover:bg-chip hover:text-fg", extra);

/** A row of tabs. Arrow keys move between them, like every tab strip. */
export function Tabs<T extends string>({ label, tabs, value, onChange, className }: { label: string; tabs: { id: T; label: ReactNode }[]; value: T; onChange: (id: T) => void; className?: string }) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className={cn("no-scrollbar flex shrink-0 overflow-x-auto border-b border-line", className)}
      onKeyDown={(event) => {
        const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
        if (!step) return;
        event.preventDefault();
        const at = (tabs.findIndex((tab) => tab.id === value) + step + tabs.length) % tabs.length;
        onChange(tabs[at].id);
        (event.currentTarget.children[at] as HTMLElement | undefined)?.focus();
      }}
    >
      {tabs.map((tab) => {
        const on = tab.id === value;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(tab.id)}
            className={cn("relative h-9 flex-1 whitespace-nowrap px-2.5 text-xs font-semibold focus-visible:-outline-offset-2", on ? "text-fg" : "text-muted hover:text-fg")}
          >
            {tab.label}
            {on ? <span aria-hidden className="absolute inset-x-2 bottom-0 h-0.5 bg-up" /> : null}
          </button>
        );
      })}
    </div>
  );
}

export function NumberField({ label, value, onChange, unit, placeholder, hint }: { label: string; value: string; onChange: (value: string) => void; unit?: string; placeholder?: string; hint?: string }) {
  return (
    <label className="block min-w-0">
      <span className="text-xs text-muted">{label}</span>
      <span className="mt-1 flex h-9 items-center rounded-lg border border-line bg-raise px-2.5 focus-within:border-faint">
        <input
          value={value}
          inputMode="decimal"
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value.replace(/[^0-9.kmbKMB]/g, "").slice(0, 12))}
          className="w-full min-w-0 bg-transparent text-sm tabular-nums text-fg outline-none placeholder:text-faint focus-visible:shadow-none"
        />
        {unit ? <span className="shrink-0 pl-1 text-xs text-faint">{unit}</span> : null}
      </span>
      {hint ? <span className="mt-0.5 block text-xs text-faint">{hint}</span> : null}
    </label>
  );
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-xs">
      <span className="text-faint">{label}</span>
      <span className="min-w-0 truncate text-right tabular-nums text-fg">{children}</span>
    </div>
  );
}

export function GoButton({ tone, disabled, onClick, children }: { tone: "up" | "down" | "warn"; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn("h-11 w-full rounded-lg text-sm font-bold text-bg hover:brightness-110 disabled:opacity-40", tone === "up" ? "bg-up" : tone === "down" ? "bg-down" : "bg-hot")}
    >
      {children}
    </button>
  );
}
