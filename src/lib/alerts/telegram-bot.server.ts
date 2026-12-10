import { createHash, timingSafeEqual } from "node:crypto";
import { getSql } from "@/lib/db";
import { memo } from "@/lib/upstream";
import type { Token } from "@/lib/market";
import {
  BOT_HELP,
  BOT_MENU,
  ChatLimiter,
  coinReply,
  escapeHtml,
  fmtPrice,
  fmtUsd,
  needsPrivateLink,
  parseBotCommand,
  pickCoin,
  portfolioReply,
  trendingReply,
  webhookSecretFrom,
  type BotCommand,
} from "./telegram-core";

/**
 * The Telegram bot. Updates arrive by webhook (`/api/telegram/webhook`, set up by the alerts run)
 * or, if the webhook can't be set, by `getUpdates` polling on each alerts run. Both paths go
 * through `handleTelegramUpdate`.
 *
 * Trading from the bot is paper only: the server holds no keys. A /buy or /sell becomes a paper
 * order priced at most 5% from the live price, filled at once through the same ledger as desk
 * orders (`paper_trades.client_id = 'ord:<id>'`), so the desk mirrors it like any order fill.
 */

export type TelegramUpdate = {
  update_id: number;
  message?: { message_id?: number; text?: string; chat?: { id: number; type?: string } };
};

const limiter = new ChatLimiter(20, 60_000);
let lastVerified = 0;
/** A bot trade may fill up to this far from the price seen when it was sent. */
const BOT_SLIPPAGE = 0.05;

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

function siteUrl() {
  const raw = process.env.BETTER_AUTH_URL?.trim() || "https://www.memetrack.lol";
  return raw.replace(/\/+$/, "");
}

function coinLink(tokenId: string) {
  return `${siteUrl()}/app?coin=${encodeURIComponent(tokenId)}`;
}

/** Secret Telegram sends back on every webhook call. Derived from the bot token. */
export function webhookSecret(): string {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim() ?? "";
  return webhookSecretFrom(createHash("sha256").update(`memetrack-telegram-webhook:${token}`).digest("hex"));
}

export function checkWebhookSecret(header: string | null): boolean {
  if (!telegramConfigured() || !header) return false;
  const want = Buffer.from(webhookSecret());
  const got = Buffer.from(header);
  return want.length === got.length && timingSafeEqual(want, got);
}

/**
 * Point Telegram at our webhook so commands are answered at once instead of on the next alerts
 * run. Done once per address (kept in alert_state). Needs an https site address.
 */
export async function ensureTelegramWebhook(): Promise<"webhook" | "polling"> {
  if (!telegramConfigured()) return "polling";
  const base = siteUrl();
  if (!base.startsWith("https://")) return "polling";
  const url = `${base}/api/telegram/webhook`;
  const sql = await getSql();
  const state = await sql<{ value: string }>`select value from alert_state where key = 'tg_webhook'`;
  if (state[0]?.value === url) {
    // Once an hour, make sure Telegram still has it (it can be removed in BotFather or by another app).
    if (Date.now() - lastVerified < 60 * 60_000) return "webhook";
    const info = (await telegram("getWebhookInfo", {}).catch(() => null)) as { url?: string } | null;
    if (info && info.url === url) {
      lastVerified = Date.now();
      return "webhook";
    }
    if (!info) return "webhook";
  }
  try {
    await telegram("setWebhook", { url, secret_token: webhookSecret(), allowed_updates: ["message"], max_connections: 20 });
    await telegram("setMyCommands", { commands: BOT_MENU }).catch(() => undefined);
    await sql`
      insert into alert_state (key, value) values ('tg_webhook', ${url})
      on conflict (key) do update set value = excluded.value
    `;
    lastVerified = Date.now();
    console.log("[telegram] webhook set");
    return "webhook";
  } catch (err) {
    console.error("[telegram] setWebhook failed, polling instead", err instanceof Error ? err.message : err);
    return "polling";
  }
}

/** True while the webhook is the delivery path (getUpdates is refused by Telegram then). */
export async function webhookActive(): Promise<boolean> {
  const sql = await getSql();
  const state = await sql<{ value: string }>`select value from alert_state where key = 'tg_webhook'`;
  return Boolean(state[0]?.value);
}

// ---------------------------------------------------------------- coins

const CHAIN_IDS = ["solana", "base", "bsc", "ethereum"] as const;

