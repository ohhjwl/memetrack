import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, KeyRound, LineChart, ShieldCheck, Wallet, Zap } from "lucide-react";
import { SignedIn, SignedOut } from "@/lib/auth/gates";
import { LogoMark } from "@/components/logo";
import { LegalLinks } from "@/components/legal";
import { SWAP_FEE_BPS, SWAP_FEE_LABEL } from "@/lib/swap-fee";
import { loadLandingPreview } from "@/lib/landing-live";
import type { PreviewRow } from "@/lib/landing-live-core";

/* Illustration rows for the hero preview until live coins load (or if they can't). Made-up tickers, not market data. */
const PREVIEW = [
  { sym: "NOODLE", name: "Noodle Cat · $4.2M", ch: 38.4, pts: [6, 8, 7, 11, 10, 14, 13, 18, 17, 22] },
  { sym: "ZAP", name: "Zapdog · $812K", ch: 12.1, pts: [9, 8, 10, 9, 12, 11, 13, 12, 15, 16] },
  { sym: "OTTER", name: "Sir Otter · $19.6M", ch: -6.3, pts: [18, 17, 19, 16, 15, 16, 13, 14, 12, 12] },
  { sym: "MOONPIE", name: "Moon Pie · $2.1M", ch: 74.9, pts: [3, 4, 4, 6, 9, 8, 12, 15, 19, 24] },
  { sym: "CRAB", name: "Crabwalk · $640K", ch: -14.8, pts: [20, 21, 18, 19, 15, 14, 15, 11, 10, 9] },
];

const FEATURES = [
  { icon: Zap, title: "Swap in one tap", body: "The ticket routes Solana swaps through Jupiter. You approve in the wallet." },
  { icon: ShieldCheck, title: "Rug check built in", body: "Holders, mint, freeze, and LP notes on every coin. Informational, never a block." },
  { icon: LineChart, title: "A real chart", body: "Candles from 1m to 1W with drawing tools, market cap on the right scale." },
  { icon: Wallet, title: "Paper first", body: "A free $10,000 practice book that persists across reloads." },
];

const TAPE = ["Paper trading", "Rug check", "Jupiter routing", "Phantom", "Solflare", "Backpack", "Price alerts", "Wallet tracker", "Live tape", "14 themes"];

export function Wordmark() {
  return (
    <span className="flex items-center gap-2.5 text-[0.9375rem] font-bold tracking-tight">
      <LogoMark size={30} className="shrink-0" />
      <span className="font-display font-bold text-lg tracking-[-0.03em]">MemeTrack</span>
    </span>
  );
}

function Spark({ pts, up }: { pts: number[]; up: boolean }) {
  const max = Math.max(...pts);
  const min = Math.min(...pts);
  const d = pts
    .map((v, i) => `${i === 0 ? "M" : "L"}${(i / (pts.length - 1)) * 64},${22 - ((v - min) / (max - min || 1)) * 20}`)
    .join(" ");
  return (
    <svg viewBox="0 0 64 24" className="h-6 w-12 shrink-0" aria-hidden="true">
      <path d={d} className="spark" stroke={up ? "#3ee08f" : "#ff5470"} />
    </svg>
  );
}

function OpenDesk() {
  return (
    <>
      <SignedOut>
        <Link to="/login" className="landing-cta">
          Open the desk
          <ArrowRight className="size-4" />
        </Link>
      </SignedOut>
      <SignedIn>
        <Link to="/app" className="landing-cta">
          Open the desk
          <ArrowRight className="size-4" />
        </Link>
      </SignedIn>
    </>
  );
}

