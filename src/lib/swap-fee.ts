/**
 * The platform fee on real wallet swaps, in basis points (50 = 0.5%). This is the one place the
 * rate is set. Change it with VITE_SWAP_FEE_BPS in Vercel and redeploy (Vite bakes VITE_ values in
 * at build time). 0 turns the fee off. Anything above 2% is treated as a typo and capped.
 */
export const DEFAULT_SWAP_FEE_BPS = 50;
export const MAX_SWAP_FEE_BPS = 200;

export function parseFeeBps(raw: unknown): number {
  const text = String(raw ?? "").trim();
  if (text === "") return DEFAULT_SWAP_FEE_BPS;
  const n = Number(text);
  if (!Number.isFinite(n)) return DEFAULT_SWAP_FEE_BPS;
  return Math.min(MAX_SWAP_FEE_BPS, Math.max(0, Math.round(n)));
}

/** "0.5%", "0.25%", "1%". */
export function feePercentLabel(bps: number): string {
  return `${Number((bps / 100).toFixed(2))}%`;
}

export const SWAP_FEE_BPS = parseFeeBps(
  (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_SWAP_FEE_BPS,
);
export const SWAP_FEE_LABEL = feePercentLabel(SWAP_FEE_BPS);
