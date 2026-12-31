/**
 * Lite / Pro mode, pure rules (tested). Lite is the desk as it always was; Pro is the terminal in
 * src/components/pro/. The choice and Pro's own layout live on the device under one key, so
 * switching never touches any Lite setting.
 */

import { isFrameId, type FrameId } from "./chart-core.ts";

export type DeskMode = "lite" | "pro";
export type ProDesk = "spot" | "perps";
export type ChartGrid = 1 | 2 | 4;
export type LowerPane = "delta" | "rsi" | "depth";
export type ProFill = "paper" | "wallet";

export type ProPrefs = {
  mode: DeskMode;
  /** Pro's two terminals: coins, or paper perps. */
  desk: ProDesk;
  /** The perp market that was open last. */
  perp: string;
  grid: ChartGrid;
  /** The callout and signal rail is open. */
  rail: boolean;
  railSide: "left" | "right";
  /** Main chart interval. */
  frame: FrameId;
  /** Panes under the main chart. */
  lower: LowerPane[];
  fill: ProFill;
  /** Coins in chart cells 2 to 4 (cell 1 is always the open coin). */
  cells: string[];
  /** Send wallet swaps privately through Jito. */
  jito: boolean;
  jitoTip: number;
  /** What a Quick buy button in the feed spends. */
  quickUsd: number;
  quickSol: number;
};

export const DESK_MODE_KEY = "mt-desk-mode";

export const DEFAULT_PRO: ProPrefs = {
  mode: "lite",
  desk: "spot",
  perp: "BTC",
  grid: 1,
  rail: true,
  railSide: "left",
  frame: "1m",
  lower: ["delta"],
  fill: "paper",
  cells: [],
  jito: false,
  jitoTip: 1_000_000,
  quickUsd: 100,
  quickSol: 0.1,
};

export const LOWER_PANES: { id: LowerPane; label: string }[] = [
  { id: "delta", label: "Volume delta" },
  { id: "rsi", label: "RSI" },
  { id: "depth", label: "Depth" },
];

function num(value: unknown, min: number, max: number, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max ? value : fallback;
}

export function readPro(raw: string | null): ProPrefs {
  let row: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(raw || "{}") as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) row = parsed as Record<string, unknown>;
  } catch {
    /* unreadable: start from the defaults */
  }
  const lower = Array.isArray(row.lower) ? LOWER_PANES.map((pane) => pane.id).filter((id) => (row.lower as unknown[]).includes(id)) : DEFAULT_PRO.lower;
  return {
    mode: row.mode === "pro" ? "pro" : "lite",
    desk: row.desk === "perps" ? "perps" : "spot",
    perp: typeof row.perp === "string" && /^[A-Za-z0-9]{1,20}$/.test(row.perp) ? row.perp : DEFAULT_PRO.perp,
    grid: row.grid === 2 || row.grid === 4 ? row.grid : 1,
    rail: row.rail !== false,
    railSide: row.railSide === "right" ? "right" : "left",
    frame: isFrameId(row.frame) ? row.frame : DEFAULT_PRO.frame,
    lower,
    fill: row.fill === "wallet" ? "wallet" : "paper",
    cells: Array.isArray(row.cells) ? row.cells.filter((id): id is string => typeof id === "string" && id.includes(":") && id.length < 90).slice(0, 3) : [],
    jito: row.jito === true,
    jitoTip: num(row.jitoTip, 1_000, 20_000_000, DEFAULT_PRO.jitoTip),
    quickUsd: num(row.quickUsd, 1, 5_000, DEFAULT_PRO.quickUsd),
    quickSol: num(row.quickSol, 0.01, 10, DEFAULT_PRO.quickSol),
  };
}

/**
 * Coins for the chart grid: the open coin first, then the saved cells, topped up from the list.
 * Never repeats a coin.
 */
export function gridCells(openId: string | null, saved: string[], pool: string[], grid: ChartGrid): string[] {
  const out: string[] = [];
  for (const id of [openId, ...saved, ...pool]) {
    if (id && !out.includes(id)) out.push(id);
    if (out.length === grid) break;
  }
  return out;
}

/** Clicking a side chart makes it the open coin; the coin that was open takes its cell. */
export function swapCell(cells: string[], openId: string, picked: string): string[] {
  return cells.slice(1).map((id) => (id === picked ? openId : id));
}
