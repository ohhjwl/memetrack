/**
 * Server-side alert engine (server-only).
 *
 * `runAlerts()` is called by /api/alerts/run on a schedule. It reads every
 * user who turned on push or Telegram, fetches fresh DexScreener data for the
 * coins they care about, and sends:
 *   - move   : a starred coin moved past the user's % in the chosen window
 *   - target : an armed price / market-cap target was crossed (fires once)
 *   - grad   : a pump.fun coin is close to finishing its bonding curve
 * Every send is recorded in alert_log first, so overlapping runs never send
 * the same alert twice.
 */
import webpush from "web-push";
import { getSql } from "@/lib/db";
import { loadTrending } from "@/lib/market";
import { GRAD_MC_SOL, WINDOW_MS, type MoveWindow, isMoveWindow } from "./shared";

type Pair = {
  chainId: string;
  dexId: string;
  baseToken: { address: string; symbol: string };
  priceUsd?: string;
  marketCap?: number;
  fdv?: number;
  liquidity?: { usd?: number };
  priceChange?: Partial<Record<MoveWindow, number>>;
};

export type Quote = {
  id: string;
  symbol: string;
  dex: string;
  price: number;
  marketCap: number;
  change: Record<MoveWindow, number>;
};

type PrefRow = {
  user_id: string;
  push_on: boolean;
  tg_on: boolean;
  tg_chat_id: string | null;
  watch: unknown;
  move_on: boolean;
  move_pct: string | number;
  move_window: string;
  grad_on: boolean;
  grad_pct: string | number;
  grad_scope: string;
};

type TargetRow = {
  id: string;
  user_id: string;
  token_id: string;
  symbol: string;
  metric: string;
  target: string | number;
  above: boolean;
};

export type Message = { title: string; body: string; tokenId?: string };

const num = (value: unknown) => {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
};

function siteUrl() {
  const raw = process.env.BETTER_AUTH_URL?.trim() || "https://www.memetrack.lol";
  return raw.replace(/\/+$/, "");
}

export function coinLink(tokenId?: string) {
  return tokenId ? `${siteUrl()}/app?coin=${encodeURIComponent(tokenId)}` : `${siteUrl()}/app`;
}

function money(n: number) {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${n.toFixed(0)}`;
}

function priceText(n: number) {
  if (n >= 1) return `$${n.toFixed(4)}`;
  if (n <= 0) return "$0";
  const digits = Math.min(12, Math.max(4, 2 - Math.floor(Math.log10(n)) + 2));
  return `$${n.toFixed(digits)}`;
}

/** Fetch quotes for "chain:address" ids, 30 per DexScreener request. */
export async function fetchQuotes(ids: string[]): Promise<Map<string, Quote>> {
  const byChain = new Map<string, string[]>();
  for (const id of new Set(ids)) {
    const [chain, address] = id.split(":");
    if (!chain || !address) continue;
    const list = byChain.get(chain) ?? [];
    list.push(address);
    byChain.set(chain, list);
  }
  const jobs: Promise<Pair[]>[] = [];
  for (const [chain, addresses] of byChain) {
    for (let i = 0; i < addresses.length; i += 30) {
      const chunk = addresses.slice(i, i + 30).map(encodeURIComponent).join(",");
      jobs.push(
        fetch(`https://api.dexscreener.com/tokens/v1/${encodeURIComponent(chain)}/${chunk}`)
          .then((res) => (res.ok ? (res.json() as Promise<Pair[]>) : []))
          .catch(() => []),
      );
    }
  }
  const best = new Map<string, Pair>();
  for (const pair of (await Promise.all(jobs)).flat()) {
    if (!pair?.baseToken?.address) continue;
    const id = `${pair.chainId}:${pair.baseToken.address}`;
    const prev = best.get(id);
    if (!prev || num(pair.liquidity?.usd) > num(prev.liquidity?.usd)) best.set(id, pair);
  }
  const out = new Map<string, Quote>();
  for (const [id, pair] of best) {
    const price = num(pair.priceUsd);
    if (!(price > 0)) continue;
    out.set(id, {
      id,
      symbol: pair.baseToken.symbol || "?",
      dex: pair.dexId,
      price,
      marketCap: num(pair.marketCap) || num(pair.fdv),
      change: {
        m5: num(pair.priceChange?.m5),
        h1: num(pair.priceChange?.h1),
        h6: num(pair.priceChange?.h6),
        h24: num(pair.priceChange?.h24),
      },
    });
  }
  return out;
}

