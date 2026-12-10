/** Admin desk Growth tab: daily series, funnel and retention maths. Pure + tests. */

export type DayPoint = { day: string; value: number };

export type FunnelStep = { id: string; label: string; count: number; ofPrev: number; ofAll: number };

export type Growth = {
  users: number;
  dau: number;
  wau: number;
  mau: number;
  signups7: number;
  signupsPrev7: number;
  signupsByDay: DayPoint[];
  activeByDay: DayPoint[];
  funnel: FunnelStep[];
  d1: { cohort: number; kept: number; pct: number };
  d7: { cohort: number; kept: number; pct: number };
  referred30: number;
  generatedAt: string;
};

/** UTC day key, YYYY-MM-DD. */
export function dayKey(t: number | string | Date): string {
  return new Date(t).toISOString().slice(0, 10);
}

/** The last `days` UTC days ending today, oldest first, zero-filled from sparse rows. */
export function fillDays(rows: { day: string; n: number | string }[], days: number, now = Date.now()): DayPoint[] {
  const map = new Map(rows.map((r) => [String(r.day).slice(0, 10), Number(r.n) || 0]));
  const out: DayPoint[] = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const key = dayKey(now - i * 86_400_000);
    out.push({ day: key, value: map.get(key) ?? 0 });
  }
  return out;
}

export function pct(part: number, whole: number): number {
  return whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0;
}

/** Steps in order; each shows % of the step before and % of the first step. */
export function funnel(steps: { id: string; label: string; count: number }[]): FunnelStep[] {
  const first = steps[0]?.count ?? 0;
  return steps.map((s, i) => ({
    ...s,
    ofPrev: i === 0 ? 100 : pct(s.count, steps[i - 1].count),
    ofAll: pct(s.count, first),
  }));
}

export function retention(cohort: number, kept: number) {
  return { cohort, kept, pct: pct(kept, cohort) };
}

/** "+40% vs last week" note; empty when there was nothing last week. */
export function weekChange(now: number, prev: number): string {
  if (prev <= 0) return "";
  const change = Math.round(((now - prev) / prev) * 100);
  return `${change >= 0 ? "+" : ""}${change}% vs last week`;
}

/** M/D label for a YYYY-MM-DD key. */
export function shortDay(key: string): string {
  const [, m, d] = key.split("-");
  return m && d ? `${Number(m)}/${Number(d)}` : key;
}
