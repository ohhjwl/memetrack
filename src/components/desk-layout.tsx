import { Fragment, useEffect, useId, useRef, useState, type KeyboardEvent, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import {
  Activity,
  ArrowUpDown,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  Flame,
  Grid3x3,
  LayoutDashboard,
  LineChart,
  Megaphone,
  PanelTop,
  Radio,
  RotateCcw,
  Star,
  Trophy,
  Users,
  Layers,
  X,
  type LucideIcon,
} from "lucide-react";
import { Switch } from "@/components/controls";
import { useModal } from "@/lib/a11y";
import {
  COLUMNS,
  DEFAULT_WIDTHS,
  MY_LAYOUTS_KEY,
  MY_LAYOUTS_MAX,
  addMyLayout,
  parseMyLayouts,
  sameLayout,
  DESK_PANELS,
  LAYOUT_PRESETS,
  WIDTH_MAX,
  WIDTH_MIN,
  columnOf,
  fluidColumn,
  isShown,
  matchPreset,
  movePanel,
  normalizeLayout,
  nudgePanel,
  phonePanels,
  resizePair,
  setShown,
  setWidth,
  visibleIn,
  type ColumnId,
  type DeskLayout,
  type MobilePane,
  type MyLayout,
  type PanelDef,
} from "@/lib/desk-layout-core";
import type { DeskLayoutApi } from "@/lib/use-desk-layout";
import { cn } from "@/lib/utils";

/** Icons for the rail and the editor. A panel without one gets a plain panel icon. */
export const PANEL_ICONS: Record<string, LucideIcon> = {
  hot: Flame,
  traders: Trophy,
  tokens: LineChart,
  positions: Star,
  tape: Radio,
  callouts: Megaphone,
  platforms: Users,
  calendar: CalendarDays,
  chain: Activity,
  heatmap: Grid3x3,
  movers: ArrowUpDown,
  narratives: Layers,
};

function iconOf(id: string): LucideIcon {
  return PANEL_ICONS[id] ?? PanelTop;
}

const PANEL_BY_ID = new Map(DESK_PANELS.map((panel) => [panel.id, panel]));

function panelOf(id: string): PanelDef | undefined {
  return PANEL_BY_ID.get(id);
}

function sideWidth(px: number) {
  // Never let the side columns crowd the middle on a small laptop.
  // They grow with Settings > Display > Text size, but leave the middle its room.
  return `min(${px / 16}rem, max(${px}px, 25vw), 34vw)`;
}

function lockCursor(cursor: string | null) {
  document.body.style.cursor = cursor ?? "";
  document.body.style.userSelect = cursor ? "none" : "";
}

/* ---------- The desk grid ---------- */

/**
 * Lays the desk panels out in up to three columns with drag handles between
 * columns and between stacked panels. Phones (below lg) ignore the columns and
 * show the panels of the current bottom tab, so the same DOM serves both and
 * panels never mount twice.
 */
export function DeskGrid({
  layout,
  onLayout,
  pane,
  render,
}: {
  layout: DeskLayout;
  onLayout: (next: DeskLayout) => void;
  pane: MobilePane;
  render: (id: string) => ReactNode;
}) {
  const [draft, setDraft] = useState<DeskLayout | null>(null);
  const shown = draft ?? layout;
  const fluid = fluidColumn(shown);
  const columns = COLUMNS.map((column) => column.id);
  const visibleColumns = columns.filter((column) => visibleIn(shown, column).length > 0);
  const columnRefs = useRef<Partial<Record<ColumnId, HTMLDivElement | null>>>({});
  const onPhone = phonePanels(shown, pane);
  const stacked = onPhone.length > 1;

  function startDrag(): DeskLayout {
    return draft ?? layout;
  }

  function commit(next: DeskLayout | null) {
    setDraft(null);
    if (next) onLayout(next);
  }

  return (
    <div
      className={cn(
        "flex min-h-0 min-w-0 flex-1 flex-col gap-3 p-2 sm:p-3 lg:flex-row lg:gap-0 lg:overflow-hidden",
        // Phones: a tab with several panels scrolls as a page, so none gets squeezed to a sliver.
        stacked ? "overflow-y-auto overscroll-contain" : "overflow-hidden",
      )}
    >
      {visibleColumns.length === 0 ? (
        <div className="hidden flex-1 place-items-center rounded-2xl border border-dashed border-line text-sm text-faint lg:grid">
          Every panel is hidden. Turn some back on from the sidebar.
        </div>
      ) : null}
      {columns.map((column) => {
        const ids = shown.columns[column].filter((id) => panelOf(id));
        const visible = visibleIn(shown, column).filter((id) => panelOf(id));
        const isFluid = fluid === column;
        const position = visibleColumns.indexOf(column);
        const before = position > 0 ? visibleColumns[position - 1] : null;
        const width = column === "left" ? shown.widths.left : column === "right" ? shown.widths.right : null;
        return (
          <Fragment key={column}>
            {before && visible.length > 0 ? (
              <ColumnSplitter
                leftColumn={before}
                rightColumn={column}
                fluid={fluid}
                layout={shown}
                getStart={startDrag}
                onDraft={setDraft}
                onCommit={commit}
              />
            ) : null}
            <div
              ref={(node) => {
                columnRefs.current[column] = node;
              }}
              data-column={column}
              className={cn(
                "max-lg:contents min-h-0 min-w-0 flex-col",
                visible.length > 0 ? "lg:flex" : "lg:hidden",
                isFluid ? "lg:flex-1 lg:min-w-[22rem]" : "lg:shrink-0",
              )}
              style={!isFluid && width != null ? { width: sideWidth(width) } : undefined}
            >
              {ids.map((id) => {
                const def = panelOf(id)!;
                const hidden = !isShown(shown, id);
                const index = visible.indexOf(id);
                const upper = index > 0 ? visible[index - 1] : null;
                return (
                  <Fragment key={id}>
                    {!hidden && upper ? (
                      <PanelSplitter
                        upper={upper}
                        lower={id}
                        column={() => columnRefs.current[column] ?? null}
                        getStart={startDrag}
                        onDraft={setDraft}
                        onCommit={commit}
                      />
                    ) : null}
                    <div
                      data-panel={id}
                      className={cn(
                        "min-w-0 flex-col overflow-hidden rounded-2xl border border-line bg-panel lg:min-h-0 lg:[flex:var(--panel-flex)]",
                        onPhone.includes(id) ? "flex" : "hidden",
                        hidden ? "lg:hidden" : "lg:flex",
                        !stacked
                          ? "min-h-0 flex-1"
                          : def.phoneFit
                            ? "max-h-64 min-h-0 flex-none lg:max-h-none"
                            : "min-h-[min(26rem,64svh)] flex-1",
                      )}
                      style={{ "--panel-flex": `${shown.sizes[id] ?? def.size} 1 0px` } as CSSProperties}
                    >
                      {render(id)}
                    </div>
                  </Fragment>
                );
              })}
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}

function ColumnSplitter({
  leftColumn,
  rightColumn,
  fluid,
  layout,
  getStart,
  onDraft,
  onCommit,
}: {
  leftColumn: ColumnId;
  rightColumn: ColumnId;
  fluid: ColumnId | null;
  layout: DeskLayout;
  getStart: () => DeskLayout;
  onDraft: (next: DeskLayout) => void;
  onCommit: (next: DeskLayout | null) => void;
}) {
  // Resize whichever neighbour has a fixed width: the left one grows as you drag
  // right, the right one shrinks.
  const side: "left" | "right" = leftColumn !== "center" && leftColumn !== fluid ? (leftColumn as "left" | "right") : (rightColumn as "left" | "right");
  const sign = side === leftColumn ? 1 : -1;
  const value = layout.widths[side];
  const drag = useRef<{ x: number; start: DeskLayout; last: DeskLayout | null } | null>(null);
  const label = side === "left" ? "Resize the left column" : "Resize the right column";

  function onDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, start: getStart(), last: null };
    lockCursor("col-resize");
  }

  function onMove(event: PointerEvent<HTMLDivElement>) {
    const state = drag.current;
    if (!state) return;
    const next = setWidth(state.start, side, state.start.widths[side] + sign * (event.clientX - state.x));
    state.last = next;
    onDraft(next);
  }

  function onUp() {
    const state = drag.current;
    drag.current = null;
    lockCursor(null);
    onCommit(state?.last ?? null);
  }

  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 64 : 16;
    let next: number | null = null;
    if (event.key === "ArrowLeft") next = value - sign * step;
    if (event.key === "ArrowRight") next = value + sign * step;
    if (event.key === "Home") next = WIDTH_MIN;
    if (event.key === "End") next = WIDTH_MAX;
    if (event.key === "Enter") next = DEFAULT_WIDTHS[side];
    if (next == null) return;
    event.preventDefault();
    onCommit(setWidth(getStart(), side, next));
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={WIDTH_MIN}
      aria-valuemax={WIDTH_MAX}
      tabIndex={0}
      title={`${label}. Double-click to reset.`}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onDoubleClick={() => onCommit(setWidth(getStart(), side, DEFAULT_WIDTHS[side]))}
      onKeyDown={onKey}
      className="split-handle group relative hidden w-3 shrink-0 cursor-col-resize touch-none outline-none lg:block"
    >
      <span
        aria-hidden
        className="absolute inset-y-6 left-1/2 w-0.5 -translate-x-1/2 rounded-full bg-transparent transition-colors group-hover:bg-hot/70 group-focus-visible:bg-hot group-active:bg-hot"
      />
    </div>
  );
}

function PanelSplitter({
  upper,
  lower,
  column,
  getStart,
  onDraft,
  onCommit,
}: {
  upper: string;
  lower: string;
  column: () => HTMLDivElement | null;
  getStart: () => DeskLayout;
  onDraft: (next: DeskLayout) => void;
  onCommit: (next: DeskLayout | null) => void;
}) {
  const drag = useRef<{ y: number; start: DeskLayout; heights: [number, number]; last: DeskLayout | null } | null>(null);
  const label = `Resize ${panelOf(upper)?.title ?? upper} and ${panelOf(lower)?.title ?? lower}`;

  function heights(): [number, number] | null {
    const node = column();
    const a = node?.querySelector<HTMLElement>(`[data-panel="${upper}"]`);
    const b = node?.querySelector<HTMLElement>(`[data-panel="${lower}"]`);
    if (!a || !b) return null;
    return [a.getBoundingClientRect().height, b.getBoundingClientRect().height];
  }

  function onDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const pair = heights();
    if (!pair) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { y: event.clientY, start: getStart(), heights: pair, last: null };
    lockCursor("row-resize");
  }

  function onMove(event: PointerEvent<HTMLDivElement>) {
    const state = drag.current;
    if (!state) return;
    const next = resizePair(state.start, upper, lower, state.heights, event.clientY - state.y);
    state.last = next;
    onDraft(next);
  }

  function onUp() {
    const state = drag.current;
    drag.current = null;
    lockCursor(null);
    onCommit(state?.last ?? null);
  }

  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    let dy = 0;
    if (event.key === "ArrowUp") dy = event.shiftKey ? -96 : -24;
    if (event.key === "ArrowDown") dy = event.shiftKey ? 96 : 24;
    if (!dy) return;
    const pair = heights();
    if (!pair) return;
    event.preventDefault();
    onCommit(resizePair(getStart(), upper, lower, pair, dy));
  }

  function reset() {
    const start = getStart();
    const a = panelOf(upper)?.size ?? 1;
    const b = panelOf(lower)?.size ?? 1;
    const total = (start.sizes[upper] ?? a) + (start.sizes[lower] ?? b);
    onCommit({ ...start, sizes: { ...start.sizes, [upper]: (total * a) / (a + b), [lower]: (total * b) / (a + b) } });
  }

  // Screen readers need a value on a focusable separator: the upper panel's share of the pair.
  const now = getStart();
  const upperSize = now.sizes[upper] ?? panelOf(upper)?.size ?? 1;
  const lowerSize = now.sizes[lower] ?? panelOf(lower)?.size ?? 1;
  const share = Math.round((100 * upperSize) / Math.max(0.0001, upperSize + lowerSize));

  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label={label}
      aria-valuenow={share}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuetext={`${panelOf(upper)?.title ?? upper} ${share}%`}
      tabIndex={0}
      title={`${label}. Double-click to reset.`}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onDoubleClick={reset}
      onKeyDown={onKey}
      className="split-handle group relative hidden h-3 shrink-0 cursor-row-resize touch-none outline-none lg:block"
    >
      <span
        aria-hidden
        className="absolute inset-x-6 top-1/2 h-0.5 -translate-y-1/2 rounded-full bg-transparent transition-colors group-hover:bg-hot/70 group-focus-visible:bg-hot group-active:bg-hot"
      />
    </div>
  );
}

