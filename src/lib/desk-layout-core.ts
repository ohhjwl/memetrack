/**
 * Desk layout rules: which panels show, in which column and order, how wide the
 * side columns are and how tall each panel is. Pure, so the desk, the server
 * function and tests share it.
 *
 * Adding a panel: add one entry to DESK_PANELS (and a renderer in discover.tsx).
 * Saved layouts that don't know the new panel get it in its default column,
 * so nobody has to reset anything.
 */

export type ColumnId = "left" | "center" | "right";
export type MobilePane = "hot" | "tokens" | "traders" | "feed";

export const COLUMNS: { id: ColumnId; label: string }[] = [
  { id: "left", label: "Left" },
  { id: "center", label: "Middle" },
  { id: "right", label: "Right" },
];

export type PanelDef = {
  id: string;
  title: string;
  blurb: string;
  column: ColumnId;
  /** Share of its column's height (flex weight). */
  size: number;
  /** Which phone tab shows it (phones ignore the desktop layout). */
  pane: MobilePane;
  /** New in the catalog: added to saved layouts hidden instead of shown. */
  startHidden?: boolean;
  /** On phones, size to its content (capped) instead of taking a share of the screen. */
  phoneFit?: boolean;
};

export const DESK_PANELS: PanelDef[] = [
  { id: "hot", title: "Hot", blurb: "Biggest 24h dollar movers", column: "left", size: 1, pane: "hot" },
  { id: "narratives", title: "Narratives", blurb: "Themes heating up: dogs, AI, politics and more", column: "left", size: 1.3, pane: "hot" },
  { id: "traders", title: "Traders", blurb: "Leaderboard and weekly contest", column: "left", size: 1.5, pane: "traders" },
  { id: "tokens", title: "Coins", blurb: "Token list, filters and launches", column: "center", size: 1, pane: "tokens" },
  { id: "positions", title: "Watchlist", blurb: "Starred coins with their own price and volume alerts", column: "right", size: 1.1, pane: "feed", phoneFit: true },
  { id: "tape", title: "Trade tape", blurb: "Live buys and sells", column: "right", size: 1.1, pane: "feed" },
  { id: "callouts", title: "Callouts", blurb: "Top 1h movers feed", column: "right", size: 1.2, pane: "feed" },
  { id: "platforms", title: "Platform traders", blurb: "pump.fun, Axiom and Fomo top traders", column: "left", size: 1.2, pane: "traders", startHidden: true },
  { id: "calendar", title: "P&L calendar", blurb: "Paper and wallet P&L by day", column: "right", size: 1.4, pane: "feed", startHidden: true },
  { id: "chain", title: "Chain tracker", blurb: "Whale swaps, new pools, liquidity drains", column: "right", size: 1.3, pane: "feed", startHidden: true },
  { id: "heatmap", title: "Heatmap", blurb: "Every coin as a tile, sized by volume", column: "center", size: 0.8, pane: "hot", startHidden: true },
  { id: "movers", title: "Movers", blurb: "Gainers, losers, most traded and newest", column: "left", size: 1.2, pane: "hot", startHidden: true },
];

export type DeskLayout = {
  v: 1;
  columns: Record<ColumnId, string[]>;
  hidden: string[];
  widths: { left: number; right: number };
  sizes: Record<string, number>;
};

export const WIDTH_MIN = 220;
export const WIDTH_MAX = 560;
export const SIZE_MIN = 0.15;
export const SIZE_MAX = 6;
export const DEFAULT_WIDTHS = { left: 272, right: 300 } as const;

const ID_RE = /^[a-z0-9-]{1,32}$/;
const COLUMN_IDS: ColumnId[] = ["left", "center", "right"];

export function isColumn(value: unknown): value is ColumnId {
  return value === "left" || value === "center" || value === "right";
}

export function clampWidth(value: number): number {
  if (!Number.isFinite(value)) return WIDTH_MIN;
  return Math.round(Math.min(WIDTH_MAX, Math.max(WIDTH_MIN, value)));
}

export function clampSize(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.round(Math.min(SIZE_MAX, Math.max(SIZE_MIN, value)) * 1000) / 1000;
}

export function defaultLayout(catalog: PanelDef[] = DESK_PANELS): DeskLayout {
  const columns: Record<ColumnId, string[]> = { left: [], center: [], right: [] };
  const sizes: Record<string, number> = {};
  const hidden: string[] = [];
  for (const panel of catalog) {
    columns[panel.column].push(panel.id);
    sizes[panel.id] = panel.size;
    if (panel.startHidden) hidden.push(panel.id);
  }
  return { v: 1, columns, hidden, widths: { ...DEFAULT_WIDTHS }, sizes };
}

