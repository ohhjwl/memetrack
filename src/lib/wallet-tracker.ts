import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import { MAX_FOLLOWS, cleanLabel, isWalletAddress, type FollowedWallet, type WalletProfile, type WalletTrade } from "./wallet-tracker-core";

function address(input: unknown) {
  const value = String(input ?? "").trim();
  if (!isWalletAddress(value)) throw new Error("That doesn't look like a Solana wallet");
  return value;
}

/** Coins, SOL balance and recent swaps of any Solana wallet. Read from the chain; no sign-in needed. */
export const lookupWallet = createServerFn({ method: "POST" })
  .validator((input: { address?: string }) => ({ address: address(input?.address) }))
  .handler(async ({ data }): Promise<WalletProfile> => {
    const { walletProfile } = await import("./wallet-tracker.server");
    return walletProfile(data.address);
  });

/** Older swaps, for "Load more". */
export const moreWalletTrades = createServerFn({ method: "POST" })
  .validator((input: { address?: string; before?: string }) => ({
    address: address(input?.address),
    before: /^[1-9A-HJ-NP-Za-km-z]{60,100}$/.test(String(input?.before ?? "")) ? String(input?.before) : "",
  }))
  .handler(async ({ data }): Promise<{ trades: WalletTrade[]; more: string }> => {
    if (!data.before) return { trades: [], more: "" };
    const { recentTrades } = await import("./wallet-tracker.server");
    return recentTrades(data.address, { limit: 25, before: data.before });
  });

type FollowRow = { address: string; label: string; alert_buys: boolean; min_usd: string | number };

const toFollow = (row: FollowRow): FollowedWallet => ({
  address: row.address,
  label: row.label,
  alertBuys: row.alert_buys,
  minUsd: Number(row.min_usd) || 0,
});

async function listFor(userId: string) {
  const sql = await getSql();
  const rows = await sql<FollowRow>`
    select address, label, alert_buys, min_usd from wallet_follows
    where user_id = ${userId} order by created_at asc
  `;
  return rows.map(toFollow);
}

export const listFollowedWallets = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => listFor(context.userId));

/** Follow a wallet, or update its name and alert rule. */
export const followWallet = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: Partial<FollowedWallet>) => ({
    address: address(input?.address),
    label: input?.label === undefined ? undefined : cleanLabel(input.label),
    alertBuys: typeof input?.alertBuys === "boolean" ? input.alertBuys : undefined,
    minUsd: input?.minUsd === undefined ? undefined : Math.min(1_000_000, Math.max(0, Number(input.minUsd) || 0)),
  }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const existing = await sql<{ address: string }>`
      select address from wallet_follows where user_id = ${context.userId} and address = ${data.address}
    `;
    if (existing[0]) {
      // Only touch the fields sent, so two quick edits (name, then size) can't undo each other.
      await sql`
        update wallet_follows set
          label = coalesce(${data.label ?? null}, label),
          alert_buys = coalesce(${data.alertBuys ?? null}, alert_buys),
          min_usd = coalesce(${data.minUsd ?? null}, min_usd)
        where user_id = ${context.userId} and address = ${data.address}
      `;
    } else {
      const count = await sql<{ n: number }>`select count(*)::int as n from wallet_follows where user_id = ${context.userId}`;
      if ((count[0]?.n ?? 0) >= MAX_FOLLOWS) return { ok: false as const, reason: `You can follow up to ${MAX_FOLLOWS} wallets`, follows: await listFor(context.userId) };
      await sql`
        insert into wallet_follows (user_id, address, label, alert_buys, min_usd)
        values (${context.userId}, ${data.address}, ${data.label ?? ""}, ${data.alertBuys ?? true}, ${data.minUsd ?? 0})
        on conflict do nothing
      `;
    }
    return { ok: true as const, follows: await listFor(context.userId) };
  });

export const unfollowWallet = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { address?: string }) => ({ address: String(input?.address ?? "").trim() }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await sql`delete from wallet_follows where user_id = ${context.userId} and address = ${data.address}`;
    return { ok: true as const, follows: await listFor(context.userId) };
  });

/**
 * Balances of up to 8 wallets at once, for the combined Portfolio. Public chain data, so no
 * sign-in. Each wallet reads on its own: one that fails comes back with `error`, the rest still load.
 */
export const walletBalances = createServerFn({ method: "POST" })
  .validator((input: { addresses?: string[] }) => {
    const list = Array.isArray(input?.addresses) ? input.addresses : [];
    const clean = [...new Set(list.map((item) => String(item ?? "").trim()).filter(isWalletAddress))];
    return { addresses: clean.slice(0, 8) };
  })
  .handler(async ({ data }) => {
    const { walletBalance } = await import("./wallet-tracker.server");
    const out = [];
    // Two at a time keeps public RPCs from rate limiting a big list.
    for (let i = 0; i < data.addresses.length; i += 2) {
      out.push(...(await Promise.all(data.addresses.slice(i, i + 2).map((address) => walletBalance(address)))));
    }
    return out;
  });
