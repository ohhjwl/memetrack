import { useEffect, useRef, useState, type RefObject } from "react";
import type { Theme } from "@/lib/themes";

/**
 * Display and accessibility preferences. Saved on this device only, like the theme.
 * They are applied as data attributes on <html> (see styles.css) so they work on every page,
 * and a tiny inline script in __root applies them before first paint.
 */
export type TextSize = "default" | "large" | "larger" | "largest";
export type MotionPref = "system" | "reduce";
/** Corners of buttons and boxes. "standard" is the mix the desk was designed with. */
export type ButtonShape = "standard" | "square" | "round";

export type A11yPrefs = {
  textSize: TextSize;
  contrast: boolean;
  motion: MotionPref;
  /** Blue and orange instead of green and red, for red-green colour blindness. */
  safeColors: boolean;
  /** Looser letter, word and line spacing. */
  spacing: boolean;
  /** Small buttons grow to at least 40px. */
  bigTargets: boolean;
  /** Underline links inside text. */
  underline: boolean;
  /** Single-key shortcuts (P, L, B, /, ?, 1-9). Off for people who use speech input or bump keys. */
  shortcuts: boolean;
  buttons: ButtonShape;
};

export const A11Y_KEY = "mt-a11y";
export const DEFAULT_A11Y: A11yPrefs = { textSize: "default", contrast: false, motion: "system", safeColors: false, spacing: false, bigTargets: false, underline: false, shortcuts: true, buttons: "standard" };

export function readA11y(): A11yPrefs {
  if (typeof window === "undefined") return DEFAULT_A11Y;
  try {
    const parsed = JSON.parse(localStorage.getItem(A11Y_KEY) || "null") as Partial<A11yPrefs> | null;
    if (!parsed || typeof parsed !== "object") return DEFAULT_A11Y;
    return {
      textSize: parsed.textSize === "large" || parsed.textSize === "larger" || parsed.textSize === "largest" ? parsed.textSize : "default",
      contrast: parsed.contrast === true,
      motion: parsed.motion === "reduce" ? "reduce" : "system",
      safeColors: parsed.safeColors === true,
      spacing: parsed.spacing === true,
      bigTargets: parsed.bigTargets === true,
      underline: parsed.underline === true,
      shortcuts: parsed.shortcuts !== false,
      buttons: parsed.buttons === "square" || parsed.buttons === "round" ? parsed.buttons : "standard",
    };
  } catch {
    return DEFAULT_A11Y;
  }
}

export function saveA11y(prefs: A11yPrefs) {
  try {
    localStorage.setItem(A11Y_KEY, JSON.stringify(prefs));
  } catch {
    /* private mode: still applied for this visit */
  }
  applyA11y(prefs);
}

export function applyA11y(prefs: A11yPrefs) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (prefs.textSize === "default") delete root.dataset.text;
  else root.dataset.text = prefs.textSize;
  if (prefs.motion === "reduce") root.dataset.motion = "reduce";
  else delete root.dataset.motion;
  if (prefs.contrast) root.dataset.contrast = "more";
  else delete root.dataset.contrast;
  if (prefs.buttons === "standard") delete root.dataset.buttons;
  else root.dataset.buttons = prefs.buttons;
  const flag = (name: string, on: boolean) => {
    if (on) root.dataset[name] = "on";
    else delete root.dataset[name];
  };
  flag("safecolors", prefs.safeColors);
  flag("spacing", prefs.spacing);
  flag("targets", prefs.bigTargets);
  flag("underline", prefs.underline);
}

/** Runs before React hydrates, so large text and reduced motion never flash. Keep it tiny and dependency free. */
export const A11Y_BOOT_SCRIPT = `try{var p=JSON.parse(localStorage.getItem("${A11Y_KEY}")||"null")||{},r=document.documentElement;if(p.textSize==="large"||p.textSize==="larger"||p.textSize==="largest")r.dataset.text=p.textSize;if(p.motion==="reduce")r.dataset.motion="reduce";if(p.contrast===true)r.dataset.contrast="more";if(p.safeColors===true)r.dataset.safecolors="on";if(p.spacing===true)r.dataset.spacing="on";if(p.bigTargets===true)r.dataset.targets="on";if(p.underline===true)r.dataset.underline="on";if(p.buttons==="square"||p.buttons==="round")r.dataset.buttons=p.buttons}catch(e){}`;

