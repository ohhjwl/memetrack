/**
 * Pure rules for recurring buys (a coin, an amount and a schedule). No runtime
 * imports beyond the chain list, so the browser, the server and `node --test`
 * share it.
 *
 * Paper buys fill on the server. Wallet buys can't: only the wallet can sign, so a
 * due buy becomes an alert and an Approve card, open until the next buy is due
 * (24 hours at most).
 *
 * A late scheduler never doubles up: however many buys were missed while nothing
 * ran, one is made and the schedule moves to the next future time.
 */

import { KNOWN_CHAINS } from "./chains.ts";

export type RecurringMode = "paper" | "wallet";
export type RecurringEvery = "4h" | "day" | "week" | "2weeks" | "month";
export type PlanStatus = "active" | "paused" | "done" | "deleted";
export type RunStatus = "filling" | "due" | "sending" | "filled" | "missed" | "skipped" | "failed" | "unsure";

export type RecurringPlan = {
  id: string;
  mode: RecurringMode;
  wallet: string | null;
  tokenId: string;
  chain: string;
  address: string;
  symbol: string;
  usd: number;
  sol: number;
  every: RecurringEvery;
  startAt: number;
  tz: string;
  nextAt: number;
  maxBuys: number | null;
  status: PlanStatus;
  reason: string | null;
  createdAt: number;
  /** Completed buys, what they cost in dollars, and the average price paid (0 = unknown). */
  buys: number;
  spentUsd: number;
  avgPrice: number;
};

export type RecurringRun = {
  id: string;
  planId: string;
  mode: RecurringMode;
  wallet: string | null;
  tokenId: string;
  chain: string;
  address: string;
  symbol: string;
  sol: number;
  dueAt: number;
  status: RunStatus;
  promptUntil: number | null;
  price: number | null;
  usd: number | null;
  signature: string | null;
  reason: string | null;
  filledAt: number | null;
};

export type NewRecurring = {
  mode: RecurringMode;
  wallet: string | null;
  tokenId: string;
  chain: string;
  address: string;
  symbol: string;
  usd: number;
  sol: number;
  every: RecurringEvery;
  /** Null = the first buy is now. */
  startAt: number | null;
  tz: string;
  maxBuys: number | null;
};

export const EVERY_CHOICES: { id: RecurringEvery; label: string }[] = [
  { id: "4h", label: "4 hours" },
  { id: "day", label: "Day" },
  { id: "week", label: "Week" },
  { id: "2weeks", label: "2 weeks" },
  { id: "month", label: "Month" },
];

export const MAX_PLANS = 20;
export const MIN_RECURRING_USD = 5;
export const MIN_RECURRING_SOL = 0.01;
export const MAX_RECURRING_SOL = 100;
export const MAX_BUYS_CAP = 365;
export const MAX_PROMPT_MS = 24 * 3_600_000;
/** An approve that never reported back. Long enough that its transaction can no longer land. */
export const APPROVE_STUCK_MS = 10 * 60_000;
/** This many missed or failed buys in a row pauses the plan. */
export const PAUSE_AFTER = 3;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const STEP_MS: Record<RecurringEvery, number> = { "4h": 4 * HOUR, day: DAY, week: 7 * DAY, "2weeks": 14 * DAY, month: 31 * DAY };
const SOL_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const CHAINS = new Set<string>(KNOWN_CHAINS);

