import { createFileRoute, Link } from "@tanstack/react-router";
import { Countdown, FameList, PrizeTable, SeasonShell, Standings, usdSigned } from "@/components/season-public";
import { placeLabel, weekLabel } from "@/lib/contest-core";
import { getSeasons } from "@/lib/season";
import { prizeChip, prizeSummary, seasonTitle } from "@/lib/season-core";

/** Public seasons page: the live weekly season, every finished one, and the hall of fame. */
export const Route = createFileRoute("/seasons")({
  loader: () => getSeasons(),
  head: ({ loaderData }) => {
    const current = loaderData?.current;
    const title = current ? `${seasonTitle(current.week)} · MemeTrack paper-trading leaderboard` : "MemeTrack seasons";
    const description = current
      ? `Weekly paper-trading seasons. Everyone starts Monday with $10,000. ${prizeSummary(current.prizes)}. ${current.entrants} traders this week.`
      : "Weekly paper-trading seasons on MemeTrack.";
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { name: "twitter:title", content: title },
        { name: "twitter:description", content: description },
      ],
    };
  },
  component: SeasonsPage,
});

function SeasonsPage() {
  const { current, past, hallOfFame } = Route.useLoaderData();
  return (
    <SeasonShell>
      <header className="mt-8">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-hot">Leaderboard seasons</p>
        <h1 className="mt-1 font-display text-[2rem] font-bold leading-tight tracking-[-0.03em] sm:text-[2.5rem]">{seasonTitle(current.week)} is live</h1>
        <p className="mt-1 text-sm text-white/60">
          {weekLabel(current.week)} · <Countdown endsAt={current.endsAt} /> · {current.entrants} {current.entrants === 1 ? "trader" : "traders"}. The board
          resets every Monday 00:00 UTC.
        </p>
      </header>

      <section className="mt-5 grid gap-2 sm:grid-cols-2" aria-label="This season">
        <PrizeTable prizes={current.prizes} />
        <div className="rounded-2xl bg-white/[0.04] px-4 py-3 ring-1 ring-inset ring-white/10">
          <p className="text-xs text-white/55">How to win</p>
          <p className="mt-1 text-sm leading-relaxed text-white/75">
            Best paper P&amp;L by Sunday night. Close 3+ trades, finish up, stay visible on the board. One prize per person.
          </p>
        </div>
      </section>

      <Standings rows={current.rows} title="Live standings" empty="No one has traded this week yet. The first paper trade puts you on the board." />

      <section className="mt-5 overflow-hidden rounded-2xl bg-white/[0.03] ring-1 ring-inset ring-white/10" aria-label="Past seasons">
        <h2 className="border-b border-white/10 px-4 py-3 text-sm font-semibold">Past seasons</h2>
        {past.length === 0 ? (
          <p className="px-4 py-5 text-sm text-white/55">No finished season has winners yet. They show up here when a season ends.</p>
        ) : (
          <ul>
            {past.map((week) => (
              <li key={week.week} className="border-t border-white/10 first:border-t-0">
                <Link to="/seasons/$season" params={{ season: String(week.season || week.week) }} className="block px-4 py-3 hover:bg-white/[0.04]">
                  <p className="flex items-center justify-between gap-2 text-sm">
                    <span className="font-semibold">
                      {seasonTitle(week.week)} <span className="font-normal text-white/45">· {weekLabel(week.week)}</span>
                    </span>
                    <span className="text-xs text-white/45">{week.entrants} traders</span>
                  </p>
                  {week.winners.length ? (
                    <ol className="mt-1.5 space-y-0.5">
                      {week.winners.slice(0, 3).map((winner) => (
                        <li key={winner.place} className="flex items-center gap-2 text-[13px]">
                          <span className="w-8 shrink-0 text-white/45">{placeLabel(winner.place)}</span>
                          <span className="min-w-0 flex-1 truncate">{winner.name}</span>
                          <span className="hidden shrink-0 text-[11px] text-white/45 sm:inline">{prizeChip(winner.prize, winner.reward)}</span>
                          <span className={winner.pnl >= 0 ? "w-20 shrink-0 text-right tabular-nums text-up" : "w-20 shrink-0 text-right tabular-nums text-down"}>
                            {usdSigned(winner.pnl)}
                          </span>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="mt-1 text-xs text-white/55">No one qualified for a prize.</p>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <FameList rows={hallOfFame} />
    </SeasonShell>
  );
}