export async function solUsd(): Promise<number> {
  try {
    const res = await fetch("https://api.exchange.coinbase.com/products/SOL-USD/ticker");
    const data = (await res.json()) as { price?: string };
    return num(data.price);
  } catch {
    return 0;
  }
}

/** Bonding-curve progress (0-100) of a pump.fun coin, estimated from market cap. */
export function gradProgress(marketCap: number, sol: number) {
  if (!(sol > 0) || !(marketCap > 0)) return 0;
  return Math.min(100, (marketCap / (GRAD_MC_SOL * sol)) * 100);
}

function watchIds(value: unknown): string[] {
  const list = Array.isArray(value) ? value : [];
  return list
    .map((item) => (typeof item === "string" ? item : (item as { id?: unknown })?.id))
    .filter((id): id is string => typeof id === "string" && id.includes(":"))
    .slice(0, 200);
}

// ---------------------------------------------------------------- delivery

let vapidReady: boolean | null = null;

export function pushConfigured() {
  return Boolean(process.env.VAPID_PUBLIC_KEY?.trim() && process.env.VAPID_PRIVATE_KEY?.trim());
}

function ensureVapid() {
  if (vapidReady !== null) return vapidReady;
  if (!pushConfigured()) return (vapidReady = false);
  // Push services need an https: or mailto: contact.
  let subject = process.env.VAPID_SUBJECT?.trim() || siteUrl();
  if (!/^(https:|mailto:)/.test(subject)) subject = "https://www.memetrack.lol";
  try {
    webpush.setVapidDetails(subject, process.env.VAPID_PUBLIC_KEY!.trim(), process.env.VAPID_PRIVATE_KEY!.trim());
    return (vapidReady = true);
  } catch (err) {
    console.error("[alerts] VAPID keys are not valid", err);
    return (vapidReady = false);
  }
}

export function telegramConfigured() {
  return Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim());
}

export async function telegram(method: string, payload: Record<string, unknown>) {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) throw new Error("Telegram is not set up");
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: unknown; description?: string };
  if (!data.ok) throw new Error(data.description || `Telegram ${method} failed`);
  return data.result;
}

/** Send one message to every channel the user turned on. Returns how many deliveries succeeded. */
export async function deliver(
  userId: string,
  pref: { push_on: boolean; tg_on: boolean; tg_chat_id: string | null },
  message: Message,
): Promise<number> {
  const sql = await getSql();
  let sent = 0;
  const url = coinLink(message.tokenId);
  if (pref.push_on && ensureVapid()) {
    const subs = await sql<{ endpoint: string; p256dh: string; auth: string }>`
      select endpoint, p256dh, auth from push_subs where user_id = ${userId}
    `;
    const payload = JSON.stringify({ title: message.title, body: message.body, url, tag: message.tokenId });
    await Promise.all(
      subs.map(async (sub) => {
        try {
          await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload, { TTL: 900 });
          sent += 1;
        } catch (err) {
          const status = (err as { statusCode?: number }).statusCode;
          // 404/410: the browser dropped this subscription. Forget it.
          if (status === 404 || status === 410) await sql`delete from push_subs where endpoint = ${sub.endpoint}`;
          else console.error("[alerts] push failed", status ?? err);
        }
      }),
    );
  }
  if (pref.tg_on && pref.tg_chat_id && telegramConfigured()) {
    try {
      await telegram("sendMessage", {
        chat_id: pref.tg_chat_id,
        text: `<b>${escapeHtml(message.title)}</b>\n${escapeHtml(message.body)}\n<a href="${url}">Open in MemeTrack</a>`,
        parse_mode: "HTML",
        disable_web_page_preview: true,
      });
      sent += 1;
    } catch (err) {
      console.error("[alerts] telegram failed", err);
    }
  }
  return sent;
}

function escapeHtml(text: string) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Claim an alert key for a user. False when it was already sent (or claimed by a parallel run). */
async function claim(userId: string, key: string) {
  const sql = await getSql();
  const rows = await sql<{ key: string }>`
    insert into alert_log (user_id, key) values (${userId}, ${key})
    on conflict do nothing returning key
  `;
  return rows.length > 0;
}

// ---------------------------------------------------------------- telegram linking

/**
 * Read pending bot updates and link any chat that sent `/start <code>`.
 * Uses getUpdates (no webhook to register), with the offset kept in alert_state.
 */
