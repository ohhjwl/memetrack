/** Shared by client and server payment code. No secrets here. */
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export type CryptoCurrency = "sol" | "usdc";
export function isCryptoCurrency(value: string): value is CryptoCurrency {
  return value === "sol" || value === "usdc";
}
