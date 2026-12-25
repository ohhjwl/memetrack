import { useState } from "react";
import type { Token } from "@/lib/market";
import { cn } from "@/lib/utils";

/** A coin's logo, or its first letter when there is none or it fails to load. Decorative: the name sits beside it. */
export function CoinMark({ token, className }: { token: Pick<Token, "symbol" | "image">; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (!token.image || failed) {
    return (
      <span aria-hidden className={cn("grid shrink-0 place-items-center rounded-full bg-chip text-xs font-semibold text-fg ring-1 ring-inset ring-fg/10", className)}>
        {(token.symbol || "?").slice(0, 1).toUpperCase()}
      </span>
    );
  }
  return <img src={token.image} alt="" loading="lazy" className={cn("shrink-0 rounded-full object-cover ring-1 ring-fg/10", className)} onError={() => setFailed(true)} />;
}
