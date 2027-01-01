import { createFileRoute } from "@tanstack/react-router";

/**
 * Hands a swap the user's wallet already signed to Jito's block engine, and nowhere else. Jito's
 * endpoint isn't documented for calls from web pages, so it goes through here. Nothing can be
 * changed on the way: the signature covers the whole transaction.
 *
 * 502 means Jito said no and it wasn't sent. 504 means no answer: it may have been sent, so the
 * browser follows the signature instead of trying again.
 */
async function send(request: Request): Promise<Response> {
  const [{ isSameOriginBrowserRequest }, { cleanSignedTx, JITO_URL }] = await Promise.all([import("@/lib/security-core"), import("@/lib/jito-core")]);
  if (!isSameOriginBrowserRequest(request.headers, new URL(request.url).host)) return new Response("Not allowed", { status: 403 });
  const text = (await request.text()).slice(0, 4_000);
  let tx: string | null = null;
  try {
    tx = cleanSignedTx((JSON.parse(text) as { tx?: unknown }).tx);
  } catch {
    /* handled below */
  }
  if (!tx) return Response.json({ error: "That isn't a signed transaction" }, { status: 400 });
  const headers = { "cache-control": "no-store" };
  try {
    const res = await fetch(JITO_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "sendTransaction", params: [tx, { encoding: "base64" }] }),
      signal: AbortSignal.timeout(8_000),
    });
    const body = (await res.json().catch(() => null)) as { result?: unknown; error?: { message?: string } } | null;
    if (typeof body?.result === "string") return Response.json({ signature: body.result }, { headers });
    if (res.status >= 500 && !body?.error) return Response.json({ error: "Jito did not answer" }, { status: 504, headers });
    const error = res.status === 429 ? "Jito is busy" : (body?.error?.message ?? "Jito refused it").slice(0, 200);
    return Response.json({ error }, { status: 502, headers });
  } catch {
    return Response.json({ error: "Jito did not answer" }, { status: 504, headers });
  }
}

export const Route = createFileRoute("/api/jito")({
  server: { handlers: { POST: ({ request }) => send(request) } },
});
