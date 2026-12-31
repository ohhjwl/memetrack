/**
 * Security rules shared by the server and the browser: pure, no I/O, tested in
 * security-core.test.ts.
 *
 * - Rate limits: which bucket a request falls in (`classifyRequest`) and how big each bucket is
 *   (`RATE_LIMITS`). Server functions that call paid or rate-limited upstreams (Solana RPC,
 *   RugCheck, GeckoTerminal, copy.top...) get a bucket of their own per function.
 * - Push endpoints: alerts POST to the endpoint a browser hands us, so only real push services
 *   are accepted (`isPushEndpoint`), never an internal or arbitrary URL.
 * - Avatars: only base64 PNG / JPEG / WebP / GIF data URLs (`isSafeAvatar`), never SVG.
 * - Swap transactions: before the wallet is asked to sign a Jupiter swap, `checkSwapMessage`
 *   makes sure it only does what a Jupiter swap does (`SWAP_PROGRAMS`), is paid for by the
 *   user, and moves SOL only into the user's own wrapped SOL account.
 * - EVM swaps: only KyberSwap's router may be approved or called (`isKyberRouter`), and a swap
 *   never sends more of the native coin than the quote said.
 */

import { RateLimiter, type RateLimitOptions } from "./public-api-core.ts";
import { JITO_TIP_ACCOUNTS } from "./jito-core.ts";
import { ATA_PROGRAM, SYSTEM_PROGRAM, TOKEN_2022_PROGRAM, TOKEN_PROGRAM } from "./solana-programs.ts";

export { RateLimiter };

/* ---------- rate limits ---------- */

export type LimitName =
  | "page"
  | "fn"
  | "heavy"
  | "checkout"
  | "notify"
  | "auth"
  | "image"
  | "jupiter"
  | "solana"
  | "jito"
  | "health"
  | "cron";

/**
 * Token buckets per caller. `capacity` is the burst, `refillPerSec` the steady rate. Sized well
 * above what an open desk does (a desk tab makes ~40 server calls a minute), with room for several
 * people behind one shared address (office or mobile network), so only scripts hammering the site
 * ever see a 429.
 */
export const RATE_LIMITS: Record<LimitName, RateLimitOptions> = {
  /** Page loads (server-rendered HTML). */
  page: { capacity: 240, refillPerSec: 4, maxKeys: 20_000 },
  /** Every server function call, all functions together. */
  fn: { capacity: 600, refillPerSec: 10, maxKeys: 20_000 },
  /** One function that calls a rate-limited upstream (per function, per caller). */
  heavy: { capacity: 60, refillPerSec: 1, maxKeys: 20_000 },
  /** Opening or checking a plan checkout. */
  checkout: { capacity: 20, refillPerSec: 0.2, maxKeys: 5_000 },
  /** Test alerts, Telegram links and reset emails (they send messages). */
  notify: { capacity: 5, refillPerSec: 1 / 60, maxKeys: 5_000 },
  /** Outer cap on /api/auth/* (Better Auth also limits sign-in per address in the database). */
  auth: { capacity: 120, refillPerSec: 2, maxKeys: 20_000 },
  /** Server-rendered share images (CPU heavy). */
  image: { capacity: 30, refillPerSec: 0.5, maxKeys: 10_000 },
  /** The keyed Jupiter relay (spends MemeTrack's Jupiter key). */
  jupiter: { capacity: 120, refillPerSec: 2, maxKeys: 20_000 },
  /** The backup way to Solana (one swap makes about 40 calls while it waits to land). */
  solana: { capacity: 120, refillPerSec: 2, maxKeys: 20_000 },
  /** Private sends through Jito, which allows about one a second for the whole server. */
  jito: { capacity: 6, refillPerSec: 0.2, maxKeys: 5_000 },
  /** Uptime probes. */
  health: { capacity: 30, refillPerSec: 0.5, maxKeys: 5_000 },
  /** The alert runner (one scheduler calling every minute). */
  cron: { capacity: 20, refillPerSec: 0.2, maxKeys: 1_000 },
};

