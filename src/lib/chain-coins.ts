import { useEffect, useState } from "react";
import { createServerFn } from "@tanstack/react-start";
import { loadChainTrending, type Token } from "@/lib/market";
import { isEvmChain, type EvmChainId } from "@/lib/chains";
import { memo } from "@/lib/upstream";

/**
 * The EVM chain list (Ethereum, Base, BNB, Arbitrum, Avalanche) behind the desk's chain menu. The main trending list always carries some
 * coins from each chain; picking one of them adds that chain's trending pools (up to 40 coins).
 * Built once on the server for everyone (30 s, CDN in front), with the browser as a fallback.
 */

const TTL_MS = 30_000;
const STALE_MS = 10 * 60_000;

export const loadChainCoins = createServerFn({ method: "GET" })
  .validator((input: { chain?: string }) => {
    const chain = String(input?.chain ?? "");
    if (!isEvmChain(chain)) throw new Error("Unknown chain");
    return { chain };
  })
  .handler(async ({ data }) => {
    const { cdnCache } = await import("./edge-cache.server");
    cdnCache(20, 60);
    const chain = data.chain as EvmChainId;
    return memo(`chain-coins:${chain}`, TTL_MS, STALE_MS, async () => {
      const rows = await loadChainTrending(chain);
      if (!rows.length) throw new Error("No coins came back");
      return rows;
    });
  });

/** Extra coins for the EVM chain picked in the desk menu; empty for All and Solana. Refreshes every 45 s. */
export function useChainCoins(chain: string): Token[] {
  const [rows, setRows] = useState<{ chain: string; list: Token[] }>({ chain: "", list: [] });
  useEffect(() => {
    if (!isEvmChain(chain)) return;
    let stop = false;
    const pull = async () => {
      if (document.hidden) return;
      let list: Token[] = [];
      try {
        list = await loadChainCoins({ data: { chain } });
      } catch {
        list = [];
      }
      if (!list.length) list = await loadChainTrending(chain).catch(() => []);
      if (!stop && list.length) setRows({ chain, list });
    };
    void pull();
    const id = window.setInterval(() => void pull(), 45_000);
    return () => {
      stop = true;
      window.clearInterval(id);
    };
  }, [chain]);
  return rows.chain === chain ? rows.list : [];
}
