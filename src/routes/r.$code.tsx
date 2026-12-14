import { useEffect } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { PENDING_REF_KEY, lookupInvite, trackInviteVisit } from "@/lib/referrals";
import { cleanRefCode } from "@/lib/referrals-core";

/**
 * Invite link: memetrack.lol/r/<code>. Keeps the code for the new account, then opens sign-up.
 * Link previews (X, Telegram, iMessage) get a personal invite card from the head tags below.
 */
export const Route = createFileRoute("/r/$code")({
  loader: async ({ params }) => {
    const code = cleanRefCode(params.code);
    let name = "";
    try {
      name = code ? (await lookupInvite({ data: code })).name : "";
    } catch {
      name = "";
    }
    return { code, name, origin: typeof window === "undefined" ? siteOrigin() : window.location.origin };
  },
  head: ({ loaderData }) => {
    const origin = loaderData?.origin ?? "https://www.memetrack.lol";
    const raw = loaderData?.name ?? "";
    const name = raw === "a MemeTrack trader" ? "A MemeTrack trader" : raw;
    const code = loaderData?.code ?? "";
    const title = name ? `${name} invited you to MemeTrack` : "You're invited to MemeTrack";
    const description = "Live memecoin charts, a rug check on every coin, and a free $10,000 paper trading book. Practise first, then trade from your own wallet.";
    const image = `${origin}/api/share-image/invite/${encodeURIComponent(code || "x")}.png`;
    return {
      meta: [
        { title },
        { name: "share-card", content: "own" },
        { name: "description", content: description },
        { name: "robots", content: "noindex" },
        { property: "og:type", content: "website" },
        { property: "og:site_name", content: "MemeTrack" },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:url", content: `${origin}/r/${code}` },
        { property: "og:image", content: image },
        { property: "og:image:width", content: "1200" },
        { property: "og:image:height", content: "630" },
        { property: "og:image:alt", content: title },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:title", content: title },
        { name: "twitter:description", content: description },
        { name: "twitter:image", content: image },
      ],
    };
  },
  component: InviteLink,
});

/** Server-side origin for absolute preview URLs (crawlers need full links). */
function siteOrigin() {
  const env = typeof process !== "undefined" ? process.env : {};
  const url = (env.BETTER_AUTH_URL ?? "").trim().replace(/\/+$/, "");
  return /^https?:\/\//.test(url) ? url : "https://www.memetrack.lol";
}

function InviteLink() {
  const { code } = Route.useParams();
  const navigate = useNavigate();
  const track = useServerFn(trackInviteVisit);
  useEffect(() => {
    const clean = cleanRefCode(code);
    if (clean) {
      // Counted for the inviter's funnel (one per visitor a day). Never blocks the redirect.
      void track({ data: clean }).catch(() => undefined);
      try {
        localStorage.setItem(PENDING_REF_KEY, clean);
      } catch {
        // Private mode: the ?ref on the sign-up page still carries it this visit.
      }
    }
    void navigate({ to: "/login", search: clean ? { ref: clean } : {}, replace: true });
  }, [code, navigate, track]);
  return <div className="grid h-dvh place-items-center bg-bg text-sm text-muted">Opening your invite…</div>;
}
