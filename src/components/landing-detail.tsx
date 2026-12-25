import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, ChevronDown } from "lucide-react";
import { FAQ } from "@/lib/faq";
import { loadLandingMarket } from "@/lib/landing-live";
import type { LandingMarket } from "@/lib/landing-live-core";
import { SWAP_FEE_BPS, SWAP_FEE_LABEL } from "@/lib/swap-fee";
import { cn } from "@/lib/utils";

/**
 * The landing page below the first screen: a live market table, how a coin is scored, what
 * happens during a swap, paper next to wallet, everything on the desk, and common questions.
 */

function Heading({ title, body }: { title: ReactNode; body: ReactNode }) {
  return (
    <div className="max-w-2xl">
      <h2 className="font-display text-4xl font-extrabold leading-[1.02] tracking-[-0.04em] sm:text-5xl">{title}</h2>
      <p className="mt-4 text-[0.9375rem] leading-relaxed text-[var(--land-muted)]">{body}</p>
    </div>
  );
}

const SECTION = "relative z-10 mx-auto max-w-6xl scroll-mt-6 px-5 pb-24 sm:px-8";
const pctText = (n: number) => `${n > 0 ? "+" : ""}${n.toFixed(Math.abs(n) >= 100 ? 0 : 1)}%`;
const upDown = (n: number) => (n > 0 ? "text-[#3ee08f]" : n < 0 ? "text-[#ff5470]" : "text-[var(--land-muted)]");

// ---------------------------------------------------------------- live market

/** Loads once the table is close to the screen, so the first paint never waits on market data. */
function useMarket() {
  const ref = useRef<HTMLElement>(null);
  const [market, setMarket] = useState<LandingMarket | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    let live = true;
    const load = () =>
      void loadLandingMarket()
        .then((next) => {
          if (!live) return;
          if (next) setMarket(next);
          else setFailed(true);
        })
        .catch(() => {
          if (live) setFailed(true);
        });
    if (typeof IntersectionObserver === "undefined") {
      load();
      return () => {
        live = false;
      };
    }
    const seen = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        seen.disconnect();
        load();
      },
      { rootMargin: "600px" },
    );
    seen.observe(node);
    return () => {
      live = false;
      seen.disconnect();
    };
  }, []);
  return { ref, market, failed };
}

