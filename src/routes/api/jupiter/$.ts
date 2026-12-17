import { createFileRoute } from "@tanstack/react-router";

/**
 * Relay to Jupiter's keyed API. Only runs when JUPITER_API_KEY is set in Vercel (a free key from
 * portal.jup.ag); otherwise it answers 404 and the browser goes to Jupiter's keyless hosts.
 * Only the three calls the ticket makes are passed through, so this is not an open proxy, and only
 * for requests from MemeTrack's own pages (rate limited per caller in src/start.ts).
 * The key never reaches the browser. Swaps are still built for, and signed by, the user's wallet.
 */
const ALLOWED = new Set(["/swap/v1/quote", "/swap/v1/swap", "/price/v3"]);
const UPSTREAM = "https://api.jup.ag";

async function relay(request: Request): Promise<Response> {
  const { env } = await import("@/lib/env.server");
  const key = env("JUPITER_API_KEY");
  if (!key) return new Response("Jupiter relay is off", { status: 404 });
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/jupiter/, "");
  if (!ALLOWED.has(path)) return new Response("Not allowed", { status: 404 });
  // MemeTrack's own pages only: other sites can't spend our Jupiter key from their visitors'
  // browsers. (Scripts without a browser are held back by the rate limit in src/start.ts.)
  const { isSameOriginBrowserRequest } = await import("@/lib/security-core");
  if (!isSameOriginBrowserRequest(request.headers, url.host)) return new Response("Not allowed", { status: 403 });
  const headers: Record<string, string> = { "x-api-key": key, accept: "application/json" };
  let body: string | undefined;
  if (request.method === "POST") {
    body = await request.text();
    if (body.length > 64_000) return new Response("Too large", { status: 413 });
    headers["content-type"] = "application/json";
  }
  try {
    const res = await fetch(`${UPSTREAM}${path}${url.search}`, {
      method: request.method,
      headers,
      body,
      signal: AbortSignal.timeout(10_000),
    });
    // A refused key would look like "relay off" to the browser and fall back to keyless hosts.
    if (res.status === 401 || res.status === 403)
      console.error("[jupiter relay] Jupiter refused JUPITER_API_KEY", res.status);
    return new Response(await res.text(), {
      status: res.status,
      headers: {
        "content-type": res.headers.get("content-type") ?? "application/json",
        "cache-control": "no-store",
      },
    });
  } catch {
    return Response.json({ error: "Jupiter did not answer" }, { status: 502 });
  }
}

export const Route = createFileRoute("/api/jupiter/$")({
  server: {
    handlers: {
      GET: ({ request }) => relay(request),
      POST: ({ request }) => relay(request),
    },
  },
});
