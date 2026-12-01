import { getSql } from "@/lib/db";
import { env } from "@/lib/env.server";
import { TERMS } from "@/lib/pricing";
import type {
  PlanTierRow,
  RefundRow,
  Revenue,
  RevenueBucket,
  RevenueRange,
  SwapFeeInfo,
} from "@/lib/revenue";

const DAY = 86_400_000;
const WSOL = "So11111111111111111111111111111111111111112";
const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const ATA_PROGRAM = "ATokenGPvbdGVxr1b2hYdzhyTpY1vzt1vgzFZGU88o8L";
/** How many fee-account transactions are opened to add up the fee. Public RPCs rate limit hard. */
const FEE_TX_READ = 60;

type Bucket = "day" | "week" | "month";

function startOfDay(d: Date) {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}
function startOfWeek(d: Date) {
  const day = startOfDay(d);
  const back = (day.getUTCDay() + 6) % 7; // Monday start
  return new Date(day.getTime() - back * DAY);
}
function startOfMonth(d: Date) {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
}
function floorTo(bucket: Bucket, d: Date) {
  return bucket === "day" ? startOfDay(d) : bucket === "week" ? startOfWeek(d) : startOfMonth(d);
}
function next(bucket: Bucket, d: Date) {
  if (bucket === "day") return new Date(d.getTime() + DAY);
  if (bucket === "week") return new Date(d.getTime() + 7 * DAY);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
}
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function label(bucket: Bucket, d: Date) {
  if (bucket === "month")
    return `${MONTHS[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}`;
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

function date(value: unknown): Date {
  return value instanceof Date ? value : new Date(String(value));
}
function money(n: number) {
  return Math.round(n * 100) / 100;
}

export async function buildRevenue(range: RevenueRange): Promise<Revenue> {
  const sql = await getSql();
  const now = new Date();

  const firstRows = await sql<{ first: unknown }>`select min("createdAt") as first from "user"`;
  const first = firstRows[0]?.first ? date(firstRows[0].first) : now;

  let bucket: Bucket;
  let since: Date;
  if (range === "30d") {
    bucket = "day";
    since = new Date(startOfDay(now).getTime() - 29 * DAY);
  } else if (range === "90d") {
    bucket = "week";
    since = new Date(startOfWeek(now).getTime() - 12 * 7 * DAY);
  } else if (range === "12m") {
    bucket = "month";
    since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1));
  } else {
    bucket = "month";
    since = startOfMonth(first < now ? first : now);
  }

  const buckets: RevenueBucket[] = [];
  const index = new Map<number, RevenueBucket>();
  for (let at = since; at <= now; at = next(bucket, at)) {
    const row = {
      at: at.toISOString(),
      label: label(bucket, at),
      signups: 0,
      card: 0,
      sol: 0,
      usdc: 0,
    };
    buckets.push(row);
    index.set(at.getTime(), row);
  }
  const slot = (d: Date) => index.get(floorTo(bucket, d).getTime());

  const sinceIso = since.toISOString();
  const [userCount, signupRows, payRows, allTime, tierRows, paidRows, checkoutRows, recentRows] =
    await Promise.all([
      sql<{ n: number }>`select count(*)::int as n from "user"`,
      sql<{
        created_at: unknown;
      }>`select "createdAt" as created_at from "user" where "createdAt" >= ${sinceIso}`,
      sql<{ user_id: string; provider: string; amount_usd: string | number; created_at: unknown }>`
      select user_id, provider, amount_usd, created_at from payments where created_at >= ${sinceIso}
    `,
      sql<{
        total: string | number | null;
      }>`select coalesce(sum(amount_usd), 0) as total from payments`,
      sql<{ plan: string; source: string; n: number }>`
      select case when p.learn_grant then 'unlimited' else p.plan end as plan,
        case when p.plan_expires_at is null then 'manual' when p.plan_source = 'stripe' then 'card' else 'crypto' end as source,
        count(*)::int as n
      from profiles p
      where p.role <> 'admin'
        and (p.learn_grant or p.plan <> 'free')
        and (p.plan_expires_at is null or p.plan_expires_at > now())
        -- Free days earned from referrals are not a paid plan.
        and (p.learn_grant or p.plan_source is distinct from 'referral')
      group by 1, 2
    `,
      sql<{
        user_id: string;
        plan_expires_at: unknown;
        stripe_subscription_id: string;
        term: string | null;
        amount_usd: string | number | null;
      }>`
      select p.user_id, p.plan_expires_at, p.stripe_subscription_id, last.term, last.amount_usd
      from profiles p
      left join lateral (
        select term, amount_usd from payments where user_id = p.user_id order by created_at desc limit 1
      ) last on true
      where p.role <> 'admin' and p.plan <> 'free' and p.plan_expires_at > now() and p.plan_source is distinct from 'referral'
    `,
      sql<{ status: string; n: number }>`
      select status, count(*)::int as n from crypto_checkouts where created_at >= ${sinceIso} group by status
    `,
      sql<{
        ref: string;
        name: string | null;
        email: string | null;
        provider: string;
        plan: string;
        term: string;
        amount_usd: string | number;
        amount_native: string;
        currency: string;
        created_at: unknown;
      }>`
      select pay.ref, u.name, u.email, pay.provider, pay.plan, pay.term, pay.amount_usd, pay.amount_native, pay.currency, pay.created_at
      from payments pay left join "user" u on u.id = pay.user_id
      order by pay.created_at desc limit 12
    `,
    ]);

  for (const row of signupRows) {
    const b = slot(date(row.created_at));
    if (b) b.signups += 1;
  }

  const totals = { card: 0, sol: 0, usdc: 0 };
  const payers = new Set<string>();
  for (const row of payRows) {
    const amount = Number(row.amount_usd) || 0;
    const key = row.provider === "stripe" ? "card" : row.provider === "usdc" ? "usdc" : "sol";
    totals[key] += amount;
    payers.add(row.user_id);
    const b = slot(date(row.created_at));
    if (b) b[key] = money(b[key] + amount);
  }

  const order = ["starter", "desk", "unlimited"];
  const tiers = new Map<string, PlanTierRow>(
    order.map((plan) => [plan, { plan, card: 0, crypto: 0, manual: 0 }]),
  );
  for (const row of tierRows) {
    const tier = tiers.get(row.plan) ?? { plan: row.plan, card: 0, crypto: 0, manual: 0 };
    tier[row.source as "card" | "crypto" | "manual"] += row.n;
    tiers.set(row.plan, tier);
  }
  const plans = [...tiers.values()];
  const activePaid = plans.reduce((n, t) => n + t.card + t.crypto, 0);
  const activeManual = plans.reduce((n, t) => n + t.manual, 0);

  let runRate = 0;
  let renewingCard = 0;
  let expiringSoon = 0;
  for (const row of paidRows) {
    const months = TERMS.find((t) => t.id === row.term)?.months ?? 1;
    runRate += (Number(row.amount_usd) || 0) / months;
    if (row.stripe_subscription_id) renewingCard += 1;
    else if (date(row.plan_expires_at).getTime() - now.getTime() < 7 * DAY) expiringSoon += 1;
  }

  const checkouts = { started: 0, paid: 0, expired: 0, open: 0 };
  for (const row of checkoutRows) {
    checkouts.started += row.n;
    if (row.status === "paid") checkouts.paid += row.n;
    else if (row.status === "expired") checkouts.expired += row.n;
    else checkouts.open += row.n;
  }

  const [refunds, swapFee] = await Promise.all([
    readRefunds(range === "all" ? null : since),
    withTimeout(readSwapFee(since), 20_000, (): SwapFeeInfo => ({
      state: "error",
      wallet: feeWallet(),
      account: "",
      reason: "The Solana network took too long to answer.",
    })),
  ]);

  return {
    range,
    bucket,
    since: sinceIso,
    buckets,
    totals: {
      users: userCount[0]?.n ?? 0,
      signups: signupRows.length,
      gross: money(totals.card + totals.sol + totals.usdc),
      card: money(totals.card),
      sol: money(totals.sol),
      usdc: money(totals.usdc),
      payments: payRows.length,
      payingUsers: payers.size,
      allTimeGross: money(Number(allTime[0]?.total) || 0),
    },
    plans,
    activePaid,
    activeManual,
    runRate: money(runRate),
    renewingCard,
    expiringSoon,
    checkouts,
    recent: recentRows.map((row) => ({
      ref: row.ref,
      at: date(row.created_at).toISOString(),
      who: row.name || row.email || "Deleted account",
      provider: row.provider,
      plan: row.plan,
      term: row.term,
      amountUsd: Number(row.amount_usd) || 0,
      amountNative: row.amount_native,
      currency: row.currency,
    })),
    refunds,
    swapFee,
  };
}

