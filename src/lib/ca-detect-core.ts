/**
 * Finds coins in any text: a post, a Telegram or Discord message, a link. Pure rules (tested).
 * Addresses win over tickers, because anyone can reuse a ticker.
 */

export type FoundCoin = { kind: "solana" | "evm" | "ticker"; value: string };

const EVM = /\b0x[a-fA-F0-9]{40}\b/g;
const SOL = /(?<![1-9A-HJ-NP-Za-km-z])[1-9A-HJ-NP-Za-km-z]{32,44}(?![1-9A-HJ-NP-Za-km-z])/g;
const TICKER = /(?<![\w$])\$([A-Za-z][A-Za-z0-9]{1,14})\b/g;
/** Coins people pay with, not call. */
const QUOTES = new Set(["SOL", "ETH", "BNB", "USDC", "USDT", "BTC", "USD"]);
const NOT_COINS = new Set(["So11111111111111111111111111111111111111112", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"]);

export function findCoins(text: string, max = 6): FoundCoin[] {
  const out: FoundCoin[] = [];
  const add = (coin: FoundCoin) => {
    if (out.length < max && !out.some((row) => row.kind === coin.kind && row.value.toLowerCase() === coin.value.toLowerCase())) out.push(coin);
  };
  const body = String(text ?? "").slice(0, 8_000);
  for (const [value] of body.matchAll(EVM)) add({ kind: "evm", value });
  for (const [value] of body.replace(EVM, " ").matchAll(SOL)) {
    // A long lowercase word or a plain number can look like base58; a real address mixes cases and digits.
    if (!/[A-Z]/.test(value) || !/[a-z]/.test(value) || !/\d/.test(value) || NOT_COINS.has(value)) continue;
    add({ kind: "solana", value });
  }
  for (const match of body.matchAll(TICKER)) {
    const value = match[1].toUpperCase();
    if (!QUOTES.has(value)) add({ kind: "ticker", value });
  }
  return out;
}
