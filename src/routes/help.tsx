import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { LogoMark } from "@/components/logo";
import { LegalLinks } from "@/components/legal";
import { FAQ, faqJsonLd, searchFaq } from "@/lib/faq";
import { INSTAGRAM_URL } from "@/lib/instagram";

const DESCRIPTION = "Answers about MemeTrack: fees, wallets and custody, paper trading, the safety score, orders, alerts and plans.";

export const Route = createFileRoute("/help")({
  head: () => ({
    meta: [
      { title: "Help & FAQ · MemeTrack" },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: "Help & FAQ · MemeTrack" },
      { property: "og:description", content: DESCRIPTION },
    ],
    scripts: [{ type: "application/ld+json", children: faqJsonLd(FAQ) }],
  }),
  component: HelpPage,
});

function HelpPage() {
  const [query, setQuery] = useState("");
  const sections = useMemo(() => searchFaq(FAQ, query), [query]);
  const count = sections.reduce((n, s) => n + s.items.length, 0);

  return (
    <div className="min-h-dvh bg-bg px-4 py-8 text-fg sm:px-6 sm:py-12">
      <main id="main" className="mx-auto max-w-2xl">
        <div className="flex items-center justify-between gap-3">
          <Link to="/" className="inline-flex items-center gap-2 text-sm font-semibold tracking-tight">
            <LogoMark size={22} className="shrink-0" />
            MemeTrack
          </Link>
          <Link to="/app" className="text-sm text-muted hover:text-fg">
            Open the desk →
          </Link>
        </div>

        <h1 className="mt-8 font-display text-4xl font-bold tracking-[-0.03em] sm:text-5xl">Help &amp; FAQ</h1>
        <p className="mt-2 text-sm text-muted">Quick answers about fees, wallets, paper trading and safety.</p>

        <label className="mt-6 block">
          <span className="sr-only">Search help</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search: fee, slippage, stop loss…"
            className="h-12 w-full rounded-2xl border border-line bg-raise px-4 text-sm outline-none focus:border-faint"
          />
        </label>
        <p className="sr-only" aria-live="polite">
          {query ? `${count} answer${count === 1 ? "" : "s"}` : ""}
        </p>

        {!query ? (
          <nav aria-label="Help topics" className="no-scrollbar mt-4 flex gap-1.5 overflow-x-auto">
            {FAQ.map((s) => (
              <a key={s.id} href={`#${s.id}`} className="h-8 shrink-0 rounded-full border border-line px-3.5 text-sm leading-[30px] text-muted hover:bg-raise hover:text-fg">
                {s.title}
              </a>
            ))}
          </nav>
        ) : null}

        {sections.length === 0 ? (
          <p className="mt-8 rounded-2xl border border-line bg-panel p-5 text-sm text-muted">
            Nothing matches “{query}”. Try another word, or ask us on{" "}
            <a href={INSTAGRAM_URL} target="_blank" rel="noreferrer" className="underline hover:text-fg">
              Instagram
            </a>
            .
          </p>
        ) : null}

        {sections.map((section) => (
          <section key={section.id} id={section.id} className="mt-8 scroll-mt-6">
            <h2 className="font-display text-2xl font-bold tracking-[-0.02em]">{section.title}</h2>
            <div className="mt-3 flex flex-col gap-2">
              {section.items.map((item) => (
                <details key={item.id} id={item.id} open={Boolean(query)} className="group rounded-2xl border border-line bg-panel px-4 py-3 open:bg-raise/40">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-1 text-[0.9375rem] font-semibold [&::-webkit-details-marker]:hidden">
                    {item.q}
                    <span aria-hidden className="text-faint transition group-open:rotate-45">
                      +
                    </span>
                  </summary>
                  <div className="mt-2 space-y-2 pb-1 text-sm leading-relaxed text-muted">
                    {item.a.map((para) => (
                      <p key={para.slice(0, 32)}>{para}</p>
                    ))}
                  </div>
                </details>
              ))}
            </div>
          </section>
        ))}

        <section className="mt-10 rounded-2xl border border-line bg-panel p-5">
          <h2 className="text-base font-semibold">Still stuck?</h2>
          <p className="mt-1 text-sm text-muted">
            Message MemeTrack on{" "}
            <a href={INSTAGRAM_URL} target="_blank" rel="noreferrer" className="underline hover:text-fg">
              Instagram
            </a>
            , or check the{" "}
            <Link to="/status" className="underline hover:text-fg">
              status page
            </Link>{" "}
            if something looks down. Read the{" "}
            <Link to="/risk" className="underline hover:text-fg">
              Risk disclosure
            </Link>{" "}
            before trading.
          </p>
        </section>

        <footer className="mt-12 border-t border-line pt-5">
          <LegalLinks />
          <p className="mt-3 text-xs text-faint">© 2026 MemeTrack. Non-custodial. Not financial advice.</p>
        </footer>
      </main>
    </div>
  );
}
