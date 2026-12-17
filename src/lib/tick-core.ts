/** Which way a live number moved, for the brief colour flash on coin rows. Tiny moves and bad numbers stay quiet. */
export function tickDirection(prev: number | undefined, next: number, minRelative = 0.0005): "up" | "down" | null {
  if (prev === undefined || !Number.isFinite(prev) || !Number.isFinite(next) || prev <= 0 || next <= 0) return null;
  const change = (next - prev) / prev;
  if (Math.abs(change) < minRelative) return null;
  return change > 0 ? "up" : "down";
}
