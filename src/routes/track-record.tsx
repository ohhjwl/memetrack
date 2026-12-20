import { createFileRoute } from "@tanstack/react-router";
import { SeasonShell } from "@/components/season-public";
import { getTrackRecord } from "@/lib/track-record";
import { KIND_LABEL, MIN_GRADED, changeText, enoughData, outcomeLabel } from "@/lib/track-record-core";
import { cn } from "@/lib/utils";

/** Public page: how often a MemeTrack rug-watch flag was followed by a real drop. */
export const Route = createFileRoute("/track-record")({
  loader: () => getTrackRecord(),
  head: ({ loaderData }) => {
    const summary = loaderData?.summary;
    const title = "Rug watch track record · MemeTrack";
    const description =
      summary && enoughData(summary) && summary.rate != null
        ? `${summary.rate}% of ${summary.graded} graded rug-watch flags were followed by a 50%+ drop within a day (last ${loaderData.days} days).`
        : "How MemeTrack's live rug-watch flags turned out a day later: every flag, graded in public.";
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
  component: TrackRecordPage,
});

function ago(ms: number) {
  const minutes = Math.max(1, Math.round((Date.now() - ms) / 60_000));
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`;
}

function mcText(value: number | null) {
  if (value == null) return "";
  if (value >= 1e6) return `$${(value / 1e6).toFixed(1)}M`;
  if (value >= 1e3) return `$${(value / 1e3).toFixed(0)}K`;
  return `$${Math.round(value)}`;
}

function TrackRecordPage() {
  const { summary, recent, days } = Route.useLoaderData();
  const ready = enoughData(summary);
  return (
    <SeasonShell>
      <header className="mt-8">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-hot">Rug watch</p>
        <h1 className="mt-1 font-display text-[2rem] font-bold leading-tight tracking-[-0.03em] sm:text-[2.5rem]">Track record</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/60">
          Every time the live rug watch flagged a coin (dev sold, dev moved coins, liquidity drained, bundle dumping), we saved the price and liquidity at that
          moment and looked again a day later. Here is how those flags turned out, good and bad, for the last {days} days.
        </p>
      </header>

      <section className="mt-5 grid gap-2 sm:grid-cols-3" aria-label="Summary">
        <div className="rounded-2xl bg-hot/10 px-4 py-3 ring-1 ring-inset ring-hot/30">
          <p className="text-xs text-white/55">Followed by a 50%+ drop</p>
          <p className={cn("mt-0.5 font-display font-bold tabular-nums text-hot", ready ? "text-[2rem]" : "text-[1.5rem] leading-[2.6rem]")}>{ready && summary.rate != null ? `${summary.rate}%` : "Not enough yet"}</p>
          <p className="text-xs text-white/55">
            {ready ? `${summary.hits} of ${summary.graded} graded flags` : `Needs ${MIN_GRADED} graded flags, has ${summary.graded}`}
          </p>
        </div>
        <div className="rounded-2xl bg-white/[0.04] px-4 py-3 ring-1 ring-inset ring-white/10">
          <p className="text-xs text-white/55">Flags raised</p>
          <p className="mt-0.5 font-display text-[2rem] font-bold tabular-nums">{summary.flags}</p>
          <p className="text-xs text-white/55">
            {summary.pending} still waiting for their day-after check{summary.unknown ? `, ${summary.unknown} couldn't be re-checked` : ""}
          </p>
        </div>
        <div className="rounded-2xl bg-white/[0.04] px-4 py-3 ring-1 ring-inset ring-white/10">
          <p className="text-xs text-white/55">Typical move a day later</p>
          <p className="mt-0.5 font-display text-[2rem] font-bold tabular-nums">{summary.medianChange != null ? changeText(summary.medianChange) : "n/a"}</p>
          <p className="text-xs text-white/55">median price change, graded flags</p>
        </div>
      </section>

      <section className="mt-5 overflow-hidden rounded-2xl bg-white/[0.03] ring-1 ring-inset ring-white/10" aria-label="By flag type">
        <h2 className="border-b border-white/10 px-4 py-3 text-sm font-semibold">By flag type</h2>
        <ul>
          {summary.byKind.map((item) => (
            <li key={item.kind} className="flex items-center gap-3 border-b border-white/5 px-4 py-2.5 text-sm last:border-b-0">
              <span className="min-w-0 flex-1 font-medium">{KIND_LABEL[item.kind]}</span>
              <span className="text-xs tabular-nums text-white/50">
                {item.flags} {item.flags === 1 ? "flag" : "flags"}
              </span>
              <span className="w-24 text-right text-sm font-semibold tabular-nums">
                {item.graded >= 3 && item.rate != null ? `${item.rate}% dropped` : "too few"}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-5 overflow-hidden rounded-2xl bg-white/[0.03] ring-1 ring-inset ring-white/10" aria-label="Recent flags">
        <h2 className="border-b border-white/10 px-4 py-3 text-sm font-semibold">Latest flags</h2>
        {recent.length === 0 ? (
          <p className="px-4 py-5 text-sm text-white/55">No flags yet. They show up here as the rug watch raises them.</p>
        ) : (
          <ul>
            {recent.map((flag) => (
              <li key={`${flag.mint}:${flag.kind}:${flag.flaggedAt}`} className="flex items-center gap-3 border-b border-white/5 px-4 py-2.5 text-sm last:border-b-0">
                <div className="min-w-0 flex-1">
                  <a href={`/app?coin=${encodeURIComponent(`solana:${flag.mint}`)}`} className="font-semibold hover:underline">
                    ${flag.symbol}
                  </a>
                  <p className="truncate text-xs text-white/50">
                    {KIND_LABEL[flag.kind]} · {ago(flag.flaggedAt)}
                    {flag.mcAtFlag ? ` · ${mcText(flag.mcAtFlag)} MC` : ""}
                  </p>
                </div>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
                    flag.outcome === "rugged" || flag.outcome === "dumped" ? "bg-down/15 text-down" : flag.outcome === "held" ? "bg-up/10 text-up" : "bg-white/10 text-white/60",
                  )}
                >
                  {outcomeLabel(flag.outcome)}
                </span>
                <span className="w-12 shrink-0 text-right text-xs tabular-nums text-white/60">{flag.priceChange != null ? changeText(flag.priceChange) : ""}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-5 rounded-2xl bg-white/[0.04] px-4 py-3 text-xs leading-relaxed text-white/60 ring-1 ring-inset ring-white/10">
        <h2 className="text-sm font-semibold text-white/80">How to read this</h2>
        <ul className="mt-1.5 list-disc space-y-1 pl-4">
          <li>A flag counts as followed by a drop when the price fell 50%+ (or liquidity fell 70%+) within a day. Crashed means liquidity down 70%+ or price down 80%+. Grades describe what the price and pool did, not why, and are not a claim that anyone acted in bad faith.</li>
          <li>Only coins that MemeTrack users star or hold in paper are watched (up to 30 per run, Solana, under $50M market cap), so this is a sample, not every coin.</li>
          <li>Rugs the watch did not flag are not counted here, so this shows how reliable a flag is, not how many rugs we catch.</li>
          <li>Coins we could not find again after three days are left out of the rate. Past results are not a promise about the next flag. This is not financial advice.</li>
        </ul>
      </section>
    </SeasonShell>
  );
}
