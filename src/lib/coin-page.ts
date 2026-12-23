import { createServerFn } from "@tanstack/react-start";
import { parseCoinPage, type CoinPageData } from "@/lib/coin-page-core";
import type { Token } from "@/lib/market";

/**
 * Data for the public coin page and its preview image. One DexScreener read per coin every
 * 15 s at most (shared by everyone), kept 5 min if DexScreener is down.
 */

export function toCoinPage(token: Token): CoinPageData {
  return {
    id: token.id,
    chain: token.chain,
    address: token.address,
    symbol: token.symbol,
    name: token.name,
    image: typeof token.image === "string" && /^https:\/\/[^\s"'<>]+$/i.test(token.image) ? token.image : null,
    price: token.price,
    marketCap: token.marketCap,
    liquidity: token.liquidity,
    volume: token.volume,
    change: { m5: token.change.m5 ?? 0, h1: token.change.h1 ?? 0, h6: token.change.h6 ?? 0, h24: token.change.h24 ?? 0 },
    volumes: token.volumes,
    trades: token.trades,
    buys24: token.buys24,
    sells24: token.sells24,
    dex: token.dex,
    pairUrl: typeof token.url === "string" && token.url.startsWith("https://") ? token.url : "",
    created: token.created ?? null,
  };
}

/** Server side: the coin, or null when the address has no pool. */
export async function fetchCoinPage(chain: string, address: string): Promise<CoinPageData | null> {
  const { memo } = await import("@/lib/upstream");
  const { loadTokenLive } = await import("@/lib/market");
  const token = await memo(`coin-page:${chain}:${address}`, 15_000, 5 * 60_000, () => loadTokenLive(chain, address)).catch(() => null);
  return token ? toCoinPage(token) : null;
}

export const getCoinPage = createServerFn({ method: "GET" })
  .validator((input: { chain?: unknown; address?: unknown }) => parseCoinPage(input?.chain, input?.address))
  .handler(async ({ data }): Promise<{ coin: CoinPageData | null; origin: string; chain: string; address: string; /** When the server read it, so both renders do the same sums. */ at: number }> => {
    const { siteOrigin } = await import("@/lib/share.server");
    const origin = siteOrigin();
    if (!data) return { coin: null, origin, chain: "", address: "", at: Date.now() };
    return { coin: await fetchCoinPage(data.chain, data.address), origin, chain: data.chain, address: data.address, at: Date.now() };
  });
