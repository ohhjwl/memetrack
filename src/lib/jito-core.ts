/**
 * Private sending through Jito (Pro Mode's "Anti-MEV"), pure rules (tested).
 *
 * The swap carries a SOL tip to one of Jito's tip accounts and goes only to Jito's block engine
 * (`bundleOnly`), never to the public queue, so sandwich bots don't see it coming and a swap that
 * would fail isn't put on chain. Accounts and rules: docs.jito.wtf/lowlatencytxnsend.
 */

export const JITO_TIP_ACCOUNTS: ReadonlySet<string> = new Set([
  "96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5",
  "HFqU5x63VTqvQss8hp11i4wVV8bD44PvwucfZ2bU7gRe",
  "Cw8CFyM9FkoMi7K7Crf6HNQqf4uEMzpKw6QNghXLvLkY",
  "ADaUMid9yfUytqMBgopwjb2DTLSokTSzL1zt6iGPaS49",
  "DfXygSm4jCyNCybVYYK6DwvWqjKee8pbDmJGcLWNDXjh",
  "ADuUkR4vqLUMWXxW9gh6D6L8pMSawimctcNZ5pGwDcEt",
  "DttWaMuVvTiduZRnguLF7jNxTgiMBZ1hyAumKUiL2KRL",
  "3AVi9Tg9Uo68tJfuvoKvqKNWKkC5wPdSSdeBnizKZ6jT",
]);

export const JITO_URL = "https://mainnet.block-engine.jito.wtf/api/v1/transactions?bundleOnly=true";
export const MIN_JITO_TIP = 1_000;
/** 0.02 SOL. A typo can't cost more than this. */
export const MAX_JITO_TIP = 20_000_000;
export const JITO_TIPS = [
  { id: "fast", label: "Fast", lamports: 1_000_000 },
  { id: "turbo", label: "Turbo", lamports: 5_000_000 },
] as const;

export function cleanTip(lamports: unknown): number {
  const n = Math.round(Number(lamports));
  return Number.isFinite(n) && n > 0 ? Math.min(MAX_JITO_TIP, Math.max(MIN_JITO_TIP, n)) : 0;
}

/** A signed transaction from the browser, base64, or null. Solana caps one at 1,232 bytes. */
export function cleanSignedTx(value: unknown): string | null {
  return typeof value === "string" && value.length >= 120 && value.length <= 1_644 && /^[A-Za-z0-9+/]+={0,2}$/.test(value) ? value : null;
}
