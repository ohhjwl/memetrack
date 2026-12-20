import { isPushEndpoint } from "@/lib/security-core";
import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import { cleanLaunchAlertRule } from "@/lib/launches-core";
import { cleanDigestHour } from "@/lib/digest-core";
import { cleanNarrativeAlertRule } from "@/lib/narrative-alerts-core";
import { isMoveWindow, type AlertPrefs, type AlertSetup } from "./shared";

type PrefRow = {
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
  launch_on: boolean;
  launch_min_score: string | number;
  launch_min_liq: string | number;
  launch_venue: string;
  launch_cap: string | number;
  narr_on: boolean;
  narr_heat: string | number;
  narr_window: string;
  narr_themes: unknown;
  rug_on: boolean | null;
  news_on: boolean | null;
  digest_on: boolean | null;
  digest_hour: number | null;
};

const clamp = (value: unknown, min: number, max: number, fallback: number) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

async function ensureRow(userId: string) {
  const sql = await getSql();
  await sql`insert into alert_prefs (user_id) values (${userId}) on conflict (user_id) do nothing`;
  const rows = await sql<PrefRow>`
    select p.push_on, p.tg_on, p.tg_chat_id, coalesce(w.ids, p.watch) as watch, p.move_on, p.move_pct, p.move_window,
      p.grad_on, p.grad_pct, p.grad_scope, p.launch_on, p.launch_min_score, p.launch_min_liq, p.launch_venue, p.launch_cap,
      p.narr_on, p.narr_heat, p.narr_window, p.narr_themes, p.rug_on, p.news_on, p.digest_on, p.digest_hour
    from alert_prefs p left join watchlists w on w.user_id = p.user_id
    where p.user_id = ${userId}
  `;
  return rows[0];
}

function toPrefs(row: PrefRow): AlertPrefs {
  const launch = cleanLaunchAlertRule({
    minScore: row.launch_min_score,
    minLiq: row.launch_min_liq,
    venue: row.launch_venue,
    cap: row.launch_cap,
  });
  const narr = cleanNarrativeAlertRule({ on: row.narr_on, heat: row.narr_heat, window: row.narr_window, themes: row.narr_themes });
  return {
    pushOn: row.push_on,
    tgOn: row.tg_on && Boolean(row.tg_chat_id),
    tgLinked: Boolean(row.tg_chat_id),
    moveOn: row.move_on,
    movePct: Number(row.move_pct) || 15,
    moveWindow: isMoveWindow(row.move_window) ? row.move_window : "h1",
    gradOn: row.grad_on,
    gradPct: Number(row.grad_pct) || 90,
    gradScope: row.grad_scope === "all" ? "all" : "watch",
    watchCount: Array.isArray(row.watch) ? row.watch.length : 0,
    launchOn: Boolean(row.launch_on),
    launchMinScore: launch.minScore,
    launchMinLiq: launch.minLiq,
    launchVenue: launch.venue,
    launchCap: launch.cap,
    narrOn: narr.on,
    narrHeat: narr.heat,
    narrWindow: narr.window,
    narrThemes: narr.themes,
    rugOn: row.rug_on !== false,
    newsOn: row.news_on !== false,
    digestOn: row.digest_on === true,
    digestHour: cleanDigestHour(row.digest_hour),
  };
}

let botName: string | null = null;

async function telegramBot(): Promise<string> {
  const fromEnv = process.env.TELEGRAM_BOT_USERNAME?.trim().replace(/^@/, "");
  if (fromEnv) return fromEnv;
  if (botName) return botName;
  const { telegram, telegramConfigured } = await import("./engine.server");
  if (!telegramConfigured()) return "";
  try {
    const me = (await telegram("getMe", {})) as { username?: string };
    botName = me.username ?? "";
  } catch {
    botName = "";
  }
  return botName;
}

export const getAlertSetup = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<AlertSetup> => {
    const { pushConfigured, telegramConfigured } = await import("./engine.server");
    const sql = await getSql();
    const row = await ensureRow(context.userId);
    const devices = await sql<{ n: number }>`select count(*)::int as n from push_subs where user_id = ${context.userId}`;
    const lastRun = await sql<{ value: string }>`select value from alert_state where key = 'last_run'`;
    const targets = await sql<{ id: string; symbol: string; metric: string; target: string; above: boolean; fired_at: unknown }>`
      select id, symbol, metric, target, above, fired_at from alert_targets
      where user_id = ${context.userId} order by created_at desc limit 50
    `;
    return {
      prefs: toPrefs(row),
      pushReady: pushConfigured(),
      vapidKey: process.env.VAPID_PUBLIC_KEY?.trim() ?? "",
      telegramReady: telegramConfigured(),
      telegramBot: await telegramBot(),
      devices: devices[0]?.n ?? 0,
      lastRun: lastRun[0]?.value ?? null,
      targets: targets.map((t) => ({
        id: t.id,
        symbol: t.symbol,
        metric: t.metric === "mcap" ? "mcap" : "price",
        target: Number(t.target),
        above: t.above,
        firedAt: t.fired_at ? String(t.fired_at instanceof Date ? t.fired_at.toISOString() : t.fired_at) : null,
      })),
    };
  });