async function resolveCoin(query: string): Promise<Token | null> {
  const { loadTokenLive, searchAllTokens } = await import("@/lib/market");
  return memo(`tg-coin:${query}`, 20_000, 5 * 60_000, async () => {
    if (query.includes(":")) {
      const [chain, address] = query.split(":");
      return CHAIN_IDS.includes(chain as (typeof CHAIN_IDS)[number]) ? loadTokenLive(chain, address) : null;
    }
    if (query.startsWith("0x")) {
      for (const chain of ["base", "bsc", "ethereum"]) {
        const token = await loadTokenLive(chain, query).catch(() => null);
        if (token) return token;
      }
      return null;
    }
    if (query.length >= 32) return loadTokenLive("solana", query);
    const found = await searchAllTokens(query, { signal: AbortSignal.timeout(6000) });
    return pickCoin(query, found);
  });
}

function view(token: Token) {
  return { ...token, change: { m5: token.change.m5 ?? 0, h1: token.change.h1 ?? 0, h24: token.change.h24 ?? 0 } };
}

// ---------------------------------------------------------------- accounts

type Linked = { userId: string; tgOn: boolean; banned: boolean };

async function linkedAccount(chatId: string): Promise<Linked | null> {
  const sql = await getSql();
  const rows = await sql<{ user_id: string; tg_on: boolean; banned: boolean | null }>`
    select a.user_id, a.tg_on, p.banned from alert_prefs a left join profiles p on p.user_id = a.user_id
    where a.tg_chat_id = ${chatId} limit 1
  `;
  const row = rows[0];
  return row ? { userId: row.user_id, tgOn: row.tg_on, banned: row.banned === true } : null;
}

const NOT_LINKED = "This chat isn't linked yet. Open MemeTrack &gt; Settings &gt; Alerts and tap Link Telegram.";

// ---------------------------------------------------------------- paper trades

async function paperTrade(userId: string, token: Token, side: "buy" | "sell", amount: number): Promise<string> {
  const sql = await getSql();
  const { livePrices } = await import("@/lib/paper-ledger.server");
  const { runPaperOrders } = await import("@/lib/paper-orders.server");
  const price = (await livePrices([token.id], 0)).get(token.id) ?? token.price;
  if (!(price > 0)) return `No live price for ${escapeHtml(token.symbol)} right now. Try again in a minute.`;

  let qty = 0;
  if (side === "buy") {
    const cash = await sql<{ cash: number }>`select cash from paper_accounts where user_id = ${userId}`;
    const have = cash.length ? Number(cash[0].cash) : 10_000;
    if (have < amount) return `Not enough paper cash: you have ${fmtUsd(have)}.`;
  } else {
    const held = await sql<{ qty: number }>`select qty from paper_positions where user_id = ${userId} and token_id = ${token.id}`;
    if (!(Number(held[0]?.qty) > 0)) return `You don't hold ${escapeHtml(token.symbol)} on paper. Send /portfolio to see your bags.`;
    qty = Number(held[0].qty) * amount;
  }

  // A marketable limit: a buy fills at or under +5%, a sell at or over -5%.
  const trigger = side === "buy" ? price * (1 + BOT_SLIPPAGE) : price * (1 - BOT_SLIPPAGE);
  const id = crypto.randomUUID();
  await sql`
    insert into paper_orders (id, user_id, token_id, chain, address, symbol, side, kind, above, trigger_price, metric, target, usd, fraction, qty, group_id, expires_at)
    values (${id}, ${userId}, ${token.id}, ${token.chain}, ${token.address}, ${token.symbol}, ${side}, 'limit',
      ${side === "sell"}, ${trigger}, 'price', ${trigger}, ${side === "buy" ? amount : 0}, ${side === "sell" ? amount : 0}, ${qty}, null,
      ${new Date(Date.now() + 10 * 60_000)})
  `;
  await runPaperOrders(sql, userId).catch((err) => console.error("[telegram] paper fill failed", err));
  const rows = await sql<{ status: string; reason: string | null; fill_price: number | null; fill_usd: number | null; fill_pnl: number | null }>`
    select status, reason, fill_price, fill_usd, fill_pnl from paper_orders where id = ${id}
  `;
  const row = rows[0];
  if (row?.status === "filled") {
    const usd = Number(row.fill_usd ?? 0);
    const at = fmtPrice(Number(row.fill_price ?? 0));
    if (side === "buy") return `Paper buy filled: ${fmtUsd(usd)} of <b>${escapeHtml(token.symbol)}</b> at ${at}.\n<a href="${coinLink(token.id)}">Open in MemeTrack</a>`;
    const pnl = Number(row.fill_pnl ?? 0);
    return `Paper sell filled: <b>${escapeHtml(token.symbol)}</b> for ${fmtUsd(usd)} at ${at} · P&amp;L ${pnl >= 0 ? "+" : ""}${fmtUsd(pnl)}.`;
  }
  // Price ran past 5% (or the fill failed): don't leave a stray order behind.
  await sql`update paper_orders set status = 'cancelled', reason = 'telegram: not filled', updated_at = now() where id = ${id} and status = 'open'`;
  return row?.status === "failed" && row.reason
    ? `Couldn't fill that paper ${side}: ${escapeHtml(row.reason)}.`
    : `The price moved more than 5% while filling, so nothing was ${side === "buy" ? "bought" : "sold"}. Try again.`;
}

