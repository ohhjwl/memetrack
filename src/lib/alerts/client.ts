import { useEffect, useRef } from "react";
import { searchTokens, type Token } from "@/lib/market";
import { savePushSub, removePushSub, syncAlertWatch, addAlertTarget } from "./api";

export function pushSupported() {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

/** iPhone and iPad only deliver web push to the app added to the Home Screen. */
export function needsHomeScreen() {
  if (typeof navigator === "undefined") return false;
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
  return ios && !standalone;
}

function keyBytes(base64: string) {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

async function registration() {
  const existing = await navigator.serviceWorker.getRegistration("/");
  if (existing) return existing;
  await navigator.serviceWorker.register("/sw.js");
  return navigator.serviceWorker.ready;
}

export async function currentPushEndpoint(): Promise<string | null> {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  return sub?.endpoint ?? null;
}

/** Ask for permission, subscribe this device, and store it on the server. */
export async function enablePush(vapidKey: string): Promise<"ok" | "denied" | "unsupported" | "error"> {
  if (!pushSupported() || !vapidKey) return "unsupported";
  const permission = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
  if (permission !== "granted") return "denied";
  try {
    const reg = await registration();
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(vapidKey) });
    const json = sub.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
    const res = await savePushSub({ data: { endpoint: json.endpoint, p256dh: json.keys?.p256dh, auth: json.keys?.auth } });
    return res.ok ? "ok" : "error";
  } catch (err) {
    console.error("[alerts] push subscribe failed", err);
    return "error";
  }
}

export async function disablePush(): Promise<number | null> {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return null;
  const endpoint = sub.endpoint;
  await sub.unsubscribe().catch(() => undefined);
  const res = await removePushSub({ data: { endpoint } });
  return res.devices;
}

/**
 * Keep the server's copy of the starred list in step with this browser, so
 * move and graduation alerts reach you when the app is closed.
 */
export function useAlertWatchSync(signedIn: boolean, ready: boolean, watch: string[]) {
  const last = useRef<string>("");
  useEffect(() => {
    if (!signedIn || !ready) return;
    const ids = [...watch].sort();
    const key = ids.join(",");
    if (key === last.current) return;
    const timer = window.setTimeout(() => {
      last.current = key;
      syncAlertWatch({ data: { ids } }).catch(() => {
        last.current = "";
      });
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [signedIn, ready, watch]);
}

/** Copy an armed alert from the chart bell to the server so it can fire while the app is closed. */
export function mirrorTarget(token: Pick<Token, "id" | "symbol" | "price" | "marketCap">, target: number) {
  // Same rule as the in-browser alert: a number far above the price is a market cap.
  const mcap = token.price > 0 && token.marketCap > 0 && target > token.price * 20;
  const current = mcap ? token.marketCap : token.price;
  addAlertTarget({
    data: { tokenId: token.id, symbol: token.symbol, metric: mcap ? "mcap" : "price", target, above: target >= current },
  }).catch(() => undefined);
}

/** Open `/app?coin=chain:address` (the link inside each push and Telegram alert). */
export function useCoinDeepLink(ready: boolean, open: (token: Token) => void) {
  const done = useRef(false);
  useEffect(() => {
    if (!ready || done.current || typeof window === "undefined") return;
    done.current = true;
    const params = new URLSearchParams(window.location.search);
    const coin = params.get("coin");
    if (!coin) return;
    params.delete("coin");
    const rest = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${rest ? `?${rest}` : ""}${window.location.hash}`);
    const address = coin.split(":")[1];
    if (!address) return;
    searchTokens(address)
      .then((hits) => {
        const match = hits.find((token) => token.id === coin) ?? hits.find((token) => token.address === address);
        if (match) open(match);
      })
      .catch(() => undefined);
  }, [ready, open]);
}
