/**
 * Launch readiness rules (pure, tests in readiness-core.test.ts). The admin desk "Launch" tab
 * shows one row per check. Values of secrets never leave the server: a check only says whether
 * a value is set and looks right.
 */

import { isFromAddress } from "./email/email-core.ts";

export type Level = "ok" | "warn" | "fail" | "info";
export type Group = "Core" | "Money" | "Alerts" | "Data" | "Legal";

export type Check = {
  id: string;
  group: Group;
  label: string;
  level: Level;
  /** What was found, in plain words. */
  detail: string;
  /** What to do about it, when something is off. */
  fix?: string;
};

export type Env = Record<string, string | undefined>;

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const EVM = /^0x[0-9a-fA-F]{40}$/;

function val(env: Env, key: string): string {
  return (env[key] ?? "").trim();
}

export function isSolanaAddress(text: string): boolean {
  return BASE58.test(text);
}

export function isEvmAddress(text: string): boolean {
  return EVM.test(text);
}

/** Env-only checks. `origin` is the origin the request came in on (for the BETTER_AUTH_URL match). */
export function envChecks(env: Env, origin = ""): Check[] {
  const out: Check[] = [];
  const add = (c: Check) => out.push(c);

  // Core
  const db = val(env, "DATABASE_URL");
  add(
    db
      ? /^postgres(ql)?:\/\//.test(db)
        ? { id: "db-url", group: "Core", label: "Database", level: "ok", detail: "DATABASE_URL is set." }
        : { id: "db-url", group: "Core", label: "Database", level: "fail", detail: "DATABASE_URL doesn't start with postgresql://.", fix: "Paste the Neon connection string into DATABASE_URL." }
      : { id: "db-url", group: "Core", label: "Database", level: "fail", detail: "DATABASE_URL is not set, so accounts live in a throwaway database.", fix: "Add the Neon connection string as DATABASE_URL in Vercel." },
  );

  const secret = val(env, "BETTER_AUTH_SECRET");
  add(
    secret.length >= 32
      ? { id: "auth-secret", group: "Core", label: "Sign-in secret", level: "ok", detail: "BETTER_AUTH_SECRET is set." }
      : {
          id: "auth-secret",
          group: "Core",
          label: "Sign-in secret",
          level: "fail",
          detail: secret ? "BETTER_AUTH_SECRET is shorter than 32 characters." : "BETTER_AUTH_SECRET is not set.",
          fix: "Set BETTER_AUTH_SECRET to 32+ random characters (Secret type), then redeploy.",
        },
  );

  const authUrl = val(env, "BETTER_AUTH_URL");
  const host = origin.replace(/\/+$/, "");
  if (!authUrl) {
    add({ id: "auth-url", group: "Core", label: "Site address", level: "fail", detail: "BETTER_AUTH_URL is not set.", fix: "Set BETTER_AUTH_URL to https://www.memetrack.lol (no trailing slash)." });
  } else if (authUrl.endsWith("/")) {
    add({ id: "auth-url", group: "Core", label: "Site address", level: "fail", detail: "BETTER_AUTH_URL ends with a slash.", fix: "Remove the trailing slash." });
  } else if (!authUrl.startsWith("https://")) {
    add({ id: "auth-url", group: "Core", label: "Site address", level: "warn", detail: `BETTER_AUTH_URL is ${authUrl}, not https.`, fix: "Use the https:// address of the live site." });
  } else if (/\.vercel\.app$/i.test(authUrl)) {
    add({ id: "auth-url", group: "Core", label: "Site address", level: "warn", detail: "BETTER_AUTH_URL is a .vercel.app address; sign-in fails on the real domain.", fix: "Set it to https://www.memetrack.lol." });
  } else if (host && /^https:\/\//.test(host) && host !== authUrl && !/\.vercel\.app$/i.test(host)) {
    add({ id: "auth-url", group: "Core", label: "Site address", level: "warn", detail: `BETTER_AUTH_URL is ${authUrl} but this page was opened on ${host}. Sign-in only works on one of them.`, fix: "Redirect the other address to BETTER_AUTH_URL in Vercel Domains." });
  } else {
    add({ id: "auth-url", group: "Core", label: "Site address", level: "ok", detail: `BETTER_AUTH_URL is ${authUrl}.` });
  }

  add(
    val(env, "VITE_AUTH_ENABLED") === "true"
      ? { id: "auth-on", group: "Core", label: "Accounts switched on", level: "ok", detail: "VITE_AUTH_ENABLED is true." }
      : { id: "auth-on", group: "Core", label: "Accounts switched on", level: "fail", detail: "VITE_AUTH_ENABLED is not true.", fix: "Set VITE_AUTH_ENABLED=true and redeploy." },
  );

  const mailKey = val(env, "RESEND_API_KEY");
  const mailFrom = val(env, "EMAIL_FROM");
  if (!mailKey && !mailFrom) {
    add({ id: "email", group: "Core", label: "Password reset emails", level: "warn", detail: "Off, so people who forget their password have to message you.", fix: "Follow EMAIL-SETUP.md: verify memetrack.lol in Resend, then add RESEND_API_KEY and EMAIL_FROM in Vercel and redeploy." });
  } else if (!mailKey || !mailFrom) {
    add({ id: "email", group: "Core", label: "Password reset emails", level: "fail", detail: `${mailKey ? "EMAIL_FROM" : "RESEND_API_KEY"} is missing, so nothing is sent.`, fix: "Both RESEND_API_KEY and EMAIL_FROM are needed. Redeploy after adding them." });
  } else if (!mailKey.startsWith("re_")) {
    add({ id: "email", group: "Core", label: "Password reset emails", level: "fail", detail: "RESEND_API_KEY doesn't look like a Resend key.", fix: "Paste the key that starts with re_." });
  } else if (!isFromAddress(mailFrom)) {
    add({ id: "email", group: "Core", label: "Password reset emails", level: "fail", detail: "EMAIL_FROM isn't an email address.", fix: "Use: MemeTrack <hello@memetrack.lol>" });
  } else {
    add({ id: "email", group: "Core", label: "Password reset emails", level: "ok", detail: "Resend is set up. Send yourself a test to be sure." });
  }

  // Money
  const feeBpsRaw = val(env, "VITE_SWAP_FEE_BPS");
  const feeOff = feeBpsRaw !== "" && Number(feeBpsRaw) === 0;
  const feeWallet = val(env, "VITE_JUPITER_FEE_WALLET") || val(env, "VITE_JUPITER_FEE_ACCOUNT");
  if (feeOff) {
    add({ id: "fee-wallet", group: "Money", label: "Solana swap fee", level: "info", detail: "VITE_SWAP_FEE_BPS is 0, so no swap fee is charged." });
  } else if (!feeWallet) {
    add({ id: "fee-wallet", group: "Money", label: "Solana swap fee", level: "fail", detail: "VITE_JUPITER_FEE_WALLET is not set, so Solana swaps earn nothing and SOL/USDC plan checkout is off.", fix: "Set VITE_JUPITER_FEE_WALLET (Config type) to your public Solana wallet and redeploy." });
  } else if (!isSolanaAddress(feeWallet)) {
    add({ id: "fee-wallet", group: "Money", label: "Solana swap fee", level: "fail", detail: "VITE_JUPITER_FEE_WALLET doesn't look like a Solana address.", fix: "Paste the public wallet address (32–44 letters and digits)." });
  } else {
    add({ id: "fee-wallet", group: "Money", label: "Solana swap fee", level: "ok", detail: `Fee wallet ${short(feeWallet)}. The fee account check below confirms it can receive.` });
  }

  const evm = val(env, "VITE_EVM_FEE_WALLET");
  if (feeOff) {
    add({ id: "evm-fee", group: "Money", label: "Base / BNB swap fee", level: "info", detail: "Swap fee is off." });
  } else if (!evm) {
    add({ id: "evm-fee", group: "Money", label: "Base / BNB swap fee", level: "warn", detail: "VITE_EVM_FEE_WALLET is not set, so Base and BNB wallet swaps stay hidden.", fix: "Set VITE_EVM_FEE_WALLET (Config type) to your public 0x wallet and redeploy." });
  } else if (!isEvmAddress(evm)) {
    add({ id: "evm-fee", group: "Money", label: "Base / BNB swap fee", level: "fail", detail: "VITE_EVM_FEE_WALLET isn't a 0x address.", fix: "Paste a 0x… address with 40 hex characters." });
  } else {
    add({ id: "evm-fee", group: "Money", label: "Base / BNB swap fee", level: "ok", detail: `Fee wallet ${short(evm)}.` });
  }

  const stripe = val(env, "STRIPE_SECRET_KEY");
  const hook = val(env, "STRIPE_WEBHOOK_SECRET");
  if (!stripe) {
    add({ id: "stripe", group: "Money", label: "Card payments", level: "warn", detail: "STRIPE_SECRET_KEY is not set, so plans sell for SOL/USDC only.", fix: "Add STRIPE_SECRET_KEY (sk_live_…) and STRIPE_WEBHOOK_SECRET if you want card checkout." });
  } else if (!/^(sk|rk)_(live|test)_/.test(stripe)) {
    add({ id: "stripe", group: "Money", label: "Card payments", level: "fail", detail: "STRIPE_SECRET_KEY doesn't look like a Stripe secret key.", fix: "Use the sk_live_… key from the Stripe dashboard." });
  } else if (!hook.startsWith("whsec_")) {
    add({ id: "stripe", group: "Money", label: "Card payments", level: "fail", detail: "Stripe key is set but STRIPE_WEBHOOK_SECRET is missing, so paid plans never activate.", fix: "Create the webhook /api/stripe/webhook in Stripe and paste its whsec_… secret." });
  } else if (/_test_/.test(stripe)) {
    add({ id: "stripe", group: "Money", label: "Card payments", level: "warn", detail: "Stripe is in test mode: cards are not charged.", fix: "Swap in the sk_live_ key and the live webhook secret before launch." });
  } else {
    add({ id: "stripe", group: "Money", label: "Card payments", level: "ok", detail: "Stripe live key and webhook secret are set." });
  }

  const payWallet = val(env, "PAYMENTS_SOL_WALLET");
  if (payWallet && !isSolanaAddress(payWallet)) {
    add({ id: "pay-wallet", group: "Money", label: "SOL/USDC plan payments", level: "fail", detail: "PAYMENTS_SOL_WALLET doesn't look like a Solana address.", fix: "Fix or remove it (the fee wallet is used when it's unset)." });
  } else {
    add({ id: "pay-wallet", group: "Money", label: "SOL/USDC plan payments", level: payWallet || feeWallet ? "ok" : "warn", detail: payWallet ? `Paid to ${short(payWallet)}.` : feeWallet ? "Paid to the fee wallet." : "No wallet to receive plan payments.", fix: payWallet || feeWallet ? undefined : "Set PAYMENTS_SOL_WALLET or the fee wallet." });
  }

  // Alerts
  const vapid = Boolean(val(env, "VAPID_PUBLIC_KEY") && val(env, "VAPID_PRIVATE_KEY"));
  add(
    vapid
      ? { id: "push", group: "Alerts", label: "Web push", level: "ok", detail: "VAPID keys are set." }
      : { id: "push", group: "Alerts", label: "Web push", level: "warn", detail: "VAPID keys are missing, so phone/browser alerts are off.", fix: "Run npx web-push generate-vapid-keys and add both keys." },
  );
  const cron = val(env, "CRON_SECRET");
  add(
    cron.length >= 16
      ? { id: "cron-secret", group: "Alerts", label: "Scheduler secret", level: "ok", detail: "CRON_SECRET is set." }
      : { id: "cron-secret", group: "Alerts", label: "Scheduler secret", level: cron ? "warn" : "fail", detail: cron ? "CRON_SECRET is short and easy to guess." : "CRON_SECRET is not set, so /api/alerts/run can't be called safely.", fix: "Set CRON_SECRET to a long random string and use it in the cron-job.org call." },
  );
  add(
    val(env, "TELEGRAM_BOT_TOKEN")
      ? { id: "telegram", group: "Alerts", label: "Telegram bot", level: "ok", detail: "TELEGRAM_BOT_TOKEN is set." }
      : { id: "telegram", group: "Alerts", label: "Telegram bot", level: "info", detail: "Telegram alerts are off (optional)." },
  );

  // Data
  add(
    val(env, "SOLANA_RPC_URL")
      ? { id: "rpc", group: "Data", label: "Solana RPC", level: "ok", detail: "A paid RPC is set." }
      : { id: "rpc", group: "Data", label: "Solana RPC", level: "warn", detail: "Using public Solana RPCs. They rate limit under load (wallet history, payments, rug watch).", fix: "Add a paid SOLANA_RPC_URL (Helius, Triton, QuickNode free tiers work) before launch traffic." },
  );
  add(
    val(env, "JUPITER_API_KEY")
      ? { id: "jup-key", group: "Data", label: "Jupiter API key", level: "ok", detail: "Swaps go through the keyed relay first." }
      : { id: "jup-key", group: "Data", label: "Jupiter API key", level: "info", detail: "No Jupiter key; swaps use the free lite API (optional)." },
  );
  add(
    val(env, "SOLANA_TRACKER_API_KEY")
      ? { id: "st-key", group: "Data", label: "Axiom board", level: "ok", detail: "SOLANA_TRACKER_API_KEY is set." }
      : { id: "st-key", group: "Data", label: "Axiom board", level: "info", detail: "The Axiom tab says it needs a key (optional)." },
  );
  add(
    val(env, "COPYTOP_API_KEY")
      ? { id: "copytop-key", group: "Data", label: "Copy pump.fun / Fomo traders", level: "ok", detail: "COPYTOP_API_KEY is set. The Copy view shows whether the feed is live." }
      : { id: "copytop-key", group: "Data", label: "Copy pump.fun / Fomo traders", level: "info", detail: "Off: COPYTOP_API_KEY is not set. Copying by wallet still works.", fix: "Get a key at copy.top/account#api and add it as COPYTOP_API_KEY (Secret, Production). copy.top's free key is for personal use and testing; a site other people use needs its paid plan (copy.top/api)." },
  );

  return out;
}

