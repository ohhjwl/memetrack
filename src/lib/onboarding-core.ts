/**
 * First-run onboarding: the welcome sheet, the $10,000 paper starter balance and
 * the guided first paper trade. Pure rules only (tested); the desk wires them up
 * in discover.tsx and the UI lives in src/components/onboarding.tsx.
 *
 * Saved on the device in `mt-onboarding`. Steps are sticky: once a step is seen
 * done it stays done, so selling the coin later doesn't undo "Protect it".
 */

export const ONBOARDING_KEY = "mt-onboarding";

export type StepId = "claim" | "open" | "buy" | "protect" | "portfolio" | "sell";

export type OnboardingStatus = "guide" | "done" | "skipped";

export type OnboardingState = {
  v: 1;
  status: OnboardingStatus;
  /** Fills at or after this time count toward the guide. */
  startedAt: number;
  done: StepId[];
  /** Guide card folded down to a pill. */
  folded: boolean;
  /** The finish card was shown and closed. */
  celebrated: boolean;
  /** Tutorial ids opened at least once. */
  read: string[];
};

export type Step = {
  id: StepId;
  title: string;
  /** What to do, in a sentence or two. */
  body: string;
  /** Why it matters, shown under the body. */
  why: string;
};

export const STEPS: Step[] = [
  {
    id: "claim",
    title: "Claim your $10,000",
    body: "Your paper account starts with $10,000 of practice money. Nothing to deposit.",
    why: "Paper trades use live prices, so you learn the real thing without risking a cent.",
  },
  {
    id: "open",
    title: "Open a coin",
    body: "Tap any coin in the list to open its chart. Or let us pick a liquid one for you.",
    why: "Check market cap, liquidity and the safety score before you buy anything.",
  },
  {
    id: "buy",
    title: "Buy $100 on paper",
    body: "In the ticket, pick Paper, tap $100, then press Buy.",
    why: "Small first. Most memecoins move 20% or more in a day.",
  },
  {
    id: "protect",
    title: "Set a stop loss",
    body: "Pick an exit before the coin moves. A stop loss sells if it drops; a take profit sells if it pumps.",
    why: "Deciding your exit up front is the habit that keeps losses small.",
  },
  {
    id: "portfolio",
    title: "Check your Portfolio",
    body: "Portfolio shows your cash, open positions and live P&L. Press P any time.",
    why: "Green or red, every number here is marked to the live price.",
  },
  {
    id: "sell",
    title: "Sell to lock it in",
    body: "Sell half or all of it. Your realized P&L lands on the calendar and the leaderboard.",
    why: "A trade isn't finished until you sell. That's where P&L becomes real.",
  },
];

export const STEP_IDS = STEPS.map((step) => step.id);

export function freshState(now: number): OnboardingState {
  return { v: 1, status: "guide", startedAt: now, done: [], folded: false, celebrated: false, read: [] };
}

function isStep(value: unknown): value is StepId {
  return typeof value === "string" && (STEP_IDS as string[]).includes(value);
}

/** Null when nothing is saved (a brand-new device) or the value is unreadable. */
export function readOnboarding(raw: string | null): OnboardingState | null {
  if (!raw) return null;
  try {
    const row = JSON.parse(raw) as Partial<OnboardingState> | null;
    if (!row || typeof row !== "object") return null;
    const status: OnboardingStatus = row.status === "done" || row.status === "skipped" ? row.status : "guide";
    const startedAt = typeof row.startedAt === "number" && Number.isFinite(row.startedAt) ? row.startedAt : 0;
    const done = Array.isArray(row.done) ? Array.from(new Set(row.done.filter(isStep))) : [];
    const read = Array.isArray(row.read) ? Array.from(new Set(row.read.filter((id): id is string => typeof id === "string"))).slice(0, 50) : [];
    return { v: 1, status, startedAt, done, folded: row.folded === true, celebrated: row.celebrated === true, read };
  } catch {
    return null;
  }
}

/**
 * Show the welcome sheet only to a device that has never seen onboarding and has
 * never traded on paper. Existing traders are left alone (they can open the guide
 * from Guides or Settings).
 */
export function shouldWelcome(state: OnboardingState | null, paperFills: number): boolean {
  return state == null && paperFills === 0;
}

