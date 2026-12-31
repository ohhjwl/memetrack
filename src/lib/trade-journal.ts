import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import { cleanEntry, isBlank, MAX_ENTRIES, SAVE_BATCH, type JournalEntry } from "@/lib/trade-journal-core";

type Row = { fill_key: string; tags: unknown; note: string; trade: unknown; edited_at: number };

/** The signed-in user's own journal. Nobody else can read it. */
export const getJournal = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<{ entries: JournalEntry[] }> => {
    const sql = await getSql();
    const rows = await sql<Row>`
      select fill_key, tags, note, trade, edited_at from trade_journal where user_id = ${context.userId} limit ${MAX_ENTRIES}
    `;
    const entries = rows
      .map((row) => cleanEntry({ key: row.fill_key, tags: row.tags as string[], note: row.note, trade: row.trade as JournalEntry["trade"], at: Number(row.edited_at) }))
      .filter((entry): entry is JournalEntry => entry != null);
    return { entries };
  });

/**
 * Save changed entries. The newest edit wins, so a phone that was offline can't undo a later edit
 * made on a laptop. An entry with nothing left in it is deleted.
 */
export const saveJournal = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { entries?: unknown }) => {
    const list = Array.isArray(input?.entries) ? input.entries.slice(0, SAVE_BATCH) : [];
    return { entries: list.map(cleanEntry).filter((entry): entry is JournalEntry => entry != null) };
  })
  .handler(async ({ context, data }): Promise<{ full: boolean }> => {
    const sql = await getSql();
    const userId = context.userId;
    // A clock set far ahead would otherwise win every later edit.
    const latest = Date.now() + 60_000;
    let full = false;
    for (const entry of data.entries) {
      const at = Math.min(entry.at, latest);
      if (isBlank(entry)) {
        await sql`delete from trade_journal where user_id = ${userId} and fill_key = ${entry.key} and edited_at <= ${at}`;
        continue;
      }
      const tags = JSON.stringify(entry.tags);
      const trade = entry.trade ? JSON.stringify(entry.trade) : null;
      const updated = await sql`
        update trade_journal set
          tags = case when edited_at <= ${at} then ${tags}::jsonb else tags end,
          note = case when edited_at <= ${at} then ${entry.note} else note end,
          trade = case when edited_at <= ${at} then coalesce(${trade}::jsonb, trade) else trade end,
          edited_at = greatest(edited_at, ${at}),
          updated_at = now()
        where user_id = ${userId} and fill_key = ${entry.key}
        returning fill_key
      `;
      if (updated.length) continue;
      const added = await sql`
        insert into trade_journal (user_id, fill_key, tags, note, trade, edited_at)
        select ${userId}, ${entry.key}, ${tags}::jsonb, ${entry.note}, ${trade}::jsonb, ${at}::double precision
        where (select count(*) from trade_journal where user_id = ${userId}) < ${MAX_ENTRIES}
        on conflict (user_id, fill_key) do nothing
        returning fill_key
      `;
      if (!added.length) full = true;
    }
    return { full };
  });
