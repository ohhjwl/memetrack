import { Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { FAQ } from "@/lib/faq";
import { SWAP_FEE_BPS, SWAP_FEE_LABEL } from "@/lib/swap-fee";

/** The homepage below the score: a swap step by step, paper next to wallet, the feature index, and questions. */

const BAND = "mx-auto max-w-[84rem] scroll-mt-6 px-4 sm:px-8";
const H2 = "font-display text-5xl font-bold leading-[0.92] sm:text-6xl";

const FEE_SOL = SWAP_FEE_BPS / 10_000;

const SWAP_STEPS = [
  { title: "Price", body: "The ticket asks Jupiter for a live route and shows what you get, the least you'd accept, and how far your trade moves the price. At 10% or more it asks you to press twice.", fails: "No route, or the pool is too thin for the size." },
  { title: "Approve", body: "MemeTrack checks the transaction it got back before your wallet opens. If it doesn't match what you asked for, it stops there. Then you sign it in Phantom, Solflare or Backpack.", fails: "You cancel, or there isn't enough SOL left for fees." },
  { title: "Send", body: "The signed swap goes to the network with the priority fee you picked: off, auto, fast, turbo, or your own tip.", fails: "The network is busy and the transaction expires. Nothing is spent on the swap." },
  { title: "Confirm", body: "The card waits for Solana, then shows what landed with a Solscan link. Only confirmed swaps go in your history.", fails: "The price moved past your slippage. One tap retries with more room." },
];

export function SwapSection() {
  return (
    <section id="trade" className={`${BAND} pt-20 sm:pt-28`}>
      <h2 className={`${H2} max-w-4xl`}>A real trade has four steps. Any of them can stop it.</h2>
      <p className="mt-5 max-w-2xl text-lg leading-snug">
        MemeTrack can&apos;t move your money. It builds the swap, you sign it in Phantom, Solflare or Backpack, and Solana settles it.
      </p>
      <ol className="mt-12 grid gap-x-8 sm:grid-cols-2 lg:grid-cols-4">
        {SWAP_STEPS.map((step) => (
          <li key={step.title} className="flex flex-col border-t-2 border-current pt-3 pb-10">
            <h3 className="font-display text-3xl font-bold">{step.title}</h3>
            <p className="mt-2 leading-snug">{step.body}</p>
            <p className="mt-4 text-[0.9375rem] leading-snug text-[var(--land-muted)]">
              <span className="font-semibold text-[var(--land-down)]">Stops if:</span> {step.fails}
            </p>
          </li>
        ))}
      </ol>
      {SWAP_FEE_BPS > 0 ? (
        <p className="max-w-3xl text-lg leading-snug">
          Spend 1 SOL and {Number(FEE_SOL.toFixed(4))} SOL is our {SWAP_FEE_LABEL} fee. The other {Number((1 - FEE_SOL).toFixed(4))} SOL goes into the coin.
          Solana&apos;s network fee and your priority fee come on top. Paper trades cost nothing.
        </p>
      ) : null}
    </section>
  );
}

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
    <section id="paper" className={`${BAND} pt-20 sm:pt-28`}>
      <h2 className={H2}>Paper or wallet, same desk.</h2>
      <table className="mt-10 w-full table-fixed text-left leading-snug max-sm:text-[0.9375rem]">
        <caption className="sr-only">Paper trading compared with trading from your wallet</caption>
        <thead>
          <tr className="border-b-2 border-current align-bottom">
            <td className="w-[27%]" />
            <th scope="col" className="py-2 pr-4 font-display text-2xl font-bold sm:text-3xl">Paper</th>
            <th scope="col" className="py-2 font-display text-2xl font-bold sm:text-3xl">Wallet</th>
          </tr>
        </thead>
        <tbody>
          {COMPARE.map(([label, paper, wallet]) => (
            <tr key={label} className="border-b border-[var(--land-line)] align-top">
              <th scope="row" className="py-3 pr-3 font-semibold">{label}</th>
              <td className="py-3 pr-4">{paper}</td>
              <td className="py-3">{wallet}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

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
    <section id="desk" className={`${BAND} pt-20 sm:pt-28`}>
      <div className="grid gap-x-16 gap-y-5 lg:grid-cols-[minmax(0,1fr)_25rem] lg:items-end">
        <h2 className={H2}>What&apos;s on the desk.</h2>
        <p className="text-lg leading-snug">All of this comes with the free account. Paid plans only add the Learn course.</p>
      </div>
      <figure className="mt-10">
        <img
          src="/landing/coin.webp"
          alt="A coin open on the desk: candle chart with buys and sells marked, and the buy ticket beside it"
          width={2400}
          height={1350}
          loading="lazy"
          decoding="async"
          className="h-auto w-full rounded-md max-sm:hidden"
        />
        <img src="/landing/phone.webp" alt="The coin list on a phone" width={780} height={1400} loading="lazy" decoding="async" className="mx-auto h-auto w-full rounded-md sm:hidden" />
        <figcaption className="mt-2 text-sm text-[var(--land-muted)]">The desk with a demo coin open.</figcaption>
      </figure>
      <div className="mt-12 grid gap-x-10 gap-y-12 sm:grid-cols-2 lg:grid-cols-4">
        {GROUPS.map((group) => (
          <div key={group.title}>
            <h3 className="border-b-2 border-current pb-2 font-display text-3xl font-bold">{group.title}</h3>
            <dl>
              {group.items.map(([name, body]) => (
                <div key={name} className="border-b border-[var(--land-line)] py-3">
                  <dt className="font-semibold">{name}</dt>
                  <dd className="mt-0.5 text-[0.9375rem] leading-snug text-[var(--land-muted)]">{body}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
    </section>
  );
}

const ASKED = ["custody", "free", "paper", "cost", "rug", "orders", "failed"];

export function QuestionsSection() {
  const all = FAQ.flatMap((section) => section.items);
  const items = ASKED.map((id) => all.find((item) => item.id === id)).filter((item) => item !== undefined);
  return (
    <section id="questions" className={`${BAND} grid gap-x-16 gap-y-8 py-20 sm:py-28 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]`}>
      <div>
        <h2 className={H2}>Asked a lot.</h2>
        <Link to="/help" className="landing-link mt-4 inline-block py-1 font-semibold">
          All questions
        </Link>
      </div>
      <div className="border-b border-[var(--land-line)]">
        {items.map((item) => (
          <details key={item.id} className="group border-t border-[var(--land-line)]">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 text-lg font-semibold [&::-webkit-details-marker]:hidden">
              {item.q}
              <Plus aria-hidden className="size-5 shrink-0 group-open:rotate-45" />
            </summary>
            <div className="max-w-2xl space-y-2 pb-6 pr-8 leading-relaxed">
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
