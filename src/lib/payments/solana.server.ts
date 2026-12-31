import { randomBytes, randomUUID } from "node:crypto";
import { env } from "@/lib/env.server";
import { getSql } from "@/lib/db";
import type { PlanId, TermId } from "@/lib/pricing";
import { grantPaidPlan, planPrice } from "./grant.server";
import { USDC_MINT, type CryptoCurrency } from "./shared";
import { upstreamFetch } from "@/lib/upstream";
import { TX_READ, isFinalRpcError, mayMissOlder, type RpcBody } from "@/lib/solana-rpc-core";

/**
 * SOL / USDC plan payments, verified on-chain by the server. Each checkout gets
 * a random "reference" public key that the payer's transfer must include
 * (Solana Pay style), so a transaction can only ever pay for one checkout and
 * nobody can claim someone else's transfer.
 *
 * Env (all public, none are secrets):
 *   PAYMENTS_SOL_WALLET  wallet that receives plan payments (falls back to the swap fee wallet;
 *                        with neither set, SOL/USDC checkout is turned off)
 *   SOLANA_RPC_URL       optional paid RPC (Helius, Triton…); public RPCs are the fallback
 */

const CHECKOUT_MINUTES = 20;
const SOL = "So11111111111111111111111111111111111111112";

export function treasury() {
  return env("PAYMENTS_SOL_WALLET") || env("VITE_JUPITER_FEE_WALLET") || env("VITE_JUPITER_FEE_ACCOUNT") || "";
}

/** Fast, but only keeps about a day of history (see mayMissOlder). */
const RECENT_ONLY = "https://solana-rpc.publicnode.com";

/** Has the whole chain, but refuses bursts: 3 calls a second went through without a refusal (2026-12-31). */
const FULL_HISTORY = "https://api.mainnet-beta.solana.com";
const FULL_HISTORY_RATE = { perSecond: 3, burst: 5 };

function rpcs() {
  const own = env("SOLANA_RPC_URL");
  return [own, RECENT_ONLY, FULL_HISTORY].filter(Boolean) as string[];
}

/** Public RPCs are paced and time out after 8 s (12 s for full history, which often takes 4 to 6); a paid SOLANA_RPC_URL is not paced. */
const RPC_TIMEOUT_MS = 8_000;

/**
 * Asks each RPC in turn. An answer that may be missing older history is not taken from publicnode:
 * the next server decides, and if that one fails this throws rather than pass off a day of history
 * as all of it. `recent` skips that for frequent checks that only care about the last few minutes.
 */
