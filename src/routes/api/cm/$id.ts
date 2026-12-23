import { createFileRoute } from "@tanstack/react-router";
import { isLaunchId, metadataJson } from "@/lib/coin-maker-core";

/** A real launch's metadata: the link written into the coin on chain. Short path, because every byte counts in that transaction. */
export const Route = createFileRoute("/api/cm/$id")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const id = String(params.id ?? "");
        const headers = { "access-control-allow-origin": "*", "x-content-type-options": "nosniff" };
        if (!isLaunchId(id)) return Response.json({ error: "Not found" }, { status: 404, headers });
        const { getSql } = await import("@/lib/db");
        const { siteOrigin } = await import("@/lib/share.server");
        const sql = await getSql();
        const rows = await sql<{ id: string; name: string; symbol: string; description: string; website: string; xUrl: string; telegram: string }>`
          select id, name, symbol, description, website, x_url as "xUrl", telegram from coin_launches where id = ${id}
        `;
        if (!rows[0]) return Response.json({ error: "Not found" }, { status: 404, headers });
        return Response.json(metadataJson(rows[0], siteOrigin()), { headers: { ...headers, "cache-control": "public, max-age=86400" } });
      },
    },
  },
});
