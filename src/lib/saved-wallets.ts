import { createServerFn } from "@tanstack/react-start";
import { getSql, type Sql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import { checkAddress, cleanLabel, cleanSource, cleanWalletList, MAX_WALLETS, mergeWallets, type SavedWallet } from "@/lib/saved-wallets-core";

export type { SavedWallet, WalletSource } from "@/lib/saved-wallets-core";
export type WalletList = { wallets: SavedWallet[] };

async function listFor(sql: Sql, userId: string): Promise<SavedWallet[]> {
  const rows = await sql<{ address: string; label: string; source: string }>`
    select address, label, source from saved_wallets where user_id = ${userId} order by position, created_at
  `;
  return rows.map((row) => ({ address: row.address, label: cleanLabel(row.label), source: cleanSource(row.source) }));
}

async function writeAll(sql: Sql, userId: string, wallets: SavedWallet[]) {
  for (const [position, wallet] of wallets.entries()) {
    await sql`
      insert into saved_wallets (user_id, address, label, source, position)
      values (${userId}, ${wallet.address}, ${wallet.label}, ${wallet.source}, ${position})
      on conflict (user_id, address) do update set position = excluded.position, updated_at = now()
    `;
  }
}

/** The caller's saved wallets, in order. */
export const listSavedWallets = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<WalletList> => {
    const sql = await getSql();
    return { wallets: await listFor(sql, context.userId) };
  });

/**
 * First sign-in on a device: adds this device's wallets that the account does not have yet.
 * Wallets already on the account keep their names and order.
 */
export const importSavedWallets = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => cleanWalletList(input))
  .handler(async ({ context, data }): Promise<WalletList> => {
    const sql = await getSql();
    const current = await listFor(sql, context.userId);
    const merged = mergeWallets(current, data);
    if (merged.length > current.length) await writeAll(sql, context.userId, merged);
    return { wallets: await listFor(sql, context.userId) };
  });

export const addSavedWallet = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { address?: unknown; label?: unknown; source?: unknown }) => {
    const check = checkAddress(input?.address);
    // The browser refuses secrets before sending, so this only trips on a hand-made request.
    if (!check.ok) throw new Error(check.secret ? "Only public addresses can be saved." : check.reason);
    return { address: check.address, label: cleanLabel(input?.label), source: cleanSource(input?.source) };
  })
  .handler(async ({ context, data }): Promise<WalletList & { added: boolean; full: boolean }> => {
    const sql = await getSql();
    const current = await listFor(sql, context.userId);
    if (current.some((row) => row.address === data.address)) return { wallets: current, added: false, full: false };
    if (current.length >= MAX_WALLETS) return { wallets: current, added: false, full: true };
    await sql`
      insert into saved_wallets (user_id, address, label, source, position)
      values (${context.userId}, ${data.address}, ${data.label}, ${data.source}, ${current.length})
      on conflict (user_id, address) do nothing
    `;
    return { wallets: await listFor(sql, context.userId), added: true, full: false };
  });

export const renameSavedWallet = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { address?: unknown; label?: unknown }) => {
    const check = checkAddress(input?.address);
    if (!check.ok) throw new Error("Unknown wallet");
    return { address: check.address, label: cleanLabel(input?.label) };
  })
  .handler(async ({ context, data }): Promise<WalletList> => {
    const sql = await getSql();
    await sql`
      update saved_wallets set label = ${data.label}, updated_at = now()
      where user_id = ${context.userId} and address = ${data.address}
    `;
    return { wallets: await listFor(sql, context.userId) };
  });

export const removeSavedWallet = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { address?: unknown }) => {
    const check = checkAddress(input?.address);
    if (!check.ok) throw new Error("Unknown wallet");
    return { address: check.address };
  })
  .handler(async ({ context, data }): Promise<WalletList> => {
    const sql = await getSql();
    await sql`delete from saved_wallets where user_id = ${context.userId} and address = ${data.address}`;
    const rest = await listFor(sql, context.userId);
    await writeAll(sql, context.userId, rest);
    return { wallets: rest };
  });
