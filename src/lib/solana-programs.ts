/**
 * Solana program ids, in one place. A wrong id here fails silently: addresses derive fine but point
 * nowhere (v3 shipped a mistyped Associated Token program, so the swap fee account could never be
 * opened). solana-programs.test.ts checks these against known on-chain addresses.
 */
export const SOL_MINT = "So11111111111111111111111111111111111111112";
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP7VpwQoCh9Q8WVuLc3kPpn6uiqAaKs";
export const ATA_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
export const SYSTEM_PROGRAM = "11111111111111111111111111111111";
