/**
 * Narrative heat alerts: tell a user (push / Telegram) when a theme such as Dogs, AI or
 * Politics heats up past their chosen heat. Pure (no fetch, no database), so the server run,
 * the Settings card and the tests share it. Only type imports besides narratives-core.
 *
 * How a "heat up" is found: the alerts run keeps the last heat of every theme (both windows)
 * in alert_state. A theme alerts a user when it was below their heat last time and is at or
 * above it now, has enough coins to mean something, and that user hasn't had an alert for it
 * in the cooldown. First sight (no earlier snapshot, or a stale one) announces nothing.
 */
import { NARRATIVES, type HeatWindow, type NarrativeStat } from "./narratives-core.ts";

export const NARRATIVE_HEAT_STEPS = [60, 65, 70, 80] as const;
export const NARRATIVE_WINDOWS: { id: HeatWindow; label: string }[] = [
  { id: "h1", label: "Last hour" },
  { id: "h24", label: "Last 24 hours" },
];
/** A theme with fewer priced, traded coins than this never alerts (one coin is not a narrative). */
export const NARRATIVE_ALERT_MIN_COINS = 4;
/** One alert per theme per user in this long. */
export const NARRATIVE_COOLDOWN_MS: Record<HeatWindow, number> = {
  h1: 6 * 3600_000,
  h24: 24 * 3600_000,
};
/** An older snapshot is not compared against (the scheduler was off, the cross is unknown). */
export const SNAPSHOT_MAX_AGE_MS = 2 * 3600_000;
/** Most narrative alerts one user gets from a single run, hottest first. */
export const NARRATIVE_ALERTS_PER_RUN = 3;

export type NarrativeAlertRule = {
  on: boolean;
  /** Alert when heat reaches this (0–100, 50 is flat). */
  heat: number;
  window: HeatWindow;
  /** Theme ids to watch. Empty = every theme. */
  themes: string[];
};

export const DEFAULT_NARRATIVE_ALERT: NarrativeAlertRule = {
  on: false,
  heat: 70,
  window: "h1",
  themes: [],
};

const THEME_IDS = new Set(NARRATIVES.map((item) => item.id));

/** Clean a rule from the database or a request. Unknown values fall back to the defaults. */
export function cleanNarrativeAlertRule(input: { on?: unknown; heat?: unknown; window?: unknown; themes?: unknown }): NarrativeAlertRule {
  const heat = Number(input.heat);
  let themes: unknown = input.themes;
  if (typeof themes === "string") {
    try {
      themes = JSON.parse(themes);
    } catch {
      themes = [];
    }
  }
  return {
    on: input.on === true,
    heat: (NARRATIVE_HEAT_STEPS as readonly number[]).includes(heat) ? heat : DEFAULT_NARRATIVE_ALERT.heat,
    window: input.window === "h24" ? "h24" : "h1",
    themes: Array.isArray(themes) ? [...new Set(themes.filter((id): id is string => typeof id === "string" && THEME_IDS.has(id)))] : [],
  };
}

/** Heat of every theme for both windows at one moment, kept between alert runs. */
export type HeatState = { at: number; h1: Record<string, number>; h24: Record<string, number> };

export function heatState(at: number, stats: Record<HeatWindow, NarrativeStat[]>): HeatState {
  return {
    at,
    h1: Object.fromEntries(stats.h1.map((item) => [item.id, item.heat])),
    h24: Object.fromEntries(stats.h24.map((item) => [item.id, item.heat])),
  };
}

/** Read the stored snapshot. Anything broken or too old reads as none. */
export function readHeatState(raw: string | null | undefined, now: number): HeatState | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<HeatState>;
    if (typeof value.at !== "number" || now - value.at > SNAPSHOT_MAX_AGE_MS) return null;
    const clean = (map: unknown) =>
      Object.fromEntries(Object.entries(map && typeof map === "object" ? map : {}).filter(([, heat]) => typeof heat === "number" && Number.isFinite(heat)));
    return { at: value.at, h1: clean(value.h1), h24: clean(value.h24) };
  } catch {
    return null;
  }
}

/**
 * Themes that just heated up for this user, hottest first.
 * `recent` holds "<theme>:<window>" for alerts this user already got inside the cooldown.
 */
export function pickNarrativeAlerts(
  stats: NarrativeStat[],
  prev: HeatState | null,
  rule: NarrativeAlertRule,
  recent: Set<string> = new Set(),
): NarrativeStat[] {
  if (!rule.on || !prev) return [];
  const before = prev[rule.window];
  return stats
    .filter((stat) => {
      if (rule.themes.length && !rule.themes.includes(stat.id)) return false;
      if (stat.coins < NARRATIVE_ALERT_MIN_COINS) return false;
      const was = before[stat.id];
      if (typeof was !== "number") return false;
      if (!(was < rule.heat && stat.heat >= rule.heat)) return false;
      // Heating up means going up: a theme must be moving the right way in the window too.
      if (stat.move[rule.window] <= 0) return false;
      return !recent.has(`${stat.id}:${rule.window}`);
    })
    .sort((a, b) => b.heat - a.heat || b.volume - a.volume)
    .slice(0, NARRATIVE_ALERTS_PER_RUN);
}

function signed(value: number) {
  const abs = Math.abs(value);
  return `${value >= 0 ? "+" : "-"}${abs >= 100 ? abs.toFixed(0) : abs.toFixed(1)}%`;
}

/** Title and body of a narrative alert. */
export function narrativeAlertText(stat: NarrativeStat, window: HeatWindow, prevHeat?: number): { title: string; body: string } {
  const span = window === "h1" ? "1h" : "24h";
  const up = Math.round(stat.breadth[window] * stat.coins);
  const leaders = [...stat.top]
    .sort((a, b) => b.change[window] - a.change[window])
    .filter((coin) => coin.change[window] > 0)
    .slice(0, 3)
    .map((coin) => `${coin.symbol} ${signed(coin.change[window])}`);
  const bits = [`${signed(stat.move[window])} avg in ${span}`, `${up} of ${stat.coins} coins up`, `${Math.round(stat.flow[window] * 100)}% buys`];
  if (leaders.length) bits.push(`Leading: ${leaders.join(", ")}`);
  const from = typeof prevHeat === "number" ? ` (from ${prevHeat})` : "";
  return {
    title: `${stat.emoji} ${stat.label} is heating up: heat ${stat.heat}${from}`,
    body: bits.join(" · "),
  };
}

/** Desk link that opens the Narratives panel on this theme. */
export function narrativePath(id: string) {
  return `/app?narrative=${encodeURIComponent(id)}`;
}

export function isNarrativeId(value: unknown): value is string {
  return typeof value === "string" && THEME_IDS.has(value);
}