/**
 * Turn anything (a saved layout from an older build, a hand-edited value, junk)
 * into a valid layout for this catalog: every panel exactly once, unknown ids
 * dropped, numbers clamped.
 */
export function normalizeLayout(raw: unknown, catalog: PanelDef[] = DESK_PANELS): DeskLayout {
  const base = defaultLayout(catalog);
  if (!raw || typeof raw !== "object") return base;
  const input = raw as Partial<Record<keyof DeskLayout, unknown>>;
  const known = new Map(catalog.map((panel) => [panel.id, panel]));
  const seen = new Set<string>();
  const columns: Record<ColumnId, string[]> = { left: [], center: [], right: [] };

  const rawColumns = input.columns && typeof input.columns === "object" ? (input.columns as Record<string, unknown>) : {};
  for (const column of COLUMN_IDS) {
    const list = rawColumns[column];
    if (!Array.isArray(list)) continue;
    for (const id of list) {
      if (typeof id !== "string" || !known.has(id) || seen.has(id)) continue;
      seen.add(id);
      columns[column].push(id);
    }
  }
  const hidden = new Set<string>();
  if (Array.isArray(input.hidden)) {
    for (const id of input.hidden) if (typeof id === "string" && known.has(id)) hidden.add(id);
  }
  // Panels the saved layout never heard of go to their home column.
  for (const panel of catalog) {
    if (seen.has(panel.id)) continue;
    columns[panel.column].push(panel.id);
    if (panel.startHidden) hidden.add(panel.id);
  }

  const rawWidths = input.widths && typeof input.widths === "object" ? (input.widths as Record<string, unknown>) : {};
  const widths = {
    left: typeof rawWidths.left === "number" ? clampWidth(rawWidths.left) : base.widths.left,
    right: typeof rawWidths.right === "number" ? clampWidth(rawWidths.right) : base.widths.right,
  };

  const rawSizes = input.sizes && typeof input.sizes === "object" ? (input.sizes as Record<string, unknown>) : {};
  const sizes: Record<string, number> = {};
  for (const panel of catalog) {
    const value = rawSizes[panel.id];
    sizes[panel.id] = typeof value === "number" ? clampSize(value) : panel.size;
  }

  const order = catalog.map((panel) => panel.id).filter((id) => hidden.has(id));
  return { v: 1, columns, hidden: order, widths, sizes };
}

/**
 * Light server-side check: keeps the shape and caps sizes, but keeps panel ids
 * it doesn't know, so a newer build's panels survive an older tab saving.
 */
export function sanitizeStoredLayout(raw: unknown): DeskLayout | null {
  if (!raw || typeof raw !== "object") return null;
  const input = raw as Record<string, unknown>;
  const cols = input.columns && typeof input.columns === "object" ? (input.columns as Record<string, unknown>) : null;
  if (!cols) return null;
  const seen = new Set<string>();
  const clean = (list: unknown): string[] =>
    Array.isArray(list)
      ? list.filter((id): id is string => typeof id === "string" && ID_RE.test(id) && !seen.has(id) && Boolean(seen.add(id))).slice(0, 40)
      : [];
  const columns = { left: clean(cols.left), center: clean(cols.center), right: clean(cols.right) };
  const hidden = Array.isArray(input.hidden)
    ? [...new Set(input.hidden.filter((id): id is string => typeof id === "string" && ID_RE.test(id)))].slice(0, 120)
    : [];
  const w = input.widths && typeof input.widths === "object" ? (input.widths as Record<string, unknown>) : {};
  const widths = {
    left: typeof w.left === "number" ? clampWidth(w.left) : DEFAULT_WIDTHS.left,
    right: typeof w.right === "number" ? clampWidth(w.right) : DEFAULT_WIDTHS.right,
  };
  const s = input.sizes && typeof input.sizes === "object" ? (input.sizes as Record<string, unknown>) : {};
  const sizes: Record<string, number> = {};
  for (const [id, value] of Object.entries(s).slice(0, 120)) {
    if (ID_RE.test(id) && typeof value === "number") sizes[id] = clampSize(value);
  }
  return { v: 1, columns, hidden, widths, sizes };
}

export function columnOf(layout: DeskLayout, id: string): ColumnId | null {
  for (const column of COLUMN_IDS) if (layout.columns[column].includes(id)) return column;
  return null;
}

export function isShown(layout: DeskLayout, id: string): boolean {
  return !layout.hidden.includes(id);
}

/**
 * Panels a phone shows on one bottom tab. Phones keep the desktop's show/hide
 * choices (so the hidden-by-default Platform traders and P&L calendar don't
 * crowd the Traders and Tape tabs), but a tab never goes blank: if every panel
 * on it is hidden, all of them show.
 */
