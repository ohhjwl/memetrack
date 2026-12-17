import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import { isWalletAddress } from "./wallet-tracker-core";
import type { HistoryFill, HistoryStatus } from "./wallet-history-core";

function address(input: unknown) {
  const value = String(input ?? "").trim();
  if (!isWalletAddress(value)) throw new Error("That doesn't look like a Solana wallet");
  return value;
}

/** Only wallets the caller saved to their account can be read, so nobody can point the RPC at any wallet. */
async function ownsWallet(userId: string, wallet: string) {
  const sql = await getSql();
  const rows = await sql<{ address: string }>`
    select address from saved_wallets where user_id = ${userId} and address = ${wallet}
  `;
  if (!rows[0]) throw new Error("Save this wallet to your account first");
}

/** Read the next slice of a saved wallet's on-chain history (a few seconds of work). */
export const scanWalletHistory = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { address?: string; force?: boolean }) => ({ address: address(input?.address), force: input?.force === true }))
  .handler(async ({ context, data }): Promise<HistoryStatus> => {
    await ownsWallet(context.userId, data.address);
    const { scanStep } = await import("./wallet-history.server");
    return scanStep(data.address, { force: data.force });
  });

/** A saved wallet's swaps read so far, as dollar fills, plus where the read is at. */
export const walletHistoryFills = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { address?: string }) => ({ address: address(input?.address) }))
  .handler(async ({ context, data }): Promise<{ status: HistoryStatus; fills: HistoryFill[] }> => {
    await ownsWallet(context.userId, data.address);
    const { historyFillsFor, historyStatus } = await import("./wallet-history.server");
    const [status, fills] = await Promise.all([historyStatus(data.address), historyFillsFor(data.address)]);
    return { status, fills };
  });

/** Throw away what was read for a saved wallet and read it again. */
export const rescanWalletHistory = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { address?: string }) => ({ address: address(input?.address) }))
  .handler(async ({ context, data }) => {
    await ownsWallet(context.userId, data.address);
    // Any member can save any public address, and the history is shared per address, so a
    // rescan is limited per wallet (not per person): one every 15 minutes.
    const sql = await getSql();
    const key = `rescan:${data.address}`;
    const claimed = await sql<{ key: string }>`
      insert into safety_checks (key, data, checked_at) values (${key}, '{}'::jsonb, now())
      on conflict (key) do update set checked_at = now()
      where safety_checks.checked_at < now() - interval '15 minutes'
      returning key
    `;
    if (!claimed[0]) throw new Error("This wallet was just read again. Try again in about 15 minutes.");
    const { resetHistory } = await import("./wallet-history.server");
    await resetHistory(data.address);
    return { ok: true as const };
  });
