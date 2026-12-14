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

const MEDAL = ["bg-[#d4af37]/15 text-[#d4af37]", "bg-white/10 text-white", "bg-[#c07a46]/15 text-[#c07a46]"];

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
      <div className="landing-stars" />
      <div className="landing-glow" />
      <main id="main" className="relative z-10 w-full max-w-3xl">
        <div className="flex items-center justify-between gap-3">
          <Link to="/" className="inline-flex items-center gap-2 text-sm font-semibold tracking-tight">
            <LogoMark size={24} className="shrink-0" />
            MemeTrack
          </Link>
          <Link to="/seasons" className="text-sm font-medium text-white/60 hover:text-white">
            All seasons
          </Link>
        </div>
        {children}
        <p className="mt-8 text-xs leading-relaxed text-white/45">
          Paper trading on MemeTrack: every trader starts each week with $10,000 of contest cash, and trades are priced by the server from live
          DexScreener quotes. No real money is traded. Not financial advice.
        </p>
        <div className="mt-6 flex flex-wrap gap-2.5">
          <SignedOut>
            <Link to="/login" className="rounded-full bg-hot px-4 py-2.5 text-sm font-semibold text-black">
              Join this week&apos;s season free
            </Link>
          </SignedOut>
          <SignedIn>
            <a href="/app?tab=traders" className="rounded-full bg-hot px-4 py-2.5 text-sm font-semibold text-black">
              Open the desk
            </a>
          </SignedIn>
          <Link to="/" className="rounded-full border border-white/20 px-4 py-2.5 text-sm font-semibold text-white/85 hover:bg-white/5">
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
    <div className="rounded-2xl bg-white/[0.04] px-4 py-3 ring-1 ring-inset ring-white/10">
      <p className="text-xs text-white/55">{final ? "Prizes won" : "Prizes"}</p>
      {prizes.length === 0 ? (
        <p className="mt-1 text-sm text-white/70">{final ? "No one qualified for a prize." : "Bragging rights only this season."}</p>
      ) : (
        <ul className="mt-1 space-y-0.5 text-sm">
          {prizes.map((prize) => (
            <li key={prize.place} className="flex items-center justify-between gap-3">
              <span className="text-white/60">{placeLabel(prize.place)}</span>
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
        "grid size-7 shrink-0 place-items-center rounded-full text-[11px] font-semibold tabular-nums",
        place <= 3 ? MEDAL[place - 1] : "text-white/45",
      )}
      aria-label={`Place ${place}`}
    >
      {place}
    </span>
  );
}

export function Standings({ rows, empty, title }: { rows: SeasonRow[]; empty: string; title: string }) {
  return (
    <section className="mt-5 overflow-hidden rounded-2xl bg-white/[0.03] ring-1 ring-inset ring-white/10" aria-label={title}>
      <h2 className="border-b border-white/10 px-4 py-3 text-sm font-semibold">{title}</h2>
      {rows.length === 0 ? (
        <p className="px-4 py-5 text-sm text-white/55">{empty}</p>
      ) : (
        <ol>
          {rows.map((row) => {
            const body = (
              <>
                <Place place={row.rank} />
                <span className="min-w-0 flex-1">
                  <span className={cn("block truncate text-sm font-semibold", !row.id && "font-medium text-white/55")}>{row.name}</span>
                  <span className="block text-[11px] tabular-nums text-white/45">
                    {row.trades} {row.trades === 1 ? "trade" : "trades"}
                    {row.winRate != null ? ` · ${row.winRate}% wins` : ""}
                  </span>
                </span>
                {row.place ? (
                  <span className="hidden shrink-0 rounded-full bg-hot/15 px-2 py-0.5 text-[10px] font-semibold text-hot sm:inline">
                    {placeLabel(row.place)}
                    {prizeChip(row.prize, row.reward) ? ` · ${prizeChip(row.prize, row.reward)}` : ""}
                  </span>
                ) : null}
                <span className="w-24 shrink-0 text-right tabular-nums">
                  <span className={cn("block text-sm font-semibold", row.pnl >= 0 ? "text-up" : "text-down")}>{usdSigned(row.pnl)}</span>
                  <span className="block text-[11px] text-white/45">{pctSigned(row.returnPct)}</span>
                </span>
              </>
            );
            return (
              <li key={`${row.rank}-${row.id}`} className="border-t border-white/10 first:border-t-0">
                {row.id ? (
                  <Link to="/s/$id" params={{ id: row.id }} className="flex items-center gap-3 px-4 py-2.5 hover:bg-white/[0.04]">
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
    <section className="mt-5 overflow-hidden rounded-2xl bg-white/[0.03] ring-1 ring-inset ring-white/10" aria-label="Hall of fame">
      <h2 className="border-b border-white/10 px-4 py-3 text-sm font-semibold">Hall of fame</h2>
      {rows.length === 0 ? (
        <p className="px-4 py-5 text-sm text-white/55">Podium finishers from every season land here.</p>
      ) : (
        <ol>
          {rows.map((row) => (
            <li key={row.id} className="border-t border-white/10 first:border-t-0">
              <Link to="/s/$id" params={{ id: row.id }} className="flex items-center gap-3 px-4 py-2.5 hover:bg-white/[0.04]">
                <Place place={row.rank} />
                <span className="min-w-0 flex-1 truncate text-sm font-semibold">{row.name}</span>
                <span className="flex items-center gap-1" aria-label={`${row.gold} gold, ${row.silver} silver, ${row.bronze} bronze`}>
                  {[row.gold, row.silver, row.bronze].map((n, index) => (
                    <span
                      key={index}
                      className={cn(
                        "inline-flex h-5 min-w-5 items-center justify-center gap-0.5 rounded-full px-1.5 text-[10px] font-semibold tabular-nums",
                        n ? MEDAL[index] : "bg-white/5 text-white/35",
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
