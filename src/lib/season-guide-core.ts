/**
 * "Win a season" checklist for the Contest view (pure). Turns a trader's standing this week into the
 * steps that decide a prize: enter, close enough trades, finish up, stay visible. Prize rules live in
 * contest-core (prizeBlock); this only explains them step by step.
 */
import { CONTEST_MIN_SELLS, type ContestMine } from "./contest-core.ts";

export type SeasonStepId = "enter" | "close" | "profit" | "visible";

export type SeasonStep = {
  id: SeasonStepId;
  title: string;
  detail: string;
  done: boolean;
  /** "1 of 3" style progress for steps that count, "" otherwise. */
  progress: string;
};

export type SeasonGuide = {
  steps: SeasonStep[];
  done: number;
  /** The first step still open, null when every step is done. */
  next: SeasonStepId | null;
  /** True when every step is done and nothing else blocks a prize (account age, one prize per person). */
  eligible: boolean;
};

export function seasonGuide(mine: ContestMine | null, minSells = CONTEST_MIN_SELLS): SeasonGuide {
  const trades = mine?.trades ?? 0;
  const sells = mine?.sells ?? 0;
  const entered = trades > 0;
  const steps: SeasonStep[] = [
    {
      id: "enter",
      title: "Make a paper trade this week",
      detail: entered ? "You're on the board. Every paper trade is copied into this week's $10,000 contest book." : "Buy any coin on Paper. It's free, automatic, and starts your contest book.",
      done: entered,
      progress: "",
    },
    {
      id: "close",
      title: `Close ${minSells} trades`,
      detail: `Sell ${minSells} times this week to qualify. Selling a coin you bought before Monday doesn't count.`,
      done: sells >= minSells,
      progress: `${Math.min(sells, minSells)} of ${minSells}`,
    },
    {
      id: "profit",
      title: "Finish the week up",
      detail: entered ? (mine && mine.pnl > 0 ? "You're up right now. Open positions count at market price." : "You're not up yet. Open positions count at market price, so a bad bag shows.") : "Prizes go to traders who end the week above $10,000.",
      done: entered && Boolean(mine && mine.pnl > 0),
      progress: "",
    },
    {
      id: "visible",
      title: "Stay visible on the board",
      detail: mine?.hidden ? "You're hidden, so you can't win. Turn the leaderboard back on in Settings." : "Hidden traders are left off the board and can't take a prize.",
      done: entered && !mine?.hidden,
      progress: "",
    },
  ];
  const done = steps.filter((step) => step.done).length;
  return { steps, done, next: steps.find((step) => !step.done)?.id ?? null, eligible: done === steps.length && !mine?.block };
}

/** Plain tips shown under the checklist. */
export const SEASON_TIPS = [
  "Position size is the whole game: a few steady wins beat one all-in that goes to zero.",
  "A coin can take at most 5% of its pool's liquidity in your contest book, so tiny pools can't be farmed.",
  "Check the rug score before you buy. A rugged coin held at the bell still counts against you.",
  "Closing a winner locks it in. Open positions move until Sunday 23:59 UTC.",
] as const;
