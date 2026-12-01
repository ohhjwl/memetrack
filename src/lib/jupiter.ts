import { SWAP_FEE_BPS, SWAP_FEE_LABEL } from "./swap-fee";

const SOL = "So11111111111111111111111111111111111111112";
// Set by VITE_SWAP_FEE_BPS (see swap-fee.ts). 0 means no platform fee.
const FEE_BPS = SWAP_FEE_BPS;
let slippageBps = 150;
let priorityLamports = 0;

export function setSlippageBps(next: number) {
  slippageBps = Math.min(500, Math.max(10, Math.round(next) || 150));
}

export function setPriorityLamports(next: number) {
  priorityLamports = Math.min(2_000_000, Math.max(0, Math.round(next) || 0));
}
// The wallet that is paid the platform fee. Jupiter cannot pay a wallet directly: it pays a token
// account for one of the two coins in the swap. Every swap here has SOL on one side, so the fee is
// taken in wrapped SOL and lands in this wallet's wrapped SOL account (see feeAccountStatus).
// VITE_JUPITER_FEE_ACCOUNT is the old name for the same setting and still works.
// There is no built-in fallback address: with neither set, swaps carry no platform fee.
const FEE_WALLET =
  (import.meta.env.VITE_JUPITER_FEE_WALLET as string | undefined)?.trim() ||
  (import.meta.env.VITE_JUPITER_FEE_ACCOUNT as string | undefined)?.trim() ||
  "";
const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const ATA_PROGRAM = "ATokenGPvbdGVxr1b2hYdzhyTpY1vzt1vgzFZGU88o8L";
const SYSTEM_PROGRAM = "11111111111111111111111111111111";
// Jupiter hosts, tried in order. "/api/jupiter" is this site's own relay: when JUPITER_API_KEY is
// set in Vercel it forwards to api.jup.ag with the key (higher rate limits, and it keeps working if
// the keyless hosts are retired). Without the key it answers 404 and is skipped for the rest of
// the visit. lite-api.jup.ag is the keyless host this app was built on; api.jup.ag is the fallback.
const RELAY = "/api/jupiter";
const JUP_HOSTS = [
  (import.meta.env.VITE_JUPITER_API_BASE as string | undefined)?.trim().replace(/\/+$/, ""),
  RELAY,
  "https://lite-api.jup.ag",
  "https://api.jup.ag",
].filter((host, index, all): host is string => Boolean(host) && all.indexOf(host) === index);
let relayOff = typeof window === "undefined";
const RPCS = ["https://solana-rpc.publicnode.com", "https://api.mainnet-beta.solana.com"];
const RPC = RPCS[0];

export const PLATFORM_FEE_BPS = FEE_BPS;
export const PLATFORM_FEE_LABEL = SWAP_FEE_LABEL;
export const FEE_WALLET_ADDRESS = FEE_WALLET;
export const SOL_MINT = SOL;

export type WalletKind = "phantom" | "solflare" | "backpack";

type PublicKeyLike = { toString: () => string };

type InjectedWallet = {
  connect: (opts?: { onlyIfTrusted?: boolean }) => Promise<{ publicKey: PublicKeyLike }>;
  disconnect?: () => Promise<void>;
  signTransaction: (tx: unknown) => Promise<{ serialize: () => Uint8Array }>;
  signAndSendTransaction?: (tx: unknown) => Promise<{ signature: string }>;
  publicKey?: PublicKeyLike | null;
  isPhantom?: boolean;
};

type SolWindow = {
  solana?: InjectedWallet;
  phantom?: { solana?: InjectedWallet };
  solflare?: InjectedWallet;
  backpack?: InjectedWallet;
};

export type Holding = { ui: number; raw: string; decimals: number };

let current: InjectedWallet | null = null;

function solWindow(): SolWindow | null {
  if (typeof window === "undefined") return null;
  return window as unknown as SolWindow;
}

function providerOf(kind: WalletKind): InjectedWallet | null {
  const win = solWindow();
  if (!win) return null;
  if (kind === "phantom") return win.phantom?.solana ?? (win.solana?.isPhantom ? win.solana : null);
  if (kind === "solflare") return win.solflare ?? null;
  return win.backpack ?? null;
}

