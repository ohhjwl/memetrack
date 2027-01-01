/**
 * Wallet-buy alerts, part of the scheduled alert run.
 *
 * For every followed wallet with a listener (alerts on, push or Telegram on),
 * read the signatures newer than the last one we saw, decode the swaps, and
 * tell each follower about buys that pass their rule. The first time a wallet
 * is seen we only record where its history ends, so following a busy wallet
 * doesn't replay its past.
 */
import { getSql } from "@/lib/db";
import { buyAlertText, buyPassesAlert } from "@/lib/wallet-tracker-core";
import { coinMeta, priceSwaps, signatures, solUsd, swapsFor } from "@/lib/wallet-tracker.server";
import type { Message } from "./engine.server";

type FollowRow = { user_id: string; address: string; label: string; alert_buys: boolean; min_usd: string | number };

/** Wallets read per run. More than this are spread over the next runs, oldest-checked first. */
const WALLETS_PER_RUN = 40;
/** Newest signatures read per wallet per run. */
const SIGS_PER_WALLET = 12;
/** Buys older than this are not announced (a missed run shouldn't send stale alerts). */
const FRESH_MS = 20 * 60_000;

export async function runWalletAlerts(
  userIds: string[],
  send: (userId: string, key: string, message: Message) => Promise<boolean>,
  now = Date.now(),
): Promise<{ wallets: number; buys: number }> {
  if (userIds.length === 0) return { wallets: 0, buys: 0 };
  const sql = await getSql();
  const follows = await sql<FollowRow>`
    select user_id, address, label, alert_buys, min_usd from wallet_follows
    where alert_buys = true and user_id = any(${userIds})
  `;
  if (follows.length === 0) return { wallets: 0, buys: 0 };

  const byWallet = new Map<string, FollowRow[]>();
  for (const row of follows) {
    const list = byWallet.get(row.address) ?? [];
    list.push(row);
    byWallet.set(row.address, list);
  }

  const cursors = await sql<{ address: string; last_sig: string; checked_at: unknown }>`
    select address, last_sig, checked_at from wallet_cursors where address = any(${[...byWallet.keys()]})
  `;
  const cursor = new Map(cursors.map((row) => [row.address, row]));
  const checkedAt = (address: string) => {
    const at = cursor.get(address)?.checked_at;
    return at ? new Date(at as string).getTime() : 0;
  };
  const due = [...byWallet.keys()].sort((a, b) => checkedAt(a) - checkedAt(b)).slice(0, WALLETS_PER_RUN);

  let buys = 0;
  let next = 0;
  const worker = async () => {
    while (next < due.length) {
      const address = due[next++];
      try {
        buys += await checkWallet(address, cursor.get(address)?.last_sig ?? "", byWallet.get(address) ?? [], send, now);
      } catch (err) {
        console.error("[alerts] wallet check failed", address.slice(0, 6), err);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, due.length) }, worker));
  return { wallets: due.length, buys };
}

async function checkWallet(
  address: string,
  lastSig: string,
  followers: FollowRow[],
  send: (userId: string, key: string, message: Message) => Promise<boolean>,
  now: number,
) {
  const sql = await getSql();
  const sigs = await signatures(address, { limit: SIGS_PER_WALLET, until: lastSig || undefined, recent: Boolean(lastSig) });
  const newest = sigs[0]?.signature;
  if (newest) {
    await sql`
      insert into wallet_cursors (address, last_sig, checked_at) values (${address}, ${newest}, now())
      on conflict (address) do update set last_sig = excluded.last_sig, checked_at = now()
    `;
  } else {
    await sql`update wallet_cursors set checked_at = now() where address = ${address}`;
  }
  // First sight: remember where history ends, announce nothing.
  if (!lastSig || sigs.length === 0) return 0;

  const fresh = sigs.filter((row) => !row.err && (!row.blockTime || now - row.blockTime * 1000 < FRESH_MS));
  const swaps = (await swapsFor(address, fresh, 3)).filter((swap) => swap.side === "buy");
  if (swaps.length === 0) return 0;
  const [meta, sol] = await Promise.all([coinMeta(swaps.map((swap) => swap.mint)), solUsd()]);
  const trades = priceSwaps(swaps, meta, sol);

  let sent = 0;
  // Oldest first, so a burst reads in order.
  for (const trade of trades.reverse()) {
    for (const follow of followers) {
      if (!buyPassesAlert({ alertBuys: follow.alert_buys, minUsd: Number(follow.min_usd) || 0 }, trade.usd)) continue;
      const text = buyAlertText({ label: follow.label, address, symbol: trade.symbol, sol: trade.sol, stable: trade.stable, usd: trade.usd, marketCap: trade.marketCap });
      if (await send(follow.user_id, `wbuy:${trade.id}`, { ...text, tokenId: `solana:${trade.mint}` })) sent += 1;
    }
  }
  return sent;
}