function num(value: unknown) {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

// ---------------------------------------------------------------- schedule

export function validTz(tz: unknown): string {
  if (typeof tz !== "string" || !tz || tz.length > 64) return "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

/** The wall clock in `tz` at `at`, written as if it were UTC. */
function wallClock(at: number, tz: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
}

/** The real time at which clocks in `tz` show `wall`. A time skipped by DST lands an hour later. */
function fromWall(wall: number, tz: string): number {
  const first = wall - (wallClock(wall, tz) - wall);
  return wall - (wallClock(first, tz) - first);
}

/** The k-th buy of a schedule (0 = the first), keeping the local time of day across DST. */
export function occurrence(startAt: number, every: RecurringEvery, tz: string, k: number): number {
  if (k <= 0) return startAt;
  if (every === "4h") return startAt + k * STEP_MS["4h"];
  const start = Math.floor(startAt / 1000) * 1000;
  const wall = new Date(wallClock(start, tz));
  if (every === "month") {
    const months = wall.getUTCMonth() + k;
    // The 31st falls back to the last day of a shorter month.
    const last = new Date(Date.UTC(wall.getUTCFullYear(), months + 1, 0)).getUTCDate();
    return fromWall(Date.UTC(wall.getUTCFullYear(), months, Math.min(wall.getUTCDate(), last), wall.getUTCHours(), wall.getUTCMinutes(), wall.getUTCSeconds()), tz);
  }
  return fromWall(wall.getTime() + k * STEP_MS[every], tz);
}

/** The first buy strictly after `after`. */
export function nextAfter(startAt: number, every: RecurringEvery, tz: string, after: number): number {
  if (startAt > after) return startAt;
  let k = Math.max(1, Math.floor((after - startAt) / STEP_MS[every]) - 1);
  while (occurrence(startAt, every, tz, k) <= after) k += 1;
  return occurrence(startAt, every, tz, k);
}

/** How long an approval stays open: until the next buy, a day at most. */
export function promptUntil(plan: Pick<RecurringPlan, "startAt" | "every" | "tz">, now: number): number {
  return Math.min(now + MAX_PROMPT_MS, nextAfter(plan.startAt, plan.every, plan.tz, now));
}

// ---------------------------------------------------------------- input

/** Server-side cleanup of a new plan from the browser. Null when unusable. */
export function cleanNewRecurring(input: unknown): NewRecurring | null {
  if (!input || typeof input !== "object") return null;
  const row = input as Record<string, unknown>;
  const mode = row.mode === "paper" || row.mode === "wallet" ? row.mode : null;
  const every = EVERY_CHOICES.find((item) => item.id === row.every)?.id;
  const chain = typeof row.chain === "string" ? row.chain : "";
  const address = typeof row.address === "string" ? row.address.trim() : "";
  if (!mode || !every || !CHAINS.has(chain) || !/^[a-zA-Z0-9]{20,64}$/.test(address)) return null;
  const wallet = typeof row.wallet === "string" ? row.wallet.trim() : "";
  if (mode === "wallet" && (chain !== "solana" || !SOL_ADDRESS.test(address) || !SOL_ADDRESS.test(wallet))) return null;
  const max = Math.round(num(row.maxBuys));
  const start = num(row.startAt);
  return {
    mode,
    wallet: mode === "wallet" ? wallet : null,
    tokenId: `${chain}:${address}`,
    chain,
    address,
    symbol: typeof row.symbol === "string" ? row.symbol.replace(/[<>]/g, "").trim().slice(0, 24) || "?" : "?",
    usd: mode === "paper" ? Math.round(Math.max(0, num(row.usd)) * 100) / 100 : 0,
    sol: mode === "wallet" ? Math.round(Math.max(0, num(row.sol)) * 1e6) / 1e6 : 0,
    every,
    startAt: start > 0 ? start : null,
    tz: validTz(row.tz),
    maxBuys: max > 0 ? Math.min(MAX_BUYS_CAP, max) : null,
  };
}

/** Why a plan can't be saved, or "". */
export function recurringProblem(input: Pick<NewRecurring, "mode" | "usd" | "sol" | "startAt">, now: number): string {
  if (input.mode === "paper" && !(input.usd >= MIN_RECURRING_USD)) return `Minimum is $${MIN_RECURRING_USD} a buy`;
  if (input.mode === "wallet" && !(input.sol >= MIN_RECURRING_SOL)) return `Minimum is ${MIN_RECURRING_SOL} SOL a buy`;
  if (input.mode === "wallet" && input.sol > MAX_RECURRING_SOL) return `Maximum is ${MAX_RECURRING_SOL} SOL a buy`;
  // A minute of slack for slow typing and clocks that disagree.
  if (input.startAt != null && input.startAt < now - 60_000) return "Pick a first buy in the future";
  if (input.startAt != null && input.startAt > now + 366 * DAY) return "Pick a first buy within a year";
  return "";
}

/** Should the plan pause itself? `recent` is newest first, since it was last resumed. */
export function shouldPause(recent: RunStatus[]): boolean {
  return recent.length >= PAUSE_AFTER && recent.slice(0, PAUSE_AFTER).every((status) => status === "missed" || status === "failed");
}

// ---------------------------------------------------------------- text

export function amountText(plan: Pick<RecurringPlan, "mode" | "usd" | "sol">): string {
  return plan.mode === "paper" ? `$${plan.usd.toLocaleString("en-US", { maximumFractionDigits: 2 })}` : `${+plan.sol.toFixed(6)} SOL`;
}

/** "every week on Monday at 9:00 AM". */
export function scheduleText(plan: Pick<RecurringPlan, "every" | "startAt" | "tz">, locale?: string): string {
  if (plan.every === "4h") return "every 4 hours";
  const say = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { timeZone: plan.tz, ...options }).format(plan.startAt);
  const time = say({ hour: "numeric", minute: "2-digit" });
  if (plan.every === "day") return `every day at ${time}`;
  if (plan.every === "month") return `every month on day ${say({ day: "numeric" })} at ${time}`;
  return `every ${plan.every === "week" ? "week" : "2 weeks"} on ${say({ weekday: "long" })} at ${time}`;
}

/** Roughly what the plan spends in 30 days, in its own unit (0 when one buy or fewer fits). */
export function monthlySpend(plan: Pick<RecurringPlan, "mode" | "usd" | "sol" | "every" | "maxBuys">): number {
  const perMonth = plan.every === "month" ? 1 : (30 * DAY) / STEP_MS[plan.every];
  const buys = Math.min(plan.maxBuys ?? Infinity, perMonth);
  return (plan.mode === "paper" ? plan.usd : plan.sol) * buys;
}

export function dueNote(plan: Pick<RecurringPlan, "symbol" | "sol">) {
  return {
    title: `Recurring buy due: ${plan.symbol}`,
    body: `Open MemeTrack and approve ${+plan.sol.toFixed(6)} SOL of ${plan.symbol}. Nothing is bought without your wallet's approval.`,
  };
}

export function awaitingRun(run: Pick<RecurringRun, "mode" | "status" | "promptUntil">, now: number): boolean {
  return run.mode === "wallet" && (run.status === "sending" || (run.status === "due" && (run.promptUntil == null || run.promptUntil > now)));
}
