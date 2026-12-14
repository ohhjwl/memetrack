import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Check, Copy } from "lucide-react";
import { LogoMark } from "@/components/logo";
import { LegalLinks } from "@/components/legal";
import { Segmented } from "@/components/controls";
import {
  PUBLIC_API_LIMIT,
  WIDGET_ROWS,
  iframeSnippet,
  parseCoinId,
  scriptSnippet,
  widgetHeight,
  widgetPath,
  type WidgetKind,
  type WidgetOptions,
  type WidgetTheme,
} from "@/lib/public-api-core";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/developers")({
  head: () => ({
    meta: [
      { title: "API & widgets · MemeTrack" },
      {
        name: "description",
        content: "Free MemeTrack widgets for your site (live coin card, top traders, trending coins) and a public JSON API for memecoin prices and the paper-trading leaderboard.",
      },
    ],
  }),
  component: DevelopersPage,
});

/** BONK: a long-lived Solana coin, so the first preview always has data. */
const SAMPLE_COIN = "solana:DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";

type TrendPick = { id: string; symbol: string };

const CODE = "rounded bg-raise px-1 py-0.5 font-mono text-[0.75rem] text-fg";

function siteOrigin() {
  return typeof window === "undefined" ? "https://www.memetrack.lol" : window.location.origin;
}

