import { Link } from "@tanstack/react-router";
import { SignedIn, SignedOut } from "@/lib/auth/gates";
import { LogoMark } from "@/components/logo";
import { LegalLinks } from "@/components/legal";
import { SWAP_FEE_BPS, SWAP_FEE_LABEL } from "@/lib/swap-fee";

const BARS = [22, 38, 30, 58, 36, 72, 44, 86, 40, 64, 28, 90, 48, 76];

export function Landing() {
  return (
    <div className="landing">
      <div className="landing-stars" />
      <div className="landing-horizon" />
      <div className="landing-glow" />
      <div className="landing-orbit" aria-hidden="true" />

      <nav className="relative z-10 mx-auto flex h-16 w-full max-w-6xl items-center gap-4 px-5">
        <span className="flex items-center gap-2 text-sm font-semibold tracking-tight">
          <LogoMark size={24} className="shrink-0" />
          MemeTrack
        </span>
        <div className="ml-8 hidden items-center gap-6 text-sm text-white/70 sm:flex">
          <a href="#desk">Desk</a>
          <a href="#trade">Trade</a>
        </div>
        <SignedOut>
          <Link to="/login" className="ml-auto text-sm text-white/80">
            Log in
          </Link>
        </SignedOut>
        <SignedIn>
          <Link to="/app" className="ml-auto rounded-full bg-white px-3 py-1.5 text-sm font-semibold text-black">
            Open terminal
          </Link>
        </SignedIn>
      </nav>

      <header className="relative z-10 mx-auto flex min-h-[calc(100dvh-4rem)] max-w-5xl flex-col items-center px-5 pb-10 pt-10 text-center sm:pt-16">
        <p className="rise text-sm tracking-wide text-white/55">Paper, rug check, and in-app Solana swaps. Free.</p>
        <h1 className="mt-5 text-[3.2rem] font-semibold leading-[0.92] tracking-tight sm:text-7xl">
          <span className="rise d1 block">Buy and sell</span>
          <span className="rise d2 block text-white/75">without leaving.</span>
        </h1>
        <p className="rise d3 mx-auto mt-6 max-w-xl text-base leading-relaxed text-white/65 sm:text-lg">
          Connect Phantom, Solflare, or Backpack. Add SOL to that wallet, then buy or sell a Solana coin on the ticket. You sign every swap.{SWAP_FEE_BPS > 0 ? ` A ${SWAP_FEE_LABEL} fee is taken in SOL.` : ""} Paper trading stays free.
        </p>
        <div className="rise d4 mt-8 flex flex-wrap items-center justify-center gap-3">
          <SignedOut>
            <Link to="/login" className="landing-cta">
              Open the desk
            </Link>
          </SignedOut>
          <SignedIn>
            <Link to="/app" className="landing-cta">
              Open the desk
            </Link>
          </SignedIn>
          <a href="#trade" className="landing-ghost">
            How trading works
          </a>
        </div>

        <div id="desk" className="mt-auto grid w-full gap-4 pt-12 md:grid-cols-3">
          {[
            ["Connect", "Phantom, Solflare, or Backpack. The address and SOL balance sit in the header."],
            ["Add SOL", "Copy your address and send SOL from an exchange. MemeTrack never holds it."],
            ["Buy and sell", "The ticket routes Solana swaps through Jupiter. You approve in the wallet."],
          ].map(([title, body], index) => (
            <article key={title} className={index === 0 ? "floaty landing-card text-left md:col-span-1" : "landing-card text-left"}>
              <p className="text-xs text-emerald-300">Free</p>
              <h2 className="mt-2 text-xl font-semibold">{title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-white/65">{body}</p>
              {index === 0 ? (
                <div className="mt-4 flex h-24 items-end gap-1">
                  {BARS.slice(0, 10).map((height, bar) => (
                    <span key={bar} className={bar % 4 === 2 ? "candle down" : "candle"} style={{ height: `${height}%` }} />
                  ))}
                </div>
              ) : null}
            </article>
          ))}
        </div>
      </header>

      <section id="trade" className="relative z-10 mx-auto max-w-3xl px-5 pb-24 pt-8 text-center">
        <p className="text-xs uppercase tracking-[0.18em] text-white/40">On the desk</p>
        <h2 className="mt-3 text-4xl font-semibold tracking-tight sm:text-5xl">Your keys. Their pool.</h2>
        <p className="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-white/65">
          A wallet swap is a real on-chain trade. Paper mode is still there when you want a $10,000 practice book. Rug notes stay informational and do not block a buy. Other chains open the venue you picked.
        </p>
        <ol className="mx-auto mt-8 grid max-w-lg gap-2 text-left">
          {[
            ["Connect a wallet", "One tap in the header. Pick Phantom, Solflare, or Backpack if more than one is installed."],
            ["Add SOL", "Copy the address and fund it. Refresh shows the new balance."],
            ["Buy or sell", "Enter a dollar size. 25, 50, and 90 percent of your SOL are one tap. Sell uses what you hold."],
          ].map(([title, body], index) => (
            <li key={title} className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3">
              <span className="text-xs tabular-nums text-white/35">{String(index + 1).padStart(2, "0")}</span>
              <span className="mt-1 block text-sm font-medium">{title}</span>
              <span className="text-xs leading-relaxed text-white/50">{body}</span>
            </li>
          ))}
        </ol>
      </section>

      <footer className="relative z-10 mx-auto flex max-w-6xl flex-col items-center gap-2 border-t border-white/10 px-5 py-6 text-center sm:flex-row sm:justify-between sm:text-left">
        <p className="text-xs text-white/40">Memecoins are high risk. Not financial advice. Paper trading is simulated.</p>
        <LegalLinks tone="dark" className="justify-center" />
      </footer>
    </div>
  );
}