/** Real trending coins for the preview, fetched after the page shows so the landing never waits on market data. */
function useLiveRows(): PreviewRow[] | null {
  const [rows, setRows] = useState<PreviewRow[] | null>(null);
  useEffect(() => {
    let live = true;
    void loadLandingPreview()
      .then((next) => {
        if (live && next.length >= 3) setRows(next);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return rows;
}

function DeskPreview() {
  const live = useLiveRows();
  const rows: (Omit<PreviewRow, "coin"> & { coin?: string })[] = live ?? PREVIEW;
  return (
    <div className="landing-card relative overflow-hidden p-0 text-left" aria-label={live ? "Trending coins right now" : "Illustration of the MemeTrack desk"}>
      <div className="flex items-center gap-2 border-b border-[var(--land-line)] px-4 py-3">
        <span className="size-2.5 rounded-full bg-white/10" />
        <span className="size-2.5 rounded-full bg-white/10" />
        <span className="size-2.5 rounded-full bg-white/10" />
        <span className="ml-3 h-7 min-w-0 flex-1 truncate rounded-full border border-[var(--land-line)] bg-white/[0.03] px-3 text-xs leading-7 text-[var(--land-faint)]">
          Search tokens, perps or traders…
        </span>
        {live ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#3ee08f]/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#3ee08f]">
            <span className="size-1.5 animate-pulse rounded-full bg-[#3ee08f]" aria-hidden />
            Live · 24h
          </span>
        ) : (
          <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--land-faint)]">Preview</span>
        )}
      </div>
      <div className="grid sm:grid-cols-[minmax(0,1fr)_9.5rem]">
        <ul className="divide-y divide-[var(--land-line)]">
          {rows.map((row) => (
            <li key={row.sym} className="relative flex items-center gap-3 px-4 py-2.5">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-white/[0.07] text-xs font-bold">{row.sym[0]}</span>
              <span className="min-w-0 flex-1">
                {row.coin ? (
                  <a href={`/app?coin=${encodeURIComponent(row.coin)}`} className="block truncate text-sm font-semibold after:absolute after:inset-0 hover:text-[#c8f169]">
                    {row.sym}
                  </a>
                ) : (
                  <span className="block truncate text-sm font-semibold">{row.sym}</span>
                )}
                <span className="block truncate text-xs text-[var(--land-faint)]">{row.name}</span>
              </span>
              <Spark pts={row.pts} up={row.ch >= 0} />
              <span className={`w-14 text-right text-sm font-semibold tabular-nums ${row.ch >= 0 ? "text-[#3ee08f]" : "text-[#ff5470]"}`}>
                {row.ch >= 0 ? "+" : ""}
                {row.ch.toFixed(1)}%
              </span>
            </li>
          ))}
        </ul>
        <div className="hidden flex-col gap-2 border-l border-[var(--land-line)] p-3 sm:flex">
          <div className="grid grid-cols-2 rounded-lg bg-white/[0.05] p-0.5 text-center text-xs font-bold">
            <span className="rounded-md bg-[#3ee08f] py-1.5 text-[#04140b]">Buy</span>
            <span className="py-1.5 text-[var(--land-faint)]">Sell</span>
          </div>
          <div className="rounded-lg border border-[var(--land-line)] px-3 py-2.5 text-2xl font-semibold tabular-nums">
            0.5 <span className="text-xs text-[var(--land-faint)]">SOL</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5 text-center text-xs tabular-nums">
            {["0.1", "0.5", "1", "5"].map((v) => (
              <span key={v} className="rounded-md border border-[var(--land-line)] py-1.5 text-[var(--land-muted)]">
                {v}
              </span>
            ))}
          </div>
          <span className="mt-auto truncate rounded-lg bg-[#c8f169] px-1 py-2 text-center text-xs font-bold text-[#0b1203]">Buy {rows[0]?.sym ?? "NOODLE"}</span>
          <span className="text-center text-[10px] text-[var(--land-faint)]">You sign in your wallet</span>
        </div>
      </div>
    </div>
  );
}

export function Landing() {
  return (
    <div className="landing">
      <div className="landing-glow" aria-hidden="true" />
      <div className="landing-grain" aria-hidden="true" />

      <nav className="relative z-10 mx-auto flex h-16 w-full max-w-6xl items-center gap-4 px-5 sm:h-20 sm:px-8">
        <Wordmark />
        <div className="ml-8 hidden items-center gap-7 text-sm font-medium text-[var(--land-muted)] sm:flex">
          <a href="#desk" className="hover:text-white">
            Desk
          </a>
          <a href="#trade" className="hover:text-white">
            Trade
          </a>
        </div>
        <SignedOut>
          <Link to="/login" search={{ mode: "login" }} className="ml-auto rounded-full px-3 py-1.5 text-sm font-semibold text-[var(--land-muted)] hover:text-white">
            Log in
          </Link>
          <Link to="/login" className="hidden h-9 items-center gap-1.5 rounded-full bg-[#c8f169] px-4 text-sm font-bold text-[#0b1203] hover:bg-[#d6f88a] sm:inline-flex">
            Get started
          </Link>
        </SignedOut>
        <SignedIn>
          <Link to="/app" className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-full bg-[#c8f169] px-4 text-sm font-bold text-[#0b1203] hover:bg-[#d6f88a]">
            Open terminal
            <ArrowRight className="size-3.5" />
          </Link>
        </SignedIn>
      </nav>

      <main id="main">
      <header className="relative z-10 mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] items-center gap-12 px-5 pt-10 pb-16 sm:px-8 sm:pt-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:pt-20">
        <div className="min-w-0 text-center lg:text-left">
          <p className="rise inline-flex items-center gap-2 rounded-full border border-[var(--land-line)] bg-white/[0.04] px-3 py-1 text-xs font-semibold text-[var(--land-muted)]">
            <span className="size-1.5 animate-pulse rounded-full bg-[#3ee08f] shadow-[0_0_10px_#3ee08f]" />
            Paper, rug check, and in-app Solana swaps. Free.
          </p>
          <h1 className="mt-6 font-display text-[3.4rem] font-extrabold leading-[0.95] tracking-[-0.045em] sm:text-[5rem] lg:text-[4.6rem] xl:text-[5.25rem]">
            <span className="rise d1 block">Buy and sell</span>
            <span className="rise d2 lime-text block pb-2">without leaving.</span>
          </h1>
          <p className="rise d3 mx-auto mt-6 max-w-xl text-base leading-relaxed text-[var(--land-muted)] sm:text-lg lg:mx-0">
            Connect Phantom, Solflare, or Backpack. Add SOL to that wallet, then buy or sell a Solana coin on the ticket. You sign every swap.{SWAP_FEE_BPS > 0 ? ` A ${SWAP_FEE_LABEL} fee is taken in SOL.` : ""} Paper trading stays free.
          </p>
          <div className="rise d4 mt-8 flex flex-wrap items-center justify-center gap-3 lg:justify-start">
            <OpenDesk />
            <a href="#trade" className="landing-ghost">
              How trading works
            </a>
          </div>
          <div className="rise d5 mt-8 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs font-medium text-[var(--land-faint)] lg:justify-start">
            <span className="inline-flex items-center gap-1.5">
              <KeyRound className="size-3.5" /> Non-custodial
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Zap className="size-3.5" /> Jupiter routing
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Wallet className="size-3.5" /> $10,000 paper book
            </span>
          </div>
        </div>
        <div className="rise d4 floaty min-w-0">
          <DeskPreview />
        </div>
      </header>

      <div className="marquee relative z-10 overflow-hidden border-y border-[var(--land-line)] bg-white/[0.02] py-4">
        <div className="marquee-track font-display text-lg font-bold tracking-[-0.03em] text-[var(--land-faint)]">
          {[...TAPE, ...TAPE].map((item, index) => (
            <span key={`${item}-${index}`} className="inline-flex shrink-0 items-center gap-3">
              <span className="size-1.5 rounded-full bg-[#c8f169]" />
              {item}
            </span>
          ))}
        </div>
      </div>

      <section id="desk" className="relative z-10 mx-auto max-w-6xl px-5 py-24 sm:px-8">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#c8f169]">Three steps</p>
        <h2 className="mt-3 max-w-2xl font-display text-4xl font-extrabold tracking-[-0.04em] sm:text-6xl">From wallet to trade in a minute.</h2>
        <div className="mt-12 grid gap-4 md:grid-cols-3">
          {[
            ["Connect", "Phantom, Solflare, or Backpack. The address and SOL balance sit in the header."],
            ["Add SOL", "Copy your address and send SOL from an exchange. MemeTrack never holds it."],
            ["Buy and sell", "The ticket routes Solana swaps through Jupiter. You approve in the wallet."],
          ].map(([title, body], index) => (
            <article key={title} className="landing-card relative overflow-hidden">
              <span className="pointer-events-none absolute -top-6 -right-2 font-display text-[7rem] font-extrabold leading-none text-white/[0.04]">
                {index + 1}
              </span>
              <span className="inline-flex rounded-full bg-[#c8f169]/10 px-2.5 py-0.5 text-[11px] font-bold text-[#c8f169]">Free</span>
              <h3 className="mt-6 font-display text-2xl font-bold tracking-[-0.03em]">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-[var(--land-muted)]">{body}</p>
            </article>
          ))}
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map(({ icon: Icon, title, body }) => (
            <div key={title} className="rounded-2xl border border-[var(--land-line)] p-5">
              <Icon className="size-5 text-[#c8f169]" />
              <p className="mt-4 text-sm font-bold">{title}</p>
              <p className="mt-1 text-[0.8125rem] leading-relaxed text-[var(--land-muted)]">{body}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="trade" className="relative z-10 mx-auto grid max-w-6xl gap-12 px-5 pb-24 sm:px-8 lg:grid-cols-2 lg:items-center">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#c8f169]">On the desk</p>
          <h2 className="mt-3 font-display text-5xl font-extrabold leading-[0.95] tracking-[-0.045em] sm:text-7xl">
            Your keys.
            <br />
            <span className="lime-text">Their pool.</span>
          </h2>
          <p className="mt-6 max-w-lg text-[0.9375rem] leading-relaxed text-[var(--land-muted)]">
            A wallet swap is a real on-chain trade. Paper mode is still there when you want a $10,000 practice book. Rug notes stay informational and do not block a buy. Other chains open the venue you picked.
          </p>
        </div>
        <ol className="grid gap-3">
          {[
            ["Connect a wallet", "One tap in the header. Pick Phantom, Solflare, or Backpack if more than one is installed."],
            ["Add SOL", "Copy the address and fund it. Refresh shows the new balance."],
            ["Buy or sell", "Enter a dollar size. 25, 50, and 90 percent of your SOL are one tap. Sell uses what you hold."],
          ].map(([title, body], index) => (
            <li key={title} className="landing-card flex gap-5 p-5">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#c8f169] font-display text-lg font-extrabold text-[#0b1203]">{index + 1}</span>
              <span>
                <span className="block font-bold">{title}</span>
                <span className="mt-1 block text-sm leading-relaxed text-[var(--land-muted)]">{body}</span>
              </span>
            </li>
          ))}
        </ol>
      </section>

      <section className="relative z-10 mx-auto max-w-6xl px-5 pb-20 sm:px-8">
        <div className="relative overflow-hidden rounded-[2rem] border border-[#c8f169]/25 bg-[radial-gradient(80%_120%_at_50%_0%,rgba(200,241,105,0.18),transparent_70%)] px-6 py-16 text-center">
          <h2 className="font-display text-4xl font-extrabold tracking-[-0.04em] sm:text-6xl">Ready when the chart is.</h2>
          <p className="mx-auto mt-4 max-w-md text-[var(--land-muted)]">Start with the free paper book, then connect a wallet when you want a real trade.</p>
          <div className="mt-8 flex justify-center">
            <OpenDesk />
          </div>
        </div>
      </section>
      </main>

      <footer className="relative z-10 mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 border-t border-[var(--land-line)] px-5 py-8 text-xs text-[var(--land-faint)] sm:px-8">
        <Wordmark />
        <p>Memecoins are high risk. Not financial advice. Paper trading is simulated.</p>
        <LegalLinks tone="dark" className="justify-center" />
      </footer>
    </div>
  );
}
