import { useState } from "react";
import type { Token } from "@/lib/market";
import type { Call } from "@/lib/callouts-core";
import { cn } from "@/lib/utils";

/** Pieces shared by the Callouts panel and the callouts on the chart. */

/** Same coin mark as the desk list. */
export function CallMark({ token, className }: { token: Pick<Token, "symbol" | "image">; className?: string }) {
  const [broken, setBroken] = useState<string | null>(null);
  if (!token.image || broken === token.image) {
    return (
      <span aria-hidden className={cn("grid shrink-0 place-items-center rounded-full bg-chip text-xs font-semibold text-fg ring-1 ring-inset ring-fg/10", className)}>
        {(token.symbol || "?").slice(0, 1).toUpperCase()}
      </span>
    );
  }
  return (
    <img
      src={token.image}
      alt=""
      loading="lazy"
      className={cn("shrink-0 rounded-full object-cover ring-1 ring-fg/10", className)}
      onError={() => setBroken(token.image ?? null)}
    />
  );
}

const W = 100;
const H = 28;

/** Market cap since the call, with a dashed line at the call. Drawn to time, so gaps while the desk was closed stay flat gaps. */
export function CallSpark({ call, className }: { call: Pick<Call, "path" | "mcAt" | "token">; className?: string }) {
  const { path, mcAt } = call;
  if (path.length < 3 || !(mcAt > 0)) return null;
  const caps = path.map(([, mc]) => mc);
  const low = Math.min(mcAt, ...caps);
  const high = Math.max(mcAt, ...caps);
  const start = path[0][0];
  const span = path[path.length - 1][0] - start || 1;
  const y = (mc: number) => (high === low ? H / 2 : H - 2 - ((mc - low) / (high - low)) * (H - 4));
  const points = path.map(([at, mc]) => `${(((at - start) / span) * W).toFixed(1)},${y(mc).toFixed(1)}`).join(" ");
  const up = caps[caps.length - 1] >= mcAt;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true" className={cn("overflow-visible", up ? "text-up" : "text-down", className)}>
      <line x1={0} x2={W} y1={y(mcAt)} y2={y(mcAt)} stroke="var(--color-faint)" strokeWidth={1} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" opacity={0.6} />
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
