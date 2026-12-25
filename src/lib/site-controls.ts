import { useEffect, useSyncExternalStore } from "react";
import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import { CONTROLS_KEY, NO_CONTROLS, buildControls, parseControls, pauseMessage, type SiteControls } from "@/lib/site-controls-core";

/** Site banner + wallet trading pause. See site-controls-core.ts. */

let cache: { at: number; value: SiteControls } | null = null;

export async function readControls(): Promise<SiteControls> {
  if (cache && Date.now() - cache.at < 10_000) return cache.value;
  try {
    const sql = await getSql();
    const rows = await sql<{ value: string }>`select value from alert_state where key = ${CONTROLS_KEY}`;
    const value = parseControls(rows[0]?.value);
    cache = { at: Date.now(), value };
    return value;
  } catch {
    return cache?.value ?? NO_CONTROLS;
  }
}

/** Public. Short CDN cache so a flip reaches everyone within ~20 s. */
export const getSiteControls = createServerFn({ method: "GET" }).handler(async (): Promise<SiteControls> => {
  const { cdnCache } = await import("@/lib/edge-cache.server");
  cdnCache(10, 10);
  return readControls();
});

export const saveSiteControls = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { text?: string; tone?: string; link?: string; walletPaused?: boolean; pauseReason?: string; realLaunch?: string }) => ({
    text: String(input?.text ?? ""),
    tone: String(input?.tone ?? "info"),
    link: String(input?.link ?? ""),
    walletPaused: input?.walletPaused === true,
    pauseReason: String(input?.pauseReason ?? ""),
    realLaunch: String(input?.realLaunch ?? "admin"),
  }))
  .handler(async ({ data, context }): Promise<SiteControls> => {
    const sql = await getSql();
    const me = await sql<{ role: string }>`select role from profiles where user_id = ${context.userId}`;
    if (me[0]?.role !== "admin") throw new Error("Forbidden");
    const value = buildControls(data);
    await sql`
      insert into alert_state (key, value) values (${CONTROLS_KEY}, ${value})
      on conflict (key) do update set value = excluded.value
    `;
    const parsed = parseControls(value);
    cache = { at: Date.now(), value: parsed };
    console.info("[site-controls] saved", { by: context.userId, walletPaused: parsed.walletPaused, notice: Boolean(parsed.notice) });
    return parsed;
  });

/* ---------- browser store: one poll shared by every reader ---------- */

let current: SiteControls = NO_CONTROLS;
const listeners = new Set<() => void>();
let timer: number | null = null;
let users = 0;

function set(next: SiteControls) {
  current = next;
  for (const fn of listeners) fn();
}

export async function refreshSiteControls() {
  try {
    set(await getSiteControls());
  } catch {
    // Keep the last answer. A failed read never pauses or un-pauses anything.
  }
}

/** Set right after an admin saves, so their own desk changes at once. */
export function applySiteControls(next: SiteControls) {
  set(next);
}

/** For non-React code (swap runners): the message to show when wallet trading is paused, else "". */
export function walletPauseMessage(): string {
  return current.walletPaused ? pauseMessage(current) : "";
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Reads the controls on mount, every 60 s and when the tab comes back. */
export function useSiteControls(): SiteControls {
  useEffect(() => {
    users += 1;
    if (users === 1) {
      void refreshSiteControls();
      timer = window.setInterval(() => void refreshSiteControls(), 60_000);
    }
    const onFocus = () => {
      if (document.visibilityState === "visible") void refreshSiteControls();
    };
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      document.removeEventListener("visibilitychange", onFocus);
      users -= 1;
      if (users === 0 && timer !== null) {
        window.clearInterval(timer);
        timer = null;
      }
    };
  }, []);
  return useSyncExternalStore(subscribe, () => current, () => NO_CONTROLS);
}
