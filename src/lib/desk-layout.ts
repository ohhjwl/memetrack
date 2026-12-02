import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import { sanitizeStoredLayout, type DeskLayout } from "@/lib/desk-layout-core";

/** The signed-in user's saved desk layout, or null if they never changed it. */
export const getDeskLayout = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<{ layout: DeskLayout | null }> => {
    const sql = await getSql();
    const rows = await sql<{ layout: unknown }>`select layout from desk_layouts where user_id = ${context.userId}`;
    return { layout: sanitizeStoredLayout(rows[0]?.layout) };
  });

/** Save the desk layout (last write wins; it's one person's own screen). */
export const saveDeskLayout = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { layout?: unknown }) => {
    const layout = sanitizeStoredLayout(input?.layout);
    if (!layout) throw new Error("That layout is not valid.");
    return { layout };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await sql`
      insert into desk_layouts (user_id, layout) values (${context.userId}, ${JSON.stringify(data.layout)}::jsonb)
      on conflict (user_id) do update set layout = excluded.layout, updated_at = now()
    `;
    return { ok: true as const };
  });

/** Forget the saved layout (Reset). */
export const clearDeskLayout = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await sql`delete from desk_layouts where user_id = ${context.userId}`;
    return { ok: true as const };
  });
