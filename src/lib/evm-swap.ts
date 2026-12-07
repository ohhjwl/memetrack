import { CHAINS, type ChainId } from "@/lib/chains";
import {
  MAX_UINT256,
  buildUrl,
  erc20,
  feeEchoed,
  feePlan,
  isAddress,
  KYBER_CLIENT_ID,
  quoteView,
  readUint,
  routesUrl,
  toHex,
  type BuildBody,
  type EvmQuoteView,
  type FeePlan,
  type RouteSummary,
  type RoutesBody,
} from "@/lib/evm-swap-core";
import { evmSwapValue, isKyberRouter } from "@/lib/security-core";
import { SWAP_FEE_BPS } from "@/lib/swap-fee";
import { upstreamFetch } from "@/lib/upstream";

/**
 * Wallet swaps on Base and BNB Chain, in the browser. The user's own EVM wallet (MetaMask,
 * Rabby, Coinbase Wallet, Phantom…) signs every transaction; no keys are stored. Routes come
 * from the KyberSwap aggregator, which pays the platform fee to VITE_EVM_FEE_WALLET in the same
 * transaction. Without that wallet set (and with a fee above 0), EVM swaps stay off so a swap is
 * never sent without the fee.
 */

type Eip1193 = {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
  on?: (event: string, handler: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, handler: (...args: unknown[]) => void) => void;
  isMetaMask?: boolean;
  isPhantom?: boolean;
  isCoinbaseWallet?: boolean;
  isRabby?: boolean;
  providers?: Eip1193[];
};

const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
export const EVM_FEE_WALLET = (env.VITE_EVM_FEE_WALLET ?? "").trim();
export const EVM_FEE: FeePlan = feePlan(SWAP_FEE_BPS, EVM_FEE_WALLET);
/** EVM swaps run when the fee wallet is set, or when the fee is deliberately 0. */
export const EVM_SWAPS_ON = EVM_FEE != null || SWAP_FEE_BPS <= 0;

/** Public RPCs for reads before the wallet is on the right network. */
const PUBLIC_RPC: Record<"base" | "bsc", string> = {
  base: "https://mainnet.base.org",
  bsc: "https://bsc-dataseed.bnbchain.org",
};

const ADD_CHAIN: Record<"base" | "bsc", Record<string, unknown>> = {
  base: {
    chainId: toHex(8453),
    chainName: "Base",
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: [PUBLIC_RPC.base],
    blockExplorerUrls: ["https://basescan.org"],
  },
  bsc: {
    chainId: toHex(56),
    chainName: "BNB Smart Chain",
    nativeCurrency: { name: "BNB", symbol: "BNB", decimals: 18 },
    rpcUrls: [PUBLIC_RPC.bsc],
    blockExplorerUrls: ["https://bscscan.com"],
  },
};

/** The injected EVM wallet, preferring a real one over a shim. Null when none is installed. */
export function evmProvider(): Eip1193 | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { ethereum?: Eip1193; phantom?: { ethereum?: Eip1193 }; coinbaseWalletExtension?: Eip1193 };
  const main = w.ethereum;
  if (main?.providers?.length) {
    return main.providers.find((p) => p.isRabby) ?? main.providers.find((p) => p.isMetaMask) ?? main.providers[0];
  }
  return main ?? w.phantom?.ethereum ?? w.coinbaseWalletExtension ?? null;
}

export function evmWalletName(): string {
  const p = evmProvider();
  if (!p) return "EVM wallet";
  if (p.isRabby) return "Rabby";
  if (p.isPhantom) return "Phantom";
  if (p.isCoinbaseWallet) return "Coinbase Wallet";
  if (p.isMetaMask) return "MetaMask";
  return "EVM wallet";
}

const ACCOUNT_KEY = "mt-evm-account";

export function savedEvmAccount(): string {
  try {
    const value = localStorage.getItem(ACCOUNT_KEY) ?? "";
    return isAddress(value) ? value : "";
  } catch {
    return "";
  }
}

export async function connectEvm(): Promise<string> {
  const provider = evmProvider();
  if (!provider) throw new Error("No EVM wallet found. Install MetaMask, Rabby, Coinbase Wallet or Phantom.");
  const accounts = (await provider.request({ method: "eth_requestAccounts" })) as string[];
  const account = accounts?.[0] ?? "";
  if (!isAddress(account)) throw new Error("The wallet returned no account");
  try {
    localStorage.setItem(ACCOUNT_KEY, account);
  } catch {
    /* storage blocked */
  }
  return account;
}

