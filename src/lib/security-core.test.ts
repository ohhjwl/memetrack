import { test } from "node:test";
import assert from "node:assert/strict";
import {
  COMPUTE_BUDGET_PROGRAM,
  JUPITER_PROGRAM,
  RATE_LIMITS,
  RateLimiter,
  checkSwapMessage,
  classifyFunction,
  classifyRequest,
  evmSwapValue,
  isKyberRouter,
  isPushEndpoint,
  isSafeAvatar,
  isSameOriginBrowserRequest,
  signInKey,
  signInPairKey,
  signInBlock,
  networkOf,
  SIGN_IN_MAX_PER_PAIR,
  SIGN_IN_MAX_PER_EMAIL,
  tooManyMessage,
  type SwapMessage,
} from "./security-core.ts";
import { JITO_TIP_ACCOUNTS } from "./jito-core.ts";
import { ATA_PROGRAM, SYSTEM_PROGRAM, TOKEN_PROGRAM } from "./solana-programs.ts";

/* ---------- rate limits ---------- */

test("every server function call hits the shared bucket; heavy ones also get their own", () => {
  assert.deepEqual(classifyRequest("/_serverFn/abc"), [{ name: "fn", scope: "fn" }]);
  assert.deepEqual(classifyFunction("getMe"), []);
  assert.deepEqual(classifyFunction(undefined), []);
  assert.deepEqual(classifyFunction("lookupWallet"), [{ name: "heavy", scope: "fn:lookupWallet" }]);
  assert.deepEqual(classifyFunction("startCryptoCheckout").map((c) => c.name), ["checkout"]);
  assert.deepEqual(classifyFunction("sendTestAlert").map((c) => c.name), ["notify"]);
});

test("routes map to their buckets; signed and self-limited routes are skipped", () => {
  assert.deepEqual(classifyRequest("/api/v1/trending"), []);
  assert.deepEqual(classifyRequest("/api/stripe/webhook"), []);
  assert.equal(classifyRequest("/api/auth/sign-in/email")[0].name, "auth");
  assert.equal(classifyRequest("/api/share-image/abc")[0].name, "image");
  assert.equal(classifyRequest("/api/jupiter/swap/v1/quote")[0].name, "jupiter");
  assert.equal(classifyRequest("/api/jito")[0].name, "jito");
  assert.equal(classifyRequest("/api/solana")[0].name, "solana");
  assert.equal(classifyRequest("/api/health")[0].name, "health");
  assert.equal(classifyRequest("/api/alerts/run")[0].name, "cron");
  assert.equal(classifyRequest("/api/other")[0].name, "fn");
  assert.equal(classifyRequest("/app")[0].name, "page");
  assert.deepEqual(classifyRequest("/assets/index-abc.js"), []);
  assert.deepEqual(classifyRequest("/manifest.webmanifest"), []);
});

test("an open desk stays well inside the function bucket", () => {
  const limiter = new RateLimiter(RATE_LIMITS.fn);
  const start = 1_000_000;
  // ~40 calls a minute for 10 minutes, plus a 60-call burst on load.
  for (let i = 0; i < 60; i += 1) assert.equal(limiter.take("ip", start).ok, true);
  for (let s = 0; s < 600; s += 1.5) assert.equal(limiter.take("ip", start + s * 1000).ok, true);
});

test("a script hammering a heavy function is cut off", () => {
  const limiter = new RateLimiter(RATE_LIMITS.heavy);
  const t = 5_000_000;
  let passed = 0;
  for (let i = 0; i < 500; i += 1) if (limiter.take("ip|fn:lookupWallet", t).ok) passed += 1;
  assert.equal(passed, RATE_LIMITS.heavy.capacity);
  assert.match(tooManyMessage(1), /1 second\./);
  assert.match(tooManyMessage(12.2), /13 seconds\./);
});

test("sign-in key normalises the email and refuses junk", () => {
  assert.equal(signInKey("  Me@Example.com "), "signin:me@example.com");
  assert.equal(signInKey(""), null);
  assert.equal(signInKey("nope"), null);
  assert.equal(signInKey(42), null);
  assert.equal(signInKey(`${"a".repeat(260)}@x.com`), null);
});

/* ---------- push endpoints ---------- */

