import { chainLabel, chainMeta, chainShort } from "@/lib/chains";
import { cn } from "@/lib/utils";

/** Small chain tag for coin rows and headers: SOL / ETH / BASE / BNB / ARB / AVAX in each chain's own colour. */
export function ChainChip({ chain, className }: { chain: string; className?: string }) {
  const meta = chainMeta(chain);
  return (
    <span
      title={chainLabel(chain)}
      className={cn(
        "inline-flex h-4 shrink-0 items-center rounded px-1 text-[0.5625rem] font-bold uppercase leading-none tracking-wide ring-1 ring-inset",
        meta?.tone ?? (chain === "paper" ? "bg-hot/15 text-hot ring-hot/30" : "bg-chip/60 text-faint ring-line"),
        className,
      )}
    >
      <span className="sr-only">{chainLabel(chain)} </span>
      <span aria-hidden>{chainShort(chain)}</span>
    </span>
  );
}
