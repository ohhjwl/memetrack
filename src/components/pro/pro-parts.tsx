import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export const chip = (on: boolean, extra = "") =>
  cn("h-7 rounded px-2 text-xs font-medium tabular-nums", on ? "bg-chip text-fg shadow-[inset_0_0_0_1px_var(--color-edge)]" : "text-muted hover:bg-raise hover:text-fg", extra);

/** A row of tabs. Arrow keys move between them, like every tab strip. */
export function Tabs<T extends string>({ label, tabs, value, onChange, className, fit }: { label: string; tabs: { id: T; label: ReactNode }[]; value: T; onChange: (id: T) => void; className?: string; /** Tabs as wide as their names from the left, not stretched. */ fit?: boolean }) {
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
            className={cn("relative h-9 whitespace-nowrap", fit ? "px-3" : "flex-1 px-2.5", " text-xs font-medium focus-visible:-outline-offset-2", on ? "text-fg" : "text-muted hover:text-fg")}
          >
            {tab.label}
            {on ? <span aria-hidden className="absolute inset-x-0 -bottom-px h-0.5 bg-fg" /> : null}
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
      <span className="mt-1 flex h-9 items-center rounded border border-line bg-raise px-2.5 focus-within:border-faint">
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
      className={cn("h-10 w-full rounded text-sm font-semibold text-bg hover:brightness-110 disabled:opacity-40", tone === "up" ? "bg-up" : tone === "down" ? "bg-down" : "bg-hot")}
    >
      {children}
    </button>
  );
}

/**
 * A button that opens a small menu. It's placed against the window, so a short chart cell can't cut
 * it off. Escape or a click elsewhere closes it, arrow keys move through it.
 */
export function Menu({ label, button, align = "left", className, children }: { label: string; button: ReactNode; align?: "left" | "right"; className?: string; children: ReactNode | ((close: () => void) => ReactNode) }) {
  const [at, setAt] = useState<{ top: number; left: number; height: number } | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const open = at !== null;
  const close = () => {
    setAt(null);
    trigger.current?.focus();
  };
  useEffect(() => {
    if (!open) return;
    (list.current?.querySelector<HTMLElement>('[aria-checked="true"]') ?? list.current?.querySelector<HTMLElement>("button"))?.focus();
    const away = (event: PointerEvent) => {
      const node = event.target as Node;
      if (!list.current?.contains(node) && !trigger.current?.contains(node)) setAt(null);
    };
    const gone = () => setAt(null);
    document.addEventListener("pointerdown", away);
    window.addEventListener("resize", gone);
    return () => {
      document.removeEventListener("pointerdown", away);
      window.removeEventListener("resize", gone);
    };
  }, [open]);
  const width = 256;
  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={() => {
          if (open) return setAt(null);
          const box = trigger.current!.getBoundingClientRect();
          const left = align === "right" ? box.right - width : box.left;
          const top = Math.min(box.bottom + 4, window.innerHeight - 260);
          setAt({ top, left: Math.max(8, Math.min(left, window.innerWidth - width - 8)), height: window.innerHeight - top - 12 });
        }}
        className={cn("flex h-7 shrink-0 items-center gap-1.5 rounded px-2 text-xs font-medium", open ? "bg-chip text-fg" : "text-muted hover:bg-raise hover:text-fg", className)}
      >
        {button}
      </button>
      {at ? (
        <div
          ref={list}
          role="menu"
          aria-label={label}
          style={{ top: at.top, left: at.left, width, maxHeight: at.height }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              return close();
            }
            const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
            if (!step) return;
            event.preventDefault();
            const items = [...event.currentTarget.querySelectorAll<HTMLElement>("button")];
            items[(items.indexOf(document.activeElement as HTMLElement) + step + items.length) % items.length]?.focus();
          }}
          className="fixed z-50 overflow-y-auto rounded-md border border-(--color-edge) bg-panel p-1 shadow-[0_12px_32px_rgba(0,0,0,0.5)]"
        >
          {typeof children === "function" ? children(close) : children}
        </div>
      ) : null}
    </>
  );
}

export function MenuTitle({ children }: { children: ReactNode }) {
  return <p className="px-2 pb-1 pt-2 text-[0.6875rem] text-faint">{children}</p>;
}

export function MenuItem({ on, many, icon, label, note, onClick }: { on: boolean; /** Several can be on at once. */ many?: boolean; icon?: ReactNode; label: string; note?: string; onClick: () => void }) {
  return (
    <button type="button" role={many ? "menuitemcheckbox" : "menuitemradio"} aria-checked={on} onClick={onClick} className={cn("flex w-full items-center gap-2.5 rounded px-2 py-1.5 text-left hover:bg-raise focus-visible:bg-raise focus-visible:-outline-offset-2", on ? "text-fg" : "text-muted")}>
      {icon}
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-medium text-fg">{label}</span>
        {note ? <span className="block text-[0.6875rem] leading-snug text-faint">{note}</span> : null}
      </span>
      {on ? <Check aria-hidden className="size-3.5 shrink-0" /> : null}
    </button>
  );
}