export function availableWallets(): { id: WalletKind; name: string }[] {
  const found: { id: WalletKind; name: string }[] = [];
  if (providerOf("phantom")) found.push({ id: "phantom", name: "Phantom" });
  if (providerOf("solflare")) found.push({ id: "solflare", name: "Solflare" });
  if (providerOf("backpack")) found.push({ id: "backpack", name: "Backpack" });
  if (found.length === 0 && solWindow()?.solana?.connect)
    found.push({ id: "phantom", name: "Browser wallet" });
  return found;
}

export async function connectWallet(kind: WalletKind): Promise<string> {
  const injected =
    kind === "phantom" && !providerOf("phantom") ? (solWindow()?.solana ?? null) : providerOf(kind);
  if (!injected?.connect) throw new Error("That wallet is not in this browser.");
  const connected = await injected.connect();
  current = injected;
  return connected.publicKey.toString();
}

export async function reconnectTrusted(): Promise<string | null> {
  for (const wallet of availableWallets()) {
    const injected =
      wallet.id === "phantom" && !providerOf("phantom")
        ? solWindow()?.solana
        : providerOf(wallet.id);
    if (!injected?.connect) continue;
    try {
      const connected = await injected.connect({ onlyIfTrusted: true });
      current = injected;
      return connected.publicKey.toString();
    } catch {
      /* not previously approved */
    }
  }
  return null;
}

export async function disconnectWallet(): Promise<void> {
  try {
    await current?.disconnect?.();
  } catch {
    /* wallet already closed */
  }
  current = null;
}

function signer(): InjectedWallet | null {
  if (current?.signTransaction) return current;
  const win = solWindow();
  const injected = win?.phantom?.solana ?? win?.solana ?? null;
  if (!injected?.connect || !injected.signTransaction) return null;
  return injected;
}

export async function solBalance(owner: string): Promise<number> {
  const data = await rpc<{ result?: { value?: number } }>("getBalance", [owner]);
  if (typeof data.result?.value !== "number") throw new Error("No SOL balance from the network");
  return data.result.value / 1e9;
}

export async function solPriceUsd(): Promise<number> {
  try {
    const res = await jupFetch(`/price/v3?ids=${SOL}`);
    if (res.ok) {
      const data = (await res.json()) as Record<string, { usdPrice?: number; price?: number }> & {
        data?: Record<string, { price?: string | number }>;
      };
      const direct = data[SOL]?.usdPrice ?? data[SOL]?.price;
      if (typeof direct === "number" && direct > 0) return direct;
      const nested = Number(data.data?.[SOL]?.price);
      if (nested > 0) return nested;
    }
  } catch {
    /* try the next feed */
  }
  try {
    const res = await fetch(`https://api.dexscreener.com/tokens/v1/solana/${SOL}`);
    if (res.ok) {
      const pairs = (await res.json()) as { priceUsd?: string }[];
      const px = Number(Array.isArray(pairs) ? pairs[0]?.priceUsd : 0);
      if (px > 0) return px;
    }
  } catch {
    /* try the next feed */
  }
  try {
    const res = await fetch("https://api.exchange.coinbase.com/products/SOL-USD/stats");
    if (res.ok) {
      const stats = (await res.json()) as { last?: string };
      const px = Number(stats.last);
      if (px > 0) return px;
    }
  } catch {
    /* no price */
  }
  return 0;
}

async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  let reason = "Solana RPC did not answer";
  for (const url of RPCS) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
      const data = (await res.json()) as T & { error?: { message?: string } };
      if (!res.ok || data.error) {
        reason = data.error?.message || `RPC ${res.status}`;
        continue;
      }
      return data;
    } catch {
      reason = "Solana RPC did not answer";
    }
  }
  throw new Error(reason);
}

