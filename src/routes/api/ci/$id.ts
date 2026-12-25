import { createFileRoute } from "@tanstack/react-router";
import { isLaunchId, isPaperAddress } from "@/lib/coin-maker-core";
import { isSafeAvatar } from "@/lib/security-core";

/** Picture of a created coin (paper coin or real launch). Set once when the coin is made, so it caches for good. */
export const Route = createFileRoute("/api/ci/$id")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const id = String(params.id ?? "");
        const missing = new Response("Not found", { status: 404, headers: { "cache-control": "public, max-age=60" } });
        if (!isPaperAddress(id) && !isLaunchId(id)) return missing;
        const { getSql } = await import("@/lib/db");
        const sql = await getSql();
        const rows = isPaperAddress(id)
          ? await sql<{ image: string }>`select image from paper_coins where id = ${id} and removed_at is null`
          : await sql<{ image: string }>`select image from coin_launches where id = ${id}`;
        const image = rows[0]?.image;
        if (!isSafeAvatar(image, 1_000_000)) return missing;
        const [head, body] = image.split(",");
        return new Response(new Uint8Array(Buffer.from(body, "base64")), {
          headers: {
            "content-type": head.slice(5, head.indexOf(";")).replace("image/jpg", "image/jpeg"),
            "x-content-type-options": "nosniff",
            "content-security-policy": "default-src 'none'; sandbox",
            "access-control-allow-origin": "*",
            "cross-origin-resource-policy": "cross-origin",
            // Removed paper coins lose their picture within a day.
            "cache-control": isLaunchId(id) ? "public, max-age=31536000, immutable" : "public, max-age=86400",
          },
        });
      },
    },
  },
});
