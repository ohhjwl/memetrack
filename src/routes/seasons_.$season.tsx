import { createFileRoute, Link } from "@tanstack/react-router";
import { Countdown, PrizeTable, SeasonShell, Standings } from "@/components/season-public";
import { placeLabel, weekLabel } from "@/lib/contest-core";
import { getSeason } from "@/lib/season";
import { cleanCardParam, seasonCardImagePath, seasonCardText } from "@/lib/season-card-core";
import { prizeText, seasonTitle } from "@/lib/season-core";
import { cn } from "@/lib/utils";

/** One season's public standings: live for this week, final for a finished one. `/seasons/12` or `/seasons/2026-12-07`. */
export const Route = createFileRoute("/seasons_/$season")({
  validateSearch: (search: Record<string, unknown>): { t?: string } => {
    const t = cleanCardParam(search.t);
    return t ? { t } : {};
  },
  loaderDeps: ({ search }) => ({ t: search.t ?? "" }),
  loader: ({ params, deps }) => getSeason({ data: { season: params.season, t: deps.t } }),
  head: ({ loaderData }) => {
    const found = loaderData && loaderData.state !== "none";
    const name = found ? seasonTitle(loaderData.week) : "Season";
    const winner = loaderData?.rows.find((row) => row.place === 1);
    const title = found
      ? loaderData.state === "final"
        ? `${name} final standings · MemeTrack`
        : `${name} live standings · MemeTrack`
      : "Season not found · MemeTrack";
    const description = found
      ? loaderData.state === "final"
        ? `${weekLabel(loaderData.week)}: ${loaderData.entrants} paper traders.${winner ? ` Won by ${winner.name}${winner.prize || winner.reward ? ` (${prizeText({ planDays: winner.prize, reward: winner.reward })})` : ""}.` : ""}`
        : `${weekLabel(loaderData.week)}: ${loaderData.entrants} paper traders and counting. Everyone starts with $10,000.`
      : "Weekly paper-trading seasons on MemeTrack.";
    const url = found ? `${loaderData.origin}/seasons/${loaderData.season || loaderData.week}` : undefined;
    // A shared result (?t=<board id>) previews as that trader's season card; the server only fills `card` for visible traders.
    const card = loaderData && found ? loaderData.card : null;
    const image = card && loaderData ? `${loaderData.origin}${seasonCardImagePath(card.id, card.season || card.week)}` : "";
    const cardTitle = card && loaderData ? `${card.name} · ${seasonTitle(loaderData.week)} on MemeTrack` : title;
    return {
      meta: [
        { title: cardTitle },
        { name: "description", content: card ? seasonCardText(card) : description },
        { property: "og:title", content: cardTitle },
        { property: "og:description", content: card ? seasonCardText(card) : description },
        ...(url ? [{ property: "og:url", content: url }] : []),
        ...(image
          ? [
              { property: "og:image", content: image },
              { property: "og:image:width", content: "1200" },
              { property: "og:image:height", content: "630" },
              { name: "twitter:card", content: "summary_large_image" },
              { name: "twitter:image", content: image },
              { name: "share-card", content: "own" },
            ]
          : []),
        { name: "twitter:title", content: cardTitle },
        { name: "twitter:description", content: card ? seasonCardText(card) : description },
        ...(found ? [] : [{ name: "robots", content: "noindex" }]),
      ],
      links: url ? [{ rel: "canonical", href: url }] : [],
    };
  },
  component: SeasonPage,
});

function SeasonPage() {
  const season = Route.useLoaderData();
  if (season.state === "none") {
    return (
      <SeasonShell>
        <div className="landing-card mt-10 p-6 sm:p-8">
          <h1 className="font-display text-[2rem] font-bold leading-tight tracking-[-0.03em]">No season here</h1>
          <p className="mt-2 text-sm leading-relaxed text-white/60">This season hasn&apos;t started, had no traders, or the link is wrong.</p>
          <Link to="/seasons" className="mt-4 inline-block text-sm font-semibold text-hot hover:underline">
            See all seasons
          </Link>
        </div>
      </SeasonShell>
    );
  }
  const live = season.state === "live";
  const podium = season.rows.filter((row) => row.place > 0 && row.place <= 3).sort((a, b) => a.place - b.place);
  const prev = season.season > 1 ? season.season - 1 : 0;
  const next = season.season && season.season < season.latest ? season.season + 1 : 0;

  return (
    <SeasonShell>
      <header className="mt-8">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-hot">{live ? "Live season" : "Final standings"}</p>
        <h1 className="mt-1 font-display text-[2rem] font-bold leading-tight tracking-[-0.03em] sm:text-[2.5rem]">{seasonTitle(season.week)}</h1>
        <p className="mt-1 text-sm text-white/60">
          {weekLabel(season.week)} · {live ? <Countdown endsAt={season.endsAt} /> : "finished"} · {season.entrants}{" "}
          {season.entrants === 1 ? "trader" : "traders"}
        </p>
        <nav aria-label="Seasons" className="mt-3 flex gap-1.5">
          {prev ? (
            <Link to="/seasons/$season" params={{ season: String(prev) }} className="rounded-full border border-white/15 px-3 py-1 text-xs font-semibold text-white/75 hover:bg-white/5">
              ← Season {prev}
            </Link>
          ) : null}
          {next ? (
            <Link to="/seasons/$season" params={{ season: String(next) }} className="rounded-full border border-white/15 px-3 py-1 text-xs font-semibold text-white/75 hover:bg-white/5">
              Season {next} →
            </Link>
          ) : null}
        </nav>
      </header>

      {!live && podium.length ? (
        <section className="mt-5 grid gap-2 sm:grid-cols-3" aria-label="Podium">
          {podium.map((row) => (
            <div
              key={row.place}
              className={cn(
                "rounded-2xl px-4 py-3 ring-1 ring-inset",
                row.place === 1 ? "bg-hot/10 ring-hot/30" : "bg-white/[0.04] ring-white/10",
              )}
            >
              <p className={cn("text-xs font-semibold", row.place === 1 ? "text-hot" : "text-white/55")}>{placeLabel(row.place)} place</p>
              {row.id ? (
                <Link to="/s/$id" params={{ id: row.id }} className="mt-0.5 block truncate text-base font-semibold hover:underline">
                  {row.name}
                </Link>
              ) : (
                <p className="mt-0.5 truncate text-base font-medium text-white/55">{row.name}</p>
              )}
              <p className={cn("text-sm font-semibold tabular-nums", row.pnl >= 0 ? "text-up" : "text-down")}>
                {row.pnl >= 0 ? "+" : "-"}${Math.abs(row.pnl).toLocaleString("en-US", { maximumFractionDigits: 0 })}
              </p>
              {row.prize || row.reward ? <p className="mt-1 text-[11px] text-white/55">Won {prizeText({ planDays: row.prize, reward: row.reward })}</p> : null}
            </div>
          ))}
        </section>
      ) : (
        <section className="mt-5" aria-label="Prizes">
          <PrizeTable prizes={season.prizes} final={!live} />
        </section>
      )}

      <Standings
        rows={season.rows}
        title={live ? "Live standings" : "Final standings"}
        empty={live ? "No one has traded this week yet." : "No standings were kept for this season."}
      />
    </SeasonShell>
  );
}