export async function tokenHolding(owner: string, mint: string): Promise<Holding> {
  const data = await rpc<{
    result?: {
      value?: {
        account: {
          data: {
            parsed?: {
              info?: {
                tokenAmount?: { amount?: string; decimals?: number; uiAmount?: number | null };
              };
            };
          };
        };
      }[];
    };
  }>("getTokenAccountsByOwner", [owner, { mint }, { encoding: "jsonParsed" }]);
  let raw = 0n;
  let decimals = 0;
  let ui = 0;
  for (const row of data.result?.value ?? []) {
    const amount = row.account.data.parsed?.info?.tokenAmount;
    if (!amount?.amount) continue;
    raw += BigInt(amount.amount);
    decimals = amount.decimals ?? decimals;
    ui += amount.uiAmount ?? 0;
  }
  return { ui, raw: raw.toString(), decimals };
}

export function uiToRaw(ui: number, decimals: number): string {
  if (!(ui > 0) || decimals < 0 || decimals > 12) return "0";
  const [whole, frac = ""] = ui.toFixed(decimals).split(".");
  const digits = `${whole}${frac.padEnd(decimals, "0").slice(0, decimals)}`.replace(/^0+/, "");
  return digits || "0";
}

async function jupFetch(path: string, init?: RequestInit): Promise<Response> {
  let last: Response | null = null;
  for (const host of JUP_HOSTS) {
    if (host === RELAY && relayOff) continue;
    try {
      const res = await fetch(`${host}${path}`, init);
      // A retired or key-only host answers 401/403/404/410. Anything else is a real answer.
      // The relay also steps aside when Jupiter behind it is down (5xx).
      if (host === RELAY) {
        if ([401, 403, 404, 410].includes(res.status)) relayOff = true;
        else if (res.status < 500) return res;
        continue;
      }
      if (![401, 403, 404, 410].includes(res.status)) return res;
      last = res;
    } catch {
      /* host unreachable, try the next one */
    }
  }
  if (last) return last;
  throw new Error("Jupiter did not answer");
}

async function jupError(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: string; message?: string; errorCode?: string };
    return (body.error || body.message || body.errorCode || `HTTP ${res.status}`).slice(0, 160);
  } catch {
    return `HTTP ${res.status}`;
  }
}

export type FeeAccountStatus =
  | { state: "ready"; wallet: string; account: string; lamports: number }
  | { state: "missing"; wallet: string; account: string }
  | { state: "invalid"; wallet: string; reason: string }
  | { state: "unknown"; wallet: string; reason: string }
  | { state: "off"; wallet: ""; reason: string };

function bytesOf(
  address: string,
  PublicKey: typeof import("@solana/web3.js").PublicKey,
): Uint8Array {
  return new PublicKey(address).toBytes();
}

/** The wrapped SOL token account owned by the fee wallet (its associated token account). */
export async function feeTokenAccount(): Promise<string> {
  const { PublicKey } = await import("@solana/web3.js");
  const [ata] = await PublicKey.findProgramAddress(
    [bytesOf(FEE_WALLET, PublicKey), bytesOf(TOKEN_PROGRAM, PublicKey), bytesOf(SOL, PublicKey)],
    new PublicKey(ATA_PROGRAM),
  );
  return ata.toBase58();
}

type ParsedAccount = {
  owner?: string;
  lamports?: number;
  data?: { parsed?: { type?: string; info?: { mint?: string; owner?: string } } } | unknown[];
};

async function accountInfo(address: string): Promise<ParsedAccount | null> {
  const data = await rpc<{ result?: { value?: ParsedAccount | null } }>("getAccountInfo", [
    address,
    { encoding: "jsonParsed", commitment: "confirmed" },
  ]);
  return data.result?.value ?? null;
}

function parsedToken(acc: ParsedAccount | null): { mint?: string; owner?: string } | null {
  if (!acc || acc.owner !== TOKEN_PROGRAM || Array.isArray(acc.data)) return null;
  const parsed = (
    acc.data as { parsed?: { type?: string; info?: { mint?: string; owner?: string } } } | undefined
  )?.parsed;
  return parsed?.type === "account" ? (parsed.info ?? null) : null;
}

let feeCache: { at: number; status: FeeAccountStatus } | null = null;

