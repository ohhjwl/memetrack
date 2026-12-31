import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { LogoMark } from "@/components/logo";
import { INSTAGRAM_URL } from "@/lib/instagram";
import { cn } from "@/lib/utils";
import { SWAP_FEE_LABEL } from "@/lib/swap-fee";

/**
 * Terms of Service, Privacy Policy and Risk disclosure.
 *
 * These are plain-English drafts written for MemeTrack. They are not legal advice. Have a lawyer in your
 * country read them before relying on them, and fill in the operator details below.
 */

/** Shown on every page. Change when the text changes. */
export const LEGAL_UPDATED = "1 December 2026";

/** Who runs the site. Replace with your legal name or company, and your country or state. */
export const OPERATOR = "the operator of MemeTrack";
export const GOVERNING_LAW = "the place where the operator lives";

/** A support email you check. Leave empty to point people to Instagram instead. */
export const CONTACT_EMAIL = "";

export type LegalDoc = "terms" | "privacy" | "risk";

export const LEGAL_DOCS: { id: LegalDoc; to: "/terms" | "/privacy" | "/risk"; title: string; short: string }[] = [
  { id: "terms", to: "/terms", title: "Terms of Service", short: "Terms" },
  { id: "privacy", to: "/privacy", title: "Privacy Policy", short: "Privacy" },
  { id: "risk", to: "/risk", title: "Risk disclosure", short: "Risk" },
];

function Contact() {
  return CONTACT_EMAIL ? (
    <a className="underline hover:text-fg" href={`mailto:${CONTACT_EMAIL}`}>
      {CONTACT_EMAIL}
    </a>
  ) : (
    <a className="underline hover:text-fg" href={INSTAGRAM_URL} target="_blank" rel="noreferrer">
      a message on Instagram
    </a>
  );
}

function DocLink({ to, children }: { to: "/terms" | "/privacy" | "/risk"; children: ReactNode }) {
  return (
    <Link to={to} className="underline hover:text-fg">
      {children}
    </Link>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-6">
      <h2 className="text-[0.9375rem] font-semibold tracking-tight text-fg">{title}</h2>
      <div className="mt-1.5 space-y-2.5 text-sm leading-relaxed text-muted">{children}</div>
    </section>
  );
}

