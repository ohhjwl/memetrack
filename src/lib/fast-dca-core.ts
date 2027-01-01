/**
 * Fast DCA (Pro Mode): the same buy or sell repeated every few seconds or minutes, pure rules
 * (tested). It runs in the open desk only. Slower schedules are recurring buys, on the server.
 */

export type DcaSide = "buy" | "sell";
export type DcaFill = "paper" | "wallet";

export type DcaPlan = {
  side: DcaSide;
  fill: DcaFill;
  /** Buys: dollars (paper) or SOL (wallet) per order. Sells: percent of the bag over the whole run. */
  size: number;
  everySec: number;
  forMin: number;
  /** Only trade while the market cap is inside these. 0 = no limit. */
  minMc: number;
  maxMc: number;
};

export type DcaStatus = "running" | "paused" | "done" | "stopped";
export type DcaRun = {
  id: string;
  plan: DcaPlan;
  tokenId: string;
  symbol: string;
  total: number;
  /** Turns used, filled or not. */
  turn: number;
  filled: number;
  skipped: number;
  nextAt: number;
  status: DcaStatus;
  /** What the last turn did, in plain words. */
  note: string;
};

export const DCA_EVERY = [30, 60, 120, 300, 900] as const;
export const DCA_FOR = [5, 10, 30, 60, 180] as const;
export const MAX_TURNS = 120;

export function dcaTurns(plan: Pick<DcaPlan, "everySec" | "forMin">): number {
  if (!(plan.everySec > 0) || !(plan.forMin > 0)) return 0;
  return Math.floor((plan.forMin * 60) / plan.everySec);
}

export function dcaProblem(plan: DcaPlan): string {
  if (!(plan.everySec >= 30)) return "The shortest gap is 30 seconds";
  const turns = dcaTurns(plan);
  if (turns < 2) return "That's fewer than two orders. Run it for longer.";
  if (turns > MAX_TURNS) return `That's ${turns} orders. ${MAX_TURNS} is the most in one run.`;
  if (plan.side === "sell") {
    if (!(plan.size > 0 && plan.size <= 100)) return "Pick how much of the bag to sell";
  } else if (plan.fill === "wallet" && !(plan.size >= 0.01)) return "Each buy has to be at least 0.01 SOL";
  else if (plan.fill === "paper" && !(plan.size >= 5)) return "Each buy has to be at least $5";
  if (plan.minMc > 0 && plan.maxMc > 0 && plan.minMc >= plan.maxMc) return "The lowest market cap has to be under the highest";
  return "";
}

export function startRun(plan: DcaPlan, token: { id: string; symbol: string }, now: number): DcaRun {
  return { id: `dca-${now.toString(36)}`, plan, tokenId: token.id, symbol: token.symbol, total: dcaTurns(plan), turn: 0, filled: 0, skipped: 0, nextAt: now, status: "running", note: "Starting" };
}

/** Share of what's held now to sell on turn `turn` (0-based) so equal slices add up to `size`% of the starting bag. */
export function sellSlice(plan: Pick<DcaPlan, "size">, sold: number, total: number): number {
  const each = plan.size / 100 / total;
  const left = 1 - each * sold;
  const fraction = left > 0 ? each / left : 1;
  return fraction > 0.995 ? 1 : fraction;
}

/** Why this turn shouldn't trade, or "". */
export function outOfBounds(plan: Pick<DcaPlan, "minMc" | "maxMc">, marketCap: number): string {
  if (!(plan.minMc > 0) && !(plan.maxMc > 0)) return "";
  if (!(marketCap > 0)) return "no market cap to check";
  if (plan.minMc > 0 && marketCap < plan.minMc) return "market cap under your lowest";
  if (plan.maxMc > 0 && marketCap > plan.maxMc) return "market cap over your highest";
  return "";
}

export type TurnResult = { ok: true } | { ok: false; reason: string; pause?: boolean };

/** The run after one turn. A turn that can't trade is used up, never doubled later. */
export function afterTurn(run: DcaRun, result: TurnResult, now: number): DcaRun {
  if (run.status === "stopped") return { ...run, filled: run.filled + (result.ok ? 1 : 0) };
  const turn = run.turn + 1;
  const next: DcaRun = {
    ...run,
    turn,
    filled: run.filled + (result.ok ? 1 : 0),
    skipped: run.skipped + (result.ok ? 0 : 1),
    nextAt: now + run.plan.everySec * 1000,
    note: result.ok ? `Order ${turn} filled` : `Order ${turn} skipped: ${result.reason}`,
  };
  if (turn >= run.total) return { ...next, status: "done" };
  if (!result.ok && result.pause) return { ...next, status: "paused", note: `Paused: ${result.reason}` };
  return run.status === "paused" ? { ...next, status: "paused" } : next;
}