/**
 * Checks on chain that the fee can actually be paid: the fee wallet needs a wrapped SOL token
 * account. A ready result is kept for 10 minutes, anything else is re-checked on the next swap.
 */
export async function feeAccountStatus(force = false): Promise<FeeAccountStatus> {
  if (!force && feeCache && feeCache.status.state === "ready" && Date.now() - feeCache.at < 600_000)
    return feeCache.status;
  let status: FeeAccountStatus;
  if (FEE_BPS <= 0) {
    status = {
      state: "off",
      wallet: "",
      reason: "The swap fee is set to 0 (VITE_SWAP_FEE_BPS), so swaps carry no fee.",
    };
    feeCache = { at: Date.now(), status };
    return status;
  }
  if (!FEE_WALLET) {
    status = {
      state: "off",
      wallet: "",
      reason:
        "No fee wallet is set. Add VITE_JUPITER_FEE_WALLET in Vercel and redeploy to charge the swap fee.",
    };
    feeCache = { at: Date.now(), status };
    return status;
  }
  try {
    let account: string;
    try {
      account = await feeTokenAccount();
    } catch {
      status = {
        state: "invalid",
        wallet: FEE_WALLET,
        reason: "The fee wallet setting is not a Solana address.",
      };
      feeCache = { at: Date.now(), status };
      return status;
    }
    // The setting may already be a wrapped SOL token account rather than a wallet. Accept either.
    const direct = parsedToken(await accountInfo(FEE_WALLET));
    if (direct) {
      status =
        direct.mint === SOL
          ? { state: "ready", wallet: direct.owner ?? FEE_WALLET, account: FEE_WALLET, lamports: 0 }
          : {
              state: "invalid",
              wallet: FEE_WALLET,
              reason: "The fee setting is a token account for another coin. Use a wallet address.",
            };
    } else {
      const ata = await accountInfo(account);
      const info = parsedToken(ata);
      status =
        info && info.mint === SOL
          ? { state: "ready", wallet: FEE_WALLET, account, lamports: ata?.lamports ?? 0 }
          : { state: "missing", wallet: FEE_WALLET, account };
    }
  } catch (err) {
    status = {
      state: "unknown",
      wallet: FEE_WALLET,
      reason: err instanceof Error ? err.message : "Solana RPC did not answer",
    };
  }
  feeCache = { at: Date.now(), status };
  return status;
}

/**
 * Builds the one-time transaction that opens the fee wallet's wrapped SOL account. Any wallet can
 * pay for it (about 0.002 SOL of rent). It is idempotent, so signing it twice does no harm.
 */
export async function openFeeAccount(): Promise<
  { ok: true; signature: string; account: string } | { ok: false; reason: string }
> {
  const injected = signer();
  if (!injected)
    return { ok: false, reason: "Connect Phantom, Solflare, or Backpack in this browser first." };
  let payer = "";
  try {
    payer = (await injected.connect()).publicKey.toString();
    current = injected;
  } catch {
    return { ok: false, reason: "Wallet connection was cancelled." };
  }
  try {
    const { PublicKey, TransactionInstruction, TransactionMessage, VersionedTransaction } =
      await import("@solana/web3.js");
    const account = await feeTokenAccount();
    const ix = new TransactionInstruction({
      programId: new PublicKey(ATA_PROGRAM),
      keys: [
        { pubkey: new PublicKey(payer), isSigner: true, isWritable: true },
        { pubkey: new PublicKey(account), isSigner: false, isWritable: true },
        { pubkey: new PublicKey(FEE_WALLET), isSigner: false, isWritable: false },
        { pubkey: new PublicKey(SOL), isSigner: false, isWritable: false },
        { pubkey: new PublicKey(SYSTEM_PROGRAM), isSigner: false, isWritable: false },
        { pubkey: new PublicKey(TOKEN_PROGRAM), isSigner: false, isWritable: false },
      ],
      data: Uint8Array.of(1), // CreateIdempotent
    });
    const latest = await rpc<{ result?: { value?: { blockhash?: string } } }>(
      "getLatestBlockhash",
      [{ commitment: "confirmed" }],
    );
    const blockhash = latest.result?.value?.blockhash;
    if (!blockhash) return { ok: false, reason: "Solana RPC gave no recent blockhash. Try again." };
    const message = new TransactionMessage({
      payerKey: new PublicKey(payer),
      recentBlockhash: blockhash as never,
      instructions: [ix],
    }).compileToV0Message();
    const tx = new VersionedTransaction(message);
    const signature = await signAndSend(injected, tx);
    feeCache = null;
    return { ok: true, signature, account };
  } catch (err) {
    return {
      ok: false,
      reason:
        err instanceof Error && err.message
          ? err.message.slice(0, 160)
          : "The wallet did not send the transaction.",
    };
  }
}

