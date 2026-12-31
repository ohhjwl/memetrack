import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { loadLandingMarket } from "@/lib/landing-live";
import type { LandingMarket, MarketRow } from "@/lib/landing-live-core";
import { SHEET_ROWS } from "@/lib/landing-live-core";
import { cn } from "@/lib/utils";

/** The live quote sheet under the headline: every coin worth listing, in up to three columns. */

const PER_COLUMN = SHEET_ROWS / 3;

function moveText(n: number) {
  return `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toFixed(Math.abs(n) >= 100 ? 0 : 1)}%`;
}

const moveTone = (n: number) => (n > 0 ? "text-[var(--land-up)]" : n < 0 ? "text-[var(--land-down)]" : "");

/** Fetched after the page shows, so the headline never waits on market data. */
function useMarket() {
  const [market, setMarket] = useState<LandingMarket | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    void loadLandingMarket()
      .then((next) => {
        if (!live) return;
        if (next) setMarket(next);
        else setFailed(true);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, []);
  return { market, failed };
}

function Column({ rows, index, className }: { rows: MarketRow[] | null; index: number; className?: string }) {
  return (
    <table className={cn("w-full table-fixed self-start tabular-nums", className)}>
      <caption className="sr-only">Coins trading now, part {index + 1}</caption>
      <thead>
        <tr className="border-b border-current text-right text-sm">
          <th scope="col" className="py-1.5 text-left font-medium">Coin</th>
          <th scope="col" className="w-[5.25rem] font-medium">Mkt cap</th>
          <th scope="col" className="w-[5.25rem] font-medium">Volume</th>
          <th scope="col" className="w-[4.5rem] font-medium">24h</th>
        </tr>
      </thead>
      <tbody>
        {rows
          ? rows.map((row) => (
              <tr key={row.href} className="relative border-b border-[var(--land-line)] text-right hover:bg-[#211718] hover:text-[#f9e9e8] hover:[--land-down:#ff8168] hover:[--land-muted:#cdbdbc] hover:[--land-up:#6fd3a1]">
                <th scope="row" className="h-9 truncate text-left font-normal">
                  <a href={row.href} className="after:absolute after:inset-0">
                    <span className="font-bold">{row.sym}</span>
                    <span className="ml-2 text-sm text-[var(--land-muted)]">{row.name}</span>
                  </a>
                </th>
                <td>{row.marketCap}</td>
                <td>{row.volume}</td>
                <td className={cn("font-semibold", moveTone(row.h24))}>{moveText(row.h24)}</td>
              </tr>
            ))
          : Array.from({ length: PER_COLUMN }, (_, i) => (
              <tr key={i} aria-hidden className="border-b border-[var(--land-line)]">
                <td className="h-9" colSpan={4}>
                  <span className="block h-2 rounded-sm bg-[var(--land-line)]" style={{ width: `${34 + ((i * 17 + index * 11) % 40)}%` }} />
                </td>
              </tr>
            ))}
      </tbody>
    </table>
  );
}

export function QuoteSheet() {
  const { market, failed } = useMarket();
  const rows = market?.rows ?? null;
  // Fewer rows than a full sheet still split evenly, so no column ends up a stub.
  const size = rows ? Math.min(PER_COLUMN, Math.ceil(rows.length / 3)) : PER_COLUMN;
  return (
    <section id="market" aria-label="Coins trading now" className="mx-auto max-w-[84rem] scroll-mt-6 px-4 pb-20 sm:px-8">
      {failed ? (
        <p className="border-y border-current py-6 text-lg">
          Live prices aren&apos;t answering right now. The{" "}
          <Link to="/status" className="landing-link font-semibold">
            status page
          </Link>{" "}
          shows which source is down.
        </p>
      ) : (
        <>
          <div aria-busy={!rows} className="grid gap-x-10 md:grid-cols-2 xl:grid-cols-3">
            {[0, 1, 2].map((index) => (
              <Column key={index} index={index} rows={rows ? rows.slice(index * size, (index + 1) * size) : null} className={index === 1 ? "max-md:hidden" : index === 2 ? "max-xl:hidden" : undefined} />
            ))}
          </div>
          <p className="mt-3 min-h-5 text-sm text-[var(--land-muted)]">
            {market ? `${market.up} of ${market.coins} coins on the list are up today, on ${market.volume} traded. ` : ""}
            Prices from DexScreener. A listing isn&apos;t a recommendation.
          </p>
        </>
      )}
    </section>
  );
}
