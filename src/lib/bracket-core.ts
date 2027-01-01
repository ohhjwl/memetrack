/**
 * Stop loss + several take profits placed together (Pro Mode), pure rules (tested).
 *
 * The trader sizes every tier as a share of the whole bag. Paper orders store a token amount when
 * they're placed, so they take that share as is. Wallet orders sell a share of what the wallet
 * holds at the moment they're approved, so later tiers are rescaled to what's left once the
 * earlier ones have sold.
 */

export type Tier = { gain: number; share: number };
export type BracketStop = { kind: "none" } | { kind: "fixed"; pct: number } | { kind: "trail"; pct: number };
export type Bracket = { tiers: Tier[]; stop: BracketStop };

export const MAX_TIERS = 4;
export const DEFAULT_BRACKET: Bracket = {
  tiers: [
    { gain: 100, share: 50 },
    { gain: 300, share: 25 },
  ],
  stop: { kind: "trail", pct: 15 },
};

export function bracketProblem(bracket: Bracket): string {
  if (!bracket.tiers.length && bracket.stop.kind === "none") return "Add a take profit or a stop loss";
  if (bracket.tiers.length > MAX_TIERS) return `Use up to ${MAX_TIERS} take profits`;
  let total = 0;
  const seen = new Set<number>();
  for (const tier of bracket.tiers) {
    if (!(tier.gain > 0)) return "Every take profit needs a gain above 0%";
    if (tier.gain > 100_000) return "That take profit is too far away";
    if (!(tier.share > 0 && tier.share <= 100)) return "Every take profit sells between 1% and 100%";
    if (seen.has(tier.gain)) return "Two take profits are at the same gain";
    seen.add(tier.gain);
    total += tier.share;
  }
  if (total > 100.001) return `Your take profits add up to ${Math.round(total)}% of the bag`;
  if (bracket.stop.kind !== "none" && !(bracket.stop.pct >= 1 && bracket.stop.pct <= 90)) return "The stop has to be between 1% and 90%";
  return "";
}

/** Share of the bag no take profit covers. */
export function leftover(bracket: Bracket): number {
  return Math.max(0, 100 - bracket.tiers.reduce((sum, tier) => sum + tier.share, 0));
}

export type BracketLeg = { kind: "limit" | "stop"; price: number; fraction: number; trailPct: number | null };

/** The orders a bracket turns into, measured from `entry`. `ofRemaining`: see the note at the top. */
export function bracketLegs(bracket: Bracket, entry: number, ofRemaining: boolean): BracketLeg[] {
  if (!(entry > 0) || bracketProblem(bracket)) return [];
  const legs: BracketLeg[] = [];
  let left = 1;
  for (const tier of [...bracket.tiers].sort((a, b) => a.gain - b.gain)) {
    const share = tier.share / 100;
    const fraction = ofRemaining ? share / left : share;
    left = Math.max(0, left - share);
    legs.push({ kind: "limit", price: entry * (1 + tier.gain / 100), fraction: fraction > 0.995 ? 1 : fraction, trailPct: null });
  }
  const { stop } = bracket;
  if (stop.kind !== "none") legs.push({ kind: "stop", price: entry * (1 - stop.pct / 100), fraction: 1, trailPct: stop.kind === "trail" ? stop.pct : null });
  return legs;
}

/** What the bag returns, in multiples of its cost, if every tier fills and the rest sells at the stop. */
export function bracketOutcome(bracket: Bracket): { best: number; worst: number } {
  const stopAt = bracket.stop.kind === "none" ? 0 : 1 - bracket.stop.pct / 100;
  const sold = bracket.tiers.reduce((sum, tier) => sum + (tier.share / 100) * (1 + tier.gain / 100), 0);
  return { best: sold + (leftover(bracket) / 100) * stopAt, worst: stopAt };
}
