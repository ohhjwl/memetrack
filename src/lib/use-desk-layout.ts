import { useCallback, useEffect, useRef, useState } from "react";
import { clearDeskLayout, getDeskLayout, saveDeskLayout } from "@/lib/desk-layout";
import { defaultLayout, normalizeLayout, sameLayout, type DeskLayout } from "@/lib/desk-layout-core";

/**
 * The desk layout for whoever is signed in.
 *
 * - Signed out: saved on this device (`mt-desk-layout`).
 * - Signed in: saved on the account (`desk_layouts`) and cached per user on the
 *   device (`mt-desk-layout:<userId>`), so it shows instantly and follows the
 *   person to other computers. A first sign-in with nothing on the account
 *   keeps the layout this device already had.
 */
const BASE_KEY = "mt-desk-layout";

function keyFor(userId: string | null) {
  return userId ? `${BASE_KEY}:${userId}` : BASE_KEY;
}

function readLocal(key: string): DeskLayout | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? normalizeLayout(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

function writeLocal(key: string, layout: DeskLayout | null) {
  try {
    if (layout) localStorage.setItem(key, JSON.stringify(layout));
    else localStorage.removeItem(key);
  } catch {
    /* private mode: layout lasts for this visit */
  }
}

export type DeskLayoutApi = {
  layout: DeskLayout;
  setLayout: (next: DeskLayout | ((current: DeskLayout) => DeskLayout)) => void;
  reset: () => void;
  /** "account" once the account copy is loaded, else "device". */
  savedTo: "account" | "device";
};

export function useDeskLayout(userId: string | null, meReady: boolean): DeskLayoutApi {
  const [layout, setState] = useState<DeskLayout>(() => defaultLayout());
  const [savedTo, setSavedTo] = useState<"account" | "device">("device");
  const userRef = useRef<string | null>(null);
  const timer = useRef<number | null>(null);
  const latest = useRef(layout);
  latest.current = layout;

  // Load whenever the signed-in user changes.
  useEffect(() => {
    if (!meReady) {
      // Before we know who it is, show the last layout used on this device.
      const local = readLocal(BASE_KEY);
      if (local) setState(local);
      return;
    }
    userRef.current = userId;
    const key = keyFor(userId);
    const local = readLocal(key) ?? (userId ? readLocal(BASE_KEY) : null);
    setState(local ?? defaultLayout());
    setSavedTo("device");
    if (!userId) return;
    let cancelled = false;
    getDeskLayout()
      .then(({ layout: remote }) => {
        if (cancelled || userRef.current !== userId) return;
        if (remote) {
          const next = normalizeLayout(remote);
          writeLocal(key, next);
          setState((current) => (sameLayout(current, next) ? current : next));
        } else if (local && !sameLayout(local, defaultLayout())) {
          // First sign-in on the account: keep this device's layout.
          void saveDeskLayout({ data: { layout: local } }).catch(() => undefined);
        }
        setSavedTo("account");
      })
      .catch(() => {
        /* offline or signed out on the server: the device copy still works */
      });
    return () => {
      cancelled = true;
    };
  }, [userId, meReady]);

  const flush = useCallback((next: DeskLayout) => {
    const user = userRef.current;
    if (!user) return;
    if (timer.current != null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      if (userRef.current !== user) return;
      void saveDeskLayout({ data: { layout: next } }).catch(() => undefined);
    }, 700);
  }, []);

  const setLayout = useCallback<DeskLayoutApi["setLayout"]>(
    (next) => {
      const value = typeof next === "function" ? next(latest.current) : next;
      if (sameLayout(value, latest.current)) return;
      latest.current = value;
      setState(value);
      writeLocal(keyFor(userRef.current), value);
      if (!userRef.current) writeLocal(BASE_KEY, value);
      flush(value);
    },
    [flush],
  );

  const reset = useCallback(() => {
    const value = defaultLayout();
    latest.current = value;
    setState(value);
    writeLocal(keyFor(userRef.current), null);
    if (timer.current != null) window.clearTimeout(timer.current);
    if (userRef.current) void clearDeskLayout().catch(() => undefined);
  }, []);

  return { layout, setLayout, reset, savedTo };
}