/** Server functions that call slow or rate-limited upstreams, each limited on its own. */
export const HEAVY_FUNCTIONS: ReadonlySet<string> = new Set([
  "lookupWallet",
  "moreWalletTrades",
  "walletBalances",
  "loadWalletActivity",
  "loadLaunchCheck",
  "loadRugWatch",
  "loadCandles",
  "loadPoolTape",
  "loadPerpMarkets",
  "loadPerpCandles",
  "loadPerpBook",
  "loadSnaps",
  "getPlatformBoard",
  "loadPlatformProfile",
  "searchPlatformTraders",
  "loadChainCoins",
  "scanWalletHistory",
  "rescanWalletHistory",
  "loadMentions",
  "lookupInvite",
  "getPublicShare",
  "getPublicTrade",
  "getMyShare",
  "getMyTradeShare",
  "getMyPositionShare",
]);

export const CHECKOUT_FUNCTIONS: ReadonlySet<string> = new Set([
  "startCardCheckout",
  "confirmCardCheckout",
  "openBillingPortal",
  "startCryptoCheckout",
  "checkCryptoPayment",
]);

export const NOTIFY_FUNCTIONS: ReadonlySet<string> = new Set(["sendTestAlert", "startTelegramLink", "requestResetLink", "sendTestEmail"]);

export type LimitCheck = { name: LimitName; scope: string };

/**
 * The buckets one request must pass, outermost first. Empty when the request has its own limit
 * (`/api/v1/*`), is signed by its sender (Stripe webhook), or is a static file.
 */
