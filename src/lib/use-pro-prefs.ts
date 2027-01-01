import { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULT_PRO, DESK_MODE_KEY, readPro, type ProPrefs } from "@/lib/desk-mode-core";

/** Lite / Pro and Pro's own layout, saved on this device. Starts on Lite until storage is read. */
export function useProPrefs() {
  const [prefs, setPrefs] = useState<ProPrefs>(DEFAULT_PRO);
  const read = useRef(false);
  useEffect(() => {
    // Once: a second run (React dev mode) would undo what a link just switched on.
    if (read.current) return;
    read.current = true;
    try {
      setPrefs(readPro(localStorage.getItem(DESK_MODE_KEY)));
    } catch {
      /* storage blocked: Lite */
    }
  }, []);
  const save = useCallback((patch: Partial<ProPrefs>) => {
    setPrefs((cur) => {
      const next = { ...cur, ...patch };
      try {
        localStorage.setItem(DESK_MODE_KEY, JSON.stringify(next));
      } catch {
        /* storage blocked: lasts for this visit */
      }
      return next;
    });
  }, []);
  return [prefs, save] as const;
}
