import { Star } from "lucide-react";
import { ChainChip } from "@/components/chain-chip";
import type { Token } from "@/lib/market";
import { cn, money, pct, price, shortAddr } from "@/lib/utils";

export type TokenFacts = {
  top10: number | null;
  dev: number | null;
  mintOn: boolean | null;
  freezeOn: boolean | null;
  loading: boolean;
};

const WINDOWS = [
  ["5m", "m5"],
  ["1h", "h1"],
  ["6h", "h6"],
  ["24h", "h24"],
] as const;

function Stat({ label, tone, children }: { label: string; tone?: string; children: string }) {
  return (
    <div className="shrink-0">
      <dt className="text-[0.6875rem] text-faint">{label}</dt>
      <dd className={cn("text-xs font-semibold tabular-nums", tone)}>{children}</dd>
    </div>
  );
}

/** One line of everything about the open coin, across the top of the terminal. */
export function TokenBar({ token, facts, starred, onStar, onCopy }: { token: Token; facts: TokenFacts; starred: boolean; onStar: () => void; onCopy: (address: string) => void }) {
  const wait = facts.loading ? "…" : "—";
  // Mint and freeze authority only exist on Solana.
  const badges: [string, boolean | null][] = token.chain === "solana" ? [["Mint", facts.mintOn], ["Freeze", facts.freezeOn]] : [];
  return (
    <section aria-label={`${token.symbol} numbers`} className="no-scrollbar flex h-12 shrink-0 items-center gap-4 overflow-x-auto border-b border-line bg-panel px-3">
      <div className="flex shrink-0 items-center gap-2">
        {token.image ? <img src={token.image} alt="" className="size-7 rounded-full bg-raise object-cover" /> : <span aria-hidden className="grid size-7 place-items-center rounded-full bg-raise text-xs font-bold">{token.symbol.slice(0, 1)}</span>}
        <div>
          <p className="flex items-center gap-1.5 text-sm font-bold leading-tight">
            <span className="max-w-32 truncate">{token.symbol}</span>
            <ChainChip chain={token.chain} />
          </p>
          <button type="button" title="Copy the contract address" onClick={() => onCopy(token.address)} className="text-[0.6875rem] tabular-nums text-faint hover:text-fg">
            {shortAddr(token.address)}
          </button>
        </div>
        <button type="button" aria-pressed={starred} aria-label={starred ? `Unstar ${token.symbol}` : `Star ${token.symbol}`} onClick={onStar} className="tap grid size-7 place-items-center rounded-md text-faint hover:bg-raise hover:text-fg">
          <Star aria-hidden className={cn("size-4", starred && "fill-hot text-hot")} />
        </button>
      </div>
      <p className="shrink-0 text-base font-bold tabular-nums">{price(token.price)}</p>
      <dl className="flex items-center gap-4">
        {WINDOWS.map(([label, key]) => (
          <Stat key={key} label={label} tone={token.change[key] >= 0 ? "text-up" : "text-down"}>
            {pct(token.change[key])}
          </Stat>
        ))}
        <Stat label="Market cap">{money(token.marketCap)}</Stat>
        <Stat label="Liquidity">{token.liquidity > 0 ? money(token.liquidity) : "—"}</Stat>
        <Stat label="24h volume">{money(token.volume)}</Stat>
        <Stat label="Top 10 hold" tone={(facts.top10 ?? 0) >= 50 ? "text-down" : undefined}>
          {facts.top10 != null ? `${facts.top10.toFixed(1)}%` : wait}
        </Stat>
        <Stat label="Dev holds" tone={(facts.dev ?? 0) >= 5 ? "text-down" : undefined}>
          {facts.dev != null ? `${facts.dev.toFixed(1)}%` : wait}
        </Stat>
      </dl>
      <div className="flex shrink-0 items-center gap-1.5">
        {badges.map(([label, on]) => (
          <span key={label} className={cn("rounded px-1.5 py-0.5 text-[0.6875rem] font-semibold", on == null ? "bg-raise text-faint" : on ? "bg-down/15 text-down" : "bg-up/15 text-up")}>
            {label} {on == null ? "?" : on ? "on" : "off"}
          </span>
        ))}
      </div>
    </section>
  );
}