export async function syncTelegramLinks(): Promise<void> {
  if (!telegramConfigured()) return;
  const sql = await getSql();
  const state = await sql<{ value: string }>`select value from alert_state where key = 'tg_offset'`;
  const offset = num(state[0]?.value);
  const updates = (await telegram("getUpdates", { offset: offset || undefined, timeout: 0, allowed_updates: ["message"] })) as {
    update_id: number;
    message?: { text?: string; chat?: { id: number } };
  }[];
  if (!Array.isArray(updates) || updates.length === 0) return;
  let last = offset;
  for (const update of updates) {
    last = Math.max(last, update.update_id + 1);
    const text = update.message?.text?.trim() ?? "";
    const chat = update.message?.chat?.id;
    const match = /^\/start\s+([a-z0-9]{6,32})$/i.exec(text);
    if (!match || !chat) continue;
    const rows = await sql<{ user_id: string }>`
      update alert_prefs set tg_chat_id = ${String(chat)}, tg_on = true, tg_code = null, updated_at = now()
      where tg_code = ${match[1].toLowerCase()} returning user_id
    `;
    await telegram("sendMessage", {
      chat_id: chat,
      text: rows.length ? "Linked to MemeTrack. Your alerts will arrive here." : "That link code has expired. Open MemeTrack settings and tap Link Telegram again.",
    }).catch(() => undefined);
  }
  await sql`
    insert into alert_state (key, value) values ('tg_offset', ${String(last)})
    on conflict (key) do update set value = excluded.value
  `;
}

// ---------------------------------------------------------------- the run

export type RunReport = { users: number; coins: number; sent: number; wallets?: number; skipped?: string; orders?: { checked: number; filled: number; failed: number } };

/** Fill paper orders whose trigger crossed, and tell their owners (push / Telegram, if on). */
async function runOrders(): Promise<RunReport["orders"]> {
  const sql = await getSql();
  const { runPaperOrders } = await import("@/lib/paper-orders.server");
  const { orderLabel } = await import("@/lib/orders-core");
  const report = await runPaperOrders(sql);
  if (report.filled.length) {
    const users = [...new Set(report.filled.map((fill) => fill.userId))];
    const prefs = await sql<PrefRow>`
      select user_id, push_on, tg_on, tg_chat_id, watch, move_on, move_pct, move_window, grad_on, grad_pct, grad_scope
      from alert_prefs where user_id = any(${users})
    `;
    const byUser = new Map(prefs.map((pref) => [pref.user_id, pref]));
    for (const { userId, order } of report.filled) {
      const pref = byUser.get(userId);
      if (!pref || !(await claim(userId, `order:${order.id}`))) continue;
      const pnlText = order.side === "sell" && order.fillPnl != null ? ` · P&L ${order.fillPnl >= 0 ? "+" : "-"}$${Math.abs(order.fillPnl).toFixed(2)}` : "";
      await deliver(userId, pref, {
        title: `Paper ${orderLabel(order).toLowerCase()} filled: ${order.symbol}`,
        body: `${order.side === "buy" ? "Bought" : "Sold"} $${(order.fillUsd ?? 0).toFixed(2)} at ${priceText(order.fillPrice ?? 0)}${pnlText}`,
        tokenId: order.tokenId,
      }).catch((err) => console.error("[orders] notify failed", err));
    }
  }
  return { checked: report.checked, filled: report.filled.length, failed: report.failed };
}