test("push endpoints must be real push services", () => {
  assert.equal(isPushEndpoint("https://fcm.googleapis.com/fcm/send/abc:def"), true);
  assert.equal(isPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/gAAA"), true);
  assert.equal(isPushEndpoint("https://web.push.apple.com/QGx"), true);
  assert.equal(isPushEndpoint("https://wns2-par02p.notify.windows.com/w/?token=x"), true);
  assert.equal(isPushEndpoint("http://fcm.googleapis.com/fcm/send/x"), false);
  assert.equal(isPushEndpoint("https://fcm.googleapis.com:8443/fcm/send/x"), false);
  assert.equal(isPushEndpoint("https://user:pw@fcm.googleapis.com/x"), false);
  assert.equal(isPushEndpoint("https://169.254.169.254/latest/meta-data"), false);
  assert.equal(isPushEndpoint("https://evil.com/fcm.googleapis.com"), false);
  assert.equal(isPushEndpoint("https://fcm.googleapis.com.evil.com/x"), false);
  assert.equal(isPushEndpoint("https://notify.windows.com.evil.com/x"), false);
  assert.equal(isPushEndpoint("not a url"), false);
  assert.equal(isPushEndpoint(null), false);
});

/* ---------- avatars ---------- */

test("avatars are raster data URLs only", () => {
  assert.equal(isSafeAvatar("data:image/jpeg;base64,/9j/4AAQSkZJRg=="), true);
  assert.equal(isSafeAvatar("data:image/png;base64,iVBORw0KGgo="), true);
  assert.equal(isSafeAvatar("data:image/svg+xml;base64,PHN2Zz4="), false);
  assert.equal(isSafeAvatar("data:image/png;base64,abc\"><script>"), false);
  assert.equal(isSafeAvatar("https://example.com/a.png"), false);
  assert.equal(isSafeAvatar(`data:image/png;base64,${"A".repeat(200)}`, 100), false);
});

/* ---------- Solana swap transactions ---------- */

const USER = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const WSOL = "9PSMUw3Fd4oQWpqzYRyjJXTXrDDvRfWQ4aVR8KYtW8b5";
const POOL = "58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2";
const ATTACKER = "Attack3r1111111111111111111111111111111111";
const OUT_ATA = "Hx6LbkMHe69DYawhPyVNs8Apa6tyfogfzQV6a7XkwBUU";

function transfer(lamports: number) {
  const data = new Uint8Array(12);
  data[0] = 2;
  new DataView(data.buffer).setBigUint64(4, BigInt(lamports), true);
  return data;
}

/** A SOL -> coin swap the way Jupiter builds it. */
function buyMessage(): SwapMessage {
  const keys = [USER, WSOL, OUT_ATA, COMPUTE_BUDGET_PROGRAM, ATA_PROGRAM, SYSTEM_PROGRAM, TOKEN_PROGRAM, JUPITER_PROGRAM, ATTACKER];
  const at = (key: string) => keys.indexOf(key);
  return {
    staticKeys: keys,
    numRequiredSignatures: 1,
    instructions: [
      { programIdIndex: at(COMPUTE_BUDGET_PROGRAM), accounts: [], data: new Uint8Array([2, 0, 0, 0, 0]) },
      { programIdIndex: at(COMPUTE_BUDGET_PROGRAM), accounts: [], data: new Uint8Array([3, 1, 0, 0, 0, 0, 0, 0, 0]) },
      { programIdIndex: at(ATA_PROGRAM), accounts: [0, 1, 0, 9, 5, 6], data: new Uint8Array([1]) },
      { programIdIndex: at(SYSTEM_PROGRAM), accounts: [at(USER), at(WSOL)], data: transfer(10_000_000) },
      { programIdIndex: at(TOKEN_PROGRAM), accounts: [at(WSOL)], data: new Uint8Array([17]) },
      { programIdIndex: at(ATA_PROGRAM), accounts: [0, 2, 0, 10, 5, 6], data: new Uint8Array([1]) },
      // Route accounts may come from lookup tables (index past the static keys).
      { programIdIndex: at(JUPITER_PROGRAM), accounts: [0, 1, 2, 12, 13, 14], data: new Uint8Array([229, 23, 203, 151, 122, 227, 173, 42]) },
      { programIdIndex: at(TOKEN_PROGRAM), accounts: [at(WSOL), at(USER), at(USER)], data: new Uint8Array([9]) },
    ],
  };
}

test("a normal Jupiter swap passes", () => {
  assert.equal(checkSwapMessage(buyMessage(), USER, WSOL), null);
});

test("a swap someone else pays for, or that needs another signer, is refused", () => {
  const msg = buyMessage();
  assert.match(String(checkSwapMessage(msg, POOL, WSOL)), /not paid for by your wallet/);
  assert.match(String(checkSwapMessage({ ...msg, numRequiredSignatures: 2 }, USER, WSOL)), /more signers/);
});

test("an unknown program is refused, including one hidden behind a lookup table", () => {
  const msg = buyMessage();
  const evil = { ...msg, instructions: [...msg.instructions, { programIdIndex: msg.staticKeys.indexOf(ATTACKER), accounts: [0], data: new Uint8Array([0]) }] };
  assert.match(String(checkSwapMessage(evil, USER, WSOL)), /program a Jupiter swap never uses/);
  const hidden = { ...msg, instructions: [...msg.instructions, { programIdIndex: 40, accounts: [0], data: new Uint8Array([0]) }] };
  assert.match(String(checkSwapMessage(hidden, USER, WSOL)), /program a Jupiter swap never uses/);
});

test("SOL can only go into your own wrapped SOL account", () => {
  const msg = buyMessage();
  const sys = msg.staticKeys.indexOf(SYSTEM_PROGRAM);
  const drain = { ...msg, instructions: [...msg.instructions, { programIdIndex: sys, accounts: [0, msg.staticKeys.indexOf(ATTACKER)], data: transfer(5e9) }] };
  assert.match(String(checkSwapMessage(drain, USER, WSOL)), /sends SOL somewhere other/);
  const viaTable = { ...msg, instructions: [...msg.instructions, { programIdIndex: sys, accounts: [0, 30], data: transfer(5e9) }] };
  assert.match(String(checkSwapMessage(viaTable, USER, WSOL)), /sends SOL somewhere other/);
  const assign = { ...msg, instructions: [...msg.instructions, { programIdIndex: sys, accounts: [0], data: new Uint8Array([1, 0, 0, 0, ...new Uint8Array(32)]) }] };
  assert.match(String(checkSwapMessage(assign, USER, WSOL)), /does something with your SOL/);
});

test("a Jito tip passes only when it was asked for, once, to Jito, and no higher", () => {
  const base = buyMessage();
  const sys = base.staticKeys.indexOf(SYSTEM_PROGRAM);
  const withTip = (to: string, lamports: number, times = 1): SwapMessage => {
    const staticKeys = [...base.staticKeys, to];
    const ix = { programIdIndex: sys, accounts: [0, staticKeys.length - 1], data: transfer(lamports) };
    return { ...base, staticKeys, instructions: [...base.instructions, ...Array.from({ length: times }, () => ix)] };
  };
  const [jito] = JITO_TIP_ACCOUNTS;
  assert.equal(checkSwapMessage(withTip(jito, 1_000_000), USER, WSOL, 1_000_000), null);
  assert.match(String(checkSwapMessage(withTip(jito, 1_000_000), USER, WSOL)), /sends SOL somewhere other/);
  assert.match(String(checkSwapMessage(withTip(jito, 1_000_001), USER, WSOL, 1_000_000)), /tips more/);
  assert.match(String(checkSwapMessage(withTip(jito, 500_000, 2), USER, WSOL, 1_000_000)), /sends SOL somewhere other/);
  assert.match(String(checkSwapMessage(withTip(POOL, 1_000), USER, WSOL, 1_000_000)), /sends SOL somewhere other/);
  assert.match(String(checkSwapMessage(base, USER, WSOL, 1_000_000)), /tip is missing/);
});

test("token program calls are limited to wrap/unwrap back to you", () => {
  const msg = buyMessage();
  const tok = msg.staticKeys.indexOf(TOKEN_PROGRAM);
  const closeToThem = { ...msg, instructions: [...msg.instructions, { programIdIndex: tok, accounts: [1, msg.staticKeys.indexOf(ATTACKER), 0], data: new Uint8Array([9]) }] };
  assert.match(String(checkSwapMessage(closeToThem, USER, WSOL)), /someone else's wallet/);
  // 4 = Approve (delegate your coins), 3 = Transfer, 6 = SetAuthority.
  for (const op of [3, 4, 6, 12]) {
    const bad = { ...msg, instructions: [...msg.instructions, { programIdIndex: tok, accounts: [2, 8, 0], data: new Uint8Array([op, 1, 0, 0, 0, 0, 0, 0, 0]) }] };
    assert.match(String(checkSwapMessage(bad, USER, WSOL)), /moves tokens/, `op ${op}`);
  }
});

/* ---------- EVM ---------- */

test("only the KyberSwap router is trusted", () => {
  assert.equal(isKyberRouter("0x6131B5fae19EA4f9D964eAc0408E4408b66337b5"), true);
  assert.equal(isKyberRouter("0x6131b5fae19ea4f9d964eac0408e4408b66337b5"), true);
  assert.equal(isKyberRouter("0x000000000000000000000000000000000000dEaD"), false);
  assert.equal(isKyberRouter(undefined), false);
});

test("an EVM swap never sends more native coin than quoted", () => {
  assert.equal(evmSwapValue("buy", 1000n, "1000"), 1000n);
  assert.equal(evmSwapValue("buy", 1000n, undefined), 1000n);
  assert.equal(evmSwapValue("buy", 1000n, "1001"), null);
  assert.equal(evmSwapValue("buy", 1000n, "0"), null);
  assert.equal(evmSwapValue("sell", 1000n, "0"), 0n);
  assert.equal(evmSwapValue("sell", 1000n, undefined), 0n);
  assert.equal(evmSwapValue("sell", 1000n, "5"), null);
  assert.equal(evmSwapValue("buy", 1000n, "abc"), null);
});

test("only browser requests from our own pages may use the Jupiter relay", () => {
  const h = (map: Record<string, string>) => ({ get: (k: string) => map[k] ?? null });
  assert.equal(isSameOriginBrowserRequest(h({ "sec-fetch-site": "same-origin" }), "memetrack.lol"), true);
  assert.equal(isSameOriginBrowserRequest(h({ "sec-fetch-site": "cross-site" }), "memetrack.lol"), false);
  assert.equal(isSameOriginBrowserRequest(h({}), "memetrack.lol"), false);
  assert.equal(isSameOriginBrowserRequest(h({ origin: "https://memetrack.lol" }), "memetrack.lol"), true);
  assert.equal(isSameOriginBrowserRequest(h({ referer: "https://memetrack.lol/app" }), "memetrack.lol"), true);
  assert.equal(isSameOriginBrowserRequest(h({ origin: "https://memetrack.lol.evil.com" }), "memetrack.lol"), false);
  assert.equal(isSameOriginBrowserRequest(h({ origin: "not a url" }), "memetrack.lol"), false);
});

test("sign-in lockout is per email + network, with a looser account cap the owner's networks skip", () => {
  assert.equal(networkOf("1.2.3.4"), "1.2.3.4");
  assert.equal(networkOf("::ffff:1.2.3.4"), "1.2.3.4");
  assert.equal(networkOf("2001:db8:0:1:aaaa::1"), "2001:db8:0:1::/64");
  assert.equal(networkOf("2001:db8:0:1:bbbb:cccc:dddd:eeee"), "2001:db8:0:1::/64");
  assert.equal(networkOf("2001:0db8::1"), "2001:db8:0:0::/64");
  assert.equal(networkOf("nonsense"), "");
  assert.equal(networkOf(""), "");
  assert.equal(signInPairKey("Me@x.com", "1.2.3.4"), "signin:me@x.com|1.2.3.4");
  assert.equal(signInPairKey("Me@x.com", ""), null);
  assert.equal(signInBlock({ pairCount: 3, accountCount: 3, trustedNetwork: false }), null);
  assert.match(signInBlock({ pairCount: SIGN_IN_MAX_PER_PAIR + 1, accountCount: 11, trustedNetwork: true }) ?? "", /this network/);
  assert.match(signInBlock({ pairCount: 1, accountCount: SIGN_IN_MAX_PER_EMAIL + 1, trustedNetwork: false }) ?? "", /new devices are paused/);
  assert.equal(signInBlock({ pairCount: 1, accountCount: SIGN_IN_MAX_PER_EMAIL + 500, trustedNetwork: true }), null);
});