export type GuideFacts = {
  fills: { side: "buy" | "sell"; time: number; tokenId: string }[];
  lots: { tokenId: string; qty: number; tpPct: number | null; slPct: number | null }[];
  /** Coins with an open server-side paper sell order (take profit or stop loss). */
  orderTokens: string[];
  coinOpen: boolean;
  portfolioOpen: boolean;
};

/** Which steps the facts prove done right now (before stickiness). */
export function observedSteps(state: OnboardingState, facts: GuideFacts): StepId[] {
  const out: StepId[] = [];
  const since = (time: number) => time >= state.startedAt;
  const bought = facts.fills.some((fill) => fill.side === "buy" && since(fill.time));
  const sold = facts.fills.some((fill) => fill.side === "sell" && since(fill.time));
  const held = facts.lots.filter((lot) => lot.qty > 0);
  const protectedLot = held.some((lot) => lot.tpPct != null || lot.slPct != null || facts.orderTokens.includes(lot.tokenId));
  if (facts.coinOpen) out.push("open");
  if (bought) out.push("buy", "open");
  if (bought && protectedLot) out.push("protect");
  if (bought && facts.portfolioOpen) out.push("portfolio");
  if (sold) out.push("sell");
  return out;
}

/** Merge newly seen steps into the saved ones. Returns the same object when nothing changed. */
export function advance(state: OnboardingState, facts: GuideFacts): OnboardingState {
  if (state.status !== "guide") return state;
  const seen = observedSteps(state, facts).filter((id) => !state.done.includes(id));
  if (seen.length === 0) return state;
  const done = STEP_IDS.filter((id) => state.done.includes(id) || seen.includes(id));
  return { ...state, done };
}

export function markStep(state: OnboardingState, id: StepId): OnboardingState {
  if (state.done.includes(id)) return state;
  return { ...state, done: STEP_IDS.filter((step) => step === id || state.done.includes(step)) };
}

/** The first step not done yet, or null when the guide is complete. */
export function currentStep(state: OnboardingState): StepId | null {
  return STEP_IDS.find((id) => !state.done.includes(id)) ?? null;
}

export function progress(state: OnboardingState): { done: number; total: number } {
  return { done: STEP_IDS.filter((id) => state.done.includes(id)).length, total: STEP_IDS.length };
}

export function markRead(state: OnboardingState, id: string): OnboardingState {
  if (state.read.includes(id)) return state;
  return { ...state, read: [...state.read, id].slice(-50) };
}

type CoinLike = {
  id: string;
  chain: string;
  price: number;
  liquidity: number;
  marketCap: number;
  change?: { h24?: number };
};

/**
 * A sensible first coin: liquid enough that a $100 paper buy is realistic, not a
 * fresh launch, and not in free fall. Prefers Solana (where wallet swaps work).
 */
export function pickStarterCoin<T extends CoinLike>(tokens: T[]): T | null {
  const priced = tokens.filter((token) => token.price > 0);
  if (priced.length === 0) return null;
  const score = (token: T) => {
    const liq = Math.min(token.liquidity, 2_000_000);
    const sol = token.chain === "solana" ? 1.5 : 1;
    const falling = (token.change?.h24 ?? 0) < -40 ? 0.3 : 1;
    return liq * sol * falling;
  };
  const solid = priced.filter((token) => token.liquidity >= 50_000 && token.marketCap >= 250_000);
  const pool = solid.length > 0 ? solid : priced;
  return pool.reduce((best, token) => (score(token) > score(best) ? token : best), pool[0]);
}

/** The coin the guide's Protect and Sell buttons act on: the newest paper buy still held. */
export function guideLot<L extends { tokenId: string; qty: number }>(
  state: OnboardingState,
  fills: { side: "buy" | "sell"; time: number; tokenId: string }[],
  lots: L[],
): L | null {
  const held = lots.filter((lot) => lot.qty > 0);
  if (held.length === 0) return null;
  const buys = fills.filter((fill) => fill.side === "buy" && fill.time >= state.startedAt).sort((a, b) => b.time - a.time);
  for (const buy of buys) {
    const lot = held.find((item) => item.tokenId === buy.tokenId);
    if (lot) return lot;
  }
  return held[0];
}
