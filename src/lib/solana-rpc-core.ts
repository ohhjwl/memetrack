/**
 * Rules shared by the browser's Solana calls (solana-rpc.ts) and the site's own relay
 * (src/routes/api/solana.ts). Pure, tested in solana-rpc-core.test.ts.
 */

/**
 * How every transaction is read. Solana has had version 1 transactions since September 2026, and a
 * server refuses to hand one over unless the request says it accepts them. Swaps on pump.fun,
 * PumpSwap and Jupiter use both kinds, so asking for less than 1 loses trades.
 */
export const TX_READ = { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 1 } as const;

/**
 * publicnode keeps about one day of history and doesn't say when it left something out. A full page
 * of signatures is complete (it is the newest ones), but a short page or an unknown transaction may
 * only mean "older than a day", so a server with the whole chain has to be asked.
 */
export function mayMissOlder(method: string, params: unknown[], result: unknown): boolean {
  if (method === "getTransaction") return result == null;
  if (method !== "getSignaturesForAddress") return false;
  const limit = Number((params[1] as { limit?: number } | undefined)?.limit ?? 1000);
  return !Array.isArray(result) || result.length < limit;
}

/** The only calls MemeTrack's pages make, so the relay is not an open Solana proxy. */
export const RELAY_METHODS: ReadonlySet<string> = new Set([
  "getAccountInfo",
  "getBalance",
  "getBlockHeight",
  "getEpochInfo",
  "getLatestBlockhash",
  "getRecentPerformanceSamples",
  "getRecentPrioritizationFees",
  "getSignatureStatuses",
  "getTokenAccountsByOwner",
  "getTokenSupply",
  "getTransaction",
  "sendTransaction",
  "simulateTransaction",
]);

/** A signed transaction is at most 1,644 base64 characters; everything else is smaller. */
export const RELAY_MAX_BODY = 8_000;

export type RpcError = { code?: number; message?: string; data?: { err?: unknown; logs?: string[] | null } | null };
export type RpcBody = { result?: unknown; error?: RpcError };

/** One allowed call out of a request body, or null. Batches are refused. */
export function parseRelayCall(text: string): { method: string; params: unknown[] } | null {
  if (text.length > RELAY_MAX_BODY) return null;
  try {
    const body = JSON.parse(text) as { method?: unknown; params?: unknown } | null;
    if (!body || typeof body.method !== "string" || !RELAY_METHODS.has(body.method)) return null;
    const params = body.params ?? [];
    return Array.isArray(params) ? { method: body.method, params } : null;
  } catch {
    return null;
  }
}

/**
 * Errors about the request itself (failed simulation, bad signature, bad parameters): every
 * server says the same, so there is no point asking the next one. Anything else (rate limit,
 * "forbidden", a method switched off, a server that is behind) is that server's own trouble.
 */
export function isFinalRpcError(error: RpcError | undefined): boolean {
  return error?.code !== undefined && [-32002, -32003, -32600, -32602].includes(error.code);
}

/** Solana already has this exact signed transaction, so an earlier try got through. */
export function alreadyProcessed(error: RpcError | undefined): boolean {
  return error?.data?.err === "AlreadyProcessed" || /already been processed/i.test(error?.message ?? "");
}

/** The error in words, with what explainSwapError looks for (the program's code, then its logs). */
export function rpcErrorText(error: RpcError): string {
  const err = error.data?.err;
  const custom = (err as { InstructionError?: [number, { Custom?: number }] } | undefined)?.InstructionError?.[1]?.Custom;
  const message = error.message || "Solana RPC error";
  const parts = [message];
  if (typeof custom === "number") {
    if (!/custom program error/i.test(message)) parts.push(`custom program error: 0x${custom.toString(16)}`);
  } else if (typeof err === "string") parts.push(err === "BlockhashNotFound" ? "Blockhash not found" : err);
  const logs = error.data?.logs?.slice(-6).join("\n");
  if (logs) parts.push(logs);
  return parts.join("\n");
}

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

/** Raw bytes (an address, a signature) as Solana writes them. */
export function encodeBase58(raw: Uint8Array): string {
  let n = 0n;
  for (const b of raw) n = n * 256n + BigInt(b);
  let out = "";
  for (; n > 0n; n /= 58n) out = B58[Number(n % 58n)] + out;
  for (const b of raw) {
    if (b !== 0) break;
    out = `1${out}`;
  }
  return out;
}

/** The id of a signed transaction: its first signature, in base58. Null if it isn't signed. */
export function signatureOf(bytes: Uint8Array): string | null {
  if (bytes.length < 65 || bytes[0] < 1 || bytes[0] > 127) return null;
  const raw = bytes.slice(1, 65);
  return raw.every((b) => b === 0) ? null : encodeBase58(raw);
}