export async function rpc<T>(method: string, params: unknown[], opts: { recent?: boolean } = {}): Promise<T> {
  let last = "Solana RPC did not answer";
  const own = env("SOLANA_RPC_URL");
  const urls = rpcs();
  let again = false;
  for (const url of urls) {
    try {
      const res = await upstreamFetch(url, {
        source: "solana-rpc",
        pace: url !== own,
        rate: url === FULL_HISTORY ? FULL_HISTORY_RATE : undefined,
        timeoutMs: url === FULL_HISTORY ? 12_000 : RPC_TIMEOUT_MS,
        maxWaitMs: url === FULL_HISTORY ? 4_000 : 2_000,
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
      const body = (await res.json()) as { result?: T; error?: { code?: number; message?: string } };
      if (res.ok && !body.error) {
        if (url !== RECENT_ONLY || opts.recent || !mayMissOlder(method, params, body.result)) return body.result as T;
        last = "Solana's full history is busy, try again in a moment";
        continue;
      }
      last = body.error?.message || `RPC ${res.status}`;
      // "Failed to query long-term storage; please try again": it means it, once is enough.
      if (body.error?.code === -32019 && !again) {
        again = true;
        urls.push(url);
      }
    } catch {
      /* try the next RPC */
    }
  }
  throw new Error(last);
}

/**
 * One call for the browser's backup route (/api/solana). The browser has already failed on
 * publicnode, so that one goes last here. Errors about the request itself come back as they are.
 */
export async function relayRpc(method: string, params: unknown[]): Promise<RpcBody | null> {
  const own = env("SOLANA_RPC_URL");
  for (const url of [own, FULL_HISTORY, RECENT_ONLY]) {
    if (!url) continue;
    try {
      const res = await upstreamFetch(url, {
        source: "solana-rpc",
        pace: url !== own,
        rate: url === FULL_HISTORY ? FULL_HISTORY_RATE : undefined,
        timeoutMs: 6_000,
        maxWaitMs: 2_000,
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
      const { result, error } = (await res.json()) as RpcBody;
      if (error ? isFinalRpcError(error) : res.ok) return error ? { error } : { result };
    } catch {
      /* try the next RPC */
    }
  }
  return null;
}

export async function solPriceUsd(): Promise<number> {
  const tries: (() => Promise<number>)[] = [
    async () => {
      const res = await upstreamFetch(`https://lite-api.jup.ag/price/v3?ids=${SOL}`, { timeoutMs: 5000 });
      const body = (await res.json()) as Record<string, { usdPrice?: number }>;
      return Number(body[SOL]?.usdPrice);
    },
    async () => {
      const res = await upstreamFetch("https://api.exchange.coinbase.com/products/SOL-USD/ticker", { timeoutMs: 5000 });
      const body = (await res.json()) as { price?: string };
      return Number(body.price);
    },
  ];
  for (const attempt of tries) {
    try {
      const price = await attempt();
      if (Number.isFinite(price) && price > 1) return price;
    } catch {
      /* next source */
    }
  }
  throw new Error("Could not price SOL right now. Try USDC or a card.");
}

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58(bytes: Uint8Array) {
  let n = BigInt(`0x${Buffer.from(bytes).toString("hex") || "0"}`);
  let out = "";
  while (n > 0n) {
    out = B58[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    out = `1${out}`;
  }
  return out;
}

export type CryptoCheckout = {
  id: string;
  currency: CryptoCurrency;
  amountRaw: string;
  amountUi: string;
  amountUsd: number;
  recipient: string;
  reference: string;
  expiresAt: string;
  plan: PlanId;
  term: TermId;
};

export async function openCryptoCheckout(userId: string, plan: PlanId, term: TermId, currency: CryptoCurrency): Promise<CryptoCheckout> {
  const { usd } = planPrice(plan, term);
  let raw: bigint;
  let ui: string;
  if (currency === "usdc") {
    raw = BigInt(Math.round(usd * 1e6));
    ui = (Number(raw) / 1e6).toFixed(2);
  } else {
    const price = await solPriceUsd();
    raw = BigInt(Math.ceil((usd / price) * 1e9));
    ui = (Number(raw) / 1e9).toFixed(6).replace(/0+$/, "");
  }
  // A random 32-byte value is a valid reference key; it never needs a private key.
  const reference = base58(randomBytes(32));
  const id = randomUUID();
  const expires = new Date(Date.now() + CHECKOUT_MINUTES * 60_000);
  const recipient = treasury();
  if (!recipient) throw new Error("SOL and USDC payments are not set up yet.");
  const sql = await getSql();
  await sql`
    insert into crypto_checkouts (id, user_id, plan, term, currency, amount_raw, amount_usd, recipient, reference, expires_at)
    values (${id}, ${userId}, ${plan}, ${term}, ${currency}, ${raw.toString()}, ${usd}, ${recipient}, ${reference}, ${expires.toISOString()})
  `;
  return { id, currency, amountRaw: raw.toString(), amountUi: ui, amountUsd: usd, recipient, reference, expiresAt: expires.toISOString(), plan, term };
}

type ParsedTx = {
  blockTime?: number | null;
  meta?: {
    err?: unknown;
    preBalances?: number[];
    postBalances?: number[];
    preTokenBalances?: { mint?: string; owner?: string; uiTokenAmount?: { amount?: string } }[];
    postTokenBalances?: { mint?: string; owner?: string; uiTokenAmount?: { amount?: string } }[];
  } | null;
  transaction?: { message?: { accountKeys?: ({ pubkey?: string } | string)[] } };
};

function keysOf(tx: ParsedTx) {
  return (tx.transaction?.message?.accountKeys ?? []).map((key) => (typeof key === "string" ? key : String(key.pubkey ?? "")));
}

function tokenAmount(rows: NonNullable<ParsedTx["meta"]>["postTokenBalances"], owner: string) {
  let total = 0n;
  for (const row of rows ?? []) if (row.mint === USDC_MINT && row.owner === owner) total += BigInt(row.uiTokenAmount?.amount ?? "0");
  return total;
}

/** Pure check of one fetched transaction against a checkout. Exported for tests. */
export function paysCheckout(tx: ParsedTx, c: { currency: string; amount_raw: string; recipient: string; reference: string; created_at?: unknown }) {
  if (!tx.meta || tx.meta.err) return "The transaction failed on-chain.";
  const keys = keysOf(tx);
  if (!keys.includes(c.reference)) return "That transaction is not for this checkout.";
  const want = BigInt(c.amount_raw);
  if (c.currency === "sol") {
    const i = keys.indexOf(c.recipient);
    if (i < 0) return "That transaction did not pay MemeTrack.";
    const got = BigInt((tx.meta.postBalances?.[i] ?? 0) - (tx.meta.preBalances?.[i] ?? 0));
    if (got < want) return "That transaction paid less than the checkout amount.";
  } else {
    const got = tokenAmount(tx.meta.postTokenBalances, c.recipient) - tokenAmount(tx.meta.preTokenBalances, c.recipient);
    if (got < want) return "That transaction paid less than the checkout amount.";
  }
  return null;
}

type Row = {
  id: string; user_id: string; plan: PlanId; term: TermId; currency: string; amount_raw: string; amount_usd: string | number;
  recipient: string; reference: string; status: string; signature: string; expires_at: unknown; created_at: unknown;
};

/**
 * Looks for the payment by its reference key (or the signature the wallet
 * returned) and grants the plan once it is confirmed. A transfer that lands a
 * little after the 20 minute window still counts: the price was locked when
 * the checkout opened, and the reference proves which checkout it pays.
 */
export async function checkCryptoCheckout(userId: string, id: string, signature?: string) {
  const sql = await getSql();
  const rows = await sql<Row>`select * from crypto_checkouts where id = ${id} and user_id = ${userId}`;
  const c = rows[0];
  if (!c) return { status: "missing" as const, message: "Checkout not found." };
  if (c.status === "paid") return { status: "paid" as const, signature: c.signature };
  let sigs: string[] = [];
  if (signature && /^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(signature)) sigs.push(signature);
  // Something could not be read, so "no payment" isn't certain and the checkout must stay open.
  let unread = false;
  try {
    const query = [c.reference, { limit: 10, commitment: "confirmed" }];
    type Found = { signature: string; err?: unknown }[];
    // A payment made just now is on the fast server; an older one only on a server with full history.
    const recent = await rpc<Found>("getSignaturesForAddress", query, { recent: true }).catch(() => [] as Found);
    const found = recent.some((row) => !row.err) ? recent : await rpc<Found>("getSignaturesForAddress", query);
    sigs = [...new Set([...sigs, ...found.filter((row) => !row.err).map((row) => row.signature)])];
  } catch {
    unread = true; // fall back to the signature we were handed
  }
  let problem = "";
  for (const sig of sigs) {
    let tx: ParsedTx | null = null;
    try {
      tx = await rpc<ParsedTx | null>("getTransaction", [sig, TX_READ]);
    } catch {
      unread = true;
      continue;
    }
    if (!tx) continue;
    const bad = paysCheckout(tx, c);
    if (bad) {
      problem = bad;
      continue;
    }
    const claimed = await sql<{ id: string }>`
      update crypto_checkouts set status = 'paid', signature = ${sig} where id = ${c.id} and status <> 'paid' returning id
    `;
    if (claimed.length === 0) return { status: "paid" as const, signature: sig };
    const ui = c.currency === "usdc" ? Number(c.amount_raw) / 1e6 : Number(c.amount_raw) / 1e9;
    const result = await grantPaidPlan({
      ref: `sol:${sig}`, userId, provider: c.currency === "usdc" ? "usdc" : "sol", plan: c.plan, term: c.term,
      amountUsd: Number(c.amount_usd), amountNative: String(ui), currency: c.currency,
    });
    return { status: "paid" as const, signature: sig, until: result.until };
  }
  const expired = new Date(String(c.expires_at)).getTime() < Date.now() - 24 * 3_600_000;
  if (expired && !unread) {
    await sql`update crypto_checkouts set status = 'expired' where id = ${c.id} and status = 'open'`;
    return { status: "expired" as const, message: "This checkout expired. Start a new one." };
  }
  return { status: "waiting" as const, message: problem || "No confirmed payment yet." };
}
