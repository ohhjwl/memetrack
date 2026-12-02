import { createFileRoute, Link } from "@tanstack/react-router";
import { LogoMark } from "@/components/logo";
import { SignedIn, SignedOut } from "@/lib/auth/gates";
import { getPublicShare } from "@/lib/share";
import { imageVersion, ordinalRank, shareImagePath, sharePath, signedPct, signedUsd } from "@/lib/share-card-core";

/** Public page behind a shared results link. Its tags make X show the big image card. */
export const Route = createFileRoute("/s/$id")({
  loader: ({ params }) => getPublicShare({ data: params.id }),
  head: ({ loaderData, params }) => {
    const stats = loaderData?.stats;
    const origin = loaderData?.origin ?? "https://www.memetrack.lol";
    const found = Boolean(stats?.found);
    const title = found && stats ? `${stats.name}: ${signedPct(stats.returnPct)} paper P&L on MemeTrack` : "MemeTrack";
    const description =
      found && stats
        ? [
            stats.rank ? `Rank ${ordinalRank(stats.rank)} of ${stats.ranked} on the paper-trading board.` : "",
            stats.best && stats.best.pnl > 0 ? `Best trade $${stats.best.symbol} ${signedPct(stats.best.pct)}.` : "",
            "Paper trades priced by the server from live quotes.",
          ]
            .filter(Boolean)
            .join(" ")
        : "Track memecoins, paper trade, and climb the board.";
    const image = `${origin}${shareImagePath(params.id, imageVersion())}`;
    const url = `${origin}${sharePath(params.id)}`;
    return {
      meta: [
        { title },
        // Tells the head middleware to keep these share tags instead of the site default.
        { name: "share-card", content: "own" },
        { name: "description", content: description },
        { property: "og:type", content: "website" },
        { property: "og:site_name", content: "MemeTrack" },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:url", content: url },
        { property: "og:image", content: image },
        { property: "og:image:width", content: "1200" },
        { property: "og:image:height", content: "630" },
        { property: "og:image:alt", content: found ? `${stats?.name}'s MemeTrack paper trading results` : "MemeTrack" },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:title", content: title },
        { name: "twitter:description", content: description },
        { name: "twitter:image", content: image },
        // Hidden or missing traders: keep the page out of search results.
        ...(found ? [] : [{ name: "robots", content: "noindex" }]),
      ],
    };
  },
  component: SharePage,
});

function SharePage() {
  const { stats } = Route.useLoaderData();
  const { id } = Route.useParams();
  const up = stats.pnl >= 0;

  return (
    <div className="landing flex min-h-dvh flex-col items-center px-4 py-8 sm:py-12">
      <div className="landing-stars" />
      <div className="landing-glow" />
      <div className="relative z-10 w-full max-w-3xl">
        <Link to="/" className="inline-flex items-center gap-2 text-sm font-semibold tracking-tight">
          <LogoMark size={24} className="shrink-0" />
          MemeTrack
        </Link>

        {stats.found ? (
          <>
            <h1 className="mt-8 font-display text-[2rem] font-bold leading-tight tracking-[-0.03em] sm:text-[2.5rem]">
              {stats.name}&apos;s paper results
            </h1>
            <p className="mt-1 text-sm text-white/60">
              <span className={up ? "text-up" : "text-down"}>
                {signedPct(stats.returnPct)} ({signedUsd(stats.pnl)})
              </span>{" "}
              on $10,000 of paper cash{stats.rank ? `, ranked ${ordinalRank(stats.rank)} of ${stats.ranked}` : ""}.
            </p>
            <img
              src={shareImagePath(id, imageVersion())}
              alt={`${stats.name}'s MemeTrack paper trading results`}
              width={1200}
              height={630}
              className="mt-6 h-auto w-full rounded-2xl shadow-pop ring-1 ring-white/10"
            />
            <p className="mt-3 text-xs leading-relaxed text-white/45">
              Paper trades on MemeTrack, priced by the server from live DexScreener quotes. No real money, not financial advice.
            </p>
          </>
        ) : (
          <div className="landing-card mt-10 p-6 sm:p-8">
            <h1 className="font-display text-[2rem] font-bold leading-tight tracking-[-0.03em]">These results are private</h1>
            <p className="mt-2 text-sm leading-relaxed text-white/60">
              This trader hid themselves from the leaderboard, or the link is wrong. Their results aren&apos;t shown.
            </p>
          </div>
        )}

        <div className="mt-8 flex flex-wrap gap-2.5">
          <SignedOut>
            <Link to="/login" className="rounded-full bg-white px-4 py-2.5 text-sm font-semibold text-black">
              Start paper trading free
            </Link>
          </SignedOut>
          <SignedIn>
            {stats.found ? (
              <a href={`/app?trader=${id}`} className="rounded-full bg-white px-4 py-2.5 text-sm font-semibold text-black">
                View full profile
              </a>
            ) : (
              <Link to="/app" className="rounded-full bg-white px-4 py-2.5 text-sm font-semibold text-black">
                Open the desk
              </Link>
            )}
          </SignedIn>
          <Link to="/" className="rounded-full border border-white/20 px-4 py-2.5 text-sm font-semibold text-white/85 hover:bg-white/5">
            What is MemeTrack?
          </Link>
        </div>
      </div>
    </div>
  );
}