export function prefersReducedMotion() {
  if (typeof window === "undefined") return false;
  return document.documentElement.dataset.motion === "reduce" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

/* ---------- contrast ---------- */

function channel(hex: string, index: number) {
  return parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16);
}

function luminance(hex: string) {
  const [r, g, b] = [0, 1, 2].map((index) => {
    const value = channel(hex, index) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string) {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

export function mix(from: string, to: string, amount: number) {
  const out = [0, 1, 2].map((index) => Math.round(channel(from, index) + (channel(to, index) - channel(from, index)) * amount));
  return `#${out.map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}

/** Nudges `color` toward `toward` in small steps until it reaches `target` contrast against every surface. Keeps the hue family. */
function lift(color: string, surfaces: string[], toward: string, target: number) {
  let next = color;
  for (let step = 0; step <= 20; step += 1) {
    if (surfaces.every((surface) => contrastRatio(next, surface) >= target)) return next;
    next = mix(color, toward, (step + 1) / 20);
  }
  return next;
}

/**
 * "Higher contrast" keeps the user's palette and only lifts the colours that fall short:
 * secondary text to 4.5:1 and borders to 3:1 against panels and raised surfaces (WCAG AA).
 */
export function withContrast(theme: Theme): Theme {
  const surfaces = [theme.bg, theme.panel, theme.raise];
  const dark = luminance(theme.panel) < 0.2;
  const toward = dark ? "#ffffff" : "#000000";
  return {
    ...theme,
    muted: lift(theme.muted, surfaces, theme.fg, 4.5),
    faint: lift(theme.faint, surfaces, theme.fg, 4.5),
    line: lift(theme.line, [theme.panel, theme.raise], theme.fg, 3),
    up: lift(theme.up, surfaces, toward, 4.5),
    down: lift(theme.down, surfaces, toward, 4.5),
    hot: lift(theme.hot, surfaces, toward, 3),
  };
}

/** Blue for up and orange for down: apart for every common kind of colour blindness, on dark and light themes. */
export function withSafeColors(theme: Theme): Theme {
  const dark = luminance(theme.panel) < 0.2;
  return { ...theme, up: dark ? "#5cb3ff" : "#0b5cad", down: dark ? "#ff9f40" : "#a34a00" };
}

/* ---------- dialogs ---------- */

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Open modals, innermost last. Only the innermost one handles Escape and Tab. */
const modalStack: symbol[] = [];

/** True while any `useModal` overlay is open (single-key shortcuts should stay quiet). */
export function modalOpen(): boolean {
  return modalStack.length > 0;
}

/**
 * Makes an overlay behave like a real modal for keyboard and screen reader users:
 * Escape closes it, Tab stays inside it, focus moves in when it opens and returns to the
 * control that opened it when it closes. Nested modals (a share sheet over a chart) work:
 * only the top one reacts.
 */
export function useModal(ref: RefObject<HTMLElement | null>, open: boolean, onClose: () => void) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const node = ref.current;
    if (!node) return;
    const token = Symbol("modal");
    modalStack.push(token);
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusables = () => Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.getClientRects().length > 0);
    if (!node.contains(document.activeElement)) {
      const first = node.querySelector<HTMLElement>("[data-autofocus]") ?? focusables()[0];
      (first ?? node).focus({ preventScroll: true });
    }
    function onKey(event: KeyboardEvent) {
      if (modalStack[modalStack.length - 1] !== token || !node) return;
      if (event.key === "Escape") {
        event.stopPropagation();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusables();
      if (items.length === 0) {
        event.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const inside = node.contains(document.activeElement);
      if (event.shiftKey && (document.activeElement === first || !inside)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !inside)) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      const at = modalStack.indexOf(token);
      if (at >= 0) modalStack.splice(at, 1);
      if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
    };
  }, [open, ref]);
}

/** Reads and saves the display preferences. */
export function useA11yPrefs() {
  const [prefs, setPrefs] = useState<A11yPrefs>(DEFAULT_A11Y);
  useEffect(() => {
    setPrefs(readA11y());
  }, []);
  return [
    prefs,
    (patch: Partial<A11yPrefs>) =>
      setPrefs((current) => {
        const next = { ...current, ...patch };
        saveA11y(next);
        return next;
      }),
  ] as const;
}
