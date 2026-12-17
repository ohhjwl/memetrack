import { useEffect, useRef, useState } from "react";
import { tickDirection } from "@/lib/tick-core";
import { cn } from "@/lib/utils";

/**
 * Shows a live figure and flashes it green or red for a moment when it ticks up or down.
 * Reduce motion (Settings > Display, or the OS setting) turns the flash off through the global rule in styles.css.
 */
export function LiveNumber({ value, text, className }: { value: number; text: string; className?: string }) {
  const last = useRef<number | undefined>(undefined);
  const [tick, setTick] = useState<{ dir: "up" | "down"; n: number } | null>(null);

  useEffect(() => {
    const dir = tickDirection(last.current, value);
    last.current = value;
    if (!dir) {
      setTick(null);
      return;
    }
    setTick((current) => ({ dir, n: (current?.n ?? 0) + 1 }));
    const timer = window.setTimeout(() => setTick(null), 900);
    return () => window.clearTimeout(timer);
  }, [value]);

  return (
    <span key={tick?.n ?? 0} className={cn("rounded", tick?.dir === "up" && "tick-up", tick?.dir === "down" && "tick-down", className)}>
      {text}
    </span>
  );
}
