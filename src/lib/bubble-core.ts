/** Bubble map layout, pure (tested): biggest circle in the middle, the rest packed around it without overlap. */

export type Bubble = { id: string; r: number; x: number; y: number };

/** `size` is any positive weight; a circle's area follows it. Fits a box `width` x `height`. */
export function packBubbles(items: { id: string; size: number }[], width: number, height: number, gap = 2): Bubble[] {
  const rows = items.filter((row) => row.size > 0).sort((a, b) => b.size - a.size);
  if (!rows.length) return [];
  const placed: Bubble[] = [];
  const top = Math.sqrt(rows[0].size);
  for (const row of rows) {
    const r = Math.max(7, (Math.sqrt(row.size) / top) * 46);
    if (!placed.length) {
      placed.push({ id: row.id, r, x: 0, y: 0 });
      continue;
    }
    // Walk outwards on a spiral, a little flatter than round so it suits a wide panel.
    for (let step = 0; step < 6_000; step += 1) {
      const angle = step * 0.35;
      const far = step * 0.12;
      const x = Math.cos(angle) * far * 1.5;
      const y = Math.sin(angle) * far;
      if (placed.every((p) => Math.hypot(p.x - x, p.y - y) >= p.r + r + gap)) {
        placed.push({ id: row.id, r, x, y });
        break;
      }
    }
  }
  const left = Math.min(...placed.map((p) => p.x - p.r));
  const right = Math.max(...placed.map((p) => p.x + p.r));
  const up = Math.min(...placed.map((p) => p.y - p.r));
  const down = Math.max(...placed.map((p) => p.y + p.r));
  const scale = Math.min(width / (right - left), height / (down - up));
  const cx = (left + right) / 2;
  const cy = (up + down) / 2;
  return placed.map((p) => ({ id: p.id, r: p.r * scale, x: width / 2 + (p.x - cx) * scale, y: height / 2 + (p.y - cy) * scale }));
}
