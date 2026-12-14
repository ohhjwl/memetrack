import { createFileRoute } from "@tanstack/react-router";
import { cleanRefCode } from "@/lib/referrals-core";

/** PNG for an invite link preview: "<name> invited you". Unknown or banned codes get a general invite. */
export const Route = createFileRoute("/api/share-image/invite/$code")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const code = cleanRefCode(String(params.code ?? "").replace(/\.png$/, ""));
        const { renderInviteImage } = await import("@/lib/share-image.server");
        let name = "";
        try {
          if (code) {
            const { inviterName } = await import("@/lib/referrals.server");
            name = await inviterName(code);
          }
        } catch {
          name = "";
        }
        const png = await renderInviteImage(name === "a MemeTrack trader" ? "" : name);
        return new Response(png as BodyInit, {
          headers: {
            "content-type": "image/png",
            "cache-control": "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400",
          },
        });
      },
    },
  },
});
