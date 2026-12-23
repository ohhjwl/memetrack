import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import { memo } from "@/lib/upstream";
import type { Token } from "@/lib/market";
import {
  MADE_COIN_CASH,
  PAPER_CHAIN,
  checkDraft,
  firstProblem,
  isLaunchId,
  isPaperAddress,
  paperToken,
  type CoinDraft,
  type LaunchStatus,
  type MadeTradeResult,
  type MyCoins,
  type PaperCoin,
  type PaperCoinDetail,
} from "@/lib/coin-maker-core";

/** Created coins: server functions and the desk hook. Rules in coin-maker-core.ts, SQL in paper-coins.server.ts. */

type Draft = Partial<Record<keyof CoinDraft, unknown>>;
type Fail = { ok: false; reason: string };

async function banned(userId: string) {
  const sql = await getSql();
  const rows = await sql<{ banned: boolean }>`select banned from profiles where user_id = ${userId}`;
  return rows[0]?.banned === true;
}

/** Public: the Created list, or a name search. One read every few seconds, shared by everyone. */
export const listPaperCoins = createServerFn({ method: "GET" })
  .validator((input: { q?: unknown } | undefined) => ({ q: typeof input?.q === "string" ? input.q.trim().slice(0, 40) : "" }))
  .handler(async ({ data }): Promise<PaperCoin[]> => {
    const { listCoins, searchCoins } = await import("@/lib/paper-coins.server");
    if (data.q) return data.q.length < 2 ? [] : searchCoins(await getSql(), data.q);
    const { cdnCache } = await import("@/lib/edge-cache.server");
    cdnCache(3, 10);
    return memo("paper-coins:list", 3_000, 60_000, async () => listCoins(await getSql()));
  });

/** Public: specific coins by id. */
export const getPaperCoins = createServerFn({ method: "GET" })
  .validator((input: { ids?: unknown }) => ({ ids: [...new Set(Array.isArray(input?.ids) ? input.ids.filter(isPaperAddress) : [])].slice(0, 60) }))
  .handler(async ({ data }): Promise<PaperCoin[]> => {
    const { coinsByIds } = await import("@/lib/paper-coins.server");
    return coinsByIds(await getSql(), data.ids);
  });

export const getPaperCoinDetail = createServerFn({ method: "GET" })
  .validator((input: { id?: unknown }) => ({ id: isPaperAddress(input?.id) ? input.id : "" }))
  .handler(async ({ data }): Promise<PaperCoinDetail | null> => {
    if (!data.id) return null;
    const { coinDetail } = await import("@/lib/paper-coins.server");
    return memo(`paper-coins:detail:${data.id}`, 2_000, 30_000, async () => coinDetail(await getSql(), data.id));
  });

export const createPaperCoin = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: Draft) => checkDraft(input ?? {}, "paper"))
  .handler(async ({ context, data }): Promise<{ ok: true; coin: PaperCoin } | Fail> => {
    const problem = firstProblem(data.problems);
    if (problem) return { ok: false, reason: problem };
    if (await banned(context.userId)) return { ok: false, reason: "This account can't make coins" };
    const { createCoin } = await import("@/lib/paper-coins.server");
    return createCoin(await getSql(), context.userId, data.draft);
  });

export const tradePaperCoin = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { coinId?: unknown; clientId?: unknown; side?: unknown; usd?: unknown; qty?: unknown }) => {
    const amount = (value: unknown) => (Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : 0);
    if (!isPaperAddress(input?.coinId) || typeof input.clientId !== "string" || !/^[\w-]{6,40}$/.test(input.clientId)) throw new Error("Bad trade");
    return { coinId: input.coinId, clientId: input.clientId, side: input.side === "sell" ? ("sell" as const) : ("buy" as const), usd: amount(input.usd), qty: amount(input.qty) };
  })
  .handler(async ({ context, data }): Promise<MadeTradeResult> => {
    if (await banned(context.userId)) return { ok: false, reason: "This account can't trade created coins" };
    const { tradeCoin } = await import("@/lib/paper-coins.server");
    return tradeCoin(await getSql(), context.userId, data);
  });

export const removePaperCoin = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { id?: unknown }) => ({ id: isPaperAddress(input?.id) ? input.id : "" }))
  .handler(async ({ context, data }) => {
    const { removeCoin } = await import("@/lib/paper-coins.server");
    return removeCoin(await getSql(), context.userId, data.id);
  });

export const getMyCoins = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<MyCoins> => {
    const sql = await getSql();
    const { coinsByCreator, launchesOf } = await import("@/lib/paper-coins.server");
    const [realBlock, paper, launches, wallet] = await Promise.all([
      launchBlock(context.userId),
      coinsByCreator(sql, context.userId),
      launchesOf(sql, context.userId),
      sql<{ cash: number }>`select cash from paper_coin_wallets where user_id = ${context.userId}`,
    ]);
    return { paper, launches, cash: Number(wallet[0]?.cash ?? MADE_COIN_CASH), realBlock };
  });

/** Who may launch a real coin right now (Admin desk > Site controls). */
async function launchBlock(userId: string): Promise<string> {
  const { readControls } = await import("@/lib/site-controls");
  const { pauseMessage } = await import("@/lib/site-controls-core");
  const controls = await readControls();
  if (controls.walletPaused) return pauseMessage(controls);
  if (controls.realLaunch === "all") return "";
  const sql = await getSql();
  const me = await sql<{ role: string }>`select role from profiles where user_id = ${userId}`;
  return controls.realLaunch === "admin" && me[0]?.role === "admin" ? "" : "Real launches aren't open yet. Paper coins work now.";
}