export function classifyRequest(pathname: string): LimitCheck[] {
  const path = pathname.toLowerCase();
  if (path.startsWith("/_serverfn/")) return [{ name: "fn", scope: "fn" }];
  if (path.startsWith("/api/v1") || path.startsWith("/api/stripe/webhook")) return [];
  if (path.startsWith("/api/auth/")) return [{ name: "auth", scope: "auth" }];
  if (path.startsWith("/api/share-image/")) return [{ name: "image", scope: "image" }];
  if (path.startsWith("/api/jupiter/")) return [{ name: "jupiter", scope: "jupiter" }];
  if (path === "/api/jito") return [{ name: "jito", scope: "jito" }];
  if (path === "/api/solana") return [{ name: "solana", scope: "solana" }];
  if (path.startsWith("/api/health")) return [{ name: "health", scope: "health" }];
  if (path.startsWith("/api/alerts/run")) return [{ name: "cron", scope: "cron" }];
  if (path.startsWith("/api/")) return [{ name: "fn", scope: "api" }];
  if (/^\/(assets|splash|icons?)\//.test(path) || /\.(js|css|png|jpe?g|svg|webp|ico|woff2?|webmanifest|txt|xml|map)$/.test(path)) return [];
  return [{ name: "page", scope: "page" }];
}

/**
 * Extra buckets for one server function, by its name (on top of the shared "fn" bucket every
 * server function call already passed).
 */
export function classifyFunction(name: string | null | undefined): LimitCheck[] {
  if (!name) return [];
  const checks: LimitCheck[] = [];
  if (HEAVY_FUNCTIONS.has(name)) checks.push({ name: "heavy", scope: `fn:${name}` });
  if (CHECKOUT_FUNCTIONS.has(name)) checks.push({ name: "checkout", scope: "checkout" });
  if (NOTIFY_FUNCTIONS.has(name)) checks.push({ name: "notify", scope: "notify" });
  return checks;
}

/** Friendly message for a 429. */
export function tooManyMessage(retryAfterSec: number): string {
  const wait = Math.max(1, Math.ceil(retryAfterSec));
  return `Too many requests. Try again in ${wait} second${wait === 1 ? "" : "s"}.`;
}

/* ---------- sign-in attempts per account ---------- */

/**
 * Wrong passwords are limited two ways, so a stranger can't lock someone out by typing their
 * email ten times:
 * - per email + network: `SIGN_IN_MAX_PER_PAIR` tries in the window. Locks only the network
 *   doing the guessing (an IPv6 /64 counts as one network, so rotating addresses inside one
 *   home or server block doesn't help).
 * - per email from anywhere: `SIGN_IN_MAX_PER_EMAIL` tries, which stops guessing spread over many
 *   networks. The owner's own networks (where this account signed in during the last
 *   `TRUSTED_NETWORK_DAYS`) skip this one, so even a big distributed attack can't lock them out.
 * A good sign-in clears both counters.
 */
export const SIGN_IN_MAX_PER_PAIR = 10;
export const SIGN_IN_MAX_PER_EMAIL = 50;
export const SIGN_IN_WINDOW_SEC = 15 * 60;
export const TRUSTED_NETWORK_DAYS = 30;

/** The key a sign-in attempt counts against (lower-cased, trimmed email). Null for junk. */
export function signInKey(email: unknown): string | null {
  if (typeof email !== "string") return null;
  const clean = email.trim().toLowerCase();
  if (!clean || clean.length > 254 || !clean.includes("@")) return null;
  return `signin:${clean}`;
}

/** The network an address belongs to: the address itself for IPv4, the /64 for IPv6. "" if unknown. */
export function networkOf(ip: string): string {
  const clean = (ip ?? "").trim().toLowerCase();
  if (!clean) return "";
  if (!clean.includes(":")) return /^\d{1,3}(\.\d{1,3}){3}$/.test(clean) ? clean : "";
  // IPv4-mapped IPv6 (::ffff:1.2.3.4) is really IPv4.
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(clean);
  if (mapped) return mapped[1];
  if (!/^[0-9a-f:]+$/.test(clean)) return "";
  const [head, tail = ""] = clean.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const fill = clean.includes("::") ? Array(Math.max(0, 8 - left.length - right.length)).fill("0") : [];
  const groups = [...left, ...fill, ...right];
  if (groups.length !== 8) return "";
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

/** The email + network key. Null when either is unknown (then only the account cap applies). */
export function signInPairKey(email: unknown, ip: string): string | null {
  const account = signInKey(email);
  const network = networkOf(ip);
  return account && network ? `${account}|${network}` : null;
}

/** What to tell a sign-in attempt, given the counts so far (this one included). Null = go ahead. */
export function signInBlock(input: { pairCount: number; accountCount: number; trustedNetwork: boolean }): string | null {
  if (input.pairCount > SIGN_IN_MAX_PER_PAIR) {
    return "Too many wrong passwords from this network. Wait 15 minutes, or reset your password.";
  }
  if (!input.trustedNetwork && input.accountCount > SIGN_IN_MAX_PER_EMAIL) {
    return "This account is getting a lot of sign-in attempts, so new devices are paused for 15 minutes. Sign in from a network you've used before, or reset your password.";
  }
  return null;
}

/* ---------- web push endpoints ---------- */

/** Hosts of the browser push services (Chrome/Edge/Opera via FCM, Firefox, Safari, Windows). */
const PUSH_HOSTS = ["fcm.googleapis.com", "android.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"];
const PUSH_HOST_SUFFIXES = [".push.services.mozilla.com", ".push.apple.com", ".notify.windows.com"];

/** True for an https URL on a real browser push service. Alerts are POSTed to it by the server. */
export function isPushEndpoint(value: unknown): boolean {
  if (typeof value !== "string" || value.length > 1000) return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
  const host = url.hostname.toLowerCase();
  return PUSH_HOSTS.includes(host) || PUSH_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

/* ---------- avatars ---------- */

/** A base64 raster image data URL (no SVG, which can carry script). */
export function isSafeAvatar(value: unknown, maxLength = 120_000): value is string {
  return (
    typeof value === "string" &&
    value.length <= maxLength &&
    /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)
  );
}

/* ---------- Solana swap transactions ---------- */

export const JUPITER_PROGRAM = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";
export const COMPUTE_BUDGET_PROGRAM = "ComputeBudget111111111111111111111111111111";
export const MEMO_PROGRAM = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
export const MEMO_V1_PROGRAM = "Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo";

/** The only programs a Jupiter swap calls directly; routing to pools happens inside Jupiter. */
export const SWAP_PROGRAMS: ReadonlySet<string> = new Set([
  JUPITER_PROGRAM,
  COMPUTE_BUDGET_PROGRAM,
  SYSTEM_PROGRAM,
  TOKEN_PROGRAM,
  TOKEN_2022_PROGRAM,
  ATA_PROGRAM,
  MEMO_PROGRAM,
  MEMO_V1_PROGRAM,
]);

/** The parts of a compiled (legacy or v0) message the check needs. */
export type SwapMessage = {
  /** Account keys written in the message itself (lookup-table keys come after these). */
  staticKeys: string[];
  numRequiredSignatures: number;
  instructions: { programIdIndex: number; accounts: number[]; data: Uint8Array }[];
};

function u32le(data: Uint8Array) {
  return data.length >= 4 ? (data[0] | (data[1] << 8) | (data[2] << 16) | (data[3] << 24)) >>> 0 : -1;
}

/**
 * Checks a swap transaction built by Jupiter before the wallet is asked to sign it. Returns null
 * when it looks like a plain swap, or the reason it was refused.
 *
 * - The user pays the fee and is the only signer.
 * - Only `SWAP_PROGRAMS` are called at the top level (a program can't come from a lookup table).
 * - A System transfer only moves SOL from the user into their own wrapped SOL account. When the user
 *   asked for a Jito tip (`tip` lamports), exactly one more transfer may go to a Jito tip account, for
 *   no more than that.
 * - Token program calls are only SyncNative and CloseAccount back to the user.
 */
export function checkSwapMessage(msg: SwapMessage, user: string, wsolAccount: string, tip = 0): string | null {
  let tipped = false;
  if (msg.staticKeys[0] !== user) return "The transaction is not paid for by your wallet.";
  if (msg.numRequiredSignatures !== 1) return "The transaction asks for more signers than your wallet.";
  const key = (index: number) => (index < msg.staticKeys.length ? msg.staticKeys[index] : null);
  for (const ix of msg.instructions) {
    const program = key(ix.programIdIndex);
    if (!program || !SWAP_PROGRAMS.has(program)) return "The transaction calls a program a Jupiter swap never uses.";
    if (program === SYSTEM_PROGRAM) {
      // 2 = Transfer { lamports }: accounts [from, to].
      if (u32le(ix.data) !== 2 || ix.data.length !== 12) return "The transaction does something with your SOL a swap never does.";
      if (tip > 0 && !tipped && key(ix.accounts[0]) === user && JITO_TIP_ACCOUNTS.has(key(ix.accounts[1]) ?? "")) {
        // Bytes 4 to 11 are the amount, little endian.
        const lamports = ix.data.slice(4).reduceRight((sum, byte) => sum * 256 + byte, 0);
        if (lamports > tip) return "The transaction tips more than you picked.";
        tipped = true;
        continue;
      }
      if (key(ix.accounts[0]) !== user || key(ix.accounts[1]) !== wsolAccount)
        return "The transaction sends SOL somewhere other than your own wrapped SOL account.";
    }
    if (program === TOKEN_PROGRAM || program === TOKEN_2022_PROGRAM) {
      const op = ix.data[0];
      // 17 = SyncNative.
      if (op === 17 && ix.data.length === 1) continue;
      // 9 = CloseAccount: accounts [account, destination, owner]. Rent and SOL must come back to you.
      if (op === 9 && ix.data.length === 1) {
        if (key(ix.accounts[1]) !== user) return "The transaction closes a token account into someone else's wallet.";
        continue;
      }
      return "The transaction moves tokens in a way a swap never does.";
    }
  }
  if (tip > 0 && !tipped) return "The Jito tip is missing, so it could not be sent privately.";
  return null;
}

/* ---------- EVM swaps (KyberSwap) ---------- */

/** KyberSwap MetaAggregationRouterV2, the same address on Base and BNB Chain. */
export const KYBER_ROUTERS: ReadonlySet<string> = new Set(["0x6131b5fae19ea4f9d964eac0408e4408b66337b5"]);

export function isKyberRouter(address: unknown): boolean {
  return typeof address === "string" && KYBER_ROUTERS.has(address.toLowerCase());
}

/**
 * The native coin a KyberSwap swap may send: exactly the quoted amount on a buy (native in),
 * nothing on a sell. Null when the built transaction asks for anything else.
 */
export function evmSwapValue(side: "buy" | "sell", quotedIn: bigint, built: string | undefined): bigint | null {
  let value: bigint;
  try {
    value = BigInt(built || (side === "buy" ? quotedIn.toString() : "0"));
  } catch {
    return null;
  }
  if (side === "sell") return value === 0n ? value : null;
  return value > 0n && value <= quotedIn ? value : null;
}

/* ---------- same-origin browser requests ---------- */

type HeaderBag = { get(name: string): string | null };

/**
 * True only for a request a browser made from one of our own pages. `Sec-Fetch-Site` decides when
 * the browser sends it; older browsers fall back to `Origin` / `Referer` pointing at our host.
 * A script (curl, a bot) that sends none of them is refused, so the keyed Jupiter relay can't be
 * driven without a browser page. (A script can still fake the headers; the rate limit is what
 * bounds that, this only removes the lazy case.)
 */
export function isSameOriginBrowserRequest(headers: HeaderBag, host: string): boolean {
  const site = headers.get("sec-fetch-site");
  if (site) return site === "same-origin";
  const from = headers.get("origin") ?? headers.get("referer");
  if (!from) return false;
  try {
    return new URL(from).host === host;
  } catch {
    return false;
  }
}
