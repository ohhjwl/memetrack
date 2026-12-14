import { createFileRoute, Link } from "@tanstack/react-router";
import { LogoMark } from "@/components/logo";
import { InviteBadgeChip } from "@/components/invite-badge";
import { limeName } from "@/lib/referrals-core";
import { SignedIn, SignedOut } from "@/lib/auth/gates";
import { getPublicShare } from "@/lib/share";
import type { CardTrade, TraderCard } from "@/lib/leaderboard-core";
import {
  SHARE_PERIODS,
  imageVersion,
  ordinalRank,
  parsePeriod,
  periodImagePath,
  periodInfo,
  periodSharePath,
  signedPct,
  signedUsd,
  tradePath,
  type SharePeriod,
} from "@/lib/share-card-core";
import { cn } from "@/lib/utils";

/**
 * Public trader profile behind a share link (no sign-in). Its tags make X show
 * the big image card for the chosen period. Hidden or banned traders show a
 * "private" page and a neutral image.
 */
export const Route = createFileRoute("/s/$id")({
  validateSearch: (search: Record<string, unknown>): { p?: SharePeriod } => {
    const p = parsePeriod(search.p);
    return p === "all" ? {} : { p };
  },
  loaderDeps: ({ search }) => ({ p: search.p ?? "all" }),
  loader: ({ params, deps }) => getPublicShare({ data: { id: params.id, period: deps.p } }),
  head: ({ loaderData, params }) => {
    const stats = loaderData?.stats;
    const origin = loaderData?.origin ?? "https://www.memetrack.lol";
    const found = Boolean(stats?.found);
    const period = stats?.period ?? "all";
    const info = periodInfo(period);
    const title =
      found && stats
        ? period === "all"
          ? `${stats.name}: ${signedPct(stats.returnPct)} paper P&L on MemeTrack`
          : `${stats.name}: ${signedUsd(stats.pnl)} paper P&L, ${info.long}, on MemeTrack`
        : "MemeTrack";
    const description =
      found && stats
        ? [
            stats.rank ? `Rank ${ordinalRank(stats.rank)} of ${stats.ranked} on the ${period === "7d" ? "7-day " : ""}paper-trading board.` : "",
            stats.best && stats.best.pnl > 0 ? `Best trade $${stats.best.symbol} ${signedPct(stats.best.pct)}.` : "",
            "Paper trades priced by the server from live quotes.",
          ]
            .filter(Boolean)
            .join(" ")
        : "Track memecoins, paper trade, and climb the board.";
    const image = `${origin}${periodImagePath(params.id, period, imageVersion())}`;
    const url = `${origin}${periodSharePath(params.id, period)}`;
    return {
      meta: [
        { title },
        // Tells the head middleware to keep these share tags instead of the site default.
        { name: "share-card", content: "own" },
        { name: "description", content: description },
        { property: "og:type", content: "profile" },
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
      links: [{ rel: "canonical", href: url }],
    };
  },
  component: SharePage,
});

function SharePage() {
  const { stats, card } = Route.useLoaderData();
  const { id } = Route.useParams();
  const period = stats.period;
  const info = periodInfo(period);
  const up = stats.pnl >= 0;

  return (
    <div className="landing flex min-h-dvh flex-col items-center px-4 py-8 sm:py-12">
      <div className="landing-stars" />
      <div className="landing-glow" />
      <main id="main" className="relative z-10 w-full max-w-3xl">
        <Link to="/" className="inline-flex items-center gap-2 text-sm font-semibold tracking-tight">
          <LogoMark size={24} className="shrink-0" />
          MemeTrack
        </Link>

        {stats.found ? (
          <>
            <header className="mt-8 flex items-start gap-4">
              {card?.avatar ? <img src={card.avatar} alt="" className="size-14 shrink-0 rounded-2xl object-cover ring-1 ring-white/10 sm:size-16" /> : null}
              <div className="min-w-0">
                <h1
                  className={cn(
                    "font-display text-[2rem] font-bold leading-tight tracking-[-0.03em] sm:text-[2.5rem]",
                    limeName(card?.badge) && "text-hot",
                    (card?.badge === "captain" || card?.badge === "legend") && "drop-shadow-[0_0_18px_rgba(200,241,105,0.45)]",
                  )}
                >
                  {stats.name}
                </h1>
                {card?.badge ? <InviteBadgeChip id={card.badge} className="mt-2 text-xs" /> : null}
                <p className="mt-1 text-sm text-white/60">
                  <span className={up ? "text-up" : "text-down"}>
                    {period === "all" ? `${signedPct(stats.returnPct)} (${signedUsd(stats.pnl)})` : `${signedUsd(stats.pnl)} (${signedPct(stats.returnPct)})`}
                  </span>{" "}
                  {period === "all" ? "on $10,000 of paper cash" : `on closed trades, ${info.long}`}
                  {stats.rank ? `, ranked ${ordinalRank(stats.rank)} of ${stats.ranked}` : ""}.
                </p>
                {card?.bio ? <p className="mt-2 max-w-xl text-sm leading-relaxed text-white/75">{card.bio}</p> : null}
              </div>
            </header>

            <nav aria-label="Period" className="mt-6 flex flex-wrap gap-1.5">
              {SHARE_PERIODS.map((item) => (
                <Link
                  key={item.id}
                  to="/s/$id"
                  params={{ id }}
                  search={item.id === "all" ? {} : { p: item.id }}
                  aria-current={item.id === period ? "page" : undefined}
                  className={cn(
                    "rounded-full px-3.5 py-1.5 text-sm font-semibold",
                    item.id === period ? "bg-hot text-black" : "border border-white/15 text-white/75 hover:bg-white/5",
                  )}
                >
                  {item.label}
                </Link>
              ))}
            </nav>

            <img
              src={periodImagePath(id, period, imageVersion())}
              alt={`${stats.name}'s MemeTrack paper trading results, ${info.long}`}
              width={1200}
              height={630}
              className="mt-4 h-auto w-full rounded-2xl shadow-pop ring-1 ring-white/10"
            />

            {card ? <ProfileDetails card={card} id={id} /> : null}

            <p className="mt-6 text-xs leading-relaxed text-white/45">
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
            <Link to="/login" className="rounded-full bg-hot px-4 py-2.5 text-sm font-semibold text-black">
              Start paper trading free
            </Link>
          </SignedOut>
          <SignedIn>
            {stats.found ? (
              <a href={`/app?trader=${id}`} className="rounded-full bg-hot px-4 py-2.5 text-sm font-semibold text-black">
                Open in the desk
              </a>
            ) : (
              <Link to="/app" className="rounded-full bg-hot px-4 py-2.5 text-sm font-semibold text-black">
                Open the desk
              </Link>
            )}
          </SignedIn>
          <Link to="/" className="rounded-full border border-white/20 px-4 py-2.5 text-sm font-semibold text-white/85 hover:bg-white/5">
            What is MemeTrack?
          </Link>
        </div>
      </main>
    </div>
  );
}

function usd(value: number) {
  return `$${Math.abs(value).toLocaleString("en-US", { maximumFractionDigits: value >= 1000 || value <= -1000 ? 0 : 2 })}`;
}

function ago(time: number) {
  const s = Math.max(0, (Date.now() - time) / 1000);
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m`;
  if (s < 86_400) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86_400)}d`;
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: number }) {
  return (
    <div className="rounded-2xl bg-white/[0.04] px-3.5 py-3 ring-1 ring-inset ring-white/10">
      <p className="text-xs text-white/55">{label}</p>
      <p className={cn("mt-0.5 text-lg font-semibold tabular-nums", tone == null ? "" : tone >= 0 ? "text-up" : "text-down")}>{value}</p>
    </div>
  );
}

function ProfileDetails({ card, id }: { card: TraderCard; id: string }) {
  const closed = card.recent.filter((trade) => trade.side === "sell").slice(0, 12);
  return (
    <>
      <section aria-label="Stats" className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Equity" value={usd(card.equity)} />
        <Stat label="Closed P&L" value={`${card.realized < 0 ? "-" : "+"}${usd(card.realized)}`} tone={card.realized} />
        <Stat label="Win rate" value={card.winRate == null ? "—" : `${card.winRate}%`} />
        <Stat label="Trades" value={card.trades.toLocaleString("en-US")} />
      </section>

      <section className="mt-5 rounded-2xl bg-white/[0.03] p-4 ring-1 ring-inset ring-white/10">
        <h2 className="text-sm font-semibold">Daily closed P&amp;L, last 12 weeks</h2>
        <Heatmap days={card.days} />
      </section>

      {card.open.length ? (
        <section className="mt-5 rounded-2xl bg-white/[0.03] ring-1 ring-inset ring-white/10">
          <h2 className="px-4 pt-3 text-sm font-semibold">Open positions</h2>
          <ul className="mt-1">
            {card.open.slice(0, 8).map((row) => {
              const pct = row.cost ? (row.pnl / row.cost) * 100 : 0;
              return (
                <li key={`${row.chain}:${row.address}`} className="flex items-center gap-3 border-t border-white/10 px-4 py-2.5 text-sm first:border-t-0">
                  <span className="min-w-0 flex-1 truncate font-semibold">{row.symbol}</span>
                  <span className="tabular-nums text-white/60">{usd(row.value)}</span>
                  <span className={cn("w-20 text-right tabular-nums", row.pnl >= 0 ? "text-up" : "text-down")}>{signedPct(pct)}</span>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <section className="mt-5 rounded-2xl bg-white/[0.03] ring-1 ring-inset ring-white/10">
        <h2 className="px-4 pt-3 text-sm font-semibold">Recent closed trades</h2>
        {closed.length ? (
          <ul className="mt-1">
            {closed.map((trade) => (
              <ClosedRow key={trade.id} trade={trade} id={id} />
            ))}
          </ul>
        ) : (
          <p className="px-4 pb-3 pt-1 text-sm text-white/55">No closed trades yet.</p>
        )}
      </section>
    </>
  );
}

function ClosedRow({ trade, id }: { trade: CardTrade; id: string }) {
  const cost = trade.usd - trade.pnl;
  const pct = cost > 0 ? (trade.pnl / cost) * 100 : 0;
  return (
    <li className="border-t border-white/10 first:border-t-0">
      <a href={tradePath(id, trade.id)} className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-white/[0.04]">
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{trade.symbol}</span>
          <span className="block text-xs text-white/50 tabular-nums">
            Sold {usd(trade.usd)} · {ago(trade.time)} ago
          </span>
        </span>
        <span className="text-right tabular-nums">
          <span className={cn("block font-semibold", trade.pnl >= 0 ? "text-up" : "text-down")}>{signedUsd(trade.pnl)}</span>
          <span className={cn("block text-xs", pct >= 0 ? "text-up" : "text-down")}>{signedPct(pct)}</span>
        </span>
      </a>
    </li>
  );
}

/** 12 weeks of daily closed P&L: columns are weeks (oldest left), rows are days. */
function Heatmap({ days }: { days: number[] }) {
  const max = Math.max(1, ...days.map((value) => Math.abs(value)));
  const today = new Date();
  const label = (index: number) => {
    const date = new Date(today.getTime() - (days.length - 1 - index) * 86_400_000);
    const value = days[index];
    return `${date.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}: ${value ? signedUsd(value) : "no closed trades"}`;
  };
  return (
    <div className="mt-3 grid max-w-[20rem] grid-flow-col grid-rows-7 gap-1" style={{ gridTemplateColumns: `repeat(${Math.ceil(days.length / 7)}, minmax(0, 1fr))` }} role="img" aria-label="Daily closed P&L heatmap">
      {days.map((value, index) => {
        const strength = value ? 0.25 + 0.75 * Math.min(1, Math.abs(value) / max) : 0;
        return (
          <span
            key={index}
            title={label(index)}
            className={cn("aspect-square rounded-[3px]", value === 0 && "bg-white/[0.06]", value > 0 && "bg-up", value < 0 && "bg-down")}
            style={value ? { opacity: strength } : undefined}
          />
        );
      })}
    </div>
  );
}
