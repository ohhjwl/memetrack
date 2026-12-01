import { createServerFn } from "@tanstack/react-start";
import { isWalletAddress } from "./wallet-tracker-core";

/** A followed wallet's swap, in the shape the copy trader and the desk notes use. */
export type WalletEvent = {
  id: string;
  time: number;
  side: "buy" | "sell";
  symbol: string;
  name: string;
  address: string;
  chain: "solana";
  pair: string;
  price: number;
  usd: number;
  qty: number;
  liquidity: number;
  marketCap: number;
  /** SOL paid or received, 0 for USDC/USDT swaps. */
  sol: number;
};

/**
 * Latest swaps of one wallet, polled by the desk every 25 s for copy trading
 * and in-app notes. Uses the same decoder as the wallet tracker, so transfers
 * and airdrops no longer show up as buys.
 */
export const loadWalletActivity = createServerFn({ method: "POST" })
  .validator((input: { address?: string }) => {
    const address = String(input?.address ?? "").trim();
    if (!isWalletAddress(address)) throw new Error("Bad wallet");
    return { address };
  })
  .handler(async ({ data }) => {
    const { recentTrades } = await import("./wallet-tracker.server");
    try {
      const { trades } = await recentTrades(data.address, { limit: 8 });
      const events: WalletEvent[] = trades.map((trade) => ({
        id: trade.id,
        time: trade.time,
        side: trade.side,
        symbol: trade.symbol,
        name: trade.name,
        address: trade.mint,
        chain: "solana",
        pair: trade.pair,
        price: trade.price,
        usd: trade.usd,
        qty: trade.qty,
        liquidity: trade.liquidity,
        marketCap: trade.marketCap,
        sol: trade.sol,
      }));
      return { ok: true as const, events };
    } catch {
      return { ok: true as const, events: [] as WalletEvent[] };
    }
  });