async function portfolio(userId: string): Promise<string> {
  const sql = await getSql();
  const { livePrices } = await import("@/lib/paper-ledger.server");
  const account = await sql<{ cash: number }>`select cash from paper_accounts where user_id = ${userId}`;
  const positions = await sql<{ token_id: string; symbol: string; qty: number; cost: number; last_price: number }>`
    select token_id, symbol, qty, cost, last_price from paper_positions where user_id = ${userId} and qty > 0
  `;
  const prices = await livePrices(positions.map((p) => p.token_id));
  return portfolioReply(
    account.length ? Number(account[0].cash) : 10_000,
    positions.map((p) => ({ symbol: p.symbol, tokenId: p.token_id, qty: Number(p.qty), cost: Number(p.cost), price: prices.get(p.token_id) ?? Number(p.last_price) })),
  );
}

// ---------------------------------------------------------------- watchlist

async function changeWatch(userId: string, add: string[], remove: string[]): Promise<string[]> {
  const sql = await getSql();
  const { applyWatchChange, cleanWatchIds, sameWatch } = await import("@/lib/watchlist-core");
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await sql`insert into watchlists (user_id) values (${userId}) on conflict (user_id) do nothing`;
    const rows = await sql<{ ids: unknown; version: number }>`select ids, version from watchlists where user_id = ${userId}`;
    const ids = cleanWatchIds(rows[0]?.ids);
    const next = applyWatchChange(ids, add, remove);
    if (sameWatch(next, ids)) return ids;
    const done = await sql<{ version: number }>`
      update watchlists set ids = ${JSON.stringify(next)}::jsonb, version = version + 1, updated_at = now()
      where user_id = ${userId} and version = ${Number(rows[0]?.version ?? 0)} returning version
    `;
    if (done.length) {
      await sql`update alert_prefs set watch = ${JSON.stringify(next)}::jsonb where user_id = ${userId}`;
      return next;
    }
  }
  throw new Error("watchlist busy");
}

async function watchlist(userId: string): Promise<string> {
  const sql = await getSql();
  const { cleanWatchIds } = await import("@/lib/watchlist-core");
  const rows = await sql<{ ids: unknown }>`select ids from watchlists where user_id = ${userId}`;
  const ids = cleanWatchIds(rows[0]?.ids).slice(0, 15);
  if (!ids.length) return "No starred coins yet. Send /watch bonk, or star coins on the desk.";
  const { loadTokenLive } = await import("@/lib/market");
  const tokens = await Promise.all(ids.map((id) => memo(`tg-coin:${id}`, 20_000, 5 * 60_000, () => loadTokenLive(id.split(":")[0], id.split(":")[1])).catch(() => null)));
  const lines = ["<b>Your watchlist</b>"];
  ids.forEach((id, i) => {
    const t = tokens[i];
    lines.push(
      t
        ? `<a href="${coinLink(id)}">${escapeHtml(t.symbol)}</a> ${fmtPrice(t.price)} · MC ${fmtUsd(t.marketCap)} · 24h ${(t.change.h24 ?? 0) >= 0 ? "+" : ""}${(t.change.h24 ?? 0).toFixed(1)}%`
        : `<a href="${coinLink(id)}">${escapeHtml(id.split(":")[1].slice(0, 6))}…</a> (no price)`,
    );
  });
  return lines.join("\n");
}

// ---------------------------------------------------------------- dispatch

