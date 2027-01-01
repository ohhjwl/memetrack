import { useEffect, useState, type ReactNode } from "react";
import { Globe, Send, Star } from "lucide-react";
import { ChainChip } from "@/components/chain-chip";
import type { Token } from "@/lib/market";
import type { TapeRow } from "@/lib/pro-tape-core";
import type { Safety } from "@/lib/safety";
import { cn, money, pct, price, shortAddr } from "@/lib/utils";

export type TokenFacts = {
  safety: Safety | null;
  holders: number | null;
  top10: number | null;
  dev: number | null;
  insiders: number | null;
  snipers: number | null;
  bundle: number | null;
  locked: number | null;
  mintOn: boolean | null;
  freezeOn: boolean | null;
  /** How far along pump.fun's bonding curve, 0 to 100. Null once it's off the curve. */
  curve: number | null;
  loading: boolean;
};

const WINDOWS = [
  ["5m", "m5"],
  ["6h", "h6"],
  ["1h", "h1"],
  ["24h", "h24"],
] as const;

function Stat({ label, tone, title, wide, children }: { label: string; tone?: string; title?: string; wide?: boolean; children: ReactNode }) {
  return (
    <div title={title} className={cn("flex items-baseline justify-between gap-2 whitespace-nowrap text-xs leading-5", wide && "min-w-36")}>
      <dt className="text-[0.6875rem] text-faint">{label}</dt>
      <dd className={cn("font-semibold tabular-nums", tone)}>{children}</dd>
    </div>
  );
}

/** Numbers stacked in twos, read down then across. */
function Group({ children }: { children: ReactNode }) {
  return <dl className="grid shrink-0 grid-flow-col grid-rows-2 gap-x-3.5">{children}</dl>;
}

const count = (n: number) => (n >= 10_000 ? `${Math.round(n / 1_000)}K` : n >= 1_000 ? `${(n / 1_000).toFixed(1)}K` : String(n));

function Sides({ label, buys, sells }: { label: string; buys: number; sells: number }) {
  const all = buys + sells;
  return (
    <Stat label={label}>
      {all ? (
        <span className="flex items-center gap-1.5">
          <span className="text-up">{count(buys)}</span>
          <span aria-hidden className="flex h-1 w-9 overflow-hidden rounded-full bg-down">
            <span className="bg-up" style={{ width: `${(buys / all) * 100}%` }} />
          </span>
          <span className="text-down">{count(sells)}</span>
        </span>
      ) : (
        "—"
      )}
    </Stat>
  );
}

function since(ms: number) {
  const m = Math.floor(ms / 60_000);
  return m < 60 ? `${Math.max(0, m)}m` : m < 2_880 ? `${Math.floor(m / 60)}h` : m < 525_600 ? `${Math.floor(m / 1_440)}d` : `${(m / 525_600).toFixed(1)}y`;
}

const DEX: Record<string, string> = { pumpfun: "pump.fun", pumpswap: "PumpSwap" };
const venue = (dex: string) => DEX[dex] ?? dex.slice(0, 1).toUpperCase() + dex.slice(1, 14);