async function signAndSend(injected: InjectedWallet, tx: unknown): Promise<string> {
  if (injected.signAndSendTransaction) {
    const sent = await injected.signAndSendTransaction(tx);
    return sent.signature;
  }
  const signed = await injected.signTransaction(tx);
  const { Connection } = await import("@solana/web3.js");
  const connection = new Connection(RPC, "confirmed");
  return connection.sendRawTransaction(signed.serialize(), { skipPreflight: false });
}

type SwapResult =
  { ok: true; signature: string; feeTaken: boolean } | { ok: false; reason: string };

/** Fee wallet's wrapped SOL account to pass to Jupiter, or null when no fee can be taken. */
async function feeAccountForSwap(): Promise<string | null> {
  if (FEE_BPS <= 0 || !FEE_WALLET) return null;
  // The fee is only added when the fee wallet's wrapped SOL account exists. If it does not, the
  // swap goes through without a fee and the ticket says so; the admin desk shows how to fix it.
  // If the RPC could not be reached for the check, assume the usual account and let Jupiter decide.
  const status = await feeAccountStatus();
  if (status.state === "ready") return status.account;
  if (status.state === "unknown") return feeTokenAccount().catch(() => null);
  console.warn(
    `[memetrack] Swap sent without the platform fee: fee account ${status.state}.`,
    status,
  );
  return null;
}

async function quoteAndSend(
  injected: InjectedWallet,
  pubkey: string,
  inputMint: string,
  outputMint: string,
  rawAmount: string,
  feeAccount: string | null,
): Promise<SwapResult> {
  const fee = feeAccount ? `&platformFeeBps=${FEE_BPS}` : "";
  let quoteRes: Response;
  try {
    quoteRes = await jupFetch(
      `/swap/v1/quote?inputMint=${encodeURIComponent(inputMint)}&outputMint=${encodeURIComponent(outputMint)}&amount=${rawAmount}&slippageBps=${slippageBps}${fee}`,
    );
  } catch {
    return { ok: false, reason: "Jupiter did not answer. Try again." };
  }
  if (!quoteRes.ok)
    return {
      ok: false,
      reason: `Jupiter quote failed (${await jupError(quoteRes)}). Try a smaller size.`,
    };
  const quote = (await quoteRes.json()) as {
    outAmount?: string;
    platformFee?: { amount?: string; feeBps?: number } | null;
  };
  if (!quote.outAmount) return { ok: false, reason: "Jupiter has no route for this coin." };
  // Jupiter echoes the fee it priced in. If it is missing, the swap would carry no fee, so the
  // result says so rather than claiming a fee was taken.
  const quotedBps = Number(quote.platformFee?.feeBps ?? 0);
  const feeQuoted = Boolean(feeAccount) && quotedBps > 0;
  if (feeAccount && !feeQuoted)
    console.warn(
      "[memetrack] Jupiter quote came back without the platform fee.",
      quote.platformFee,
    );
  let swapRes: Response;
  try {
    swapRes = await jupFetch("/swap/v1/swap", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        quoteResponse: quote,
        userPublicKey: pubkey,
        dynamicComputeUnitLimit: true,
        ...(priorityLamports > 0 ? { prioritizationFeeLamports: priorityLamports } : {}),
        ...(feeQuoted && feeAccount ? { feeAccount } : {}),
      }),
    });
  } catch {
    return { ok: false, reason: "Jupiter did not answer. Try again." };
  }
  if (!swapRes.ok) {
    const why = await jupError(swapRes);
    return {
      ok: false,
      reason: feeQuoted
        ? `Jupiter would not build the swap with the ${SWAP_FEE_LABEL} fee (${why}).`
        : `Jupiter could not build the swap (${why}).`,
    };
  }
  const swap = (await swapRes.json()) as { swapTransaction?: string };
  if (!swap.swapTransaction) return { ok: false, reason: "Jupiter returned no transaction." };
  const { VersionedTransaction } = await import("@solana/web3.js");
  const raw = Uint8Array.from(atob(swap.swapTransaction), (char) => char.charCodeAt(0));
  const tx = VersionedTransaction.deserialize(raw);
  try {
    const signature = await signAndSend(injected, tx);
    return { ok: true, signature, feeTaken: feeQuoted };
  } catch {
    return { ok: false, reason: "The swap was cancelled or the wallet could not send it." };
  }
}