export function phonePanels(layout: DeskLayout, pane: MobilePane): string[] {
  const all = DESK_PANELS.filter((panel) => panel.pane === pane).map((panel) => panel.id);
  const shown = all.filter((id) => !layout.hidden.includes(id));
  return shown.length > 0 ? shown : all;
}

export function visibleIn(layout: DeskLayout, column: ColumnId): string[] {
  return layout.columns[column].filter((id) => !layout.hidden.includes(id));
}

export function setShown(layout: DeskLayout, id: string, shown: boolean): DeskLayout {
  const hidden = layout.hidden.filter((item) => item !== id);
  if (!shown) hidden.push(id);
  return { ...layout, hidden };
}

/** Move a panel to a column at an index (in that column's full list, hidden panels included). */
export function movePanel(layout: DeskLayout, id: string, column: ColumnId, index?: number): DeskLayout {
  const from = columnOf(layout, id);
  if (!from) return layout;
  const columns = { ...layout.columns, [from]: layout.columns[from].filter((item) => item !== id) };
  const target = [...columns[column]];
  const at = index == null ? target.length : Math.max(0, Math.min(target.length, index));
  target.splice(at, 0, id);
  columns[column] = target;
  return { ...layout, columns };
}

/** Move a panel one step up or down among the visible panels of its column. */
export function nudgePanel(layout: DeskLayout, id: string, step: -1 | 1): DeskLayout {
  const column = columnOf(layout, id);
  if (!column) return layout;
  const list = layout.columns[column];
  const visible = visibleIn(layout, column);
  const pos = visible.indexOf(id);
  const swapWith = visible[pos + step];
  if (pos < 0 || !swapWith) return layout;
  const next = [...list];
  const a = next.indexOf(id);
  const b = next.indexOf(swapWith);
  [next[a], next[b]] = [next[b], next[a]];
  return { ...layout, columns: { ...layout.columns, [column]: next } };
}

export function setWidth(layout: DeskLayout, side: "left" | "right", px: number): DeskLayout {
  return { ...layout, widths: { ...layout.widths, [side]: clampWidth(px) } };
}

/**
 * Drag the divider between two stacked panels. `heights` are their current
 * pixel heights; `dy` is how far the divider moved (down is positive). Keeps
 * the pair's total weight, so the other panels in the column don't move.
 */
export function resizePair(layout: DeskLayout, upper: string, lower: string, heights: [number, number], dy: number, minPx = 96): DeskLayout {
  const [hA, hB] = heights;
  const total = hA + hB;
  if (!(total > 0)) return layout;
  const floor = Math.min(minPx, total / 2);
  const nextA = Math.min(total - floor, Math.max(floor, hA + dy));
  const weight = (layout.sizes[upper] ?? 1) + (layout.sizes[lower] ?? 1);
  const a = clampSize((nextA / total) * weight);
  const b = clampSize(weight - a);
  return { ...layout, sizes: { ...layout.sizes, [upper]: a, [lower]: b } };
}

/**
 * Which column stretches to fill the row: the middle one if it has anything
 * showing, otherwise the right, otherwise the left. The rest keep their width.
 */
export function fluidColumn(layout: DeskLayout): ColumnId | null {
  for (const column of ["center", "right", "left"] as ColumnId[]) if (visibleIn(layout, column).length) return column;
  return null;
}

/** A layout that shows exactly these panels, in these columns. Everything else is parked, hidden, in its home column. */
function only(columns: Record<ColumnId, string[]>, widths: { left: number; right: number }, sizes: Record<string, number> = {}): DeskLayout {
  const base = defaultLayout();
  const shown = new Set(COLUMN_IDS.flatMap((column) => columns[column]));
  const parked = DESK_PANELS.filter((panel) => !shown.has(panel.id));
  const full = { left: [...columns.left], center: [...columns.center], right: [...columns.right] };
  for (const panel of parked) full[panel.column].push(panel.id);
  return { ...base, columns: full, hidden: parked.map((panel) => panel.id), widths, sizes: { ...base.sizes, ...sizes } };
}

export type LayoutPreset = { id: string; label: string; blurb: string; build: () => DeskLayout };

