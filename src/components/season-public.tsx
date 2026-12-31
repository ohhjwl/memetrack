import { useEffect, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Trophy } from "lucide-react";
import { LogoMark } from "@/components/logo";
import { SignedIn, SignedOut } from "@/lib/auth/gates";
import { placeLabel, timeLeft, type FameRow, type SeasonPrize } from "@/lib/contest-core";
import { prizeChip, prizeText } from "@/lib/season-core";
import type { SeasonRow } from "@/lib/season";
import { cn } from "@/lib/utils";

/** Shared pieces of the public /seasons pages (no sign-in, landing look). */

const MEDAL = ["bg-fg text-bg", "bg-chip text-fg", "bg-raise text-fg"];

export function usdSigned(value: number) {
  const big = Math.abs(value) >= 100;
  const abs = Math.abs(value).toLocaleString("en-US", { minimumFractionDigits: big ? 0 : 2, maximumFractionDigits: big ? 0 : 2 });
  return `${value < 0 ? "-" : "+"}$${abs}`;
}

export function pctSigned(value: number) {
  return `${value >= 0 ? "+" : ""}${value.toFixed(Math.abs(value) >= 100 ? 0 : 1)}%`;
}

export function SeasonShell({ children }: { children: ReactNode }) {
  return (
    <div className="landing flex min-h-dvh flex-col items-center px-4 py-8 sm:py-12">
      <main id="main" className="relative z-10 w-full max-w-3xl">
        <div className="flex items-center justify-between gap-3">
          <Link to="/" className="inline-flex items-center gap-2 text-sm font-semibold tracking-tight">
            <LogoMark size={24} className="shrink-0" />
            MemeTrack
          </Link>
          <Link to="/seasons" className="text-sm font-medium text-faint hover:text-fg hover:underline">
            All seasons
          </Link>
        </div>
        {children}
        <p className="mt-8 text-xs leading-relaxed text-faint">
          Paper trading on MemeTrack: every trader starts each week with $10,000 of contest cash, and trades are priced by the server from live
          DexScreener quotes. No real money is traded. Not financial advice.
        </p>
        <div className="mt-6 flex flex-wrap gap-2.5">
          <SignedOut>
            <Link to="/login" className="rounded-md bg-hot px-4 py-2.5 text-sm font-semibold text-bg">
              Join this week&apos;s season free
            </Link>
          </SignedOut>
          <SignedIn>
            <a href="/app?tab=traders" className="rounded-md bg-hot px-4 py-2.5 text-sm font-semibold text-bg">
              Open the desk
            </a>
          </SignedIn>
          <Link to="/" className="rounded-md border border-line px-4 py-2.5 text-sm font-semibold text-fg hover:bg-raise">
            What is MemeTrack?
          </Link>
        </div>
      </main>
    </div>
  );
}

export function Countdown({ endsAt }: { endsAt: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = globalThis.setInterval(() => setNow(Date.now()), 30_000);
    return () => globalThis.clearInterval(id);
  }, []);
  return <span suppressHydrationWarning>{timeLeft(endsAt - now)}</span>;
}

export function PrizeTable({ prizes, final }: { prizes: SeasonPrize[]; final?: boolean }) {
  return (
    <div className="rounded-2xl bg-raise px-4 py-3 ring-1 ring-inset ring-line">
      <p className="text-xs text-faint">{final ? "Prizes won" : "Prizes"}</p>
      {prizes.length === 0 ? (
        <p className="mt-1 text-sm text-muted">{final ? "No one qualified for a prize." : "Bragging rights only this season."}</p>
      ) : (
        <ul className="mt-1 space-y-0.5 text-sm">
          {prizes.map((prize) => (
            <li key={prize.place} className="flex items-center justify-between gap-3">
              <span className="text-faint">{placeLabel(prize.place)}</span>
              <span className="truncate text-right font-semibold tabular-nums">{prizeText(prize)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Place({ place }: { place: number }) {
  return (
    <span
      className={cn(
        "grid size-7 shrink-0 place-items-center rounded-md text-[11px] font-semibold tabular-nums",
        place <= 3 ? MEDAL[place - 1] : "text-faint",
      )}
      aria-label={`Place ${place}`}
    >
      {place}
    </span>
  );
}

export function Standings({ rows, empty, title }: { rows: SeasonRow[]; empty: string; title: string }) {
  return (
    <section className="mt-5 overflow-hidden rounded-2xl bg-raise ring-1 ring-inset ring-line" aria-label={title}>
      <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">{title}</h2>
      {rows.length === 0 ? (
        <p className="px-4 py-5 text-sm text-faint">{empty}</p>
      ) : (
        <ol>
          {rows.map((row) => {
            const body = (
              <>
                <Place place={row.rank} />
                <span className="min-w-0 flex-1">
                  <span className={cn("block truncate text-sm font-semibold", !row.id && "font-medium text-faint")}>{row.name}</span>
                  <span className="block text-[11px] tabular-nums text-faint">
                    {row.trades} {row.trades === 1 ? "trade" : "trades"}
                    {row.winRate != null ? ` · ${row.winRate}% wins` : ""}
                  </span>
                </span>
                {row.place ? (
                  <span className="hidden shrink-0 rounded-md bg-hot/15 px-2 py-0.5 text-[10px] font-semibold text-hot sm:inline">
                    {placeLabel(row.place)}
                    {prizeChip(row.prize, row.reward) ? ` · ${prizeChip(row.prize, row.reward)}` : ""}
                  </span>
                ) : null}
                <span className="w-24 shrink-0 text-right tabular-nums">
                  <span className={cn("block text-sm font-semibold", row.pnl >= 0 ? "text-up" : "text-down")}>{usdSigned(row.pnl)}</span>
                  <span className="block text-[11px] text-faint">{pctSigned(row.returnPct)}</span>
                </span>
              </>
            );
            return (
              <li key={`${row.rank}-${row.id}`} className="border-t border-line first:border-t-0">
                {row.id ? (
                  <Link to="/s/$id" params={{ id: row.id }} className="flex items-center gap-3 px-4 py-2.5 hover:bg-raise">
                    {body}
                  </Link>
                ) : (
                  <div className="flex items-center gap-3 px-4 py-2.5">{body}</div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

export function FameList({ rows }: { rows: FameRow[] }) {
  return (
    <section className="mt-5 overflow-hidden rounded-2xl bg-raise ring-1 ring-inset ring-line" aria-label="Hall of fame">
      <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">Hall of fame</h2>
      {rows.length === 0 ? (
        <p className="px-4 py-5 text-sm text-faint">Podium finishers from every season land here.</p>
      ) : (
        <ol>
          {rows.map((row) => (
            <li key={row.id} className="border-t border-line first:border-t-0">
              <Link to="/s/$id" params={{ id: row.id }} className="flex items-center gap-3 px-4 py-2.5 hover:bg-raise">
                <Place place={row.rank} />
                <span className="min-w-0 flex-1 truncate text-sm font-semibold">{row.name}</span>
                <span className="flex items-center gap-1" aria-label={`${row.gold} gold, ${row.silver} silver, ${row.bronze} bronze`}>
                  {[row.gold, row.silver, row.bronze].map((n, index) => (
                    <span
                      key={index}
                      className={cn(
                        "inline-flex h-5 min-w-5 items-center justify-center gap-0.5 rounded-md px-1.5 text-[10px] font-semibold tabular-nums",
                        n ? MEDAL[index] : "bg-raise text-faint",
                      )}
                    >
                      <Trophy className="size-2.5" aria-hidden />
                      {n}
                    </span>
                  ))}
                </span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
