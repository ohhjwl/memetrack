/**
 * Lets the phone's Back gesture (and the browser Back button) close the top
 * screen on the desk, like a native app, instead of leaving MemeTrack.
 * Each open layer adds one history entry with the same URL; Back pops the
 * newest layer only. Closing a layer from the UI removes its entry again.
 */
import { useEffect, useRef } from "react";

type Layer = { key: string; close: () => void };
const stack: Layer[] = [];
let ignore = 0;
let listening = false;

function onPop() {
  if (ignore > 0) {
    ignore -= 1;
    return;
  }
  const top = stack.pop();
  top?.close();
}

export function useBackClose(open: boolean, close: () => void) {
  const closeRef = useRef(close);
  closeRef.current = close;

  useEffect(() => {
    if (!open || typeof window === "undefined") return;
    if (!listening) {
      window.addEventListener("popstate", onPop);
      listening = true;
    }
    const key = Math.random().toString(36).slice(2);
    stack.push({ key, close: () => closeRef.current() });
    const state = window.history.state && typeof window.history.state === "object" ? window.history.state : {};
    window.history.pushState({ ...state, mtLayer: key }, "");
    return () => {
      const at = stack.findIndex((layer) => layer.key === key);
      if (at < 0) return; // already closed by Back
      stack.splice(at, 1);
      if ((window.history.state as { mtLayer?: string } | null)?.mtLayer === key) {
        ignore += 1;
        window.history.back();
      }
    };
  }, [open]);
}