function DevelopersPage() {
  const [kind, setKind] = useState<WidgetKind>("coin");
  const [coinText, setCoinText] = useState(SAMPLE_COIN);
  const [rows, setRows] = useState<number>(WIDGET_ROWS.default);
  const [window7d, setWindow7d] = useState<"all" | "7d">("all");
  const [theme, setTheme] = useState<WidgetTheme>("dark");
  const [picks, setPicks] = useState<TrendPick[]>([]);
  const [origin, setOrigin] = useState("https://www.memetrack.lol");

  useEffect(() => {
    setOrigin(siteOrigin());
    let stop = false;
    fetch("/api/v1/trending?limit=6")
      .then((res) => (res.ok ? res.json() : null))
      .then((body: { data?: { id: string; symbol: string }[] } | null) => {
        if (!stop && body?.data) setPicks(body.data.map((coin) => ({ id: coin.id, symbol: coin.symbol })));
      })
      .catch(() => {});
    return () => {
      stop = true;
    };
  }, []);

  const coin = parseCoinId(coinText);
  const coinBad = kind === "coin" && !coin;
  const options: WidgetOptions = useMemo(
    () => ({ kind, coin: coin ? `${coin.chain}:${coin.address}` : undefined, rows, window: window7d, theme }),
    [kind, coin?.chain, coin?.address, rows, window7d, theme], // eslint-disable-line react-hooks/exhaustive-deps
  );

  return (
    <main id="main" className="min-h-dvh bg-bg px-4 py-8 text-fg sm:px-6 sm:py-12">
      <div className="mx-auto max-w-5xl">
        <div className="flex items-center justify-between gap-3">
          <Link to="/" className="inline-flex items-center gap-2 text-sm font-semibold tracking-tight">
            <LogoMark size={22} className="shrink-0" />
            MemeTrack
          </Link>
          <Link to="/app" className="text-sm text-muted hover:text-fg">
            Open the desk →
          </Link>
        </div>

        <p className="mt-10 text-xs font-semibold uppercase tracking-[0.12em] text-hot">For sites, bots and builders</p>
        <h1 className="mt-2 font-display text-4xl font-bold tracking-[-0.03em] sm:text-5xl">API &amp; widgets</h1>
        <p className="mt-3 max-w-2xl text-[0.9375rem] leading-relaxed text-muted">
          Put a live coin card, the MemeTrack top traders or today's trending coins on your site with one line of HTML, or
          read the same numbers as JSON. Free, no key, no sign-up.
        </p>

        {/* ---------- widget builder ---------- */}
        <section aria-labelledby="builder" className="mt-10 grid gap-6 lg:grid-cols-[minmax(0,1fr)_420px]">
          <div className="space-y-5 rounded-2xl border border-line bg-panel p-5 shadow-panel">
            <h2 id="builder" className="font-display text-xl font-bold tracking-tight">
              Build a widget
            </h2>

            <Field label="Widget">
              <Segmented<WidgetKind>
                label="Widget"
                value={kind}
                onChange={setKind}
                options={[
                  { id: "coin", label: "Coin" },
                  { id: "leaderboard", label: "Top traders" },
                  { id: "trending", label: "Trending" },
                ]}
              />
            </Field>

            {kind === "coin" ? (
              <Field label="Coin" hint="chain:address, or a Solana mint on its own">
                <input
                  aria-label="Coin address"
                  value={coinText}
                  onChange={(event) => setCoinText(event.target.value)}
                  spellCheck={false}
                  aria-invalid={coinBad}
                  aria-describedby={coinBad ? "coin-error" : undefined}
                  className={cn(
                    "h-11 w-full rounded-xl border bg-raise px-3 font-mono text-[0.8125rem] text-fg outline-none focus:border-hot",
                    coinBad ? "border-down" : "border-line",
                  )}
                />
                {coinBad && (
                  <p id="coin-error" className="mt-1.5 text-xs text-down">
                    That isn't a coin address. Try solana:&lt;mint&gt; or base:0x….
                  </p>
                )}
                {picks.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <span className="self-center text-xs text-faint">Trending:</span>
                    {picks.map((pick) => (
                      <button
                        key={pick.id}
                        type="button"
                        onClick={() => setCoinText(pick.id)}
                        className={cn(
                          "tap rounded-full border px-2.5 py-1 text-xs font-semibold",
                          coinText === pick.id ? "border-hot bg-hot/10 text-hot" : "border-line text-muted hover:text-fg",
                        )}
                      >
                        {pick.symbol}
                      </button>
                    ))}
                  </div>
                )}
              </Field>
            ) : (
              <Field label="Rows">
                <Segmented<number>
                  label="Rows"
                  value={rows}
                  onChange={setRows}
                  options={[3, 5, 8, 10].map((n) => ({ id: n, label: String(n) }))}
                />
              </Field>
            )}

            {kind === "leaderboard" && (
              <Field label="Window">
                <Segmented<"all" | "7d">
                  label="Window"
                  value={window7d}
                  onChange={setWindow7d}
                  options={[
                    { id: "all", label: "All time" },
                    { id: "7d", label: "Last 7 days" },
                  ]}
                />
              </Field>
            )}

            <Field label="Theme">
              <Segmented<WidgetTheme>
                label="Theme"
                value={theme}
                onChange={setTheme}
                options={[
                  { id: "dark", label: "Dark" },
                  { id: "light", label: "Light" },
                ]}
              />
            </Field>

            <Snippet
              title="Script (recommended)"
              note="Draws in its own shadow root, so your CSS can't break it. Add as many widgets as you like; load the script once."
              code={coinBad ? "" : scriptSnippet(options, origin)}
            />
            <Snippet
              title="Iframe"
              note="For site builders that only take an iframe (Notion, some forums and link pages)."
              code={coinBad ? "" : iframeSnippet(options, origin)}
            />
          </div>

          <div className="lg:sticky lg:top-6 lg:self-start">
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.12em] text-faint">Live preview</p>
            <div
              className={cn(
                "rounded-2xl border border-line p-4",
                theme === "light" ? "bg-[#eef0f3]" : "bg-[repeating-linear-gradient(45deg,var(--color-panel)_0_10px,var(--color-bg)_10px_20px)]",
              )}
            >
              {coinBad ? (
                <p className="py-10 text-center text-sm text-faint">Enter a coin address to preview.</p>
              ) : (
                <iframe
                  key={widgetPath(options)}
                  src={widgetPath(options)}
                  title="Widget preview"
                  className="block w-full max-w-[420px] rounded-2xl border-0"
                  style={{ height: widgetHeight(options) }}
                />
              )}
            </div>
            <p className="mt-2 text-xs text-faint">Every link in a widget opens MemeTrack in a new tab.</p>
          </div>
        </section>

        {/* ---------- API reference ---------- */}
        <section aria-labelledby="api" className="mt-14">
          <h2 id="api" className="font-display text-2xl font-bold tracking-tight">
            Public API
          </h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">
            Read-only JSON over HTTPS, open to any site (CORS <code className={CODE}>*</code>). Every answer is{" "}
            <code className={CODE}>{"{ data, meta }"}</code>; errors are <code className={CODE}>{"{ error: { code, message } }"}</code>{" "}
            with a 4xx or 5xx status. Prices come from DexScreener; the leaderboard is MemeTrack paper trading, priced on our
            server.
          </p>

          <div className="mt-6 grid gap-4 md:grid-cols-2">
            <Endpoint
              path="/api/v1/trending"
              params="limit 1–48 (default 20)"
              about="The desk's trending coins, by 24h volume. Refreshed every 20 s."
              example="/api/v1/trending?limit=5"
            />
            <Endpoint
              path="/api/v1/coins/{chain}/{address}"
              params="chain: solana, ethereum, base, bsc, arbitrum or avalanche"
              about="One coin: price, market cap, liquidity, 24h volume, 5m/1h/6h/24h moves, buys and sells. Refreshed every 10 s."
              example={`/api/v1/coins/${SAMPLE_COIN.replace(":", "/")}`}
            />
            <Endpoint
              path="/api/v1/safety/{chain}/{address}"
              params="chain: solana, base or bsc · address: token or pair"
              about="The MemeTrack safety score (0–100) with its four parts, top holders, the dev wallet (holdings, sells, past coins), bundles and snipers, and live rug warnings. Counts as 3 requests."
              example={`/api/v1/safety/${SAMPLE_COIN.replace(":", "/")}`}
            />
            <Endpoint
              path="/api/v1/leaderboard"
              params="window all or 7d · limit 1–50 (default 10)"
              about="Top MemeTrack paper traders. Display names only; traders who hid themselves are left out. Refreshed every minute."
              example="/api/v1/leaderboard?window=7d&limit=5"
            />
            <Endpoint
              path="/api/v1/traders/{id}"
              params="period all, 30d, 7d or 1d"
              about="The numbers on a public trader profile (/s/{id}): P&L, return, rank, win rate, best trade."
              example="/api/v1/leaderboard?limit=1"
              exampleLabel="Find an id"
            />
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-3">
            <Note title="Rate limit">
              {PUBLIC_API_LIMIT.refillPerSec * 60} requests a minute per IP, bursts up to {PUBLIC_API_LIMIT.capacity}. Over it you get{" "}
              <code className={CODE}>429</code> with <code className={CODE}>Retry-After</code>. Answers are cached for a few seconds, so
              polling faster than the refresh times above gets you nothing new.
            </Note>
            <Note title="Credit">
              Show “Data by MemeTrack” with a link to memetrack.lol wherever you use the data. The widgets do this for you.
            </Note>
            <Note title="Fair use">
              Data is provided as is, may be delayed or wrong, and is not financial advice. We may change limits or block abuse.
              Paper-trading results are not real money.
            </Note>
          </div>

          <pre tabIndex={0} className="mt-6 overflow-x-auto rounded-2xl border border-line bg-panel p-4 text-[0.75rem] leading-relaxed text-muted">
            <code>{`curl ${origin}/api/v1/coins/${SAMPLE_COIN.replace(":", "/")}

{
  "data": {
    "id": "solana:DezX…B263", "symbol": "Bonk", "priceUsd": 0.0000123,
    "marketCap": 1012345678, "liquidity": 4560000, "volume24h": 2345678,
    "change": { "m5": 0.1, "h1": -0.4, "h6": 1.2, "h24": 3.4 },
    "txns24h": { "buys": 5120, "sells": 4890 },
    "url": "${origin}/app?coin=solana%3ADezX…"
  },
  "meta": { "version": "v1", "attribution": "Data by MemeTrack (memetrack.lol)", … }
}`}</code>
          </pre>
        </section>

        <footer className="mt-14 border-t border-line pt-5">
          <LegalLinks />
          <p className="mt-3 text-xs text-faint">© 2026 MemeTrack. Non-custodial. Not financial advice.</p>
        </footer>
      </div>
    </main>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <span className="text-sm font-semibold tracking-tight">{label}</span>
        {hint && <span className="text-xs text-faint">{hint}</span>}
      </div>
      {children}
    </div>
  );
}

