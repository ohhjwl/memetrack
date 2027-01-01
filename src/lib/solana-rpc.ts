import { alreadyProcessed, isFinalRpcError, rpcErrorText, signatureOf, type RpcBody } from "@/lib/solana-rpc-core";

/**
 * How the browser reaches Solana: a public server first, then this site's own relay
 * (/api/solana), which asks other servers. The relay is needed because the other free public
 * server (api.mainnet-beta.solana.com) refuses requests that come from a web page.
 */
const DIRECT = "https://solana-rpc.publicnode.com";
const RELAY = "/api/solana";
const TIMEOUT_MS = 8_000;
/** The relay may try more than one server, so it gets longer. */
const RELAY_TIMEOUT_MS = 20_000;
/** After the direct server fails, start with the relay for this long. */
const REST_MS = 30_000;

let restUntil = 0;

async function ask(url: string, method: string, params: unknown[]): Promise<RpcBody & { status: number }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), url === RELAY ? RELAY_TIMEOUT_MS : TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: ctrl.signal,
    });
    return { ...((await res.json()) as RpcBody), status: res.status };
  } finally {
    clearTimeout(timer);
  }
}

async function call(method: string, params: unknown[]): Promise<RpcBody> {
  let reason = "Solana RPC did not answer";
  for (const url of Date.now() < restUntil ? [RELAY, DIRECT] : [DIRECT, RELAY]) {
    try {
      const body = await ask(url, method, params);
      if (body.status < 300 && !body.error) {
        if (url === DIRECT) restUntil = 0;
        return body;
      }
      if (isFinalRpcError(body.error)) return body;
      reason = body.error?.message || `RPC ${body.status}`;
    } catch {
      reason = "Solana RPC did not answer";
    }
    if (url === DIRECT) restUntil = Date.now() + REST_MS;
  }
  throw new Error(reason);
}

/** One JSON-RPC call. Answers the whole body (`{ result }`), throws when no server could. */
export async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  const body = await call(method, params);
  if (body.error) throw new Error(rpcErrorText(body.error));
  return body as T;
}

/**
 * Send signed bytes, checking with a simulation first so a doomed transaction costs nothing.
 * Trying a second server is safe: the same signed bytes can only ever land once.
 */
export async function sendSigned(bytes: Uint8Array): Promise<string> {
  let raw = "";
  for (const b of bytes) raw += String.fromCharCode(b);
  const body = await call("sendTransaction", [btoa(raw), { encoding: "base64", skipPreflight: false, preflightCommitment: "confirmed" }]);
  if (!body.error && typeof body.result === "string") return body.result;
  // The first server passed it on but its answer got lost: it's out there, so follow it.
  const signature = alreadyProcessed(body.error) ? signatureOf(bytes) : null;
  if (signature) return signature;
  throw new Error(body.error ? rpcErrorText(body.error) : "Solana RPC did not answer");
}

/**
 * Send signed bytes privately through Jito (/api/jito). A clear "no" throws, and nothing was sent.
 * With no answer it may be on its way, so the signature is handed back to be followed, like a send
 * that went through: trying again could buy twice.
 */
export async function sendPrivate(bytes: Uint8Array): Promise<string> {
  let raw = "";
  for (const b of bytes) raw += String.fromCharCode(b);
  const own = signatureOf(bytes);
  let res: Response;
  try {
    res = await fetch("/api/jito", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tx: btoa(raw) }) });
  } catch (err) {
    if (own) return own;
    throw err;
  }
  const body = (await res.json().catch(() => null)) as { signature?: string; error?: string } | null;
  if (res.ok && body?.signature) return body.signature;
  if (own && res.status >= 500 && res.status !== 502) return own;
  throw new Error(`Private send refused: ${body?.error ?? `error ${res.status}`}`);
}