function withTimeout<T>(work: Promise<T>, ms: number, fallback: () => T): Promise<T> {
  return Promise.race([
    work,
    new Promise<T>((resolve) => setTimeout(() => resolve(fallback()), ms)),
  ]);
}

type Json = Record<string, unknown>;

async function readRefunds(since: Date | null): Promise<Revenue["refunds"]> {
  const { stripe, stripeReady } = await import("./stripe.server");
  if (!stripeReady())
    return {
      state: "off",
      reason: "Card payments are not set up, so there are no card refunds to show.",
    };
  try {
    const body = await stripe("GET", "refunds", {
      limit: 100,
      "created[gte]": since ? Math.floor(since.getTime() / 1000) : undefined,
      "expand[]": "data.charge",
    });
    const list = (body.data as Json[] | undefined) ?? [];
    const customers = [
      ...new Set(
        list
          .map((r) =>
            String(((r.charge as Json | undefined)?.customer as string | undefined) ?? ""),
          )
          .filter(Boolean),
      ),
    ];
    const names = new Map<string, string>();
    if (customers.length > 0) {
      const sql = await getSql();
      const rows = await sql<{
        stripe_customer_id: string;
        name: string | null;
        email: string | null;
      }>`
        select p.stripe_customer_id, u.name, u.email from profiles p join "user" u on u.id = p.user_id
        where p.stripe_customer_id <> ''
      `;
      for (const row of rows)
        if (customers.includes(row.stripe_customer_id))
          names.set(row.stripe_customer_id, row.name || row.email || "");
    }
    const rows: RefundRow[] = list.map((r) => {
      const charge = (r.charge as Json | undefined) ?? {};
      const billing = (charge.billing_details as Json | undefined) ?? {};
      const customer = String(charge.customer ?? "");
      return {
        id: String(r.id ?? ""),
        at: new Date(Number(r.created ?? 0) * 1000).toISOString(),
        amountUsd: (Number(r.amount) || 0) / 100,
        status: String(r.status ?? ""),
        who: names.get(customer) || String(billing.email ?? "") || "Card customer",
        reason: String(r.reason ?? ""),
      };
    });
    const counted = rows.filter((r) => r.status === "succeeded" || r.status === "pending");
    return {
      state: "ready",
      total: money(counted.reduce((n, r) => n + r.amountUsd, 0)),
      count: counted.length,
      capped: body.has_more === true,
      rows: rows.slice(0, 20),
    };
  } catch (err) {
    return {
      state: "error",
      reason: err instanceof Error ? err.message : "Stripe did not answer.",
    };
  }
}