export const LAYOUT_PRESETS: LayoutPreset[] = [
  { id: "classic", label: "Classic", blurb: "Hot and traders, coins, tape and callouts", build: () => defaultLayout() },
  {
    id: "focus",
    label: "Focus",
    blurb: "Coins up front with your positions and the tape",
    build: () => {
      const base = defaultLayout();
      return {
        ...base,
        hidden: [...base.hidden, "hot", "narratives", "traders", "callouts"],
        widths: { left: DEFAULT_WIDTHS.left, right: 340 },
        sizes: { ...base.sizes, positions: 0.8, tape: 1.6 },
      };
    },
  },
  {
    id: "scanner",
    label: "Scanner",
    blurb: "Movers, themes and callouts on the left, coins wide",
    build: () => {
      const base = defaultLayout();
      return {
        ...base,
        columns: { left: ["hot", "narratives", "callouts", "traders"], center: ["tokens"], right: ["positions", "tape"] },
        hidden: [...base.hidden, "traders"],
        widths: { left: 300, right: 280 },
        sizes: { ...base.sizes, hot: 1, narratives: 1.2, callouts: 1.4, positions: 0.6, tape: 1.6 },
      };
    },
  },
  {
    id: "social",
    label: "Social",
    blurb: "Big trader board and the live tape",
    build: () => {
      const base = defaultLayout();
      return {
        ...base,
        columns: { left: ["traders", "hot", "narratives"], center: ["tokens"], right: ["tape", "callouts", "positions"] },
        hidden: ["hot", "narratives", "positions"],
        widths: { left: 380, right: 300 },
      };
    },
  },
  {
    id: "heatmap",
    label: "Heatmap",
    blurb: "The market as tiles over the coin list, movers beside it",
    build: () => only({ left: ["movers", "narratives"], center: ["heatmap", "tokens"], right: ["callouts", "positions"] }, { left: 300, right: 300 }, { heatmap: 1, tokens: 1.1, movers: 1.4, narratives: 1 }),
  },
  {
    id: "whales",
    label: "Whales",
    blurb: "Big swaps, new pools and the live tape",
    build: () => only({ left: ["chain"], center: ["tokens"], right: ["tape", "positions"] }, { left: 380, right: 320 }, { tape: 1.8, positions: 0.8 }),
  },
  {
    id: "traders",
    label: "Trader floor",
    blurb: "MemeTrack and platform leaderboards side by side",
    build: () => only({ left: ["traders"], center: ["tokens"], right: ["platforms", "tape"] }, { left: 360, right: 380 }, { platforms: 1.8, tape: 0.9 }),
  },
  {
    id: "results",
    label: "Results",
    blurb: "Your P&L calendar and watchlist beside the coins",
    build: () => only({ left: ["positions", "movers"], center: ["tokens"], right: ["calendar"] }, { left: 300, right: 420 }),
  },
  {
    id: "minimal",
    label: "Minimal",
    blurb: "Just the coin list",
    build: () => only({ left: [], center: ["tokens"], right: [] }, { ...DEFAULT_WIDTHS }),
  },
];

export function sameLayout(a: DeskLayout, b: DeskLayout): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** The preset this layout matches exactly, if any (for the picker's selected state). */
export function matchPreset(layout: DeskLayout, catalog: PanelDef[] = DESK_PANELS): string | null {
  for (const preset of LAYOUT_PRESETS) {
    if (sameLayout(normalizeLayout(preset.build(), catalog), normalizeLayout(layout, catalog))) return preset.id;
  }
  return null;
}

/* ---------- Your own saved layouts ---------- */

export type MyLayout = { name: string; layout: DeskLayout };
export const MY_LAYOUTS_KEY = "mt-my-layouts";
export const MY_LAYOUTS_MAX = 8;

export function cleanLayoutName(name: string): string {
  return name.replace(/\s+/g, " ").trim().slice(0, 24);
}

/** Saved layouts from this device, junk dropped, names unique (first one wins). */
export function parseMyLayouts(text: string | null): MyLayout[] {
  let raw: unknown;
  try {
    raw = JSON.parse(text || "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const list: MyLayout[] = [];
  for (const item of raw as Partial<MyLayout>[]) {
    const name = typeof item?.name === "string" ? cleanLayoutName(item.name) : "";
    if (!name || seen.has(name.toLowerCase()) || !item.layout || typeof item.layout !== "object") continue;
    seen.add(name.toLowerCase());
    list.push({ name, layout: normalizeLayout(item.layout) });
  }
  return list.slice(0, MY_LAYOUTS_MAX);
}

/** Save under a name, replacing the one already called that. Null when the list is full or the name is empty. */
export function addMyLayout(list: MyLayout[], name: string, layout: DeskLayout): MyLayout[] | null {
  const clean = cleanLayoutName(name);
  if (!clean) return null;
  const at = list.findIndex((item) => item.name.toLowerCase() === clean.toLowerCase());
  if (at >= 0) return list.map((item, index) => (index === at ? { name: clean, layout } : item));
  return list.length >= MY_LAYOUTS_MAX ? null : [...list, { name: clean, layout }];
}