async function sendSwap(
  inputMint: string,
  outputMint: string,
  rawAmount: string,
  expected?: string,
): Promise<SwapResult> {
  const injected = signer();
  if (!injected) return { ok: false, reason: "no-wallet" };
  if (!/^[1-9]\d*$/.test(rawAmount)) return { ok: false, reason: "That size is too small." };
  let pubkey = "";
  try {
    const connected = await injected.connect();
    pubkey = connected.publicKey.toString();
    current = injected;
    if (expected && pubkey !== expected)
      return { ok: false, reason: "That browser wallet is not the one you selected." };
  } catch {
    return { ok: false, reason: "Wallet connection was cancelled." };
  }
  // When the fee account exists, a swap Jupiter will not build with the fee is stopped, never
  // quietly retried without it.
  const feeAccount = await feeAccountForSwap();
  return quoteAndSend(injected, pubkey, inputMint, outputMint, rawAmount, feeAccount);
}

export async function jupiterBuySol(
  mint: string,
  sol: number,
  expected?: string,
): Promise<SwapResult> {
  if (!(sol > 0)) return { ok: false, reason: "Enter a SOL amount." };
  const lamports = Math.floor(sol * 1e9);
  if (lamports < 10_000) return { ok: false, reason: "That size is too small in SOL." };
  return sendSwap(SOL, mint, String(lamports), expected);
}

export async function jupiterBuy(
  mint: string,
  usd: number,
  solPrice: number,
  expected?: string,
): Promise<SwapResult> {
  if (!(solPrice > 0)) return { ok: false, reason: "No SOL price yet." };
  const lamports = Math.floor((usd / solPrice) * 1e9);
  if (lamports < 10_000) return { ok: false, reason: "That size is too small in SOL." };
  return sendSwap(SOL, mint, String(lamports), expected);
}

export async function jupiterSell(
  mint: string,
  rawAmount: string,
  expected?: string,
): Promise<SwapResult> {
  return sendSwap(mint, SOL, rawAmount, expected);
}

/**
 * A wallet returning a signature only means the transaction was sent. Polls the network until it
 * lands or fails so the desk can say which (slippage and expired blockhashes fail on chain after
 * the wallet has already said "sent").
 */
export async function confirmSignature(
  signature: string,
  timeoutMs = 75_000,
): Promise<"confirmed" | "failed" | "unknown"> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    try {
      const data = await rpc<{
        result?: { value?: ({ err?: unknown; confirmationStatus?: string } | null)[] };
      }>("getSignatureStatuses", [[signature], { searchTransactionHistory: false }]);
      const status = data.result?.value?.[0];
      if (!status) continue;
      if (status.err) return "failed";
      if (status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized")
        return "confirmed";
    } catch {
      /* RPC hiccup, poll again */
    }
  }
  return "unknown";
}

// ---------------------------------------------------------------- limit orders (Jupiter Trigger)
//
// Real-wallet limit orders use Jupiter's Trigger program (v1). The order and the tokens it
// sells sit in an on-chain account that only the wallet owner can cancel, and Jupiter's keepers
// fill it when the pool rate reaches the price. MemeTrack never holds the funds or a key.
//
// Trigger v1 orders are "sell X for at least Y": they fire when the rate gets better, so they
// cover limit buys (buy the dip) and take-profit sells. A stop-loss (sell when the price falls)
// isn't something v1 can do; the desk watches those itself (see wallet stops in discover.tsx).
// Trigger orders carry no MemeTrack fee: Jupiter only pays integrator fees on them into a
// Jupiter referral account, which is a different setup from the swap fee account.