export const saveAlertPrefs = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: Partial<AlertPrefs>) => ({
    pushOn: typeof input?.pushOn === "boolean" ? input.pushOn : undefined,
    tgOn: typeof input?.tgOn === "boolean" ? input.tgOn : undefined,
    moveOn: typeof input?.moveOn === "boolean" ? input.moveOn : undefined,
    movePct: input?.movePct === undefined ? undefined : clamp(input.movePct, 1, 1000, 15),
    moveWindow: isMoveWindow(input?.moveWindow) ? input.moveWindow : undefined,
    gradOn: typeof input?.gradOn === "boolean" ? input.gradOn : undefined,
    gradPct: input?.gradPct === undefined ? undefined : clamp(input.gradPct, 50, 99, 90),
    gradScope: input?.gradScope === "all" || input?.gradScope === "watch" ? input.gradScope : undefined,
    launchOn: typeof input?.launchOn === "boolean" ? input.launchOn : undefined,
    rugOn: typeof input?.rugOn === "boolean" ? input.rugOn : undefined,
    newsOn: typeof input?.newsOn === "boolean" ? input.newsOn : undefined,
    digestOn: typeof input?.digestOn === "boolean" ? input.digestOn : undefined,
    digestHour: input?.digestHour === undefined ? undefined : cleanDigestHour(input.digestHour),
    launchMinScore: input?.launchMinScore === undefined ? undefined : cleanLaunchAlertRule({ minScore: input.launchMinScore }).minScore,
    launchMinLiq: input?.launchMinLiq === undefined ? undefined : cleanLaunchAlertRule({ minLiq: input.launchMinLiq }).minLiq,
    launchVenue: input?.launchVenue === undefined ? undefined : cleanLaunchAlertRule({ venue: input.launchVenue }).venue,
    launchCap: input?.launchCap === undefined ? undefined : cleanLaunchAlertRule({ cap: input.launchCap }).cap,
    narrOn: typeof input?.narrOn === "boolean" ? input.narrOn : undefined,
    narrHeat: input?.narrHeat === undefined ? undefined : cleanNarrativeAlertRule({ heat: input.narrHeat }).heat,
    narrWindow: input?.narrWindow === undefined ? undefined : cleanNarrativeAlertRule({ window: input.narrWindow }).window,
    narrThemes: input?.narrThemes === undefined ? undefined : cleanNarrativeAlertRule({ themes: input.narrThemes }).themes,
  }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const row = await ensureRow(context.userId);
    const next = {
      push_on: data.pushOn ?? row.push_on,
      tg_on: data.tgOn ?? row.tg_on,
      move_on: data.moveOn ?? row.move_on,
      move_pct: data.movePct ?? Number(row.move_pct),
      move_window: data.moveWindow ?? row.move_window,
      grad_on: data.gradOn ?? row.grad_on,
      grad_pct: data.gradPct ?? Number(row.grad_pct),
      grad_scope: data.gradScope ?? row.grad_scope,
      launch_on: data.launchOn ?? row.launch_on,
      rug_on: data.rugOn ?? row.rug_on !== false,
      news_on: data.newsOn ?? row.news_on !== false,
      digest_on: data.digestOn ?? row.digest_on === true,
      digest_hour: data.digestHour ?? cleanDigestHour(row.digest_hour),
      launch_min_score: data.launchMinScore ?? Number(row.launch_min_score),
      launch_min_liq: data.launchMinLiq ?? Number(row.launch_min_liq),
      launch_venue: data.launchVenue ?? row.launch_venue,
      launch_cap: data.launchCap ?? Number(row.launch_cap),
      narr_on: data.narrOn ?? Boolean(row.narr_on),
      narr_heat: data.narrHeat ?? Number(row.narr_heat),
      narr_window: data.narrWindow ?? row.narr_window,
      narr_themes: data.narrThemes ?? cleanNarrativeAlertRule({ themes: row.narr_themes }).themes,
    };
    await sql`
      update alert_prefs set push_on = ${next.push_on}, tg_on = ${next.tg_on}, move_on = ${next.move_on},
        move_pct = ${next.move_pct}, move_window = ${next.move_window}, grad_on = ${next.grad_on},
        grad_pct = ${next.grad_pct}, grad_scope = ${next.grad_scope}, launch_on = ${next.launch_on}, rug_on = ${next.rug_on}, news_on = ${next.news_on}, digest_on = ${next.digest_on}, digest_hour = ${next.digest_hour},
        launch_min_score = ${next.launch_min_score}, launch_min_liq = ${next.launch_min_liq},
        launch_venue = ${next.launch_venue}, launch_cap = ${next.launch_cap}, narr_on = ${next.narr_on},
        narr_heat = ${next.narr_heat}, narr_window = ${next.narr_window}, narr_themes = ${JSON.stringify(next.narr_themes)}::jsonb,
        updated_at = now()
      where user_id = ${context.userId}
    `;
    return toPrefs({ ...row, ...next });
  });