/** Legal page placeholders still in the code. */
export function legalChecks(legal: { operator: string; governingLaw: string; contactEmail: string }): Check[] {
  const placeholder = /operator of MemeTrack|where the operator lives/i;
  const missing: string[] = [];
  if (!legal.operator || placeholder.test(legal.operator)) missing.push("who runs the site");
  if (!legal.governingLaw || placeholder.test(legal.governingLaw)) missing.push("governing law");
  if (!legal.contactEmail) missing.push("contact email");
  return [
    missing.length
      ? { id: "legal", group: "Legal", label: "Terms and Privacy details", level: "warn", detail: `Still placeholders: ${missing.join(", ")}.`, fix: "Send the operator name, governing law and a contact email so they can be filled into the legal pages." }
      : { id: "legal", group: "Legal", label: "Terms and Privacy details", level: "ok", detail: "Operator, governing law and contact email are filled in." },
  ];
}

/** Alerts runner freshness from `alert_state.last_run`. */
export function runnerCheck(lastRunIso: string | null, now: number): Check {
  if (!lastRunIso) {
    return { id: "runner", group: "Alerts", label: "Alerts scheduler", level: "fail", detail: "/api/alerts/run has never run. Alerts, paper orders, contests, copy trades and snipers don't run without it.", fix: "On cron-job.org, call https://www.memetrack.lol/api/alerts/run every minute with Authorization: Bearer <CRON_SECRET>." };
  }
  const t = Date.parse(lastRunIso);
  const mins = Number.isFinite(t) ? Math.max(0, Math.round((now - t) / 60_000)) : Infinity;
  if (mins <= 10) return { id: "runner", group: "Alerts", label: "Alerts scheduler", level: "ok", detail: `Last run ${mins <= 1 ? "just now" : `${mins} min ago`}.` };
  return {
    id: "runner",
    group: "Alerts",
    label: "Alerts scheduler",
    level: mins <= 35 ? "warn" : "fail",
    detail: Number.isFinite(mins) ? `Last run ${agoText(mins)} ago. Vercel runs it about every 15 minutes; cron-job.org can run it every minute.` : "Last run time is unreadable.",
    fix: "Check Vercel > Observability > Schedules (alerts-run), and the cron-job.org job if you have one (status, key, schedule).",
  };
}

