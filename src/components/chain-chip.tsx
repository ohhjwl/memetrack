import { chainLabel, chainShort } from "@/lib/chains";
import { cn } from "@/lib/utils";

/** Small chain tag for coin rows and headers: SOL / ETH / BASE / BNB / ARB / AVAX in each chain's own colour. */
export function ChainChip({ chain, className }: { chain: string; className?: string }) {
  return (
    <span
      title={chainLabel(chain)}
      className={cn(
        "shrink-0 text-[0.6875rem] font-medium",
        chain === "paper" ? "text-hot" : "text-faint",
        className,
      )}
    >
      <span className="sr-only">{chainLabel(chain)} </span>
      <span aria-hidden>{chainShort(chain)}</span>
    </span>
  );
}