function Snippet({ title, note, code }: { title: string; note: string; code: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(id);
  }, [copied]);
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-sm font-semibold tracking-tight">{title}</span>
        <button
          type="button"
          disabled={!code}
          onClick={() => {
            navigator.clipboard?.writeText(code).then(
              () => setCopied(true),
              () => {},
            );
          }}
          className="tap inline-flex items-center gap-1.5 rounded-full bg-hot px-3 py-1.5 text-xs font-bold text-bg disabled:opacity-40"
        >
          {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre tabIndex={0} className="overflow-x-auto whitespace-pre-wrap break-all rounded-xl border border-line bg-raise p-3 font-mono text-[0.75rem] leading-relaxed text-muted">
        {code || "Enter a coin address first."}
      </pre>
      <p className="mt-1.5 text-xs text-faint">{note}</p>
      <span className="sr-only" aria-live="polite">
        {copied ? `${title} copied` : ""}
      </span>
    </div>
  );
}

function Endpoint({ path, params, about, example, exampleLabel = "Try it" }: { path: string; params: string; about: string; example: string; exampleLabel?: string }) {
  return (
    <div className="min-w-0 rounded-2xl border border-line bg-panel p-4">
      <p className="font-mono text-[0.8125rem] font-semibold text-fg [overflow-wrap:anywhere]">
        <span className="mr-2 rounded bg-hot/15 px-1.5 py-0.5 text-[0.6875rem] font-bold text-hot">GET</span>
        {path}
      </p>
      <p className="mt-2 text-sm leading-relaxed text-muted">{about}</p>
      <p className="mt-2 text-xs text-faint [overflow-wrap:anywhere]">{params}</p>
      <a href={example} target="_blank" rel="noopener" className="mt-3 inline-flex min-h-9 items-center text-xs font-semibold text-hot hover:underline">
        {exampleLabel} →
      </a>
    </div>
  );
}

function Note({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-line bg-panel p-4">
      <p className="text-sm font-semibold tracking-tight">{title}</p>
      <p className="mt-1.5 text-xs leading-relaxed text-muted">{children}</p>
    </div>
  );
}