/** Everything about the open coin, across the top of the terminal. */
export function TokenBar({ token, facts, last, starred, onStar, onCopy }: { token: Token; facts: TokenFacts; /** The newest swap. */ last: TapeRow | null; starred: boolean; onStar: () => void; onCopy: (address: string) => void }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);
  const wait = facts.loading ? "…" : "—";
  const share = (value: number | null) => (value != null ? `${value.toFixed(1)}%` : wait);
  const authority = (on: boolean | null) => (on == null ? wait : on ? "On" : "Off");
  const authorityTone = (on: boolean | null) => (on ? "text-down" : on === false ? "text-up" : undefined);
  const solana = token.chain === "solana";
  const score = facts.safety?.score ?? null;
  const links = [
    { href: token.links?.site, label: "Website", icon: <Globe aria-hidden className="size-3.5" /> },
    { href: token.links?.x, label: "X", icon: <span aria-hidden className="text-xs font-bold">𝕏</span> },
    { href: token.links?.telegram, label: "Telegram", icon: <Send aria-hidden className="size-3.5" /> },
  ].filter((link) => link.href);
  const ago = last ? Math.max(0, Math.round((now - last.at) / 1000)) : 0;
  return (
    <section aria-label={`${token.symbol} numbers`} tabIndex={0} className="no-scrollbar flex h-14 shrink-0 items-center overflow-x-auto border-b border-line bg-panel px-3 focus-visible:-outline-offset-2 [&>*+*]:ml-3 [&>*+*]:border-l [&>*+*]:border-line [&>*+*]:pl-3">
      <div className="flex shrink-0 items-center gap-2.5">
        {token.image ? <img src={token.image} alt="" className="size-8 rounded-full bg-raise object-cover" /> : <span aria-hidden className="grid size-8 place-items-center rounded-full bg-raise text-xs font-bold">{token.symbol.slice(0, 1)}</span>}
        <div>
          <p className="flex items-center gap-1.5 text-sm font-semibold leading-5">
            <span className="max-w-32 truncate" title={token.name}>
              {token.symbol}
            </span>
            <ChainChip chain={token.chain} />
          </p>
          <p className="flex items-center gap-1 text-[0.6875rem] leading-4 text-faint">
            <button type="button" title="Copy the contract address" onClick={() => onCopy(token.address)} className="tabular-nums hover:text-fg">
              {shortAddr(token.address)}
            </button>
            {links.map((link) => (
              <a key={link.label} href={link.href} target="_blank" rel="noreferrer nofollow" aria-label={`${token.symbol} on ${link.label}`} title={`${link.label}, listed by the coin's team`} className="tap grid size-5 place-items-center rounded hover:bg-raise hover:text-fg">
                {link.icon}
              </a>
            ))}
          </p>
        </div>
        <button type="button" aria-pressed={starred} aria-label={starred ? `Unstar ${token.symbol}` : `Star ${token.symbol}`} onClick={onStar} className="tap grid size-7 place-items-center rounded-md text-faint hover:bg-raise hover:text-fg">
          <Star aria-hidden className={cn("size-4", starred && "fill-hot text-hot")} />
        </button>
      </div>
      <div className="shrink-0 tabular-nums">
        <p className="text-lg font-semibold leading-6">{money(token.marketCap)}</p>
        <p className="text-[0.6875rem] leading-4 text-faint">{price(token.price)}</p>
      </div>
      <Group>
        {WINDOWS.map(([label, key]) => (
          <Stat key={key} label={label} tone={token.change[key] >= 0 ? "text-up" : "text-down"}>
            {pct(token.change[key])}
          </Stat>
        ))}
      </Group>
      <Group>
        <Stat label="5m vol">{token.volumes ? money(token.volumes.m5) : "—"}</Stat>
        <Stat label="24h vol">{money(token.volume)}</Stat>
        <Sides label="5m trades" buys={token.buys5} sells={token.sells5} />
        <Sides label="24h trades" buys={token.buys24} sells={token.sells24} />
      </Group>
      <Group>
        {facts.curve != null ? (
          <Stat label="Curve" title="Estimated progress to leaving pump.fun's bonding curve">{`${facts.curve.toFixed(0)}%`}</Stat>
        ) : (
          <Stat label="Liquidity">{token.liquidity > 0 ? money(token.liquidity) : "—"}</Stat>
        )}
        <Stat label="Liq / MC" title="Pool liquidity as a share of market cap. Lower means bigger price swings.">
          {token.liquidity > 0 && token.marketCap > 0 ? `${((token.liquidity / token.marketCap) * 100).toFixed(1)}%` : "—"}
        </Stat>
        <Stat label="Age">{token.created ? since(now - token.created) : "—"}</Stat>
        <Stat label="Pool">{token.dex ? venue(token.dex) : "—"}</Stat>
      </Group>
      <Group>
        <Stat label="Safety" title={facts.safety?.flags.join(", ") || "MemeTrack's safety score out of 100"} tone={score == null ? undefined : score >= 75 ? "text-up" : score >= 50 ? "text-hot" : "text-down"}>
          {score != null ? `${score} ${facts.safety!.grade}` : wait}
        </Stat>
        <Stat label="LP locked">{facts.locked != null ? `${facts.locked.toFixed(0)}%` : wait}</Stat>
        {/* Mint and freeze authority only exist on Solana. */}
        {solana ? (
          <>
            <Stat label="Mint" title="Whether more coins can still be made" tone={authorityTone(facts.mintOn)}>
              {authority(facts.mintOn)}
            </Stat>
            <Stat label="Freeze" title="Whether wallets can still be frozen" tone={authorityTone(facts.freezeOn)}>
              {authority(facts.freezeOn)}
            </Stat>
          </>
        ) : null}
      </Group>
      <Group>
        <Stat label="Holders">{facts.holders != null ? facts.holders.toLocaleString() : wait}</Stat>
        <Stat label="Top 10" title="Share held by the ten biggest wallets" tone={(facts.top10 ?? 0) >= 50 ? "text-down" : undefined}>
          {share(facts.top10)}
        </Stat>
        <Stat label="Dev" title="Share the maker still holds" tone={(facts.dev ?? 0) >= 5 ? "text-down" : undefined}>
          {share(facts.dev)}
        </Stat>
        {solana ? (
          <>
            <Stat label="Insiders" title="Dev, bundle and sniper wallets together" tone={(facts.insiders ?? 0) >= 25 ? "text-down" : undefined}>
              {share(facts.insiders)}
            </Stat>
            <Stat label="Snipers" title="Wallets that bought in the first two seconds" tone={(facts.snipers ?? 0) >= 10 ? "text-down" : undefined}>
              {share(facts.snipers)}
            </Stat>
            <Stat label="Bundle" title="Wallets that bought together at launch" tone={(facts.bundle ?? 0) >= 10 ? "text-down" : undefined}>
              {share(facts.bundle)}
            </Stat>
          </>
        ) : null}
      </Group>
      <Group>
        {/* Wide enough for most sizes, so the bar doesn't jump with every swap. */}
        <Stat label="Last swap" wide>{last ? <span className={last.side === "buy" ? "text-up" : "text-down"}>{`${last.side === "buy" ? "Buy" : "Sell"} ${money(last.usd)}`}</span> : "—"}</Stat>
        <Stat label="When">{last ? (ago < 60 ? `${ago}s ago` : `${since(now - last.at)} ago`) : "—"}</Stat>
      </Group>
    </section>
  );
}
