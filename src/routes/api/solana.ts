import { createFileRoute } from "@tanstack/react-router";

/**
 * Backup way to Solana for the browser, used when the public server it asks first is down
 * (src/lib/solana-rpc.ts). Passes on a short list of calls, for MemeTrack's own pages only and
 * rate limited per caller (src/start.ts). Transactions arrive already signed by the user's
 * wallet, so nothing here can change one or move funds.
 */
async function relay(request: Request): Promise<Response> {
  const [{ isSameOriginBrowserRequest }, { parseRelayCall }] = await Promise.all([import("@/lib/security-core"), import("@/lib/solana-rpc-core")]);
  if (!isSameOriginBrowserRequest(request.headers, new URL(request.url).host)) return new Response("Not allowed", { status: 403 });
  const call = parseRelayCall(await request.text());
  if (!call) return new Response("Not allowed", { status: 400 });
  const { relayRpc } = await import("@/lib/payments/solana.server");
  const body = await relayRpc(call.method, call.params);
  return Response.json({ jsonrpc: "2.0", id: 1, ...(body ?? { error: { message: "Solana RPC did not answer" } }) }, { status: body ? 200 : 502, headers: { "cache-control": "no-store" } });
}

export const Route = createFileRoute("/api/solana")({
  server: { handlers: { POST: ({ request }) => relay(request) } },
});
