/** Alert constants shared by the browser and the server. */

export type MoveWindow = "m5" | "h1" | "h6" | "h24";

export const MOVE_WINDOWS: { id: MoveWindow; label: string }[] = [
  { id: "m5", label: "5 min" },
  { id: "h1", label: "1 hour" },
  { id: "h6", label: "6 hours" },
  { id: "h24", label: "24 hours" },
];

export const WINDOW_MS: Record<MoveWindow, number> = {
  m5: 5 * 60_000,
  h1: 60 * 60_000,
  h6: 6 * 60 * 60_000,
  h24: 24 * 60 * 60_000,
};

export function isMoveWindow(value: unknown): value is MoveWindow {
  return value === "m5" || value === "h1" || value === "h6" || value === "h24";
}

/**
 * Market cap, in SOL, at which a pump.fun bonding curve completes and the coin
 * graduates. Estimated from the public curve (about 85 SOL raised, ~410 SOL
 * market cap). Progress = market cap / (this * SOL price). An estimate, not
 * read from the chain.
 */
export const GRAD_MC_SOL = 410;

export type AlertPrefs = {
  pushOn: boolean;
  tgOn: boolean;
  tgLinked: boolean;
  moveOn: boolean;
  movePct: number;
  moveWindow: MoveWindow;
  gradOn: boolean;
  gradPct: number;
  gradScope: "watch" | "all";
  watchCount: number;
  /** New launches (GeckoTerminal + DexScreener feed) that pass the rule below. */
  launchOn: boolean;
  launchMinScore: number;
  launchMinLiq: number;
  launchVenue: "all" | "pump" | "dex";
  /** Most launch alerts per hour. */
  launchCap: number;
  /** A theme (Dogs, AI, Politics…) heating up past `narrHeat`. */
  narrOn: boolean;
  narrHeat: number;
  narrWindow: "h1" | "h24";
  /** Theme ids; empty = every theme. */
  narrThemes: string[];
  /** Rug warnings on starred and held coins: dev sells, drained liquidity, bundle dumps. */
  rugOn: boolean;
  /** Rare MemeTrack news sent by the team (launches, big features). */
  newsOn: boolean;
  /** Once-a-day summary of the watchlist, rug flags and paper book. Off until switched on. */
  digestOn: boolean;
  /** UTC hour it goes out (the desk shows it in local time). */
  digestHour: number;
};

export type AlertSetup = {
  prefs: AlertPrefs;
  pushReady: boolean;
  vapidKey: string;
  telegramReady: boolean;
  telegramBot: string;
  devices: number;
  /** When the scheduled alert check last ran (ISO), or null if it never has. */
  lastRun: string | null;
  targets: { id: string; symbol: string; metric: "price" | "mcap"; target: number; above: boolean; firedAt: string | null }[];
};