export type TriggerOrder = {
  key: string;
  inputMint: string;
  outputMint: string;
  /** Amounts in whole tokens (UI units). */
  making: number;
  taking: number;
  remainingMaking: number;
  createdAt: number;
  expiresAt: number | null;
  status: string;
};

export type TriggerResult = { ok: true; signature: string; order: string } | { ok: false; reason: string };

const decimalsCache = new Map<string, number>();

/** Decimals of an SPL mint (SOL is 9). */
export async function mintDecimals(mint: string): Promise<number> {
  if (mint === SOL) return 9;
  const hit = decimalsCache.get(mint);
  if (hit != null) return hit;
  const data = await rpc<{ result?: { value?: { decimals?: number } } }>("getTokenSupply", [mint]);
  const decimals = data.result?.value?.decimals;
  if (typeof decimals !== "number") throw new Error("Couldn't read this coin's decimals");
  decimalsCache.set(mint, decimals);
  return decimals;
}

async function connectedSigner(expected?: string): Promise<{ injected: InjectedWallet; pubkey: string } | { error: string }> {
  const injected = signer();
  if (!injected) return { error: "Connect a wallet first" };
  try {
    const connected = await injected.connect();
    const pubkey = connected.publicKey.toString();
    current = injected;
    if (expected && pubkey !== expected) return { error: "That browser wallet is not the one you selected." };
    return { injected, pubkey };
  } catch {
    return { error: "Wallet connection was cancelled." };
  }
}

function toBase64(bytes: Uint8Array) {
  let text = "";
  for (let i = 0; i < bytes.length; i += 1) text += String.fromCharCode(bytes[i]);
  return btoa(text);
}

/** Sign a Jupiter-built transaction and hand it back to Jupiter to send. */
async function signAndExecute(injected: InjectedWallet, transaction: string, requestId: string): Promise<{ ok: true; signature: string } | { ok: false; reason: string }> {
  const { VersionedTransaction } = await import("@solana/web3.js");
  const tx = VersionedTransaction.deserialize(Uint8Array.from(atob(transaction), (char) => char.charCodeAt(0)));
  let signed: { serialize: () => Uint8Array };
  try {
    signed = await injected.signTransaction(tx);
  } catch {
    return { ok: false, reason: "The wallet did not sign the order." };
  }
  const bytes = signed.serialize();
  try {
    const res = await jupFetch("/trigger/v1/execute", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ signedTransaction: toBase64(bytes), requestId }),
    });
    const body = (await res.json().catch(() => ({}))) as { signature?: string; status?: string; error?: string };
    if (res.ok && body.signature && body.status !== "Failed") return { ok: true, signature: body.signature };
    if (body.error) return { ok: false, reason: String(body.error).slice(0, 160) };
  } catch {
    /* Jupiter didn't answer: send it ourselves below */
  }
  try {
    const { Connection } = await import("@solana/web3.js");
    const signature = await new Connection(RPC, "confirmed").sendRawTransaction(bytes, { skipPreflight: false });
    return { ok: true, signature };
  } catch {
    return { ok: false, reason: "The order transaction could not be sent. Try again." };
  }
}

/**
 * Place an on-chain limit order: sell `makingRaw` of `inputMint` for at least `takingRaw`
 * of `outputMint`. Both amounts are in the coins' smallest units.
 */
