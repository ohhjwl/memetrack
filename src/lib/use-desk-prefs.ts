import { useSyncExternalStore } from "react";
import { DEFAULT_DESK_PREFS, DESK_PREFS_KEY, cleanDeskPrefs, parseDeskPrefs, type DeskPrefs } from "@/lib/desk-prefs-core";

// One copy for the whole page, so Settings and the desk always agree.
let current: DeskPrefs | null = null;
const listeners = new Set<() => void>();

export function readDeskPrefs(): DeskPrefs {
  if (typeof window === "undefined") return DEFAULT_DESK_PREFS;
  if (!current) {
    try {
      current = parseDeskPrefs(localStorage.getItem(DESK_PREFS_KEY));
    } catch {
      current = DEFAULT_DESK_PREFS;
    }
  }
  return current;
}

export function saveDeskPrefs(patch: Partial<DeskPrefs>) {
  current = cleanDeskPrefs({ ...readDeskPrefs(), ...patch });
  try {
    localStorage.setItem(DESK_PREFS_KEY, JSON.stringify(current));
  } catch {
    /* storage blocked: applies for this visit */
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  // Another tab changed them.
  const onStorage = (event: StorageEvent) => {
    if (event.key !== DESK_PREFS_KEY) return;
    current = null;
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useDeskPrefs() {
  const prefs = useSyncExternalStore(subscribe, readDeskPrefs, () => DEFAULT_DESK_PREFS);
  return [prefs, saveDeskPrefs] as const;
}