export function forgetEvm() {
  try {
    localStorage.removeItem(ACCOUNT_KEY);
  } catch {
    /* storage blocked */
  }
}

/** Accounts the wallet already lets this site see, without a prompt. */
export async function evmAccountsQuiet(): Promise<string[]> {
  const provider = evmProvider();
  if (!provider) return [];
  try {
    const accounts = (await provider.request({ method: "eth_accounts" })) as string[];
    return (accounts ?? []).filter(isAddress);
  } catch {
    return [];
  }
}

async function walletChainId(provider: Eip1193): Promise<number> {
  try {
    return Number(BigInt((await provider.request({ method: "eth_chainId" })) as string));
  } catch {
    return 0;
  }
}

/** Puts the wallet on Base or BNB Chain, adding the network if the wallet doesn't know it. */
export async function ensureChain(chain: "base" | "bsc") {
  const provider = evmProvider();
  if (!provider) throw new Error("No EVM wallet found");
  const want = CHAINS[chain].evmId as number;
  if ((await walletChainId(provider)) === want) return;
  try {
    await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: toHex(want) }] });
  } catch (error) {
    const code = (error as { code?: number })?.code;
    const nested = (error as { data?: { originalError?: { code?: number } } })?.data?.originalError?.code;
    if (code !== 4902 && nested !== 4902) throw error;
    await provider.request({ method: "wallet_addEthereumChain", params: [ADD_CHAIN[chain]] });
  }
  if ((await walletChainId(provider)) !== want) throw new Error(`Switch your wallet to ${CHAINS[chain].label} and try again`);
}

let rpcId = 0;

/** A read on the chain: the wallet when it is on that network, else the public RPC. */
async function rpc(chain: "base" | "bsc", method: string, params: unknown[]): Promise<unknown> {
  const provider = evmProvider();
  if (provider && (await walletChainId(provider)) === CHAINS[chain].evmId) {
    return provider.request({ method, params });
  }
  const res = await fetch(PUBLIC_RPC[chain], {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
  });
  if (!res.ok) throw new Error(`RPC ${res.status}`);
  const body = (await res.json()) as { result?: unknown; error?: { message?: string } };
  if (body.error) throw new Error(body.error.message || "RPC error");
  return body.result;
}

export async function nativeBalance(chain: "base" | "bsc", owner: string): Promise<bigint> {
  return readUint(await rpc(chain, "eth_getBalance", [owner, "latest"]));
}

export async function tokenBalance(chain: "base" | "bsc", token: string, owner: string): Promise<bigint> {
  return readUint(await rpc(chain, "eth_call", [{ to: token, data: erc20.balanceOf(owner) }, "latest"]));
}

const decimalsCache = new Map<string, number>();

export async function tokenDecimals(chain: "base" | "bsc", token: string): Promise<number> {
  const key = `${chain}:${token.toLowerCase()}`;
  const hit = decimalsCache.get(key);
  if (hit != null) return hit;
  const value = Number(readUint(await rpc(chain, "eth_call", [{ to: token, data: erc20.decimals() }, "latest"])));
  const decimals = Number.isFinite(value) && value > 0 && value <= 36 ? value : 18;
  decimalsCache.set(key, decimals);
  return decimals;
}

async function kyberJson<T extends { code?: number; message?: string }>(url: string, init?: RequestInit): Promise<T> {
  const res = await upstreamFetch(url, {
    ...init,
    headers: { accept: "application/json", "x-client-id": KYBER_CLIENT_ID, ...(init?.body ? { "content-type": "application/json" } : {}) },
    timeoutMs: 10_000,
  });
  const body = (await res.json().catch(() => ({}))) as T;
  if (!res.ok || (body.code != null && body.code !== 0)) {
    throw new Error(`${body.code ?? res.status} ${body.message ?? "KyberSwap error"}`);
  }
  return body;
}

export type EvmQuote = { ok: true; summary: RouteSummary; router: string; view: EvmQuoteView; feeOn: boolean } | { ok: false; error: unknown };

