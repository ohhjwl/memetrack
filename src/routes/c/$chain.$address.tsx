import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Check, Copy, ExternalLink } from "lucide-react";
import { LogoMark } from "@/components/logo";
import { SignedIn, SignedOut } from "@/lib/auth/gates";
import { ActivityCard, DepthCard, FactsCard } from "@/components/coin-detail";
import { marketFacts } from "@/lib/coin-detail-core";
import { CoinSafety } from "@/components/coin-safety";
import { getCoinPage } from "@/lib/coin-page";
import {
  CHAIN_LABEL,
  ageText,
  cleanText,
  coinDescription,
  coinImagePath,
  coinImageVersion,
  coinPagePath,
  coinTitle,
  compact,
  explorerUrl,
  pctText,
  priceText,
  type CoinPageData,
} from "@/lib/coin-page-core";
import { cn } from "@/lib/utils";

/**
 * Public coin page (no sign-in): price, market cap, moves, liquidity and volume, with a price
 * card for X / Telegram / Discord link previews. The desk's Share button links here, so a
 * shared coin shows its card instead of a sign-in wall.
 */
export const Route = createFileRoute("/c/$chain/$address")({
  loader: ({ params }) => getCoinPage({ data: { chain: params.chain, address: params.address } }),
  head: ({ loaderData }) => {
    const coin = loaderData?.coin ?? null;
    const origin = loaderData?.origin ?? "https://www.memetrack.lol";
    const title = coinTitle(coin);
    const description = coinDescription(coin);
    const chain = loaderData?.chain ?? "";
    const address = loaderData?.address ?? "";
    const url = chain ? `${origin}${coinPagePath(chain, address)}` : origin;
    const image = chain ? `${origin}${coinImagePath(chain, address, coinImageVersion())}` : `${origin}/og.jpg`;
    return {
      meta: [
        { title },
        // Keep these tags instead of the site default (head middleware).
        { name: "share-card", content: "own" },
        { name: "description", content: description },
        { property: "og:type", content: "website" },
        { property: "og:site_name", content: "MemeTrack" },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:url", content: url },
        { property: "og:image", content: image },
        { property: "og:image:width", content: "1200" },
        { property: "og:image:height", content: "630" },
        { property: "og:image:alt", content: coin ? `$${cleanText(coin.symbol, 16)} price card` : "MemeTrack" },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:title", content: title },
        { name: "twitter:description", content: description },
        { name: "twitter:image", content: image },
        ...(coin ? [] : [{ name: "robots", content: "noindex" }]),
      ],
      links: chain ? [{ rel: "canonical", href: url }] : [],
    };
  },
  component: CoinPage,
});

function CoinPage() {
  const { coin, chain, address, at } = Route.useLoaderData();
  return (
    <div className="landing flex min-h-dvh flex-col items-center px-4 py-8 sm:py-12">
      <div className="landing-glow" aria-hidden="true" />
      <main id="main" className="relative z-10 w-full max-w-4xl">
        <Link to="/" className="inline-flex items-center gap-2 text-sm font-semibold tracking-tight">
          <LogoMark size={24} className="shrink-0" />
          MemeTrack
        </Link>
        {coin ? <CoinBody coin={coin} at={at} /> : <NotFound chain={chain} address={address} />}
        <p className="mt-8 text-xs leading-relaxed text-white/45">
          Market data from DexScreener, refreshed about every 15 seconds. Memecoins are extremely risky. Not financial advice.
        </p>
      </main>
    </div>
  );
}

