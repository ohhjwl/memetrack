/**
 * Installable-app helpers: service worker registration, the browser's install
 * prompt (captured once, early), and standalone detection.
 */
import { useSyncExternalStore } from "react";

export type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export type DeviceKind = "ios" | "android" | "mac" | "windows" | "other";

let deferred: InstallPromptEvent | null = null;
let installedNow = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());

export function deviceKind(): DeviceKind {
  if (typeof navigator === "undefined") return "other";
  const ua = navigator.userAgent;
  const touch = navigator.maxTouchPoints || 0;
  const iPad = /iPad/.test(ua) || (/Macintosh/.test(ua) && touch > 1);
  if (/iPhone|iPod/.test(ua) || iPad) return "ios";
  if (/Android/i.test(ua)) return "android";
  if (/Win/.test(ua)) return "windows";
  if (/Mac/.test(ua)) return "mac";
  return "other";
}

/** iOS browsers other than Safari (Chrome, Firefox, in-app browsers) can't add to the Home Screen on older iOS. */
export function iosNonSafari() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  return /CriOS|FxiOS|EdgiOS|Instagram|FBAN|FBAV|Twitter|Line\//.test(ua);
}

export function isStandalone() {
  if (typeof window === "undefined") return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return Boolean(window.matchMedia?.("(display-mode: standalone)").matches || window.matchMedia?.("(display-mode: minimal-ui)").matches || nav.standalone === true);
}

/** Call once on the client. Safe to call again. */
let started = false;
export function startPwa() {
  if (started || typeof window === "undefined") return;
  started = true;
  if (isStandalone()) document.documentElement.classList.add("standalone");

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferred = event as InstallPromptEvent;
    emit();
  });
  window.addEventListener("appinstalled", () => {
    installedNow = true;
    deferred = null;
    emit();
  });

  if ("serviceWorker" in navigator && import.meta.env.PROD) {
    const register = () => navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
    if (document.readyState === "complete") void register();
    else window.addEventListener("load", () => void register(), { once: true });
  }
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

type InstallState = { canPrompt: boolean; installed: boolean };
let snapshot: InstallState = { canPrompt: false, installed: false };
function getSnapshot(): InstallState {
  const next = { canPrompt: deferred !== null, installed: installedNow || isStandalone() };
  if (next.canPrompt !== snapshot.canPrompt || next.installed !== snapshot.installed) snapshot = next;
  return snapshot;
}
const serverSnapshot: InstallState = { canPrompt: false, installed: false };

export function useInstallState() {
  return useSyncExternalStore(subscribe, getSnapshot, () => serverSnapshot);
}

/** Shows the browser's own install dialog. Resolves true if the person accepted. */
export async function promptInstall(): Promise<boolean> {
  const event = deferred;
  if (!event) return false;
  await event.prompt();
  const choice = await event.userChoice.catch(() => ({ outcome: "dismissed" as const }));
  deferred = null;
  if (choice.outcome === "accepted") installedNow = true;
  emit();
  return choice.outcome === "accepted";
}

const DISMISS_KEY = "mt-install-dismissed";
const VISITS_KEY = "mt-visits";

export function installNudgeDismissed(days = 14) {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY) || 0);
    return at > 0 && Date.now() - at < days * 86_400_000;
  } catch {
    return false;
  }
}

export function dismissInstallNudge() {
  try {
    localStorage.setItem(DISMISS_KEY, String(Date.now()));
  } catch {
    /* private mode */
  }
}

/** Counts desk visits (once per tab session) so the install nudge waits for a returning visitor. */
export function countVisit() {
  try {
    if (sessionStorage.getItem(VISITS_KEY)) return Number(localStorage.getItem(VISITS_KEY) || 1);
    sessionStorage.setItem(VISITS_KEY, "1");
    const next = Number(localStorage.getItem(VISITS_KEY) || 0) + 1;
    localStorage.setItem(VISITS_KEY, String(next));
    return next;
  } catch {
    return 1;
  }
}

/** Keeps the phone status bar the same colour as the desk background. */
export function setThemeColor(color: string) {
  if (typeof document === "undefined") return;
  const metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  if (metas.length === 0) {
    const meta = document.createElement("meta");
    meta.name = "theme-color";
    meta.content = color;
    document.head.appendChild(meta);
    return;
  }
  metas.forEach((meta) => (meta.content = color));
}
