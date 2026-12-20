import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { ExternalLink, Link2, Trophy } from "lucide-react";
import { ShareCardButton } from "@/components/share-card";
import { getContest, type Contest } from "@/lib/contest";
import {
  CONTEST_MIN_ACCOUNT_DAYS,
  CONTEST_START_CASH,
  CONTEST_MAX_LIQUIDITY_SHARE,
  blockMessage,
  placeLabel,
  timeLeft,
  weekLabel,
} from "@/lib/contest-core";
import { SEASON_TIPS, seasonGuide } from "@/lib/season-guide-core";
import { prizeChip, prizeSummary, prizeText, seasonPath, seasonTitle, trophyLine } from "@/lib/season-core";
import { cn, pnl } from "@/lib/utils";

const SEEN_WIN = "mt-contest-win-seen";

/** Loads the weekly contest and refreshes it every minute. Tells a winner once about their prize. */
export function useContest(ready: boolean) {
  const load = useServerFn(getContest);
  const [contest, setContest] = useState<Contest | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const ask = useRef(0);

  const refresh = useCallback(() => {
    if (!ready) return;
    const ticket = ++ask.current;
    setLoading(true);
    void load()
      .then((next) => {
        if (ticket !== ask.current) return;
        setContest(next);
        setError("");
        const win = next.myLastWin;
        if (win) {
          let seen = "";
          try {
            seen = localStorage.getItem(SEEN_WIN) ?? "";
          } catch {
            /* storage blocked */
          }
          if (seen !== win.week) {
            try {
              localStorage.setItem(SEEN_WIN, win.week);
            } catch {
              /* storage blocked */
            }
            toast(`You finished ${placeLabel(win.place)} in ${seasonTitle(win.week)}`, {
              description: prizeNote(win.prize, win.appliedAs, win.reward, win.rewardStatus),
              duration: 10_000,
            });
          }
        }
      })
      .catch(() => {
        if (ticket === ask.current) setError("Couldn't load the contest. Try again in a moment.");
      })
      .finally(() => {
        if (ticket === ask.current) setLoading(false);
      });
  }, [load, ready]);

  useEffect(() => {
    refresh();
    if (!ready) return;
    const id = globalThis.setInterval(refresh, 60_000);
    return () => globalThis.clearInterval(id);
  }, [refresh, ready]);

  return { contest, loading, error, refresh };
}

function daysNote(days: number, appliedAs: string) {
  if (!days) return "";
  if (appliedAs === "credit") return `${days} plan days, taken off your next card invoice.`;
  if (appliedAs === "none") return "You already have open access, so there were no plan days to add.";
  if (appliedAs === "days") return `${days} plan days were added to your account.`;
  return `${days} plan days are on the way.`;
}

function prizeNote(days: number, appliedAs: string, reward = "", rewardStatus = "") {
  const rewardNote = !reward
    ? ""
    : rewardStatus === "sent"
      ? `${reward} has been sent to you.`
      : rewardStatus === "void"
        ? ""
        : `${reward} will be sent to the first wallet saved on your account.`;
  return [daysNote(days, appliedAs), rewardNote].filter(Boolean).join(" ");
}

function copyLink(path: string) {
  const url = `${globalThis.location?.origin ?? "https://www.memetrack.lol"}${path}`;
  void navigator.clipboard
    ?.writeText(url)
    .then(() => toast("Season link copied"))
    .catch(() => toast("Couldn't copy the link"));
}

/** Ticks every 30 seconds so the countdown stays live without refetching. */
function useNow(on: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const id = globalThis.setInterval(() => setNow(Date.now()), 30_000);
    return () => globalThis.clearInterval(id);
  }, [on]);
  return now;
}

function signedPct(value: number) {
  return `${value >= 0 ? "+" : ""}${value.toFixed(Math.abs(value) >= 100 ? 0 : 1)}%`;
}

const MEDAL = ["bg-[#d4af37]/15 text-[#d4af37]", "bg-fg/10 text-fg", "bg-[#c07a46]/15 text-[#c07a46]"];