function List({ items }: { items: ReactNode[] }) {
  return (
    <ul className="list-disc space-y-1.5 pl-5 marker:text-faint">
      {items.map((item, index) => (
        <li key={index}>{item}</li>
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------------------------------------------ */

export function RiskBody() {
  return (
    <div>
      <div className="mt-4 rounded-2xl border border-down/40 bg-down/10 px-4 py-3 text-sm leading-relaxed text-fg">
        Memecoins are extremely risky. Most go to zero, often within hours. Only trade money you can afford to lose
        completely.
      </div>
      <Block title="Not financial advice">
        <p>
          Nothing on MemeTrack is financial, investment, legal or tax advice, or a recommendation to buy, sell or hold
          any coin. Trending lists, the trader board, safety scores, rug checks, alerts, the Learn course and anything
          else on the site are information only. You make your own decisions and you are responsible for the results.
        </p>
      </Block>
      <Block title="Why memecoins are high risk">
        <List
          items={[
            "Prices can fall 90% or more in minutes. Many coins never recover.",
            "Liquidity can be thin or pulled. You may not be able to sell at the price shown, or at all.",
            "Creators and early holders can dump, mint more, freeze accounts or abandon the coin (a rug pull).",
            "Coins are unregulated. There is usually no company, no audit and no one to get money back from.",
            "Scam coins copy real names and logos. Always check the contract address.",
            "Gains and losses may be taxable where you live.",
          ]}
        />
      </Block>
      <Block title="Safety scores and rug checks are not guarantees">
        <p>
          Safety scores, rug labels and holder data come from automated checks and third-party feeds such as RugCheck
          and DexScreener. They can be wrong, late or incomplete, and a good score does not mean a coin is safe. A bad
          score does not stop you from buying.
        </p>
      </Block>
      <Block title="Paper trading is simulated">
        <p>
          Paper trades use pretend money. Fills use the price we see at that moment and ignore slippage, fees, failed
          transactions and thin liquidity, so real results would usually be worse. Paper profits, leaderboard ranks and
          trader profiles are not real returns and say nothing about anyone's real wallet. Do not copy a trader because
          of their paper results.
        </p>
      </Block>
      <Block title="Real swaps are final">
        <p>
          A wallet swap is a real on-chain trade routed through Jupiter. You sign it in your own wallet and it cannot be
          reversed. A {SWAP_FEE_LABEL} fee is taken in SOL on each swap, on top of network and priority fees. Quotes can change
          before your transaction lands. MemeTrack never holds your funds or keys and cannot recover a lost wallet,
          a wrong address or a bad trade.
        </p>
      </Block>
      <Block title="Data can be wrong">
        <p>
          Prices, charts, market caps, the tape, perp quotes and alerts come from public APIs. They can be delayed,
          missing or wrong. Alerts can arrive late or not at all. Do not rely on them for time-critical decisions.
        </p>
      </Block>
    </div>
  );
}

export function TermsBody() {
  return (
    <div>
      <Block title="1. Agreement">
        <p>
          These terms are an agreement between you and {OPERATOR} (“we”, “us”) for your use of memetrack.lol and its
          apps (“MemeTrack”). By creating an account, buying a plan or using the site, you agree to these terms, the{" "}
          <DocLink to="/privacy">Privacy Policy</DocLink> and the <DocLink to="/risk">Risk disclosure</DocLink>. If you
          do not agree, do not use MemeTrack.
        </p>
      </Block>
      <Block title="2. Who can use it">
        <p>
          You must be at least 18 and legally allowed to use crypto information and trading tools where you live. Do
          not use MemeTrack where that would break the law, including sanctions laws. You are responsible for the
          accuracy of your account details and for keeping your password safe.
        </p>
      </Block>
      <Block title="3. What MemeTrack is and is not">
        <p>
          MemeTrack is a non-custodial tool. It shows public market data, lets you paper trade with pretend money, ranks
          accounts by paper results, sends alerts, teaches through the Learn course, and lets you build Solana swaps
          that you sign in your own wallet.
        </p>
        <p>
          We are not a broker, exchange, bank, money transmitter or adviser. We never hold your crypto or private keys,
          we do not execute trades on your behalf, and we cannot reverse, cancel or refund an on-chain transaction.
        </p>
      </Block>
      <Block title="4. No advice, and you take the risk">
        <p>
          Nothing on MemeTrack is financial, investment, legal or tax advice. Memecoins are extremely high risk. Please
          read the <DocLink to="/risk">Risk disclosure</DocLink>. You alone decide what to trade and you accept all
          losses.
        </p>
      </Block>
      <Block title="5. Wallet swaps and the swap fee">
        <p>
          Swaps are routed through Jupiter and settle on the Solana blockchain. A {SWAP_FEE_LABEL} fee is added to each wallet swap
          and paid in SOL. Network and priority fees go to the Solana network, not to us. Third-party venues you open
          from MemeTrack (such as Axiom, Pump.fun or other chain venues) have their own terms and fees.
        </p>
      </Block>
      <Block title="6. Paper trading and the leaderboard">
        <p>
          Paper trading is a simulation with no real money and no real orders. Your paper trades are saved to your
          account and may appear on the public trader board with your display name or handle. You can hide yourself
          from the board in Settings. Paper results have no cash value.
        </p>
      </Block>
      <Block title="7. Plans, billing and refunds">
        <p>
          The desk, paper trading, rug checks and the tape are free. Paid plans (Starter, Desk and Unlimited) unlock the
          full Learn course. Prices are shown in US dollars on the <Link to="/pricing" className="underline hover:text-fg">Plans</Link>{" "}
          page before you pay.
        </p>
        <List
          items={[
            <>
              <strong className="font-medium text-fg">Card plans</strong> are processed by Stripe. They renew
              automatically at the end of each billing term (monthly, 3, 6 or 12 months) at the price you picked, until
              you cancel. Cancel any time from “Manage or cancel card plan” on the Plans page. Your plan stays active
              until the end of the term you already paid for. Stripe handles your card details. We never see or store
              your full card number.
            </>,
            <>
              <strong className="font-medium text-fg">SOL and USDC plans</strong> are a one-time payment for the term you
              pick. They do not renew. Crypto payments are final and cannot be reversed on-chain.
            </>,
            <>
              <strong className="font-medium text-fg">Refunds.</strong> Except where the law requires otherwise,
              payments are non-refundable and we do not refund partly used terms. If you were charged by mistake or
              charged twice, contact us within 14 days and we will refund card payments through Stripe. A full refund
              ends the plan straight away. Where we agree to refund a crypto payment, we send it to the paying wallet in
              the same coin, at its value in dollars on the day you paid.
            </>,
            "We may change plan prices for future terms. We will show the new price before you pay or before a card plan renews at it.",
          ]}
        />
        <p>
          If you are a consumer in the EU, UK or another place with a right to cancel online purchases, you ask us to
          start your plan right away and accept that the cancellation right ends once you have access to the paid
          content, as far as the law allows.
        </p>
      </Block>
      <Block title="8. Alerts">
        <p>
          Phone push and Telegram alerts are a convenience. They can be late, duplicated or missed, and we are not
          responsible for trades made or missed because of an alert.
        </p>
      </Block>
      <Block title="9. Acceptable use">
        <List
          items={[
            "Do not hack, overload, scrape heavily or try to get around limits or plan checks.",
            "Do not use MemeTrack to promote scams, pump-and-dump schemes or false market information.",
            "Do not impersonate others or use offensive names and handles on the board.",
            "Do not present MemeTrack as an exchange, a broker or an endorsement of any coin.",
          ]}
        />
        <p>We may suspend or close an account that breaks these rules.</p>
      </Block>
      <Block title="10. Third-party services">
        <p>
          MemeTrack relies on services we do not control, including Solana, Jupiter, DexScreener, RugCheck, Coinbase,
          Stripe, Telegram, wallet apps and hosting providers. Their outages, mistakes and terms are their own.
        </p>
      </Block>
      <Block title="11. Our content">
        <p>
          The site, the Learn course, the logo and the design belong to us. You may use them for your own personal use
          while you have access. Do not copy or resell them.
        </p>
      </Block>
      <Block title="12. No warranty">
        <p>
          MemeTrack is provided “as is” and “as available”. We do not promise that it, or any data on it, is accurate,
          complete, secure, uninterrupted or fit for any purpose.
        </p>
      </Block>
      <Block title="13. Limit of liability">
        <p>
          To the fullest extent the law allows, we are not liable for trading losses, lost profits, lost data, missed
          alerts, failed or wrong transactions, or any indirect or consequential loss. Our total liability for any
          claim is limited to the amount you paid us in the 12 months before the claim, or $50 if that is more.
          Nothing here limits liability that cannot be limited by law.
        </p>
      </Block>
      <Block title="14. Ending your use">
        <p>
          You can stop using MemeTrack and ask us to delete your account at any time. We can change, suspend or end any
          part of the service. If we end a paid plan you have not misused, we will refund the unused part of the term.
        </p>
      </Block>
      <Block title="15. Changes and law">
        <p>
          We may update these terms. We will change the date at the top and, for big changes, show a notice on the
          site. Using MemeTrack after a change means you accept it. These terms are governed by the laws of{" "}
          {GOVERNING_LAW}, without affecting rights you have as a consumer where you live.
        </p>
      </Block>
      <Block title="16. Contact">
        <p>
          Questions, refunds or account deletion: <Contact />.
        </p>
      </Block>
    </div>
  );
}

export function PrivacyBody() {
  return (
    <div>
      <Block title="Who we are">
        <p>
          MemeTrack (memetrack.lol) is run by {OPERATOR}. This policy explains what we collect, why, and the choices
          you have. Contact: <Contact />.
        </p>
      </Block>
      <Block title="What we collect">
        <List
          items={[
            <>
              <strong className="font-medium text-fg">Account:</strong> name, email, a hashed password (never the
              password itself), and profile details you add such as handle, display name, bio, location and picture.
            </>,
            <>
              <strong className="font-medium text-fg">Paper trades:</strong> each paper trade (coin, size, time and the
              server's price) is saved to your account to build the trader board.
            </>,
            <>
              <strong className="font-medium text-fg">Trade journal:</strong> the notes and tags you write on your
              trades, with the coin, time and result of each one. Only you can see them.
            </>,
            <>
              <strong className="font-medium text-fg">Plans and payments:</strong> your plan, term, dates and payment
              records. For card plans, Stripe gives us a customer and subscription id; Stripe keeps your card details.
              For SOL or USDC plans, we store the paying transaction and wallet address, which are public on-chain.
            </>,
            <>
              <strong className="font-medium text-fg">Alerts:</strong> coins you watch, alert settings, your browser's
              push subscription, and your Telegram chat id if you link Telegram.
            </>,
            <>
              <strong className="font-medium text-fg">Learn:</strong> course progress and quiz scores.
            </>,
            <>
              <strong className="font-medium text-fg">Technical data:</strong> session cookies to keep you signed in, and
              standard server logs (IP address, browser, pages, errors) kept by our hosting provider.
            </>,
          ]}
        />
      </Block>
      <Block title="What stays on your device">
        <p>
          Stars, saved wallet addresses, the paper book shown on the desk, theme colours and most settings live in your
          browser's local storage. We do not receive them unless a feature above says so.
        </p>
      </Block>
      <Block title="What we never collect">
        <p>
          We never ask for or store private keys or seed phrases, and we never hold your crypto. Wallet swaps are signed
          in your own wallet. We do not see your full card number. We do not sell personal data and we do not use
          advertising trackers.
        </p>
      </Block>
      <Block title="How we use it">
        <List
          items={[
            "To run your account, the desk, alerts and the Learn course.",
            "To show the trader board. Others see your display name or handle and your paper results, unless you hide yourself in Settings.",
            "To process plan payments and give you access.",
            "To keep the site secure, fix bugs and stop abuse.",
            "To meet legal, tax and accounting duties.",
          ]}
        />
        <p>
          Where the law asks for a legal basis: we use your data to provide the service you signed up for, for our
          legitimate interest in keeping it secure and working, and to meet legal duties.
        </p>
      </Block>
      <Block title="Who we share it with">
        <p>Only the services that run MemeTrack, each under its own privacy terms:</p>
        <List
          items={[
            "Vercel (hosting) and Neon (database).",
            "Stripe (card payments and the billing portal).",
            "Resend (sends password emails to your address).",
            "Telegram and your browser's push service, when you turn on alerts.",
            "Solana RPC providers, to check crypto payments and balances.",
            "xAI, only the coin name or address you search when you load X mentions on a coin page.",
          ]}
        />
        <p>
          When the desk loads coins, charts, perps or a rug check, your browser also calls public market APIs directly
          (DexScreener, Coinbase, RugCheck, Jupiter and similar). They see a normal web request from your device. We
          may also share data if the law requires it or to protect users from fraud.
        </p>
      </Block>
      <Block title="Cookies">
        <p>
          We use only the cookies needed to keep you signed in and secure. No analytics or advertising cookies. You can
          block cookies in your browser, but you will not be able to sign in.
        </p>
      </Block>
      <Block title="How long we keep it">
        <p>
          Account, paper trades and alert settings: until you delete your account. Payment records: as long as tax and
          accounting law requires, usually up to 7 years. Server logs: a short time set by our host.
        </p>
      </Block>
      <Block title="Your rights">
        <p>
          You can see and edit your profile in Settings, hide yourself from the trader board, turn alerts off, and clear
          this site's local data in your browser. You can download a copy of your data or delete your account yourself
          in Settings &gt; Privacy &amp; data, or ask us to do it, or to correct your data, by contacting us. Depending on where you live (for example the EU, UK or California) you may
          have more rights, including to object or to complain to a data protection authority.
        </p>
      </Block>
      <Block title="Security and transfers">
        <p>
          Passwords are hashed and traffic is encrypted. No system is perfectly secure. Our providers may store data in
          the United States and other countries, under their standard safeguards.
        </p>
      </Block>
      <Block title="Children">
        <p>MemeTrack is for adults only (18+). We delete accounts we learn belong to anyone younger.</p>
      </Block>
      <Block title="Changes">
        <p>We will update the date at the top when this policy changes, and show a notice for big changes.</p>
      </Block>
    </div>
  );
}

export function LegalBody({ doc }: { doc: LegalDoc }) {
  return doc === "privacy" ? <PrivacyBody /> : doc === "risk" ? <RiskBody /> : <TermsBody />;
}

/** A small row of links to the three pages. `tone` matches the dark landing/login pages or the themed app. */
export function LegalLinks({ tone = "app", className }: { tone?: "app" | "dark"; className?: string }) {
  const link = tone === "dark" ? "text-white/60 hover:text-white" : "text-faint hover:text-fg";
  return (
    <nav aria-label="Legal" className={cn("flex flex-wrap items-center gap-x-4 gap-y-1 text-xs", className)}>
      {LEGAL_DOCS.map((doc) => (
        <Link key={doc.id} to={doc.to} className={link}>
          {doc.title}
        </Link>
      ))}
      <Link to="/help" className={link}>
        Help
      </Link>
      <Link to="/status" className={link}>
        Status
      </Link>
      <Link to="/track-record" className={link}>
        Track record
      </Link>
      <Link to="/changelog" className={link}>
        What's new
      </Link>
      <Link to="/developers" className={link}>
        API &amp; widgets
      </Link>
    </nav>
  );
}

export function LegalPage({ doc }: { doc: LegalDoc }) {
  const meta = LEGAL_DOCS.find((item) => item.id === doc) ?? LEGAL_DOCS[0];
  return (
    <main id="main" className="min-h-dvh bg-bg px-4 py-8 text-fg sm:px-6 sm:py-12">
      <div className="mx-auto max-w-2xl">
        <div className="flex items-center justify-between gap-3">
          <Link to="/" className="inline-flex items-center gap-2 text-sm font-semibold tracking-tight">
            <LogoMark size={22} className="shrink-0" />
            MemeTrack
          </Link>
          <Link to="/app" className="text-sm text-muted hover:text-fg">
            Open the desk →
          </Link>
        </div>

        <nav className="no-scrollbar mt-8 flex gap-1.5 overflow-x-auto" aria-label="Legal pages">
          {LEGAL_DOCS.map((item) => (
            <Link
              key={item.id}
              to={item.to}
              className={cn(
                "h-8 shrink-0 rounded-full border px-3.5 text-sm leading-[30px]",
                item.id === doc ? "border-fg bg-fg text-bg" : "border-line text-muted hover:bg-raise hover:text-fg",
              )}
            >
              {item.short}
            </Link>
          ))}
        </nav>

        <h1 className="mt-6 font-display text-4xl font-bold tracking-[-0.03em] sm:text-5xl">{meta.title}</h1>
        <p className="mt-2 text-xs text-faint">Last updated {LEGAL_UPDATED}</p>

        <LegalBody doc={doc} />

        <footer className="mt-12 border-t border-line pt-5">
          <LegalLinks />
          <p className="mt-3 text-xs text-faint">© 2026 MemeTrack. Non-custodial. Not financial advice.</p>
        </footer>
      </div>
    </main>
  );
}
