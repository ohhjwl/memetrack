# MemeTrack security notes

Review of sign-in, swaps and the API, December 2026. What was found, what changed, and what is
left for the owner to do.

## Fixed in this release

| Area | Problem | Fix |
| --- | --- | --- |
| Sign-in | Better Auth's rate limit kept its counters in memory, so on Vercel each server instance had its own count and a password guesser spread over instances was barely slowed. | Limits now live in Postgres (`"rateLimit"` table): 5 sign-ins and 3 sign-ups a minute per IP, plus 10 sign-in attempts per email every 15 minutes from any IP (`auth_attempts`). Client IP read from Vercel's `x-real-ip`. |
| Sign-in | No second factor. MemeTrack has no email password reset, so a leaked password meant a lost account. | Optional two-step sign-in (authenticator app + 10 one-time backup codes) in Settings > Account > Security, plus change password and sign out other devices. TOTP secret is encrypted with `BETTER_AUTH_SECRET`; repeated wrong codes lock 2FA briefly. |
| Sessions | The `bearer` plugin (only needed for the old Grok preview) was on in production, so sign-in responses handed the session token to page script. | Off whenever `BETTER_AUTH_URL` is set. The session is an HttpOnly `__Host-` cookie only. |
| Sessions | Production trusted `http://localhost:8080` as an origin for credentialed auth posts. | Local origins are trusted only outside production. |
| Server functions | No per-caller limit. Public functions that call Solana RPC, RugCheck, GeckoTerminal, copy.top etc. (wallet lookups, launch checks, rug watch, candles...) could be scripted to burn the paid RPC and get MemeTrack rate-limited upstream. | `src/start.ts`: every page, server function and `/api` route is limited per IP (in-memory token buckets, rules in `src/lib/security-core.ts`); the RPC-heavy functions get 60 calls a minute each per IP, checkout 12 a minute, test alerts 1 a minute. |
| CSRF | Adding a start instance would have silently dropped TanStack Start's built-in CSRF check. | Added back explicitly (`createCsrfMiddleware`), so server functions only run for same-origin requests. |
| Jupiter relay | `/api/jupiter/*` spends MemeTrack's Jupiter key and answered any site. | Same-origin browser requests only, and rate limited. |
| Swaps (Solana) | The wallet was asked to sign whatever transaction came back from Jupiter or the relay. | Before signing, `checkSwapMessage` checks it is a plain Jupiter swap: paid for by you, only you sign, only Jupiter / Compute Budget / System / Token / ATA / Memo programs, SOL only moved into your own wrapped SOL account, token accounts only closed back to you. Anything else is stopped with "MemeTrack stopped this swap". |
| Swaps (Base/BNB) | The router address from the KyberSwap API was approved for unlimited spending and called without checks. | Only KyberSwap's MetaAggregationRouterV2 (`0x6131…37b5`) is approved or called, the build must use the same router as the quote, and a swap never sends more ETH/BNB than quoted. |
| Push alerts | The server POSTed alerts to any https URL a browser registered (server-side request forgery). | Only real push services (FCM, Mozilla, Apple, Windows) are accepted, and old rows pointing elsewhere are dropped at send time. |
| Profiles | Avatars accepted any `data:image/` URL, including SVG. | PNG / JPEG / WebP / GIF base64 only. |
| Headers | No HSTS; CSP only set framing. | `Strict-Transport-Security`, `base-uri 'self'`, `object-src 'none'`, `Cross-Origin-Opener-Policy: same-origin-allow-popups`. |

Checked and fine: Stripe webhook signature (HMAC, 5 min tolerance, constant-time), SOL/USDC
payment verification (reference key, amount, idempotent per signature), admin-only server
functions (role checked server-side), `/api/alerts/run` (constant-time secret compare), every
per-user server function goes through `authMiddleware` and scopes queries by the session user,
public API (`/api/v1`) has its own limit and CORS, share pages respect hidden/banned.

## Owner to-do

1. **Make the GitHub repo private** (Settings > General > Danger zone > Change visibility). It is
   public today, with the old Grok code in its history.
2. **Vercel Firewall rate-limit rule** for a hard global cap (the in-app limits are per server
   instance): Project > Firewall > Rules > New rule, "Request path starts with `/_serverFn/`" or
   "starts with `/api/`", Rate limit 600 requests / 60 s per IP, action Too Many Requests.
3. **cron-job.org**: send `CRON_SECRET` as an `Authorization: Bearer` header rather than `?key=`,
   so it doesn't show up in request logs.
4. Turn on two-step sign-in on the admin account first (Settings > Account > Security) and keep
   the backup codes somewhere safe.

## Left as is, on purpose

- No full `script-src` Content-Security-Policy yet: wallets, the chart, Vercel Analytics and Stripe
  would all need listing, and a wrong entry breaks swaps. Worth doing as its own change with a
  report-only phase.
- Base/BNB sells still approve the KyberSwap router for an unlimited amount (one approval per
  coin instead of one per sell); the router is now pinned, which is what made that risky.
- Banned accounts can still sign in; the ban hides them and blocks profile edits.