export async function runAlerts(now = Date.now()): Promise<RunReport> {
  const sql = await getSql();
  // Orders run first and on their own: they trade even for people with alerts off.
  const orders = await runOrders().catch((err) => {
    console.error("[orders] run failed", err);
    return undefined;
  });
  await syncTelegramLinks().catch((err) => console.error("[alerts] telegram link sync failed", err));

  const prefs = await sql<PrefRow>`
    select p.user_id, p.push_on, p.tg_on, p.tg_chat_id, coalesce(w.ids, p.watch) as watch, p.move_on, p.move_pct,
      p.move_window, p.grad_on, p.grad_pct, p.grad_scope
    from alert_prefs p left join watchlists w on w.user_id = p.user_id
    where p.push_on = true or (p.tg_on = true and p.tg_chat_id is not null)
  `;
  if (prefs.length === 0) return { users: 0, coins: 0, sent: 0, skipped: "nobody has alerts on", orders };

  const targets = await sql<TargetRow>`
    select t.id, t.user_id, t.token_id, t.symbol, t.metric, t.target, t.above
    from alert_targets t join alert_prefs p on p.user_id = t.user_id
    where t.fired_at is null and (p.push_on = true or (p.tg_on = true and p.tg_chat_id is not null))
  `;

  const ids = new Set<string>();
  for (const pref of prefs) watchIds(pref.watch).forEach((id) => ids.add(id));
  for (const target of targets) ids.add(target.token_id);

  const wantsAllGrad = prefs.some((pref) => pref.grad_on && pref.grad_scope === "all");
  const [quotes, sol, trending] = await Promise.all([
    fetchQuotes([...ids]),
    prefs.some((pref) => pref.grad_on) ? solUsd() : Promise.resolve(0),
    wantsAllGrad ? loadTrending().catch(() => []) : Promise.resolve([]),
  ]);
  const bonding = trending
    .filter((token) => token.chain === "solana" && token.dex === "pumpfun")
    .map((token): Quote => ({ id: token.id, symbol: token.symbol, dex: token.dex, price: token.price, marketCap: token.marketCap, change: token.change }));

  let sent = 0;
  const send = async (pref: PrefRow, key: string, message: Message) => {
    if (!(await claim(pref.user_id, key))) return false;
    try {
      sent += (await deliver(pref.user_id, pref, message)) > 0 ? 1 : 0;
    } catch (err) {
      console.error("[alerts] delivery failed", err);
    }
    return true;
  };

  for (const pref of prefs) {
    const watched = watchIds(pref.watch);

    if (pref.move_on) {
      const window = isMoveWindow(pref.move_window) ? pref.move_window : "h1";
      const limit = Math.max(1, num(pref.move_pct));
      const bucket = Math.floor(now / WINDOW_MS[window]);
      for (const id of watched) {
        const quote = quotes.get(id);
        if (!quote) continue;
        const change = quote.change[window];
        if (Math.abs(change) < limit) continue;
        const up = change > 0;
        await send(pref, `move:${id}:${window}:${up ? "u" : "d"}:${bucket}`, {
          title: `${quote.symbol} ${up ? "up" : "down"} ${Math.abs(change).toFixed(0)}% in ${windowLabel(window)}`,
          body: `Now ${priceText(quote.price)} · MC ${money(quote.marketCap)}`,
          tokenId: id,
        });
      }
    }

    if (pref.grad_on && sol > 0) {
      const limit = Math.min(99, Math.max(50, num(pref.grad_pct) || 90));
      const pool = new Map<string, Quote>();
      for (const id of watched) {
        const quote = quotes.get(id);
        if (quote) pool.set(id, quote);
      }
      if (pref.grad_scope === "all") bonding.forEach((quote) => pool.set(quote.id, quote));
      for (const quote of pool.values()) {
        if (quote.dex !== "pumpfun") continue;
        const progress = gradProgress(quote.marketCap, sol);
        if (progress < limit) continue;
        await send(pref, `grad:${quote.id}`, {
          title: `${quote.symbol} is about to graduate`,
          body: `Bonding curve about ${progress.toFixed(0)}% full · MC ${money(quote.marketCap)}`,
          tokenId: quote.id,
        });
      }
    }
  }

  const byUser = new Map(prefs.map((pref) => [pref.user_id, pref]));
  for (const target of targets) {
    const pref = byUser.get(target.user_id);
    const quote = quotes.get(target.token_id);
    if (!pref || !quote) continue;
    const goal = num(target.target);
    const mc = target.metric === "mcap";
    const value = mc ? quote.marketCap : quote.price;
    if (!(value > 0)) continue;
    const crossed = target.above ? value >= goal : value <= goal;
    if (!crossed) continue;
    await sql`update alert_targets set fired_at = now() where id = ${target.id}`;
    await send(pref, `target:${target.id}`, {
      title: `${quote.symbol} ${target.above ? "reached" : "fell to"} ${mc ? `${money(goal)} MC` : priceText(goal)}`,
      body: `Now ${priceText(quote.price)} · MC ${money(quote.marketCap)}`,
      tokenId: target.token_id,
    });
  }

  // Followed wallets that just bought something.
  let wallets = 0;
  try {
    const { runWalletAlerts } = await import("./wallets.server");
    const report = await runWalletAlerts(
      prefs.map((pref) => pref.user_id),
      (userId, key, message) => {
        const pref = byUser.get(userId);
        return pref ? send(pref, key, message) : Promise.resolve(false);
      },
      now,
    );
    wallets = report.wallets;
  } catch (err) {
    console.error("[alerts] wallet alerts failed", err);
  }

  // Keep the log small: move keys only matter for one window, the rest for a month.
  await sql`delete from alert_log where sent_at < now() - interval '30 days'`;
  await sql`delete from alert_log where key like 'move:%' and sent_at < now() - interval '2 days'`;

  return { users: prefs.length, coins: quotes.size + bonding.length, sent, orders, wallets };
}

function windowLabel(window: MoveWindow) {
  return window === "m5" ? "5m" : window === "h1" ? "1h" : window === "h6" ? "6h" : "24h";
}