function CoinBody({ coin, at }: { coin: CoinPageData; at: number }) {
  const symbol = cleanText(coin.symbol, 16);
  const name = cleanText(coin.name, 48);
  const day = coin.change.h24;
  const detail = { ...coin, created: coin.created ?? undefined };
  const deskLink = `/app?coin=${encodeURIComponent(coin.id)}`;
  return (
    <>
      <header className="mt-8 flex items-center gap-4">
        {coin.image ? (
          <img src={coin.image} alt="" width={64} height={64} className="size-14 shrink-0 rounded-2xl object-cover ring-1 ring-white/10 sm:size-16" />
        ) : (
          <span aria-hidden="true" className="grid size-14 shrink-0 place-items-center rounded-2xl bg-white/[0.06] font-display text-2xl font-bold text-hot sm:size-16">
            {(symbol[0] ?? "?").toUpperCase()}
          </span>
        )}
        <div className="min-w-0">
          <h1 className="font-display text-[2rem] font-bold leading-tight tracking-[-0.03em] sm:text-[2.5rem]">${symbol}</h1>
          <p className="truncate text-sm text-white/60">
            {name} · {CHAIN_LABEL[coin.chain] ?? coin.chain}
          </p>
        </div>
      </header>

      <div className="mt-6 flex flex-wrap items-end gap-x-4 gap-y-1">
        <p className="font-display text-[2.75rem] font-bold leading-none tracking-[-0.03em] tabular-nums sm:text-[3.5rem]">{priceText(coin.price)}</p>
        <p className={cn("pb-1.5 text-lg font-semibold tabular-nums", day > 0 ? "text-up" : day < 0 ? "text-down" : "text-white/60")}>{pctText(day)} 24h</p>
      </div>

      <dl className="mt-6 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <Stat label="Market cap" value={compact(coin.marketCap)} />
        <Stat label="Liquidity" value={compact(coin.liquidity)} />
        <Stat label="Volume 24h" value={compact(coin.volume)} />
        <Stat label="Pool age" value={ageText(coin.created, at)} />
      </dl>

      <ContractRow address={coin.address} />

      <div className="mt-8 flex flex-wrap gap-2.5">
        <SignedOut>
          <Link to="/login" className="rounded-full bg-hot px-4 py-2.5 text-sm font-semibold text-black">
            Paper trade ${symbol} free
          </Link>
        </SignedOut>
        <SignedIn>
          <a href={deskLink} className="rounded-full bg-hot px-4 py-2.5 text-sm font-semibold text-black">
            Open ${symbol} on the desk
          </a>
        </SignedIn>
        <a href={explorerUrl(coin.chain, coin.address)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-full border border-white/20 px-4 py-2.5 text-sm font-semibold text-white/85 hover:bg-white/5">
          Explorer <ExternalLink className="size-3.5" aria-hidden="true" />
        </a>
        {coin.pairUrl ? (
          <a href={coin.pairUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-full border border-white/20 px-4 py-2.5 text-sm font-semibold text-white/85 hover:bg-white/5">
            DexScreener <ExternalLink className="size-3.5" aria-hidden="true" />
          </a>
        ) : null}
      </div>

      <div className="mt-10 grid gap-3 md:grid-cols-2">
        <ActivityCard skin="public" coin={detail} now={at} />
        <CoinSafety chain={coin.chain} address={coin.address} />
        <DepthCard skin="public" coin={detail} />
        <FactsCard skin="public" title="In detail" aside={`traded on ${cleanText(coin.dex, 20)}`} facts={marketFacts(detail, at).slice(2)} />
      </div>
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-white/[0.04] px-3.5 py-3 ring-1 ring-inset ring-white/10">
      <dt className="text-xs text-white/55">{label}</dt>
      <dd className="mt-0.5 text-base font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function ContractRow({ address }: { address: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-4 flex items-center gap-2 rounded-2xl bg-white/[0.04] px-3.5 py-2.5 ring-1 ring-inset ring-white/10">
      <span className="text-xs text-white/55">Contract</span>
      <code className="min-w-0 flex-1 truncate font-mono text-xs text-white/80">{address}</code>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard?.writeText(address).then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          });
        }}
        className="tap inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold text-white/80 hover:bg-white/10"
      >
        {copied ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

function NotFound({ chain, address }: { chain: string; address: string }) {
  return (
    <div className="landing-card mt-10 p-6 sm:p-8">
      <h1 className="font-display text-[2rem] font-bold leading-tight tracking-[-0.03em]">Coin not found</h1>
      <p className="mt-2 text-sm leading-relaxed text-white/60">
        {chain
          ? "There's no trading pool for that address right now. It may be brand new, or the address is wrong."
          : "That link doesn't point to a coin MemeTrack can read. Links look like /c/solana/<mint> or /c/base/0x…."}
      </p>
      {address ? <code className="mt-3 block break-all font-mono text-xs text-white/50">{address}</code> : null}
      <Link to="/app" className="mt-5 inline-flex rounded-full bg-hot px-4 py-2.5 text-sm font-semibold text-black">
        Browse trending coins
      </Link>
    </div>
  );
}
