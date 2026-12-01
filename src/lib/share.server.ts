import { getRequest } from "@tanstack/react-start/server";
import { SHARE_SITE } from "@/lib/share-card-core";

/** Site origin for absolute share links: BETTER_AUTH_URL, else the request, else memetrack.lol. */
export function siteOrigin() {
  const configured = (process.env.BETTER_AUTH_URL ?? "").trim().replace(/\/+$/, "");
  if (/^https?:\/\//.test(configured)) return configured;
  try {
    const request = getRequest();
    if (request) {
      const url = new URL(request.url);
      const host = request.headers.get("x-forwarded-host") ?? url.host;
      const proto = request.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "");
      return `${proto}://${host}`;
    }
  } catch {
    /* no request context */
  }
  return SHARE_SITE;
}