export async function createTriggerOrder(args: {
  inputMint: string;
  outputMint: string;
  makingRaw: string;
  takingRaw: string;
  expiresAt?: number | null;
  expected?: string;
}): Promise<TriggerResult> {
  if (!/^[1-9]\d*$/.test(args.makingRaw) || !/^[1-9]\d*$/.test(args.takingRaw)) return { ok: false, reason: "That order size is too small." };
  const who = await connectedSigner(args.expected);
  if ("error" in who) return { ok: false, reason: who.error };
  let res: Response;
  try {
    res = await jupFetch("/trigger/v1/createOrder", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        inputMint: args.inputMint,
        outputMint: args.outputMint,
        maker: who.pubkey,
        payer: who.pubkey,
        params: {
          makingAmount: args.makingRaw,
          takingAmount: args.takingRaw,
          ...(args.expiresAt ? { expiredAt: String(Math.floor(args.expiresAt / 1000)) } : {}),
        },
        computeUnitPrice: "auto",
        wrapAndUnwrapSol: true,
      }),
    });
  } catch {
    return { ok: false, reason: "Jupiter did not answer. Try again." };
  }
  if (!res.ok) return { ok: false, reason: `Jupiter would not build the order (${await jupError(res)}).` };
  const built = (await res.json()) as { order?: string; transaction?: string; requestId?: string };
  if (!built.transaction || !built.requestId) return { ok: false, reason: "Jupiter returned no order transaction." };
  const sent = await signAndExecute(who.injected, built.transaction, built.requestId);
  return sent.ok ? { ok: true, signature: sent.signature, order: built.order ?? "" } : sent;
}

function uiAmount(raw: unknown, display: unknown, decimals: number | null) {
  const shown = Number(display);
  if (Number.isFinite(shown) && shown > 0) return shown;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return decimals != null ? n / 10 ** decimals : n;
}

/** Open on-chain limit orders for a wallet. */
export async function listTriggerOrders(wallet: string): Promise<TriggerOrder[]> {
  const res = await jupFetch(`/trigger/v1/getTriggerOrders?user=${encodeURIComponent(wallet)}&orderStatus=active&page=1`);
  if (!res.ok) throw new Error(await jupError(res));
  const body = (await res.json()) as { orders?: Record<string, unknown>[] };
  const rows = Array.isArray(body.orders) ? body.orders : [];
  return rows
    .map((row): TriggerOrder => {
      const inputMint = String(row.inputMint ?? "");
      const outputMint = String(row.outputMint ?? "");
      const inDec = inputMint === SOL ? 9 : null;
      const outDec = outputMint === SOL ? 9 : null;
      const created = Date.parse(String(row.createdAt ?? ""));
      const expiresRaw = row.expiredAt;
      const expires = expiresRaw == null || expiresRaw === "" ? null : Number.isFinite(Number(expiresRaw)) ? Number(expiresRaw) * 1000 : Date.parse(String(expiresRaw));
      return {
        key: String(row.orderKey ?? row.order ?? ""),
        inputMint,
        outputMint,
        making: uiAmount(row.rawMakingAmount, row.makingAmount, inDec),
        taking: uiAmount(row.rawTakingAmount, row.takingAmount, outDec),
        remainingMaking: uiAmount(row.rawRemainingMakingAmount, row.remainingMakingAmount, inDec),
        createdAt: Number.isFinite(created) ? created : 0,
        expiresAt: expires && Number.isFinite(expires) ? expires : null,
        status: String(row.status ?? "Open"),
      };
    })
    .filter((row) => row.key);
}

/** Cancel an on-chain limit order. The unfilled tokens go back to the wallet. */
export async function cancelTriggerOrder(orderKey: string, expected?: string): Promise<{ ok: true; signature: string } | { ok: false; reason: string }> {
  const who = await connectedSigner(expected);
  if ("error" in who) return { ok: false, reason: who.error };
  let res: Response;
  try {
    res = await jupFetch("/trigger/v1/cancelOrder", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ maker: who.pubkey, order: orderKey, computeUnitPrice: "auto" }),
    });
  } catch {
    return { ok: false, reason: "Jupiter did not answer. Try again." };
  }
  if (!res.ok) return { ok: false, reason: `Jupiter would not cancel it (${await jupError(res)}).` };
  const built = (await res.json()) as { transaction?: string; requestId?: string };
  if (!built.transaction || !built.requestId) return { ok: false, reason: "Jupiter returned no cancel transaction." };
  return signAndExecute(who.injected, built.transaction, built.requestId);
}