/* ---------- Sidebar rail ---------- */

/**
 * Slim sidebar on the left of the desk (lg and up): one button per panel to
 * show or hide it, and a button that opens the full layout editor.
 */
export function LayoutRail({ api, onCustomize }: { api: DeskLayoutApi; onCustomize: () => void }) {
  const { layout, setLayout } = api;
  return (
    <nav aria-label="Desk panels" className="no-scrollbar hidden w-14 shrink-0 flex-col items-center gap-1 overflow-y-auto border-r border-line py-3 lg:flex">
      <span className="eyebrow mb-1 text-[0.5625rem]">Panels</span>
      {DESK_PANELS.map((panel) => {
        const Icon = iconOf(panel.id);
        const on = isShown(layout, panel.id);
        return (
          <button
            key={panel.id}
            type="button"
            aria-pressed={on}
            aria-label={`${panel.title} panel`}
            title={`${on ? "Hide" : "Show"} ${panel.title}`}
            onClick={() => setLayout((current) => setShown(current, panel.id, !on))}
            className={cn(
              "relative grid size-10 shrink-0 place-items-center rounded-xl transition-colors",
              on ? "bg-raise text-fg hover:bg-chip" : "text-faint hover:bg-raise hover:text-muted",
            )}
          >
            <Icon aria-hidden className="size-[1.125rem]" />
            <span aria-hidden className={cn("absolute -left-2 top-2.5 h-5 w-1 rounded-full", on ? "bg-hot" : "bg-transparent")} />
          </button>
        );
      })}
      <span aria-hidden className="my-1.5 h-px w-7 shrink-0 bg-line" />
      <button
        type="button"
        onClick={onCustomize}
        aria-haspopup="dialog"
        aria-label="Customize layout"
        title="Customize layout (L)"
        className="grid size-10 shrink-0 place-items-center rounded-xl text-muted hover:bg-raise hover:text-fg"
      >
        <LayoutDashboard aria-hidden className="size-[1.125rem]" />
      </button>
      <button
        type="button"
        onClick={api.reset}
        aria-label="Reset layout"
        title="Reset layout"
        className="mt-auto grid size-10 shrink-0 place-items-center rounded-xl text-faint hover:bg-raise hover:text-fg"
      >
        <RotateCcw aria-hidden className="size-4" />
      </button>
    </nav>
  );
}