function PlaceBadge({ place }: { place: number }) {
  return (
    <span
      className={cn(
        "grid size-7 shrink-0 place-items-center rounded-full text-[11px] font-semibold tabular-nums",
        place <= 3 ? MEDAL[place - 1] : "text-faint",
      )}
      aria-label={`Place ${place}`}
    >
      {place}
    </span>
  );
}

/** One-line banner above the Traders board that opens the full contest view. */
export function ContestStrip({ contest, onOpen }: { contest: Contest | null; onOpen: () => void }) {
  const now = useNow(contest != null);
  if (!contest) return null;
  const mine = contest.mine;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-center gap-2 border-b border-line px-3 py-2 text-left text-[11px] hover:bg-raise"
    >
      <Trophy className="size-3.5 shrink-0 text-up" aria-hidden />
      <span className="shrink-0 whitespace-nowrap font-semibold text-fg">{seasonTitle(contest.week)}</span>
      <span className="shrink-0 whitespace-nowrap text-faint">{timeLeft(contest.endsAt - now)}</span>
      <span className="ml-auto min-w-0 truncate text-muted">{mine?.rank ? `You're #${mine.rank}` : prizeSummary(contest.prizes)}</span>
    </button>
  );
}

export function ContestDesk({
  contest,
  loading,
  error,
  onClose,
  onOpenTrader,
}: {
  contest: Contest | null;
  loading: boolean;
  error: string;
  onClose: () => void;
  onOpenTrader: (id: string) => void;
}) {
  const now = useNow(contest != null);
  const mine = contest?.mine ?? null;
  const ownRowShown = Boolean(mine?.rank && contest?.rows.some((row) => row.me));

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-6">
      <div className="mx-auto flex max-w-3xl flex-col gap-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="eyebrow text-hot">Leaderboard season · weekly</p>
            <h2 className="font-display text-[1.625rem] font-bold leading-tight tracking-[-0.03em]">
              {contest ? seasonTitle(contest.week) : "Weekly contest"}
            </h2>
            <p className="text-sm text-muted">
              Every Monday the board resets and everyone starts with ${CONTEST_START_CASH.toLocaleString()} of contest cash. Best paper
              P&amp;L by Sunday night (UTC) takes the season.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {contest ? (
              <>
                <a
                  href={seasonPath(contest.week)}
                  target="_blank"
                  rel="noreferrer"
                  className="tap hidden h-8 items-center gap-1.5 rounded-full border border-line px-3 text-sm font-medium text-muted hover:bg-raise hover:text-fg sm:inline-flex"
                >
                  <ExternalLink className="size-3.5" aria-hidden />
                  Public page
                </a>
                <button
                  type="button"
                  onClick={() => copyLink(seasonPath(contest.week))}
                  aria-label="Copy season link"
                  className="tap grid size-8 place-items-center rounded-full border border-line text-muted hover:bg-raise hover:text-fg"
                >
                  <Link2 className="size-3.5" aria-hidden />
                </button>
              </>
            ) : null}
            <button
              type="button"
              className="h-8 shrink-0 rounded-full border border-line px-3.5 text-sm font-medium text-muted hover:bg-raise hover:text-fg"
              onClick={onClose}
            >
              Done
            </button>
          </div>
        </div>

        {!contest ? (
          loading || !error ? (
            <div className="h-40 animate-pulse rounded-2xl bg-raise" />
          ) : (
            <p className="rounded-2xl border border-line bg-panel px-4 py-6 text-sm text-muted">{error}</p>
          )
        ) : (
          <>
            {contest.myLastWin ? (
              <div className="flex items-center gap-3 rounded-2xl border border-up/30 bg-up/10 px-4 py-3 text-sm">
                <Trophy className="size-5 shrink-0 text-up" aria-hidden />
                <p className="min-w-0">
                  <span className="font-semibold text-fg">
                    You finished {placeLabel(contest.myLastWin.place)} in {seasonTitle(contest.myLastWin.week)}.
                  </span>{" "}
                  <span className="text-muted">
                    {prizeNote(contest.myLastWin.prize, contest.myLastWin.appliedAs, contest.myLastWin.reward, contest.myLastWin.rewardStatus)}
                  </span>
                </p>
              </div>
            ) : null}

            <section className="grid gap-2 sm:grid-cols-3" aria-label="This week">
              <div className="rounded-2xl border border-line bg-panel p-4">
                <p className="eyebrow text-faint">{seasonTitle(contest.week)}</p>
                <p className="mt-1 text-sm font-semibold">{weekLabel(contest.week)}</p>
                <p className="mt-0.5 text-xs text-muted" aria-live="polite">
                  {timeLeft(contest.endsAt - now)} · {contest.entrants} {contest.entrants === 1 ? "trader" : "traders"}
                </p>
              </div>
              <div className="rounded-2xl border border-line bg-panel p-4">
                <p className="eyebrow text-faint">Prizes</p>
                {contest.prizes.length === 0 ? (
                  <p className="mt-1 text-xs text-muted">No prizes this season. Bragging rights only.</p>
                ) : (
                  <ul className="mt-1 space-y-0.5 text-sm">
                    {contest.prizes.map((prize) => (
                      <li key={prize.place} className="flex items-center justify-between gap-2">
                        <span className="text-muted">{placeLabel(prize.place)}</span>
                        <span className="truncate text-right font-semibold tabular-nums">{prizeText(prize)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="rounded-2xl border border-line bg-panel p-4">
                <p className="eyebrow text-faint">You</p>
                {mine ? (
                  <>
                    <p className={cn("mt-1 text-lg font-semibold tabular-nums", mine.pnl >= 0 ? "text-up" : "text-down")}>
                      {pnl(mine.pnl)} <span className="text-xs font-medium text-faint">{signedPct(mine.returnPct)}</span>
                    </p>
                    <p className="text-xs text-muted">
                      {mine.hidden ? "Hidden" : mine.rank ? `Rank ${mine.rank}` : "Not ranked"} · {mine.sells} closed{" "}
                      {mine.sells === 1 ? "trade" : "trades"}
                    </p>
                  </>
                ) : (
                  <p className="mt-1 text-xs leading-relaxed text-muted">
                    Make a paper trade this week to enter. It's automatic and free.
                  </p>
                )}
              </div>
            </section>

            <SeasonGuideCard mine={mine} onTrade={onClose} />

            {mine?.block ? (
              <p className="rounded-xl border border-line bg-raise px-3 py-2 text-xs text-muted" role="status">
                {blockMessage(mine.block, mine.sells)}
              </p>
            ) : null}

            <section className="overflow-hidden rounded-2xl border border-line bg-panel" aria-labelledby="contest-board">
              <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
                <h3 id="contest-board" className="text-sm font-semibold tracking-tight">
                  Standings
                </h3>
                <span className="text-[11px] text-faint">Open positions marked to market · updates every minute</span>
              </div>
              {contest.rows.length === 0 ? (
                <p className="px-4 py-6 text-sm text-muted">
                  No one has traded this week yet. Your next paper trade puts you on the board.
                </p>
              ) : (
                <ol>
                  {contest.rows.map((row) => (
                    <li key={row.id}>
                      <button
                        type="button"
                        onClick={() => onOpenTrader(row.id)}
                        className={cn(
                          "flex w-full items-center gap-3 border-b border-line/60 px-4 py-2.5 text-left hover:bg-raise focus-visible:bg-raise",
                          row.me && "bg-raise/60",
                        )}
                      >
                        <PlaceBadge place={row.rank} />
                        <span className="min-w-0 flex-1">
                          <span className="flex min-w-0 items-center gap-1.5">
                            <span className="truncate text-[13px] font-medium">{row.name}</span>
                            {row.me ? <span className="shrink-0 rounded-full bg-chip px-1.5 text-[10px] font-semibold text-muted">You</span> : null}
                          </span>
                          <span className="text-[11px] tabular-nums text-faint">
                            {row.trades} {row.trades === 1 ? "trade" : "trades"}
                            {row.winRate != null ? ` · ${row.winRate}% wins` : ""}
                          </span>
                        </span>
                        {row.place ? (
                          <span className="hidden shrink-0 rounded-full bg-up/10 px-2 py-0.5 text-[10px] font-semibold text-up sm:inline">
                            {prizeChip(row.prize, row.reward)}
                          </span>
                        ) : null}
                        <span className="shrink-0 text-right tabular-nums">
                          <span className={cn("block text-[13px] font-semibold", row.pnl >= 0 ? "text-up" : "text-down")}>{pnl(row.pnl)}</span>
                          <span className="block text-[11px] text-faint">{signedPct(row.returnPct)}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
              )}
              {mine && !ownRowShown ? (
                <div className="flex items-center gap-3 px-4 py-2.5 text-xs">
                  <span className="font-semibold text-fg">You</span>
                  <span className="min-w-0 flex-1 truncate text-faint">
                    {mine.hidden ? "Hidden from the board" : mine.rank ? `Rank ${mine.rank}` : "Not ranked yet"}
                  </span>
                  <span className={cn("font-semibold tabular-nums", mine.pnl >= 0 ? "text-up" : "text-down")}>{pnl(mine.pnl)}</span>
                </div>
              ) : null}
            </section>

            <section className="rounded-2xl border border-line bg-panel" aria-labelledby="contest-history">
              <h3 id="contest-history" className="border-b border-line px-4 py-3 text-sm font-semibold tracking-tight">
                Past seasons
              </h3>
              {contest.history.length === 0 ? (
                <p className="px-4 py-5 text-sm text-muted">No finished season has winners yet. They show up here when a season ends.</p>
              ) : (
                <ul>
                  {contest.history.map((week) => (
                    <li key={week.week} className="border-b border-line/60 px-4 py-3 last:border-b-0">
                      <p className="flex items-center justify-between gap-2 text-xs">
                        <a href={seasonPath(week.week)} target="_blank" rel="noreferrer" className="font-semibold text-fg hover:underline">
                          {seasonTitle(week.week)} <span className="font-normal text-faint">· {weekLabel(week.week)}</span>
                        </a>
                        <span className="text-faint">
                          {week.entrants} {week.entrants === 1 ? "trader" : "traders"}
                        </span>
                      </p>
                      {week.winners.length === 0 ? (
                        <p className="mt-1 text-xs text-muted">No one qualified for a prize.</p>
                      ) : (
                        <ol className="mt-2 space-y-1.5">
                          {week.winners.map((winner) => (
                            <li key={winner.place} className="flex items-center gap-2.5 text-[13px]">
                              <PlaceBadge place={winner.place} />
                              {winner.id ? (
                                <button
                                  type="button"
                                  onClick={() => onOpenTrader(winner.id)}
                                  className="min-w-0 truncate text-left font-medium hover:underline"
                                >
                                  {winner.name}
                                </button>
                              ) : (
                                <span className="min-w-0 truncate text-muted">{winner.name}</span>
                              )}
                              {winner.me ? <span className="shrink-0 rounded-full bg-chip px-1.5 text-[10px] font-semibold text-muted">You</span> : null}
                              <span className="ml-auto shrink-0 text-[11px] text-faint">{prizeChip(winner.prize, winner.reward)}</span>
                              <span className={cn("w-24 shrink-0 text-right font-semibold tabular-nums", winner.pnl >= 0 ? "text-up" : "text-down")}>
                                {pnl(winner.pnl)}
                              </span>
                            </li>
                          ))}
                        </ol>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <MySeasons contest={contest} />
            <HallOfFame rows={contest.hallOfFame} onOpenTrader={onOpenTrader} />

            <details className="rounded-2xl border border-line bg-panel px-4 py-3 text-xs leading-relaxed text-muted">
              <summary className="cursor-pointer text-sm font-semibold text-fg">How it works</summary>
              <ul className="mt-2 list-disc space-y-1 pl-4">
                <li>
                  The week runs Monday 00:00 to Sunday 23:59 UTC. Every paper trade you make is copied into a separate $
                  {CONTEST_START_CASH.toLocaleString()} contest book for that week, at the price our server checks, not the one your browser shows.
                </li>
                <li>Only trades made this week count. Selling a coin you bought before Monday doesn't change your contest score.</li>
                <li>
                  One coin can take at most {Math.round(CONTEST_MAX_LIQUIDITY_SHARE * 100)}% of its pool's liquidity in your contest book, so a $2,000 pool
                  allows a $100 position. Bigger buys still fill on paper; only that much counts for the contest.
                </li>
                <li>Your score is contest cash plus open positions at market price, minus $10,000. Holding a loser doesn't hide it.</li>
                <li>
                  To win a prize: close at least {contest.minSells} paper trades in the week, finish up, be visible on the leaderboard, and have an
                  account at least {CONTEST_MIN_ACCOUNT_DAYS} days old. One prize per person.
                </li>
                <li>Resetting your paper account doesn't restart the week's contest.</li>
                <li>
                  Prize days are added to your plan. If you pay by card, they come off your next invoice instead. They stack with any plan you buy later.
                </li>
                <li>Any other prize shown for a place (for example SOL) is sent by hand to the first wallet saved on the winner's account.</li>
                <li>Each week is a numbered season. Final standings stay public on the seasons page, and podium finishes count toward the hall of fame.</li>
              </ul>
            </details>
          </>
        )}
      </div>
    </div>
  );
}

const GUIDE_OPEN_KEY = "mt-season-guide";

/** Four-step checklist for winning this week's season, from your standing. Collapses once you've seen it. */
function SeasonGuideCard({ mine, onTrade }: { mine: Contest["mine"]; onTrade: () => void }) {
  const guide = seasonGuide(mine);
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(GUIDE_OPEN_KEY) !== "closed";
    } catch {
      return true;
    }
  });
  function toggle() {
    const next = !open;
    setOpen(next);
    try {
      localStorage.setItem(GUIDE_OPEN_KEY, next ? "open" : "closed");
    } catch {
      /* storage blocked */
    }
  }
  return (
    <section className="rounded-2xl border border-line bg-panel" aria-labelledby="season-guide">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls="season-guide-body"
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
      >
        <span>
          <span id="season-guide" className="block text-sm font-semibold tracking-tight">
            {guide.eligible ? "You're prize-eligible" : "How to win this season"}
          </span>
          <span className="block text-xs text-faint">
            {guide.done} of {guide.steps.length} steps done{guide.eligible ? ". Stay up until Sunday night." : ""}
          </span>
        </span>
        <span aria-hidden className="text-faint">
          {open ? "−" : "+"}
        </span>
      </button>
      {open ? (
        <div id="season-guide-body" className="border-t border-line px-4 py-3">
          <ol className="space-y-2.5">
            {guide.steps.map((step) => (
              <li key={step.id} className="flex items-start gap-3">
                <span
                  aria-hidden
                  className={cn(
                    "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-bold",
                    step.done ? "bg-up text-bg" : step.id === guide.next ? "bg-hot text-bg" : "border border-line text-faint",
                  )}
                >
                  {step.done ? "✓" : ""}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={cn("block text-sm font-medium", step.done && "text-muted")}>
                    {step.title}
                    {step.progress ? <span className="ml-2 text-xs font-semibold tabular-nums text-faint">{step.progress}</span> : null}
                    <span className="sr-only">{step.done ? " (done)" : ""}</span>
                  </span>
                  <span className="block text-xs leading-relaxed text-muted">{step.detail}</span>
                </span>
              </li>
            ))}
          </ol>
          <ul className="mt-3 list-disc space-y-1 border-t border-line/60 pl-4 pt-3 text-xs leading-relaxed text-muted">
            {SEASON_TIPS.map((tip) => (
              <li key={tip}>{tip}</li>
            ))}
          </ul>
          {!guide.eligible ? (
            <button type="button" onClick={onTrade} className="mt-3 h-9 rounded-full bg-hot px-4 text-sm font-semibold text-bg hover:opacity-90">
              Go paper trade
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function MySeasons({ contest }: { contest: Contest }) {
  const list = contest.mySeasons;
  const line = trophyLine(contest.trophies);
  return (
    <section className="rounded-2xl border border-line bg-panel" aria-labelledby="my-seasons">
      <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
        <h3 id="my-seasons" className="text-sm font-semibold tracking-tight">
          Your seasons
        </h3>
        {contest.trophies && contest.trophies.seasons > 0 ? (
          <span className="flex items-center gap-2 text-[11px] tabular-nums text-faint">
            <Medals gold={contest.trophies.gold} silver={contest.trophies.silver} bronze={contest.trophies.bronze} />
            {contest.trophies.bestRank ? `Best #${contest.trophies.bestRank}` : ""}
          </span>
        ) : null}
      </div>
      {list.length === 0 ? (
        <p className="px-4 py-5 text-sm text-muted">Your finished seasons show up here, with your final rank each week.</p>
      ) : (
        <>
          {line ? <p className="border-b border-line/60 px-4 py-2 text-xs font-medium text-hot">{line}</p> : null}
          <ol>
            {list.slice(0, 8).map((item) => (
              <li key={item.week} className="flex items-center gap-3 border-b border-line/60 px-4 py-2 text-[13px] last:border-b-0">
                <a href={seasonPath(item.week)} target="_blank" rel="noreferrer" className="w-24 shrink-0 font-medium hover:underline">
                  {seasonTitle(item.week)}
                </a>
                <span className="min-w-0 flex-1 truncate text-xs text-faint">
                  #{item.rank} of {item.entrants} · {item.sells} closed
                </span>
                <ShareCardButton target={{ kind: "season", week: item.week, season: item.season }} label="Share" className="h-7 shrink-0 px-2.5" />
                {item.place ? (
                  <span className="shrink-0 rounded-full bg-up/10 px-2 py-0.5 text-[10px] font-semibold text-up">{placeLabel(item.place)}</span>
                ) : null}
                <span className={cn("w-24 shrink-0 text-right font-semibold tabular-nums", item.pnl >= 0 ? "text-up" : "text-down")}>
                  {pnl(item.pnl)}
                </span>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}

export function Medals({ gold, silver, bronze }: { gold: number; silver: number; bronze: number }) {
  const items = [
    { n: gold, label: "gold", cls: MEDAL[0] },
    { n: silver, label: "silver", cls: MEDAL[1] },
    { n: bronze, label: "bronze", cls: MEDAL[2] },
  ];
  return (
    <span className="inline-flex items-center gap-1" aria-label={`${gold} gold, ${silver} silver, ${bronze} bronze`}>
      {items.map((item) => (
        <span key={item.label} className={cn("inline-flex h-5 min-w-5 items-center justify-center gap-0.5 rounded-full px-1.5 text-[10px] font-semibold tabular-nums", item.n ? item.cls : "bg-raise text-faint")}>
          <Trophy className="size-2.5" aria-hidden />
          {item.n}
        </span>
      ))}
    </span>
  );
}

function HallOfFame({ rows, onOpenTrader }: { rows: Contest["hallOfFame"]; onOpenTrader: (id: string) => void }) {
  return (
    <section className="rounded-2xl border border-line bg-panel" aria-labelledby="hall-of-fame">
      <h3 id="hall-of-fame" className="border-b border-line px-4 py-3 text-sm font-semibold tracking-tight">
        Hall of fame
      </h3>
      {rows.length === 0 ? (
        <p className="px-4 py-5 text-sm text-muted">Podium finishers from every season land here.</p>
      ) : (
        <ol>
          {rows.map((row) => (
            <li key={row.id}>
              <button
                type="button"
                onClick={() => onOpenTrader(row.id)}
                className={cn("flex w-full items-center gap-3 border-b border-line/60 px-4 py-2.5 text-left last:border-b-0 hover:bg-raise", row.me && "bg-raise/60")}
              >
                <PlaceBadge place={row.rank} />
                <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{row.name}</span>
                <Medals gold={row.gold} silver={row.silver} bronze={row.bronze} />
              </button>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
