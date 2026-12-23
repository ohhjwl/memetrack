import { useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Small accessible building blocks shared by Settings and the desk.
 * - Switch: a real role="switch" with aria-checked, labelled by the row title.
 * - Segmented: a radio group with arrow-key navigation (one Tab stop for the group).
 * - SettingRow: title + note + control, wired up so screen readers read all three together.
 */

export function Switch({
  on,
  onChange,
  disabled,
  labelledBy,
  describedBy,
  label,
}: {
  on: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  labelledBy?: string;
  describedBy?: string;
  label?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      aria-label={labelledBy ? undefined : label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={cn(
        "tap relative h-7 w-12 shrink-0 rounded-full border transition-colors disabled:opacity-50",
        on ? "border-up bg-up" : "border-line bg-chip",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "absolute top-1/2 size-5 -translate-y-1/2 rounded-full shadow transition-[left]",
          on ? "left-[calc(100%-1.375rem)] bg-bg" : "left-0.5 bg-fg",
        )}
      />
      <span className="sr-only">{on ? "On" : "Off"}</span>
    </button>
  );
}

export function SettingRow({
  title,
  note,
  children,
  control,
  className,
}: {
  title: string;
  note?: ReactNode;
  /** Content below the title, such as a Segmented control. */
  children?: ReactNode;
  /** A control on the right, such as a Switch. Receives the ids to label itself. */
  control?: (ids: { labelledBy: string; describedBy?: string }) => ReactNode;
  className?: string;
}) {
  const id = useId();
  const titleId = `${id}-title`;
  const noteId = note ? `${id}-note` : undefined;
  return (
    <div data-find={title} className={cn("rounded-xl border border-line/60 bg-raise px-3.5 py-3", className)}>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p id={titleId} className="text-sm font-semibold">
            {title}
          </p>
          {note ? (
            <p id={noteId} className="mt-0.5 text-xs leading-relaxed text-muted">
              {note}
            </p>
          ) : null}
        </div>
        {control ? control({ labelledBy: titleId, describedBy: noteId }) : null}
      </div>
      {children ? <div className="mt-2.5">{children}</div> : null}
    </div>
  );
}

export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  label,
  columns,
}: {
  options: { id: T; label: string; hint?: string }[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  columns?: number;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const current = Math.max(
    0,
    options.findIndex((option) => option.id === value),
  );

  function onKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next = -1;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (index + 1) % options.length;
    if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (index - 1 + options.length) % options.length;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = options.length - 1;
    if (next < 0) return;
    event.preventDefault();
    onChange(options[next].id);
    refs.current[next]?.focus();
  }

  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="grid gap-2"
      style={{ gridTemplateColumns: `repeat(${columns ?? options.length}, minmax(0, 1fr))` }}
    >
      {options.map((option, index) => {
        const selected = option.id === value;
        return (
          <button
            key={String(option.id)}
            ref={(node) => {
              refs.current[index] = node;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={index === current ? 0 : -1}
            title={option.hint}
            onClick={() => onChange(option.id)}
            onKeyDown={(event) => onKey(event, index)}
            className={cn(
              "min-h-10 rounded-xl px-2 text-xs font-semibold tabular-nums",
              selected ? "bg-fg text-bg shadow-sm" : "border border-line bg-panel text-muted hover:text-fg",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * The main action of a list row that also holds other buttons (star, copy, follow). Buttons can't
 * sit inside buttons, so this one is stretched over the row instead: put it first inside a
 * `relative` row, and give the row's other controls `relative z-10` so they stay on top.
 */
export function RowButton({
  label,
  onClick,
  onIntent,
  className,
}: {
  label: string;
  onClick: () => void;
  /** Called once the pointer rests on the button, or a finger lands on it: a good time to preload. */
  onIntent?: () => void;
  className?: string;
}) {
  const timer = useRef(0);
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      onPointerEnter={(event) => {
        if (onIntent && event.pointerType === "mouse") timer.current = window.setTimeout(onIntent, 150);
      }}
      onPointerLeave={() => window.clearTimeout(timer.current)}
      onPointerDown={onIntent}
      className={cn("absolute inset-0 z-0 cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-hot", className)}
    />
  );
}