export function LiveMarket() {
  const { ref, market, failed } = useMarket();
  return (
    <section id="market" ref={ref} className={cn(SECTION, "pt-24")}>
      <Heading title="What's moving right now." body="The same list the desk opens on, read from live pools. Pick a coin to see its page. No account needed." />
      {failed ? (
        <p className="landing-card mt-10 text-sm text-[var(--land-muted)]">
          Live prices aren&apos;t answering right now. The{" "}
          <Link to="/status" className="font-semibold text-white underline">
            status page
          </Link>{" "}
          shows which source is down.
        </p>
      ) : (
        <>
          <dl className="mt-10 grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
            {[
              ["Coins on the list", market ? String(market.coins) : null],
              ["Traded in 24 hours", market?.volume],
              ["Up on the day", market ? `${market.up} of ${market.coins}` : null],
              ["Buys and sells, 24h", market?.trades],
            ].map(([label, value]) => (
              <div key={label} className="border-l-2 border-[#c8f169]/50 pl-4">
                <dt className="text-xs text-[var(--land-muted)]">{label}</dt>
                <dd className="mt-1 h-8 font-display text-2xl font-bold tabular-nums tracking-[-0.03em]">{value ?? <span className="block h-6 w-20 animate-pulse rounded bg-white/[0.06]" />}</dd>
              </div>
            ))}
          </dl>
          <div className="landing-card mt-8 p-0">
            <table className="w-full text-sm tabular-nums">
              <caption className="sr-only">Trending coins with price, change, market cap, liquidity, volume and share of buys</caption>
              <thead>
                <tr className="text-right text-xs text-[var(--land-muted)]">
                  <th scope="col" className="px-4 py-3 text-left font-medium sm:px-5">Coin</th>
                  <th scope="col" className="hidden px-3 font-medium md:table-cell">Price</th>
                  <th scope="col" className="hidden px-3 font-medium sm:table-cell">1h</th>
                  <th scope="col" className="px-3 font-medium">24h</th>
                  <th scope="col" className="px-4 font-medium sm:px-3">Market cap</th>
                  <th scope="col" className="hidden px-3 font-medium md:table-cell">Liquidity</th>
                  <th scope="col" className="hidden px-3 font-medium sm:table-cell">Volume 24h</th>
                  <th scope="col" className="hidden w-36 px-5 font-medium lg:table-cell">Buys / sells</th>
                </tr>
              </thead>
              <tbody>
                {market
                  ? market.rows.map((row) => (
                      <tr key={row.href} className="relative border-t border-[var(--land-line)] text-right hover:bg-white/[0.03]">
                        <th scope="row" className="w-2/5 max-w-0 px-4 py-3 text-left sm:w-[30%] sm:px-5">
                          <a href={row.href} className="block truncate font-semibold after:absolute after:inset-0 hover:text-[#c8f169]">
                            {row.sym}
                          </a>
                          <span className="block truncate text-xs font-normal text-[var(--land-muted)]">
                            {row.name} · {row.chain}
                          </span>
                        </th>
                        <td className="hidden px-3 md:table-cell">{row.price}</td>
                        <td className={cn("hidden px-3 sm:table-cell", upDown(row.h1))}>{pctText(row.h1)}</td>
                        <td className={cn("px-3 font-semibold", upDown(row.h24))}>{pctText(row.h24)}</td>
                        <td className="px-4 font-semibold sm:px-3">{row.marketCap}</td>
                        <td className="hidden px-3 md:table-cell">{row.liquidity}</td>
                        <td className="hidden px-3 sm:table-cell">{row.volume}</td>
                        <td className="hidden px-5 lg:table-cell">
                          {row.buyShare == null ? (
                            "—"
                          ) : (
                            <span className="flex items-center gap-2" title={`${Math.round(row.buyShare * 100)}% of trades were buys`}>
                              <span aria-hidden className="flex h-1.5 flex-1 gap-px overflow-hidden rounded-full">
                                <span className="bg-[#3ee08f]" style={{ width: `${row.buyShare * 100}%` }} />
                                <span className="flex-1 bg-[#ff5470]" />
                              </span>
                              <span className="w-8 text-xs text-[var(--land-muted)]">{Math.round(row.buyShare * 100)}%</span>
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  : Array.from({ length: 8 }, (_, i) => (
                      <tr key={i} aria-hidden className="border-t border-[var(--land-line)]">
                        <td colSpan={8} className="px-5 py-3">
                          <span className="block h-9 animate-pulse rounded-lg bg-white/[0.04]" />
                        </td>
                      </tr>
                    ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs text-[var(--land-muted)]">Market data from DexScreener. Being listed here isn&apos;t a recommendation.</p>
        </>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- safety score

/** Weights and deductions as scored in src/lib/safety.ts. Keep the two in step. */
const PARTS = [
  {
    title: "Rug check",
    weight: 35,
    color: "bg-[#c8f169]",
    body: "Can the team print more coins, freeze your wallet, or pull the liquidity?",
    hurts: ["Mint still on: 25 points off", "Freeze still on: 25 points off, and the total can't pass 39", "Under half the liquidity locked: 10 points off"],
  },
  {
    title: "Holder spread",
    weight: 25,
    color: "bg-[#3ee08f]",
    body: "How much of the coin sits in a few wallets, with pools and lockers taken out.",
    hurts: ["One wallet with 50% or more: 55 points off", "Top ten with 70% or more: 35 points off", "Linked insider wallets: 6 points off each, up to 30"],
  },
  {
    title: "Dev wallet",
    weight: 20,
    color: "bg-[#6cc4ff]",
    body: "What the creator still holds, and what happened to the other coins they made.",
    hurts: ["Dev holding 20% or more: 50 points off", "Ten or more other coins: 40 points off", "Rugged a coin before: the total can't pass 35"],
  },
  {
    title: "Launch",
    weight: 20,
    color: "bg-[#b49cff]",
    body: "Who bought in the first seconds, and whether those wallets belong together.",
    hurts: ["Bundled wallets that bought in the first block", "Snipers in the next two seconds or so", "Early wallets still holding a big share"],
  },
];

export function SafetySection() {
  return (
    <section id="safety" className={SECTION}>
      <Heading
        title="How a coin gets its score."
        body="Every coin gets a number from 0 to 100, built from four checks. You see each part and the reason behind it. The score is information: it never blocks a trade, and a high one is not a promise."
      />
      <div aria-hidden className="mt-10 flex h-3 gap-1 overflow-hidden rounded-full">
        {PARTS.map((part) => (
          <span key={part.title} className={part.color} style={{ width: `${part.weight}%` }} />
        ))}
      </div>
      <div className="mt-6 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
        {PARTS.map((part) => (
          <article key={part.title}>
            <h3 className="flex items-center gap-2 font-bold">
              <span aria-hidden className={cn("size-2.5 rounded-full", part.color)} />
              {part.title}
              <span className="ml-auto font-display text-xl tabular-nums text-[var(--land-muted)]">{part.weight}%</span>
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-[var(--land-muted)]">{part.body}</p>
            <ul className="mt-4 space-y-2 border-t border-[var(--land-line)] pt-4 text-[0.8125rem] leading-snug">
              {part.hurts.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </article>
        ))}
      </div>
      <div className="landing-card mt-12 grid gap-6 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <p className="text-sm leading-relaxed text-[var(--land-muted)]">
          <span className="font-bold text-white">It keeps watching after you open the coin.</span> On Solana, the live rug watch re-reads the dev, bundle and sniper wallets and the pool, and flags a dev sell, a dump or drained liquidity while you&apos;re on the page. Flags on coins people star or hold are graded a day later, in public.
        </p>
        <Link to="/track-record" className="landing-ghost">
          See the track record
        </Link>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- a swap, step by step

const FEE_SOL = SWAP_FEE_BPS / 10_000;

const SWAP_STEPS = [
  { title: "Price", body: "The ticket asks Jupiter for a live route and shows what you get, the least you'd accept, and how far your trade moves the price. At 10% or more it asks you to press twice.", fails: "No route, or the pool is too thin for the size." },
  { title: "Approve", body: "MemeTrack checks the transaction it got back before your wallet opens. If it doesn't match what you asked for, it stops there. Then you sign it in Phantom, Solflare or Backpack.", fails: "You cancel, or there isn't enough SOL left for fees." },
  { title: "Send", body: "The signed swap goes to the network with the priority fee you picked: off, auto, fast, turbo, or your own tip.", fails: "The network is busy and the transaction expires. Nothing is spent on the swap." },
  { title: "Confirm", body: "The card waits for Solana, then shows what landed with a Solscan link. Only confirmed swaps go in your history.", fails: "The price moved past your slippage. One tap retries with more room." },
];

export function SwapSection() {
  return (
    <section id="trade" className={cn(SECTION, "grid gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]")}>
      <div className="lg:sticky lg:top-10 lg:self-start">
        <Heading
          title={
            <>
              Your keys.
              <br />
              <span className="lime-text">Every step shown.</span>
            </>
          }
          body="A wallet swap is a real trade on Solana. MemeTrack never holds your money and can't sign for you. Here is what happens between the tap and the coin."
        />
        {SWAP_FEE_BPS > 0 ? (
          <dl className="landing-card mt-8 p-5 text-sm tabular-nums">
            <div className="flex justify-between gap-4 pb-3">
              <dt className="text-[var(--land-muted)]">You spend</dt>
              <dd className="font-semibold">1 SOL</dd>
            </div>
            <div className="flex justify-between gap-4 border-t border-[var(--land-line)] py-3">
              <dt className="text-[var(--land-muted)]">MemeTrack fee, {SWAP_FEE_LABEL}</dt>
              <dd className="font-semibold">{Number(FEE_SOL.toFixed(4))} SOL</dd>
            </div>
            <div className="flex justify-between gap-4 border-t border-[var(--land-line)] pt-3">
              <dt className="text-[var(--land-muted)]">Goes into the coin</dt>
              <dd className="font-semibold">{Number((1 - FEE_SOL).toFixed(4))} SOL</dd>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-[var(--land-muted)]">Solana&apos;s network fee and your priority fee come on top. Paper trades have no fees.</p>
          </dl>
        ) : null}
      </div>
      <ol className="relative">
        {SWAP_STEPS.map((step, index) => (
          <li key={step.title} className="relative flex gap-5 pb-10 last:pb-0">
            {index < SWAP_STEPS.length - 1 ? <span aria-hidden className="absolute bottom-0 left-5 top-10 w-px bg-[var(--land-line)]" /> : null}
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#c8f169] font-display text-lg font-extrabold text-[#0b1203]">{index + 1}</span>
            <div className="min-w-0 pt-1.5">
              <h3 className="font-display text-xl font-bold tracking-[-0.02em]">{step.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-[var(--land-muted)]">{step.body}</p>
              <p className="mt-2 text-[0.8125rem] leading-relaxed">
                <span className="font-semibold text-[#ff8a9e]">Can stop here:</span> {step.fails}
              </p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

// ---------------------------------------------------------------- paper next to wallet

const COMPARE: [string, string, string][] = [
  ["Money", "$10,000 of practice cash", "The SOL in your own wallet"],
  ["Prices", "Live, re-checked by the server", "Live quote from Jupiter"],
  ["Fees", "None", SWAP_FEE_BPS > 0 ? `${SWAP_FEE_LABEL} plus network and priority fees` : "Network and priority fees"],
  ["Limit and take profit", "Fill by themselves, even with the site closed", "Fill on-chain through Jupiter, or you approve when they hit"],
  ["Stop loss", "Fills by itself", "Watched around the clock. You get an alert and approve the sell"],
  ["Copying a trader", "Buys and sells on its own", "You approve each copy"],
  ["Trader ranks", "Counts", "Doesn't count"],
];

export function CompareSection() {
  return (
    <section id="paper" className={SECTION}>
      <Heading title="Practice first, or go straight in." body="The desk works the same way in both modes. This is what changes when real money is involved." />
      <div className="landing-card mt-10 p-0">
        <table className="w-full table-fixed text-left text-[0.8125rem] leading-snug sm:text-sm">
          <caption className="sr-only">Paper trading compared with trading from your wallet</caption>
          <thead>
            <tr>
              <td className="w-[28%] px-4 py-4 sm:px-6" />
              <th scope="col" className="px-3 py-4 font-display text-lg font-bold sm:px-6 sm:text-xl">Paper</th>
              <th scope="col" className="px-3 py-4 font-display text-lg font-bold sm:px-6 sm:text-xl">Wallet</th>
            </tr>
          </thead>
          <tbody>
            {COMPARE.map(([label, paper, wallet]) => (
              <tr key={label} className="border-t border-[var(--land-line)] align-top">
                <th scope="row" className="break-words px-4 py-3.5 font-medium text-[var(--land-muted)] sm:px-6">{label}</th>
                <td className="px-3 py-3.5 sm:px-6">{paper}</td>
                <td className="px-3 py-3.5 sm:px-6">{wallet}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- everything on the desk

const GROUPS: { title: string; items: [string, string][] }[] = [
  {
    title: "Find coins",
    items: [
      ["Trending on six chains", "Solana, Ethereum, Base, BNB Chain, Arbitrum and Avalanche in one list."],
      ["Launches", "New Solana pools under a day old, filtered by safety, liquidity and age."],
      ["Narratives", "Twelve themes, from dogs to AI, each with a heat score."],
      ["Chain tracker", "Swaps of $500 and up, new pools, and liquidity that moved."],
    ],
  },
  {
    title: "Check them",
    items: [
      ["Top holders and dev", "The biggest wallets, tagged, and what they did in the last hour."],
      ["Full chart", "Candles from one second to a month, indicators, drawing tools, and your own fills."],
      ["Price impact", "What a $100 or a $10,000 trade would cost in that pool."],
      ["Browser extension", "The same safety panel on pump.fun, DexScreener and others."],
    ],
  },
  {
    title: "Trade them",
    items: [
      ["Orders", "Limit, take profit, stop loss, trailing stop and breakout."],
      ["Copy trading", "Follow a wallet or a trader with your own size, caps and exits."],
      ["Launch sniper", "Rules that pick new launches, with a daily limit you set."],
      ["Alerts", "Push or Telegram for moves, launches, wallets and rug warnings."],
    ],
  },
  {
    title: "Keep score",
    items: [
      ["Portfolio", "Up to eight wallets together, with cost and open profit per coin."],
      ["Calendar and analytics", "Daily results, win rate, hold times, best and worst trades."],
      ["Tax export", "FIFO, HIFO or average cost, laid out like Form 8949."],
      ["Weekly seasons", "Everyone starts with $10,000 on Monday. The top three win plan time."],
    ],
  },
];

export function DeskSection() {
  return (
    <section id="desk" className={SECTION}>
      <Heading title="Everything on the desk." body="All of this is in the free account. Paid plans only cover the Learn course." />
      <div className="mt-12 space-y-12">
        {GROUPS.map((group) => (
          <div key={group.title} className="grid gap-6 border-t border-[var(--land-line)] pt-6 lg:grid-cols-[12rem_minmax(0,1fr)]">
            <h3 className="font-display text-2xl font-bold tracking-[-0.03em]">{group.title}</h3>
            <dl className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
              {group.items.map(([name, body]) => (
                <div key={name}>
                  <dt className="font-bold">{name}</dt>
                  <dd className="mt-1 text-sm leading-relaxed text-[var(--land-muted)]">{body}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- questions

const ASKED = ["custody", "free", "paper", "cost", "rug", "orders", "failed"];

export function QuestionsSection() {
  const all = FAQ.flatMap((section) => section.items);
  const items = ASKED.map((id) => all.find((item) => item.id === id)).filter((item) => item !== undefined);
  return (
    <section id="questions" className={cn(SECTION, "grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]")}>
      <div>
        <Heading title="Before you start." body="The questions people ask first." />
        <Link to="/help" className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-[#c8f169] hover:underline">
          All questions
          <ArrowRight className="size-4" aria-hidden />
        </Link>
      </div>
      <div className="border-b border-[var(--land-line)]">
        {items.map((item) => (
          <details key={item.id} className="group border-t border-[var(--land-line)]">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 font-semibold [&::-webkit-details-marker]:hidden">
              {item.q}
              <ChevronDown aria-hidden className="size-4 shrink-0 text-[var(--land-muted)] group-open:rotate-180" />
            </summary>
            <div className="space-y-2 pb-5 pr-8 text-sm leading-relaxed text-[var(--land-muted)]">
              {item.a.map((line) => (
                <p key={line}>{line}</p>
              ))}
            </div>
          </details>
        ))}
      </div>
    </section>
  );
}