/** A route for `amountIn` raw units (wei for buys, token units for sells). */
export async function quoteEvm(input: {
  chain: "base" | "bsc";
  side: "buy" | "sell";
  token: string;
  amountIn: bigint;
  outDecimals: number;
  slippageBps: number;
  origin?: string;
  signal?: AbortSignal;
}): Promise<EvmQuote> {
  try {
    const kyber = CHAINS[input.chain].kyber as string;
    const body = await kyberJson<RoutesBody>(routesUrl({ kyberChain: kyber, side: input.side, token: input.token, amountIn: input.amountIn, fee: EVM_FEE, origin: input.origin }), {
      signal: input.signal,
    });
    const summary = body.data?.routeSummary;
    const router = body.data?.routerAddress;
    if (!summary || !isAddress(router)) throw new Error("4008 route not found");
    // Only KyberSwap's own router is ever approved or called, whatever the API answers.
    if (!isKyberRouter(router)) throw new Error("KyberSwap answered with an unknown router, so the swap was stopped.");
    return { ok: true, summary, router, view: quoteView(summary, input.outDecimals, input.slippageBps), feeOn: feeEchoed(summary, EVM_FEE) };
  } catch (error) {
    return { ok: false, error };
  }
}

export type EvmStage = "approve" | "sign" | "confirm";

async function waitReceipt(chain: "base" | "bsc", hash: string, timeoutMs = 120_000): Promise<{ ok: boolean }> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const receipt = (await rpc(chain, "eth_getTransactionReceipt", [hash]).catch(() => null)) as { status?: string } | null;
    if (receipt && receipt.status) return { ok: receipt.status === "0x1" };
    await new Promise((resolve) => setTimeout(resolve, chain === "base" ? 1500 : 2500));
  }
  throw new Error("Not confirmed yet. Check the explorer before trying again.");
}

/**
 * Sends the swap: approves the router for a sell if needed, builds the route, asks the wallet to
 * sign and waits for the receipt. Refuses a route that dropped the platform fee.
 */
export async function sendEvmSwap(input: {
  chain: "base" | "bsc";
  side: "buy" | "sell";
  token: string;
  account: string;
  quote: Extract<EvmQuote, { ok: true }>;
  slippageBps: number;
  onStage?: (stage: EvmStage, hash?: string) => void;
}): Promise<{ hash: string }> {
  const provider = evmProvider();
  if (!provider) throw new Error("No EVM wallet found");
  if (EVM_FEE && !input.quote.feeOn) throw new Error("The route came back without the platform fee, so it was not sent. Try again.");
  if (!isKyberRouter(input.quote.router)) throw new Error("KyberSwap answered with an unknown router, so the swap was stopped.");
  await ensureChain(input.chain);
  const kyber = CHAINS[input.chain].kyber as string;

  if (input.side === "sell") {
    const allowance = readUint(await rpc(input.chain, "eth_call", [{ to: input.token, data: erc20.allowance(input.account, input.quote.router) }, "latest"]));
    if (allowance < input.quote.view.amountIn) {
      input.onStage?.("approve");
      const approveHash = (await provider.request({
        method: "eth_sendTransaction",
        params: [{ from: input.account, to: input.token, data: erc20.approve(input.quote.router, MAX_UINT256) }],
      })) as string;
      const approved = await waitReceipt(input.chain, approveHash);
      if (!approved.ok) throw new Error("Approval failed on chain");
    }
  }

  const built = await kyberJson<BuildBody>(buildUrl(kyber), {
    method: "POST",
    body: JSON.stringify({
      routeSummary: input.quote.summary,
      sender: input.account,
      recipient: input.account,
      slippageTolerance: Math.min(2000, Math.max(1, Math.round(input.slippageBps))),
      deadline: Math.floor(Date.now() / 1000) + 20 * 60,
      source: KYBER_CLIENT_ID,
    }),
  });
  const data = built.data;
  if (!data?.data || !isAddress(data.routerAddress)) throw new Error("KyberSwap could not build the swap");
  // The built swap must go to the same KyberSwap router the quote named (the one a sell approved),
  // and never send more ETH / BNB than the quote.
  if (!isKyberRouter(data.routerAddress) || data.routerAddress.toLowerCase() !== input.quote.router.toLowerCase())
    throw new Error("KyberSwap built the swap for an unknown router, so it was not sent.");
  const value = evmSwapValue(input.side, input.quote.view.amountIn, data.transactionValue);
  if (value == null) throw new Error("KyberSwap asked to send a different amount than quoted, so the swap was not sent.");

  input.onStage?.("sign");
  const hash = (await provider.request({
    method: "eth_sendTransaction",
    params: [{ from: input.account, to: data.routerAddress, data: data.data, value: toHex(value) }],
  })) as string;
  input.onStage?.("confirm", hash);
  const receipt = await waitReceipt(input.chain, hash);
  if (!receipt.ok) throw new Error("execution reverted: failed on chain");
  return { hash };
}

export function isEvmSwapChain(chain: string): chain is "base" | "bsc" {
  return (chain as ChainId) === "base" || (chain as ChainId) === "bsc";
}