function feeWallet() {
  return (
    env("VITE_JUPITER_FEE_WALLET") ||
    env("VITE_JUPITER_FEE_ACCOUNT") ||
    String(
      import.meta.env.VITE_JUPITER_FEE_WALLET ?? import.meta.env.VITE_JUPITER_FEE_ACCOUNT ?? "",
    ).trim()
  );
}

type ParsedToken = {
  mint?: string;
  owner?: string;
  tokenAmount?: { uiAmount?: number | null; amount?: string };
};
type AccountValue = {
  owner?: string;
  data?: { parsed?: { type?: string; info?: ParsedToken } } | unknown[];
} | null;

function tokenInfo(acc: AccountValue): ParsedToken | null {
  if (!acc || acc.owner !== TOKEN_PROGRAM || Array.isArray(acc.data)) return null;
  const parsed = (acc.data as { parsed?: { type?: string; info?: ParsedToken } } | undefined)
    ?.parsed;
  return parsed?.type === "account" ? (parsed.info ?? null) : null;
}

async function readSwapFee(since: Date): Promise<SwapFeeInfo> {
  const { SWAP_FEE_BPS } = await import("@/lib/swap-fee");
  if (SWAP_FEE_BPS <= 0)
    return {
      state: "off",
      reason: "The swap fee is set to 0 (VITE_SWAP_FEE_BPS), so swaps carry no fee.",
    };
  const wallet = feeWallet();
  if (!wallet)
    return {
      state: "off",
      reason: "No fee wallet is set (VITE_JUPITER_FEE_WALLET), so swaps carry no fee.",
    };
  const { rpc, solPriceUsd } = await import("./solana.server");
  let account = "";
  try {
    const { PublicKey } = await import("@solana/web3.js");
    const owner = new PublicKey(wallet);
    const [ata] = await PublicKey.findProgramAddress(
      [owner.toBytes(), new PublicKey(TOKEN_PROGRAM).toBytes(), new PublicKey(WSOL).toBytes()],
      new PublicKey(ATA_PROGRAM),
    );
    account = ata.toBase58();
  } catch {
    return {
      state: "error",
      wallet,
      account: "",
      reason: "The fee wallet setting is not a Solana address.",
    };
  }
  try {
    const opts = { encoding: "jsonParsed", commitment: "confirmed" };
    // The setting may already be the wrapped SOL account itself.
    const direct = tokenInfo(
      (await rpc<{ value: AccountValue }>("getAccountInfo", [wallet, opts])).value,
    );
    let info: ParsedToken | null;
    if (direct?.mint === WSOL) {
      account = wallet;
      info = direct;
    } else {
      info = tokenInfo(
        (await rpc<{ value: AccountValue }>("getAccountInfo", [account, opts])).value,
      );
    }
    if (!info || info.mint !== WSOL) return { state: "missing", wallet, account };
    const balanceSol = Number(info.tokenAmount?.uiAmount ?? 0) || 0;

    // Every fee is a transfer into this account, so its transaction list is the fee log.
    const floor = Math.floor(since.getTime() / 1000);
    const sigs: string[] = [];
    let before: string | undefined;
    let capped = false;
    for (let page = 0; page < 3; page += 1) {
      const batch = await rpc<{ signature: string; blockTime: number | null; err: unknown }[]>(
        "getSignaturesForAddress",
        [account, { limit: 1000, before, commitment: "confirmed" }],
      );
      const inRange = batch.filter((s) => (s.blockTime ?? 0) >= floor);
      sigs.push(...inRange.filter((s) => !s.err).map((s) => s.signature));
      if (batch.length < 1000 || inRange.length < batch.length) break;
      before = batch[batch.length - 1]?.signature;
      if (page === 2) capped = true;
    }
    const read = sigs.slice(0, FEE_TX_READ);
    if (sigs.length > read.length) capped = true;

    let deposits = 0;
    let collected = 0;
    for (let i = 0; i < read.length; i += 6) {
      const txs = await Promise.all(
        read.slice(i, i + 6).map((sig) =>
          rpc<{
            meta?: { preTokenBalances?: TokenBal[]; postTokenBalances?: TokenBal[] } | null;
            transaction?: { message?: { accountKeys?: ({ pubkey?: string } | string)[] } };
          } | null>("getTransaction", [
            sig,
            { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "confirmed" },
          ]).catch(() => null),
        ),
      );
      for (const tx of txs) {
        const keys = tx?.transaction?.message?.accountKeys ?? [];
        const idx = keys.findIndex((k) => (typeof k === "string" ? k : k.pubkey) === account);
        if (idx < 0) continue;
        const pre = amountAt(tx?.meta?.preTokenBalances, idx);
        const post = amountAt(tx?.meta?.postTokenBalances, idx);
        if (post > pre) {
          deposits += 1;
          collected += post - pre;
        }
      }
    }
    const solUsd = await solPriceUsd().catch(() => 0);
    return {
      state: "ready",
      wallet,
      account,
      balanceSol,
      transactions: sigs.length,
      deposits,
      collectedSol: collected,
      capped,
      solUsd,
    };
  } catch (err) {
    return {
      state: "error",
      wallet,
      account,
      reason: err instanceof Error ? err.message : "Solana RPC did not answer.",
    };
  }
}

type TokenBal = { accountIndex: number; uiTokenAmount?: { uiAmount?: number | null } };
function amountAt(list: TokenBal[] | undefined, index: number) {
  return Number(list?.find((b) => b.accountIndex === index)?.uiTokenAmount?.uiAmount ?? 0) || 0;
}
