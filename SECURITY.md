# MemeTrack security notes

Review of sign-in, swaps and the API, December 2026. What was found, what changed, and what is
left for the owner to do.

## Fixed in this release

| Area | Problem | Fix |
| --- | --- | --- |
| Sign-in | Better Auth's rate limit kept its counters in memory, so on Vercel each server instance had its own count and a password guesser spread over instances was barely slowed. | Limits now live in Postgres (`"rateLimit"` table): 5 sign-ins and 3 sign-ups a minute per IP, plus per-email sign-in caps (`auth_attempts`, see Third pass). Client IP read from Vercel's `x-real-ip`. |
| Sign-in | No second factor. MemeTrack had no email password reset then, so a leaked password meant a lost account. | Optional two-step sign-in (authenticator app + 10 one-time backup codes) in Settings > Account > Security, plus change password and sign out other devices. TOTP secret is encrypted with `BETTER_AUTH_SECRET`; repeated wrong codes lock 2FA briefly. |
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
functions (role checked server-side), `/api/alerts/run` (constant-time secret compare, or a GitHub-signed token pinned to this repo's Alerts workflow on `main`), every
per-user server function goes through `authMiddleware` and scopes queries by the session user,
public API (`/api/v1`) has its own limit and CORS, share pages respect hidden/banned.

## Owner to-do

1. ~~Make the GitHub repo private.~~ Decided against: the repo is open source (MIT) on purpose.
   Because of that, nothing secret may ever be committed. Secrets live only in Vercel's
   environment settings; `.env*` files are git-ignored; the old Grok code in the history was
   audited in December 2026 and holds no keys (see "Open source audit" below).
2. **Vercel Firewall rate-limit rule** for a hard global cap (the in-app limits are per server
   instance): Project > Firewall > Rules > New rule, "Request path starts with `/_serverFn/`" or
   "starts with `/api/`", Rate limit 600 requests / 60 s per IP, action Too Many Requests.
3. **cron-job.org**: send `CRON_SECRET` as an `Authorization: Bearer` header rather than `?key=`,
   so it doesn't show up in request logs.
4. Turn on two-step sign-in on the admin account first (Settings > Account > Security) and keep
   the backup codes somewhere safe.

## Left as is, on purpose

- The full `script-src` Content-Security-Policy runs report-only (see "Third pass"); only
  framing, `base-uri`, `object-src` and `form-action` are enforced until real wallets are checked.
- Base/BNB sells still approve the KyberSwap router for an unlimited amount (one approval per
  coin instead of one per sell); the router is now pinned, which is what made that risky.
- Banned accounts can still sign in; the ban hides them and blocks profile edits.


## Second pass (17 Dec 2026)

Found while attacking a local build (sign-in, API, webhooks, abuse, money paths), and fixed:

| Area | Problem | Fix |
| --- | --- | --- |
| Paper ledger | A sell read the position, then paid out and reduced it in separate statements. Two sells sent at the same moment (two tabs, a script) could both be paid for the same coins. The weekly contest book had the same pattern. | The sold part is taken in one statement (`delete ... returning` / `update ... returning`), so only one of two simultaneous sells gets the coins. |
| Accounts | Passwords like `Password123` were allowed. | `password-policy-core.ts`: common-password and keyboard-run blocklist plus "not built from your email", enforced server-side on sign-up, change password and admin reset links. |
| Accounts | No way to see where an account is signed in, or what happened to it. | `security_events` (migration 0040): sign-ups, sign-ins, wrong passwords on a real account, password and 2FA changes, shown with the signed-in devices list (and per-device sign-out) in Settings > Account > Security. Kept 90 days, addresses shown masked. |
| Sign-in | Every attempt counted toward the per-email cap, including successful ones, so ten logins in 15 minutes locked out the owner. | A good sign-in clears the counter. |
| Delete account | The password check on the delete form had no attempt limit. | 5 tries per 15 minutes, counted like sign-in. |
| Wallet history | Any member can save any public address and the history is shared per address, so one person could rescan a wallet again and again and burn the RPC. | One rescan per wallet every 15 minutes (kept in `safety_checks`, key `rescan:<address>`). |
| Jupiter relay | A request with no `Sec-Fetch-Site` header was let through, so a plain script could spend the Jupiter key (bounded by the rate limit). | Needs `Sec-Fetch-Site: same-origin`, or an `Origin` / `Referer` on our own host. 10 s timeout upstream. |
| Crash reports | Posting endless distinct messages could grow `client_errors` without bound. | Capped at 5,000 kinds; known ones keep counting. |

Public-endpoint limits are still per server instance; the Vercel Firewall rule above is what makes
them global.

## Third pass (17 Dec 2026, polish)

| Area | Problem | Fix |
| --- | --- | --- |
| Sign-in lockout | Ten wrong tries for an email, from anywhere, locked that account for 15 minutes, so a stranger could keep someone locked out. | Two counters (`signInBlock` in `security-core.ts`): 10 tries per email + network (an IPv6 /64 is one network) locks only the guesser's network; 50 per email from everywhere stops spread-out guessing, and networks where the account signed in during the last 30 days (from `security_events`) skip that one. A good sign-in, including the two-step code, clears both. |
| Contest | Paper fills have no slippage, so a contest entrant could "buy" $10,000 of a coin with a $2,000 pool at the quoted price. | Contest book only: a coin's position may cost at most 5% of its pool liquidity (`contestBuyRoom`); the main paper book is unchanged. Unknown liquidity means no cap. |
| Headers | No `script-src` policy, nothing stopped a form posting off-site. | `form-action 'self'` enforced. The full policy (scripts from this site + Vercel Analytics only) is sent as `Content-Security-Policy-Report-Only`; violations land in the admin Errors desk as source `csp` (grouped by directive + host, extensions ignored). After a week with real Phantom / Solflare / Backpack swaps and no reports, copy `CSP_REPORT_ONLY` in `vite.config.ts` into the enforced header. |
| Accessibility | Coin rows, Hot cards, trader rows, search results and Pulse rows were buttons with buttons inside (star, copy, follow, safety badge), which screen readers can't operate. | The row's main action is a stretched `RowButton` (controls.tsx); the other controls sit above it. |

## Reporting a vulnerability

Please do not open a public issue for a security problem. Use GitHub's private
[vulnerability reporting](https://github.com/ohhjwl/memetrack/security/advisories/new) on this
repository, with steps to reproduce. I will reply as soon as I can and credit you if you like.

Most useful reports: anything that lets one account touch another's data, skip a rate limit or the
admin check, trick the swap pre-sign check into approving a bad transaction, or leak a secret.
Out of scope: findings that need a stolen device or wallet, social engineering, and automated
scanner output with no demonstrated impact.

## Open source audit (December 2026)

The repository is public, so the full git history (198 commits at the time) was searched for
secrets before the open-source release:

- No payment, database, Telegram, push, Stripe, GitHub or cloud keys, private keys or filled-in `.env`
  files were ever committed. Matches for `sk_live_`, `whsec_` and `postgresql://` are documentation
  text or test placeholders (`sk_live_secret999`, `u:p@ep-x.neon.tech`).
- **One finding:** the old Grok-generated code hard-coded `PREVIEW_CLIENT_SECRET`, an OAuth client
  secret for the third-party Grok auth broker's preview client (`src/lib/auth/preview.ts`, commits
  5b237fc to 37024ca; it also sits inside the old release zip). MemeTrack no longer uses that sign-in
  path (email and password only), and the secret belongs to the broker, not to MemeTrack. Treat it as
  public and burned. It is still in the git history; rewriting history is the owner's call.
- Every Solana and 0x address in the source is a well-known public program or token (wrapped SOL,
  USDC, USDT, BONK, token programs, KyberSwap's router) or a made-up address inside a test. The
  fee and payment wallets are read from environment variables (`VITE_JUPITER_FEE_WALLET`,
  `VITE_EVM_FEE_WALLET`, `PAYMENTS_SOL_WALLET`), never written in code.
- Two old release zips (`memetrack-release-v2.zip`, `-v3.zip`) sat in the repo root. They held a full
  copy of the source at the time (their only env file was a blank `.env.example`) and were removed
  from the tree; they stay in the history.
- Commit metadata carries the owner's personal email. That is normal for git, but anyone who wants
  to avoid it on future commits can use their GitHub `noreply` address.

If a secret ever is committed: rotate it first (the key is burned the moment it is public), then
remove it from the code.
