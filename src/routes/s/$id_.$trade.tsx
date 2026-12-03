import { createFileRoute, Link } from "@tanstack/react-router";
import { LogoMark } from "@/components/logo";
import { SignedIn, SignedOut } from "@/lib/auth/gates";
import { getPublicTrade } from "@/lib/share";
import {
  compactUsd,
  imageVersion,
  multipleText,
  priceUsd,
  sharePath,
  signedPct,
  signedUsd,
  tradeImagePath,
  tradePath,
} from "@/lib/share-card-core";

/**
 * Public page for one closed paper trade (no sign-in), with its own X preview
 * image. Not nested under the profile page, so it renders on its own.
 */
export const Route = createFileRoute("/s/$id_/$trade")({
  loader: ({ params }) => getPublicTrade({ data: { id: params.id, trade: params.trade } }),
  head: ({ loaderData, params }) => {
    const trade = loaderData?.trade;
    const origin = loaderData?.origin ?? "https://www.memetrack.lol";
    const found = Boolean(trade?.found);
    const multiple = trade && trade.multiple >= 1.5 ? ` (${multipleText(trade.multiple)})` : "";
    const title = found && trade ? `${trade.name} closed $${trade.symbol} for ${signedPct(trade.pct)}${multiple} on MemeTrack` : "MemeTrack";
    const description =
      found && trade
        ? [
            trade.entryMc > 0 && trade.exitMc > 0 ? `Bought at ${compactUsd(trade.entryMc)} MC, sold at ${compactUsd(trade.exitMc)}.` : "",
            `${signedUsd(trade.pnl)} on paper.`,
            "Priced by the server from live quotes.",
          ]
            .filter(Boolean)
            .join(" ")
        : "Track memecoins, paper trade, and climb the board.";
    const image = `${origin}${tradeImagePath(params.id, params.trade, imageVersion())}`;
    const url = `${origin}${tradePath(params.id, params.trade)}`;
    return {
      meta: [
        { title },
        { name: "share-card", content: "own" },
        { name: "description", content: description },
        { property: "og:type", content: "article" },
        { property: "og:site_name", content: "MemeTrack" },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:url", content: url },
        { property: "og:image", content: image },
        { property: "og:image:width", content: "1200" },
        { property: "og:image:height", content: "630" },
        { property: "og:image:alt", content: found ? `${trade?.name}'s $${trade?.symbol} paper trade on MemeTrack` : "MemeTrack" },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:title", content: title },
        { name: "twitter:description", content: description },
        { name: "twitter:image", content: image },
        ...(found ? [] : [{ name: "robots", content: "noindex" }]),
      ],
      links: [{ rel: "canonical", href: url }],
    };
  },
  component: TradePage,
});

function TradePage() {
  const { trade } = Route.useLoaderData();
  const { id, trade: tradeId } = Route.useParams();
  const up = trade.pnl >= 0;
  const hasMc = trade.entryMc > 0 && trade.exitMc > 0;

  return (
    <div className="landing flex min-h-dvh flex-col items-center px-4 py-8 sm:py-12">
      <div className="landing-stars" />
      <div className="landing-glow" />
      <main id="main" className="relative z-10 w-full max-w-3xl">
        <Link to="/" className="inline-flex items-center gap-2 text-sm font-semibold tracking-tight">
          <LogoMark size={24} className="shrink-0" />
          MemeTrack
        </Link>

        {trade.found ? (
          <>
            <h1 className="mt-8 font-display text-[2rem] font-bold leading-tight tracking-[-0.03em] sm:text-[2.5rem]">
              {trade.name} closed ${trade.symbol}
            </h1>
            <p className="mt-1 text-sm text-white/60">
              <span className={up ? "text-up" : "text-down"}>
                {signedPct(trade.pct)} ({signedUsd(trade.pnl)})
              </span>
              {trade.multiple >= 1.5 ? `, a ${multipleText(trade.multiple)}` : ""}
              {hasMc
                ? `. Bought at ${compactUsd(trade.entryMc)} market cap, sold at ${compactUsd(trade.exitMc)}.`
                : `. Bought at ${priceUsd(trade.entryPrice)}, sold at ${priceUsd(trade.exitPrice)}.`}
            </p>
            <img
              src={tradeImagePath(id, tradeId, imageVersion())}
              alt={`${trade.name}'s $${trade.symbol} paper trade: ${signedPct(trade.pct)}`}
              width={1200}
              height={630}
              className="mt-6 h-auto w-full rounded-2xl shadow-pop ring-1 ring-white/10"
            />
            <p className="mt-3 text-xs leading-relaxed text-white/45">
              Paper trade on MemeTrack, priced by the server from live DexScreener quotes. Market caps use today&apos;s supply.
              No real money, not financial advice.
            </p>
          </>
        ) : (
          <div className="landing-card mt-10 p-6 sm:p-8">
            <h1 className="font-display text-[2rem] font-bold leading-tight tracking-[-0.03em]">This trade is private</h1>
            <p className="mt-2 text-sm leading-relaxed text-white/60">
              The trader hid themselves from the leaderboard, or the link is wrong. The trade isn&apos;t shown.
            </p>
          </div>
        )}

        <div className="mt-8 flex flex-wrap gap-2.5">
          {trade.found ? (
            <a href={sharePath(id)} className="rounded-full bg-hot px-4 py-2.5 text-sm font-semibold text-black">
              See {trade.name}&apos;s profile
            </a>
          ) : null}
          <SignedOut>
            <Link to="/login" className="rounded-full border border-white/20 px-4 py-2.5 text-sm font-semibold text-white/85 hover:bg-white/5">
              Start paper trading free
            </Link>
          </SignedOut>
          <SignedIn>
            <Link to="/app" className="rounded-full border border-white/20 px-4 py-2.5 text-sm font-semibold text-white/85 hover:bg-white/5">
              Open the desk
            </Link>
          </SignedIn>
        </div>
      </main>
    </div>
  );
}