/** Save a real coin's picture and details so its on-chain link has something to point at. They can't be edited later. */
export const createLaunch = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: Draft & { wallet?: unknown }) => ({
    ...checkDraft(input ?? {}, "real"),
    wallet: typeof input?.wallet === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(input.wallet) ? input.wallet : "",
  }))
  .handler(async ({ context, data }): Promise<{ ok: true; id: string; uri: string } | Fail> => {
    const problem = firstProblem(data.problems);
    if (problem) return { ok: false, reason: problem };
    if (!data.wallet) return { ok: false, reason: "Connect a Solana wallet first" };
    if (await banned(context.userId)) return { ok: false, reason: "This account can't launch coins" };
    const block = await launchBlock(context.userId);
    if (block) return { ok: false, reason: block };
    const { createLaunchRow } = await import("@/lib/paper-coins.server");
    const { siteOrigin } = await import("@/lib/share.server");
    const origin = siteOrigin();
    // This link goes on chain for good, so it has to be one the public can open.
    if (process.env.NODE_ENV === "production" && !origin.startsWith("https://")) return { ok: false, reason: "The site address isn't set up for real launches yet." };
    const row = await createLaunchRow(await getSql(), context.userId, data.draft, data.wallet);
    return row.ok ? { ok: true, id: row.id, uri: `${origin}/api/cm/${row.id}` } : row;
  });

export const reportLaunch = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { id?: unknown; mint?: unknown; signature?: unknown; status?: unknown }) => {
    const base58 = (value: unknown, min: number, max: number) => (typeof value === "string" && value.length >= min && value.length <= max && /^[1-9A-HJ-NP-Za-km-z]+$/.test(value) ? value : "");
    const status = (["sent", "live", "failed"] as const).find((item) => item === input?.status);
    if (!isLaunchId(input?.id) || !status) throw new Error("Bad launch");
    return { id: input.id, mint: base58(input.mint, 32, 44), signature: base58(input.signature, 60, 90), status: status as LaunchStatus };
  })
  .handler(async ({ context, data }) => {
    const { noteLaunch } = await import("@/lib/paper-coins.server");
    await noteLaunch(await getSql(), context.userId, data);
    return { ok: true as const };
  });

/* ---------- desk ---------- */

const LIST_MS = 8_000;

/**
 * Paper coins as desk tokens. The Created list is polled only while something shows it; coins in
 * `ids` (held, open) are kept priced on their own even when they aren't in the list.
 */
export function usePaperCoins(listOn: boolean, ids: string[]) {
  const [coins, setCoins] = useState<Record<string, Token>>({});
  const [order, setOrder] = useState<string[]>([]);
  const [state, setState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const merge = useCallback((rows: PaperCoin[]) => {
    if (!rows.length) return;
    setCoins((current) => {
      const next = { ...current };
      for (const row of rows) next[`${PAPER_CHAIN}:${row.id}`] = paperToken(row);
      return next;
    });
  }, []);

  const refresh = useCallback(async () => {
    try {
      const rows = await listPaperCoins({ data: {} });
      merge(rows);
      setOrder(rows.map((row) => `${PAPER_CHAIN}:${row.id}`));
      setState("ready");
    } catch {
      setState((current) => (current === "ready" ? current : "error"));
    }
  }, [merge]);

  useEffect(() => {
    if (!listOn) return;
    setState((current) => (current === "ready" ? current : "loading"));
    void refresh();
    const timer = window.setInterval(() => !document.hidden && void refresh(), LIST_MS);
    return () => window.clearInterval(timer);
  }, [listOn, refresh]);

  const idKey = [...new Set(ids.filter((id) => id.startsWith(`${PAPER_CHAIN}:`)))].sort().join(",");
  useEffect(() => {
    if (!idKey) return;
    const pull = () => void getPaperCoins({ data: { ids: idKey.split(",").map((id) => id.slice(PAPER_CHAIN.length + 1)) } }).then(merge).catch(() => undefined);
    pull();
    const timer = window.setInterval(() => !document.hidden && pull(), LIST_MS);
    return () => window.clearInterval(timer);
  }, [idKey, merge]);

  const put = useCallback((coin: PaperCoin, front = false) => {
    merge([coin]);
    if (front) setOrder((current) => [`${PAPER_CHAIN}:${coin.id}`, ...current.filter((id) => id !== `${PAPER_CHAIN}:${coin.id}`)]);
  }, [merge]);
  const drop = useCallback((id: string) => setOrder((current) => current.filter((item) => item !== id)), []);

  const list = useMemo(() => order.map((id) => coins[id]).filter((token): token is Token => Boolean(token)), [order, coins]);
  const all = useMemo(() => Object.values(coins), [coins]);
  const find = useRef(coins);
  find.current = coins;
  return { list, all, state, put, drop, refresh, byId: useCallback((id: string) => find.current[id], []) };
}

/** Paper coins by token id ("paper:mt..."), for the watchlist, links and the open chart. */
export async function loadPaperTokens(ids: string[]): Promise<Token[]> {
  const rows = await getPaperCoins({ data: { ids: ids.map((id) => id.replace(`${PAPER_CHAIN}:`, "")) } });
  return rows.map(paperToken);
}