/* ---------- Drawer + editor ---------- */

export function LayoutDrawer({ open, onClose, api }: { open: boolean; onClose: () => void; api: DeskLayoutApi }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useModal(ref, open, onClose);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex">
      <button type="button" aria-label="Close layout" tabIndex={-1} onClick={onClose} className="absolute inset-0 bg-bg/60 backdrop-blur-[2px]" />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="drawer-in relative flex h-full w-full max-w-[25rem] flex-col border-r border-line bg-panel shadow-2xl pt-safe pb-safe"
      >
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <h2 id={titleId} className="font-display text-2xl font-bold tracking-[-0.03em]">
              Layout
            </h2>
            <p className="text-xs text-muted">Show, hide, move and size the desk panels.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="tap grid size-9 place-items-center rounded-full text-muted hover:bg-raise hover:text-fg">
            <X aria-hidden className="size-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <LayoutEditor api={api} compact />
        </div>
      </div>
    </div>
  );
}

/** The full editor: presets, each column's panels and width, reset. Used in the drawer and in Settings > Layout. */
export function LayoutEditor({ api, compact }: { api: DeskLayoutApi; compact?: boolean }) {
  const { layout, setLayout, reset, savedTo } = api;
  const preset = matchPreset(layout);
  const normalized = normalizeLayout(layout);

  return (
    <div className="flex flex-col gap-5">
      <section aria-labelledby="layout-presets">
        <h3 id="layout-presets" className="eyebrow mb-2">
          Presets
        </h3>
        <div role="radiogroup" aria-labelledby="layout-presets" className={cn("grid gap-2", compact ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-3")}>
          {LAYOUT_PRESETS.map((item) => {
            const selected = preset === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setLayout(normalizeLayout(item.build()))}
                className={cn(
                  "flex min-h-11 flex-col rounded-xl border px-3 py-2.5 text-left",
                  selected ? "border-hot bg-hot text-bg" : "border-line/60 bg-raise hover:border-faint",
                )}
              >
                <PresetThumb layout={normalizeLayout(item.build())} selected={selected} />
                <span className="mt-2 text-sm font-semibold">{item.label}</span>
                <span className={cn("text-[0.6875rem] leading-snug", selected ? "opacity-75" : "text-muted")}>{item.blurb}</span>
              </button>
            );
          })}
        </div>
      </section>

      <MyLayouts layout={normalized} onPick={setLayout} />

      {COLUMNS.map((column) => {
        const ids = normalized.columns[column.id];
        const side = column.id === "center" ? null : column.id;
        const fluid = fluidColumn(normalized) === column.id;
        return (
          <section key={column.id} aria-label={`${column.label} column`} className="rounded-2xl border border-line/60 bg-raise/60 p-3">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold">{column.label} column</h3>
              <span className="text-[0.6875rem] text-faint">{fluid ? "Fills the space" : side ? `${normalized.widths[side]}px wide` : ""}</span>
            </div>
            {side ? (
              <label className="mt-2 flex items-center gap-3 text-xs text-muted">
                <span className="w-10 shrink-0">Width</span>
                <input
                  type="range"
                  min={WIDTH_MIN}
                  max={WIDTH_MAX}
                  step={4}
                  value={normalized.widths[side]}
                  disabled={fluid}
                  onChange={(event) => setLayout((current) => setWidth(current, side, Number(event.target.value)))}
                  aria-label={`${column.label} column width`}
                  className="range-hot h-2 min-w-0 flex-1 disabled:opacity-40"
                />
              </label>
            ) : null}
            {ids.length === 0 ? (
              <p className="mt-2 rounded-xl border border-dashed border-line px-3 py-3 text-center text-xs text-faint">Empty. Move a panel here.</p>
            ) : (
              <ul className="mt-2 flex flex-col gap-1.5">
                {ids.map((id) => {
                  const panel = panelOf(id);
                  if (!panel) return null;
                  const Icon = iconOf(id);
                  const on = isShown(normalized, id);
                  const visible = visibleIn(normalized, column.id);
                  const at = visible.indexOf(id);
                  return (
                    <li key={id} className={cn("flex items-center gap-2 rounded-xl border border-line/60 px-2.5 py-2", on ? "bg-panel" : "bg-bg")}>
                      <Icon aria-hidden className={cn("size-4 shrink-0", on ? "text-hot" : "text-faint")} />
                      <span className="min-w-0 flex-1">
                        {/* Hidden panels read dimmer by colour, not opacity, so the small print keeps AA contrast. */}
                        <span className={cn("block truncate text-sm font-medium", !on && "text-muted")}>{panel.title}</span>
                        <span className="block truncate text-[0.6875rem] text-faint">{panel.blurb}</span>
                      </span>
                      <button
                        type="button"
                        aria-label={`Move ${panel.title} up`}
                        disabled={!on || at <= 0}
                        onClick={() => setLayout((current) => nudgePanel(current, id, -1))}
                        className="grid size-7 place-items-center rounded-lg text-muted hover:bg-raise hover:text-fg disabled:opacity-30"
                      >
                        <ChevronUp aria-hidden className="size-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Move ${panel.title} down`}
                        disabled={!on || at < 0 || at >= visible.length - 1}
                        onClick={() => setLayout((current) => nudgePanel(current, id, 1))}
                        className="grid size-7 place-items-center rounded-lg text-muted hover:bg-raise hover:text-fg disabled:opacity-30"
                      >
                        <ChevronDown aria-hidden className="size-4" />
                      </button>
                      <select
                        value={columnOf(normalized, id) ?? column.id}
                        onChange={(event) => setLayout((current) => movePanel(current, id, event.target.value as ColumnId))}
                        aria-label={`Column for ${panel.title}`}
                        className="h-7 rounded-full border border-line bg-raise px-2 text-[0.6875rem] text-fg outline-none hover:border-faint"
                      >
                        {COLUMNS.map((option) => (
                          <option key={option.id} value={option.id}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                      <Switch on={on} onChange={(next) => setLayout((current) => setShown(current, id, next))} label={`Show ${panel.title}`} />
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}

      <p className="text-xs leading-relaxed text-muted">
        Drag the gaps between panels and columns to resize them. Double-click a gap to put it back. Keyboard: Tab to a gap, then use the arrow keys.
        Phones show one tab at a time, so this layout is for wider screens.
      </p>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs text-faint">{savedTo === "account" ? "Saved to your account. Follows you to other computers." : "Saved on this device."}</span>
        <button type="button" onClick={reset} className="inline-flex h-10 items-center gap-2 rounded-full border border-line px-4 text-sm font-medium text-muted hover:bg-raise hover:text-fg">
          <RotateCcw aria-hidden className="size-4" />
          Reset layout
        </button>
      </div>
    </div>
  );
}

/** Layouts you saved yourself, on this device. */
function MyLayouts({ layout, onPick }: { layout: DeskLayout; onPick: (next: DeskLayout) => void }) {
  const [list, setList] = useState<MyLayout[]>([]);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  useEffect(() => {
    try {
      setList(parseMyLayouts(localStorage.getItem(MY_LAYOUTS_KEY)));
    } catch {
      /* storage blocked */
    }
  }, []);

  function store(next: MyLayout[], said: string) {
    setList(next);
    setNote(said);
    try {
      localStorage.setItem(MY_LAYOUTS_KEY, JSON.stringify(next));
    } catch {
      setNote("This browser is blocking storage, so it won't be kept.");
    }
  }

  function save() {
    const wanted = name.trim() || `Layout ${list.length + 1}`;
    const next = addMyLayout(list, wanted, layout);
    if (!next) {
      setNote(`You can keep ${MY_LAYOUTS_MAX} layouts. Delete one first.`);
      return;
    }
    store(next, `Saved ${wanted}.`);
    setName("");
  }

  return (
    <section aria-labelledby="my-layouts">
      <h3 id="my-layouts" className="eyebrow mb-2">
        Your layouts
      </h3>
      {list.length ? (
        <ul className="mb-2 flex flex-col gap-1.5">
          {list.map((item) => {
            const on = sameLayout(item.layout, layout);
            return (
              <li key={item.name} className={cn("flex items-center gap-2 rounded-xl border bg-raise pr-1.5", on ? "border-hot" : "border-line/60")}>
                <button type="button" aria-pressed={on} onClick={() => onPick(item.layout)} className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-xl px-2.5 text-left hover:text-hot">
                  <span className="w-16 shrink-0">
                    <PresetThumb layout={item.layout} selected={false} />
                  </span>
                  <span className="truncate text-sm font-semibold">{item.name}</span>
                </button>
                <button
                  type="button"
                  onClick={() => store(list.filter((row) => row.name !== item.name), `Deleted ${item.name}.`)}
                  aria-label={`Delete layout ${item.name}`}
                  className="grid size-8 shrink-0 place-items-center rounded-full text-muted hover:bg-chip hover:text-fg"
                >
                  <X aria-hidden className="size-4" />
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <input
          value={name}
          onChange={(event) => setName(event.target.value.slice(0, 24))}
          placeholder="Name this layout"
          aria-label="Name for the current layout"
          className="h-10 min-w-0 flex-1 rounded-full border border-line bg-raise px-4 text-sm outline-none placeholder:text-faint hover:border-faint"
        />
        <button type="submit" className="h-10 shrink-0 rounded-full bg-chip px-4 text-sm font-semibold hover:bg-line">
          Save current
        </button>
      </form>
      <p role="status" className="mt-1.5 min-h-4 text-xs text-muted">
        {note}
      </p>
    </section>
  );
}

/** A tiny wireframe of a layout for the preset buttons. */
function PresetThumb({ layout, selected }: { layout: DeskLayout; selected: boolean }) {
  const fluid = fluidColumn(layout);
  return (
    <span aria-hidden className={cn("flex h-9 w-full gap-0.5 rounded-md p-0.5", selected ? "bg-bg/15" : "bg-bg/60")}>
      {COLUMNS.map((column) => {
        const ids = visibleIn(layout, column.id);
        if (!ids.length) return null;
        const grow = fluid === column.id;
        const side = column.id === "center" ? null : column.id;
        return (
          <span key={column.id} className="flex min-w-0 flex-col gap-0.5" style={grow ? { flex: 1 } : { width: `${Math.round(((side ? layout.widths[side] : 300) / 560) * 34)}%` }}>
            {ids.map((id) => (
              <span key={id} className={cn("min-h-0 rounded-[3px]", selected ? "bg-bg/45" : "bg-chip")} style={{ flex: layout.sizes[id] ?? 1 }} />
            ))}
          </span>
        );
      })}
    </span>
  );
}