async function answer(command: BotCommand, chatId: string, privateChat: boolean): Promise<string> {
  const sql = await getSql();
  switch (command.kind) {
    case "usage":
      return escapeHtml(command.text);
    case "help":
      return escapeHtml(BOT_HELP);
    case "link": {
      const rows = await sql<{ user_id: string }>`
        update alert_prefs set tg_chat_id = ${chatId}, tg_on = true, tg_code = null, updated_at = now()
        where tg_code = ${command.code} returning user_id
      `;
      return rows.length
        ? "Linked to MemeTrack. Your alerts will arrive here.\nTry /price wif, /trending or /portfolio. Send /help for everything."
        : "That link code has expired. Open MemeTrack settings and tap Link Telegram again.";
    }
    case "price": {
      const token = await resolveCoin(command.coin).catch(() => null);
      return token ? coinReply(view(token), coinLink(token.id)) : `Couldn't find a coin for "${escapeHtml(command.coin)}". Try its mint or 0x address.`;
    }
    case "trending": {
      const { sharedTrending } = await import("@/lib/trending");
      const rows = await sharedTrending().catch(() => [] as Token[]);
      return trendingReply(rows.slice(0, 8).map(view), (c) => coinLink(c.id));
    }
    default:
      break;
  }

  const linked = await linkedAccount(chatId);
  if (!linked) return NOT_LINKED;
  if (command.kind === "stop") {
    await sql`update alert_prefs set tg_on = false, updated_at = now() where tg_chat_id = ${chatId}`;
    return "Alerts paused. Send /resume to turn them back on.";
  }
  if (command.kind === "resume") {
    await sql`update alert_prefs set tg_on = true, updated_at = now() where tg_chat_id = ${chatId}`;
    return "Alerts are on. Send /stop to pause them.";
  }
  if (command.kind === "status") {
    return linked.tgOn ? "Alerts are on for this chat. Send /stop to pause them." : "Alerts are paused. Send /resume to turn them back on.";
  }
  if (needsPrivateLink(command) && !privateChat) return "Trading and watchlist commands only work in a private chat with the bot.";
  if (linked.banned) return "This MemeTrack account can't trade.";

  if (command.kind === "portfolio") return portfolio(linked.userId);
  if (command.kind === "watchlist") return watchlist(linked.userId);

  if (command.kind === "buy" || command.kind === "sell" || command.kind === "watch" || command.kind === "unwatch") {
    const token = await resolveCoin(command.coin).catch(() => null);
    if (!token) return `Couldn't find a coin for "${escapeHtml(command.coin)}". Try its mint or 0x address.`;
    if (command.kind === "buy") return paperTrade(linked.userId, token, "buy", command.usd);
    if (command.kind === "sell") return paperTrade(linked.userId, token, "sell", command.fraction);
    const ids = await changeWatch(linked.userId, command.kind === "watch" ? [token.id] : [], command.kind === "unwatch" ? [token.id] : []);
    return command.kind === "watch"
      ? `Starred <b>${escapeHtml(token.symbol)}</b>. ${ids.length} coin${ids.length === 1 ? "" : "s"} on your watchlist.`
      : `Removed <b>${escapeHtml(token.symbol)}</b> from your watchlist.`;
  }
  return escapeHtml(BOT_HELP);
}

/** Answer one Telegram update. Never throws. */
export async function handleTelegramUpdate(update: TelegramUpdate): Promise<void> {
  const chat = update.message?.chat;
  const command = parseBotCommand(update.message?.text);
  if (!command || !chat?.id) return;
  const chatId = String(chat.id);
  if (!limiter.allow(chatId)) return;
  let reply: string;
  try {
    reply = await answer(command, chatId, chat.type === "private" || chat.type === undefined);
  } catch (err) {
    console.error("[telegram] command failed", command.kind, err instanceof Error ? err.message : err);
    reply = "Something went wrong on our side. Try again in a minute.";
  }
  await telegram("sendMessage", { chat_id: chat.id, text: reply, parse_mode: "HTML", disable_web_page_preview: true }).catch((err) =>
    console.error("[telegram] reply failed", err instanceof Error ? err.message : err),
  );
}

/** Polling fallback: read pending updates and answer them, offset kept in alert_state. */
export async function pollTelegramUpdates(): Promise<void> {
  if (!telegramConfigured()) return;
  if (await webhookActive()) return;
  const sql = await getSql();
  const state = await sql<{ value: string }>`select value from alert_state where key = 'tg_offset'`;
  const offset = Number(state[0]?.value) || 0;
  const updates = (await telegram("getUpdates", { offset: offset || undefined, timeout: 0, allowed_updates: ["message"] })) as TelegramUpdate[];
  if (!Array.isArray(updates) || updates.length === 0) return;
  let last = offset;
  for (const update of updates) {
    last = Math.max(last, update.update_id + 1);
    await handleTelegramUpdate(update);
  }
  await sql`
    insert into alert_state (key, value) values ('tg_offset', ${String(last)})
    on conflict (key) do update set value = excluded.value
  `;
}