/**
 * Old mirror of a browser's starred list. The desk now saves stars with
 * `changeWatchlist` (src/lib/watchlist.ts); this stays so a tab still running
 * the previous build doesn't error. Alerts read the `watchlists` table first.
 */
export const syncAlertWatch = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { ids?: unknown }) => ({
    ids: (Array.isArray(input?.ids) ? input.ids : [])
      .filter((id): id is string => typeof id === "string" && /^[a-z0-9-]{2,20}:[A-Za-z0-9]{20,64}$/.test(id))
      .slice(0, 200),
  }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await ensureRow(context.userId);
    await sql`update alert_prefs set watch = ${JSON.stringify(data.ids)}::jsonb, updated_at = now() where user_id = ${context.userId}`;
    return { count: data.ids.length };
  });

export const savePushSub = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { endpoint?: string; p256dh?: string; auth?: string }) => ({
    endpoint: String(input?.endpoint ?? "").slice(0, 1000),
    p256dh: String(input?.p256dh ?? "").slice(0, 200),
    auth: String(input?.auth ?? "").slice(0, 100),
  }))
  .handler(async ({ context, data }) => {
    // The server POSTs alerts to this URL, so only real browser push services are accepted.
    if (!isPushEndpoint(data.endpoint) || !data.p256dh || !data.auth) return { ok: false as const };
    const sql = await getSql();
    await ensureRow(context.userId);
    await sql`
      insert into push_subs (endpoint, user_id, p256dh, auth) values (${data.endpoint}, ${context.userId}, ${data.p256dh}, ${data.auth})
      on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth
    `;
    await sql`update alert_prefs set push_on = true, updated_at = now() where user_id = ${context.userId}`;
    return { ok: true as const };
  });

export const removePushSub = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { endpoint?: string }) => ({ endpoint: String(input?.endpoint ?? "") }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await sql`delete from push_subs where endpoint = ${data.endpoint} and user_id = ${context.userId}`;
    const left = await sql<{ n: number }>`select count(*)::int as n from push_subs where user_id = ${context.userId}`;
    if ((left[0]?.n ?? 0) === 0) await sql`update alert_prefs set push_on = false where user_id = ${context.userId}`;
    return { devices: left[0]?.n ?? 0 };
  });

export const addAlertTarget = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { tokenId?: string; symbol?: string; metric?: string; target?: number; above?: boolean }) => ({
    tokenId: String(input?.tokenId ?? ""),
    symbol: String(input?.symbol ?? "?").slice(0, 24),
    metric: input?.metric === "mcap" ? "mcap" : "price",
    target: Number(input?.target),
    above: input?.above === true,
  }))
  .handler(async ({ context, data }) => {
    if (!/^[a-z0-9-]{2,20}:[A-Za-z0-9]{20,64}$/.test(data.tokenId) || !(data.target > 0)) return { ok: false as const };
    const sql = await getSql();
    const open = await sql<{ n: number }>`select count(*)::int as n from alert_targets where user_id = ${context.userId} and fired_at is null`;
    if ((open[0]?.n ?? 0) >= 50) return { ok: false as const };
    const id = crypto.randomUUID();
    await sql`
      insert into alert_targets (id, user_id, token_id, symbol, metric, target, above)
      values (${id}, ${context.userId}, ${data.tokenId}, ${data.symbol}, ${data.metric}, ${data.target}, ${data.above})
    `;
    return { ok: true as const, id };
  });

export const removeAlertTarget = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { id?: string }) => ({ id: String(input?.id ?? "") }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await sql`delete from alert_targets where id = ${data.id} and user_id = ${context.userId}`;
    return { ok: true as const };
  });

/** Start linking Telegram: returns a t.me link carrying a one-time code. */
export const startTelegramLink = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const bot = await telegramBot();
    if (!bot) return { ok: false as const, url: "" };
    // Set the webhook now so the /start reply (and every command after it) comes back at once.
    const { ensureTelegramWebhook } = await import("./telegram-bot.server");
    await ensureTelegramWebhook().catch(() => undefined);
    const sql = await getSql();
    await ensureRow(context.userId);
    const code = crypto.randomUUID().replace(/-/g, "").slice(0, 16);
    await sql`update alert_prefs set tg_code = ${code}, updated_at = now() where user_id = ${context.userId}`;
    return { ok: true as const, url: `https://t.me/${bot}?start=${code}` };
  });

/** After the user pressed Start in Telegram: pick up the link. */
export const checkTelegramLink = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const { syncTelegramLinks } = await import("./engine.server");
    await syncTelegramLinks().catch((err) => console.error("[alerts] telegram link sync failed", err));
    const row = await ensureRow(context.userId);
    return { linked: Boolean(row.tg_chat_id) };
  });

export const unlinkTelegram = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await sql`update alert_prefs set tg_chat_id = null, tg_on = false, tg_code = null where user_id = ${context.userId}`;
    return { ok: true as const };
  });

export const sendTestAlert = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const { deliver } = await import("./engine.server");
    const row = await ensureRow(context.userId);
    const sent = await deliver(context.userId, row, {
      title: "MemeTrack test alert",
      body: "Alerts are working. Tap to open the desk.",
    });
    return { sent };
  });