/** Migrations bundled with this build that the database hasn't recorded yet. */
export function migrationCheck(bundled: string[], applied: string[] | null): Check {
  if (applied === null) return { id: "migrations", group: "Core", label: "Database tables", level: "warn", detail: "Couldn't read the migrations table." };
  const done = new Set(applied);
  const pending = bundled.filter((name) => !done.has(name)).sort();
  if (!pending.length) return { id: "migrations", group: "Core", label: "Database tables", level: "ok", detail: `All ${bundled.length} migrations applied.` };
  return {
    id: "migrations",
    group: "Core",
    label: "Database tables",
    level: "fail",
    detail: `${pending.length} not applied: ${pending.slice(0, 4).join(", ")}${pending.length > 4 ? "…" : ""}.`,
    fix: "Redeploy on Vercel (migrations run during the build) and check the build log for [migrate] errors.",
  };
}

export function summary(checks: Check[]): { ok: number; warn: number; fail: number; info: number; ready: boolean } {
  const count = (level: Level) => checks.filter((c) => c.level === level).length;
  const fail = count("fail");
  return { ok: count("ok"), warn: count("warn"), fail, info: count("info"), ready: fail === 0 };
}

function agoText(mins: number): string {
  if (mins < 120) return `${mins} min`;
  if (mins < 48 * 60) return `${Math.round(mins / 60)} h`;
  return `${Math.round(mins / 1440)} days`;
}

function short(address: string): string {
  return address.length > 12 ? `${address.slice(0, 4)}…${address.slice(-4)}` : address;
}
