import { Link } from "@tanstack/react-router";
import { SignedIn, SignedOut } from "@/lib/auth/gates";
import { CompareSection, DeskSection, QuestionsSection, SwapSection } from "@/components/landing-detail";
import { ScoreSection } from "@/components/landing-score";
import { QuoteSheet } from "@/components/landing-sheet";
import { LogoMark } from "@/components/logo";
import { LegalLinks } from "@/components/legal";
import { SWAP_FEE_BPS, SWAP_FEE_LABEL } from "@/lib/swap-fee";

/**
 * The homepage. Memecoins are quoted here the way over-the-counter stocks used to be: on a pink
 * sheet. The live sheet is the picture, so there is no illustration and nothing made up on it.
 */

export function Wordmark() {
  return (
    <span className="flex items-center gap-2">
      <LogoMark size={28} className="shrink-0" />
      <span className="font-display text-2xl font-bold leading-none">MemeTrack</span>
    </span>
  );
}

const SECTIONS = [
  ["#score", "Safety score"],
  ["#trade", "Trading"],
  ["#desk", "Features"],
] as const;

function OpenDesk() {
  return (
    <>
      <SignedOut>
        <Link to="/login" className="landing-cta">
          Open a free account
        </Link>
      </SignedOut>
      <SignedIn>
        <Link to="/app" className="landing-cta">
          Open the desk
        </Link>
      </SignedIn>
    </>
  );
}

export function Landing() {
  return (
    <div className="landing">
      <nav aria-label="Main" className="mx-auto flex h-16 w-full max-w-[84rem] items-center gap-5 px-4 sm:px-8">
        <Wordmark />
        <div className="ml-auto flex items-center gap-6 font-medium">
          {SECTIONS.map(([href, label]) => (
            <a key={href} href={href} className="hidden hover:underline md:inline">
              {label}
            </a>
          ))}
          <Link to="/pricing" className="hidden hover:underline sm:inline">
            Pricing
          </Link>
          <SignedOut>
            <Link to="/login" search={{ mode: "login" }} className="landing-link py-2 font-semibold">
              Log in
            </Link>
          </SignedOut>
          <SignedIn>
            <Link to="/app" className="landing-link py-2 font-semibold">
              Open the desk
            </Link>
          </SignedIn>
        </div>
      </nav>

      <main id="main">
        <header className="mx-auto grid max-w-[84rem] gap-x-16 gap-y-6 px-4 pt-8 pb-10 sm:px-8 sm:pt-12 lg:grid-cols-[minmax(0,1fr)_25rem] lg:items-end">
          <h1 className="font-display text-[clamp(3.25rem,8.6vw,7.25rem)] font-bold leading-[0.88]">
            Check the coin before you buy it.
          </h1>
          <div>
            <p className="text-lg leading-snug">
              MemeTrack lists the memecoins trading right now, scores each one for rug risk, and lets you buy from your own wallet. Or practice first with
              $10,000 of paper money.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
              <OpenDesk />
              <a href="#trade" className="landing-link py-2 font-semibold">
                How a trade works
              </a>
            </div>
            <p className="mt-4 text-sm text-[var(--land-muted)]">
              Free to use. {SWAP_FEE_BPS > 0 ? `Real swaps cost ${SWAP_FEE_LABEL}. ` : ""}You sign every trade, and we never hold your keys.
            </p>
          </div>
        </header>

        <QuoteSheet />
        <ScoreSection />
        <SwapSection />
        <CompareSection />
        <DeskSection />
        <QuestionsSection />
      </main>

      <footer className="landing-dark pt-14 pb-10">
        <div className="mx-auto max-w-[84rem] px-4 sm:px-8">
          <div className="flex flex-wrap items-end justify-between gap-x-16 gap-y-6">
            <p className="max-w-3xl font-display text-4xl font-bold leading-[0.95] sm:text-6xl">Start with paper money. Lose some of that first.</p>
            <OpenDesk />
          </div>
          <div className="mt-14 flex flex-wrap items-center justify-between gap-x-10 gap-y-4 border-t border-[var(--land-line)] pt-6 text-sm text-[var(--land-muted)]">
            <Wordmark />
            <LegalLinks tone="land" />
          </div>
          <p className="mt-5 text-sm text-[var(--land-muted)]">Memecoins are high risk. Nothing here is financial advice. Paper trading is simulated.</p>
        </div>
      </footer>
    </div>
  );
}
